export {
    loadThemes,
    getAccent,
    getBackground,
    getBackgroundImage,
    getOverrides,
    getThemes,
    getActiveId,
    getActiveTheme,
    setActiveTheme,
    setAccent,
    setBackgroundSource,
    setBackgroundImage,
    setBgImageEffect,
    resetBackground,
    applyThemeCSS
} from './theme.svelte.js'

export {
    PALETTE_COLUMNS,
    PALETTE_ROWS,
    ELEMENT_NAMES,
    DAMAGE_TYPE_KEYS,
    buildThemePalette,
    paletteFill,
    paletteInk,
    paletteOnFill,
    paletteSoft,
    paletteBorder,
    paletteAccentText,
    monoScale,
    tagColorOf
} from './palette.js'

export type { AccentColumn, PaletteRow, ThemeMode, ElementName, DamageTypeKey, ThemePalette } from './palette.js'

export type { Theme, ThemeOverrides, BackgroundConfig, BackgroundSource, SurfaceKey } from './types.js'
export { SURFACE_KEYS, SURFACE_LABELS } from './types.js'

export { BG_MASK_MIN, BG_MASK_MAX, bgMaskOf, bgMaskCss, bgMaskLabel } from './bg-mask.js'
export type { BgMaskColor } from './bg-mask.js'

export { watercolorSvg, watercolorDataUrl } from './watercolor.js'
