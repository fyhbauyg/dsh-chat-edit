/**
 * End-to-end Host verification against the running DSH 0.3 installation in an
 * isolated temporary DSH_HOME/profile. Exercises the real plugin loader,
 * Typert schemas, agent/session store, projection derivation, fork seed
 * validation, attachment admission, persistence and deletion.
 *
 * Run with DSH's Electron-as-Node executable:
 *   ELECTRON_RUN_AS_NODE=1 "<DSH_NODE_EXECUTABLE>" test/runtime-integration.mjs
 */
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(HERE, "..");
const ROOT = path.resolve(SRC, "..");
const APP = path.resolve(process.env.DSH_INSTALL_DIR, "../../..");
const run = `${Date.now()}-${process.pid}`;
const HOME = path.join(ROOT, ".verify", `chat-edit-${run}`);
const checks = [];
const deadline = setTimeout(() => {
  console.error("[PROBE] deadline exceeded");
  process.exit(2);
}, 120000);

function record(name, passed, evidence) {
  checks.push({ name, passed, evidence });
  console.log(passed ? "[PASS]" : "[FAIL]", name, evidence === undefined ? "" : JSON.stringify(evidence));
}

async function copyTree(src, dst) {
  await fs.mkdir(dst, { recursive: true });
  for (const item of await fs.readdir(src, { withFileTypes: true })) {
    if (item.name === "node_modules" || item.name === "test") continue;
    const a = path.join(src, item.name);
    const b = path.join(dst, item.name);
    if (item.isDirectory()) await copyTree(a, b);
    else if (item.isFile()) await fs.copyFile(a, b);
  }
}

async function findSessionDirs(root, id) {
  const found = [];
  let segments = [];
  try {
    segments = await fs.readdir(root, { withFileTypes: true });
  } catch (_) {
    return found;
  }
  for (const segment of segments) {
    if (!segment.isDirectory()) continue;
    const candidate = path.join(root, segment.name, id);
    try {
      if ((await fs.stat(candidate)).isDirectory()) found.push(candidate);
    } catch (_) {}
  }
  return found;
}

/**
 * Electron can read app.asar, but a junction whose target is inside the asar
 * is not traversable by Node's ESM resolver. Copy the small dependency closure
 * into the disposable probe tree instead; nothing is copied near the live
 * profile or written into the app installation.
 */
