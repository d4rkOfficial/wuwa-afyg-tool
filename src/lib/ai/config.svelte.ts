// AI 助手提供商配置文件（持久化到 IndexedDB）：每个提供商含独立的服务地址、API Key、自定义请求头与可用模型列表
import { browser } from '$app/environment'
import { dbGet, dbSet } from '$lib/data/db'
import { coerceThinkingLevel, type ThinkingLevel } from './thinking'
import { DEFAULT_OPENCODE_HEADERS, normalizeRequestHeaders } from './provider-headers'

export interface AiProfile {
    id: string
    label: string
    baseUrl: string
    apiKey: string
    /** @desc 自定义请求头；默认含 OpenCode 会话头（值为空时按请求自动生成会话编号） */
    headers: Record<string, string>
    /** @desc 通过扫描 /models 或手动添加得到的可用模型列表 */
    models: string[]
    /**
     * @desc 思考强度**持久化默认**（档位定义与协议映射见 `./thinking`）。
     * 助手弹窗可作会话级覆盖，但覆盖不写回这里 —— 见 `./session-overrides.svelte`。
     */
    reasoningEffort: ThinkingLevel
    /**
     * @desc 上下文窗口（token 数），助手弹窗**用量圈的分母**。
     *
     * 为什么必须由用户声明：本应用的服务地址与模型名都是自由文本，没有 `pi-ai` 那样的模型目录
     * 可查 `contextWindow`，服务商也不会在响应里下发窗口大小。故只能按配置文件填，
     * 缺失/非法由 `coerceContextWindow()` 回落默认值（不臆造、也不让分母为 0）。
     */
    contextWindow: number
    /**
     * @desc 单次请求的最大**输出** token（请求体的 `max_tokens` / `max_output_tokens`）。
     *
     * 它决定一次回复最多能写多长：思考模型会先消耗它做推理，再输出正文 ——
     * 上限偏小（或服务商默认值偏小）时正文会在半句处被砍断，而流式协议只会给一个
     * `finish_reason=length`，界面看起来就是「莫名其妙截断」。故开放给用户按模型填写。
     */
    maxOutputTokens: number
    /**
     * @desc 单个回合内允许的工具轮次上限（模型调用 → 执行工具 → 再调模型的循环次数）。
     *
     * 为什么开放：查数据 + 改配置 + 校验这类任务很容易超过固定轮次，到顶后回合会被静默掐断。
     * 故改由配置声明，默认值也放宽；到顶时会向界面明确报告，而不是假装正常结束。
     */
    maxToolRounds: number
    /**
     * @desc 是否**绕过**站点转发代理、由浏览器直连 AI 服务（`true` = 直连）。
     *
     * 为什么要给用户这个开关：
     * - Cloudflare / Vercel 的转发有请求体与执行时长限制，附图的回合容易被平台掐断；
     * - 部分端点本身支持 CORS，直连还能少一跳、少暴露一次 API Key。
     * 代价：端点必须自己配置 CORS（预检要放行 `Authorization` 头），否则浏览器会拦下。
     * 默认 `false` = 自动策略（本地 / 已知支持 CORS 的 host 直连，其余走代理）。
     */
    directRequest: boolean
}

/** @desc 归一化模型列表：去空白、去重、保序；非数组/空值返回空列表 */
export const coerceModels = (value: unknown): string[] => {
    const list = Array.isArray(value) ? value : typeof value === 'string' && value.trim() ? [value] : []
    const seen = new Set<string>()
    const out: string[] = []
    for (const item of list) {
        if (typeof item !== 'string') continue
        const name = item.trim()
        if (!name || seen.has(name)) continue
        seen.add(name)
        out.push(name)
    }
    return out
}

/** @desc 归一化自定义请求头对象 */
export const coerceProviderHeaders = (value: unknown): Record<string, string> => normalizeRequestHeaders(value)

/** @desc 上下文窗口默认值（token）：256k，覆盖当前主流模型的常见窗口 */
export const DEFAULT_CONTEXT_WINDOW = 256_000

/** @desc 上下文窗口的合法区间：下限 1k 防止分母为 0 / 弧长失真，上限 10M 防止误填溢出 */
const MIN_CONTEXT_WINDOW = 1_000
const MAX_CONTEXT_WINDOW = 10_000_000

