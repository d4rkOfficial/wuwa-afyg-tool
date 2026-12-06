/** @desc 线上默认工坊（分享站） */
export const SHARE_BASE = 'https://wuwa-afyg-share.200503.xyz'

/** @desc 开发态默认工坊：本地运行的 share 站点 */
export const DEV_WORKSHOP_BASE = 'http://localhost:3000'

/**
 * @desc 工具箱唯一的数据工坊：开发态取本地，其它构建取线上。
 * 数据接口、Buff 集、标准词条、工程广场都使用这个地址。
 */
export const DEFAULT_WORKSHOP_BASE = import.meta.env?.DEV ? DEV_WORKSHOP_BASE : SHARE_BASE

/** @desc 工坊游戏数据接口前缀 */
export const GAME_API_BASE = `${DEFAULT_WORKSHOP_BASE}/api/game`

export const CACHE_CONTROL = 'public, s-maxage=600, stale-while-revalidate=86400'

/** 图标映射：内容基本不变，CDN 缓存 1 天并允许 7 天内回源校验前继续用旧值 */
export const ICON_CACHE_CONTROL = 'public, s-maxage=86400, stale-while-revalidate=604800'

/** PWA 运行时缓存数据工坊 CDN 图片/静态资源的 Cache Storage 名称 */
export const DATA_CDN_CACHE_NAME = 'data-cdn'

export { ELEMENT_MAP, WEAPON_TYPE_MAP, COST_MAP } from '$lib/consts/game-terms'
