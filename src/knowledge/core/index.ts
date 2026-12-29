/**
 * @desc 计算核的注册配置包：作用表、引用来源、面板配置、乘子、公式与版本链。
 * 对外暴露当前版本的 `config`，以及注册层和界面要用的常量。
 */
import { config as current } from './versions'
import type { FormulaDef } from '$coconut-core'
import type { MultiplierId } from './multipliers'

export { config, v1_0, v2_0, v3_0, v3_7, v4_0 } from './versions'
export { effectiveCritRate, MULTIPLIERS } from './multipliers'
export type { MultiplierId } from './multipliers'
export {
    CRIT_ACTION_IDS,
    CRIT_MULTIPLIER_ID,
    PROFILE_COEFFICIENT,
    PROFILE_PANEL,
    isCoefficientProfile,
    profileAcceptsRef,
    profileAcceptsRef as formulaAcceptsRef
} from './profiles'
export type { FormulaKey } from './formulas'
export type { FormulaProfile } from '$coconut-core'

export const FORMULA_LIST: readonly FormulaDef[] = current.formulas
export const FORMULAS: Record<string, FormulaDef> = Object.fromEntries(
    current.formulas.map((def) => [String(def.id), def])
)
export const MULTIPLIER_ORDER: readonly MultiplierId[] = current.multipliers.map((handle) => handle.id as MultiplierId)
export {
    CHAR_LEVEL_ACTION,
    CONSTANTS,
    DEFAULT_CHAR_LEVEL,
    EFFECT_COEFF_ACTION,
    PANEL_CONFIG,
    RATIO_ZONE,
    TARGET_FIELDS,
    TUNE_BREAK_BOOST_ACTION
} from './panel'
export { refSourcesOf } from './refs'
export type { CalcActionId } from './actions'
export default current
