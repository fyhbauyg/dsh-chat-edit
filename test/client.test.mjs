import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const source = await readFile(new URL("../lib/client.js", import.meta.url), "utf8");
let loaded = null;
globalThis.window = {
  __ModuleLoader__: {
    load(module) {
      loaded = module;
    },
  },
};
globalThis.document = {
  getElementById: () => null,
  querySelector: () => null,
  createElement: () => ({ dataset: {}, style: {}, set textContent(_) {}, remove() {} }),
  head: { appendChild() {} },
};
new Function(source)();
assert.ok(loaded, "bundle registered with module loader");
assert.equal(loaded.id, "dsh-chat-edit");

const stubs = {
  react: {
    createElement: () => null,
    useRef: (value) => ({ current: value ?? null }),
    useState: (value) => [typeof value === "function" ? value() : value, () => {}],
    useEffect: () => {},
    useLayoutEffect: () => {},
  },
  "react/jsx-runtime": { jsx: () => null, jsxs: () => null, Fragment: Symbol("Fragment") },
  "@deepseek-ai/dsh-client-ui-primitives": new Proxy({}, { get: () => () => null }),
  "@deepseek-ai/dsh-client-store": {
    createSnapshotStore(initial) {
      let value = initial;
      const listeners = new Set();
      return {
        getSnapshot: () => value,
        set(next) {
          value = next;
          for (const listener of [...listeners]) listener();
        },
        subscribe(listener) {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
      };
    },
  },
};
const mod = loaded.factory((id) => {
  if (!(id in stubs)) throw new Error(`unexpected require(${id})`);
  return stubs[id];
});
const { TYPERT_REMOTE, messageEditing } = mod.__internals;
const { EditSurface } = messageEditing;

const textContent = (text) => [{ type: "text", text }];
const textOf = (content) => (content ?? []).filter((b) => b?.type === "text").map((b) => b.text).join("");
const assistantEvent = (seq, id, content, stream = []) => ({
  type: "assistant/message",
  seq,
  time: seq,
  surfaceOp: "append",
  data: { turn: 1, step: 1, stream, message: { id, role: "assistant", content, source: { kind: "model", provider: "p", model: "m", replayState: { old: true } } } },
});
const userEvent = (seq, text) => ({
  type: "user/message",
  seq,
  time: seq,
  surfaceOp: "append",
  data: { id: `u-${seq}`, role: "user", content: textContent(text), source: { kind: "user" } },
});
const rewrite = (type, seq, targetSeq, content) => ({ type, seq, time: seq, ignorable: true, data: { targetSeq, content } });
const entry = (event) => ({ event });

function makeRawSource(entries) {
  let snapshot = { entries, hasMore: false, revision: 0, change: { kind: "replace", entries } };
  const listeners = new Set();
  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    listenerCount: () => listeners.size,
    publish(next, change = { kind: "replace", entries: next }) {
      snapshot = { entries: next, hasMore: false, revision: snapshot.revision + 1, change };
      for (const listener of [...listeners]) listener();
    },
  };
}

test("one Remote manifest exposes resolve/detach/edit under chatEdit", () => {
  assert.equal(TYPERT_REMOTE.package, "dsh-chat-edit");
  assert.deepEqual(
    TYPERT_REMOTE.descriptors.map((d) => `${d.service}/${d.method}:${d.parameters.map((p) => p.name).join(",")}`),
    [
      "chatEdit/resolve:sessionId,seq,text,attachments",
      "chatEdit/detach:sessionId",
      "chatEdit/edit:sessionId,seq,text,clearReasoning",
    ],
  );
  for (const d of TYPERT_REMOTE.descriptors) {
    assert.equal(d.id, `dsh-chat-edit#chatEdit/${d.method}`);
    assert.equal(d.namespace, "chatEdit");
  }
  const editResult = TYPERT_REMOTE.descriptors[2].result.create();
  const base = { ok: true, kind: "assistant", seq: 1, replaced: true, content: textContent("x"), modelVisible: true, reasoningCleared: false };
  for (const mode of ["live-plugin-record", "live", "live-marked", "stored"]) editResult.parse({ ...base, mode });
  assert.throws(() => editResult.parse({ ...base, mode: "unknown" }));
  assert.doesNotThrow(() => editResult.parse({ ok: false, error: "nope" }));
});

