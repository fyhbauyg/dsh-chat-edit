# dsh-chat-edit

版本：**2026.12.8**。把 `dsh-prompt-edit` 与 `dsh-message-edit` 合并成一个兼容 **DSH 0.3.0-rc.1** 的独立插件，只挂载一行 `chat-edit`。

## 功能

| 对象 | 操作 | 实际行为 |
| --- | --- | --- |
| 用户提示词 | 点用户气泡下的铅笔编辑 | 在编辑位置之前建立新分支，把改后的提示词放回去继续；后续轮次不带入已替换的旧内容 |
| 用户提示词附件 | 编辑框内“＋ 图片”、移除附件 | 支持 PNG/JPEG/WebP/GIF，多选；原位保留或移除已有附件；新图片经 Host `admitPromptContent` 落为持久附件 |
| 旧会话 | 提交提示词编辑后 | 默认直接删除被替换的旧会话并移出工作区，不再堆积归档；删除失败才归档兜底。**此操作不可恢复** |
| 助手消息 | 点助手消息操作条上的编辑按钮 | 追加一条 `plugin:message-edit/rewrite` 投影记录，模型在原位置、以原角色看到修改后的文本，界面就地更新 |
| 助手思考 | 保存时勾选“同时清空该条思考” | 模型内容丢弃该条 reasoning，界面同步隐藏旧思考流；普通再次编辑不会复活已清空的思考 |

两部分共用同一个 Host 服务 `chatEdit` 与同一份客户端 bundle：

- `resolve(sessionId, seq, text, attachments)`：提示词分支；
- `detach(sessionId)`：删除被替换的旧会话；
- `edit(sessionId, seq, text, clearReasoning)`：助手消息原地投影编辑。

## 本次修复与合并内容

1. **兼容声明**：去掉过时的 `@deepseek-ai/dsh-*` peer 范围，改由 `engines.dsh: "^0.3.0-rc.1"` 决定。
2. **修复 0.3 的 fork API**：0.3 不再导出 `@deepseek-ai/dsh-session/fork` 子路径；改为从 `@deepseek-ai/dsh-session` 根导入 `buildForkSeed`，保留 `inheritedEventCount = boundary + 1` 的语义。
3. **修复助手编辑结果协议**：Host/Client 的 Typert 结果联合都接受真实成功模式 `live-plugin-record`。旧版声明漏了这个值，会令 0.3 上保存成功的结果在校验处失败。
4. **统一写入 DSH 0.3 原生插件记录**：实时编辑用 `appendPluginRecord()`；冷会话直接写带 `ignorable: true` 的 `plugin:message-edit/rewrite`。不再尝试包装 0.3 中已冻结的 writer。
5. **保留本地 fork 的三项改动**：图片新增/移除、提示词分支继承已有助手改写、默认硬删除旧会话；同时把 `applyInheritedEdits` 收紧为只认改写事件，并在烘焙到子会话时去掉过期的 `replayState`。
6. **保留旧日志兼容**：同时注册并读取 `message-edit/rewrite` 与 `plugin:message-edit/rewrite`；原会话日志里的旧助手编辑仍可显示和继续改写。
7. **真正合并为一个插件**：单一 `dsh-chat-edit` 包、一行 `chat-edit`、一个 Remote 挂载、一个客户端工厂；旧的 `dsh-prompt-edit` 与 `dsh-message-edit` 不再需要同时启用。

## 安装

从 GitHub 安装：

```sh
dsh plugin --profile web add github:fyhbauyg/dsh-chat-edit
```

也可以下载 [最新 Release](https://github.com/fyhbauyg/dsh-chat-edit/releases/latest) 的 `dsh-chat-edit-2026.12.8.zip`，解压后把 `dsh-chat-edit/` 交给 DSH Plugin Manager 作为本地目录安装；zip 内已带运行依赖 `zod`。安装后确认插件列表只启用新的 `dsh-chat-edit`，旧的 `dsh-prompt-edit`、`dsh-message-edit` 不再出现在启用列表。

若 Host 侧代码更新后未热重载，重启 DSH 让 Node 重新导入模块；客户端代码刷新页面即可。无需修改 `app.asar` 或解包运行时。

## 数据与限制

- 助手编辑是追加式投影：原始文本与原始流记录保留在日志中供审计；模型与界面看到改后的版本。
- 带工具调用/工具结果的消息、已被压缩或回退移除的消息不可编辑；禁用的按钮会说明原因。
- 删除旧提示词会话会移除该会话日志目录，没有回收站；需要保留时不要提交提示词编辑，或先自行备份 `<DSH_HOME>/sessions/` 中对应会话。
- 不支持把新附件类型扩展到普通文件上传；已有文件附件仍会随提示词保留或按附件列表移除。
- 清空思考会整块丢弃 reasoning，不重写其内容，以免破坏 provider 签名。
- 依赖 DSH 0.3 的消息投影、插件记录、Agent/Session Controller 与对话槽位；当前包声明范围为 `^0.3.0-rc.1`。

## 验证

```powershell
# 纯逻辑 + 合并客户端
node --test test/*.test.mjs

# 隔离临时 DSH_HOME，在真实 0.3.0-rc.1 Host 中验证（需要桌面安装的 Electron-as-Node）
$env:ELECTRON_RUN_AS_NODE = '1'
& "$env:DSH_NODE_EXECUTABLE" test/runtime-integration.mjs
```

真实运行时测试覆盖：统一服务挂载、两个投影注册、Typert `live-plugin-record` 结果校验、实时助手改写及链式再编辑、清空思考、提示词 fork 与继承助手改写、inline PNG 附件接纳、旧会话真正删除、冷持久化改写与重开派生。

仓库的 [tests 工作流](https://github.com/fyhbauyg/dsh-chat-edit/actions/workflows/tests.yml) 会在 push/PR 时运行单元与客户端契约测试。真实运行时测试需要本机安装的 DSH `0.3.0-rc.1`，按上面的 `ELECTRON_RUN_AS_NODE` 命令在本地运行。

## 来源与许可

MIT。合并自 `dsh-prompt-edit`（© 2026 PERDUN PERDAKOVICH）与 `dsh-message-edit`（© 2026 dsh-message-edit contributors）；详见 `LICENSE`、`THIRD_PARTY_NOTICES.md`。