/** @desc 单次最大输出 token 默认值：64k（与多数 OpenAI 兼容端点的上限对齐） */
export const DEFAULT_MAX_OUTPUT_TOKENS = 65_536

/** @desc 输出 token 的合法区间：下限 256（再小连一句完整回答都放不下），上限 1M 防误填 */
const MIN_MAX_OUTPUT_TOKENS = 256
const MAX_MAX_OUTPUT_TOKENS = 1_000_000

/** @desc 工具轮次默认值：48（8 轮对「查数据 → 改配置 → 校验」这类任务明显不够） */
export const DEFAULT_MAX_TOOL_ROUNDS = 48

/** @desc 工具轮次的合法区间：至少 1 轮，最多 200 轮（防死循环把 API 额度烧光） */
const MIN_MAX_TOOL_ROUNDS = 1
const MAX_MAX_TOOL_ROUNDS = 200

/**
 * @desc 归一化「上下文窗口」：只接受区间内的有限数值并取整，其余（缺失 / 非数 / 越界）一律回落默认。
 * 与 `coerceThinkingLevel` 同一口径：字段缺失时静默补默认，而不是报错或留 `undefined`。
 */
export const coerceContextWindow = (value: unknown): number => {
    if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_CONTEXT_WINDOW
    const rounded = Math.round(value)
    if (rounded < MIN_CONTEXT_WINDOW || rounded > MAX_CONTEXT_WINDOW) return DEFAULT_CONTEXT_WINDOW
    return rounded
}

/** @desc 归一化「单次最大输出 token」（口径同 `coerceContextWindow`） */
export const coerceMaxOutputTokens = (value: unknown): number => {
    if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_MAX_OUTPUT_TOKENS
    const rounded = Math.round(value)
    if (rounded < MIN_MAX_OUTPUT_TOKENS || rounded > MAX_MAX_OUTPUT_TOKENS) return DEFAULT_MAX_OUTPUT_TOKENS
    return rounded
}

/** @desc 归一化「工具轮次上限」（口径同上） */
export const coerceMaxToolRounds = (value: unknown): number => {
    if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_MAX_TOOL_ROUNDS
    const rounded = Math.round(value)
    if (rounded < MIN_MAX_TOOL_ROUNDS || rounded > MAX_MAX_TOOL_ROUNDS) return DEFAULT_MAX_TOOL_ROUNDS
    return rounded
}

/** @desc 归一化「浏览器直连」开关：只认真正的 `true`，其余（缺失 / 非布尔值）一律 `false`（自动策略） */
export const coerceDirectRequest = (value: unknown): boolean =>
    value === undefined || value === null ? true : value === true

export interface AiConfig {
    activeProfileId: string
    profiles: AiProfile[]
}

// 内置默认配置文件（均可删除/修改）。**刻意不预填任何服务商**：服务地址与模型名全部留白，
// 由用户自己填；预填某一家会把「换个模型」变成「改掉别人的默认」。
const DEFAULT_PROFILES: AiProfile[] = [
    {
        id: 'default',
        label: '默认配置',
        baseUrl: '',
        apiKey: '',
        headers: { ...DEFAULT_OPENCODE_HEADERS },
        models: [],
        reasoningEffort: 'medium',
        contextWindow: DEFAULT_CONTEXT_WINDOW,
        maxOutputTokens: DEFAULT_MAX_OUTPUT_TOKENS,
        maxToolRounds: DEFAULT_MAX_TOOL_ROUNDS,
        directRequest: true
    }
]

/**
 * @desc 一份**空白**的新配置草稿（`id` 为空 = 尚未创建）。
 *
 * 三个刻意的选择：
 * 1. **不预先落库** —— 它只是弹窗的初始值；用户点保存时才 `addProfile`，取消则什么都不发生。
 * 2. **不拿当前生效配置预填** —— 否则用户会以为已经建好，且容易存出一份和现有配置重复的东西。
 * 3. 名称给一个随便取的占位（配置总得有个名字），其余输入框留白。
 */
