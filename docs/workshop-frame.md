# 工坊 iframe 桥接

工坊（椰果工坊站点）在工具箱里由 `<iframe title="椰果工坊">` 打开。上传页据此直接取工具箱里的工程，不必先导出文件再选文件。

| 项       | 说明                                                                                                         |
| -------- | ------------------------------------------------------------------------------------------------------------ |
| 打开方   | 工具箱「工坊页」弹窗、工坊工程列表的「详情」                                                                 |
| 协议     | `postMessage`，消息类型统一 `coconut:` 前缀                                                                  |
| 工具箱侧 | `src/lib/data/workshop-frame.utils.ts` + `src/lib/components/page/home/workshop/workshop-frame-modal.svelte` |
| 工坊侧   | `src/lib/toolbox-bridge.ts` + `src/components/wk/upload-form.tsx`                                            |

## 消息

工坊 → 工具箱：

| type                       | 载荷 | 说明                               |
| -------------------------- | ---- | ---------------------------------- |
| `coconut:hello`            | 无   | 上传页挂载后询问父窗口是不是工具箱 |
| `coconut:request-projects` | 无   | 要工程列表                         |
| `coconut:request-project`  | `id` | 要这个工程的导出文件               |

工具箱 → 工坊：

| type               | 载荷                                               | 说明                                        |
| ------------------ | -------------------------------------------------- | ------------------------------------------- |
| `coconut:toolbox`  | 无                                                 | 确认宿主；工坊收到后才显示「从工具箱上传」  |
| `coconut:projects` | `projects[]`：`id` / `name` / `createdAt` / `team` | 未归档工程的摘要，`team` 为已配置的角色名   |
| `coconut:project`  | `id` + `payload{name, fileText}` 或 `error`        | `fileText` 等同「导出工程」得到的 JSON 文本 |

## 约定

| 项          | 规则                                                                        |
| ----------- | --------------------------------------------------------------------------- |
| 来源校验    | 工具箱只应答本弹窗 iframe 的窗口（`event.source === iframe.contentWindow`） |
| 目标 origin | 应答的 `targetOrigin` 取请求自身的 `event.origin`，不广播                   |
| 工坊侧校验  | 只接受 `window.parent` 发来的消息；不在 iframe 里时不发 `hello`、不显示入口 |
| 工程范围    | 只列未归档工程；`fileText` 是 `{ version, exportedAt, project }` 信封       |
| 超时        | 工坊侧 5 秒没有应答即按不可用处理，提示从工具箱里打开上传页                 |
