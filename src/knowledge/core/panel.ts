/**
 * @desc **面板、目标侧字段与常量**：内核只认注册表里的形状，具体字段名与公式由本文件提供。
 */
import type { PanelConfig, TargetFieldDef } from '$coconut-core/actions'
import type { ConstantDef } from '$coconut-core/config'

/** @desc 面板维度与取整 */
export const PANEL_CONFIG = {
    dims: ['atk', 'hp', 'def'],
    rounding: 'round',
    aggregate: ({ base, flat, pct }: { base: number; flat: number; pct: number }) =>
        base + Math.round(flat + (base * pct) / 100)
} as const satisfies PanelConfig

/** @desc 目标侧字段的存储形态 */
export const TARGET_FIELDS = [
    { field: 'defense', kind: 'scalar' },
    { field: 'dmgReduction', kind: 'scalar' },
    { field: 'coefficient', kind: 'scalar' },
    { field: 'type', kind: 'text' },
    { field: 'resistance', kind: 'map' }
] as const satisfies readonly TargetFieldDef[]

export const RATIO_ZONE = 'extraRatio'
export const DEFAULT_CHAR_LEVEL = 90

export const CHAR_LEVEL_ACTION = 'charLevel'
export const EFFECT_COEFF_ACTION = 'effectCoeff'
export const TUNE_BREAK_BOOST_ACTION = 'tuneBreakBoost'

/** @desc 公式里 `const.<id>` 的来源 */
export const CONSTANTS: readonly ConstantDef[] = [
    { id: 'charLevel', get: (panel) => panel.zones[CHAR_LEVEL_ACTION] || DEFAULT_CHAR_LEVEL }
]
