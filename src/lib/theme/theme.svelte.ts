import { browser } from '$app/environment'
import { dbDelete, dbGet, dbSet } from '$lib/data/db'
import { bgMaskCss } from './bg-mask'
import { buildThemePalette, type AccentColumn, type PaletteRow, type ThemeMode } from './palette'
import type { BackgroundConfig, BackgroundSource, Theme, ThemeOverrides } from './types'
import { watercolorDataUrl } from './watercolor'

const ACTIVE_KEY = 'theme-active'
const SETTINGS_KEY = 'theme-settings'
const BACKGROUNDS_KEY = 'theme-backgrounds'
const LEGACY_OVERRIDES_KEY = 'theme-overrides'
const THEME_MODE_KEY = 'wuwa-afyg:theme-mode'

const PRESETS: Theme[] = [
    { id: 'dark', name: '黑夜' },
    { id: 'light', name: '白天' }
]

const DEFAULT_BACKGROUND: Record<ThemeMode, BackgroundConfig> = {
    dark: { source: 'default', image: '', blur: 0, mask: -120 },
    light: { source: 'default', image: '', blur: 0, mask: 160 }
}

const DEFAULT_OVERRIDES: ThemeOverrides = {
    version: 2,
    accent: { column: 'cyan', row: 'material' },
    background: structuredClone(DEFAULT_BACKGROUND)
}

const clamp = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v))

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value))

const isColumn = (value: unknown): value is AccentColumn =>
    value === 'red' ||
    value === 'orange' ||
    value === 'yellow' ||
    value === 'green' ||
    value === 'cyan' ||
    value === 'blue' ||
    value === 'purple' ||
    value === 'mono'

const isRow = (value: unknown): value is PaletteRow =>
    value === 'bauhaus' || value === 'vivid' || value === 'material' || value === 'watercolor' || value === 'morandi'

const isSource = (value: unknown): value is BackgroundSource =>
    value === 'default' || value === 'custom' || value === 'none'

let themes = $state<Theme[]>(PRESETS)
let activeId = $state<'dark' | 'light'>('dark')
let overrides = $state<ThemeOverrides>(clone(DEFAULT_OVERRIDES))
let customImages = $state<Record<ThemeMode, string>>({ dark: '', light: '' })

const toPlain = <T>(value: T): T => JSON.parse(JSON.stringify(value))

const activeMode = (): ThemeMode => (activeId === 'light' ? 'light' : 'dark')

const systemDefaultThemeId = (): 'dark' | 'light' | null => {
    if (!browser || typeof window.matchMedia !== 'function') return null
    return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
}

const writeThemeModeMirror = (): void => {
    if (!browser) return
    try {
        localStorage.setItem(THEME_MODE_KEY, activeMode())
    } catch {
        /* 隐私模式忽略 */
    }
}

/** @desc v1 的 accentHue 映射到色相列；null 是旧「靛蓝」 */
const columnOfLegacyHue = (hue: unknown): AccentColumn => {
    if (hue === 'mono') return 'mono'
    if (hue === null || hue === undefined) return 'blue'
    const n = Number(hue)
    if (!Number.isFinite(n)) return 'cyan'
    const anchors: Array<[AccentColumn, number]> = [
        ['red', 25],
        ['orange', 55],
        ['yellow', 95],
        ['green', 145],
        ['cyan', 195],
        ['blue', 255],
        ['purple', 305]
    ]
    return anchors.reduce((best, item) => (Math.abs(item[1] - n) < Math.abs(best[1] - n) ? item : best))[0]
}

const normalizeBackgroundConfig = (raw: unknown, mode: ThemeMode): BackgroundConfig => {
    const base = DEFAULT_BACKGROUND[mode]
    const src = (raw ?? {}) as Partial<BackgroundConfig>
    const source = isSource(src.source) ? src.source : base.source
    const image = typeof src.image === 'string' ? src.image : ''
    return {
        source: source === 'custom' && !image ? 'default' : source,
        image,
        blur: typeof src.blur === 'number' ? clamp(src.blur, 0, 32) : base.blur,
        mask: typeof src.mask === 'number' ? clamp(src.mask, -200, 200) : base.mask
    }
}

interface LegacyAppearance {
    bgImageBlur?: number
    bgImageMask?: number
}

interface LegacyOverrides {
    accentHue?: unknown
    backgroundImage?: string
    backgroundImageLight?: string
    appearance?: Partial<Record<ThemeMode, LegacyAppearance>>
    version?: number
    accent?: Partial<ThemeOverrides['accent']>
    background?: Partial<Record<ThemeMode, Partial<BackgroundConfig>>>
}

