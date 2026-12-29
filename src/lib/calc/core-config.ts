/**
 * @desc **运行期适配层**：把 `$knowledge/core` 的配置装成内核注册表，并转发面板操作与公式求值。
 *
 * 游戏数据、规则与版本链在 `src/knowledge/core`；本文件只做实例化与运行期胶水。
 * `$coconut-core` 的注册辅助函数只允许在本文件与 `src/knowledge/core/**` 使用。
 */
import { config as CURRENT, PROFILE_PANEL, TARGET_FIELDS } from '$knowledge/core'
import { CoconutCore, type ActionId, type CharacterPanel, type CoconutCoreConfig } from '$coconut-core'
import {
    createActionRegistry,
    refWrittenBy as refWrittenByOf,
    writtenByOf as writtenByOfRegistry,
    type ActionRegistry,
    type BuffActionDef,
    type PanelDim,
    type RefSourceDef
} from '$coconut-core/actions'
import { evaluateFormula as evaluateFormulaOf } from '$coconut-core/evaluate'
import type { FormulaEvaluation, FormulaEvaluationInput } from '$coconut-core/evaluate'
import { createFormulaRegistry, type FormulaDef, type FormulaProfile } from '$coconut-core/formulas'
import type { MultiplierId } from '$knowledge/core'
import {
    applyZone as applyZoneOf,
    emptyPanel as emptyPanelOf,
    emptyTargetPanel as emptyTargetPanelOf,
    recomputeTotals as recomputeTotalsOf,
    zoneOf as zoneOfOf
} from '$coconut-core/panel'
import { appPanelOf, clonePanel, type AppPanel } from './panel-ops'

export const BUFF_ACTIONS: readonly BuffActionDef[] = CURRENT.actions
export const REF_SOURCES: readonly RefSourceDef[] = CURRENT.refSources
export const REF_SOURCE_MAP: ReadonlyMap<ActionId, RefSourceDef> = new Map(
    REF_SOURCES.map((source) => [source.id, source])
)
export const FORMULA_LIST: readonly FormulaDef[] = CURRENT.formulas
export const MULTIPLIER_ORDER: readonly MultiplierId[] = CURRENT.multipliers.map((handle) => handle.id as MultiplierId)

const ACTIONS: ActionRegistry = createActionRegistry(BUFF_ACTIONS, REF_SOURCES, {
    panel: CURRENT.panel ?? undefined,
    targetFields: TARGET_FIELDS
})

const FORMULA_REGISTRY = createFormulaRegistry({
    multipliers: CURRENT.multipliers,
    formulas: FORMULA_LIST,
    actions: ACTIONS,
    constants: CURRENT.constants ?? []
})

export const buildCoconutCoreConfig = (): CoconutCoreConfig => CURRENT
export const createCoconutCore = (): CoconutCore => new CoconutCore().init(CURRENT)

export const ACTION_MAP: ReadonlyMap<ActionId, BuffActionDef> = ACTIONS.map
export const writtenByOf = (dim: PanelDim): ActionId[] => writtenByOfRegistry(ACTIONS, dim)

export const refWrittenBy = (refId: ActionId): ActionId[] => refWrittenByOf(ACTIONS, refId)

export const emptyPanel = (profile: FormulaProfile = PROFILE_PANEL): AppPanel =>
    appPanelOf(emptyPanelOf(ACTIONS, profile))

export const emptyTargetPanel = emptyTargetPanelOf

export const applyZone = (
    panel: CharacterPanel,
    actionId: ActionId,
    value: number,
    write: 'add' | 'override' = 'add'
): void => applyZoneOf(ACTIONS, panel, actionId, value, write)

export const recomputeTotals = (panel: CharacterPanel): void => recomputeTotalsOf(ACTIONS, panel)
export { clonePanel }
export const zoneOf = zoneOfOf

export const evaluateFormula = (input: FormulaEvaluationInput): FormulaEvaluation =>
    evaluateFormulaOf(FORMULA_REGISTRY, input)

export type {
    ActionCombine,
    ActionSide,
    ActionRegistry,
    BuffActionDef,
    FormulaCtx,
    FormulaDef,
    FormulaHandle,
    FormulaProfile,
    MultiplierDef,
    PanelDim,
    RefSourceDef
} from '$coconut-core'
export type { FormulaEvaluation, FormulaEvaluationInput } from '$coconut-core/evaluate'
