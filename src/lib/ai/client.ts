// AI 流式客户端（OpenAI 兼容的 chat/completions；无 CORS 的端点自动走站点 /api/ai/stream 转发代理）
// 不绑定服务商：baseUrl / model 来自 AI 配置，这里只提供默认值。
import { toChatContentParts } from './image-parts'
import type { DocumentAttachment } from './documents'
import {
    buildRequestHeaders,
    createOpenCodeSessionId,
    isOpenCodeBaseUrl,
    normalizeOpenCodeSessionId,
    normalizeRequestHeaders
} from './provider-headers'

/** @desc 默认服务地址 / 模型（可在 AI 配置里改成任意 OpenAI 兼容端点与模型） */
const DEFAULT_BASE = 'https://api.deepseek.com'
const DEFAULT_MODEL = 'deepseek-v4-flash'
const TIMEOUT_MS = 240000
const MAX_TOKENS = 65536
// 支持浏览器直连（已配置 CORS）的 host；本地服务与白名单 host 直连，其余走站点代理
const DIRECT_BASE_HOSTS = ['api.deepseek.com']

/**
 * @desc 把内部消息转成请求体里的消息。
 *
 * 只有带图片附件的消息需要转换：`content` 由字符串变成 content parts，并把 `images`
 * 这个**内部字段摘掉**（它不是协议字段，发出去只会让服务商困惑）。
 * 其余消息原样传递，请求体保持原形状。
 */
export const toChatWireMessages = (messages: readonly ChatMessage[]): unknown[] =>
    messages.map((message) => {
        // webSearchCalls / ephemeral 与 images 一样是**内部字段**，不属于 Chat Completions 的协议形状，
        // 发出去只会让严格校验的服务商报 400。
        const {
            images,
            documents: _documents,
            webSearchCalls: _webSearchCalls,
            ephemeral: _ephemeral,
            ...rest
        } = message
        if (!images || images.length === 0) return rest
        return { ...rest, content: toChatContentParts(rest.content ?? '', images) }
    })

export interface ChatMessage {
    role: 'system' | 'user' | 'assistant' | 'tool'
    content: string
    name?: string
    tool_call_id?: string
    tool_calls?: Array<{
        id: string
        type: 'function'
        function: { name: string; arguments: string }
    }>
    // Responses API 模式：本轮的服务端 web_search 调用（下轮原样回传）
    webSearchCalls?: Array<{ id: string }>
    /**
     * @desc 图片附件（data URL 数组）。
     *
     * 为什么是**独立字段**而不是把 `content` 改成 content parts：`content` 被 token 估算、
     * Markdown 渲染、工具结果等多处按字符串消费，改类型会把这些消费点全部拖下水。
     * 这里只在**发请求那一刻**（`toChatWireMessages`）转成协议要求的 parts，
     * 转换逻辑与两条协议的形状差异集中在 `image-parts.ts`。
     */
    images?: string[]
    /** @desc 用户消息附带的文本文档（正文已拼进 content；此字段供界面与历史识别） */
    documents?: DocumentAttachment[]
    /**
     * @desc **仅本回合内有效**的临时消息（长任务模式自动追加的「继续推进」提示）。
     *
     * 它必须发给模型，但**不能进入下一轮历史**：否则每次自动继续都会在历史里多一条
     * 「继续」，越长越乱。`session.ts` 回传 `onMessages` 时会过滤掉它；
     * 协议层（`toChatWireMessages`）也会把这个内部字段摘掉。
     */
    ephemeral?: boolean
}

export interface ChatDelta {
    content?: string
    reasoning?: string
}

export interface ChatToolCall {
    id: string
    name: string
    arguments: string
}

export interface ChatResult {
    content: string
    reasoning: string
    usage?: {
        prompt_tokens?: number
        completion_tokens?: number
        total_tokens?: number
        [k: string]: unknown
    }
    finishReason?: string
    toolCalls?: ChatToolCall[]
}

interface StreamChunk {
    choices?: Array<{
        delta?: {
            content?: string | null
            /** @desc DeepSeek / 通义 等用 `reasoning_content` */
            reasoning_content?: string | null
            /**
             * @desc 思考内容的另一种写法（Ollama、OpenRouter 等）。
             * 两种字段名在「OpenAI 兼容」阵营里并存，只认前一个会让本地模型
             * 的思考链永远不显示（表现为「有思考但界面空白」）。
             */
            reasoning?: string | null
            tool_calls?: Array<{
                index?: number
                id?: string
                type?: string
                function?: { name?: string | null; arguments?: string | null }
            }>
        }
        finish_reason?: string | null
    }>
    usage?: ChatResult['usage']
    error?: { message?: string }
}

