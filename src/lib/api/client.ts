import { GAME_API_BASE } from './consts'
import { getShareBase } from '$lib/data/workshop.svelte'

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

/** @desc 取工坊游戏数据（默认工坊，只读） */
export const gameFetch = async <T>(path: string, init: GameFetchInit = {}): Promise<T> => {
    const url = path.startsWith('http') ? path : GAME_API_BASE + path
    const res = await fetch(url, init.signal ? { signal: init.signal } : undefined)
    return readJson<T>(res, path)
}

/** @desc 取当前分享源接口（Buff 集、标准词条、工程广场） */
export const workshopFetch = async <T>(path: string, init: GameFetchInit = {}): Promise<T> => {
    const url = path.startsWith('http') ? path : getShareBase() + path
    const res = await fetch(url, init.signal ? { signal: init.signal } : undefined)
    return readJson<T>(res, path)
}
