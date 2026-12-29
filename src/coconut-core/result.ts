import type { CharacterPanel, TargetPanel } from './panel'
import type { ActionId, CalculationFormula } from './general-table'

export interface MultiplierZone {
    id: ActionId
    value: number
}

export type TraceMode = 'loo' | 'shapley'

export interface TraceOptions {
    mode?: TraceMode
    /** @desc Shapley exact-subset threshold (clamped to 16) */
    exactUpTo?: number
    /** @desc Shapley random permutation samples */
    samples?: number
    /** @desc Deterministic seed for sampled Shapley */
    seed?: number
}

export interface BuffContribution {
    buffId: string
    applyTo: readonly ActionId[]
    /** @desc LOO rounded expected difference; Shapley rounded contribution to expectedRaw */
    deltaExpected: number
    /** @desc Additive contribution to expectedRaw */
    deltaRaw: number
    share: number
    mode: TraceMode
    stdErr?: number
    samples?: number
}

export interface DamageResult {
    entryIndex: number
    damageIndex: number
    source: string
    element: string
    formula: CalculationFormula
    baseValue: number
    expectedRaw: number
    expected: number
    multipliers: MultiplierZone[]
    panel: CharacterPanel
    target: TargetPanel
    contributions: BuffContribution[]
}

export interface CoreResult {
    damages: DamageResult[]
    total: number
}
