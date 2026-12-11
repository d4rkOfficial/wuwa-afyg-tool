// 主题调色引擎：唯一允许出现颜色字面量的模块。
// 所有 UI、属性、Tag、图表、语义色都由「列 + 行 + 昼夜」在这里算出。

export type ThemeMode = 'dark' | 'light'

export type AccentColumn = 'red' | 'orange' | 'yellow' | 'green' | 'cyan' | 'blue' | 'purple' | 'mono'

export type PaletteRow = 'bauhaus' | 'vivid' | 'material' | 'watercolor' | 'morandi'

export const PALETTE_COLUMNS: AccentColumn[] = ['red', 'orange', 'yellow', 'green', 'cyan', 'blue', 'purple', 'mono']

export const PALETTE_ROWS: PaletteRow[] = ['bauhaus', 'vivid', 'material', 'watercolor', 'morandi']

/** @desc 七色相列的基准 OKLCh 色相角 */
const COLUMN_HUE: Record<Exclude<AccentColumn, 'mono'>, number> = {
    red: 25,
    orange: 55,
    yellow: 95,
    green: 145,
    cyan: 195,
    blue: 255,
    purple: 305
}

/** @desc 七色相列的基准彩度（行系数再乘） */
const COLUMN_CHROMA: Record<Exclude<AccentColumn, 'mono'>, number> = {
    red: 0.17,
    orange: 0.16,
    yellow: 0.15,
    green: 0.15,
    cyan: 0.12,
    blue: 0.14,
    purple: 0.16
}

export interface RowSpec {
    /** @desc 彩度系数 */
    chroma: number
    /** @desc 主色填充明度 */
    fill: Record<ThemeMode, number>
    /** @desc 延伸色文字明度 */
    ink: Record<ThemeMode, number>
    /** @desc 黑白列的灰阶色偏 */
    neutralChroma: number
    /** @desc 黑白列暗色填充明度（越靠后越灰） */
    monoDark: number
    /** @desc 黑白列亮色填充明度（越靠后越灰） */
    monoLight: number
}

const ROW_SPEC: Record<PaletteRow, RowSpec> = {
    bauhaus: {
        chroma: 1.25,
        fill: { dark: 52, light: 44 },
        ink: { dark: 74, light: 36 },
        neutralChroma: 0.002,
        monoDark: 95,
        monoLight: 12
    },
    vivid: {
        chroma: 1.12,
        fill: { dark: 56, light: 47 },
        ink: { dark: 76, light: 38 },
        neutralChroma: 0.006,
        monoDark: 92,
        monoLight: 17
    },
    material: {
        chroma: 1,
        fill: { dark: 59, light: 49 },
        ink: { dark: 78, light: 40 },
        neutralChroma: 0.004,
        monoDark: 88,
        monoLight: 22
    },
    watercolor: {
        chroma: 0.72,
        fill: { dark: 62, light: 52 },
        ink: { dark: 80, light: 43 },
        neutralChroma: 0.008,
        monoDark: 84,
        monoLight: 27
    },
    morandi: {
        chroma: 0.42,
        fill: { dark: 67, light: 57 },
        ink: { dark: 83, light: 47 },
        neutralChroma: 0.012,
        monoDark: 78,
        monoLight: 32
    }
}

const clamp = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v))

const oklch = (l: number, c: number, h: number, alpha = 1): string =>
    `oklch(${clamp(l, 0, 100).toFixed(2)}% ${Math.max(0, c).toFixed(4)} ${h.toFixed(1)}${
        alpha < 1 ? ` / ${alpha.toFixed(3)}` : ''
    })`

const withAlpha = (color: string, percent: number): string =>
    `color-mix(in srgb, ${color} ${clamp(percent, 0, 100).toFixed(1)}%, transparent)`

const hueOf = (column: AccentColumn): number => (column === 'mono' ? 80 : COLUMN_HUE[column])

const chromaOf = (column: AccentColumn, row: PaletteRow): number =>
    column === 'mono' ? ROW_SPEC[row].neutralChroma : COLUMN_CHROMA[column] * ROW_SPEC[row].chroma