/** @desc AI 客户端错误（支持任意 OpenAI 兼容服务商，不绑定具体服务商） */
export class AiClientError extends Error {
    debug: string

    constructor(message: string, debug: string) {
        super(message)
        this.name = 'AiClientError'
        this.debug = debug
    }
}

export interface StreamOptions {
    onDelta?: (delta: ChatDelta) => void
    maxTokens?: number
    tools?: unknown[]
    reasoningEffort?: 'low' | 'medium' | 'high'
    baseUrl?: string
    sessionId?: string
    model?: string
    /** @desc 提供商自定义请求头（值为空的 x-opencode-session 自动补会话编号） */
    headers?: Record<string, string>
    signal?: AbortSignal
    /**
     * @desc 浏览器直连（`true` = 不经站点 /api/ai/stream 转发）。
     * 由配置文件声明：转发平台有请求体 / 执行时长限制，且会多一跳；端点自己支持 CORS 时直连更稳。
     * 端点不支持 CORS 时浏览器会在预检阶段拦下 —— 这是用户可感知的选择，不静默回退到代理。
     */
    direct?: boolean
    /** @desc 单次请求的最大输出 token（缺省用内置默认值） */
    maxOutputTokens?: number
}

/** @desc 响应是否因输出 token 上限被截断（`length` = Chat Completions 的标准值） */
export const isOutputTruncated = (finishReason?: string): boolean => finishReason === 'length'

function needsProxy(base: string, direct = false): boolean {
    // 无服务端的独立静态包没有 /api/ai/stream 可转发：只能浏览器直连，
    // 端点自身不支持 CORS 时会在预检阶段失败（错误会原样提示用户，不静默改道）
    if (__OFFLINE_BUILD__) return false
    // 用户显式选择浏览器直连：无条件直连（本地 / 公网都走这条路）
    if (direct) return false
    try {
        const u = new URL(base)
        // 本地服务（Ollama/LM Studio/vLLM 等）默认开放 CORS，浏览器直连即可
        if (u.hostname === 'localhost' || u.hostname === '127.0.0.1') return false
        return !DIRECT_BASE_HOSTS.includes(u.host)
    } catch {
        return true
    }
}

