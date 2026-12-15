/**
 * Pure model-visible rewrite logic shared by the Host service and tests.
 *
 * The durable log is append-only. An assistant edit is recorded as an
 * `ignorable` plugin event and interpreted by the registered message
 * projection, which replaces the content at the original sequence while
 * preserving role, message id and other fields.
 */
import { REWRITE_EVENT_TYPE, PLUGIN_REWRITE_EVENT_TYPE, REWRITE_EVENT_TYPES } from "./compat.host.js";

export { REWRITE_EVENT_TYPE, PLUGIN_REWRITE_EVENT_TYPE, REWRITE_EVENT_TYPES };

export function isRewriteEventType(type) {
  return type === REWRITE_EVENT_TYPE || type === PLUGIN_REWRITE_EVENT_TYPE;
}

/** Message-producing event types that may join the model-visible surface. */
const SURFACE_EVENT_TYPES = new Set([
  "system/message",
  "developer/message",
  "user/message",
  "assistant/message",
  "tool/result",
]);

export function isSurfaceEvent(event) {
  return SURFACE_EVENT_TYPES.has(event?.type) && event.surfaceOp !== undefined;
}

export function isAppendSurfaceEvent(event) {
  return isSurfaceEvent(event) && event.surfaceOp === "append";
}

/**
 * Map every current surface node to the append-origin event seq it presents.
 * Positional replacements (rewind/compaction) are not editable origins.
 * @returns {Map<number, number>}
 */
export function surfaceOriginMap(events) {
  const origins = new Map();
  for (const event of events) {
    if (!isSurfaceEvent(event)) continue;
    const op = event.surfaceOp;
    if (op === "append") {
      origins.set(event.seq, event.seq);
      continue;
    }
    for (let seq = op.startSeq; seq <= op.endSeq; seq += 1) origins.delete(seq);
    origins.set(event.seq, null);
  }
  const resolved = new Map();
  for (const [node, origin] of origins) {
    if (origin !== null) resolved.set(node, origin);
  }
  return resolved;
}

export function currentNodeForOrigin(events, originSeq) {
  let found;
  for (const [node, origin] of surfaceOriginMap(events)) {
    if (origin === originSeq) found = node;
  }
  return found;
}

/** Text content of a message content block array. */
export function textOf(content) {
  if (!Array.isArray(content)) return "";
  return content
    .filter((block) => block && block.type === "text" && typeof block.text === "string")
    .map((block) => block.text)
    .join("");
}

/** Tool-call pairing must survive an edit, so messages carrying tools stay locked. */
export function hasToolUse(content) {
  if (!Array.isArray(content)) return false;
  return content.some((block) => block && typeof block.type === "string" && block.type.startsWith("tool"));
}

function sourceMessage(event) {
  if (event?.type === "user/message") return event.data;
  if (event?.type === "assistant/message") return event.data?.message;
  return undefined;
}

function nodeContent(event) {
  return sourceMessage(event)?.content ?? null;
}

function isIndex(value) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && !Object.is(value, -0);
}

function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function assertContentBlocks(content, subject = REWRITE_EVENT_TYPE) {
  if (!Array.isArray(content) || content.length === 0) {
    throw new Error(`${subject} content must be a nonempty block array`);
  }
  for (const block of content) {
    if (!isRecord(block) || typeof block.type !== "string" || block.type === "") {
      throw new Error(`${subject} content blocks must be typed JSON objects`);
    }
  }
  return content;
}

/**
 * Pure interpreter for rewrite records. Repeated edits chain through the
 * context's current projected message; only content and provider replay state
 * are changed. An unresolvable target is a safe no-op for windowed replays.
 */
export const messageEditProjection = {
  type: REWRITE_EVENT_TYPE,
  project(event, context) {
    const data = event?.data;
    if (!isRecord(data)) throw new Error(`${REWRITE_EVENT_TYPE}: data must be an object`);
    assertContentBlocks(data.content);
    if (!isIndex(data.targetSeq)) {
      throw new Error(`${REWRITE_EVENT_TYPE}: targetSeq must be a non-negative safe integer`);
    }
    const targetSeq = data.targetSeq;
    if (!new Set(context.nodes).has(targetSeq)) return new Map();
    const source = context.events[targetSeq - context.baseSeq];
    if (source === undefined || !isSurfaceEvent(source)) return new Map();
    const previous = context.messages.get(targetSeq) ?? sourceMessage(source);
    if (!isRecord(previous)) return new Map();

    // A changed message must not replay the original provider signatures.
    const projected = { ...previous, content: data.content };
    if (isRecord(previous.source)) {
      const { replayState: _stale, ...sourceFields } = previous.source;
      projected.source = sourceFields;
    }
    return new Map([[targetSeq, Object.freeze(projected)]]);
  },
};

/**
 * Build replacement content from the current visible content. Non-text blocks
 * survive; `clearReasoning` additionally drops the message's reasoning blocks.
 */
export function composeContent(current, text, options = {}) {
  const dropReasoning = options.clearReasoning === true;
  const nonText = Array.isArray(current)
    ? current.filter((block) => block && block.type !== "text" && !(dropReasoning && block.type === "reasoning"))
    : [];
  return [...nonText, { type: "text", text }];
}

/** Newest rewrite for one message, or the original content when none exists. */
export function effectiveContent(events, seq, target) {
  let content;
  for (const event of events ?? []) {
    if (!isRewriteEventType(event?.type)) continue;
    const data = event.data;
    if (data?.targetSeq !== seq) continue;
    if (!Array.isArray(data.content) || data.content.length === 0) continue;
    content = data.content;
  }
  return content ?? nodeContent(target) ?? [];
}
