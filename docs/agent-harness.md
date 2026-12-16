# AI 助手：Agent Harness

AI 助手由六类工具、默认提示词、临时与持久化笔记、JS 脚本、独立子代理、目标自动继续、上下文记忆与交互界面组成。本文说明当前实现的结构与约束。

## 文件与职责

| 文件                                                                                                                                                  | 职责                                                                                  |
| ----------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| [`src/lib/ai/session.ts`](../src/lib/ai/session.ts)                                                                                                   | 会话回合循环、Chat Completions 流式请求、工具执行、事件分发、目标自动继续、上下文压缩 |
| [`src/lib/ai/turn-context.ts`](../src/lib/ai/turn-context.ts)                                                                                         | 上下文分段结构与消息装配顺序                                                          |
| [`src/lib/ai/turn-state.svelte.ts`](../src/lib/ai/turn-state.svelte.ts)                                                                               | 当前对话的会话级状态：工作摘要、目标、上下文片段、禁用分段、用量、压缩记录            |
| [`src/lib/ai/goal.ts`](../src/lib/ai/goal.ts)                                                                                                         | 目标自动继续判断与续写提示                                                            |
| [`src/lib/ai/persona.ts`](../src/lib/ai/persona.ts)                                                                                                   | 默认系统提示词：拉表流程与鸣潮机制口径                                                |
| [`src/lib/ai/tools/registry.ts`](../src/lib/ai/tools/registry.ts)                                                                                     | 工具定义、能力门控、执行入口                                                          |
| [`src/lib/ai/tools/tool-groups.ts`](../src/lib/ai/tools/tool-groups.ts)                                                                               | 工具六类分组定义                                                                      |
| [`src/lib/ai/tools/project-ops.ts`](../src/lib/ai/tools/project-ops.ts)                                                                               | `phase`、`team`、`config`                                                             |
| [`src/lib/ai/tools/timeline-ops.ts`](../src/lib/ai/tools/timeline-ops.ts)                                                                             | `timeline`、`timeline_damage`                                                         |
| [`src/lib/ai/tools/buff-table-ops.ts`](../src/lib/ai/tools/buff-table-ops.ts)                                                                         | `buff`、`table`                                                                       |
| [`src/lib/ai/tools/result-ops.ts`](../src/lib/ai/tools/result-ops.ts)                                                                                 | `result`                                                                              |
| [`src/lib/ai/tools/notes-sandbox.ts`](../src/lib/ai/tools/notes-sandbox.ts)                                                                           | `note`、`script`                                                                      |
| [`src/lib/ai/tools/agent-ops.ts`](../src/lib/ai/tools/agent-ops.ts)                                                                                   | `set_summary`、`set_goal`、`manage_memory`、`subagent`、`ask_user`、`ask_table`       |
| [`src/lib/ai/tools/workshop.ts`](../src/lib/ai/tools/workshop.ts)                                                                                     | `workshop_projects`、`workshop_game`、`workshop_data`                                 |
| [`src/lib/ai/tools/draw.ts`](../src/lib/ai/tools/draw.ts)                                                                                             | `draw`                                                                                |
| [`src/lib/ai/tools/manage-project.ts`](../src/lib/ai/tools/manage-project.ts)                                                                         | `manage_projects`                                                                     |
| [`src/lib/ai/tools/manage-substat.ts`](../src/lib/ai/tools/manage-substat.ts)                                                                         | `manage_substat`                                                                      |
| [`src/lib/ai/tools/manage-settings.ts`](../src/lib/ai/tools/manage-settings.ts)                                                                       | `manage_settings`                                                                     |
| [`src/lib/ai/tools/manage-skill.ts`](../src/lib/ai/tools/manage-skill.ts)                                                                             | `skill`                                                                               |
| [`src/lib/ai/skills.ts`](../src/lib/ai/skills.ts)                                                                                                     | 技能卡纯逻辑；内置技能只有 `grill with docs`、`draw presentation`                     |
| [`src/lib/ai/subagent-runtime.ts`](../src/lib/ai/subagent-runtime.ts)                                                                                 | 独立上下文的子代理循环                                                                |
| [`src/lib/ai/persist-consent.ts`](../src/lib/ai/persist-consent.ts)                                                                                   | 会话级持久化同意状态                                                                  |
| [`src/lib/data/ai-notes.svelte.ts`](../src/lib/data/ai-notes.svelte.ts)                                                                               | 笔记存储：默认临时，持久化写 IndexedDB                                                |
| [`src/lib/data/ai-sandbox.svelte.ts`](../src/lib/data/ai-sandbox.svelte.ts)                                                                           | 脚本片段与运行统计：默认临时，持久化需同意                                            |
| [`src/lib/ai/sandbox/protocol.ts`](../src/lib/ai/sandbox/protocol.ts)                                                                                 | 沙箱消息契约、执行上限、片段 prelude 注入                                             |
| [`src/lib/ai/documents.ts`](../src/lib/ai/documents.ts)                                                                                               | 文本文档上传校验、读取、格式化                                                        |
| [`src/lib/ai/safe-html.ts`](../src/lib/ai/safe-html.ts)                                                                                               | HTML 块的 CSP 与 iframe 文档包装                                                      |
| [`src/lib/ai/compaction.ts`](../src/lib/ai/compaction.ts)                                                                                             | 上下文压缩切分点、摘要消息、摘要请求与 token 统计                                     |
| [`src/lib/ai/chat-types.ts`](../src/lib/ai/chat-types.ts)                                                                                             | 交互、活动流、界面分页常量                                                            |
| [`src/lib/components/page/home/settings/ai-assistant.svelte`](../src/lib/components/page/home/settings/ai-assistant.svelte)                           | 助手界面：交互分组、步骤卡片、输入与卡片                                              |
| [`src/lib/components/page/home/settings/ai-composer.svelte`](../src/lib/components/page/home/settings/ai-composer.svelte)                             | 输入区：多行输入（最多 5 行）、功能按钮（上下文圆圈外框）、模型弹窗、发送与停止       |
| [`src/lib/components/page/home/settings/ai-model-picker-modal.svelte`](../src/lib/components/page/home/settings/ai-model-picker-modal.svelte)         | 模型与思考强度弹窗：思考强度、按提供商折叠的模型列表                                  |
| [`src/lib/components/page/home/settings/ai-profile-edit-modal.svelte`](../src/lib/components/page/home/settings/ai-profile-edit-modal.svelte)         | 提供商配置编辑：服务地址、API Key、自定义请求头、扫描模型列表                         |
| [`src/lib/ai/model-scan.ts`](../src/lib/ai/model-scan.ts)                                                                                             | 解析 /models 响应与调用同源扫描接口                                                   |
| [`src/routes/api/ai/models/+server.ts`](../src/routes/api/ai/models/+server.ts)                                                                       | 同源模型列表扫描代理（携带自定义请求头）                                              |
| [`src/lib/components/page/home/settings/ai-activity-view.svelte`](../src/lib/components/page/home/settings/ai-activity-view.svelte)                   | 单步活动渲染                                                                          |
| [`src/lib/components/page/home/settings/ai-tools.utils.ts`](../src/lib/components/page/home/settings/ai-tools.utils.ts)                               | 工具卡描述、活动流合并、结果解析                                                      |
| [`src/lib/components/page/home/settings/ai-context-panel.svelte`](../src/lib/components/page/home/settings/ai-context-panel.svelte)                   | 当前会话状态弹窗：用量、上下文分段、笔记与沙箱、运行情况                              |
| [`src/lib/components/page/home/settings/ai-sessions-modal.svelte`](../src/lib/components/page/home/settings/ai-sessions-modal.svelte)                 | 对话管理弹窗：会话切换、删除与新建                                                    |
| [`src/lib/components/page/home/settings/ai-workspace-panel.svelte`](../src/lib/components/page/home/settings/ai-workspace-panel.svelte)               | 笔记与脚本入口，点击打开各自快照弹窗                                                  |
| [`src/lib/components/page/home/settings/ai-notes-snapshot-modal.svelte`](../src/lib/components/page/home/settings/ai-notes-snapshot-modal.svelte)     | 笔记（KV）快照弹窗                                                                    |
| [`src/lib/components/page/home/settings/ai-scripts-snapshot-modal.svelte`](../src/lib/components/page/home/settings/ai-scripts-snapshot-modal.svelte) | 脚本代码快照弹窗                                                                      |
| [`src/lib/components/page/home/settings/ai-snapshot-body.svelte`](../src/lib/components/page/home/settings/ai-snapshot-body.svelte)                   | 快照弹窗共用内容：胶囊 tab、检索框、高亮与相关性排序                                  |
| [`src/lib/components/page/home/settings/ai-snapshot.utils.ts`](../src/lib/components/page/home/settings/ai-snapshot.utils.ts)                         | 快照检索词解析、关键词高亮分段、相关性评分与排序                                      |
| [`src/lib/components/page/home/settings/ask-user-card.svelte`](../src/lib/components/page/home/settings/ask-user-card.svelte)                         | 提问卡：填空题与待填表格                                                              |
| [`src/lib/components/page/home/settings/chat-html-block.svelte`](../src/lib/components/page/home/settings/chat-html-block.svelte)                     | 绘制 HTML 的沙箱 iframe                                                               |

