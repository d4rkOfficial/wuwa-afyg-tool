import { browser } from '$app/environment'

const KEY = 'wuwa-afyg:recent-projects'

const read = (): Record<string, number> => {
    if (!browser) return {}
    try {
        const raw = localStorage.getItem(KEY)
        const parsed = raw ? JSON.parse(raw) : null
        return parsed && typeof parsed === 'object' ? (parsed as Record<string, number>) : {}
    } catch {
        return {}
    }
}

let openedAt = $state<Record<string, number>>(read())

const persist = () => {
    if (!browser) return
    try {
        localStorage.setItem(KEY, JSON.stringify(openedAt))
    } catch {
        /* 隐私模式忽略 */
    }
}

export const getRecentOpenAt = (id: string): number | null => openedAt[id] ?? null

export const markProjectOpened = (id: string) => {
    if (!id) return
    openedAt = { ...openedAt, [id]: Date.now() }
    persist()
}

export const removeRecentProject = (id: string) => {
    if (!openedAt[id]) return
    const next = { ...openedAt }
    delete next[id]
    openedAt = next
    persist()
}
