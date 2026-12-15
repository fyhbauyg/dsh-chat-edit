window.__ModuleLoader__.load({
  id: "dsh-chat-edit",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;

    const React = require("react");

    function codec(schema) {
      return { mode: "strict", typeSymbol: "dsh-chat-edit", schema, create: () => schema, decode: (value) => schema.parse(value) };
    }

    const str = {
      parse(value) {
        if (typeof value !== "string") throw new TypeError("expected string");
        return value;
      },
    };
    const num = {
      parse(value) {
        if (typeof value !== "number" || !Number.isFinite(value)) throw new TypeError("expected number");
        return value;
      },
    };
    const literal = (expected) => ({
      parse(value) {
        if (value !== expected) throw new TypeError(`expected ${String(expected)}`);
        return value;
      },
    });
    const bool = {
      parse(value) {
        if (typeof value !== "boolean") throw new TypeError("expected boolean");
        return value;
      },
    };
    const oneOf = (values) => ({
      parse(value) {
        if (!values.includes(value)) throw new TypeError("unexpected value");
        return value;
      },
    });
    function obj(shape) {
      return {
        parse(value) {
          if (typeof value !== "object" || value === null || Array.isArray(value)) {
            throw new TypeError("expected object");
          }
          const out = {};
          for (const key of Object.keys(shape)) {
            if (!Object.hasOwn(value, key)) throw new TypeError(`missing field ${key}`);
            out[key] = shape[key].parse(value[key]);
          }
          return out;
        },
      };
    }
    function unionOf(...variants) {
      return {
        parse(value) {
          for (const variant of variants) {
            try {
              return variant.parse(value);
            } catch {
              // try next
            }
          }
          throw new TypeError("no union variant matched");
        },
      };
    }

    const resolveResult = unionOf(
      obj({ ok: literal(true), mode: oneOf(["fork", "fresh"]), childId: str, oldSessionId: str }),
      obj({ ok: literal(false), error: str }),
    );

    const detachResult = unionOf(
      obj({ ok: literal(true) }),
      obj({ ok: literal(false), error: str }),
    );

    /**
     * Tolerant validator for one attachment part: a durable reference kept from
     * the original message, or an inline image the host will store. Detailed
     * validation lives in the service, which can answer with a real message.
     */
    const attachmentParts = {
      parse(value) {
        if (!Array.isArray(value)) throw new TypeError("expected attachment parts array");
        for (const part of value) {
          if (part === null || typeof part !== "object" || Array.isArray(part)) {
            throw new TypeError("expected an attachment part object");
          }
        }
        return value;
      },
    };

    const TYPERT_REMOTE = {
      package: "dsh-chat-edit",
      descriptors: [
        {
          id: "dsh-chat-edit#chatEdit/resolve",
          service: "chatEdit",
          namespace: "chatEdit",
          method: "resolve",
          invocation: { kind: "direct" },
          parameters: [
            { name: "sessionId", wire: "sessionId", source: "json", codec: codec(str) },
            { name: "seq", wire: "seq", source: "json", codec: codec(num) },
            { name: "text", wire: "text", source: "json", codec: codec(str) },
            // Omitted (undefined) when the prompt's attachments are unchanged, so
            // a host that predates this parameter keeps accepting the call.
            { name: "attachments", wire: "attachments", source: "json", acceptsUndefined: true, codec: codec(attachmentParts) },
          ],
          result: codec(resolveResult),
        },
        {
          id: "dsh-chat-edit#chatEdit/detach",
          service: "chatEdit",
          namespace: "chatEdit",
          method: "detach",
          invocation: { kind: "direct" },
          parameters: [
            { name: "sessionId", wire: "sessionId", source: "json", codec: codec(str) },
          ],
          result: codec(detachResult),
        },
      ],
    };

    const DICTIONARY = {
      en: {
        editPrompt: "Edit prompt",
        copy: "Copy",
        copied: "Copied",
        cancel: "Cancel",
        update: "Update",
        updating: "Updating...",
        emptyPrompt: "Prompt cannot be empty",
        editPreserved: "preserved in edit",
        imageAttachment: "Image attachment",
        fileAttachment: "File attachment",
        serviceUnavailable: "Edit service unavailable",
        cannotLocate: "Cannot locate message position",
        resolveError: "Cannot resolve edit boundary",
        addImage: "+ Image",
        removeAttachment: "Remove",
        unsupportedImage: "Only PNG/JPEG/WebP/GIF images are supported",
        readingImage: "Reading image...",
      },
      ru: {
        editPrompt: "Редактировать промпт",
        copy: "Копировать",
        copied: "Скопировано",
        cancel: "Отмена",
        update: "Обновить",
        updating: "Обновление...",
        emptyPrompt: "Промпт не может быть пустым",
        editPreserved: "сохраняется при редактировании",
        imageAttachment: "Изображение",
        fileAttachment: "Файл",
        serviceUnavailable: "Сервис редактирования недоступен",
        cannotLocate: "Не удалось определить позицию сообщения",
        resolveError: "Ошибка определения границы редактирования",
        addImage: "+ Изображение",
        removeAttachment: "Удалить",
        unsupportedImage: "Поддерживаются только PNG/JPEG/WebP/GIF",
        readingImage: "Чтение изображения...",
      },
      zh: {
        editPrompt: "编辑提示词",
        copy: "复制",
        copied: "已复制",
        cancel: "取消",
        update: "更新",
        updating: "更新中...",
        emptyPrompt: "提示词不能为空",
        editPreserved: "编辑时保留",
        imageAttachment: "图片附件",
        fileAttachment: "文件附件",
        serviceUnavailable: "编辑服务不可用",
        cannotLocate: "无法定位消息位置",
        resolveError: "无法确定编辑边界",
        addImage: "＋ 图片",
        removeAttachment: "移除",
        unsupportedImage: "只支持 PNG/JPEG/WebP/GIF 图片",
        readingImage: "正在读取图片…",
      },
    };

    // ── merged assistant-message editor, scoped to avoid name collisions ──
    const messageEditing = (() => {
      const react_jsx_runtime = require("react/jsx-runtime");
      const react = require("react");
      const primitives = require("@deepseek-ai/dsh-client-ui-primitives");
      const store = require("@deepseek-ai/dsh-client-store");
		//#region codecs for the hand-written remote face
		/** One codec factory matching the host face: `create` builds, `decode` validates. */
		function codec(schema) {
			return {
				mode: "strict",
				typeSymbol: "dsh-chat-edit#chatEdit/edit:result",
				schema,
				create: () => schema,
				// The gateway only validates a result when the codec offers `decode`.
				decode: (value) => schema.parse(value)
			};
		}
		const str = {
			parse(value) {
				if (typeof value !== "string") throw new TypeError("expected string");
				return value;
			}
		};
		const num = {
			parse(value) {
				if (!Number.isSafeInteger(value) || value < 0) throw new TypeError("expected a non-negative safe integer");
				return value;
			}
		};
		const bool = {
			parse(value) {
				if (typeof value !== "boolean") throw new TypeError("expected boolean");
				return value;
			}
		};
		/** Result validator for messageEdit/edit. */
		const editResult = {
			parse(value) {
				if (typeof value !== "object" || value === null || Array.isArray(value)) {
					throw new TypeError("expected object");
				}
				if (value.ok === false) {
					if (typeof value.error !== "string") throw new TypeError("expected error string");
					return value;
				}
				if (value.ok !== true) throw new TypeError("expected ok boolean");
				if (typeof value.kind !== "string") throw new TypeError("expected kind");
				if (typeof value.seq !== "number") throw new TypeError("expected seq");
				if (!Array.isArray(value.content) || value.content.length === 0) {
					throw new TypeError("expected the written content blocks");
				}
				// The host schema declares these too; checking them here keeps the two
				// faces equally strict instead of relying on the host alone.
				if (typeof value.replaced !== "boolean") throw new TypeError("expected replaced boolean");
				if (value.mode !== "live-plugin-record" && value.mode !== "live" && value.mode !== "live-marked" && value.mode !== "stored") {
					throw new TypeError("expected a known mode");
				}
				if (value.modelVisible !== null && typeof value.modelVisible !== "boolean") {
					throw new TypeError("expected a nullable modelVisible");
				}
				if (typeof value.reasoningCleared !== "boolean") throw new TypeError("expected reasoningCleared boolean");
				return value;
			}
		};
		const TYPERT_REMOTE = {
			package: "dsh-chat-edit",
			descriptors: [
				{
					id: "dsh-chat-edit#chatEdit/edit",
					service: "chatEdit",
					namespace: "chatEdit",
					method: "edit",
					invocation: { kind: "direct" },
					// Same field names as the Host face: the parameter list is
					// both the JS call arity and the wire field set.
					parameters: [
						{ name: "sessionId", wire: "sessionId", source: "json", codec: codec(str) },
						{ name: "seq", wire: "seq", source: "json", codec: codec(num) },
						{ name: "text", wire: "text", source: "json", codec: codec(str) },
						{ name: "clearReasoning", wire: "clearReasoning", source: "json", codec: codec(bool) }
					],
					result: codec(editResult)
				}
			]
		};
		//#endregion

		//#region styles
		const CSS = ".dme_action{width:calc(28px + var(--dsh-content-font-delta,0px));height:calc(28px + var(--dsh-content-font-delta,0px));border-radius:var(--dsw-radius-sm);color:var(--dsw-alias-label-tertiary);cursor:pointer;background:0 0;border:none;justify-content:center;align-items:center;padding:6px;display:inline-flex}.dme_action svg{width:calc(15px + var(--dsh-content-font-delta,0px));height:calc(15px + var(--dsh-content-font-delta,0px))}.dme_action:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary)}.dme_action:disabled{cursor:default;opacity:.4}.dme_detail{box-sizing:border-box;border:.5px solid var(--dsw-alias-border-l4);border-radius:var(--dsw-radius-lg);background:var(--dsw-alias-bg-layer-1);width:100%;min-height:140px;max-height:340px;color:var(--dsw-alias-label-primary);font:inherit;field-sizing:content;resize:vertical;margin-top:4px;padding:12px 14px;font-size:14px;line-height:22px;display:block}.dme_detail:focus{border-color:var(--dsw-alias-border-l3);box-shadow:0 0 0 1px var(--dsw-alias-state-business-primary);outline:none}.dme_hint{color:var(--dsw-alias-label-caption);font-size:12px;line-height:18px;margin-bottom:10px}.dme_check{display:flex;gap:8px;align-items:center;margin-top:10px;color:var(--dsw-alias-label-secondary);font-size:13px;line-height:18px;cursor:pointer}.dme_check input{accent-color:var(--dsw-alias-state-business-primary)}.dme_footer{gap:10px;justify-content:flex-end;display:flex;width:100%}";
		function ensureStyles() {
			try {
				const tagId = "dsh-chat-edit/message-styles.css";
				if (typeof document === "undefined") return () => {};
				const existing = document.querySelector("style[data-plugin-css=" + JSON.stringify(tagId) + "]");
				if (existing !== null) return () => {};
				const tag = document.createElement("style");
				tag.dataset.plugin = "dsh-chat-edit";
				tag.dataset.pluginCss = tagId;
				tag.textContent = CSS;
				document.head.appendChild(tag);
				// Removing the tag on unload keeps the page clean across re-applies.
				return () => {
					try {
						tag.remove?.();
					} catch (_) {}
				};
			} catch (_) {
				return () => {};
			}
		}
		//#endregion

		//#region shared helpers
		const NS = "chatEdit";
		/** Plugin-owned event type carrying one rewrite decision (see lib/index.js). */
		const REWRITE_EVENT = "message-edit/rewrite";
		/**
		 * DSH 0.3.x records the same decision as a plugin record. The V3→V4 format
		 * migration renames legacy rows to this name, so the overlay must read both.
		 */
		const PLUGIN_REWRITE_EVENT = `plugin:${REWRITE_EVENT}`;
		const isRewriteEvent = (type) => type === REWRITE_EVENT || type === PLUGIN_REWRITE_EVENT;
		const zh = {
			"action.edit": "编辑消息",
			"dialog.title": "编辑助手消息",
			"dialog.hint": "保存后会追加一条改写记录：模型此后在原位置看到的（以及界面显示的都是）你改后的文本，角色与消息身份保持不变。原始文本仍保留在会话日志里。",
			"dialog.clearReasoning": "同时清空该条思考（旧推理会与新内容一起被模型读到，勾选可避免自相矛盾）",
			"submit": "保存",
			"submitting": "保存中…",
			"close": "取消",
			"toast.saved": "已保存修改",
			"toast.pendingReload": "已保存；该会话当前不在内存中，重新打开会话后模型才会看到修改",
			"error.unavailable": "这条消息暂不可编辑",
			"error.tools": "含工具调用的消息不可编辑"
		};
		const en = {
			"action.edit": "Edit message",
			"dialog.title": "Edit assistant message",
			"dialog.hint": "Saving appends a rewrite record: from then on the model sees—and the transcript shows—your text at that position, with the same role and message identity. The original text stays in the session log.",
			"dialog.clearReasoning": "Also clear this message's thinking (the model reads the old reasoning next to the new text; clearing avoids a contradiction)",
			"submit": "Save",
			"submitting": "Saving…",
			"close": "Cancel",
			"toast.saved": "Edit saved",
			"toast.pendingReload": "Saved; the session is not in memory right now, so the model sees the edit after it is reopened",
			"error.unavailable": "This message cannot be edited right now",
			"error.tools": "Messages containing tool calls cannot be edited"
		};
		/** Current UI language, best effort. */
		function preferredLanguage() {
			try {
				const raw = typeof navigator !== "undefined" && typeof navigator.language === "string" ? navigator.language.toLowerCase() : "";
				return raw.startsWith("zh") ? "zh" : "en";
			} catch (_) {
				return "en";
			}
		}
		/**
		 * Translate one key through the slot dictionary, falling back to a
		 * built-in label when the namespace is not registered (or when the
		 * translator echoes the key, as it does for a missing entry).
		 */
		function label(t, key) {
			const value = typeof t === "function" ? t(key) : key;
			if (typeof value === "string" && value !== key) return value;
			const lang = preferredLanguage();
			const fallback = lang === "zh" ? zh[key] : en[key];
			return fallback ?? key;
		}
		function textOf(content) {
			if (!Array.isArray(content)) return "";
			return content
				.filter((block) => block && block.type === "text" && typeof block.text === "string")
				.map((block) => block.text)
				.join("");
		}
		//#endregion

		//#region translated event source
		/**
		 * Drop the streamed record of a message's `reasoning` block.
		 *
		 * The transcript renders the thinking panel from the event's `data.stream`
		 * (the streamed block record), not from `message.content`, so clearing the
		 * reasoning block from the content alone leaves a stale "思考" row next to
		 * the corrected text. This is a display-side transform only: the durable log
		 * keeps the stream, and only unknown entries are left untouched.
		 * @param {Array|undefined} stream - the event's `data.stream`.
		 * @param {Array} content - the content that will be displayed.
		 * @returns {Array|undefined} the stream without its reasoning entries.
		 */
		function dropReasoningStream(stream, content) {
			if (!Array.isArray(stream)) return stream;
			if (content.some((block) => block?.type === "reasoning")) return stream;
			return stream.filter((entry) => {
				const chunk = entry?.chunk;
				if (entry?.type === "reasoning-chunks") return false;
				if (chunk?.type === "block-start" && chunk.blockType === "reasoning") return false;
				if (chunk?.type === "block-end" && chunk.block?.type === "reasoning") return false;
				return true;
			});
		}
		/**
		 * Per-session event-window overlay. Every `message-edit/rewrite` event in
		 * the log records one model-visible edit (`targetSeq` -> content); the
		 * overlay applies the newest decision to the target entry and drops the
		 * bookkeeping rows, so the conversation renders the edited message in
		 * place. The session log itself stays append-only, and the host projection
		 * gives the model the very same content.
		 */
		var TranslatedEventSource = class {
			raw;
			listeners = new Set();
			window = [];
			hasMore = false;
			revision = -1;
			/** origin seq -> edited text */
			overlay = new Map();
			/** assistant messageId -> { seq, content }, retained across window paging. */
			index = new Map();
			snapshot = { entries: [], hasMore: false, revision: 0, change: { kind: "replace", entries: [] } };
			constructor(raw) {
				this.raw = raw;
				this.accept(raw.getSnapshot());
				// Keep the raw subscription so disposal really detaches, and
				// never let a mirroring failure escape into the raw publisher.
				this.unsubscribeRaw = raw.subscribe(() => {
					try {
						this.accept(raw.getSnapshot());
					} catch (error) {
						console.error("[message-edit] mirroring the session feed failed:", error);
					}
				});
			}
			getSnapshot = () => this.snapshot;
			subscribe = (listener) => {
				this.listeners.add(listener);
				return () => {
					this.listeners.delete(listener);
				};
			};
			isTransient(entry) {
				return entry?.type === "transient";
			}
			accept(rawSnap) {
				if (rawSnap.revision === this.revision) return;
				// The first snapshot's entries are the authoritative window, whatever
				// kind of change it announces; treating it as a delta could truncate
				// the mirrored history.
				if (this.revision < 0) {
					this.rebuild(rawSnap);
					return;
				}
				const change = rawSnap.change;
				if (change.kind !== "append" && change.kind !== "prepend" && change.kind !== "settle-assistant") {
					this.rebuild(rawSnap);
					return;
				}
				if (rawSnap.revision !== this.revision + 1) {
					this.rebuild(rawSnap);
					return;
				}
				if (change.kind === "settle-assistant") {
					const entries = this.window.filter(
						(candidate) => !(this.isTransient(candidate) && candidate.event?.data?.attemptId === change.attemptId)
					);
					const entry = change.entry === void 0 ? void 0 : this.translate(change.entry);
					if (entry !== void 0) {
						const index = entries.findIndex((candidate) => candidate.event.seq > entry.event.seq);
						if (index < 0) entries.push(entry);
						else entries.splice(index, 0, entry);
					}
					this.window = entries;
					this.revision = rawSnap.revision;
					this.hasMore = rawSnap.hasMore;
					this.publish({
						kind: "settle-assistant",
						attemptId: change.attemptId,
						...(entry === void 0 ? {} : { entry })
					});
					return;
				}
				const page = change.entries ?? [];
				const harvested = this.harvest(page);
				if (harvested) {
					// A rewrite event can target a message earlier in the window,
					// so re-translate the whole window rather than only the page.
					this.rebuild(rawSnap);
					return;
				}
				// A malformed bookkeeping row must not become an `undefined` window
				// entry, so filter exactly like rebuild/republish do.
				const translated = page.map((entry) => this.translate(entry)).filter((entry) => entry !== void 0);
				this.window = change.kind === "prepend" ? [...translated, ...this.window] : [...this.window, ...translated];
				this.revision = rawSnap.revision;
				this.hasMore = rawSnap.hasMore;
				this.publish({ kind: change.kind, entries: translated });
			}
			rebuild(rawSnap) {
				const entries = rawSnap.entries ?? [];
				this.harvest(entries);
				this.window = entries.map((entry) => this.translate(entry)).filter((entry) => entry !== void 0);
				this.revision = rawSnap.revision;
				this.hasMore = rawSnap.hasMore;
				this.publish({ kind: "replace", entries: this.window });
			}
			/** Record the rewrite decisions carried by these entries; later ones win. */
			harvest(entries) {
				let found = false;
				for (const entry of entries ?? []) {
					const event = entry?.event;
					if (this.isTransient(entry) || !isRewriteEvent(event?.type)) continue;
					const data = event.data;
					if (typeof data?.targetSeq !== "number" || !Array.isArray(data.content) || data.content.length === 0) continue;
					this.overlay.set(data.targetSeq, data.content);
					found = true;
				}
				return found;
			}
			translate(entry) {
				if (this.isTransient(entry)) return entry;
				const event = entry.event;
				// Drop the plugin's own bookkeeping rows: the edit is rendered on
				// the target message, and the raw event must not become a chat row.
				if (isRewriteEvent(event.type)) return void 0;
				const content = this.overlay.get(event.seq);
				if (content === void 0) {
					this.remember(entry);
					return entry;
				}
				if (event.type === "user/message") {
					const translatedUser = { ...entry, event: { ...event, data: { ...event.data, content } } };
					this.remember(translatedUser);
					return translatedUser;
				}
				if (event.type === "assistant/message" && event.data?.message) {
					const stream = dropReasoningStream(event.data.stream, content);
					const translatedAssistant = {
						...entry,
						event: {
							...event,
							data: {
								...event.data,
								message: { ...event.data.message, content },
								// Keep the streamed record consistent with the content:
								// the thinking panel renders from here.
								...(stream === event.data.stream ? {} : { stream })
							}
						}
					};
					this.remember(translatedAssistant);
					return translatedAssistant;
				}
				this.remember(entry);
				return entry;
			}
			/** Record one saved edit and refresh the rendered feed immediately. */
			setEdit(seq, content) {
				if (typeof seq !== "number" || !Array.isArray(content) || content.length === 0) return;
				this.overlay.set(seq, content);
				this.republish();
			}
			/** Re-publish the current window with the current overlay. */
			republish() {
				this.window = this.window.map((entry) => this.translate(entry)).filter((entry) => entry !== void 0);
				this.publish({ kind: "replace", entries: this.window });
			}
			/** Remember one assistant message so it stays addressable after paging. */
			remember(entry) {
				try {
					const event = entry?.event;
					if (event?.type !== "assistant/message" || !event.data?.message) return;
					const id = event.data.message.id;
					if (typeof id !== "string" || id === "") return;
					this.index.set(id, {
						seq: event.seq,
						content: Array.isArray(event.data.message.content) ? event.data.message.content : []
					});
				} catch (_) {}
			}
			/** Locate one assistant message by its durable id, in or out of the loaded window. */
			lookupAssistant(messageId) {
				const found = this.index.get(messageId);
				if (found === void 0) return null;
				const content = this.overlay.get(found.seq) ?? found.content;
				return { seq: found.seq, content };
			}
			editedContent(seq) {
				return this.overlay.get(seq) ?? null;
			}
			publish(change) {
				this.snapshot = {
					entries: this.window,
					hasMore: this.hasMore,
					revision: this.revision,
					change
				};
				for (const listener of [...this.listeners]) {
					try {
						listener();
					} catch (error) {
						console.error("[message-edit] subscriber threw:", error);
					}
				}
			}
			dispose() {
				this.listeners.clear();
				try {
					this.unsubscribeRaw?.();
				} catch (_) {}
				this.unsubscribeRaw = void 0;
			}
		};
		//#endregion

		//#region dialog state
		const CLOSED = { target: null, text: "", submitting: false, failure: null, clearReasoning: false };
		var EditDialogController = class {
			submit;
			state = store.createSnapshotStore({ ...CLOSED, toast: 0 });
			generation = 0;
			toastSeq = 0;
			constructor(submit) {
				this.submit = submit;
			}
			open(target, text) {
				this.generation += 1;
				this.state.set({ ...CLOSED, target, text, toast: this.state.getSnapshot().toast });
			}
			dismiss() {
				this.generation += 1;
				this.state.set({ ...CLOSED, toast: this.state.getSnapshot().toast });
			}
			edit(draft) {
				const s = this.state.getSnapshot();
				if (s.target === null || s.submitting) return;
				this.state.set({ ...s, ...draft });
			}
			async submitDraft() {
				const s = this.state.getSnapshot();
				if (s.target === null || s.submitting) return;
				const generation = this.generation;
				this.state.set({ ...s, submitting: true, failure: null });
				// A throwing submit must never strand the dialog in "saving…".
				let result;
				try {
					result = await this.submit(s.target, s.text, s.clearReasoning === true);
				} catch (error) {
					result = { ok: false, error: String((error && error.message) || error) };
				}
				if (generation !== this.generation) return;
				if (result.ok) {
					this.dismiss();
					this.acknowledge(result.pendingReload === true);
					return;
				}
				this.state.set({
					...this.state.getSnapshot(),
					submitting: false,
					failure: result.error,
					toast: 0
				});
			}
			acknowledge(pendingReload = false) {
				this.toastSeq += 1;
				this.state.set({ ...this.state.getSnapshot(), toast: this.toastSeq, pendingReload });
			}
			dismissToast(seq) {
				const s = this.state.getSnapshot();
				if (s.toast === seq) this.state.set({ ...s, toast: 0 });
			}
			dismissFailure() {
				const s = this.state.getSnapshot();
				this.state.set({ ...s, failure: null });
			}
			dispose() {
				this.generation += 1;
				this.state.set({ ...CLOSED, toast: 0 });
			}
		};
		function EditDialog({ useDialog, edit, submit, dismiss, dismissFailure, dismissToast, t }) {
			const state = useDialog((s) => s);
			const probeRef = react.useRef(null);
			const [card, setCard] = react.useState(null);
			react.useLayoutEffect(() => {
				try {
					setCard(probeRef.current?.closest("[data-composer-card]") ?? null);
				} catch (_) {}
			}, []);
			const toast = state.toast;
			const failure = state.failure;
			const pendingReload = state.pendingReload === true;
			return react_jsx_runtime.jsxs(react_jsx_runtime.Fragment, {
				children: [
					react_jsx_runtime.jsx("span", { ref: probeRef, hidden: true }),
					toast > 0 &&
						react_jsx_runtime.jsx(
							primitives.Toast,
							{
								text: pendingReload ? label(t, "toast.pendingReload") : label(t, "toast.saved"),
								tone: pendingReload ? void 0 : "success",
								icon: pendingReload ? react_jsx_runtime.jsx(primitives.IconWarningOutlineRegular, {}) : void 0,
								holdMs: pendingReload ? 9e3 : void 0,
								anchor: card,
								onDone: () => dismissToast(toast)
							},
							toast
						),
					failure !== null &&
						react_jsx_runtime.jsx(
							primitives.Toast,
							{
								text: failure === "unavailable" ? label(t, "error.unavailable") : failure,
								icon: react_jsx_runtime.jsx(primitives.IconWarningOutlineRegular, {}),
								anchor: card,
								holdMs: 6e3,
								onDone: () => dismissFailure()
							},
							"failure-" + failure
						),
					react_jsx_runtime.jsxs(primitives.Modal, {
						open: state.target !== null,
						title: label(t, "dialog.title"),
						closeLabel: label(t, "close"),
						onClose: dismiss,
						footer: react_jsx_runtime.jsxs("div", {
							className: "dme_footer",
							children: [
								react_jsx_runtime.jsx(primitives.Button, {
									variant: "secondary",
									onClick: dismiss,
									children: label(t, "close")
								}),
								react_jsx_runtime.jsx(primitives.Button, {
									variant: "primary",
									disabled: state.submitting || state.text.trim() === "",
									onClick: () => {
										submit();
									},
									children: state.submitting ? label(t, "submitting") : label(t, "submit")
								})
							]
						}),
						children: [
							react_jsx_runtime.jsx("div", { className: "dme_hint", children: label(t, "dialog.hint") }),
							react_jsx_runtime.jsx("textarea", {
								className: "dme_detail",
								"aria-label": label(t, "dialog.title"),
								autoFocus: true,
								value: state.text,
								readOnly: state.submitting,
								onChange: (event) => {
									edit({ text: event.target.value });
								}
							}),
							react_jsx_runtime.jsxs("label", {
								className: "dme_check",
								children: [
									react_jsx_runtime.jsx("input", {
										type: "checkbox",
										checked: state.clearReasoning === true,
										disabled: state.submitting,
										onChange: (event) => {
											edit({ clearReasoning: event.target.checked });
										}
									}),
									react_jsx_runtime.jsx("span", { children: label(t, "dialog.clearReasoning") })
								]
							})
						]
					})
				]
			});
		}
		//#endregion

		//#region assistant action
		/** Edit affordance in the assistant message action strip. */
		function AssistantEditAction({ messageId, editable, openEditor, t }) {
			if (messageId === void 0 || messageId === null) return null;
			let state = { editable: true, reason: null };
			try {
				state = editable?.(messageId) ?? state;
			} catch (error) {
				console.error("[message-edit] editability probe failed:", error);
			}
			const labelText = state.editable
				? label(t, "action.edit")
				: label(t, state.reason === "tools" ? "error.tools" : "error.unavailable");
			const onEdit = () => {
				if (!state.editable) return;
				try {
					openEditor({ messageId });
				} catch (error) {
					console.error("[message-edit] open editor failed:", error);
				}
			};
			return react_jsx_runtime.jsx(primitives.Tooltip, {
				label: labelText,
				side: "bottom",
				children: react_jsx_runtime.jsx("button", {
					type: "button",
					className: "dme_action",
					"aria-label": labelText,
					"aria-disabled": state.editable ? void 0 : true,
					"data-unavailable": state.editable ? void 0 : true,
					disabled: !state.editable,
					onClick: onEdit,
					children: react_jsx_runtime.jsx(primitives.IconEditOutlineRegular, {})
				})
			});
		}
		//#endregion

		/** Human-readable text for a carrier-level Remote failure. */
		function carrierMessage(carried) {
			const detail = carried?.error;
			if (detail === void 0 || detail === null) return "edit failed";
			if (typeof detail === "string") return detail;
			return String(detail.message ?? detail.code ?? "edit failed");
		}
		/**
		 * Why one assistant message cannot be edited, when that is decidable from
		 * its content alone. The Host refuses these too; deciding here turns a
		 * failed save into a disabled control with a reason.
		 */
		function refusalReason(content) {
			if (!Array.isArray(content)) return null;
			// Only tool pairing is genuinely uneditable. Reasoning and attachment
			// blocks are preserved by the Host (they are copied into the rewrite),
			// so a message carrying them stays editable.
			if (content.some((block) => block && typeof block.type === "string" && block.type.startsWith("tool"))) {
				return "tools";
			}
			return null;
		}
		//#region per-session surface
		var EditSurface = class {
			ctx;
			sessionId;
			remoteOf;
			dialog;
			constructor(ctx, sessionId, remoteOf) {
				this.ctx = ctx;
				this.sessionId = sessionId;
				this.remoteOf = remoteOf;
				// Every dialog option must be forwarded: dropping an argument here
				// silently ignored the "clear thinking" choice (found by driving the
				// real dialog, which the offline tests had bypassed).
				this.dialog = new EditDialogController((target, text, clearReasoning) =>
					this.submit(target, text, clearReasoning)
				);
			}
			feed() {
				try {
					const sessions = this.ctx.get("sessions");
					const binding = sessions?.binding?.(this.sessionId);
					return binding?.eventSource ?? null;
				} catch (_) {
					return null;
				}
			}
			/** Locate the assistant message's event and current (possibly edited) text. */
			resolve(target) {
				const feed = this.feed();
				if (feed === null) return null;
				// Prefer the retained index: it also covers messages that were
				// paged out of the loaded window, which a click can still target.
				const remembered = feed.lookupAssistant?.(target.messageId);
				if (remembered !== null && remembered !== void 0) {
					return { seq: remembered.seq, text: textOf(remembered.content) };
				}
				const entries = feed.getSnapshot().entries ?? [];
				for (let index = entries.length - 1; index >= 0; index -= 1) {
					const event = entries[index]?.event;
					if (event?.type !== "assistant/message") continue;
					if (event.data?.message?.id !== target.messageId) continue;
					const edited = feed.editedContent?.(event.seq) ?? null;
					return { seq: event.seq, text: textOf(edited ?? event.data.message.content) };
				}
				return null;
			}
			/** Decide whether one assistant message is editable, from its content. */
			editable(messageId) {
				const remembered = this.feed()?.lookupAssistant?.(messageId);
				if (remembered === null || remembered === void 0) {
					// Unknown to the overlay (not loaded yet): let the Host decide.
					return { editable: true, reason: null };
				}
				return { editable: refusalReason(remembered.content) === null, reason: refusalReason(remembered.content) };
			}
			open(target) {
				const resolved = this.resolve(target);
				if (resolved === null) {
					this.dialog.state.set({ ...this.dialog.state.getSnapshot(), failure: "unavailable", toast: 0 });
					return;
				}
				// The dialog target carries the resolved seq: submit must not
				// re-resolve the original {messageId} request (it is gone by then).
				this.dialog.open({ seq: resolved.seq, request: target }, resolved.text);
			}
			/**
			 * Invoke the edit Remote.
			 *
			 * The wire payload omits `clearReasoning` unless the user asked for it
			 * (`undefined` is not written to the args object), so a host whose face
			 * predates the option keeps working for ordinary saves. A host that does
			 * not accept the field at all answers with a descriptor error *result*
			 * rather than throwing, which the caller turns into an explicit message.
			 */
			async callRemote(remote, seq, text, clearReasoning) {
				const flag = clearReasoning === true ? true : void 0;
				const shapeError = (error) =>
					/argument\(s\)|do not match the descriptor/.test(String((error && error.message) || error));
				try {
					return await remote.edit(this.sessionId, seq, text, flag);
				} catch (error) {
					if (!shapeError(error)) throw error;
					// A face registered with a single request parameter: retry once in
					// the object shape, which carries the same optional flag.
					try {
						return await remote.edit({
							sessionId: this.sessionId,
							seq,
							text,
							...(flag === void 0 ? {} : { clearReasoning: flag })
						});
					} catch (retryError) {
						if (!shapeError(retryError)) throw retryError;
						throw new Error(
							"The host edit interface rejected this call shape. Restart DSH so the client and host faces match."
						);
					}
				}
			}
			async submit(target, text, clearReasoning = false) {
				const seq = Number.isSafeInteger(target?.seq) ? target.seq : this.resolve(target)?.seq;
				if (!Number.isSafeInteger(seq)) return { ok: false, error: "unavailable" };
				try {
					// `remoteOf()` reads the context and can throw on its own; keeping it
					// inside the try makes every failure a returned result, never a
					// rejected promise.
					const remote = this.remoteOf();
					if (remote === undefined) {
						return { ok: false, error: "The edit service is not ready yet; try again shortly" };
					}
					const carried = await this.callRemote(remote, seq, text, clearReasoning);
					// A Remote call answers with the carrier envelope { ok, value }
					// (value holds this service's own result). A raw outcome is
					// accepted too, so the plugin survives either gateway shape.
					if (!carried || carried.ok !== true) {
						const message = carrierMessage(carried);
						// A descriptor rejection is a version mismatch, not a data problem:
						// say so plainly, and never pretend a requested clear happened.
						if (/do not match the descriptor|expected \d+ argument/.test(message)) {
							return {
								ok: false,
								error:
									"The host edit interface is a different version than this page." +
									(clearReasoning === true ? " Restart DSH to enable clearing the thinking block." : " Restart DSH.") +
									` (${message})`
							};
						}
						return { ok: false, error: message };
					}
					const outcome = carried.value === void 0 ? carried : carried.value;
					if (outcome && outcome.ok === true) {
						// The host already appended the rewrite; reflect it immediately
						// (the durable event also arrives through the session feed).
						if (Array.isArray(outcome.content) && outcome.content.length > 0) {
							this.feed()?.setEdit?.(seq, outcome.content);
						}
						// `modelVisible === null` means the host could not prove the edit
						// reached the live session (a stored cold write), which must not
						// read as a plain success either.
						return { ok: true, pendingReload: outcome.modelVisible !== true };
					}
					return { ok: false, error: String(outcome?.error ?? "edit failed") };
				} catch (error) {
					return { ok: false, error: String((error && error.message) || error) };
				}
			}
			dispose() {
				this.dialog.dispose();
			}
		};
		//#endregion

		//#region plugin body
		async function install(ctx, getRemote) {
			try {
				const removeStyles = ensureStyles();
				ctx.effect(() => removeStyles, "chat-edit: message styles");
			} catch (_) {}

			// Dictionaries are optional polish: never block activation on them.
			try {
				if (ctx.locale?.register) {
					ctx.effect(
						() =>
							ctx.locale.register(NS, {
								zh,
								en
							}),
						"chat-edit: dictionaries"
					);
				}
			} catch (error) {
				console.error("[message-edit] locale registration failed:", error);
			}

			const remoteOf = () => getRemote();

			// Rewrite the per-session conversation feed so edits render in place.
			try {
				// `ctx.get` rather than `ctx.inject`: the dynamic client facade only
				// whitelists effect/on/once/provide/timer verbs, so `inject` throws
				// there and the overlay would never install. The patch and its cleanup
				// live in this plugin's own effect, which is still disposed on unload.
				ctx.effect(() => {
					const sessions = ctx.get("sessions");
					if (sessions === undefined || typeof sessions.binding !== "function") {
						console.error("[message-edit] the sessions service is unavailable; the edit overlay was not installed");
						return () => {};
					}
					const patched = new WeakSet();
					/** Wrapped bindings, so the patch can be fully undone. */
					const wrapped = [];
					/**
					 * Ownership token for the `sessions.binding` patch.
					 *
					 * Identity comparison cannot be used: the client facade may hand
					 * out a fresh closure for every property read, so `sessions.binding
					 * === myWrapper` is never true there and the restore would silently
					 * never happen. The token travels on the service object itself.
					 */
					const owner = {};
					/** The patch's original `sessions.binding`, restored on unload. */
					let ownedBinding = null;
					if (sessions.__dshChatEditPatchOwner === void 0) {
						sessions.__dshChatEditPatchOwner = owner;
						sessions.__dshChatEditPatched = true;
						const origBinding = sessions.binding;
						ownedBinding = { original: origBinding };
						const wrapper = function (sessionId) {
							const binding = origBinding.call(this, sessionId);
							if (binding != null && !patched.has(binding)) {
								// Validate the source BEFORE claiming the binding: a failed
								// install must stay retryable, and the bookkeeping row must
								// never be left rendering as a chat message.
								try {
									const raw = binding.eventSource;
									if (raw === undefined || raw === null) throw new Error("binding has no event source");
									const translated = new TranslatedEventSource(raw);
									patched.add(binding);
									wrapped.push({ binding, raw, overlay: translated });
									binding.eventSource = translated;
								} catch (error) {
									console.error("[message-edit] failed to install the edit overlay:", error);
								}
							}
							return binding;
						};
						sessions.binding = wrapper;
					}
					return () => {
						// Uninstall first, then dispose. An overlay is only disposed once
						// its binding demonstrably points at the raw source again:
						// disposing one that is still installed (a foreign layer may sit
						// on top of it) would silently freeze the conversation feed.
						for (const entry of wrapped) {
							try {
								if (entry.binding.eventSource === entry.overlay) entry.binding.eventSource = entry.raw;
							} catch (_) {}
						}
						for (const entry of wrapped) {
							try {
								if (entry.binding.eventSource !== entry.raw) {
									console.error(
										"[message-edit] leaving one overlay installed because its binding was re-wrapped elsewhere"
									);
									continue;
								}
								entry.overlay.dispose();
							} catch (_) {}
						}
						wrapped.length = 0;
						// Undo the binding patch itself, or a disposed plugin keeps
						// wrapping every binding created afterwards. Only an owner may
						// undo it: another copy of this plugin (or a later apply that took
						// over the patch) must keep its own wrapper.
						try {
							if (sessions.__dshChatEditPatchOwner === owner) {
								sessions.__dshChatEditPatchOwner = void 0;
								sessions.__dshChatEditPatched = false;
								if (ownedBinding !== null) sessions.binding = ownedBinding.original;
							}
						} catch (_) {}
					};
				}, "chat-edit: message overlays");
			} catch (error) {
				console.error("[message-edit] session feed overlay failed:", error);
			}

			const surfaces = new Map();
			const surfaceFor = (sessionId) => {
				let surface = surfaces.get(sessionId);
				if (surface === undefined) {
					surface = new EditSurface(ctx, sessionId, remoteOf);
					surfaces.set(sessionId, surface);
				}
				return surface;
			};
			ctx.effect(
				() => () => {
					for (const surface of surfaces.values()) surface.dispose();
					surfaces.clear();
				},
				"chat-edit: surfaces"
			);

			try {
				ctx.slots.inject("conversation.input.overlay", () =>
					ctx.slots.register(
						{
							name: "conversation.input.overlay",
							id: "chat-edit-dialog",
							order: 3,
							locale: NS,
							inject: (sessionId) => {
								const { dialog } = surfaceFor(sessionId);
								return {
									hooks: { dialog: dialog.state },
									edit: (draft) => {
										dialog.edit(draft);
									},
									submit: () => dialog.submitDraft(),
									dismiss: () => {
										dialog.dismiss();
									},
									dismissFailure: () => {
										dialog.dismissFailure();
									},
									dismissToast: (seq) => {
										dialog.dismissToast(seq);
									}
								};
							}
						},
						EditDialog
					)
				);
			} catch (error) {
				console.error("[message-edit] dialog slot registration failed:", error);
			}

			try {
				ctx.slots.inject("conversation.chat.assistant-actions", () =>
					ctx.slots.register(
						{
							name: "conversation.chat.assistant-actions",
							id: "chat-edit",
							order: 12,
							locale: NS,
							inject: (sessionId) => {
								const surface = surfaceFor(sessionId);
								return {
									editable: (messageId) => surface.editable(messageId),
									openEditor: (target) => {
										surface.open(target);
									}
								};
							}
						},
						AssistantEditAction
					)
				);
			} catch (error) {
				console.error("[message-edit] action slot registration failed:", error);
			}
		}
		//#endregion

      return {
        descriptor: TYPERT_REMOTE.descriptors[0],
        install,
        internals: { label, preferredLanguage, EditSurface, TYPERT_REMOTE, TranslatedEventSource, dropReasoningStream },
      };
    })();

    TYPERT_REMOTE.descriptors.push(messageEditing.descriptor);

    let activeLocale = "en";
    function detectLocale(ctx) {
      const supported = Object.keys(DICTIONARY);
      let raw = "";
      try {
        if (ctx && ctx.locale && typeof ctx.locale.active === "string") {
          raw = ctx.locale.active.toLowerCase().trim();
        }
      } catch (_) {}
      if (!raw) {
        try {
          if (typeof navigator !== "undefined" && typeof navigator.language === "string") {
            raw = navigator.language.toLowerCase().trim();
          }
        } catch (_) {}
      }
      if (!raw) return "en";

      if (supported.includes(raw)) return raw;
      const lang = raw.split(/[-_]/)[0];
      if (supported.includes(lang)) return lang;
      return "en";
    }

    function t(key) {
      const dict = DICTIONARY[activeLocale] || DICTIONARY.en;
      return dict[key] || DICTIONARY.en[key] || key;
    }

    function parseContentParts(content) {
      const texts = [];
      const attachments = [];
      if (typeof content === "string") {
        texts.push(content);
      } else if (Array.isArray(content)) {
        for (const block of content) {
          if (!block) continue;
          if (block.type === "text" && typeof block.text === "string") {
            texts.push(block.text);
          } else if (block.type === "image" || block.type === "file") {
            attachments.push(block);
          }
        }
      }
      return {
        text: texts.join(""),
        attachments,
      };
    }

    /**
     * Encode bytes as canonical base64 in bounded chunks (no argument-limit blowup).
     * @param {Uint8Array} bytes
     * @returns {string}
     */
    function bytesToBase64(bytes) {
      let binary = "";
      const chunk = 0x8000;
      for (let index = 0; index < bytes.length; index += chunk) {
        binary += String.fromCharCode.apply(null, bytes.subarray(index, index + chunk));
      }
      return btoa(binary);
    }

    /** Media types the platform's image admission accepts. */
    const IMAGE_MEDIA_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];

    /** Whether a media type selects the inline image path. */
    function isImageMediaType(value) {
      return IMAGE_MEDIA_TYPES.includes(value);
    }

    /** A short human label for one attachment block. */
    function attachmentLabel(block) {
      const attachment = (block && block.attachment) || block || {};
      const name = typeof attachment.name === "string" && attachment.name !== "" ? attachment.name : "";
      if (name !== "") return name;
      const id = typeof attachment.attachmentId === "string" ? attachment.attachmentId : "";
      return id.length > 20 ? id.slice(0, 20) + "…" : id || (block && block.type === "image" ? "image" : "file");
    }

    /** Whether two attachment lists describe the same parts, in order. */
    function sameParts(left, right) {
      if (left === right) return true;
      if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
      for (let index = 0; index < left.length; index += 1) {
        const a = left[index] || {};
        const b = right[index] || {};
        if (a.type !== b.type) return false;
        if (typeof a.data === "string" && typeof b.data === "string") {
          if (a.data !== b.data || a.mediaType !== b.mediaType) return false;
          continue;
        }
        const idA = (a.attachment && a.attachment.attachmentId) || a.attachmentId || "";
        const idB = (b.attachment && b.attachment.attachmentId) || b.attachmentId || "";
        if (idA !== idB) return false;
      }
      return true;
    }

    async function writeClipboard(text) {
      if (typeof navigator !== "undefined" && navigator.clipboard && navigator.clipboard.writeText) {
        try {
          await navigator.clipboard.writeText(text);
          return true;
        } catch {
          // fallback
        }
      }
      try {
        const el = document.createElement("textarea");
        el.value = text;
        el.setAttribute("readonly", "");
        el.style.position = "fixed";
        el.style.left = "-9999px";
        document.body.appendChild(el);
        el.select();
        const ok = document.execCommand("copy");
        el.remove();
        return ok;
      } catch {
        return false;
      }
    }

    const CopyIcon = () =>
      React.createElement(
        "svg",
        {
          width: 15,
          height: 15,
          viewBox: "0 0 24 24",
          fill: "none",
          stroke: "currentColor",
          strokeWidth: 2,
          strokeLinecap: "round",
          strokeLinejoin: "round",
        },
        React.createElement("rect", { x: 9, y: 9, width: 13, height: 13, rx: 2, ry: 2 }),
        React.createElement("path", { d: "M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" }),
      );

    const PencilIcon = () =>
      React.createElement(
        "svg",
        {
          width: 15,
          height: 15,
          viewBox: "0 0 24 24",
          fill: "none",
          stroke: "currentColor",
          strokeWidth: 2,
          strokeLinecap: "round",
          strokeLinejoin: "round",
        },
        React.createElement("path", { d: "M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z" }),
      );

    const CheckIcon = () =>
      React.createElement(
        "svg",
        {
          width: 15,
          height: 15,
          viewBox: "0 0 24 24",
          fill: "none",
          stroke: "currentColor",
          strokeWidth: 2,
          strokeLinecap: "round",
          strokeLinejoin: "round",
        },
        React.createElement("polyline", { points: "20 6 9 17 4 12" }),
      );

    const STYLE_ID = "dsh-chat-edit-styles";
    function ensureStyles() {
      if (typeof document === "undefined" || document.getElementById(STYLE_ID)) return;
      const styleEl = document.createElement("style");
      styleEl.id = STYLE_ID;
      styleEl.textContent = `
        .dsh-icon-btn {
          appearance: none;
          border: none;
          background: transparent;
          color: var(--dsw-alias-label-tertiary, #9ca3af);
          width: 28px;
          height: 28px;
          border-radius: 50%;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          transition: background 0.15s ease, color 0.15s ease;
          padding: 0;
        }
        .dsh-icon-btn:hover {
          color: var(--dsw-alias-label-primary, #fff) !important;
          background: var(--dsw-alias-bg-module-platform, rgba(127,127,127,.2)) !important;
        }
        .dsh-cancel-btn {
          appearance: none;
          border: none;
          background: transparent;
          color: var(--dsw-alias-label-secondary, #cfd3d6);
          font-size: 14px;
          font-weight: 500;
          cursor: pointer;
          padding: 8px 16px;
          border-radius: 18px;
          height: 36px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          transition: background 0.15s ease, color 0.15s ease;
        }
        .dsh-cancel-btn:hover {
          background: var(--dsw-alias-interactive-bg-hover, rgba(255,255,255,0.08)) !important;
          color: var(--dsw-alias-label-primary, #f9fafb) !important;
        }
        .dsh-update-btn {
          appearance: none;
          border: none;
          font-size: 14px;
          border-radius: 18px;
          height: 36px;
          padding: 8px 22px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          box-sizing: border-box;
          transition: filter 0.15s ease, background 0.15s ease;
        }
        .dsh-update-btn:not(:disabled):hover {
          filter: brightness(1.12);
        }
      `;
      document.head.appendChild(styleEl);
    }

    const style = {
      row: {
        display: "flex",
        flexDirection: "column",
        alignItems: "flex-end",
        gap: 6,
        minWidth: 0,
        width: "100%",
        position: "relative",
      },
      bubble: {
        maxWidth: "min(640px, 100%)",
        background: "var(--dsw-alias-bg-module-platform, rgba(127,127,127,.14))",
        borderRadius: 20,
        padding: "10px 18px",
        whiteSpace: "pre-wrap",
        wordBreak: "break-word",
        color: "inherit",
        fontSize: 15,
        lineHeight: 1.6,
      },
      actions: {
        display: "flex",
        alignItems: "center",
        gap: 6,
        marginTop: 2,
        paddingRight: 4,
      },
      editBubble: {
        width: "min(640px, 100%)",
        border: "1.5px solid var(--dsw-alias-button-info-fill, #679efe)",
        borderRadius: 24,
        padding: "12px 18px",
        background: "var(--dsw-alias-bg-module-platform, #353638)",
        boxSizing: "border-box",
        display: "flex",
        flexDirection: "column",
      },
      textarea: {
        width: "100%",
        boxSizing: "border-box",
        resize: "none",
        minHeight: 48,
        background: "transparent",
        color: "var(--dsw-alias-label-primary, #f9fafb)",
        border: "none",
        outline: "none",
        fontFamily: "inherit",
        fontSize: 15,
        lineHeight: 1.6,
        padding: 0,
        margin: 0,
      },
      editActionsRow: {
        display: "flex",
        alignItems: "center",
        justifyContent: "flex-end",
        gap: 10,
        marginTop: 8,
        paddingRight: 4,
        alignSelf: "flex-end",
      },
      /** Attachment chips of the prompt being edited (kept, added, removable). */
      editPartsRow: {
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        gap: 6,
        marginTop: 6,
        width: "100%",
      },
      editChip: {
        display: "inline-flex",
        alignItems: "center",
        gap: 4,
        maxWidth: "100%",
        padding: "2px 4px 2px 8px",
        borderRadius: 6,
        border: "0.5px solid var(--dsw-alias-border-l4, rgba(255,255,255,0.12))",
        background: "var(--dsw-alias-bg-layer-2, rgba(255,255,255,0.04))",
        color: "var(--dsw-alias-label-secondary, #c7cbd1)",
        fontSize: 12,
        lineHeight: "18px",
        overflow: "hidden",
        textOverflow: "ellipsis",
        whiteSpace: "nowrap",
      },
      editChipButton: {
        border: "none",
        background: "transparent",
        color: "var(--dsw-alias-label-tertiary, #adb2b8)",
        cursor: "pointer",
        fontSize: 14,
        lineHeight: "14px",
        padding: "0 2px",
      },
      editAddButton: {
        padding: "2px 8px",
        borderRadius: 6,
        border: "0.5px dashed var(--dsw-alias-border-l3, rgba(255,255,255,0.2))",
        background: "transparent",
        color: "var(--dsw-alias-label-secondary, #c7cbd1)",
        cursor: "pointer",
        fontSize: 12,
        lineHeight: "18px",
      },
      editError: {
        fontSize: 12,
        color: "var(--dsw-alias-state-error-primary, #ef4444)",
        marginTop: 4,
        alignSelf: "flex-start",
      },
      status: {
        fontSize: 12,
        color: "var(--dsw-alias-label-tertiary, #adb2b8)",
        marginTop: 4,
        alignSelf: "flex-end",
        paddingRight: 4,
      },
      error: {
        fontSize: 12,
        color: "var(--dsw-alias-state-error-primary, #ef4444)",
        marginTop: 4,
        alignSelf: "flex-end",
        paddingRight: 4,
      },
    };

    function renderAttachmentsList(items, isEditing) {
      if (!items || items.length === 0) return null;
      return React.createElement(
        "div",
        {
          style: {
            display: "flex",
            flexWrap: "wrap",
            gap: 6,
            alignSelf: "flex-end",
            marginBottom: 4,
          },
        },
        items.map((block, idx) => {
          const isImg = block.type === "image";
          const att = block.attachment || block;
          const defaultLabel = isImg ? t("imageAttachment") : t("fileAttachment");
          const name = att.name || defaultLabel;
          return React.createElement(
            "span",
            {
              key: idx,
              style: {
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                padding: "4px 10px",
                borderRadius: 12,
                background: "var(--dsw-alias-interactive-bg-hover, rgba(255,255,255,0.08))",
                fontSize: 12,
                color: isEditing
                  ? "var(--dsw-alias-button-info-fill, #679efe)"
                  : "var(--dsw-alias-label-secondary, #cfd3d6)",
                border: isEditing ? "1px solid rgba(103,158,254,0.3)" : "1px solid rgba(255,255,255,0.1)",
                maxWidth: 260,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              },
              title: name + (isEditing ? ` (${t("editPreserved")})` : ""),
            },
            (isImg ? "📷 " : "📄 ") + name + (isEditing ? " ✓" : ""),
          );
        }),
      );
    }

    function PromptEditUserNode(props) {
      const node = props.node;
      const sessionId = props.sessionId;
      const resolve = props.resolve;
      const detach = props.detach;
      const platform = props.platform;

      const content = node && node.data && node.data.content;
      const { text, attachments } = parseContentParts(content);

      const [editing, setEditing] = React.useState(false);
      const [draft, setDraft] = React.useState(text);
      const [busy, setBusy] = React.useState(false);
      const [error, setError] = React.useState(null);
      const [copied, setCopied] = React.useState(false);
      /** Attachments the edit should end up with: kept, added and dropped here. */
      const [draftParts, setDraftParts] = React.useState(attachments);
      const [readingImage, setReadingImage] = React.useState(false);
      const textareaRef = React.useRef(null);
      const fileInputRef = React.useRef(null);
      const mounted = React.useRef(true);
      const copyTimer = React.useRef(null);

      React.useEffect(
        () => () => {
          mounted.current = false;
          if (copyTimer.current !== null) {
            window.clearTimeout(copyTimer.current);
            copyTimer.current = null;
          }
        },
        [],
      );

      React.useEffect(() => {
        setDraft(text);
      }, [text]);

      React.useEffect(() => {
        if (editing && textareaRef.current) {
          const ta = textareaRef.current;
          ta.style.height = "auto";
          ta.style.height = ta.scrollHeight + "px";
          ta.focus();
          const len = ta.value.length;
          ta.setSelectionRange(len, len);
        }
      }, [editing]);

      const handleInput = (e) => {
        const val = e.target.value;
        setDraft(val);
        e.target.style.height = "auto";
        e.target.style.height = e.target.scrollHeight + "px";
      };

      const copy = async () => {
        if (copied || copyTimer.current !== null) return;
        const ok = await writeClipboard(text);
        if (!mounted.current || !ok) return;
        setCopied(true);
        copyTimer.current = window.setTimeout(() => {
          copyTimer.current = null;
          if (mounted.current) setCopied(false);
        }, 1200);
      };

      const begin = () => {
        setError(null);
        setDraft(text);
        setDraftParts(attachments);
        setEditing(true);
      };

      const cancel = () => {
        setError(null);
        setDraft(text);
        setDraftParts(attachments);
        setEditing(false);
      };

      /** Read picked files into inline image parts (the host stores them). */
      const addImages = async (fileList) => {
        const files = Array.from(fileList || []);
        if (files.length === 0) return;
        setReadingImage(true);
        setError(null);
        try {
          const added = [];
          for (const file of files) {
            const mediaType = typeof file.type === "string" ? file.type : "";
            if (!isImageMediaType(mediaType)) {
              setError(t("unsupportedImage"));
              continue;
            }
            const buffer = await file.arrayBuffer();
            added.push({
              type: "image",
              mediaType,
              data: bytesToBase64(new Uint8Array(buffer)),
              ...(typeof file.name === "string" && file.name !== "" ? { name: file.name } : {}),
            });
          }
          if (added.length > 0 && mounted.current) {
            setDraftParts((current) => [...current, ...added]);
          }
        } catch (e) {
          if (mounted.current) setError(String((e && e.message) || e));
        } finally {
          if (mounted.current) setReadingImage(false);
        }
      };

      const removePart = (index) => {
        setDraftParts((current) => current.filter((_, at) => at !== index));
      };

      const partsChanged = !sameParts(draftParts, attachments);

      const confirmEdit = async () => {
        if (busy) return;
        const next = draft;
        if (typeof next !== "string" || next.trim() === "") {
          setError(t("emptyPrompt"));
          return;
        }
        if (!partsChanged && next.trim() === text.trim()) {
          setError(t("emptyPrompt"));
          return;
        }
        const targetSeq =
          node && typeof node.anchorSeq === "number"
            ? node.anchorSeq
            : node && node.data && typeof node.data.seq === "number"
              ? node.data.seq
              : null;
        if (!sessionId || targetSeq === null) {
          setError(t("cannotLocate"));
          return;
        }
        if (!resolve) {
          setError(t("serviceUnavailable"));
          return;
        }

        setBusy(true);
        setError(null);
        try {
          // Send the attachment list only when it differs from the original, so a
          // host that predates the parameter keeps accepting the call.
          const resolved = await resolve(targetSeq, next, partsChanged ? draftParts : undefined);
          if (!resolved || resolved.ok !== true || resolved.value === undefined) {
            const detail = resolved && resolved.error;
            throw new Error((detail && (detail.message || detail)) || t("resolveError"));
          }
          const outcome = resolved.value;
          if (outcome.ok !== true) {
            throw new Error(outcome.error || t("resolveError"));
          }

          const childId = outcome.childId;
          if (!childId) throw new Error("No child session created");

          if (platform && typeof platform.openSession === "function") {
            platform.openSession(childId);
          }

          if (outcome.oldSessionId && detach) {
            try {
              await detach(outcome.oldSessionId);
            } catch (_) {}
          }
        } catch (e) {
          if (mounted.current) setError(String((e && e.message) || e));
        } finally {
          if (mounted.current) setBusy(false);
        }
      };

      if (editing) {
        const isChanged =
          (draft.trim() !== "" && draft.trim() !== text.trim()) || partsChanged;
        const chips = [];
        for (let index = 0; index < draftParts.length; index += 1) {
          const part = draftParts[index] || {};
          const isImg = part.type === "image";
          chips.push(
            React.createElement(
              "span",
              { key: "part-" + String(index), style: style.editChip },
              (isImg ? "📷 " : "📄 ") + attachmentLabel(part),
              React.createElement(
                "button",
                {
                  type: "button",
                  title: t("removeAttachment"),
                  disabled: busy,
                  onClick: () => removePart(index),
                  style: style.editChipButton,
                },
                "×",
              ),
            ),
          );
        }
        return React.createElement(
          "div",
          { style: style.row },
          renderAttachmentsList(attachments, true),
          React.createElement(
            "div",
            { style: style.editBubble },
            React.createElement("textarea", {
              ref: textareaRef,
              style: style.textarea,
              value: draft,
              disabled: busy,
              onChange: handleInput,
              onKeyDown: (e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  // ignore enter while IME composition is active (cjk input)
                  if (e.nativeEvent && e.nativeEvent.isComposing) return;
                  e.preventDefault();
                  if (isChanged) {
                    confirmEdit();
                  } else {
                    cancel();
                  }
                } else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  if (isChanged) {
                    confirmEdit();
                  } else {
                    cancel();
                  }
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  cancel();
                }
              },
            }),
          ),
          React.createElement(
            "div",
            { key: "edit-parts", style: style.editPartsRow },
            chips.length > 0 ? chips : null,
            React.createElement(
              "button",
              {
                key: "btn-add-image",
                type: "button",
                className: "dsh-add-image-btn",
                disabled: busy || readingImage,
                onClick: () => fileInputRef.current && fileInputRef.current.click(),
                style: style.editAddButton,
              },
              readingImage ? t("readingImage") : t("addImage"),
            ),
            React.createElement("input", {
              key: "image-input",
              ref: fileInputRef,
              type: "file",
              accept: IMAGE_MEDIA_TYPES.join(","),
              multiple: true,
              style: { display: "none" },
              onChange: (e) => {
                // Copy the selection BEFORE clearing the input: assigning value = ""
                // empties the live FileList in Chromium, which silently discarded
                // every picked image (the button appeared to do nothing).
                const files = Array.from(e.target.files || []);
                e.target.value = "";
                addImages(files);
              },
            }),
          ),
          error !== null
            ? React.createElement("div", { style: style.editError }, String(error))
            : null,
          React.createElement(
            "div",
            { key: "edit-actions", style: style.editActionsRow },
            React.createElement(
              "button",
              {
                key: "btn-cancel",
                type: "button",
                className: "dsh-cancel-btn",
                disabled: busy,
                onClick: cancel,
              },
              t("cancel"),
            ),
            React.createElement(
              "button",
              {
                key: "btn-update",
                type: "button",
                className: "dsh-update-btn",
                style: {
                  background: isChanged
                    ? "var(--dsw-alias-button-info-fill, #679efe)"
                    : "var(--dsw-alias-interactive-bg-hover, rgba(255,255,255,0.08))",
                  color: isChanged
                    ? "#ffffff"
                    : "var(--dsw-alias-label-caption, #81858c)",
                  fontWeight: isChanged ? 600 : 500,
                  cursor: isChanged && !busy ? "pointer" : "not-allowed",
                  opacity: isChanged ? 1 : 0.6,
                  boxShadow: isChanged ? "0 1px 3px rgba(0,0,0,0.2)" : "none",
                },
                disabled: busy || !isChanged,
                onClick: confirmEdit,
              },
              busy ? t("updating") : t("update"),
            ),
          ),
          error ? React.createElement("div", { key: "err", style: style.error }, error) : null,
        );
      }

      return React.createElement(
        "div",
        {
          style: style.row,
          onMouseEnter: (e) => {
            const actions = e.currentTarget.querySelector(".dsh-msg-actions");
            if (actions) actions.style.opacity = "1";
          },
          onMouseLeave: (e) => {
            const actions = e.currentTarget.querySelector(".dsh-msg-actions");
            if (actions) actions.style.opacity = "0.4";
          },
        },
        renderAttachmentsList(attachments, false),
        React.createElement("div", { key: "bubble", style: style.bubble }, text),
        React.createElement(
          "div",
          {
            key: "normal-actions",
            className: "dsh-msg-actions",
            style: { ...style.actions, opacity: 0.4, transition: "opacity 0.15s ease" },
          },
          React.createElement(
            "button",
            {
              key: "btn-copy",
              type: "button",
              className: "dsh-icon-btn",
              title: copied ? t("copied") : t("copy"),
              onClick: copy,
            },
            copied ? React.createElement(CheckIcon) : React.createElement(CopyIcon),
          ),
          React.createElement(
            "button",
            {
              key: "btn-pencil",
              type: "button",
              className: "dsh-icon-btn",
              title: t("editPrompt"),
              onClick: (e) => {
                if (e.currentTarget && typeof e.currentTarget.blur === "function") {
                  e.currentTarget.blur();
                }
                begin();
              },
            },
            React.createElement(PencilIcon),
          ),
        ),
      );
    }

    function createClientPlatformAdapter(ctx) {
      const uiWorkspace = ctx.get("uiWorkspace");
      const sessions = ctx.get("sessions");

      return {
        openSession(sessionId) {
          if (uiWorkspace && typeof uiWorkspace.openSession === "function") {
            uiWorkspace.openSession(sessionId);
            return;
          }
          if (sessions && typeof sessions.open === "function") {
            sessions.open(sessionId);
            return;
          }
          if (typeof window !== "undefined") {
            const url = new URL(window.location.href);
            url.searchParams.set("session", sessionId);
            window.location.href = url.toString();
          }
        },
      };
    }

    const inject = ["slots", "remote", "locale"];

    async function apply(ctx) {
      ensureStyles();
      activeLocale = detectLocale(ctx);
      const platform = createClientPlatformAdapter(ctx);

      try {
        if (ctx && ctx.locale && typeof ctx.locale.subscribe === "function") {
          ctx.effect(() => {
            return ctx.locale.subscribe(() => {
              activeLocale = detectLocale(ctx);
            });
          }, "prompt-edit: locale");
        }
      } catch (_) {}

      let remote = undefined;
      try {
        const dispose = await ctx.remote.$mount(TYPERT_REMOTE);
        remote = ctx.get("remote.chatEdit");
        ctx.effect(() => async () => {
          remote = undefined;
          await dispose();
        }, "prompt-edit: remote");
      } catch (err) {
        console.error("prompt-edit: remote mount failed", err);
      }

      const api = () => {
        const r = remote || ctx.get("remote.chatEdit");
        if (r === undefined) throw new Error("promptEdit remote is not mounted yet");
        return r;
      };

      const registerChatNode = (key) =>
        ctx.slots.inject(
          "conversation.chat.node",
          () =>
            ctx.slots.register(
              {
                name: "conversation.chat.node",
                key,
                priority: -1,
                inject: (sessionId) => ({
                  sessionId,
                  resolve: (seq, text, attachments) => api().resolve(sessionId, seq, text, attachments),
                  detach: (sid) => api().detach(sid),
                  platform,
                }),
              },
              PromptEditUserNode,
            ),
        );

      await messageEditing.install(ctx, () => remote || ctx.get("remote.chatEdit"));

      registerChatNode("user");
      registerChatNode("steering");
    }

    exports.apply = apply;
    exports.inject = inject;
    exports.__internals = { TYPERT_REMOTE, messageEditing: messageEditing.internals };
    return module.exports;
  },
});
