import { DEV_WORKSHOP_BASE, fallbackToShareBase, getDefaultWorkshopBase } from './consts'
import { getShareBase, handleDevWorkshopFallback } from '$lib/data/workshop.svelte'

/** @desc 工坊接口错误：带 HTTP 状态，调用方可区分 404 与网络故障 */
export class GameApiError extends Error {
    status: number

    constructor(status: number, message: string) {
        super(message)
        this.name = 'GameApiError'
        this.status = status
    }
}

const readJson = async <T>(res: Response, path: string): Promise<T> => {
    if (!res.ok) throw new GameApiError(res.status, `API ${res.status}: ${path}`)
    return (await res.json()) as T
}

export interface GameFetchInit {
    signal?: AbortSignal
}

/** @desc 请求工坊接口；开发态本地工坊不可访问时切换到线上并重试一次 */
const fetchWorkshopPath = async (path: string, init: GameFetchInit = {}, game = false): Promise<Response> => {
    if (path.startsWith('http')) return fetch(path, init.signal ? { signal: init.signal } : undefined)
    const request = (base: string) => {
        const url = (game ? `${base}/api/game` : base) + path
        return fetch(url, init.signal ? { signal: init.signal } : undefined)
    }
    const base = getDefaultWorkshopBase()
    try {
        return await request(base)
    } catch (error) {
        if (base !== DEV_WORKSHOP_BASE || init.signal?.aborted) throw error
        const nextBase = fallbackToShareBase()
        if (nextBase === base) throw error
        handleDevWorkshopFallback()
        return request(nextBase)
    }
}

/** @desc 取工坊游戏数据（默认工坊，只读） */
export const gameFetch = async <T>(path: string, init: GameFetchInit = {}): Promise<T> => {
    const res = await fetchWorkshopPath(path, init, true)
    return readJson<T>(res, path)
}

/** @desc 取默认工坊的业务数据接口（Buff 集、标准词条），与游戏数据同工坊，不受分享源切换影响 */
export const workshopDataFetch = async <T>(path: string, init: GameFetchInit = {}): Promise<T> => {
    const res = await fetchWorkshopPath(path, init)
    return readJson<T>(res, path)
}

/** @desc 取当前分享源接口（工程广场、分享、下载），跟随连接配置里选中的工坊 */
export const workshopFetch = async <T>(path: string, init: GameFetchInit = {}): Promise<T> => {
    const res = await shareFetch(path, init.signal ? { signal: init.signal } : undefined)
    return readJson<T>(res, path)
}

/** @desc 请求当前分享源；开发态选中本地工坊且不可访问时切到线上并重试一次 */
export const shareFetch = async (path: string, init: RequestInit = {}): Promise<Response> => {
    if (path.startsWith('http')) return fetch(path, init)
    const request = (base: string) => fetch(base + path, init)
    const base = getShareBase()
    try {
        return await request(base)
    } catch (error) {
        if (base !== DEV_WORKSHOP_BASE || init.signal?.aborted) throw error
        const nextBase = fallbackToShareBase()
        if (nextBase === base) throw error
        handleDevWorkshopFallback()
        return request(nextBase)
    }
}