export const createBlankAiProfile = (): AiProfile => ({
    id: '',
    label: '新配置',
    baseUrl: '',
    apiKey: '',
    headers: { ...DEFAULT_OPENCODE_HEADERS },
    models: [],
    reasoningEffort: 'medium',
    contextWindow: DEFAULT_CONTEXT_WINDOW,
    maxOutputTokens: DEFAULT_MAX_OUTPUT_TOKENS,
    maxToolRounds: DEFAULT_MAX_TOOL_ROUNDS,
    directRequest: true
})

const AI_CONFIG_KEY = 'ai-config'

// ── API Key 加密（AES-GCM，密钥由内置常量经 PBKDF2 派生；避免明文落盘，仅本地应用级防护）──
const ENC_PREFIX = 'enc:'
const SECRET_SOURCE = 'wuwa-afyg-tool-ai-key-v1'
const PBKDF2_SALT = 'wuwa-afyg-ai-salt'

let _encKeyPromise: Promise<CryptoKey> | null = null

function getEncKey(): Promise<CryptoKey> {
    if (!_encKeyPromise) {
        _encKeyPromise = (async () => {
            const base = await crypto.subtle.importKey(
                'raw',
                new TextEncoder().encode(SECRET_SOURCE),
                'PBKDF2',
                false,
                ['deriveKey']
            )
            return crypto.subtle.deriveKey(
                { name: 'PBKDF2', salt: new TextEncoder().encode(PBKDF2_SALT), iterations: 100_000, hash: 'SHA-256' },
                base,
                { name: 'AES-GCM', length: 256 },
                false,
                ['encrypt', 'decrypt']
            )
        })()
    }
    return _encKeyPromise
}

function b64Encode(bytes: Uint8Array): string {
    let bin = ''
    for (const b of bytes) bin += String.fromCharCode(b)
    return btoa(bin)
}

function b64Decode(b64: string): Uint8Array {
    const bin = atob(b64)
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    return bytes
}

async function encryptApiKey(plain: string): Promise<string> {
    if (!plain) return ''
    try {
        const key = await getEncKey()
        const iv = crypto.getRandomValues(new Uint8Array(12))
        const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(plain))
        const combined = new Uint8Array(iv.length + cipher.byteLength)
        combined.set(iv)
        combined.set(new Uint8Array(cipher), iv.length)
        return ENC_PREFIX + b64Encode(combined)
    } catch {
        // 非安全上下文等场景降级为明文保存
        return plain
    }
}

async function decryptApiKey(stored: string): Promise<string> {
    if (!stored) return ''
    if (!stored.startsWith(ENC_PREFIX)) return stored
    try {
        const key = await getEncKey()
        const combined = b64Decode(stored.slice(ENC_PREFIX.length))
        const plain = await crypto.subtle.decrypt(
            { name: 'AES-GCM', iv: combined.slice(0, 12) },
            key,
            combined.slice(12)
        )
        return new TextDecoder().decode(plain)
    } catch {
        return ''
    }
}

const DEFAULT_CONFIG: AiConfig = {
    activeProfileId: DEFAULT_PROFILES[0].id,
    profiles: DEFAULT_PROFILES
}

let _config: AiConfig = $state({
    activeProfileId: DEFAULT_CONFIG.activeProfileId,
    profiles: DEFAULT_PROFILES.map((p) => ({ ...p }))
})
let _loaded = false

// 持久化：内存保持明文，落盘前逐个加密 apiKey
async function persist(): Promise<void> {
    if (!browser) return
    const profiles: AiProfile[] = []
    for (const p of _config.profiles) {
        profiles.push({ ...p, apiKey: await encryptApiKey(p.apiKey) })
    }
    await dbSet(AI_CONFIG_KEY, { activeProfileId: _config.activeProfileId, profiles })
}

function findProfile(id: string): AiProfile | undefined {
    return _config.profiles.find((p) => p.id === id)
}

function activeProfile(): AiProfile {
    return findProfile(_config.activeProfileId) ?? _config.profiles[0]
}

export function getAiConfig(): AiProfile {
    return activeProfile()
}

export function getAiProfiles(): AiProfile[] {
    return _config.profiles
}

export function getActiveProfileId(): string {
    return _config.activeProfileId
}

