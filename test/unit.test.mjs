import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  REWRITE_EVENT_TYPE,
  PLUGIN_REWRITE_EVENT_TYPE,
  composeContent,
  effectiveContent,
  hasToolUse,
  isAppendSurfaceEvent,
  messageEditProjection,
  surfaceOriginMap,
  textOf,
} from "../lib/message-projection.js";
import { applyInheritedEdits } from "../lib/compat.host.js";

const append = (seq, type, data) => ({ type, seq, time: seq, surfaceOp: "append", data });
const user = (seq, text) =>
  append(seq, "user/message", { id: `u${seq}`, role: "user", content: [{ type: "text", text }], source: { kind: "user" } });
const assistant = (seq, text, id = `m${seq}`, blocks = undefined, source = undefined) =>
  append(seq, "assistant/message", {
    turn: 1,
    step: 1,
    stream: [],
    message: {
      id,
      role: "assistant",
      content: blocks ?? [{ type: "text", text }],
      source: source ?? { kind: "model", provider: "p", model: "m" },
    },
  });

test("package is one DSH 0.3 bundle named dsh-chat-edit", async () => {
  const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
  assert.equal(pkg.name, "dsh-chat-edit");
  assert.equal(pkg.version, "2026.12.8");
  assert.equal(pkg.engines.dsh, "^0.3.0-rc.1");
  assert.equal(pkg.dsh.bundle.patch, "./cordis.patch.yml");
  assert.equal(pkg.exports["./typert"].default, "./lib/typert.host.js");
  const patch = await readFile(new URL("../cordis.patch.yml", import.meta.url), "utf8");
  assert.match(patch, /id: chat-edit/);
  assert.match(patch, /name: dsh-chat-edit/);
});

test("surface origins ignore replacements and follow appended prefixes", () => {
  assert.deepEqual([...surfaceOriginMap([user(0, "a"), assistant(1, "b")])], [[0, 0], [1, 1]]);
  assert.equal(surfaceOriginMap([user(0, "a"), assistant(1, "b"), { type: "user/message", seq: 2, surfaceOp: { op: "replace", startSeq: 0, endSeq: 1 } }]).size, 0);
  assert.equal(isAppendSurfaceEvent(user(0, "a")), true);
  assert.equal(isAppendSurfaceEvent({ ...user(0, "a"), surfaceOp: { op: "replace", startSeq: 0, endSeq: 0 } }), false);
});

test("projection replaces content in place, keeps identity and drops replay state", () => {
  const events = [user(0, "question"), assistant(1, "WRONG", "m-1", undefined, { kind: "model", provider: "p", model: "m", replayState: { signature: "stale" } })];
  const projection = messageEditProjection;
  const context = { nodes: [0, 1], events, baseSeq: 0, messages: new Map() };
  const projected = projection.project({ type: REWRITE_EVENT_TYPE, data: { targetSeq: 1, content: [{ type: "text", text: "RIGHT" }] } }, context);
  assert.equal(projected.size, 1);
  const message = projected.get(1);
  assert.equal(message.role, "assistant");
  assert.equal(message.id, "m-1");
  assert.equal(textOf(message.content), "RIGHT");
  assert.equal("replayState" in message.source, false);
  assert.equal(events[1].data.message.content[0].text, "WRONG");
  const chained = projection.project({ type: PLUGIN_REWRITE_EVENT_TYPE, data: { targetSeq: 1, content: [{ type: "text", text: "SECOND" }] } }, { ...context, messages: projected });
  assert.equal(textOf(chained.get(1).content), "SECOND");
  assert.equal(chained.get(1).id, "m-1");
  const userProjected = projection.project({ type: REWRITE_EVENT_TYPE, data: { targetSeq: 0, content: [{ type: "text", text: "reworded" }] } }, context);
  assert.equal(userProjected.get(0).role, "user");
});

test("projection rejects malformed payloads but ignores out-of-window targets", () => {
  const context = { nodes: [0], events: [user(0, "q")], baseSeq: 0, messages: new Map() };
  const reject = (data, pattern) => assert.throws(() => messageEditProjection.project({ type: REWRITE_EVENT_TYPE, data }, context), pattern);
  reject({ targetSeq: 0 }, /content must be a nonempty block array/);
  reject({ targetSeq: 0, content: [] }, /content must be a nonempty block array/);
  reject({ targetSeq: 0, content: [{}] }, /typed JSON objects/);
  reject({ targetSeq: -1, content: [{ type: "text" }] }, /targetSeq must be a non-negative safe integer/);
  reject({ targetSeq: 0.5, content: [{ type: "text" }] }, /targetSeq must be a non-negative safe integer/);
  assert.deepEqual([...messageEditProjection.project({ type: REWRITE_EVENT_TYPE, data: { targetSeq: 5, content: [{ type: "text", text: "x" }] } }, context)], []);
  assert.deepEqual([...messageEditProjection.project({ type: REWRITE_EVENT_TYPE, data: { targetSeq: 0, content: [{ type: "text", text: "x" }] } }, { ...context, events: [], baseSeq: 10 })], []);
});

