// 背景图遮罩的取值与换算。颜色由主题的 --theme-mask-ink / --theme-mask-paper 提供，
// 本模块不写具体色值。

export const BG_MASK_MIN = -200
export const BG_MASK_MAX = 200

export interface BgMaskColor {
    /** @desc 指向主题遮罩色 token */
    token: '--theme-mask-ink' | '--theme-mask-paper'
    /** @desc 遮罩不透明度 0-1 */
    alpha: number
}

const clampMask = (mask: number): number =>
    Math.max(BG_MASK_MIN, Math.min(BG_MASK_MAX, Number.isFinite(mask) ? mask : 0))

export const bgMaskOf = (mask: number): BgMaskColor => {
    const v = clampMask(mask)
    if (v >= 0) return { token: '--theme-mask-paper', alpha: v === 0 ? 0 : Math.min(0.8, (v / 100) * 0.35) }
    const abs = Math.abs(v)
    const alpha = abs <= 100 ? (abs / 100) * 0.6 : 0.6 + ((abs - 100) / 100) * 0.4
    return { token: '--theme-mask-ink', alpha: Math.min(1, alpha) }
}

export const bgMaskCss = (mask: number): string => {
    const { token, alpha } = bgMaskOf(mask)
    return alpha <= 0 ? 'transparent' : `color-mix(in srgb, var(${token}) ${(alpha * 100).toFixed(1)}%, transparent)`
}

export const bgMaskLabel = (mask: number): string => {
    const v = clampMask(mask)
    if (v === 0) return '原图'
    if (v <= BG_MASK_MIN) return '全黑'
    if (v < 0) return `压暗 ${Math.abs(v)}%`
    return v > 100 ? `极白 ${v - 100}%` : `偏白 ${v}%`
}