test("combined client installs both edit surfaces, mounts once and cleans up", async () => {
  const registered = [];
  const injections = [];
  const effects = [];
  const localeRegistered = [];
  const calls = [];
  const remoteApi = {
    async resolve(...args) {
      calls.push(["resolve", ...args]);
      return { ok: true, value: { ok: true, mode: "fork", childId: "child-1", oldSessionId: "s1" } };
    },
    async detach(...args) {
      calls.push(["detach", ...args]);
      return { ok: true, value: { ok: true, deleted: true } };
    },
    async edit(...args) {
      calls.push(["edit", ...args]);
      return {
        ok: true,
        value: { ok: true, kind: "assistant", seq: args[1], replaced: true, content: textContent(args[2]), mode: "live-plugin-record", modelVisible: true, reasoningCleared: args[3] === true },
      };
    },
  };
  const raw = makeRawSource([entry(assistantEvent(0, "msg-1", textContent("original")))]);
  const binding = { eventSource: raw };
  const sessions = {
    binding(id) {
      return id === "s1" ? binding : undefined;
    },
  };
  let mounted;
  const ctx = {
    effect(fn) {
      const dispose = typeof fn === "function" ? fn() : undefined;
      if (typeof dispose === "function") effects.push(dispose);
      return () => {};
    },
    locale: {
      active: "zh-CN",
      register(ns, dict) {
        localeRegistered.push([ns, dict]);
        return () => {};
      },
      subscribe() {
        return () => {};
      },
    },
    get(key) {
      if (key === "sessions") return sessions;
      if (key === "remote.chatEdit") return remoteApi;
      return undefined;
    },
    remote: {
      async $mount(manifest) {
        mounted = manifest;
        return async () => {};
      },
    },
    slots: {
      register(options) {
        registered.push(options);
        return () => {};
      },
      inject(key, callback) {
        injections.push(key);
        const dispose = callback();
        return typeof dispose === "function" ? dispose : () => {};
      },
    },
  };
  await mod.apply(ctx);
  assert.equal(mounted, TYPERT_REMOTE);
  assert.deepEqual(localeRegistered.map(([ns]) => ns), ["chatEdit"]);
  assert.deepEqual(
    registered.map((r) => `${r.name}:${r.key ?? r.id}`).sort(),
    [
      "conversation.chat.assistant-actions:chat-edit",
      "conversation.chat.node:steering",
      "conversation.chat.node:user",
      "conversation.input.overlay:chat-edit-dialog",
    ],
  );
  assert.deepEqual(injections.sort(), [
    "conversation.chat.assistant-actions",
    "conversation.chat.node",
    "conversation.chat.node",
    "conversation.input.overlay",
  ]);

  // Prompt-edit node uses the same mounted chatEdit Remote.
  const userSlot = registered.find((r) => r.name === "conversation.chat.node" && r.key === "user");
  const promptProps = userSlot.inject("s1");
  const promptResult = await promptProps.resolve(0, "new prompt", undefined);
  assert.equal(promptResult.value.childId, "child-1");
  assert.deepEqual(calls.at(-1), ["resolve", "s1", 0, "new prompt", undefined]);
  assert.equal((await promptProps.detach("s1")).ok, true);
  assert.deepEqual(calls.at(-1), ["detach", "s1"]);

  // Assistant overlay turns the appended plugin record into in-place content.
  assert.equal(sessions.binding("s1"), binding);
  assert.notEqual(binding.eventSource, raw);
  const overlay = binding.eventSource;
  raw.publish([entry(assistantEvent(0, "msg-1", textContent("original"))), entry(rewrite("plugin:message-edit/rewrite", 1, 0, textContent("edited")))], {
    kind: "append",
    entries: [entry(rewrite("plugin:message-edit/rewrite", 1, 0, textContent("edited")))],
  });
  let entries = overlay.getSnapshot().entries;
  assert.equal(entries.length, 1);
  assert.equal(textOf(entries[0].event.data.message.content), "edited");
  assert.equal(overlay.lookupAssistant("msg-1").content[0].text, "edited");

  // Legacy event type and user messages still render in place; bookkeeping rows stay hidden.
  raw.publish([entry(userEvent(10, "old")), entry(rewrite("message-edit/rewrite", 11, 10, textContent("new")))]);
  entries = overlay.getSnapshot().entries;
  assert.equal(entries.length, 1);
  assert.equal(entries[0].event.type, "user/message");
  assert.equal(textOf(entries[0].event.data.content), "new");

  // Clear-thinking edit removes the streamed reasoning record from display.
  const stream = [
    { type: "chunk", chunk: { type: "block-start", index: 0, blockType: "reasoning" } },
    { type: "reasoning-chunks", index: 0, texts: ["old"] },
    { type: "chunk", chunk: { type: "block-end", index: 0, block: { type: "reasoning", text: "old" } } },
    { type: "text-chunks", index: 1, texts: ["answer"] },
  ];
  const reasoningMessage = assistantEvent(20, "msg-think", [{ type: "reasoning", text: "old" }, { type: "text", text: "old answer" }], stream);
  raw.publish([entry(reasoningMessage), entry(rewrite("plugin:message-edit/rewrite", 21, 20, textContent("corrected")))]);
  const shown = overlay.getSnapshot().entries[0].event;
  assert.equal(shown.data.message.content.length, 1);
  assert.equal(shown.data.stream.length, 1);
  assert.equal(shown.data.stream[0].type, "text-chunks");

  // Assistant dialog resolves the latest edited content, forwards clearReasoning,
  // accepts live-plugin-record from the Host, and updates the feed immediately.
  const surface = new EditSurface(ctx, "s1", () => remoteApi);
  surface.open({ messageId: "msg-think" });
  assert.equal(surface.dialog.state.getSnapshot().text, "corrected");
  surface.dialog.edit({ text: "final answer", clearReasoning: true });
  await surface.dialog.submitDraft();
  assert.deepEqual(calls.at(-1), ["edit", "s1", 20, "final answer", true]);
  assert.equal(surface.dialog.state.getSnapshot().target, null);
  assert.equal(surface.dialog.state.getSnapshot().toast, 1);
  assert.equal(textOf(overlay.editedContent(20)), "final answer");

  // Tool-call messages are disabled with a reason; ordinary text stays editable.
  raw.publish([
    entry(assistantEvent(30, "msg-tool", [{ type: "tool-call", id: "t1", name: "bash", arguments: "{}" }])),
    entry(assistantEvent(31, "msg-plain", textContent("plain"))),
  ]);
  assert.deepEqual(surface.editable("msg-tool"), { editable: false, reason: "tools" });
  assert.deepEqual(surface.editable("msg-plain"), { editable: true, reason: null });

  const { label } = messageEditing;
  const savedLanguage = globalThis.navigator;
  Object.defineProperty(globalThis, "navigator", { value: { language: "zh-CN" }, configurable: true, writable: true });
  assert.equal(label((key) => key, "action.edit"), "编辑消息");
  Object.defineProperty(globalThis, "navigator", { value: { language: "en-US" }, configurable: true, writable: true });
  assert.equal(label((key) => key, "action.edit"), "Edit message");
  Object.defineProperty(globalThis, "navigator", { value: savedLanguage, configurable: true, writable: true });

  for (const dispose of effects) {
    try {
      await dispose();
    } catch (_) {}
  }
  assert.equal(sessions.__dshChatEditPatched, false);
  assert.equal(binding.eventSource, raw);
  assert.equal(raw.listenerCount(), 0);
});
