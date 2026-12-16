// DeepSeek Responses API 流式客户端：原生服务端 web_search + 函数工具（仅 DeepSeek 官方 / deepseek-v4-flash 支持）
// 协议差异：POST /responses、items 消息结构、reasoning.effort、max_output_tokens、SSE 事件带 type 字段、无 [DONE]
import { AiClientError } from './client'
import { buildRequestHeaders } from './provider-headers'

const TIMEOUT_MS = 240000
const MAX_OUTPUT_TOKENS = 65536

// ── Responses API item 类型 ──

export interface ResponseMessageItem {
    type: 'message'
    role: 'user' | 'assistant' | 'system'
    /**
     * @desc Responses 的 content parts。
     * `text` 与 `image_url` 都可选：文本 part 用 `input_text` / `output_text`，
     * 图片附件用 `input_image`（且 `image_url` 是**字符串**，与 Chat Completions 的对象形状不同）。
     * 形状的唯一真源是 `image-parts.ts`，两侧都有单测钉住。
     */
    content: Array<{ type: string; text?: string; image_url?: string }>
}

export interface ResponseFunctionCallItem {
    type: 'function_call'
    id?: string
    call_id?: string
    name: string
    arguments: string
}

export interface ResponseFunctionCallOutputItem {
    type: 'function_call_output'
    call_id: string
    output: string
}

export interface ResponseWebSearchCallItem {
    type: 'web_search_call'
    id: string
}

export type ResponsesItem =
    ResponseMessageItem | ResponseFunctionCallItem | ResponseFunctionCallOutputItem | ResponseWebSearchCallItem

// ── 流式选项与结果 ──

export interface ResponsesStreamOptions {
    apiKey: string
    model: string
    baseUrl: string
    instructions?: string
    input: ResponsesItem[]
    // 现有函数工具（ChatCompletions 结构），内部转为 Responses 结构并追加 web_search
    tools?: unknown[]
    reasoningEffort?: 'low' | 'medium' | 'high'
    signal?: AbortSignal
    /** @desc 单次请求的最大输出 token（缺省用内置默认值） */
    maxOutputTokens?: number
    /** @desc 提供商自定义请求头 */
    headers?: Record<string, string>
    /** @desc 会话编号（用于 OpenCode 会话头自动生成） */
    sessionId?: string
    onDelta?: (delta: { content?: string; reasoning?: string }) => void
    onSearch?: (status: 'searching' | 'completed', query?: string) => void
}

export interface ResponsesStreamResult {
    content: string
    reasoning: string
    usage?: Record<string, unknown>
    finishReason?: string
    // 本轮新增的 output items（assistant message / function_call / web_search_call），下轮原样回传
    items: ResponsesItem[]
}

// Responses 工具结构：{type:'function', name, description, parameters}
function toResponsesTools(tools: unknown[] | undefined): unknown[] {
    const list: unknown[] = []
    for (const t of tools ?? []) {
        const fn = (t as { type?: string; function?: { name?: string; description?: string; parameters?: unknown } })
            ?.function
        if (!fn?.name) continue
        list.push({
            type: 'function',
            name: fn.name,
            description: fn.description ?? '',
            parameters: fn.parameters ?? { type: 'object', properties: {} }
        })
    }
    list.push({ type: 'web_search' })
    return list
}

function parseErrorPayload(payload: unknown): string {
    const p = payload as { error?: { message?: string } | string }
    if (!p) return ''
    if (typeof p.error === 'string') return p.error
    return p.error?.message ?? ''
}