export async function loadAiConfig(): Promise<void> {
    if (!browser || _loaded) return
    const stored = await dbGet<AiConfig>(AI_CONFIG_KEY)
    if (stored?.data && Array.isArray(stored.data.profiles) && stored.data.profiles.length > 0) {
        const profiles: AiProfile[] = []
        for (const p of stored.data.profiles) {
            if (!p || typeof p.baseUrl !== 'string') continue
            const legacy = p as AiProfile & { model?: unknown }
            const models =
                Array.isArray(p.models) && p.models.length > 0
                    ? coerceModels(p.models)
                    : typeof legacy.model === 'string'
                      ? coerceModels(legacy.model)
                      : []
            profiles.push({
                id: p.id || crypto.randomUUID(),
                label: p.label || models[0] || '配置',
                baseUrl: p.baseUrl,
                apiKey: await decryptApiKey(p.apiKey ?? ''),
                headers: p.headers ? coerceProviderHeaders(p.headers) : { ...DEFAULT_OPENCODE_HEADERS },
                models,
                // 归一化交给 `thinking.ts`：非法/缺失回落 medium，与新增 `off` 档前的读盘容错一致
                reasoningEffort: coerceThinkingLevel(p.reasoningEffort),
                contextWindow: coerceContextWindow(p.contextWindow),
                maxOutputTokens: coerceMaxOutputTokens(p.maxOutputTokens),
                maxToolRounds: coerceMaxToolRounds(p.maxToolRounds),
                directRequest: coerceDirectRequest(p.directRequest)
            })
        }
        if (profiles.length > 0) {
            const activeId = profiles.some((p) => p.id === stored.data.activeProfileId)
                ? stored.data.activeProfileId
                : profiles[0].id
            _config = { activeProfileId: activeId, profiles }
        }
    }
    _loaded = true
}

export async function setActiveProfile(id: string): Promise<boolean> {
    if (!findProfile(id)) return false
    _config.activeProfileId = id
    await persist()
    return true
}

export async function addProfile(
    label: string,
    patch: Partial<AiProfile> & { model?: string } = {}
): Promise<AiProfile> {
    const base = activeProfile()
    const models =
        patch.models !== undefined
            ? coerceModels(patch.models)
            : patch.model !== undefined
              ? coerceModels(patch.model)
              : []
    const profile: AiProfile = {
        id: `profile-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        label: label.trim() || '自定义',
        baseUrl: patch.baseUrl ?? base.baseUrl,
        apiKey: patch.apiKey ?? '',
        headers: patch.headers !== undefined ? coerceProviderHeaders(patch.headers) : { ...DEFAULT_OPENCODE_HEADERS },
        models,
        reasoningEffort: patch.reasoningEffort ?? base.reasoningEffort,
        contextWindow: patch.contextWindow ?? base.contextWindow,
        maxOutputTokens: patch.maxOutputTokens ?? base.maxOutputTokens,
        maxToolRounds: patch.maxToolRounds ?? base.maxToolRounds,
        directRequest: patch.directRequest ?? base.directRequest
    }
    _config = { ..._config, profiles: [..._config.profiles, profile] }
    _config.activeProfileId = profile.id
    await persist()
    return profile
}

export async function deleteProfile(id: string): Promise<boolean> {
    // 删除最后一个配置文件时自动恢复默认
    if (_config.profiles.length <= 1) {
        await resetAiConfig()
        return true
    }
    const idx = _config.profiles.findIndex((p) => p.id === id)
    if (idx === -1) return false
    const profiles = _config.profiles.filter((p) => p.id !== id)
    _config = {
        activeProfileId: _config.activeProfileId === id ? profiles[Math.max(0, idx - 1)].id : _config.activeProfileId,
        profiles
    }
    await persist()
    return true
}

export async function updateProfile(id: string, patch: Partial<AiProfile> & { model?: string }): Promise<boolean> {
    const profile = findProfile(id)
    if (!profile) return false
    const { model, ...rest } = patch
    const next: Partial<AiProfile> = { ...rest }
    if (rest.headers !== undefined) next.headers = coerceProviderHeaders(rest.headers)
    if (rest.models !== undefined) next.models = coerceModels(rest.models)
    else if (model !== undefined) next.models = coerceModels(model)
    Object.assign(profile, next)
    await persist()
    return true
}

export async function resetAiConfig(): Promise<void> {
    _config = {
        activeProfileId: DEFAULT_PROFILES[0].id,
        profiles: DEFAULT_PROFILES.map((p) => ({ ...p }))
    }
    await persist()
}
