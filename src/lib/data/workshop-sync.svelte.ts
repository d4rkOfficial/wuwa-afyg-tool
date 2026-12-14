/**
 * @desc 默认工坊业务数据同步：Buff 集 + 标准词条集（数据库已入库部分）。
 *
 * Buff 集与标准词条和游戏数据一样固定默认工坊，不受分享源切换影响。
 * 每次启动请求一次，成功整体替换本地缓存，失败保留上次缓存并在连接配置里显示原因。
 * 分享源切换只影响工程广场 / 分享 / 下载，不触发这里的同步。
 */

import { browser } from '$app/environment'
import { syncBuffLibrary } from './buff-library.svelte'
import { fetchSubstatPlansFromShare } from './substat-library.svelte'
import { addToast } from './toast.svelte'

const STORAGE_KEY = 'wuwa-afyg:workshop-sync:v3'

interface KindState {
    lastAt: number
    error: string
}

interface PersistedState {
    buff: KindState
    substat: KindState
}

const emptyKind = (): KindState => ({ lastAt: 0, error: '' })

const readState = (): PersistedState => {
    const empty = { buff: emptyKind(), substat: emptyKind() }
    if (!browser) return empty
    try {
        const raw = localStorage.getItem(STORAGE_KEY)
        if (!raw) return empty
        const parsed = JSON.parse(raw) as Partial<PersistedState>
        const normalize = (value: Partial<KindState> | undefined): KindState => ({
            lastAt: typeof value?.lastAt === 'number' && value.lastAt > 0 ? value.lastAt : 0,
            error: typeof value?.error === 'string' ? value.error : ''
        })
        return { buff: normalize(parsed.buff), substat: normalize(parsed.substat) }
    } catch {
        return empty
    }
}

const initial = readState()

let _buff = $state<KindState>(initial.buff)
let _substat = $state<KindState>(initial.substat)
let _buffSyncing = $state(false)
let _substatSyncing = $state(false)

const persist = (): void => {
    if (!browser) return
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ buff: _buff, substat: _substat }))
    } catch {
        /* 隐私模式 / 配额满：内存态照常工作 */
    }
}

export function getBuffSyncLastAt(): number {
    return _buff.lastAt
}

export function getBuffSyncError(): string {
    return _buff.error
}

export function getBuffSyncBusy(): boolean {
    return _buffSyncing
}

export function getSubstatSyncLastAt(): number {
    return _substat.lastAt
}

export function getSubstatSyncError(): string {
    return _substat.error
}

export function getSubstatSyncBusy(): boolean {
    return _substatSyncing
}

const runBuff = async (notify: boolean): Promise<void> => {
    if (_buffSyncing) return
    _buffSyncing = true
    try {
        const result = await syncBuffLibrary()
        if (result.ok) {
            _buff = { lastAt: Date.now(), error: '' }
            if (notify) addToast(`Buff 集已同步：${result.added} 条`, 'success')
        } else {
            _buff = { ..._buff, error: result.error ?? '无法连接工坊' }
            if (notify) addToast(`Buff 集同步失败：${_buff.error}`, 'error')
        }
        persist()
    } finally {
        _buffSyncing = false
    }
}

const runSubstat = async (notify: boolean): Promise<void> => {
    if (_substatSyncing) return
    _substatSyncing = true
    try {
        const result = await fetchSubstatPlansFromShare()
        if (result.ok) {
            _substat = { lastAt: Date.now(), error: '' }
            if (notify) addToast(`标准词条已同步：${result.added} 个角色`, 'success')
        } else {
            _substat = { ..._substat, error: result.error ?? '无法连接工坊' }
            if (notify) addToast(`标准词条同步失败：${_substat.error}`, 'error')
        }
        persist()
    } finally {
        _substatSyncing = false
    }
}

/** @desc 启动时强制同步 Buff 集（保留旧调用名） */
export async function runForcedBuffSync(notify = false): Promise<void> {
    if (!browser) return
    await runBuff(notify)
}

/** @desc 启动时同步默认工坊的 Buff 集与标准词条两类数据 */
export async function runForcedWorkshopDataSync(notify = false): Promise<void> {
    if (!browser) return
    await Promise.all([runBuff(notify), runSubstat(notify)])
}

/** @desc 连接配置里的「立即同步」 */
export async function syncWorkshopNow(): Promise<void> {
    await runForcedWorkshopDataSync(true)
}
