import { TypertRemoteService } from "@deepseek-ai/dsh-typert-protocol";
import crypto from "node:crypto";
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { lstat, readdir, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import {
  REWRITE_EVENT_TYPE,
  PLUGIN_REWRITE_EVENT_TYPE,
  REWRITE_EVENT_TYPES,
  applyInheritedEdits,
  buildPlatformSeed,
} from "./compat.host.js";
import {
  assertContentBlocks,
  composeContent,
  effectiveContent,
  hasToolUse,
  isAppendSurfaceEvent,
  isRewriteEventType,
  messageEditProjection,
  textOf,
  currentNodeForOrigin,
} from "./message-projection.js";

export * from "./message-projection.js";

const SERVICE_KEY = "chatEdit";
const USER_MESSAGE = "user/message";
const ASSISTANT_MESSAGE = "assistant/message";
const IMAGE_MEDIA_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];
const MAX_ATTACHMENTS = 8;

function dshHome() {
  const explicit = process.env.DSH_HOME;
  if (typeof explicit === "string" && explicit !== "") return explicit;
  return join(homedir(), ".dsh");
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function isDeletableSessionId(sessionId) {
  return (
    typeof sessionId === "string" &&
    sessionId !== "" &&
    !sessionId.includes("/") &&
    !sessionId.includes("\\") &&
    sessionId !== "." &&
    sessionId !== ".."
  );
}

/**
 * Validate caller-provided attachment parts. Durable references already in the
 * store pass through; inline images are admitted by the Host attachment
 * service before they enter the replacement prompt.
 * @returns {string|null} an error message, or null when every part is usable.
 */
export function validateAttachmentParts(parts) {
  if (!Array.isArray(parts)) return "Attachments must be an array";
  if (parts.length > MAX_ATTACHMENTS) return `At most ${String(MAX_ATTACHMENTS)} attachments are allowed`;
  for (const part of parts) {
    if (part === null || typeof part !== "object") return "Each attachment must be an object";
    if (part.type !== "image" && part.type !== "file") return `Unsupported attachment type: ${String(part.type)}`;
    const mediaType = part.mediaType;
    const data = part.data;
    const attachment = part.attachment;
    if (typeof data === "string" || mediaType !== undefined) {
      if (typeof mediaType !== "string" || !IMAGE_MEDIA_TYPES.includes(mediaType)) {
        return `Unsupported image type: ${String(mediaType)}`;
      }
      if (typeof data !== "string" || data === "") return "An inline image must carry base64 data";
      continue;
    }
    if (attachment === null || typeof attachment !== "object") return "A durable attachment must carry an attachment reference";
    if (typeof attachment.attachmentId !== "string" || attachment.attachmentId === "") {
      return "A durable attachment must carry an attachmentId";
    }
  }
  return null;
}

let pluginRecordAppendCache;

/**
 * Resolve DSH 0.3's appendPluginRecord from the Host-provided session-store
 * package once. A rejected or missing import is cached as null.
 */
export function resolvePluginRecordAppend() {
  if (pluginRecordAppendCache === undefined) {
    pluginRecordAppendCache = import("@deepseek-ai/dsh-session-store")
      .then((module) => (typeof module?.appendPluginRecord === "function" ? module.appendPluginRecord : null))
      .catch(() => null);
  }
  return pluginRecordAppendCache;
}

/**
 * Register the rewrite interpreter for both persisted event names. Existing
 * equivalent registrations are accepted so recomposition is idempotent.
 */
export function installProjection(ctx) {
  try {
    const sessions = ctx?.sessions ?? ctx?.get?.("sessions");
    if (typeof sessions?.registerMessageProjection !== "function") {
      throw new Error("the session service does not expose registerMessageProjection");
    }
    for (const type of REWRITE_EVENT_TYPES) {
      const list = sessions.messageProjections;
      if (Array.isArray(list) && list.some((item) => item?.type === type)) continue;
      sessions.registerMessageProjection({ ...messageEditProjection, type });
    }
    return true;
  } catch (error) {
    try {
      ctx?.logger?.error?.(
        `chat-edit: could not register its message projection (${String((error && error.message) || error)}); ` +
          "model-visible assistant edits will be refused",
      );
    } catch (_) {}
    return false;
  }
}

export function projectionRegistered(ctx) {
  try {
    const list = ctx?.sessions?.messageProjections ?? ctx?.get?.("sessions")?.messageProjections;
    if (!Array.isArray(list)) return null;
    return REWRITE_EVENT_TYPES.every((type) => list.some((item) => item?.type === type));
  } catch (_) {
    return null;
  }
}

function fail(error) {
  return { ok: false, error };
}

/** Accept either positional or single-request-object Remote call shapes. */
function normalizeRequest(first, secondValue, thirdValue, fourthValue) {
  if (typeof first === "string") {
    return { sessionId: first, seq: secondValue, text: thirdValue, clearReasoning: fourthValue };
  }
  if (first !== null && typeof first === "object") {
    if (typeof first.sessionId === "string") return first;
    const inner = first.args ?? first.request ?? first.parameters;
    if (inner !== null && typeof inner === "object" && typeof inner.sessionId === "string") return inner;
  }
  return { sessionId: undefined, seq: undefined, text: undefined, clearReasoning: undefined };
}

let recordEditCounter = 0;

/**
 * One Host service for both directions of inline editing:
 * - `resolve` / `detach`: user prompt edits create a replacement branch and
 *   delete the superseded session;
 * - `edit`: assistant/user message edits append a projected rewrite record.
 */
export default class ChatEditService extends TypertRemoteService {
  static inject = ["sessions"];

  constructor(ctx) {
    super(ctx, SERVICE_KEY);
    this.pendingArchives = new Map();
    this.operationTails = new Map();
    this.admissionOpen = true;
    this.projectionReady = installProjection(ctx);
    ctx.effect(() => async () => {
      this.admissionOpen = false;
      for (const timer of this.pendingArchives.values()) clearTimeout(timer);
      this.pendingArchives.clear();
      await Promise.all([...this.operationTails.values()]);
    }, "chat-edit.lifetime");
  }

  // ───────────────────────────── prompt editing / branching ─────────────────────────────

  async resolve(sessionId, seq, text, attachments) {
    let observed;
    try {
      if (this.admissionOpen === false) return fail("chat-edit: service is disposing");
      if (
        typeof sessionId !== "string" ||
        typeof seq !== "number" ||
        !Number.isFinite(seq) ||
        seq < 0 ||
        typeof text !== "string"
      ) {
        return fail("Invalid parameters");
      }
      const attachmentError = attachments === undefined ? null : validateAttachmentParts(attachments);
      if (attachmentError !== null) return fail(attachmentError);
      const targetSeq = Math.floor(seq);

      const sessionQuery = this.ctx.get("sessionQuery");
      if (sessionQuery === undefined) return fail("Session query service unavailable");
      // observeSession reads the live-preferred log and also retains the
      // projection snapshot needed to resolve the source Agent preset.
      observed = await sessionQuery.observeSession(sessionId);
      if (!observed || !Array.isArray(observed.events)) {
        return fail("Session not found or has no events");
      }
      const events = observed.events;
      const target = events.find(
        (event) =>
          event.seq === targetSeq &&
          event.type === USER_MESSAGE &&
          event.data &&
          event.data.source &&
          event.data.source.kind === "user",
      );
      if (target === undefined) return fail("Target user message not found");

      const agents = this.ctx.get("agents");
      if (agents === undefined || typeof agents.create !== "function") return fail("Agent service unavailable");
      const sourceAgent = agents.get(sessionId);
      if (sourceAgent && sourceAgent.status === "running") {
        try {
          sourceAgent.cancel({ kind: "hook", reason: "prompt-edit" }, { keepInbox: true });
        } catch (_) {}
      }

      const originalContent = Array.isArray(target.data && target.data.content) ? target.data.content : [];
      const providedParts = Array.isArray(attachments)
        ? attachments
        : originalContent.filter((block) => block && block.type !== "text");
      const parts = [...providedParts, { type: "text", text }];
      const attachmentStore = this.ctx.get("attachments");
      const hasInlineImage = parts.some((part) => part && typeof part.data === "string" && part.data !== "");
      if (hasInlineImage && (attachmentStore === undefined || typeof attachmentStore.admitPromptContent !== "function")) {
        return fail("The attachment service is unavailable, so an image cannot be stored");
      }
      let newContent = parts;
      if (attachmentStore !== undefined && typeof attachmentStore.admitPromptContent === "function") {
        try {
          newContent = await attachmentStore.admitPromptContent(parts);
        } catch (error) {
          return fail(`Attachment rejected: ${String((error && error.message) || error)}`);
        }
      }

      // Find the inclusive prefix that precedes the edited prompt. The first
      // user message of a turn cuts at the previous completed turn; a steering
      // message may keep earlier completed steps from the same turn.
      let currentTurn = null;
      let turnUserMessages = [];
      let lastCompletedTurnEndSeq = null;
      let lastStepEndSeqInTurn = null;
      for (const event of events) {
        if (event.seq > targetSeq) break;
        if (event.type === "turn/start") {
          currentTurn = event.data?.turn;
          turnUserMessages = [];
          lastStepEndSeqInTurn = null;
        } else if (event.type === "turn/end") {
          lastCompletedTurnEndSeq = event.seq;
          currentTurn = null;
          turnUserMessages = [];
          lastStepEndSeqInTurn = null;
        } else if (event.type === "step/end") {
          if (event.seq < targetSeq) lastStepEndSeqInTurn = event.seq;
        } else if (event.type === USER_MESSAGE && event.data?.source?.kind === "user") {
          turnUserMessages.push(event.seq);
        }
      }
      const isInitialTurnPrompt = turnUserMessages.length <= 1 || turnUserMessages[0] === targetSeq;
      let boundary = null;
      if (isInitialTurnPrompt) {
        boundary = lastCompletedTurnEndSeq;
      } else {
        boundary = lastStepEndSeqInTurn !== null ? lastStepEndSeqInTurn : lastCompletedTurnEndSeq;
      }

      const workspaceRegistry = this.ctx.get("workspaceRegistry");
      const workspace =
        workspaceRegistry && typeof workspaceRegistry.list === "function"
          ? workspaceRegistry.list().find((w) => w.sessionIds && w.sessionIds.includes(sessionId))
          : undefined;

      const titles = this.ctx.get("sessionTitle");
      let sourceTitle;
      if (titles && sourceAgent) {
        try {
          sourceTitle = titles.titleOf(sourceAgent.session);
        } catch (_) {}
      }

      const sessionController = this.ctx.get("sessionController");
      const controllerAgents = sessionController && sessionController.agents;
      if (controllerAgents === undefined || typeof controllerAgents.composeAgent !== "function") {
        return fail("Session controller unavailable");
      }

      const isFork = boundary !== null;
      const { seed: platformSeed, inheritedEventCount } = await buildPlatformSeed(events, boundary);
      const cleanSeed = applyInheritedEdits(platformSeed, events);

      const childId = `session-${crypto.randomUUID()}`;
      let composition;
      try {
        composition = await controllerAgents.composeAgent(controllerAgents.presetForObservation(observed));
      } catch (error) {
        return fail(`Cannot compose the child Agent: ${String((error && error.message) || error)}`);
      }

      const agentDefaultModel = this.ctx.get("agentDefaultModel");
      const selection = agentDefaultModel
        ? agentDefaultModel.currentSelection()
        : { provider: "openai", model: "gpt-5.6-luna" };
      const agentOptions = {
        provider: selection.provider,
        model: selection.model,
        ...(typeof selection.reasoningEffort === "string" ? { reasoningEffort: selection.reasoningEffort } : {}),
      };

      let handle;
      try {
        handle = await agents.create({
          sessionId: childId,
          ...(isFork ? { seed: cleanSeed, inheritedEventCount } : {}),
          meta: {
            ...(observed.header && observed.header.cwd === undefined ? {} : { cwd: observed.header.cwd }),
            parentSession: observed.header ? observed.header.id : sessionId,
            isSeeded: isFork,
            ...(composition.agentPreset === undefined ? {} : { agentPreset: composition.agentPreset }),
          },
          agentOptions,
          setup: composition.setup,
        });
      } catch (error) {
        return fail(`Cannot create the edited session: ${String((error && error.message) || error)}`);
      }

      if (workspace) {
        try {
          await workspace.attachSession(childId);
        } catch (_) {}
      }

      const childAgent = handle?.agent ?? agents.get(childId);
      if (childAgent) {
        const message = {
          id: `msg-${crypto.randomUUID()}`,
          role: "user",
          content: newContent,
          source: {
            kind: "user",
            ...(target.data && target.data.source && target.data.source.clientTimeZone
              ? { clientTimeZone: target.data.source.clientTimeZone }
              : {}),
          },
        };
        childAgent.followup(message);
      }

      if (titles && childAgent && sourceTitle) {
        try {
          titles.rename(childAgent.session, sourceTitle);
        } catch (_) {}
      }

      this.scheduleArchive(sessionId);
      return {
        ok: true,
        mode: isFork ? "fork" : "fresh",
        childId,
        oldSessionId: sessionId,
      };
    } catch (error) {
      return fail(String((error && error.message) || error));
    } finally {
      if (observed && typeof observed[Symbol.dispose] === "function") {
        try {
          observed[Symbol.dispose]();
        } catch (_) {}
      }
    }
  }

  scheduleArchive(sessionId) {
    if (this.pendingArchives.has(sessionId)) clearTimeout(this.pendingArchives.get(sessionId));
    const timer = setTimeout(() => {
      this.pendingArchives.delete(sessionId);
      this.detach(sessionId).catch(() => {});
    }, 15000);
    timer.unref?.();
    this.pendingArchives.set(sessionId, timer);
  }

  /** Delete the superseded session; archival is only a last-resort fallback. */
  async detach(sessionId) {
    if (this.pendingArchives.has(sessionId)) {
      clearTimeout(this.pendingArchives.get(sessionId));
      this.pendingArchives.delete(sessionId);
    }
    const result = await this.deleteSession(sessionId);
    if (result.ok === true) return result;
    try {
      this.ctx.logger?.warn?.(`chat-edit: delete failed for ${sessionId} (${result.error}); archiving instead`);
    } catch (_) {}
    return this.archive(sessionId);
  }

  /** Stop the old agent, detach its live session row, leave workspaces and remove its artifact directory. */
  async deleteSession(sessionId) {
    const warnings = [];
    try {
      if (!isDeletableSessionId(sessionId)) return { ok: false, error: "Invalid sessionId" };
      const agents = this.ctx.get("agents");
      let agent;
      try {
        agent = agents ? agents.get(sessionId) : undefined;
      } catch (_) {
        agent = undefined;
      }
      if (agent) {
        try {
          agent.cancel({ kind: "disposed" });
        } catch (_) {}
        try {
          if (typeof agent.whenIdle === "function") await Promise.race([agent.whenIdle(), sleep(3000)]);
        } catch (_) {}
        try {
          if (typeof agent.scope?.dispose === "function") await Promise.race([agent.scope.dispose(), sleep(3000)]);
        } catch (_) {}
        try {
          // Drop the Agent registry entry too. The public registry API exposes
          // enter/announce but no single-entry removal for an Agent created by
          // another owner, so mirror the original prompt-edit teardown here.
          if (agents.store?.get?.(sessionId)?.agent === agent) agents.store.delete(sessionId);
        } catch (_) {}
      }

      const sessions = this.ctx.get("sessions");
      const session = sessions && typeof sessions.get === "function" ? sessions.get(sessionId) : undefined;
      if (session !== undefined) {
        try {
          if (typeof sessions.flush === "function") await sessions.flush(session);
        } catch (_) {}
        try {
          // DSH 0.3 SessionStore.store is Map<id, entry>; entry.detach removes
          // the live row and emits session/disposed to connected clients.
          const entry = sessions.store?.get?.(sessionId);
          if (entry !== undefined && typeof entry.detach === "function") {
            entry.detach();
            await sleep(100);
          }
        } catch (_) {}
      }

      const workspaceRegistry = this.ctx.get("workspaceRegistry");
      if (workspaceRegistry && typeof workspaceRegistry.list === "function") {
        for (const workspace of workspaceRegistry.list()) {
          if (!workspace || !Array.isArray(workspace.sessionIds) || !workspace.sessionIds.includes(sessionId)) continue;
          try {
            await workspace.detachSession(sessionId);
          } catch (error) {
            warnings.push(String((error && error.message) || error));
          }
        }
      }

      const removed = await this.removeSessionArtifact(sessionId, warnings);
      if (warnings.length > 0) {
        try {
          this.ctx.logger?.warn?.(`chat-edit: session ${sessionId} partly removed: ${warnings.join("; ")}`);
        } catch (_) {}
      }
      return { ok: true, deleted: removed, ...(warnings.length > 0 ? { warning: warnings.join("; ") } : {}) };
    } catch (error) {
      return fail(String((error && error.message) || error));
    }
  }

  /** Remove only <DSH_HOME>/sessions/<single segment>/<exact sessionId>. */
  async removeSessionArtifact(sessionId, warnings) {
    const root = join(dshHome(), "sessions");
    let segments;
    try {
      segments = await readdir(root, { withFileTypes: true });
    } catch (_) {
      return false;
    }
    let removed = false;
    for (const segment of segments) {
      if (!segment.isDirectory()) continue;
      const candidate = join(root, segment.name, sessionId);
      let info;
      try {
        info = await lstat(candidate);
      } catch (_) {
        continue;
      }
      if (!info.isDirectory()) continue;
      try {
        await rm(candidate, { recursive: true, force: true });
        removed = true;
      } catch (error) {
        warnings.push(String((error && error.message) || error));
      }
    }
    return removed;
  }

  async archive(sessionId) {
    try {
      if (typeof sessionId !== "string" || sessionId === "") return fail("Invalid sessionId");
      if (this.pendingArchives.has(sessionId)) {
        clearTimeout(this.pendingArchives.get(sessionId));
        this.pendingArchives.delete(sessionId);
      }
      const agents = this.ctx.get("agents");
      const agent = agents ? agents.get(sessionId) : undefined;
      if (agent && agent.status === "running") {
        try {
          agent.cancel({ kind: "hook", reason: "prompt-edit-archive" }, { keepInbox: true });
        } catch (_) {}
      }
      const workspaceRegistry = this.ctx.get("workspaceRegistry");
      if (workspaceRegistry) {
        try {
          await workspaceRegistry.archiveSession(sessionId, { stopActivity: true });
        } catch (_) {
          for (const workspace of workspaceRegistry.list()) {
            if (workspace.sessionIds && workspace.sessionIds.includes(sessionId)) {
              await workspace.detachSession(sessionId).catch(() => {});
            }
          }
        }
      }
      return { ok: true };
    } catch (error) {
      return fail(String((error && error.message) || error));
    }
  }

  // ───────────────────────────── assistant message projections ─────────────────────────────

  /** Serialize one append per session, refusing new work once the fiber unloads. */
  enqueue(sessionId, operation) {
    if (this.admissionOpen === false) return Promise.reject(new Error("chat-edit: service is disposing"));
    const tails = this.operationTails ?? (this.operationTails = new Map());
    const tail = (tails.get(sessionId) ?? Promise.resolve()).then(operation, operation);
    const settled = tail.then(
      () => void 0,
      () => void 0,
    );
    tails.set(sessionId, settled);
    return tail.finally(() => {
      if (tails.get(sessionId) === settled) tails.delete(sessionId);
    });
  }

  /**
   * Append one model-visible rewrite decision for a plain user/assistant
   * message on the current surface.
   */
  async edit(sessionIdOrRequest, seqArg, textArg, clearReasoningArg) {
    if (this.admissionOpen === false) return fail("chat-edit: service is disposing");
    const { sessionId, seq, text, clearReasoning } = normalizeRequest(
      sessionIdOrRequest,
      seqArg,
      textArg,
      clearReasoningArg,
    );
    if (typeof sessionId !== "string" || sessionId === "") return fail("Invalid sessionId");
    if (typeof seq !== "number" || !Number.isSafeInteger(seq) || seq < 0 || Object.is(seq, -0)) {
      return fail("Invalid message seq");
    }
    if (typeof text !== "string") return fail("Invalid text");
    if (text.trim() === "") return fail("Edited text must not be empty");
    if (clearReasoning !== undefined && typeof clearReasoning !== "boolean") {
      return fail("Invalid clearReasoning flag");
    }
    try {
      return await this.enqueue(sessionId, () => this.performEdit(sessionId, seq, text, clearReasoning === true));
    } catch (error) {
      return fail(String((error && error.message) || error));
    }
  }

  async performEdit(sessionId, seq, text, clearReasoning = false) {
    let observed;
    try {
      const sessionQuery = this.ctx.get("sessionQuery");
      if (sessionQuery === undefined) return fail("Session query service unavailable");
      observed = await sessionQuery.observeSession(sessionId);
      if (!observed || !Array.isArray(observed.events)) return fail("Session not found");
      const events = observed.events;

      const target = events.find(
        (event) =>
          event.seq === seq &&
          (event.type === USER_MESSAGE || event.type === ASSISTANT_MESSAGE) &&
          isAppendSurfaceEvent(event),
      );
      if (target === undefined) {
        return fail("Target message not found or not editable (only plain user/assistant messages are editable)");
      }
      const current = effectiveContent(events, seq, target);
      if (hasToolUse(current)) return fail("Messages containing tool calls cannot be edited");
      if (currentNodeForOrigin(events, seq) === undefined) {
        return fail("This message is no longer part of the live conversation surface (e.g. compacted away)");
      }
      const registered = projectionRegistered(this.ctx);
      if (registered === false || (registered === null && this.projectionReady === false)) {
        if (installProjection(this.ctx) !== true) {
          return fail("This build did not register the message projection, so a model-visible edit cannot be applied. Restart DSH and try again.");
        }
      }

      const content = assertContentBlocks(composeContent(current, text, { clearReasoning }));
      const replaced = textOf(current) !== text;
      const reasoningCleared =
        clearReasoning && (Array.isArray(current) ? current.some((block) => block?.type === "reasoning") : false);

      const sessions = this.ctx.get("sessions");
      const live = typeof sessions?.get === "function" ? sessions.get(sessionId) : undefined;
      if (live !== undefined) {
        const appendRecord = await resolvePluginRecordAppend();
        if (typeof appendRecord !== "function") {
          return fail("This DSH runtime does not expose appendPluginRecord; DSH 0.3.0-rc.1 or newer is required");
        }
        try {
          // DSH 0.3: a plugin record is ignorable by construction. Its type is
          // namespaced and all readers safely skip it when this plugin is off.
          appendRecord(live, PLUGIN_REWRITE_EVENT_TYPE, { targetSeq: seq, content });
        } catch (error) {
          return fail(`Could not append the rewrite record: ${String((error && error.message) || error)}`);
        }
        const mode = "live-plugin-record";
        const derived = this.derivedText(live, seq);
        const modelVisible = derived === text;
        this.recordEdit({ sessionId, seq, mode, derived, modelVisible, reasoningCleared });
        if (!modelVisible) {
          this.ctx.logger?.error?.(
            `chat-edit: session '${sessionId}' seq ${seq} was stored but the live derivation still reads ` +
              `${JSON.stringify(derived)}; the model will not see the edit until the session is reloaded`,
          );
        }
        return {
          ok: true,
          kind: target.type === USER_MESSAGE ? "user" : "assistant",
          seq,
          replaced,
          content,
          mode,
          modelVisible,
          reasoningCleared,
        };
      }

      const warning = await this.appendCold(sessionId, seq, content, events);
      if (warning !== null && warning !== undefined && warning !== false) {
        this.ctx.logger?.warn?.(`chat-edit: session '${sessionId}' durability: ${warning}`);
        return fail(`Could not store the edit: ${warning}`);
      }
      this.recordEdit({ sessionId, seq, mode: "stored", derived: null, modelVisible: null, reasoningCleared });
      return {
        ok: true,
        kind: target.type === USER_MESSAGE ? "user" : "assistant",
        seq,
        replaced,
        content,
        mode: "stored",
        modelVisible: null,
        reasoningCleared,
      };
    } catch (error) {
      return fail(String((error && error.message) || error));
    } finally {
      if (observed && typeof observed[Symbol.dispose] === "function") {
        try {
          observed[Symbol.dispose]();
        } catch (_) {}
      }
    }
  }

  derivedText(live, seq) {
    try {
      const events = Array.isArray(live?.log) ? live.log : undefined;
      const base = Number.isSafeInteger(live?.baseSeq) ? live.baseSeq : 0;
      const event =
        (typeof live?.eventAt === "function" ? live.eventAt(seq) : undefined) ?? events?.[seq - base];
      if (event === undefined) return null;
      const derived = typeof live?.deriveEventMessage === "function" ? live.deriveEventMessage(event) : undefined;
      if (derived === undefined) return null;
      return textOf(derived?.content);
    } catch (_) {
      return null;
    }
  }

  recordEdit(entry) {
    try {
      const home = process.env.DSH_HOME && process.env.DSH_HOME !== "" ? process.env.DSH_HOME : undefined;
      if (home === undefined) return;
      const file = join(home, "chat-edit", "last-edit.json");
      mkdirSync(dirname(file), { recursive: true });
      const body = `${JSON.stringify(
        {
          at: new Date().toISOString(),
          ...entry,
          liveProjectionRegistered: projectionRegistered(this.ctx),
        },
        null,
        2,
      )}\n`;
      const temporary = `${file}.${process.pid}.${(recordEditCounter += 1)}.tmp`;
      writeFileSync(temporary, body, "utf8");
      renameSync(temporary, file);
    } catch (error) {
      this.ctx.logger?.warn?.(`chat-edit: could not record the edit outcome (${String((error && error.message) || error)})`);
    }
  }

  /**
   * Cold write: append one namespaced plugin record directly through the
   * persistence handle. The row is `ignorable`; the next promotion derives the
   * edited message from the registered projection.
   */
  async appendCold(sessionId, targetSeq, content, observed) {
    let warning = null;
    const persistence = this.ctx.get("sessionPersistence");
    if (persistence === undefined || typeof persistence.open !== "function") {
      return "the session persistence service is unavailable";
    }
    const handle = await persistence.open(sessionId, "write");
    if (
      typeof handle?.read !== "function" ||
      typeof handle?.append !== "function" ||
      typeof handle?.close !== "function"
    ) {
      return "this session persistence backend does not support read/append/close handles";
    }
    try {
      const { events: stored } = await handle.read();
      const rows = Array.isArray(observed) ? observed : [];
      if (stored.length === 0 && rows.length > 0) return "the stored session log could not be read; retry";
      const samePrefix =
        stored.length <= rows.length &&
        stored.every((row, index) => row?.seq === rows[index]?.seq && row?.type === rows[index]?.type);
      if (!samePrefix) return "session changed during the edit; retry";
      const lastSeq = stored.length === 0 ? undefined : stored[stored.length - 1]?.seq;
      const following = rows[stored.length];
      if (following !== undefined && Number.isSafeInteger(lastSeq) && following.seq !== lastSeq + 1) {
        return "session changed during the edit; retry";
      }
      await handle.append([
        {
          type: PLUGIN_REWRITE_EVENT_TYPE,
          seq: Number.isSafeInteger(lastSeq) ? lastSeq + 1 : stored.length,
          time: Date.now(),
          data: { targetSeq, content },
          ignorable: true,
        },
      ]);
      if (typeof handle.flush === "function") {
        try {
          await handle.flush();
        } catch (error) {
          warning = String((error && error.message) || error);
        }
      }
    } finally {
      try {
        await handle.close();
      } catch (error) {
        warning = warning ?? String((error && error.message) || error);
      }
    }
    return warning;
  }
}