/** @desc 主色填充（黑白列给出高对比灰阶） */
export const paletteFill = (column: AccentColumn, row: PaletteRow, mode: ThemeMode): string => {
    if (column === 'mono') {
        const l = mode === 'dark' ? ROW_SPEC[row].monoDark : ROW_SPEC[row].monoLight
        return oklch(l, ROW_SPEC[row].neutralChroma, hueOf(column))
    }
    return oklch(ROW_SPEC[row].fill[mode], chromaOf(column, row), hueOf(column))
}

/** @desc 延伸色文字（属性 / Tag / 图表 / 伤害类型共用） */
export const paletteInk = (column: AccentColumn, row: PaletteRow, mode: ThemeMode): string => {
    if (column === 'mono') {
        const l = mode === 'dark' ? 92 - PALETTE_COLUMNS.indexOf(column) : 28
        return oklch(l, ROW_SPEC[row].neutralChroma, hueOf(column))
    }
    return oklch(ROW_SPEC[row].ink[mode], chromaOf(column, row) * 0.92, hueOf(column))
}

/** @desc 填充上的文字色：按填充明度选黑或白 */
export const paletteOnFill = (column: AccentColumn, row: PaletteRow, mode: ThemeMode): string => {
    const fillL =
        column === 'mono'
            ? mode === 'dark'
                ? ROW_SPEC[row].monoDark
                : ROW_SPEC[row].monoLight
            : ROW_SPEC[row].fill[mode]
    return fillL > 62 ? oklch(15, 0.01, hueOf(column)) : oklch(99, 0.004, hueOf(column))
}

/** @desc 主色柔和底 / 描边 */
export const paletteSoft = (column: AccentColumn, row: PaletteRow, mode: ThemeMode): string =>
    withAlpha(paletteFill(column, row, mode), 14)

export const paletteBorder = (column: AccentColumn, row: PaletteRow, mode: ThemeMode): string =>
    withAlpha(paletteFill(column, row, mode), 36)

/** @desc 主色文字在表面上的可读版本 */
export const paletteAccentText = (column: AccentColumn, row: PaletteRow, mode: ThemeMode): string =>
    column === 'mono'
        ? oklch(mode === 'dark' ? 96 : 18, ROW_SPEC[row].neutralChroma, hueOf(column))
        : oklch(mode === 'dark' ? 82 : 38, chromaOf(column, row) * 0.9, hueOf(column))

/** @desc 主色 hover/focus 填充：黑夜提亮、白天压暗 */
export const paletteFillFocused = (column: AccentColumn, row: PaletteRow, mode: ThemeMode): string => {
    const base = paletteFill(column, row, mode)
    const target = mode === 'dark' ? oklch(100, 0, 0) : oklch(0, 0, 0)
    return `color-mix(in srgb, ${base} 82%, ${target})`
}

const surfaceText = (mode: ThemeMode, hue: number): string =>
    mode === 'dark' ? oklch(95, 0.008, hue) : oklch(20, 0.012, hue)

const surfaceMuted = (mode: ThemeMode, hue: number): string =>
    mode === 'dark' ? oklch(60, 0.01, hue) : oklch(52, 0.012, hue)

const inkColor = (column: AccentColumn, row: PaletteRow, mode: ThemeMode): string => paletteInk(column, row, mode)

export type ElementName = '冷凝' | '热熔' | '导电' | '气动' | '衍射' | '湮灭'

const ELEMENT_COLUMN: Record<ElementName, Exclude<AccentColumn, 'mono'>> = {
    冷凝: 'cyan',
    热熔: 'orange',
    导电: 'purple',
    气动: 'green',
    衍射: 'yellow',
    湮灭: 'red'
}

export const ELEMENT_NAMES = Object.keys(ELEMENT_COLUMN) as ElementName[]

export type DamageTypeKey =
    '普攻' | '重击' | '共鸣技能' | '共鸣解放' | '变奏技能' | '延奏技能' | '声骸技能' | '协同' | '效应' | '处决' | '其它'

