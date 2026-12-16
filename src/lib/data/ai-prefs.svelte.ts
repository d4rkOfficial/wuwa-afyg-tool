// AI 助手偏好（持久化到 IndexedDB）：是否启用 AI 助手 + 人设提示词
import { browser } from '$app/environment'
import { dbGet, dbSet } from './db'
import { DEFAULT_SYSTEM_PROMPT } from '$lib/ai/persona'

export interface AiGenPrefs {
    enabled: boolean
    systemPrompt: string
}

const PREFS_KEY = 'ai-gen-prefs'

const DEFAULT_PREFS: AiGenPrefs = {
    enabled: false,
    systemPrompt: DEFAULT_SYSTEM_PROMPT
}

let _prefs: AiGenPrefs = $state({ ...DEFAULT_PREFS })
let _loaded = false

export function getGenPrefs(): AiGenPrefs {
    return _prefs
}

export const isAiEnabled = (): boolean => _prefs.enabled

export function getSystemPrompt(): string {
    return _prefs.systemPrompt.trim()
}

export async function loadGenPrefs(): Promise<void> {
    if (!browser || _loaded) return
    const stored = await dbGet<Partial<AiGenPrefs>>(PREFS_KEY)
    if (stored?.data && typeof stored.data === 'object') {
        const d = stored.data as Record<string, unknown>
        _prefs = {
            enabled: typeof d.enabled === 'boolean' ? d.enabled : DEFAULT_PREFS.enabled,
            systemPrompt:
                typeof d.systemPrompt === 'string' && d.systemPrompt.trim()
                    ? d.systemPrompt
                    : DEFAULT_PREFS.systemPrompt
        }
    }
    _loaded = true
}

export async function updateGenPrefs(patch: Partial<AiGenPrefs>): Promise<void> {
    _prefs = { ..._prefs, ...patch }
    if (browser) await dbSet(PREFS_KEY, _prefs)
}
