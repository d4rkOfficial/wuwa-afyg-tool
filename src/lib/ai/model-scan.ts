import { normalizeRequestHeaders } from './provider-headers'

/** @desc 扫描接口返回的模型标识列表（仅提取 id/name） */
export interface ModelScanInput {
    baseUrl: string
    apiKey: string
    headers?: Record<string, string>
}

const str = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')

/** @desc 解析不同 OpenAI 兼容 /models 响应结构，输出去重后的模型 id 列表 */
export const parseModelIds = (payload: unknown): string[] => {
    const root = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {}
    const raw = Array.isArray(payload)
        ? payload
        : Array.isArray(root.data)
          ? root.data
          : Array.isArray(root.models)
            ? root.models
            : []
    const seen = new Set<string>()
    const out: string[] = []
    for (const item of raw) {
        let id = ''
        if (typeof item === 'string') id = str(item)
        else if (item && typeof item === 'object') {
            const obj = item as Record<string, unknown>
            id = str(obj.id) || str(obj.name) || str(obj.model)
        }
        if (!id || seen.has(id)) continue
        seen.add(id)
        out.push(id)
        if (out.length >= 500) break
    }
    return out
}

/** @desc 通过站点同源代理扫描提供商模型列表（自定义请求头一并带给上游） */
export const scanProviderModels = async (input: ModelScanInput, signal?: AbortSignal): Promise<string[]> => {
    const res = await fetch('/api/ai/models', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            baseUrl: input.baseUrl.trim(),
            apiKey: input.apiKey.trim(),
            headers: normalizeRequestHeaders(input.headers)
        }),
        signal
    })
    let payload: Record<string, unknown> = {}
    try {
        payload = (await res.json()) as Record<string, unknown>
    } catch {
        /* 非法 JSON 落到下方错误分支 */
    }
    if (!res.ok || payload.ok === false) {
        const message = str(payload.error) || `扫描模型失败（HTTP ${res.status}）`
        throw new Error(message)
    }
    return parseModelIds(payload)
}