## 工具分类

| 类别                   | 工具                                                                                |
| ---------------------- | ----------------------------------------------------------------------------------- |
| 当前工程操作           | `phase`、`team`、`config`、`timeline`、`timeline_damage`、`buff`、`table`、`result` |
| 笔记与脚本             | `note`、`script`                                                                    |
| Agent 相关             | `set_summary`、`set_goal`、`manage_memory`、`subagent`、`ask_user`、`ask_table`     |
| 工坊                   | `workshop_projects`、`workshop_game`、`workshop_data`                               |
| 绘制                   | `draw`                                                                              |
| 工程管理、词条集与设置 | `manage_projects`、`manage_substat`、`manage_settings`、`skill`                     |

完整参数与行为见 [`docs/tools.md`](./tools.md)。

### 能力门控

声明 `requires` 的工具依赖宿主注入的能力，能力缺失时不会进入工具清单，直接执行也会被拒绝：

| 能力          | 对应工具                | 注入方      |
| ------------- | ----------------------- | ----------- |
| `askUser`     | `ask_user`、`ask_table` | AI 助手界面 |
| `drawHtml`    | `draw`                  | AI 助手界面 |
| `runSubagent` | `subagent`              | AI 助手界面 |

## 阶段语义

阶段顺序为 team（编队）→ timeline（排轴）→ buff（增益）→ calculation（拉表）→ config（配置）→ result（结果页）。