test("effectiveContent chains newest decisions and reads both event names", () => {
  const original = assistant(1, "original");
  const events = [
    original,
    { type: REWRITE_EVENT_TYPE, seq: 2, ignorable: true, data: { targetSeq: 1, content: [{ type: "text", text: "old" }] } },
    { type: PLUGIN_REWRITE_EVENT_TYPE, seq: 3, ignorable: true, data: { targetSeq: 1, content: [{ type: "text", text: "new" }] } },
  ];
  assert.equal(textOf(effectiveContent(events, 1, original)), "new");
  assert.equal(textOf(effectiveContent([original], 1, original)), "original");
});

test("composeContent preserves attachments and optionally removes reasoning", () => {
  const current = [
    { type: "reasoning", text: "old rationale" },
    { type: "image", attachment: { attachmentId: "img-1" } },
    { type: "text", text: "old" },
  ];
  assert.deepEqual(composeContent(current, "new"), [
    { type: "reasoning", text: "old rationale" },
    { type: "image", attachment: { attachmentId: "img-1" } },
    { type: "text", text: "new" },
  ]);
  assert.deepEqual(composeContent(current, "new", { clearReasoning: true }), [
    { type: "image", attachment: { attachmentId: "img-1" } },
    { type: "text", text: "new" },
  ]);
  assert.deepEqual(composeContent(undefined, "fresh"), [{ type: "text", text: "fresh" }]);
  assert.equal(hasToolUse([{ type: "tool-call", id: "t1" }]), true);
  assert.equal(hasToolUse([{ type: "tool-addition", toolName: "x" }]), true);
  assert.equal(hasToolUse([{ type: "text", text: "tool-call" }]), false);
});

test("inherited rewrite decisions are baked into fork seeds for DSH 0.3 seed shapes", () => {
  const seed = [
    { type: "user/message", seq: 0, data: { content: [{ type: "text", text: "q" }] } },
    {
      type: "assistant/message",
      seq: 1,
      data: {
        message: {
          id: "a1",
          role: "assistant",
          content: [{ type: "reasoning", text: "why" }, { type: "text", text: "original" }],
          source: { kind: "model", provider: "p", model: "m", replayState: { signature: "old" } },
        },
        stream: [
          { type: "chunk", chunk: { type: "block-start", index: 0, blockType: "reasoning" } },
          { type: "reasoning-chunks", index: 0, texts: ["why"] },
          { type: "chunk", chunk: { type: "block-end", index: 0, block: { type: "reasoning", text: "why" } } },
          { type: "text-chunks", index: 1, texts: ["original"] },
        ],
      },
    },
    { type: "session/end-seed", seq: 2, data: { inherited: true } },
    { type: "turn/end", seq: 3, data: { turn: 1, reason: { kind: "forked" } } },
  ];
  const decision = { type: PLUGIN_REWRITE_EVENT_TYPE, seq: 4, ignorable: true, data: { targetSeq: 1, content: [{ type: "text", text: "corrected" }] } };
  const baked = applyInheritedEdits(seed, [...seed, decision]);
  assert.equal(baked.length, seed.length);
  assert.equal(baked[0], seed[0]);
  assert.equal(baked[1].data.message.content[0].text, "corrected");
  assert.equal(baked[1].data.stream.length, 1);
  assert.equal("replayState" in baked[1].data.message.source, false);
  assert.equal(seed[1].data.message.content[0].type, "reasoning");
  assert.equal(seed[1].data.message.source.replayState.signature, "old");
  assert.equal(baked[2], seed[2]);
  assert.equal(baked[3], seed[3]);
});

test("inherited edits preserve kept reasoning and ignore non-rewrite plugin data", () => {
  const seed = [
    {
      type: "assistant/message",
      seq: 0,
      data: {
        message: { id: "a", role: "assistant", content: [{ type: "reasoning", text: "kept" }, { type: "text", text: "old" }] },
        stream: [{ type: "reasoning-chunks", index: 0, texts: ["kept"] }, { type: "text-chunks", index: 1, texts: ["old"] }],
      },
    },
  ];
  const decisions = [
    { type: REWRITE_EVENT_TYPE, seq: 1, ignorable: true, data: { targetSeq: 0, content: [{ type: "text", text: "v1" }] } },
    { type: PLUGIN_REWRITE_EVENT_TYPE, seq: 2, ignorable: true, data: { targetSeq: 0, content: [{ type: "reasoning", text: "kept" }, { type: "text", text: "v2" }] } },
    { type: "plugin:other/tool", seq: 3, ignorable: true, data: { targetSeq: 0, content: [{ type: "text", text: "WRONG" }] } },
  ];
  const baked = applyInheritedEdits(seed, decisions);
  assert.equal(textOf(baked[0].data.message.content), "v2");
  assert.equal(baked[0].data.message.content[0].type, "reasoning");
  assert.equal(baked[0].data.stream.length, 2);
  assert.equal(applyInheritedEdits(seed, [{ type: "assistant/message", seq: 0, data: { content: [] } }])[0].data.message.content[1].text, "old");
  assert.deepEqual(applyInheritedEdits([], decisions), []);
});
