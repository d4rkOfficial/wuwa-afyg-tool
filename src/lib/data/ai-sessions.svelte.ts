/**
 * @desc AI 聊天会话：本地持久化多会话，切换会话时恢复模型历史消息与交互展示。
 * 会话是「对话上下文」的唯一来源；组件卸载 / 返回工具箱后不会丢。
 */
import { dbGet, dbSet } from '$lib/data/db'
import type { ChatInteraction } from '$lib/ai/chat-types'

export interface AiChatSession {
    id: string
    title: string
    createdAt: number
    updatedAt: number
    messages: unknown[]
    interactions: ChatInteraction[]
}

const KEY = 'ai-chat-sessions'
const MAX_SESSIONS = 30

let _sessions = $state<AiChatSession[]>([])
let _activeId = $state('')
let _loaded = $state(false)
let _saveTimer: ReturnType<typeof setTimeout> | null = null

const newId = () => `ai-session-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`

const normalize = (raw: unknown): AiChatSession[] => {
    if (!Array.isArray(raw)) return []
    return raw
        .filter((v): v is AiChatSession => {
            if (!v || typeof v !== 'object') return false
            const s = v as Partial<AiChatSession>
            return typeof s.id === 'string' && typeof s.title === 'string' && Array.isArray(s.messages)
        })
        .map((s) => ({
            ...s,
            interactions: Array.isArray(s.interactions) ? s.interactions : [],
            createdAt: Number(s.createdAt) || Date.now(),
            updatedAt: Number(s.updatedAt) || Date.now()
        }))
}

const persist = () => {
    if (!_loaded) return
    if (_saveTimer !== null) clearTimeout(_saveTimer)
    _saveTimer = setTimeout(() => {
        _saveTimer = null
        void dbSet(KEY, { sessions: _sessions, activeId: _activeId })
    }, 220)
}

export const getAiSessions = (): AiChatSession[] => _sessions
export const getActiveAiSessionId = (): string => _activeId
export const getActiveAiSession = (): AiChatSession | undefined =>
    _sessions.find((s) => s.id === _activeId) ?? _sessions[0]

export async function loadAiChatSessions(): Promise<void> {
    if (_loaded) return
    const stored = await dbGet<{ sessions?: unknown; activeId?: unknown }>(KEY)
    _sessions = normalize(stored?.data?.sessions)
    _activeId = typeof stored?.data?.activeId === 'string' ? stored.data.activeId : ''
    if (_sessions.length === 0) {
        const first: AiChatSession = {
            id: newId(),
            title: '新对话',
            createdAt: Date.now(),
            updatedAt: Date.now(),
            messages: [],
            interactions: []
        }
        _sessions = [first]
        _activeId = first.id
    } else if (!_sessions.some((s) => s.id === _activeId)) {
        _activeId = _sessions[0].id
    }
    _loaded = true
    persist()
}

export function createAiSession(): AiChatSession {
    const session: AiChatSession = {
        id: newId(),
        title: '新对话',
        createdAt: Date.now(),
        updatedAt: Date.now(),
        messages: [],
        interactions: []
    }
    _sessions = [session, ..._sessions].slice(0, MAX_SESSIONS)
    _activeId = session.id
    persist()
    return session
}

export function selectAiSession(id: string): AiChatSession | undefined {
    const session = _sessions.find((s) => s.id === id)
    if (!session) return undefined
    _activeId = id
    persist()
    return session
}

export function deleteAiSession(id: string): void {
    _sessions = _sessions.filter((s) => s.id !== id)
    if (_sessions.length === 0) {
        createAiSession()
        return
    }
    if (_activeId === id) _activeId = _sessions[0].id
    persist()
}

/** @desc 保存当前会话。标题取首条用户消息，避免会话列表全是「新对话」。 */
export function saveActiveAiSession(messages: unknown[], interactions: ChatInteraction[]): void {
    if (!_loaded) return
    const session = _sessions.find((s) => s.id === _activeId)
    if (!session) return
    const firstUser = (messages as { role?: string; content?: string }[]).find(
        (m) => m.role === 'user' && typeof m.content === 'string' && m.content.trim()
    )
    const title = firstUser?.content?.trim().replace(/\s+/g, ' ').slice(0, 36) || session.title || '新对话'
    _sessions = _sessions.map((s) =>
        s.id === _activeId ? { ...s, title, messages, interactions, updatedAt: Date.now() } : s
    )
    persist()
}
