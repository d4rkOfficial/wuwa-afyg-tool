// 背景图遮罩换算单测（纯函数，不联网）
// 运行：node --import ./test/preload.mjs test/src/lib/theme/bg-mask.test.ts
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { BG_MASK_MIN, BG_MASK_MAX, bgMaskOf, bgMaskCss, bgMaskLabel } from '$lib/theme/bg-mask'

describe('bg-mask', () => {
    it('0 = 原图（不铺遮罩）', () => {
        assert.equal(bgMaskCss(0), 'transparent')
        assert.equal(bgMaskOf(0).alpha, 0)
    })

    it('压暗段：-100 是 60% 遮罩，再往下一路加浓到 -200 全黑', () => {
        assert.equal(bgMaskCss(-50), 'color-mix(in srgb, var(--theme-mask-ink) 30.0%, transparent)')
        assert.equal(bgMaskCss(-100), 'color-mix(in srgb, var(--theme-mask-ink) 60.0%, transparent)')
        assert.equal(bgMaskCss(-150), 'color-mix(in srgb, var(--theme-mask-ink) 80.0%, transparent)')
        assert.equal(bgMaskCss(-200), 'color-mix(in srgb, var(--theme-mask-ink) 100.0%, transparent)')
        assert.deepEqual(bgMaskOf(-200), { token: '--theme-mask-ink', alpha: 1 })
    })

    it('提白段：100 → 35% 纸色、200 → 70% 纸色', () => {
        assert.equal(bgMaskCss(100), 'color-mix(in srgb, var(--theme-mask-paper) 35.0%, transparent)')
        assert.equal(bgMaskCss(200), 'color-mix(in srgb, var(--theme-mask-paper) 70.0%, transparent)')
        assert.deepEqual(bgMaskOf(200), { token: '--theme-mask-paper', alpha: 0.7 })
    })

    it('越界与非法值：按边界 clamp，NaN 当原图', () => {
        assert.equal(bgMaskCss(-999), bgMaskCss(BG_MASK_MIN))
        assert.equal(bgMaskCss(999), bgMaskCss(BG_MASK_MAX))
        assert.equal(bgMaskCss(Number.NaN), 'transparent')
        assert.equal(bgMaskLabel(Number.NaN), '原图')
    })

    it('数值文案：全黑 / 压暗 / 原图 / 偏白 / 极白', () => {
        assert.equal(bgMaskLabel(-200), '全黑')
        assert.equal(bgMaskLabel(-120), '压暗 120%')
        assert.equal(bgMaskLabel(-1), '压暗 1%')
        assert.equal(bgMaskLabel(0), '原图')
        assert.equal(bgMaskLabel(60), '偏白 60%')
        assert.equal(bgMaskLabel(150), '极白 50%')
    })
})
