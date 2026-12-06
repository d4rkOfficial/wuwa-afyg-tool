/**
 * @desc 分享源同步的展示文案（纯函数，无状态、无网络）。
 */

/** @desc 上次同步时间的相对文案（连接配置展示用；不做定时刷新，切到该栏目时重算一次） */
export const formatSyncAge = (lastAt: number, now: number): string => {
    if (!lastAt) return '从未同步'
    const diff = Math.max(0, now - lastAt)
    if (diff < 60_000) return '刚刚'
    if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`
    if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`
    return `${Math.floor(diff / 86_400_000)} 天前`
}
