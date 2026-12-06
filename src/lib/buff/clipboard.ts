/**
 * @desc Buff 剪贴板：进程内快照 + IndexedDB 持久化，只服务普通复制 / 剪切 / 粘贴。
 *
 * 快照与 store 解耦：本模块只认纯值，写库前的 Proxy 由 `dbSet` 的 `toStorable` 处理。
 */
import { dbDelete, dbGet, dbSet } from '$lib/data/db'
import type { BuffConf } from '$lib/calc/calculation.types'

export type BuffClipboardMode = 'copy' | 'cut'
export type BuffClipboardTab = 'global' | 'nonGlobal'

/** @desc 快照里的一条 Buff：`id` 是来源 id（粘贴时用来重映射引用），`folder` 仅作来源路径展示 */
export interface BuffClipboardEntry {
    id: string
    conf: BuffConf
    folder: string[]
    tab: BuffClipboardTab
}

export interface BuffClipboardSnapshot {
    version: 1
    mode: BuffClipboardMode
    createdAt: number
    entries: BuffClipboardEntry[]
}

/** @desc 当前工程剪贴板的 IndexedDB key（同一份也缓存在内存里） */
export const BUFF_CLIPBOARD_KEY = 'buff-clipboard:current'

let memory: BuffClipboardSnapshot | null = null

/** @desc 复制一份纯值，避免把 Svelte `$state` 的 Proxy 带进 IndexedDB */
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

const isSnapshot = (value: unknown): value is BuffClipboardSnapshot => {
    if (!value || typeof value !== 'object') return false
    const snapshot = value as Partial<BuffClipboardSnapshot>
    return (
        snapshot.version === 1 &&
        (snapshot.mode === 'copy' || snapshot.mode === 'cut') &&
        Array.isArray(snapshot.entries)
    )
}

/** @desc 写入本工程剪贴板（内存立即生效，IndexedDB 异步落盘） */
export const writeBuffClipboard = async (snapshot: BuffClipboardSnapshot): Promise<void> => {
    memory = plain(snapshot)
    await dbSet(BUFF_CLIPBOARD_KEY, memory)
}

/** @desc 读本工程剪贴板：内存优先，回落 IndexedDB（刷新后仍可粘贴） */
export const readBuffClipboard = async (): Promise<BuffClipboardSnapshot | null> => {
    if (memory) return memory
    const stored = await dbGet<BuffClipboardSnapshot>(BUFF_CLIPBOARD_KEY)
    if (!stored || !isSnapshot(stored.data)) return null
    memory = stored.data
    return memory
}

/** @desc 清空本工程剪贴板（剪切粘贴完成后调用） */
export const clearBuffClipboard = async (): Promise<void> => {
    memory = null
    await dbDelete(BUFF_CLIPBOARD_KEY)
}