- 当前阶段 = 顺序中第一个未锁定的阶段；全部锁定表示处于结果页。
- `phase(action="next")` 锁定当前阶段并切到下一阶段，锁定后同步阶段副作用（排轴重绑全局 Buff、拉表状态与配置状态写回工程）。
- `phase(action="prev")` 解锁上一阶段并切回上一阶段。
- 写工具入口通过 `assertPhaseEditable` 检查目标环节是否锁定，锁定环节写入返回可读错误，不会静默成功。

## 回合循环

`runAiTurn` 每轮装配上下文并流式请求当前配置的模型：

```text
人设 → 被动技能 → 主动技能清单 → 当前状态 → 工作摘要 → 目标 → 变化队列 → 历史 → 用户
```

流式文本与推理写入活动流；工具调用按 `seq` 配对工具卡，执行后把工具结果追加到 `turnMessages` 并继续请求，直到模型不再调用工具或达到工具轮次上限。目标（goal）激活时不受工具轮次上限约束，模型调用 `set_goal(status="done")` 后恢复常规流程。回合结束后持久化消息与交互记录。

### 目标自动继续

`set_goal` 设置目标后，模型在回复中停止调用工具且未调用 `status="done"` 时，`goal.ts` 判断目标未完成并生成续写提示，会话自动追加一条临时用户消息继续同一个回合。目标未完成前不受工具轮次上限与单次脚本工具调用次数上限约束，用户停止或模型调用 `status="done"` 后停止。