async function copyRuntimeDeps(appNodeModules, targetNodeModules, roots) {
  const seen = new Set();
  async function copyDir(from, to) {
    await fs.mkdir(to, { recursive: true });
    for (const item of await fs.readdir(from, { withFileTypes: true })) {
      const a = path.join(from, item.name);
      const b = path.join(to, item.name);
      if (item.isDirectory()) await copyDir(a, b);
      else if (item.isFile()) await fs.copyFile(a, b);
      else if (item.isSymbolicLink()) {
        const resolved = await fs.realpath(a);
        if ((await fs.stat(resolved)).isDirectory()) await copyDir(resolved, b);
        else await fs.copyFile(resolved, b);
      }
    }
  }
  async function copyOne(name) {
    if (seen.has(name)) return;
    seen.add(name);
    const from = path.join(appNodeModules, ...name.split("/"));
    const to = path.join(targetNodeModules, ...name.split("/"));
    if (!(await fs.stat(from).catch(() => null))) return;
    await fs.mkdir(path.dirname(to), { recursive: true });
    await copyDir(from, to);
    const manifest = JSON.parse(await fs.readFile(path.join(from, "package.json"), "utf8"));
    for (const dep of Object.keys({ ...(manifest.dependencies ?? {}), ...(manifest.peerDependencies ?? {}) })) {
      await copyOne(dep);
    }
  }
  for (const name of roots) await copyOne(name);
  return [...seen];
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let boot;

try {
  const profileDir = path.join(HOME, "profiles", "probe");
  const linkMode = process.env.CHAT_EDIT_TEST_LINK === "1";
  let COPY = SRC;
  if (linkMode) {
    await fs.mkdir(path.join(profileDir, "node_modules"), { recursive: true });
    await fs.symlink(SRC, path.join(profileDir, "node_modules", "dsh-chat-edit"), "junction");
    console.log("[MODE] linked workspace package with declared peers and local zod");
  } else {
    COPY = path.join(profileDir, "node_modules", "dsh-chat-edit");
    await copyTree(SRC, COPY);
    const copiedDeps = await copyRuntimeDeps(path.join(APP, "node_modules"), path.join(COPY, "node_modules"), ["zod"]);
    console.log("[DEPS]", copiedDeps.length, "packages copied into disposable probe");
  }
  await fs.writeFile(
    path.join(profileDir, "package.json"),
    JSON.stringify(
      {
        name: "dsh-profile-chat-edit-probe",
        private: true,
        dependencies: { "dsh-chat-edit": `file:${COPY}` },
        dsh: { profile: { bundles: ["@deepseek-ai/dsh-base", "@deepseek-ai/dsh-web-app"] } },
      },
      null,
      2,
    ),
  );
  await fs.writeFile(path.join(profileDir, "cordis.yml"), "[]\n");
  await fs.writeFile(
    path.join(profileDir, "cordis.patch.yml"),
    "- id: hmr\n  disabled: true\n- insert:\n    - id: chat-edit\n      name: dsh-chat-edit\n",
  );
  process.env.DSH_HOME = HOME;

  const { runProfile } = await import(pathToFileURL(path.join(APP, "node_modules/@deepseek-ai/dsh/lib/profile-boot.js")).href);
  boot = await runProfile({
    environment: new Map(Object.entries(process.env).map(([name, value]) => [name, { value }])),
    profile: "probe",
    patchFiles: [],
    args: ["--port", "0", "--no-open"],
  });
  const { ctx } = boot;
  const runtimeVersion = JSON.parse(await fs.readFile(path.join(APP, "package.json"), "utf8")).version;
  console.log("[RUNTIME]", runtimeVersion, APP);

  const svc = ctx.get("chatEdit");
  record("combined plugin mounts on DSH 0.3", svc !== undefined && typeof svc.resolve === "function" && typeof svc.edit === "function" && typeof svc.detach === "function", {
    service: svc?.constructor?.name,
  });
  const projectionTypes = ctx.sessions.messageProjections.map((item) => item.type);
  record(
    "both legacy and plugin-record projections are registered",
    projectionTypes.includes("message-edit/rewrite") && projectionTypes.includes("plugin:message-edit/rewrite"),
    { projectionTypes: projectionTypes.filter((type) => type.includes("message-edit")) },
  );

  const typert = await import(pathToFileURL(path.join(COPY, "lib/typert.host.js")).href);
  const editDesc = typert.TYPERT.invocations.find((item) => item.method === "edit");
  const editedSample = {
    ok: true,
    kind: "assistant",
    seq: 2,
    replaced: true,
    content: [{ type: "text", text: "schema check" }],
    mode: "live-plugin-record",
    modelVisible: true,
    reasoningCleared: true,
  };
  let schemaAcceptsLivePluginRecord = true;
  try {
    editDesc.result.encode(editedSample);
  } catch (_) {
    schemaAcceptsLivePluginRecord = false;
  }
  record("host edit schema accepts live-plugin-record", schemaAcceptsLivePluginRecord);

  // Patch only the test process's new child agents so followup does not call a real model.
  const agentsSvc = ctx.get("agents");
  const created = [];
  const realCreate = agentsSvc.create;
  agentsSvc.create = async function wrappedCreate(options) {
    const handle = await realCreate.call(this, options);
    if (typeof options?.sessionId === "string" && options.sessionId.startsWith("session-")) {
      const sent = [];
      Object.defineProperty(handle.agent, "followup", {
        configurable: true,
        writable: true,
        value: (message) => sent.push(message),
      });
      created.push({ options, handle, sent });
    }
    return handle;
  };

  const store = await import(pathToFileURL(path.join(APP, "node_modules/@deepseek-ai/dsh-session-store/lib/index.js")).href);
  const pluginIndex = await import(pathToFileURL(path.join(COPY, "lib/index.js")).href);
  record("plugin resolves appendPluginRecord from the Host", (await pluginIndex.resolvePluginRecordAppend()) === store.appendPluginRecord);

  // ── live assistant edit, model-facing chain, clear reasoning ──
  const parentId = `chat-edit-parent-${run}`;
  const parentHandle = await ctx.agents.create({ sessionId: parentId, meta: { cwd: HOME } });
  const parent = ctx.sessions.get(parentId);
  parent.append("turn/start", { turn: 1 });
  parent.append("user/message", { id: "user-1", role: "user", content: [{ type: "text", text: "first prompt" }], source: { kind: "user" } }, { surfaceOp: "append" });
  const oldStream = [
    { type: "chunk", chunk: { type: "block-start", index: 0, blockType: "reasoning" } },
    { type: "reasoning-chunks", index: 0, texts: ["stale reasoning"] },
    { type: "chunk", chunk: { type: "block-end", index: 0, block: { type: "reasoning", text: "stale reasoning" } } },
    { type: "text-chunks", index: 1, texts: ["original answer"] },
  ];
  const originalAssistant = parent.append(
    "assistant/message",
    {
      turn: 1,
      step: 1,
      message: {
        id: "assistant-1",
        role: "assistant",
        content: [{ type: "reasoning", text: "stale reasoning" }, { type: "text", text: "original answer" }],
        source: { kind: "model", provider: "test", model: "test", replayState: { signature: "stale" } },
      },
      stream: oldStream,
    },
    { surfaceOp: "append" },
  );
  parent.append("turn/end", { turn: 1, reason: { kind: "completed" } });
  await ctx.sessions.flush(parent);

  const before = parent.log.length;
  const firstEdit = await svc.edit(parentId, originalAssistant.seq, "EDITED ASSISTANT", true);
  record("live assistant edit succeeds", firstEdit.ok === true && firstEdit.mode === "live-plugin-record" && firstEdit.modelVisible === true && firstEdit.reasoningCleared === true, firstEdit);

  const appended = parent.log.slice(before);
  const row = appended.find((event) => event.type === "plugin:message-edit/rewrite");
  record("rewrite persisted as an ignorable plugin record", appended.length === 1 && row?.ignorable === true && row?.data?.targetSeq === originalAssistant.seq && store.pluginRecordOf(row) !== undefined, {
    appended: appended.map((event) => ({ type: event.type, seq: event.seq, ignorable: event.ignorable })),
  });
  const assistantInModel = parent.deriveMessages().find((message) => message.id === "assistant-1");
  const projectedLive = assistantInModel;
  record(
    "live model projection sees corrected assistant content in place",
    projectedLive?.role === "assistant" && projectedLive?.id === "assistant-1" && pluginIndex.textOf(projectedLive.content) === "EDITED ASSISTANT" &&
      !projectedLive.content.some((block) => block.type === "reasoning") && !("replayState" in projectedLive.source) &&
      pluginIndex.textOf(assistantInModel?.content) === "EDITED ASSISTANT",
    { projected: projectedLive?.content, source: projectedLive?.source, modelSaw: assistantInModel?.content },
  );
  const secondEdit = await svc.edit(parentId, originalAssistant.seq, "EDITED TWICE", false);
  record("re-edit chains and does not resurrect cleared reasoning", secondEdit.ok === true && secondEdit.content.length === 1 && secondEdit.reasoningCleared === false && pluginIndex.textOf(parent.deriveMessages().find((message) => message.id === "assistant-1")?.content) === "EDITED TWICE", {
    content: secondEdit.content,
    mode: secondEdit.mode,
  });
  record("original event remains untouched for audit", pluginIndex.textOf(parent.deriveMessages().find((message) => message.id === "assistant-1")?.content) === "EDITED TWICE" && originalAssistant.data.message.content[0].type === "reasoning", {
    rawFirstBlock: originalAssistant.data.message.content[0].type,
  });

  // ── edit the second prompt: fork includes corrected assistant message ──
  parent.append("turn/start", { turn: 2 });
  const secondPrompt = parent.append("user/message", { id: "user-2", role: "user", content: [{ type: "text", text: "second prompt" }], source: { kind: "user" } }, { surfaceOp: "append" });
  await ctx.sessions.flush(parent);
  const fork = await svc.resolve(parentId, secondPrompt.seq, "REWRITTEN SECOND PROMPT", undefined);
  record("prompt edit forks on DSH 0.3 with repaired buildForkSeed/Agent APIs", fork.ok === true && fork.mode === "fork" && fork.oldSessionId === parentId && typeof fork.childId === "string", fork);
  if (fork.ok === true) {
    const made = created.find((item) => item.options.sessionId === fork.childId);
    const child = made?.handle?.agent?.session;
    const inheritedAssistant = child?.deriveMessages().find((message) => message.id === "assistant-1");
    record("fork seed is accepted by the real runtime", child !== undefined && Array.isArray(made.options.seed), {
      seedLength: made?.options?.seed?.length,
      inheritedEventCount: made?.options?.inheritedEventCount,
      endSeed: child?.log.find((event) => event.type === "session/end-seed"),
    });
    record(
      "assistant rewrite survives the prompt fork and reasoning stream is cleaned",
      pluginIndex.textOf(inheritedAssistant?.content) === "EDITED TWICE" &&
        !inheritedAssistant?.content?.some((block) => block.type === "reasoning") &&
        !("replayState" in (inheritedAssistant?.source ?? {})),
      { inheritedAssistant: inheritedAssistant?.content, source: inheritedAssistant?.source, childEvents: child?.log.map((event) => event.type) },
    );
    record("fork followup carries rewritten user prompt", made?.sent?.length === 1 && pluginIndex.textOf(made.sent[0].content) === "REWRITTEN SECOND PROMPT" && made.sent[0].role === "user", {
      sent: made?.sent?.map((message) => ({ role: message.role, content: message.content })),
    });
    await ctx.sessions.flush(child);
    const deleted = await svc.detach(parentId);
    const oldArtifacts = await findSessionDirs(path.join(HOME, "sessions"), parentId);
    const oldAgentGone = ctx.agents.get(parentId) === undefined;
    const oldSessionGone = ctx.sessions.get(parentId) === undefined;
    record("detach deletes the superseded session", deleted.ok === true && deleted.deleted === true && oldAgentGone && oldSessionGone && oldArtifacts.length === 0, {
      result: deleted,
      oldAgentGone,
      oldSessionGone,
      oldArtifacts,
    });
    record("replacement child remains live with rewritten prompt", ctx.agents.get(fork.childId) !== undefined && ctx.sessions.get(fork.childId) !== undefined, {
      childAlive: ctx.agents.get(fork.childId) !== undefined,
    });
    await made?.handle?.dispose?.().catch(() => {});
  }

  // ── edit a first prompt with an inline image: fresh child + real admission ──
  const imageParentId = `chat-edit-image-parent-${run}`;
  const imageHandle = await ctx.agents.create({ sessionId: imageParentId, meta: { cwd: HOME } });
  const imageSession = ctx.sessions.get(imageParentId);
  imageSession.append("turn/start", { turn: 1 });
  const imagePrompt = imageSession.append("user/message", { id: "image-user-1", role: "user", content: [{ type: "text", text: "original image prompt" }], source: { kind: "user" } }, { surfaceOp: "append" });
  await ctx.sessions.flush(imageSession);
  const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
  const fresh = await svc.resolve(imageParentId, imagePrompt.seq, "prompt with image", [{ type: "image", mediaType: "image/png", data: png, name: "pixel.png" }]);
  const freshMade = fresh.ok === true ? created.find((item) => item.options.sessionId === fresh.childId) : undefined;
  const sentContent = freshMade?.sent?.[0]?.content ?? [];
  record("prompt edit can add an inline image through real attachment admission", fresh.ok === true && fresh.mode === "fresh" && sentContent.some((block) => block.type === "image" && typeof block.attachment?.attachmentId === "string") && pluginIndex.textOf(sentContent) === "prompt with image", fresh.ok ? {
    mode: fresh.mode,
    contentKinds: sentContent.map((block) => block.type),
    attachmentId: sentContent.find((block) => block.type === "image")?.attachment?.attachmentId,
  } : fresh);
  if (fresh.ok === true) {
    await svc.detach(imageParentId);
    await freshMade?.handle?.dispose?.().catch(() => {});
  }
  await imageHandle.dispose().catch(() => {});

  // ── cold persisted edit ──
  const coldId = `chat-edit-cold-${run}`;
  const coldHandle = await ctx.agents.create({ sessionId: coldId, meta: { cwd: HOME } });
  const coldSession = ctx.sessions.get(coldId);
  const coldOriginal = coldSession.append("user/message", { id: "cold-user", role: "user", content: [{ type: "text", text: "cold original" }], source: { kind: "user" } }, { surfaceOp: "append" });
  await ctx.sessions.flush(coldSession);
  await coldHandle.dispose();
  record("cold session is unloaded before direct persistence edit", ctx.agents.get(coldId) === undefined && ctx.sessions.get(coldId) === undefined);
  const coldEdit = await svc.edit(coldId, coldOriginal.seq, "cold corrected", false);
  record("cold edit appends a durable plugin record", coldEdit.ok === true && coldEdit.mode === "stored" && coldEdit.modelVisible === null, coldEdit);
  if (coldEdit.ok === true) {
    const observedCold = await ctx.sessionQuery.observeSession(coldId);
    const coldRow = observedCold.events.at(-1);
    record("cold row validates and projects as ignorable", coldRow?.type === "plugin:message-edit/rewrite" && coldRow?.ignorable === true && observedCold.events.some((event) => event.seq === coldOriginal.seq), {
      last: { type: coldRow?.type, ignorable: coldRow?.ignorable },
    });
    try {
      let observedResume = observedCold;
      let resumed;
      try {
        const compose = ctx.sessionController.agents;
        const composition = await compose.composeAgent(compose.presetForObservation(observedResume));
        resumed = await ctx.agents.resume({ resumeSessionId: coldId, setup: composition.setup });
        const event = resumed.agent.session.eventAt(coldOriginal.seq);
        const derived = resumed.agent.session.deriveEventMessage(event);
        record("reopened cold session exposes the corrected content to the model", pluginIndex.textOf(derived?.content) === "cold corrected" && derived?.role === "user", {
          derived: derived?.content,
        });
      } finally {
        await resumed?.dispose?.().catch(() => {});
        observedResume[Symbol.dispose]?.();
      }
    } catch (error) {
      record("reopened cold session exposes the corrected content to the model", false, { error: String(error?.stack || error).split("\n").slice(0, 6).join(" | ") });
    }
    const diagnostic = await fs.readFile(path.join(HOME, "chat-edit", "last-edit.json"), "utf8").catch(() => "");
    record("edit diagnostics are recorded under chat-edit", diagnostic.includes('"mode": "stored"'), { bytes: diagnostic.length });
  }
} catch (error) {
  record("probe completed without unexpected error", false, { error: String(error?.stack || error).split("\n").slice(0, 14).join(" | ") });
} finally {
  clearTimeout(deadline);
  try {
    await boot?.shutdown?.shutdown?.(0);
  } catch (_) {}
  await sleep(150);
  await fs.rm(HOME, { recursive: true, force: true }).catch(() => {});
}

const failed = checks.filter((item) => !item.passed);
console.log(`[SUMMARY] ${checks.length - failed.length}/${checks.length} passed`);
if (failed.length > 0) console.log("[FAILED]", failed.map((item) => item.name).join("; "));
process.exit(failed.length === 0 ? 0 : 1);