const TYPE_COLUMN: Record<DamageTypeKey, Exclude<AccentColumn, 'mono'>> = {
    普攻: 'blue',
    重击: 'purple',
    共鸣技能: 'cyan',
    共鸣解放: 'red',
    变奏技能: 'green',
    延奏技能: 'cyan',
    声骸技能: 'purple',
    协同: 'orange',
    效应: 'purple',
    处决: 'red',
    其它: 'blue'
}

export const DAMAGE_TYPE_KEYS = Object.keys(TYPE_COLUMN) as DamageTypeKey[]

const TRACK_COLUMNS: Exclude<AccentColumn, 'mono'>[] = ['blue', 'purple', 'red', 'green']

const CHART_COLUMNS: Exclude<AccentColumn, 'mono'>[] = ['blue', 'purple', 'cyan', 'green', 'yellow', 'orange', 'red']

const MONO_STEPS = 12

/** @desc 黑白列的 12 级灰阶（0 暗 → 11 亮），行决定色偏 */
export const monoScale = (row: PaletteRow, mode: ThemeMode): string[] => {
    const spec = ROW_SPEC[row]
    return Array.from({ length: MONO_STEPS }, (_, i) => {
        const base = i / (MONO_STEPS - 1)
        const l = mode === 'dark' ? 8 + base * 88 : 10 + base * 88
        return oklch(l, spec.neutralChroma, 80)
    })
}

/** @desc 上游 Tag 色 → 当前行色相桶；黑白列返回灰阶 */
export const tagColorOf = (
    upstreamHex: string,
    column: AccentColumn,
    row: PaletteRow,
    mode: ThemeMode,
    hueOfUpstream: (hex: string) => number
): string => {
    if (column === 'mono') {
        const scale = monoScale(row, mode)
        const idx = Math.abs(Math.round(hueOfUpstream(upstreamHex))) % scale.length
        return scale[mode === 'dark' ? idx : scale.length - 1 - idx]
    }
    const h = ((hueOfUpstream(upstreamHex) % 360) + 360) % 360
    const nearest = PALETTE_COLUMNS.filter((c): c is Exclude<AccentColumn, 'mono'> => c !== 'mono').reduce((best, c) =>
        Math.abs(COLUMN_HUE[c] - h) < Math.abs(COLUMN_HUE[best] - h) ? c : best
    )
    return paletteInk(nearest, row, mode)
}

export interface ThemePalette {
    tokens: Record<string, string>
    /** @desc 默认水彩背景的三个晕染色 */
    watercolor: [string, string, string]
    chart: string[]
    elements: Record<ElementName, string>
    types: Record<DamageTypeKey, string>
    qr: { fg: string; bg: string }
    mono: string[]
}

