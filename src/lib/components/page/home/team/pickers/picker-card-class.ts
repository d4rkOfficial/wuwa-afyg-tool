import { mergeClass } from '$lib/utils/component-style'

/** @desc 编队 picker 卡片基类（玻璃卡片 + 大图标 + 单行名称；宽度由调用方给出） */
const BASE = 'bento-flat flex cursor-pointer flex-col items-center gap-2 rounded-xl p-3 text-center transition-colors'

/** @desc 选中态：accent 边框 + accent 浅洗底 */
const SELECTED = 'border-(--theme-accent-bg) bg-[color-mix(in_srgb,var(--theme-accent-bg)_12%,var(--theme-input-bg))]'

/** @desc 非选中态 hover：accent 边框 + 主题卡片聚焦底 */
const HOVER = 'hover:border-(--theme-accent-bg) hover:bg-(--theme-card-bg-focused)'

/** @desc 角色/武器/声骸三种 picker 共用同一张卡片外观，差异只有宽度 */
export const pickerCardClass = (selected: boolean, widthClass: string): string =>
    mergeClass([BASE, widthClass, selected ? SELECTED : HOVER])
