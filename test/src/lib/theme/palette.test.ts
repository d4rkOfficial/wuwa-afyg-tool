import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { PALETTE_COLUMNS, PALETTE_ROWS, buildThemePalette, paletteFill } from '$lib/theme/palette'
import { watercolorSvg } from '$lib/theme/watercolor'

describe('palette', () => {
    it('8×5 每个格子都能生成完整 token', () => {
        for (const column of PALETTE_COLUMNS) {
            for (const row of PALETTE_ROWS) {
                for (const mode of ['dark', 'light'] as const) {
                    const palette = buildThemePalette(column, row, mode)
                    assert.ok(palette.tokens['--theme-accent-bg'])
                    assert.ok(palette.tokens['--theme-layout-bg'])
                    assert.ok(palette.tokens['--theme-card-bg-hover'])
                    assert.ok(palette.tokens['--theme-element-冷凝'])
                    assert.ok(palette.tokens['--theme-type-普攻'])
                    assert.equal(palette.chart.length, 7)
                }
            }
        }
    })

    it('卡片悬停色独立于常态与选中态（暗色三档互不相同）', () => {
        const dark = buildThemePalette('cyan', 'material', 'dark').tokens
        assert.notEqual(dark['--theme-card-bg-hover'], dark['--theme-card-bg'])
        assert.notEqual(dark['--theme-card-bg-hover'], dark['--theme-card-bg-focused'])
        const light = buildThemePalette('cyan', 'material', 'light').tokens
        assert.notEqual(light['--theme-card-bg-hover'], light['--theme-card-bg'])
    })

    it('同一格昼夜颜色不同', () => {
        assert.notEqual(paletteFill('cyan', 'material', 'dark'), paletteFill('cyan', 'material', 'light'))
    })

    it('黑白列生成灰阶而不是彩色', () => {
        const palette = buildThemePalette('mono', 'material', 'dark')
        assert.ok(palette.mono.length >= 12)
        assert.ok(palette.tokens['--theme-accent-bg'].startsWith('oklch('))
    })

    it('水彩背景包含三种颜色与纸纹，不输出 base64', () => {
        const dark = buildThemePalette('cyan', 'material', 'dark')
        const light = buildThemePalette('cyan', 'material', 'light')
        const svgDark = watercolorSvg({ mode: 'dark', palette: dark })
        const svgLight = watercolorSvg({ mode: 'light', palette: light })
        assert.match(svgDark, /feTurbulence/)
        assert.match(svgDark, /ellipse/)
        for (const color of dark.watercolor) assert.ok(svgDark.includes(color))
        assert.notEqual(svgDark, svgLight)
        assert.ok(!svgDark.includes('base64'))
    })
})