/** @desc 生成整套 CSS token。`watercolor` 供默认背景使用，图表色供 canvas 读取。 */
export const buildThemePalette = (column: AccentColumn, row: PaletteRow, mode: ThemeMode): ThemePalette => {
    const h = hueOf(column)
    const dark = mode === 'dark'
    const fill = paletteFill(column, row, mode)
    const fillFocused = paletteFillFocused(column, row, mode)
    const accentInk = paletteAccentText(column, row, mode)
    const onFill = paletteOnFill(column, row, mode)
    const text = surfaceText(mode, h)
    const muted = surfaceMuted(mode, h)
    const border = withAlpha(text, dark ? 13 : 10)
    const mono = monoScale(row, mode)
    const shadowInk = dark ? oklch(4, 0.01, h) : oklch(38, 0.02, h)

    const layoutBg = dark ? oklch(11, 0.008, h) : oklch(95, 0.012, h)
    const sidebarBg = dark ? withAlpha(oklch(14, 0.008, h), 68) : withAlpha(oklch(97, 0.01, h), 74)
    const modalBg = dark ? withAlpha(oklch(20, 0.012, h), 84) : withAlpha(oklch(99, 0.006, h), 88)
    const cardBg = dark ? withAlpha(oklch(28, 0.014, h), 58) : withAlpha(oklch(99, 0.006, h), 64)
    // 选中/激活态：暗色下略提亮，作为「被选中」的强提示
    const cardBgFocused = dark ? withAlpha(oklch(34, 0.016, h), 74) : withAlpha(oklch(100, 0.006, h), 84)
    // 悬停态：暗色下向背景方向压暗（而不是刷白），亮色下仍按提亮处理
    const cardBgHover = dark ? withAlpha(oklch(23, 0.014, h), 66) : withAlpha(oklch(100, 0.006, h), 84)
    const inputBg = dark ? withAlpha(oklch(30, 0.012, h), 48) : withAlpha(oklch(100, 0.006, h), 72)
    const tabsBg = paletteBorder(column, row, mode)
    const tabsText = accentInk

    const danger = paletteInk('red', row, mode)
    const dangerFill = paletteFill('red', row, mode)
    const warning = paletteInk('orange', row, mode)
    const warningFill = paletteFill('orange', row, mode)
    const success = paletteInk('green', row, mode)
    const successFill = paletteFill('green', row, mode)
    const info = paletteInk('cyan', row, mode)
    const infoFill = paletteFill('cyan', row, mode)

    const elements = Object.fromEntries(
        ELEMENT_NAMES.map((name) => [name, inkColor(ELEMENT_COLUMN[name], row, mode)])
    ) as Record<ElementName, string>

    const types = Object.fromEntries(
        DAMAGE_TYPE_KEYS.map((name) => [name, inkColor(TYPE_COLUMN[name], row, mode)])
    ) as Record<DamageTypeKey, string>

    const chart = CHART_COLUMNS.map((c) => paletteInk(c, row, mode))
    const tracks = TRACK_COLUMNS.map((c) => paletteFill(c, row, mode))

    const tokens: Record<string, string> = {
        '--theme-layout-scheme': mode,
        '--theme-layout-bg': layoutBg,
        '--theme-layout-text': text,
        '--theme-sidebar-bg': sidebarBg,
        '--theme-sidebar-text': text,
        '--theme-modal-bg': modalBg,
        '--theme-modal-text': text,
        '--theme-card-bg': cardBg,
        '--theme-card-bg-focused': cardBgFocused,
        '--theme-card-bg-hover': cardBgHover,
        '--theme-card-border': border,
        '--theme-card-text': text,
        '--theme-toolbar-bg': sidebarBg,
        '--theme-toolbar-text': text,
        '--theme-input-bg': inputBg,
        '--theme-input-text': text,
        '--theme-input-border': border,
        '--theme-input-border-focused': paletteBorder(column, row, mode),
        '--theme-btn-bg': dark ? oklch(30, 0.012, h) : oklch(92, 0.01, h),
        '--theme-btn-bg-focused': dark ? oklch(36, 0.014, h) : oklch(88, 0.012, h),
        '--theme-btn-text': text,
        '--theme-btn-text-focused': text,
        '--theme-accent-bg': fill,
        '--theme-accent-bg-focused': fillFocused,
        '--theme-accent-text': accentInk,
        '--theme-accent-text-focused': accentInk,
        '--theme-accent-text-on-bg': onFill,
        '--theme-accent-border': paletteBorder(column, row, mode),
        '--theme-tabs-bg': tabsBg,
        '--theme-tabs-text': tabsText,
        '--theme-search-box-bg': inputBg,
        '--theme-search-box-bg-focused': dark
            ? withAlpha(oklch(34, 0.014, h), 62)
            : withAlpha(oklch(100, 0.006, h), 90),
        '--theme-search-box-text': text,
        '--theme-search-box-text-focused': text,
        '--theme-avatar-bg': dark ? oklch(34, 0.012, h) : oklch(88, 0.012, h),
        '--theme-avatar-bg-focused': dark ? oklch(40, 0.014, h) : oklch(82, 0.014, h),
        '--theme-avatar-text': text,
        '--theme-avatar-text-focused': text,
        '--theme-context-menu-bg': dark ? withAlpha(oklch(22, 0.012, h), 88) : withAlpha(oklch(99, 0.006, h), 94),
        '--theme-context-menu-bg-focused': dark
            ? withAlpha(oklch(34, 0.016, h), 92)
            : withAlpha(oklch(94, 0.01, h), 96),
        '--theme-context-menu-text': text,
        '--theme-context-menu-text-focused': text,
        '--theme-toast-bg': dark ? withAlpha(oklch(24, 0.012, h), 90) : withAlpha(oklch(99, 0.006, h), 94),
        '--theme-toast-text': text,
        '--theme-titlebar-bg': sidebarBg,
        '--theme-titlebar-text': text,
        '--theme-timeline-bg': layoutBg,
        '--theme-timeline-text': text,
        '--theme-divider-border': border,
        '--theme-muted-text': muted,
        '--theme-overlay-bg': withAlpha(shadowInk, 58),
        '--theme-card-shadow': `0 18px 46px -30px ${withAlpha(shadowInk, 42)}`,
        '--theme-halo-color': dark ? oklch(0, 0, 0) : oklch(100, 0, 0),
        '--theme-num': paletteInk('yellow', row, mode),
        '--theme-w-icon-filter': mode === 'light' ? 'invert(1)' : 'none',
        '--theme-scrollbar-track': withAlpha(layoutBg, 85),
        '--theme-scrollbar-thumb': withAlpha(text, 48),
        '--theme-buff-yellow-bg': withAlpha(warningFill, 22),
        '--theme-buff-yellow-text': warning,
        '--theme-buff-green-bg': withAlpha(successFill, 22),
        '--theme-buff-green-text': success,
        '--theme-intro-text': paletteInk('orange', row, mode),
        '--theme-switchback-text': paletteInk('cyan', row, mode),
        '--theme-rigcrit-from': dangerFill,
        '--theme-rigcrit-to': paletteFill('orange', row, mode),
        '--theme-nocrit-from': successFill,
        '--theme-nocrit-to': paletteFill('yellow', row, mode),
        '--theme-rigcrit-grad': `linear-gradient(135deg, ${dangerFill} 0%, ${paletteFill('orange', row, mode)} 100%)`,
        '--theme-nocrit-grad': `linear-gradient(135deg, ${successFill} 0%, ${paletteFill('yellow', row, mode)} 100%)`,
        '--theme-danger-text': danger,
        '--theme-danger-bg': withAlpha(dangerFill, 16),
        '--theme-danger-border': withAlpha(dangerFill, 40),
        '--theme-warning-text': warning,
        '--theme-warning-bg': withAlpha(warningFill, 16),
        '--theme-warning-border': withAlpha(warningFill, 40),
        '--theme-success-text': success,
        '--theme-success-bg': withAlpha(successFill, 16),
        '--theme-success-border': withAlpha(successFill, 40),
        '--theme-info-text': info,
        '--theme-info-bg': withAlpha(infoFill, 16),
        '--theme-info-border': withAlpha(infoFill, 40),
        '--theme-glass-blur': '18px',
        '--theme-glass-brightness': '1.02',
        '--theme-mask-ink': oklch(0, 0, 0),
        '--theme-mask-paper': oklch(100, 0, 0),
        '--theme-surface-radius': 'var(--radius-lg)',
        '--theme-tag-ink-l': mode === 'light' ? '42%' : ''
    }

    for (const [name, color] of Object.entries(elements)) tokens[`--theme-element-${name}`] = color
    for (const [name, color] of Object.entries(types)) tokens[`--theme-type-${name}`] = color
    chart.forEach((color, i) => (tokens[`--theme-chart-${i + 1}`] = color))
    tracks.forEach((color, i) => (tokens[`--theme-track-${i + 1}`] = color))

    const watercolor: [string, string, string] =
        column === 'mono' ? [mono[9], mono[7], mono[5]] : [fill, elements['冷凝'], elements['湮灭']]

    return {
        tokens,
        watercolor,
        chart,
        elements,
        types,
        qr: { fg: mono[dark ? 11 : 0], bg: mono[dark ? 0 : 11] },
        mono
    }
}

export const getRowSpec = (row: PaletteRow): RowSpec => ROW_SPEC[row]
