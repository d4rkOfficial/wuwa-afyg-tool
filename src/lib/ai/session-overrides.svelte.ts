/**
 * @desc AI 会话级覆盖层：让「模型配置 / 思考强度」可以在助手弹窗里即时切换，而不写回持久化设置。
 * 解析顺序：会话覆盖 → 持久化配置 → 内置默认。覆盖项只存在于内存，刷新即恢复。
 */
import { getAiConfig, getAiProfiles } from './config.svelte'
import { coerceThinkingLevel, type ThinkingLevel } from './thinking'

export interface ResolvedAiConfig {
    profileId: string
    label: string
    baseUrl: string
    model: string
    apiKey: string
    headers: Record<string, string>
    thinkingLevel: ThinkingLevel
    contextWindow: number
    maxOutputTokens: number
    maxToolRounds: number
    directRequest: boolean
}

let _profileId = $state<string | null>(null)
let _model = $state<string | null>(null)
let _thinkingLevel = $state<ThinkingLevel | null>(null)

export const setSessionProfile = (id: string): void => {
    _profileId = id
    _model = null
}

export const setSessionModel = (profileId: string, model: string): void => {
    _profileId = profileId
    _model = model.trim() || null
}

export const setSessionThinkingLevel = (level: ThinkingLevel): void => {
    _thinkingLevel = level
}

export const resolveAiConfig = (): ResolvedAiConfig => {
    const fallback = getAiConfig()
    const picked = _profileId === null ? undefined : getAiProfiles().find((p) => p.id === _profileId)
    const profile = picked ?? fallback
    return {
        profileId: profile.id,
        label: profile.label,
        baseUrl: profile.baseUrl,
        model: (picked ? _model : null)?.trim() || profile.models[0] || '',
        apiKey: profile.apiKey,
        headers: profile.headers,
        thinkingLevel: _thinkingLevel ?? coerceThinkingLevel(profile.reasoningEffort),
        contextWindow: profile.contextWindow,
        maxOutputTokens: profile.maxOutputTokens,
        maxToolRounds: profile.maxToolRounds,
        directRequest: profile.directRequest
    }
}
