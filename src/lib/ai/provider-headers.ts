export const OPENCODE_SESSION_HEADER = 'x-opencode-session'
export const OPENCODE_USER_AGENT = 'wuwa-afyg-tool/0.0.1'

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
