export { CoconutCore } from './coconut-core'
export type { ComputeOptions } from './coconut-core'
export type { CoconutCoreConfig, ConstantDef } from './config'

export type {
    BuffActionDef,
    ActionRegistry,
    ActionCombine,
    ActionSide,
    PanelConfig,
    PanelDim,
    PanelRounding,
    RefSourceDef,
    TargetFieldDef,
    TargetFieldKind
} from './actions'
export type { FormulaProfile, FormulaCtx, FormulaDef, FormulaHandle, FormulaRegistry, MultiplierDef } from './formulas'
export type { CharacterPanel, TargetPanel } from './panel'

export type {
    ActionId,
    Buff,
    BuffEffect,
    BuffId,
    BuffRole,
    BuffValue,
    BuffWrite,
    CalculationFormula,
    Damage,
    DamageEntry,
    ElementEnum,
    FormulaId,
    GeneralTable,
    Stat,
    StatRef
} from './general-table'

export type { BuffContribution, CoreResult, DamageResult, MultiplierZone, TraceMode, TraceOptions } from './result'
export { defaultEpsilonOf, partialDerivativeValues, shapleyValues, singleLossValues } from './attribution'
export type {
    NumericRecord,
    PartialDerivativeOptions,
    ShapleyOptions,
    ShapleyResult,
    SingleLossOptions
} from './attribution'
