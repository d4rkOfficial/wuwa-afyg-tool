export const OPENCODE_SESSION_HEADER = 'x-opencode-session'
export const OPENCODE_USER_AGENT = 'wuwa-afyg-tool/0.0.1'
/** @desc 提供商自定义请求头默认值：OpenCode 会话头（值为空时按请求自动生成会话编号） */
export const DEFAULT_OPENCODE_HEADERS: Record<string, string> = { [OPENCODE_SESSION_HEADER]: '' }

const OPENCODE_HOST = 'opencode.ai'
const SESSION_ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/
let fallbackSequence = 0

/** @desc 仅识别 OpenCode 的 HTTP(S) 域名。 */
export const isOpenCodeBaseUrl = (baseUrl: string): boolean => {
    try {
        const { protocol, hostname } = new URL(baseUrl)
        const host = hostname.toLowerCase().replace(/\.$/, '')
        return (
            (protocol === 'https:' || protocol === 'http:') &&
            (host === OPENCODE_HOST || host.endsWith(`.${OPENCODE_HOST}`))
        )
    } catch {
        return false
    }
}

/** @desc 无 UUID 或随机数 API 时，用时间和进程内序号区分同一毫秒的会话。 */
export const createOpenCodeSessionId = (): string => {
    try {
        const uuid = globalThis.crypto?.randomUUID?.()
        if (uuid) return `ses_${uuid}`
    } catch {
        // 继续使用随机字节。
    }
    try {
        const bytes = globalThis.crypto?.getRandomValues?.(new Uint8Array(16))
        if (bytes) return `ses_${Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')}`
    } catch {
        // 继续使用时间和序号。
    }
    fallbackSequence += 1
    return `ses_${Date.now().toString(36)}_${fallbackSequence.toString(36)}`
}

/** @desc 会话编号只接受可安全写入 HTTP 请求头的 ASCII 字符。 */
export const normalizeOpenCodeSessionId = (value: unknown): string | undefined =>
    typeof value === 'string' && SESSION_ID_PATTERN.test(value) ? value : undefined

/** @desc 按当前请求目标决定是否添加 OpenCode 专用头。 */
export const buildProviderHeaders = (
    baseUrl: string,
    { sessionId, includeUserAgent }: { sessionId?: string; includeUserAgent?: boolean } = {}
): Record<string, string> => {
    if (!isOpenCodeBaseUrl(baseUrl)) return {}
    const headers = { [OPENCODE_SESSION_HEADER]: normalizeOpenCodeSessionId(sessionId) ?? createOpenCodeSessionId() }
    return includeUserAgent ? { ...headers, 'User-Agent': OPENCODE_USER_AGENT } : headers
}

/** @desc 合法 HTTP 头名（RFC token）；值只去掉换行，避免请求头注入 */
const HEADER_NAME_PATTERN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/

/** @desc 归一化自定义请求头，丢弃非法头名，键保持用户输入，值转为字符串并去除换行 */
export const normalizeRequestHeaders = (value: unknown): Record<string, string> => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
    const out: Record<string, string> = {}
    for (const [rawKey, rawValue] of Object.entries(value as Record<string, unknown>)) {
        const key = rawKey.trim()
        if (!key || !HEADER_NAME_PATTERN.test(key)) continue
        out[key] = String(rawValue ?? '')
            .replace(/[\r\n]+/g, ' ')
            .trim()
    }
    return out
}

/**
 * @desc 组装发往提供商的请求头：基础头 + API Key + 自定义头；自定义头可覆盖基础头。
 * 值为空的 `x-opencode-session` 自动补当前会话编号；OpenCode 域名未显式配置该头时也自动补。
 */
export const buildRequestHeaders = (
    baseUrl: string,
    customHeaders: unknown,
    options: { apiKey?: string; sessionId?: string; includeUserAgent?: boolean } = {}
): Record<string, string> => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (options.apiKey) headers.Authorization = `Bearer ${options.apiKey}`
    const sessionId = normalizeOpenCodeSessionId(options.sessionId) ?? createOpenCodeSessionId()
    const custom = normalizeRequestHeaders(customHeaders)
    for (const [key, value] of Object.entries(custom)) {
        if (key.toLowerCase() === OPENCODE_SESSION_HEADER && !value) headers[key] = sessionId
        else headers[key] = value
    }
    const hasHeader = (name: string) => Object.keys(headers).some((key) => key.toLowerCase() === name)
    if (!hasHeader(OPENCODE_SESSION_HEADER) && isOpenCodeBaseUrl(baseUrl)) {
        headers[OPENCODE_SESSION_HEADER] = sessionId
    }
    if (options.includeUserAgent && !hasHeader('user-agent') && isOpenCodeBaseUrl(baseUrl)) {
        headers['User-Agent'] = OPENCODE_USER_AGENT
    }
    return headers
}
