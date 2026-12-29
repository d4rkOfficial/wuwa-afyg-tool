import type { PanelDim } from './actions'

export type ElementEnum = string

export type ActionId = string | symbol

export type FormulaId = string | symbol

export type BuffId = string

export type CalculationFormula = FormulaId

export interface Stat {
    key: string
    value: string
}

export interface StatRef {
    refStat: ActionId
    baseLine: number
    sourceUnit: string
    targetUnit: string
    lowerLimit?: number
    Upperlimit?: number
    /** Character slot to read; defaults to the damage owner slot */
    sourceSlot?: number
    /** Linear conversion percentage; defaults to 100 */
    pct?: number
    /** Use finite discrete steps instead of linear conversion */
    discrete?: boolean
    divisor?: number
    multiplier?: number
}

export type BuffValue = string | StatRef

export type BuffWrite = 'add' | 'override'

export interface BuffEffect {
    applyTo: ActionId
    value: BuffValue
    write?: BuffWrite
    onlyProfile?: string
    element?: ElementEnum
    /** Character slot this effect writes; defaults to the damage owner slot */
    slot?: number
}

export type BuffRole = 'stat'

export interface Buff {
    id: BuffId
    effects: readonly BuffEffect[]
    role?: BuffRole
}

export interface Damage {
    value: string
    base?: PanelDim

    hits?: number
    activated_buffs: readonly BuffId[]
    element: ElementEnum
    formula: CalculationFormula
    /** Character slot that owns this damage; defaults to 0 */
    slot?: number
    /** Per-slot formula profiles; defaults to the formula profile for a single slot */
    slotProfiles?: readonly string[]
}

export interface DamageEntry {
    source: string
    damages: Damage[]
}

export interface GeneralTable {
    global_buffs: readonly BuffId[]
    buffs: readonly Buff[]
    damage_entries: readonly DamageEntry[]
}

export const parseRatio = (value: string): number => {
    const text = String(value ?? '').trim()
    const percent = text.endsWith('%')
    const raw = Number.parseFloat(percent ? text.slice(0, -1).trim() : text)
    if (!Number.isFinite(raw)) return 0
    return percent ? raw / 100 : raw
}