### 上下文压缩

`manage_memory(action="compact")` 与界面压缩按钮共用 `compaction.ts`：按用户消息切分较旧历史，请求模型输出摘要，替换为一条系统摘要消息并记录压缩事件。压缩失败保持原消息不变。

## 交互与界面

一次用户发送到下一次发送为一次交互，保存为 `ChatInteraction`。每次交互包含用户消息、附件与助手活动流：

| 活动类型     | 内容                       |
| ------------ | -------------------------- |
| `text`       | 助手 Markdown 正文         |
| `reasoning`  | 推理内容，可折叠           |
| `notice`     | 错误、提示、自动继续标记   |
| `tool`       | 工具卡：操作描述与结果摘要 |
| `html`       | `draw` 生成的沙箱 HTML 块  |
| `compaction` | 上下文压缩记录             |

- 用户发送的文本与附件显示为带主题强调色背景的聊天气泡，靠右对齐。
- 顶部仅在会话有内容且存在摘要时显示摘要文本，无 AI 图标、会话标题、交互计数或操作按钮；空会话不显示顶部区域。
- 空会话时聊天框在助手区域垂直居中显示，聊天框上方居中显示问候语 `Coconut Agent`（用实心阴影加粗），无额外问候语段落，输入提示为「描述你的需求。」；输入框默认 1 行高，随文本行数自动增高，最多显示 5 行，超出后在框内滚动；会话产生交互后聊天框固定在底部并显示状态行。
- 输入框底部有三个按钮：左侧功能按钮（外框为上下文用量圈）、模型切换按钮、最右侧发送或停止按钮。
- 点击功能按钮会在输入框外上方以 slide 动画展开三个功能按钮：上传图片或文档、管理会话、当前会话状态；按钮靠左布局、宽度随内容自适应，按容器宽度依次切换「图标加文字、仅文字、仅图标」三种形态。对话管理与当前会话状态都使用独立 `Modal` 弹窗并 portal 到 `document.body`。
- 待发送的图片与文档附件显示在输入框外正上方，卡片为正方形，右上角有移除按钮。发送第一条内容时聊天框从居中位置移动到底部，位置变化带有位移动画。
- 界面只渲染最近 12 次交互，可加载更早交互；单次交互最多显示 120 个步骤，超出部分可展开。
- 每次交互头部支持整体展开与收起。
- 工具卡使用中文描述；只有脚本运行卡展示 JS 代码原文，其余工具不展示原始请求 JSON。
- 工具卡与活动使用索引或活动 id 作 each key，同名工具可在同一回合多次调用。
- 绘制块以 sandbox iframe 渲染，CSP 禁止网络与外部资源；工具返回值不包含 HTML 源码。

## 提问与持久化同意

- `ask_user` 只接受填空题，拒绝 `type` 与 `options` 字段；`ask_table` 最多 10 行、3 列。
- 用户在卡片提交后返回答案，放弃时返回 `submitted=false`。运行中停止会取消待作答卡片。
- 笔记与脚本片段默认写入会话级临时存储，会话切换或清空时清空临时部分。
- `scope="persist"` 的写入、删除或清空首次调用 `ctx.persistConsent` 弹出同意卡；拒绝则不写入；同意状态按会话、按类别记录。

## 笔记与脚本