export async function chatCompletionStream(
    apiKey: string,
    messages: ChatMessage[],
    options: StreamOptions = {}
): Promise<ChatResult> {
    if (!apiKey.trim()) throw new Error('未配置 AI API Key')

    const maxTokens = options.maxTokens ?? options.maxOutputTokens ?? MAX_TOKENS
    const body: Record<string, unknown> = {
        model: options.model?.trim() || DEFAULT_MODEL,
        messages: toChatWireMessages(messages),
        stream: true,
        stream_options: { include_usage: true },
        temperature: 0.3,
        max_tokens: maxTokens
    }
    if (options.reasoningEffort) {
        body.reasoning_effort = options.reasoningEffort
    }
    if (options.tools && options.tools.length > 0) {
        body.tools = options.tools
        body.tool_choice = 'auto'
    }

    const base = (options.baseUrl ?? DEFAULT_BASE).trim().replace(/\/+$/, '')
    const sessionId = isOpenCodeBaseUrl(base)
        ? (normalizeOpenCodeSessionId(options.sessionId) ?? createOpenCodeSessionId())
        : undefined
    const signal = options.signal
        ? AbortSignal.any([AbortSignal.timeout(TIMEOUT_MS), options.signal])
        : AbortSignal.timeout(TIMEOUT_MS)

    let res: Response
    const customHeaders = normalizeRequestHeaders(options.headers)
    try {
        if (needsProxy(base, options.direct)) {
            // 无 CORS 的端点：经站点 /api/ai/stream 转发（同源，绕过浏览器预检）
            res = await fetch('/api/ai/stream', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    baseUrl: base,
                    apiKey,
                    body,
                    sessionId,
                    ...(Object.keys(customHeaders).length > 0 ? { headers: customHeaders } : {})
                }),
                signal
            })
        } else {
            res = await fetch(`${base}/chat/completions`, {
                method: 'POST',
                headers: buildRequestHeaders(base, customHeaders, {
                    apiKey,
                    sessionId,
                    includeUserAgent: false
                }),
                body: JSON.stringify(body),
                // 直连时浏览器自动跳转可将自定义请求头带到其他域名。
                redirect: sessionId ? 'error' : undefined,
                signal
            })
        }
    } catch (e) {
        const err = e instanceof Error ? e.message : String(e)
        if (err.includes('AbortError') || err.includes('TimeoutError')) {
            if (options.signal?.aborted) {
                throw new AiClientError('已停止生成', 'aborted')
            }
            throw new AiClientError('AI 请求超时', '请求超时，请重试或换模型')
        }
        throw new AiClientError(`无法连接 AI 服务（${base}）：${err}`, err)
    }

    if (!res.ok) {
        let detail = ''
        try {
            const payload = (await res.json()) as { error?: { message?: string }; message?: string }
            detail = payload?.error?.message ?? payload?.message ?? ''
        } catch {
            /* ignore */
        }
        throw new AiClientError(`AI 接口错误（HTTP ${res.status}）：${detail || res.statusText}`, `HTTP ${res.status}`)
    }

    if (!res.body) throw new AiClientError('AI 响应无 body', '响应无 body')

    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    let content = ''
    let reasoning = ''
    let finishReason = ''
    let usage: ChatResult['usage'] | undefined
    const toolCalls = new Map<number, { id: string; name: string; args: string }>()

    /** @desc 处理一行 SSE（抽成函数是为了让「流结束后缓冲里剩下的最后一行」走同一条解析路径） */
    const handleLine = (line: string): void => {
        const trimmed = line.trim()
        if (!trimmed.startsWith('data:')) return
        const payload = trimmed.slice(5).trim()
        if (payload === '[DONE]') return
        let chunk: StreamChunk
        try {
            chunk = JSON.parse(payload)
        } catch {
            return
        }
        if (chunk.error?.message) throw new AiClientError(`AI 流错误：${chunk.error.message}`, payload)
        const delta = chunk.choices?.[0]?.delta
        if (delta?.content) {
            content += delta.content
            options.onDelta?.({ content: delta.content })
        }
        // 思考增量：字段名按 `reasoning_content` → `reasoning` 依次回退（见 StreamChunk 的说明）
        const reasoningDelta = delta?.reasoning_content ?? delta?.reasoning
        if (reasoningDelta) {
            reasoning += reasoningDelta
            options.onDelta?.({ reasoning: reasoningDelta })
        }
        if (delta?.tool_calls) {
            for (const tc of delta.tool_calls) {
                const idx = tc.index ?? 0
                const cur = toolCalls.get(idx) ?? { id: '', name: '', args: '' }
                if (tc.id) cur.id += tc.id
                if (tc.function?.name) cur.name += tc.function.name
                if (tc.function?.arguments) cur.args += tc.function.arguments
                toolCalls.set(idx, cur)
            }
        }
        if (chunk.choices?.[0]?.finish_reason) finishReason = chunk.choices[0].finish_reason
        if (chunk.usage) usage = chunk.usage
    }

    try {
        for (;;) {
            const { done, value } = await reader.read()
            if (done) break
            buffer += decoder.decode(value, { stream: true })
            const lines = buffer.split('\n')
            buffer = lines.pop() ?? ''
            for (const line of lines) handleLine(line)
        }
        // 少数实现最后一条 data 不带换行（甚至 `[DONE]` 也没有）：不 flush 就会静默丢掉最后一个 chunk，
        // 症状正是「回复/工具参数在结尾处莫名缺一截」。
        buffer += decoder.decode()
        if (buffer.trim()) handleLine(buffer)
    } catch (e) {
        if (e instanceof AiClientError) throw e
        const err = e instanceof Error ? e.message : String(e)
        throw new AiClientError(`读取流失败：${err}`, err)
    }

    const calls: ChatToolCall[] = [...toolCalls.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([, v]) => ({ id: v.id, name: v.name, arguments: v.args }))

    return {
        content,
        reasoning,
        usage,
        finishReason: finishReason || undefined,
        toolCalls: calls.length ? calls : undefined
    }
}
