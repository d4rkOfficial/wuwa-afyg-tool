/**
 * @desc Agent 代码沙箱存储：临时函数片段只存在内存，持久化片段写入 IndexedDB。
 * 沙箱默认使用临时片段；持久化片段需经过用户同意（工具层校验）。
 */
import { browser } from '$app/environment'
import { dbGet, dbSet } from './db'
import { getActiveAiSessionId } from './ai-sessions.svelte'

export type SandboxScope = 'temp' | 'persist'

export interface SandboxSnippet {
    name: string
    code: string
    updatedAt: number
}

export interface SandboxStats {
    runs: number
    lastRunAt: number
    lastDurationMs: number
    lastOk: boolean
    workerAlive: boolean
}

const PERSIST_KEY = 'ai-sandbox'
const DEFAULT_SESSION = '__default__'

let _persist = $state<Record<string, SandboxSnippet>>({})
let _tempBySession = $state<Record<string, Record<string, SandboxSnippet>>>({})
let _stats = $state<SandboxStats>({
    runs: 0,
    lastRunAt: 0,
    lastDurationMs: 0,
    lastOk: true,
    workerAlive: false
})
let _loaded = false

const sessionKey = (): string => getActiveAiSessionId() || DEFAULT_SESSION

export async function loadSandboxSnippets(): Promise<void> {
    if (!browser || _loaded) return
    const stored = await dbGet<Record<string, SandboxSnippet>>(PERSIST_KEY)
    if (stored?.data && typeof stored.data === 'object' && !Array.isArray(stored.data)) {
        const next: Record<string, SandboxSnippet> = {}
        for (const [name, item] of Object.entries(stored.data)) {
            if (!item || typeof item !== 'object' || typeof item.code !== 'string') continue
            next[name] = {
                name,
                code: item.code,
                updatedAt: Number(item.updatedAt) || Date.now()
            }
        }
        _persist = next
    }
    _loaded = true
}

async function persistSnippets(): Promise<void> {
    if (!browser) return
    await dbSet(PERSIST_KEY, JSON.parse(JSON.stringify(_persist)))
}

export function getTempSandboxSnippets(): Record<string, SandboxSnippet> {
    return _tempBySession[sessionKey()] ?? {}
}

export function getPersistSandboxSnippets(): Record<string, SandboxSnippet> {
    return _persist
}

/** @desc 打开快照弹窗时复制的纯值快照，后续读取不订阅实时片段响应式状态 */
export const snapshotSandboxSnippets = (): {
    temp: Record<string, SandboxSnippet>
    persist: Record<string, SandboxSnippet>
} => ({
    temp: JSON.parse(JSON.stringify(getTempSandboxSnippets())) as Record<string, SandboxSnippet>,
    persist: JSON.parse(JSON.stringify(getPersistSandboxSnippets())) as Record<string, SandboxSnippet>
})

export function getSandboxStats(): SandboxStats {
    return _stats
}

export function recordSandboxRun(ok: boolean, durationMs: number): void {
    _stats = {
        ..._stats,
        runs: _stats.runs + 1,
        lastRunAt: Date.now(),
        lastDurationMs: durationMs,
        lastOk: ok,
        workerAlive: ok || _stats.workerAlive
    }
}

export function setSandboxWorkerAlive(alive: boolean): void {
    _stats = { ..._stats, workerAlive: alive }
}

/** @desc 取沙箱运行前需要加载的片段源码：同名时临时片段覆盖持久化片段 */
export function getSandboxSnippetSources(): string[] {
    const merged = new Map<string, string>()
    for (const item of Object.values(_persist)) merged.set(item.name, item.code)
    for (const item of Object.values(getTempSandboxSnippets())) merged.set(item.name, item.code)
    return [...merged.values()]
}

export async function saveSandboxSnippet(scope: SandboxScope, name: string, code: string): Promise<SandboxSnippet> {
    const snippet: SandboxSnippet = { name, code, updatedAt: Date.now() }
    if (scope === 'persist') {
        _persist = { ..._persist, [name]: snippet }
        await persistSnippets()
        return snippet
    }
    const sid = sessionKey()
    const current = _tempBySession[sid] ?? {}
    _tempBySession = { ..._tempBySession, [sid]: { ...current, [name]: snippet } }
    return snippet
}

export async function deleteSandboxSnippet(scope: SandboxScope, name: string): Promise<boolean> {
    if (scope === 'persist') {
        if (!(name in _persist)) return false
        const next = { ..._persist }
        delete next[name]
        _persist = next
        await persistSnippets()
        return true
    }
    const sid = sessionKey()
    const current = _tempBySession[sid] ?? {}
    if (!(name in current)) return false
    const next = { ...current }
    delete next[name]
    _tempBySession = { ..._tempBySession, [sid]: next }
    return true
}