const normalizeOverrides = (raw: unknown): ThemeOverrides => {
    const src = (raw ?? {}) as LegacyOverrides
    const accent = src.accent ?? {}
    const column = isColumn(accent.column) ? accent.column : columnOfLegacyHue(src.accentHue)
    const row: PaletteRow = isRow(accent.row) ? accent.row : 'material'
    const legacyImage = (mode: ThemeMode): string =>
        mode === 'light' ? String(src.backgroundImageLight ?? '') : String(src.backgroundImage ?? '')
    const background = (mode: ThemeMode): BackgroundConfig => {
        const current = src.background?.[mode]
        if (current) return normalizeBackgroundConfig(current, mode)
        const legacy = src.appearance?.[mode]
        const image = legacyImage(mode)
        return {
            source: image ? 'custom' : 'default',
            image,
            blur:
                typeof legacy?.bgImageBlur === 'number'
                    ? clamp(legacy.bgImageBlur, 0, 32)
                    : DEFAULT_BACKGROUND[mode].blur,
            mask:
                typeof legacy?.bgImageMask === 'number'
                    ? clamp(legacy.bgImageMask, -200, 200)
                    : DEFAULT_BACKGROUND[mode].mask
        }
    }
    return {
        version: 2,
        accent: { column, row },
        background: { dark: background('dark'), light: background('light') }
    }
}

const applyBackground = (root: HTMLElement, palette: ReturnType<typeof buildThemePalette>): void => {
    const mode = activeMode()
    const config = overrides.background[mode]
    let image = ''
    if (config.source === 'custom' && config.image) image = config.image
    if (config.source === 'default' || (config.source === 'custom' && !image)) {
        image = watercolorDataUrl({ mode, palette })
    }

    if (image) root.style.setProperty('--theme-bg-image', `url("${image}")`)
    else root.style.removeProperty('--theme-bg-image')
    root.style.setProperty('--theme-bg-image-blur', `${clamp(config.blur, 0, 32)}px`)
    root.style.setProperty('--theme-bg-mask', config.source === 'none' ? 'transparent' : bgMaskCss(config.mask))
    root.style.setProperty('--theme-glass-blur', '18px')
}

const syncMetaThemeColor = (root: HTMLElement): void => {
    const color = root.style.getPropertyValue('--theme-layout-bg') || root.style.getPropertyValue('--theme-titlebar-bg')
    if (!color) return
    const metas = Array.from(document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]'))
    let meta = metas[0]
    if (!meta) {
        meta = document.createElement('meta')
        meta.name = 'theme-color'
        document.head.appendChild(meta)
    }
    meta.removeAttribute('media')
    meta.content = color
    for (const extra of metas.slice(1)) extra.remove()
}

/** @desc 旧版外观 token 在主题切换时清掉，避免残留内联变量 */
const LEGACY_TOKENS = [
    '--theme-surface-radius',
    '--theme-neon-glow',
    '--theme-neon-inset-glow',
    '--theme-neon-inset-color',
    '--theme-bg-image-blur',
    '--theme-bg-mask'
]

export const applyThemeCSS = (): void => {
    if (!browser) return
    const root = document.documentElement
    const mode = activeMode()
    const palette = buildThemePalette(overrides.accent.column, overrides.accent.row, mode)
    for (const token of LEGACY_TOKENS) root.style.removeProperty(token)
    for (const [name, value] of Object.entries(palette.tokens)) {
        if (value) root.style.setProperty(name, value)
        else root.style.removeProperty(name)
    }
    root.dataset.themeMode = mode
    root.dataset.themeColumn = overrides.accent.column
    root.dataset.themeRow = overrides.accent.row
    root.style.setProperty('--theme-layout-scheme', mode)
    applyBackground(root, palette)
    syncMetaThemeColor(root)
}

export const getAccent = (): ThemeOverrides['accent'] => overrides.accent

export const getBackground = (mode: ThemeMode = activeMode()): BackgroundConfig => overrides.background[mode]

export const getBackgroundImage = (mode: ThemeMode = activeMode()): string => customImages[mode]

export const getOverrides = (): ThemeOverrides => overrides

export const getThemes = (): Theme[] => themes

export const getActiveId = (): 'dark' | 'light' => activeId

export const getActiveTheme = (): Theme | undefined => themes.find((theme) => theme.id === activeId)

