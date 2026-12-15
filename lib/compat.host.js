/**
 * DSH 0.3 Host compatibility helpers shared by prompt branching and message
 * projections. This module stays synchronous at evaluation time; runtime
 * packages are resolved lazily when a session operation needs them.
 */

/** Event types written by dsh-message-edit before and after DSH 0.3. */
export const REWRITE_EVENT_TYPE = "message-edit/rewrite";
export const PLUGIN_REWRITE_EVENT_TYPE = "plugin:message-edit/rewrite";
export const REWRITE_EVENT_TYPES = Object.freeze([REWRITE_EVENT_TYPE, PLUGIN_REWRITE_EVENT_TYPE]);

let forkSeedBuilderPromise;

async function getForkSeedBuilder() {
  if (forkSeedBuilderPromise) return forkSeedBuilderPromise;
  forkSeedBuilderPromise = (async () => {
    try {
      // DSH 0.3 exports buildForkSeed from the package root. The older
      // "@deepseek-ai/dsh-session/fork" subpath is no longer exported.
      const mod = await import("@deepseek-ai/dsh-session");
      return typeof mod.buildForkSeed === "function" ? mod.buildForkSeed : null;
    } catch (error) {
      if (error?.code !== "ERR_MODULE_NOT_FOUND" && error?.code !== "ERR_PACKAGE_PATH_NOT_EXPORTED") {
        throw error;
      }
      return null;
    }
  })();
  return forkSeedBuilderPromise;
}

/**
 * Build the inherited prefix, synthetic end-seed marker and open-turn closers
 * for a child session. DSH 0.3's buildForkSeed already produces the complete
 * seed; inheritedEventCount remains the inclusive cut (boundary + 1), not the
 * seed length including synthetic closers.
 *
 * @param {Array} events - committed parent events.
 * @param {number|null} boundary - inclusive source event seq to inherit.
 * @returns {Promise<{seed: Array, inheritedEventCount: number}>}
 */
export async function buildPlatformSeed(events, boundary) {
  if (boundary === null) {
    return { seed: [], inheritedEventCount: 0 };
  }
  if (!Array.isArray(events) || !Number.isSafeInteger(boundary) || boundary < 0 || boundary >= events.length || events[boundary]?.seq !== boundary) {
    throw new Error(`Invalid prompt edit boundary: ${String(boundary)}`);
  }
  const builder = await getForkSeedBuilder();
  if (typeof builder !== "function") {
    throw new Error("This DSH runtime does not export buildForkSeed from @deepseek-ai/dsh-session");
  }
  return {
    seed: builder(events, boundary),
    inheritedEventCount: boundary + 1,
  };
}

function withoutReasoningStream(data, content) {
  if (!Array.isArray(data && data.stream)) return null;
  if (content.some((block) => block && block.type === "reasoning")) return null;
  const stream = data.stream.filter((entry) => {
    const chunk = entry && entry.chunk;
    if (entry && entry.type === "reasoning-chunks") return false;
    if (chunk && chunk.type === "block-start" && chunk.blockType === "reasoning") return false;
    if (chunk && chunk.type === "block-end" && chunk.block && chunk.block.type === "reasoning") return false;
    return true;
  });
  return stream.length === data.stream.length ? null : stream;
}

function withoutReplayState(message) {
  if (!message || typeof message !== "object" || !message.source || typeof message.source !== "object") return message;
  if (!Object.hasOwn(message.source, "replayState")) return message;
  const { replayState: _stale, ...source } = message.source;
  return { ...message, source };
}

/**
 * Carry assistant-message rewrites that were recorded after the fork boundary
 * into the child's inherited events. This is what lets a user edit an earlier
 * prompt without losing later assistant edits from the same inherited history.
 * Only plugin rewrite rows are considered; arbitrary ignorable plugin data is
 * never interpreted as a rewrite.
 *
 * @param {Array} seed - seed built by buildPlatformSeed.
 * @param {Array} parentEvents - full committed parent log.
 * @returns {Array} a new seed array; input events are not mutated.
 */
export function applyInheritedEdits(seed, parentEvents) {
  if (!Array.isArray(seed) || seed.length === 0) return seed;
  if (!Array.isArray(parentEvents)) return seed;

  const decisions = new Map();
  for (const event of parentEvents) {
    if (!event || event.ignorable !== true || !REWRITE_EVENT_TYPES.includes(event.type)) continue;
    const data = event.data;
    if (!data || !Array.isArray(data.content) || data.content.length === 0) continue;
    if (!Number.isSafeInteger(data.targetSeq) || data.targetSeq < 0) continue;
    decisions.set(data.targetSeq, data.content);
  }
  if (decisions.size === 0) return seed;

  return seed.map((event) => {
    if (event === null || typeof event !== "object") return event;
    const content = decisions.get(event.seq);
    if (content === undefined) return event;
    const data = event.data;
    if (event.type === "assistant/message" && data && data.message) {
      const stream = withoutReasoningStream(data, content);
      const message = withoutReplayState({ ...data.message, content });
      return {
        ...event,
        data: {
          ...data,
          message,
          ...(stream === null ? {} : { stream }),
        },
      };
    }
    if (event.type === "user/message" && data) {
      return { ...event, data: { ...data, content } };
    }
    return event;
  });
}

/**
 * Strict Typert codec with a single-instance schema factory. `encode` makes
 * the declared result schema run at the gateway, so the Host cannot return a
 * shape its own face does not declare.
 */
export function strictCodec(typeSymbol, createSchema) {
  const schema = createSchema();
  return {
    mode: "strict",
    typeSymbol,
    create: () => schema,
    schema,
    encode: (value) => schema.parse(value),
  };
}
