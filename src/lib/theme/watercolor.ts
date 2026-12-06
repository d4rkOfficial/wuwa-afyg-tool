import type { ThemeMode } from './palette'
import type { ThemePalette } from './palette'

/** @desc 把 SVG 文本编码成 data URL；不存 base64，主题切换时按需生成 */
const toDataUrl = (svg: string): string => `data:image/svg+xml,${encodeURIComponent(svg)}`

/**
 * @desc 默认背景：三种水彩晕染 + 纸纹。
 * 颜色全部来自当前调色板；黑夜用深纸、白天用浅纸。
 */
export const watercolorSvg = ({ mode, palette }: { mode: ThemeMode; palette: ThemePalette }): string => {
    const paper = palette.tokens['--theme-layout-bg'] ?? 'transparent'
    const [a, b, c] = palette.watercolor
    const dark = mode === 'dark'
    const grainOpacity = dark ? 0.14 : 0.08
    const washOpacity = dark ? 0.55 : 0.42

    return `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1000" viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice">
<defs>
<filter id="wash" x="-30%" y="-30%" width="160%" height="160%">
<feGaussianBlur stdDeviation="${dark ? 96 : 84}"/>
</filter>
<filter id="soft" x="-20%" y="-20%" width="140%" height="140%">
<feGaussianBlur stdDeviation="26"/>
</filter>
<filter id="grain">
<feTurbulence type="fractalNoise" baseFrequency="0.78" numOctaves="3" stitchTiles="stitch"/>
<feColorMatrix type="saturate" values="0"/>
<feComponentTransfer><feFuncA type="linear" slope="${grainOpacity}"/></feComponentTransfer>
</filter>
<radialGradient id="vignette" cx="50%" cy="42%" r="78%">
<stop offset="0%" stop-color="${paper}" stop-opacity="0"/>
<stop offset="100%" stop-color="${paper}" stop-opacity="${dark ? 0.55 : 0.35}"/>
</radialGradient>
</defs>
<rect width="1600" height="1000" fill="${paper}"/>
<g filter="url(#wash)" opacity="${washOpacity}">
<ellipse cx="330" cy="270" rx="520" ry="390" fill="${a}"/>
<ellipse cx="1220" cy="690" rx="540" ry="420" fill="${b}"/>
<ellipse cx="900" cy="220" rx="380" ry="300" fill="${c}"/>
</g>
<g filter="url(#soft)" opacity="${dark ? 0.32 : 0.24}">
<path d="M80 760 C 320 540, 520 610, 760 790 C 980 950, 1240 930, 1530 760 L 1530 1000 L 80 1000 Z" fill="${c}"/>
<path d="M-40 120 C 300 40, 560 180, 800 120 C 1080 50, 1320 120, 1640 20 L 1640 0 L -40 0 Z" fill="${a}"/>
</g>
<rect width="1600" height="1000" filter="url(#grain)" opacity="1"/>
<rect width="1600" height="1000" fill="url(#vignette)"/>
</svg>`
}

export const watercolorDataUrl = (args: { mode: ThemeMode; palette: ThemePalette }): string =>
    toDataUrl(watercolorSvg(args))