- 临时笔记与临时脚本片段按键绑定当前 AI 会话 id；持久化数据写入 IndexedDB 的 `ai-notes`、`ai-sandbox`。
- `script(action="run")` 在持久 Worker 中执行脚本，跨调用保留 `globalThis`，所有可用工具注入为全局函数与 `tools` 对象，脚本可通过 `return` 返回值，`console.log` 日志随结果回传。
- 单次脚本默认最多 50 次工具调用；目标（goal）进行中时取消该次数上限。
- 已保存片段在运行前注入为 prelude；持久化片段需用户同意。
- 沙箱无 DOM、网络、存储与密钥；输出与错误文本按上限截断。
- WS 远程接管使用真 `window` 路径，仅执行脚本，不注入工具。

## 子代理

`subagent` 工具在独立消息循环中运行子代理：

- `run` 同步执行并返回最终文本；`start` 后台启动并返回 id；`status`、`wait`、`cancel`、`close`、`list` 管理生命周期。
- 子代理只收到传入的 `prompt` 与 `context`，不接触主对话历史与交互界面；最多同时运行 4 个。
- 子代理可用工具由能力过滤与 `allowTools` 双重限制，不能使用提问、绘制、持久化同意与子代理自身，也不能修改工作摘要、目标与上下文记忆。
- 子代理的中间工具调用不写入主对话活动流。

## 技能卡

- 内置技能只有 `grill with docs` 与 `draw presentation`，内置技能不可删除或改名。
- 自定义技能由 `skill` 工具或设置页管理，支持 `active` 与 `passive` 两种模式。
- 被动技能正文常驻注入；主动技能只在清单中显示名称与描述，激活后注入正文。
- 用户偏好与长期约定通过持久化笔记保存。

## 设置：配置文件与工作细节

Agent 设置分为两个栏目：

| 栏目     | 内容                                                                                                                                                                                                        |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 配置文件 | 按提供商管理接入配置：提供商名称、服务地址、API Key、自定义请求头（默认 OpenCode 会话头 `x-opencode-session`）、模型列表（可按 `/models` 扫描或手动添加）、上下文窗口、单次最大输出、工具轮次上限、请求方式 |
| 工作细节 | 人设提示词、技能卡、笔记与脚本等 Agent 行为配置                                                                                                                                                             |

- 每个提供商保存独立的 `models: string[]` 与 `headers: Record<string, string>`，模型从列表中选择。
- 自定义请求头值为空的 `x-opencode-session` 在发请求时自动生成会话编号；OpenCode 域名未配置该头时也自动补充。
- 聊天框的模型按钮打开独立弹窗：上半部分选择思考强度（不思考、低、中、高），下半部分按提供商折叠展示模型列表，默认展开第一个提供商；选择模型后立即用于当前会话。
- 扫描模型列表通过站点同源接口 `/api/ai/models` 请求提供商的 `/models`，并携带自定义请求头；扫描结果合并进当前提供商的模型列表。
- 工作细节栏直接展示提示词设置、技能卡、笔记与脚本，不重复显示「工作细节」说明卡。
- 技能编辑弹窗通过 portal 挂到 `document.body`，以独立 Modal 层覆盖设置弹窗。
- 点击「笔记（KV）」或「脚本代码」分别打开两个独立快照弹窗；两者共用相同界面：胶囊 tab 切换持久化与临时，同一行内以带上下 margin 的竖线分隔检索框。
- 检索框输入经防抖后解析关键词，高亮条目名称、KV 值或代码中的命中片段，并按相关性从高到低排序（名称命中权重高于正文，多词与完整短语命中加权）。
- 快照在打开弹窗时从 store 复制纯值；弹窗只渲染快照数据，不订阅 Agent 实时写入的笔记或脚本响应式状态。

## 附件

- 功能按钮内的「上传图片/文档」支持图片与文本文档上传；文档支持 `.txt`、`.md`、`.js`、`.ts`，最多 4 个、单个不超过 1 MB。
- 粘贴纯文本按文档附件处理。
- 图片沿 `image-parts.ts` 生成协议 content parts；文档内容随用户消息注入并保留附件元信息。
- 底部工具条只包含功能按钮、模型切换、发送或停止；无危险操作权限与收起按钮。
