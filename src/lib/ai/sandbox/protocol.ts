/**
 * @desc 代码沙箱的沙箱 ↔ 宿主消息契约与执行上限。
 *
 * 单独成文件的两个理由：
 * 1. Worker 与页面两侧共用同一份类型，避免消息形状漂移；
 * 2. 「哪些字段会跨进程」一眼可见 —— 跨进程的只有脚本文本、工具名、以及工具调用/结果，
 *    **没有任何密钥或宿主对象**。
 */

/** @desc 一次脚本执行的结果（结构化） */
export type RunScriptPayload =
    { ok: true; value: unknown; logs: string[]; truncated?: boolean } | { ok: false; error: string; logs: string[] }

/** @desc 宿主 → 沙箱 */
export type HostToSandbox =
    | { type: 'run'; source: string; toolNames: string[]; unlimitedToolCalls?: boolean }
    | { type: 'tool-result'; callId: number; raw: string }

/** @desc 沙箱 → 宿主 */
export type SandboxToHost =
    | { type: 'tool-call'; callId: number; name: string; args: Record<string, unknown> }
    | { type: 'done'; payload: RunScriptPayload }

/**
 * @desc 工具调用桥：沙箱里调工具时由宿主实现。
 * 宿主侧必须是**真正的 `executeTool`** —— 于是能力门控与阶段守卫照样生效。
 */
export type SandboxInvoke = (name: string, args: Record<string, unknown>) => Promise<string>

/** @desc 工具层看到的执行器签名（沙箱路径与真 window 路径同签名，由工具按上下文二选一） */
export interface RunScriptRequest {
    source: string
    /** @desc 仅沙箱路径：可注入到沙箱全局的工具名（宿主已按当前上下文能力过滤） */
    toolNames?: string[]
    /** @desc 仅沙箱路径：工具调用桥 */
    invoke?: SandboxInvoke
    /** @desc 仅沙箱路径：保存过的辅助函数片段（新增片段会在下一次执行前加载进 Worker） */
    prelude?: string[]
    /** @desc 目标（goal）进行中时取消单次脚本工具调用次数上限 */
    unlimitedToolCalls?: boolean
}

export type RunScriptResult = RunScriptPayload
export type RunScriptFn = (request: RunScriptRequest) => Promise<RunScriptResult>

/**
 * @desc 单次脚本超时（到点由宿主 `worker.terminate()` 强杀）。
 *
 * 批量调用工具、批量绑定 Buff 等任务需要较长执行时间，因此上限为 2 分钟，仍保留强制终止兜底。
 */
export const RUN_JS_TIMEOUT_MS = 120_000

/** @desc 单次脚本允许的工具调用次数上限（防脚本无限循环调用工具） */
export const RUN_JS_MAX_TOOL_CALLS = 50

/** @desc 是否已触发单次脚本工具调用次数上限（目标进行中不受限） */
export const isToolCallLimitReached = (toolCallCount: number, unlimited = false): boolean =>
    !unlimited && toolCallCount >= RUN_JS_MAX_TOOL_CALLS

/** @desc `console` 日志条数上限 */
export const RUN_JS_MAX_LOGS = 200

/** @desc `console` 日志正文的合计字符上限（条数之外再按总长度兜底，防止单条超长日志撑爆上下文） */
export const RUN_JS_MAX_LOG_CHARS = 20_000

/** @desc 返回值序列化后的字符上限（超出则退化成截断字符串，而不是把上下文撑爆） */
export const RUN_JS_MAX_OUTPUT_CHARS = 20_000

/** @desc 报错文本的字符上限（错误栈/序列化异常可能很长，但只需要可读原因） */
export const RUN_JS_MAX_ERROR_CHARS = 4_000
