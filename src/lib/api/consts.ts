/** @desc 线上默认工坊（分享站） */
export const SHARE_BASE = 'https://wuwa-afyg-share.200503.xyz'

/** @desc 开发态默认工坊：本地运行的 share 站点 */
export const DEV_WORKSHOP_BASE = 'http://localhost:3000'

/**
 * @desc 工具箱唯一的数据工坊：开发态先取本地，其它构建取线上。
 * 本地工坊不可访问时，运行时会回退到线上，见 getDefaultWorkshopBase。
 */
export const DEFAULT_WORKSHOP_BASE = import.meta.env?.DEV ? DEV_WORKSHOP_BASE : SHARE_BASE

let resolvedDefaultWorkshopBase = DEFAULT_WORKSHOP_BASE

/** @desc 当前生效的默认工坊基址（开发态本地不可用后为线上地址） */
export const getDefaultWorkshopBase = (): string => resolvedDefaultWorkshopBase

/** @desc 开发态请求本地工坊失败时切换到线上，返回切换后的基址 */
export const fallbackToShareBase = (): string => {
    if (import.meta.env?.DEV === true && resolvedDefaultWorkshopBase === DEV_WORKSHOP_BASE) {
        resolvedDefaultWorkshopBase = SHARE_BASE
    }
    return resolvedDefaultWorkshopBase
}

/** @desc 是否已从开发态本地工坊回退到线上 */
export const isDevWorkshopFallback = (): boolean =>
    import.meta.env?.DEV === true &&
    DEFAULT_WORKSHOP_BASE === DEV_WORKSHOP_BASE &&
    resolvedDefaultWorkshopBase === SHARE_BASE

/** @desc 缓存归属判断：开发态本地缓存与线上回退缓存都视为默认工坊缓存 */
export const isDefaultWorkshopBase = (base: string | undefined): boolean => {
    if (base === undefined) return true
    if (base === resolvedDefaultWorkshopBase) return true
    return import.meta.env?.DEV === true && base === SHARE_BASE
}

/** @desc 把开发态本地工坊资源地址在回退后替换为线上地址 */
export const resolveWorkshopAssetUrl = (url: string): string => {
    if (!isDevWorkshopFallback() || !url.startsWith(DEV_WORKSHOP_BASE)) return url
    return SHARE_BASE + url.slice(DEV_WORKSHOP_BASE.length)
}

/** @desc 工坊游戏数据接口前缀 */
export const GAME_API_BASE = `${DEFAULT_WORKSHOP_BASE}/api/game`

export const CACHE_CONTROL = 'public, s-maxage=600, stale-while-revalidate=86400'

/** 图标映射：内容基本不变，CDN 缓存 1 天并允许 7 天内回源校验前继续用旧值 */
export const ICON_CACHE_CONTROL = 'public, s-maxage=86400, stale-while-revalidate=604800'

/** PWA 运行时缓存数据工坊 CDN 图片/静态资源的 Cache Storage 名称 */
export const DATA_CDN_CACHE_NAME = 'data-cdn'

export { ELEMENT_MAP, WEAPON_TYPE_MAP, COST_MAP } from '$knowledge/data/game-terms'
