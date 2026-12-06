import type { AccentColumn, PaletteRow, ThemeMode } from './palette'

export type { AccentColumn, PaletteRow, ThemeMode }

/** @desc 昼夜主题：只保留两套，不再支持用户自建主题 */
export interface Theme {
    id: 'dark' | 'light'
    name: string
}

/** @desc 背景来源：默认水彩 / 用户自定义 / 无背景 */
export type BackgroundSource = 'default' | 'custom' | 'none'

export interface BackgroundConfig {
    source: BackgroundSource
    /** @desc 仅 custom 使用：data URL 或 http(s) 地址 */
    image: string
    /** @desc 背景图模糊半径 px */
    blur: number
    /** @desc 背景图遮罩 -200 全黑 ~ 0 原图 ~ 200 极白 */
    mask: number
}

/** @desc 外观设置真源；图片本体另存 `theme-backgrounds`，此对象不持有大字符串 */
export interface ThemeOverrides {
    version: 2
    accent: {
        column: AccentColumn
        row: PaletteRow
    }
    background: Record<ThemeMode, BackgroundConfig>
}

/** @desc 静态表面角色；只用于 CSS 语义钩子，不再暴露给用户配置 */
export type SurfaceKey = 'card' | 'modal' | 'sidebar' | 'content' | 'toolbar' | 'widget'

export const SURFACE_KEYS: SurfaceKey[] = ['card', 'modal', 'sidebar', 'content', 'toolbar', 'widget']

export const SURFACE_LABELS: Record<SurfaceKey, string> = {
    card: '卡片',
    modal: '弹窗',
    sidebar: '侧边栏',
    content: '主内容区',
    toolbar: '工具栏',
    widget: '小部件'
}