export async function responsesStream(options: ResponsesStreamOptions): Promise<ResponsesStreamResult> {
    const { apiKey, model, baseUrl, input, signal } = options
    if (!apiKey.trim()) throw new AiClientError('未配置 AI API Key', 'no-key')

    const body: Record<string, unknown> = {
        model,
        input,
        stream: true,
        temperature: 0.3,
        max_output_tokens: options.maxOutputTokens ?? MAX_OUTPUT_TOKENS,
        tools: toResponsesTools(options.tools),
        tool_choice: 'auto'
    }
    if (options.instructions?.trim()) body.instructions = options.instructions.trim()
    if (options.reasoningEffort) body.reasoning = { effort: options.reasoningEffort }

    const base = baseUrl.trim().replace(/\/+$/, '')
    const abort = signal ? AbortSignal.any([AbortSignal.timeout(TIMEOUT_MS), signal]) : AbortSignal.timeout(TIMEOUT_MS)

    let res: Response
    try {
        res = await fetch(`${base}/responses`, {
            method: 'POST',
            headers: buildRequestHeaders(base, options.headers, {
                apiKey,
                sessionId: options.sessionId,
                includeUserAgent: false
            }),
            body: JSON.stringify(body),
            signal: abort
        })
    } catch (e) {
        const err = e instanceof Error ? e.message : String(e)
        if (err.includes('AbortError') || err.includes('TimeoutError')) {
            if (signal?.aborted) throw new AiClientError('已停止生成', 'aborted')
            throw new AiClientError('AI 请求超时', '请求超时，请重试或换模型')
        }
        throw new AiClientError(`无法连接 AI 服务（${base}）：${err}`, err)
    }

    if (!res.ok) {
        let detail = ''
        try {
            const payload = (await res.json()) as { error?: { message?: string } | string }
            detail = parseErrorPayload(payload)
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
    let usage: Record<string, unknown> | undefined
    // item_id → 累积的函数调用
    const functionCalls = new Map<string, { id?: string; call_id?: string; name: string; args: string }>()
    const webSearchCalls = new Map<string, { id: string; query?: string }>()
    let completedPayload: Record<string, unknown> | null = null

    /** @desc 处理一行 SSE（与 Chat Completions 同理：流结束后的残余缓冲也要走同一解析路径） */
    const handleLine = (line: string): void => {
        const trimmed = line.trim()
        if (!trimmed.startsWith('data:')) return
        const payload = trimmed.slice(5).trim()
        if (!payload) return
        let chunk: Record<string, unknown>
        try {
            chunk = JSON.parse(payload) as Record<string, unknown>
        } catch {
            return
        }
        const type = String(chunk.type ?? '')
        switch (type) {
            case 'response.output_text.delta':
                if (typeof chunk.delta === 'string') {
                    content += chunk.delta
                    options.onDelta?.({ content: chunk.delta })
                }
                break
            case 'response.reasoning_text.delta':
                if (typeof chunk.delta === 'string') {
                    reasoning += chunk.delta
                    options.onDelta?.({ reasoning: chunk.delta })
                }
                break
            case 'response.function_call_arguments.delta': {
                const itemId = String(chunk.item_id ?? '')
                if (!itemId) break
                const cur = functionCalls.get(itemId) ?? { name: '', args: '' }
                if (typeof chunk.delta === 'string') cur.args += chunk.delta
                functionCalls.set(itemId, cur)
                break
            }
            case 'response.output_item.done': {
                const item = chunk.item as Record<string, unknown> | undefined
                if (!item) break
                if (item.type === 'function_call') {
                    const itemId = String(item.id ?? '')
                    const cur = functionCalls.get(itemId) ?? { name: '', args: '' }
                    cur.id = itemId
                    if (typeof item.call_id === 'string') cur.call_id = item.call_id
                    if (typeof item.name === 'string' && !cur.name) cur.name = item.name
                    if (typeof item.arguments === 'string' && item.arguments) cur.args = item.arguments
                    functionCalls.set(itemId, cur)
                } else if (item.type === 'web_search_call') {
                    const id = String(item.id ?? '')
                    const action = item.action as { query?: string } | undefined
                    webSearchCalls.set(id, { id, query: action?.query })
                    options.onSearch?.('completed', action?.query)
                }
                break
            }
            case 'response.web_search_call.in_progress':
            case 'response.web_search_call.searching':
                options.onSearch?.('searching')
                break
            case 'response.completed':
            case 'response.incomplete': {
                completedPayload = chunk.response as Record<string, unknown> | null
                // usage 真源在 response 对象上（规范形态）；少数实现放在事件顶层，两者都认
                const responseUsage = completedPayload?.usage
                if (responseUsage) usage = responseUsage as Record<string, unknown>
                else if (chunk.usage) usage = chunk.usage as Record<string, unknown>
                const status = (chunk.response as { status?: string })?.status
                if (typeof status === 'string') finishReason = status
                // 服务端把「输出触顶」标记为 incomplete + incomplete_details.reason=max_output_tokens；
                // 统一映射成 Chat Completions 的 'length'，界面才对两种协议说同一句话。
                const details = (chunk.response as { incomplete_details?: { reason?: string } })?.incomplete_details
                if (type === 'response.incomplete' || details?.reason === 'max_output_tokens') finishReason = 'length'
                break
            }
            case 'response.failed': {
                const errPayload = (chunk.response as { error?: unknown }) ?? chunk
                throw new AiClientError(`AI 流错误：${parseErrorPayload(errPayload) || '生成失败'}`, payload)
            }
            default:
                break
        }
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
        // 见 client.ts 的同名处理：最后一条 data 可能不带换行，不 flush 会丢掉末尾内容
        buffer += decoder.decode()
        if (buffer.trim()) handleLine(buffer)
    } catch (e) {
        if (e instanceof AiClientError) throw e
        const err = e instanceof Error ? e.message : String(e)
        throw new AiClientError(`读取流失败：${err}`, err)
    }

    // 以 response.completed 的 output 为准组装 items（兜底：用事件累积的数据）
    const items: ResponsesItem[] = []
    // 显式断言：completedPayload 只在 handleLine 回调里赋值，TS 的控制流分析会把它窄化成 null
    const completedOutput = ((completedPayload as Record<string, unknown> | null)?.output as unknown[]) ?? null
    if (Array.isArray(completedOutput)) {
        for (const raw of completedOutput) {
            const item = raw as Record<string, unknown>
            if (item.type === 'message') {
                items.push({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: content }] })
            } else if (item.type === 'function_call') {
                const itemId = String(item.id ?? '')
                const cur = functionCalls.get(itemId) ?? {
                    name: String(item.name ?? ''),
                    args: String(item.arguments ?? '')
                }
                items.push({
                    type: 'function_call',
                    id: itemId,
                    call_id: String(item.call_id ?? itemId),
                    name: cur.name || String(item.name ?? ''),
                    arguments: cur.args || String(item.arguments ?? '')
                })
            } else if (item.type === 'web_search_call') {
                items.push({ type: 'web_search_call', id: String(item.id ?? '') })
            }
        }
    } else {
        if (content)
            items.push({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: content }] })
        for (const [, fc] of functionCalls) {
            const id = fc.id ?? fc.call_id ?? `fc-${Math.random().toString(36).slice(2, 8)}`
            items.push({ type: 'function_call', id, call_id: fc.call_id ?? id, name: fc.name, arguments: fc.args })
        }
        for (const [, wc] of webSearchCalls) items.push({ type: 'web_search_call', id: wc.id })
    }

    return { content, reasoning, usage, finishReason: finishReason || undefined, items }
}

// 是否启用 Responses API（仅 DeepSeek 官方 + deepseek-v4-flash 支持原生 web_search）
export function supportsResponsesWebSearch(baseUrl: string, model: string): boolean {
    try {
        return new URL(baseUrl).host === 'api.deepseek.com' && model.trim() === 'deepseek-v4-flash'
    } catch {
        return false
    }
}
