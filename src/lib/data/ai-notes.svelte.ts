/**
 * @desc Agent 笔记 KV 存储：临时笔记只存在内存（按当前对话会话隔离），
 * 持久化笔记写入 IndexedDB；默认临时，持久化需经过用户同意（工具层校验）。
 */
import { browser } from '$app/environment'
import { dbGet, dbSet } from './db'
import { getActiveAiSessionId } from './ai-sessions.svelte'

export type NoteScope = 'temp' | 'persist'
export type NoteValue = string | number | boolean | null | NoteValue[] | { [key: string]: NoteValue }

export interface NoteEntry {
    key: string
    value: NoteValue
    updatedAt: number
}

const PERSIST_KEY = 'ai-notes'
const DEFAULT_SESSION = '__default__'

let _persist = $state<Record<string, NoteEntry>>({})
let _tempBySession = $state<Record<string, Record<string, NoteEntry>>>({})
let _loaded = false

const sessionKey = (): string => getActiveAiSessionId() || DEFAULT_SESSION

export async function loadNotes(): Promise<void> {
    if (!browser || _loaded) return
    const stored = await dbGet<Record<string, NoteEntry>>(PERSIST_KEY)
    if (stored?.data && typeof stored.data === 'object' && !Array.isArray(stored.data)) {
        const next: Record<string, NoteEntry> = {}
        for (const [key, entry] of Object.entries(stored.data)) {
            if (!entry || typeof entry !== 'object') continue
            next[key] = {
                key,
                value: entry.value as NoteValue,
                updatedAt: Number(entry.updatedAt) || Date.now()
            }
        }
        _persist = next
    }
    _loaded = true
}

async function persistNotes(): Promise<void> {
    if (!browser) return
    await dbSet(PERSIST_KEY, JSON.parse(JSON.stringify(_persist)))
}

export function getTempNotes(): Record<string, NoteEntry> {
    return _tempBySession[sessionKey()] ?? {}
}

export function getPersistNotes(): Record<string, NoteEntry> {
    return _persist
}

/** @desc 打开快照弹窗时复制的纯值快照，后续读取不订阅实时笔记响应式状态 */
export const snapshotNotes = (): { temp: Record<string, NoteEntry>; persist: Record<string, NoteEntry> } => ({
    temp: JSON.parse(JSON.stringify(getTempNotes())) as Record<string, NoteEntry>,
    persist: JSON.parse(JSON.stringify(getPersistNotes())) as Record<string, NoteEntry>
})

export function getNote(scope: NoteScope, key: string): NoteEntry | undefined {
    return scope === 'persist' ? _persist[key] : getTempNotes()[key]
}

export function getAllNoteKeys(scope: NoteScope): string[] {
    return Object.keys(scope === 'persist' ? _persist : getTempNotes()).sort()
}

export async function setNote(scope: NoteScope, key: string, value: NoteValue): Promise<NoteEntry> {
    const entry: NoteEntry = { key, value, updatedAt: Date.now() }
    if (scope === 'persist') {
        _persist = { ..._persist, [key]: entry }
        await persistNotes()
        return entry
    }
    const sid = sessionKey()
    const current = _tempBySession[sid] ?? {}
    _tempBySession = { ..._tempBySession, [sid]: { ...current, [key]: entry } }
    return entry
}

export async function deleteNote(scope: NoteScope, key: string): Promise<boolean> {
    if (scope === 'persist') {
        if (!(key in _persist)) return false
        const next = { ..._persist }
        delete next[key]
        _persist = next
        await persistNotes()
        return true
    }
    const sid = sessionKey()
    const current = _tempBySession[sid] ?? {}
    if (!(key in current)) return false
    const next = { ...current }
    delete next[key]
    _tempBySession = { ..._tempBySession, [sid]: next }
    return true
}

export async function clearNotes(scope: NoteScope): Promise<number> {
    if (scope === 'persist') {
        const count = Object.keys(_persist).length
        _persist = {}
        await persistNotes()
        return count
    }
    const sid = sessionKey()
    const count = Object.keys(_tempBySession[sid] ?? {}).length
    _tempBySession = { ..._tempBySession, [sid]: {} }
    return count
}

export function clearTempNotesForActiveSession(): number {
    const sid = sessionKey()
    const count = Object.keys(_tempBySession[sid] ?? {}).length
    _tempBySession = { ..._tempBySession, [sid]: {} }
    return count
}