export async function setActiveTheme(id: string): Promise<void> {
    if (!themes.some((theme) => theme.id === id) || id === activeId) return
    activeId = id === 'light' ? 'light' : 'dark'
    await dbSet(ACTIVE_KEY, activeId)
    writeThemeModeMirror()
    applyThemeCSS()
}

export async function setAccent(next: Partial<ThemeOverrides['accent']>): Promise<void> {
    overrides = {
        ...overrides,
        accent: {
            column: isColumn(next.column) ? next.column : overrides.accent.column,
            row: isRow(next.row) ? next.row : overrides.accent.row
        }
    }
    await dbSet(SETTINGS_KEY, toPlain(overrides))
    applyThemeCSS()
}

export async function setBackgroundSource(source: BackgroundSource, mode: ThemeMode = activeMode()): Promise<void> {
    const current = overrides.background[mode]
    overrides = {
        ...overrides,
        background: { ...overrides.background, [mode]: { ...current, source } }
    }
    await dbSet(SETTINGS_KEY, toPlain(overrides))
    applyThemeCSS()
}

export async function setBackgroundImage(url: string, mode: ThemeMode = activeMode()): Promise<void> {
    const image = url.trim()
    customImages = { ...customImages, [mode]: image }
    await dbSet(BACKGROUNDS_KEY, toPlain(customImages))
    const current = overrides.background[mode]
    overrides = {
        ...overrides,
        background: {
            ...overrides.background,
            [mode]: { ...current, source: image ? 'custom' : 'default', image }
        }
    }
    await dbSet(SETTINGS_KEY, toPlain(overrides))
    applyThemeCSS()
}

export async function setBgImageEffect(
    patch: Partial<Pick<BackgroundConfig, 'blur' | 'mask'>>,
    mode: ThemeMode = activeMode()
): Promise<void> {
    const current = overrides.background[mode]
    overrides = {
        ...overrides,
        background: {
            ...overrides.background,
            [mode]: {
                ...current,
                blur: typeof patch.blur === 'number' ? clamp(patch.blur, 0, 32) : current.blur,
                mask: typeof patch.mask === 'number' ? clamp(patch.mask, -200, 200) : current.mask
            }
        }
    }
    await dbSet(SETTINGS_KEY, toPlain(overrides))
    applyThemeCSS()
}

export async function resetBackground(mode: ThemeMode = activeMode()): Promise<void> {
    customImages = { ...customImages, [mode]: '' }
    await dbSet(BACKGROUNDS_KEY, toPlain(customImages))
    overrides = {
        ...overrides,
        background: { ...overrides.background, [mode]: { ...DEFAULT_BACKGROUND[mode] } }
    }
    await dbSet(SETTINGS_KEY, toPlain(overrides))
    applyThemeCSS()
}

export async function loadThemes(): Promise<void> {
    if (!browser) return
    themes = PRESETS
    const savedActive = await dbGet<string>(ACTIVE_KEY)
    const fallback = systemDefaultThemeId() ?? 'dark'
    activeId = savedActive?.data === 'light' ? 'light' : savedActive?.data === 'dark' ? 'dark' : fallback

    const saved = await dbGet<ThemeOverrides>(SETTINGS_KEY)
    if (saved?.data) {
        overrides = normalizeOverrides(saved.data)
    } else {
        const legacy = await dbGet<LegacyOverrides>(LEGACY_OVERRIDES_KEY)
        overrides = legacy?.data ? normalizeOverrides(legacy.data) : clone(DEFAULT_OVERRIDES)
        if (legacy?.data) {
            const images: Record<ThemeMode, string> = {
                dark: String(legacy.data.backgroundImage ?? ''),
                light: String(legacy.data.backgroundImageLight ?? '')
            }
            customImages = images
            if (images.dark || images.light) await dbSet(BACKGROUNDS_KEY, images)
            await dbSet(SETTINGS_KEY, toPlain(overrides))
            await dbDelete(LEGACY_OVERRIDES_KEY)
        }
    }

    const savedImages = await dbGet<Partial<Record<ThemeMode, string>>>(BACKGROUNDS_KEY)
    if (savedImages?.data) {
        customImages = {
            dark: String(savedImages.data.dark ?? ''),
            light: String(savedImages.data.light ?? '')
        }
        // 背景图片是自定义来源时回填 image 字段
        for (const mode of ['dark', 'light'] as const) {
            if (overrides.background[mode].source === 'custom' && !overrides.background[mode].image) {
                overrides.background[mode].image = customImages[mode]
            }
        }
    }

    writeThemeModeMirror()
    applyThemeCSS()
}
