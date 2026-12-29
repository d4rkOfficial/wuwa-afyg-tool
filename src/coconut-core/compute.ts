import type { ActionRegistry } from './actions'
import type { ConstantDef } from './config'
import { evaluateFormula } from './evaluate'
import { formulaOfRegistry, readTargetField, type FormulaRegistry } from './formulas'
import {
    applyZone,
    clonePanel,
    emptyPanel,
    emptyTargetPanel,
    recomputeTotals,
    roundPanelBase,
    type CharacterPanel,
    type TargetPanel
} from './panel'
import {
    parseRatio,
    type ActionId,
    type Buff,
    type BuffEffect,
    type BuffWrite,
    type CalculationFormula,
    type Damage,
    type GeneralTable,
    type StatRef
} from './general-table'
import type { BuffContribution, CoreResult, DamageResult, TraceOptions } from './result'
import { shapleyValues } from './attribution'

export interface CoreRegistry {
    actions: ActionRegistry
    formulas: FormulaRegistry
    constants: readonly ConstantDef[]
    ratioZone?: ActionId
}

type BuffIndex = ReadonlyMap<string, Buff>

const buffIndexOf = (table: GeneralTable): BuffIndex => new Map(table.buffs.map((buff) => [buff.id, buff]))

const resolveBuffs = (ids: readonly string[], index: BuffIndex): Buff[] =>
    ids.map((id) => {
        const buff = index.get(id)
        if (!buff) throw new Error(`[coconut-core] unknown buff id: ${id}`)
        return buff
    })

const num = (value: string | number | undefined): number => {
    if (typeof value === 'number') return Number.isFinite(value) ? value : 0
    const raw = Number.parseFloat(String(value ?? '').replace('%', ''))
    return Number.isFinite(raw) ? raw : 0
}

const convertUnit = (value: number, sourceUnit: string, targetUnit: string): number => {
    const normalized = sourceUnit === '%' ? value / 100 : value
    return targetUnit === '%' ? normalized * 100 : normalized
}

export const resolveStatRef = (
    registry: CoreRegistry,
    ref: StatRef,
    panel: CharacterPanel,
    target: TargetPanel
): number => {
    const source = registry.actions.refMap.get(ref.refStat)
    if (!source) throw new Error(`[coconut-core] unknown refStat: ${String(ref.refStat)}`)
    const excess = source.get(panel, target) - ref.baseLine
    let value: number
    if (ref.discrete) {
        if (excess <= 0) return 0
        const divisor = ref.divisor ?? 1
        const multiplier = ref.multiplier ?? 0
        value = Math.floor(excess / divisor + 1e-9) * multiplier
    } else {
        value = (excess * (ref.pct ?? 100)) / 100
    }
    value = convertUnit(value, ref.sourceUnit, ref.targetUnit)
    const lower = Number.isFinite(ref.lowerLimit) ? ref.lowerLimit! : -Infinity
    const upper = Number.isFinite(ref.Upperlimit) ? ref.Upperlimit! : Infinity
    return Math.min(Math.max(value, Math.min(lower, upper)), Math.max(lower, upper))
}

const hitsOf = (damage: Damage): number => Math.max(1, Math.trunc(damage.hits ?? 1))

const effectEnabled = (effect: BuffEffect, profile: string): boolean =>
    effect.onlyProfile === undefined || effect.onlyProfile === profile

const planOf = (registry: CoreRegistry, buffs: readonly Buff[], slotProfiles: readonly string[], ownerSlot: number) => {
    const literal: { applyTo: ActionId; value: number; write: BuffWrite; slot: number }[] = []
    const refs: { applyTo: ActionId; ref: StatRef; slot: number }[] = []
    const targetEffects: BuffEffect[] = []
    for (const buff of buffs) {
        for (const effect of buff.effects) {
            const def = registry.actions.map.get(effect.applyTo)
            if (!def) throw new Error(`[coconut-core] unknown action: ${String(effect.applyTo)}`)
            const targetSide = def.side === 'target'
            const slot = targetSide ? ownerSlot : (effect.slot ?? ownerSlot)
            if (!Number.isInteger(slot) || slot < 0 || slot >= slotProfiles.length) {
                throw new Error(`[coconut-core] unknown character slot: ${String(slot)}`)
            }
            if (!effectEnabled(effect, slotProfiles[slot]!)) continue
            if (targetSide) {
                targetEffects.push(effect)
                continue
            }
            if (typeof effect.value !== 'string') {
                if ((effect.write ?? 'add') !== 'add') {
                    throw new Error(`[coconut-core] StatRef supports only write: add (${String(effect.applyTo)})`)
                }
                refs.push({ applyTo: def.id, ref: effect.value, slot })
                continue
            }
            literal.push({ applyTo: def.id, value: num(effect.value), write: effect.write ?? 'add', slot })
        }
    }
    return {
        literal: literal.filter((write) => write.write !== 'override'),
        refs,
        overrides: literal.filter((write) => write.write === 'override'),
        targetEffects
    }
}

const applyTargetEffect = (registry: CoreRegistry, panel: TargetPanel, effect: BuffEffect): void => {
    const def = registry.actions.map.get(effect.applyTo)
    if (!def) throw new Error(`[coconut-core] unknown action: ${String(effect.applyTo)}`)
    const field = def.targetField
    const kind = field === undefined ? undefined : registry.actions.targetFieldKinds.get(field)
    if (field === undefined || kind === undefined) {
        const value = num(typeof effect.value === 'string' ? effect.value : 0)
        if (effect.write === 'override') panel.zones[def.id] = value
        else panel.zones[def.id] = (panel.zones[def.id] ?? 0) + value
        return
    }
    if (kind === 'text') {
        panel.text[field] = String(effect.value ?? '')
        return
    }
    const value = num(typeof effect.value === 'string' ? effect.value : 0)
    if (kind === 'map') {
        if (!effect.element) return
        const bucket = (panel.maps[field] ??= {})
        bucket[effect.element] = effect.write === 'override' ? value : (bucket[effect.element] ?? 0) + value
        return
    }
    panel.scalars[field] = effect.write === 'override' ? value : (panel.scalars[field] ?? 0) + value
}

const targetPanelOf = (registry: CoreRegistry, effects: readonly BuffEffect[]): TargetPanel => {
    const panel = emptyTargetPanel()
    for (const effect of effects) applyTargetEffect(registry, panel, effect)
    return panel
}

const stronglyConnectedComponents = (n: number, edges: readonly (readonly number[])[]): number[][] => {
    let index = 0
    const indices = new Array<number>(n).fill(-1)
    const low = new Array<number>(n).fill(0)
    const onStack = new Array<boolean>(n).fill(false)
    const stack: number[] = []
    const components: number[][] = []
    const visit = (v: number): void => {
        indices[v] = low[v] = index++
        stack.push(v)
        onStack[v] = true
        for (const w of edges[v]) {
            if (indices[w] === -1) {
                visit(w)
                low[v] = Math.min(low[v], low[w])
            } else if (onStack[w]) {
                low[v] = Math.min(low[v], indices[w])
            }
        }
        if (low[v] === indices[v]) {
            const component: number[] = []
            let w: number
            do {
                w = stack.pop()!
                onStack[w] = false
                component.push(w)
            } while (w !== v)
            components.push(component)
        }
    }
    for (let v = 0; v < n; v++) if (indices[v] === -1) visit(v)
    return components
}

const panelOfDamage = (
    registry: CoreRegistry,
    slotProfiles: readonly string[],
    ownerSlot: number,
    buffs: readonly Buff[],
    target: TargetPanel
): CharacterPanel[] => {
    const panels = slotProfiles.map((profile) => emptyPanel(registry.actions, profile))
    const { literal, refs, overrides } = planOf(registry, buffs, slotProfiles, ownerSlot)
    for (const write of literal) {
        applyZone(registry.actions, panels[write.slot]!, write.applyTo, write.value)
    }
    for (const panel of panels) {
        roundPanelBase(registry.actions, panel)
        recomputeTotals(registry.actions, panel)
    }
    if (refs.length > 0) {
        const edges = refs.map((node) => {
            const source = registry.actions.refMap.get(node.ref.refStat)
            if (!source) throw new Error(`[coconut-core] unknown refStat: ${String(node.ref.refStat)}`)
            const sourceSlot = node.ref.sourceSlot ?? ownerSlot
            if (!Number.isInteger(sourceSlot) || sourceSlot < 0 || sourceSlot >= slotProfiles.length) {
                throw new Error(`[coconut-core] unknown character slot: ${String(sourceSlot)}`)
            }
            const affected = source.readDeps ?? [source.id]
            const deps: number[] = []
            for (let j = 0; j < refs.length; j++) {
                if (refs[j]!.slot === sourceSlot && affected.includes(refs[j]!.applyTo)) deps.push(j)
            }
            return deps
        })
        for (const component of stronglyConnectedComponents(refs.length, edges)) {
            const isCycle = component.length > 1 || edges[component[0]!]!.includes(component[0]!)
            const readPanels = isCycle ? panels.map((panel) => clonePanel(panel)) : panels
            for (const idx of component) {
                const node = refs[idx]!
                const sourceSlot = node.ref.sourceSlot ?? ownerSlot
                const value = resolveStatRef(registry, node.ref, readPanels[sourceSlot]!, target)
                applyZone(registry.actions, panels[node.slot]!, node.applyTo, value)
                recomputeTotals(registry.actions, panels[node.slot]!)
            }
        }
    }
    for (const write of overrides) {
        applyZone(registry.actions, panels[write.slot]!, write.applyTo, write.value, 'override')
        const def = registry.actions.map.get(write.applyTo)
        const writesTotal = write.write === 'override' && def?.overridable === true && def.panel?.total !== undefined
        if (def?.side === 'character' && def.panel && !writesTotal)
            recomputeTotals(registry.actions, panels[write.slot]!)
    }
    return panels
}

const baseValueOf = (
    registry: CoreRegistry,
    def: ReturnType<typeof formulaOfRegistry>,
    damage: Damage,
    panel: CharacterPanel,
    target: TargetPanel
): number => {
    const hits = hitsOf(damage)
    const extraRatio = registry.ratioZone === undefined ? 0 : ((panel.zones[registry.ratioZone] ?? 0) / 100) * hits
    if (def.base.kind === 'fixed') return num(damage.value)
    if (def.base.kind === 'targetStat') {
        return readTargetField(registry.formulas, def.base.field, target) * (num(damage.value) + extraRatio)
    }
    if (def.base.kind === 'zone') {
        const value = (panel.zones[def.base.id] ?? 0) * (num(damage.value) + extraRatio)
        return def.base.round ? Math.round(value) : value
    }
    const dim = damage.base ?? def.base.dim ?? registry.actions.dims[0]
    if (dim === undefined) throw new Error('[coconut-core] no panel dimension registered')
    return (panel.total[dim] ?? 0) * (parseRatio(damage.value) + extraRatio)
}

const computeDamage = (
    registry: CoreRegistry,
    table: GeneralTable,
    buffIndex: BuffIndex,
    globalBuffs: readonly Buff[],
    entryIndex: number,
    damageIndex: number,
    selection?: { excludeBuffId?: string; includeBuffIds?: ReadonlySet<string> }
): DamageResult => {
    const entry = table.damage_entries[entryIndex]!
    const damage = entry.damages[damageIndex]!
    const keep = (buff: Buff): boolean => {
        if (buff.id === selection?.excludeBuffId) return false
        if (selection?.includeBuffIds && buff.role !== 'stat' && !selection.includeBuffIds.has(buff.id)) return false
        return true
    }
    const buffs = [...globalBuffs.filter(keep), ...resolveBuffs(damage.activated_buffs, buffIndex).filter(keep)]
    const formula: CalculationFormula = damage.formula
    const def = formulaOfRegistry(registry.formulas, formula)
    const ownerSlot = damage.slot ?? 0
    const slotProfiles = damage.slotProfiles && damage.slotProfiles.length > 0 ? damage.slotProfiles : [def.profile]
    if (!Number.isInteger(ownerSlot) || ownerSlot < 0 || ownerSlot >= slotProfiles.length) {
        throw new Error(`[coconut-core] unknown character slot: ${String(ownerSlot)}`)
    }
    const { targetEffects } = planOf(registry, buffs, slotProfiles, ownerSlot)
    const target = targetPanelOf(registry, targetEffects)
    const panels = panelOfDamage(registry, slotProfiles, ownerSlot, buffs, target)
    const panel = panels[ownerSlot]!
    const baseValue = baseValueOf(registry, def, damage, panel, target)
    const consts: Record<string, number> = {}
    for (const constant of registry.constants) consts[constant.id] = constant.get(panel, target)
    const evaluation = evaluateFormula(registry.formulas, {
        formula,
        baseValue,
        element: damage.element,
        panel,
        target,
        consts
    })

    const expectedRaw = baseValue * evaluation.product
    const expected = Math.round(expectedRaw)

    return {
        entryIndex,
        damageIndex,
        source: entry.source,
        element: damage.element,
        formula: def.id,
        baseValue,
        expectedRaw,
        expected,
        multipliers: evaluation.multipliers,
        panel,
        target,
        contributions: []
    }
}

const traceOptionsOf = (trace: boolean | TraceOptions | undefined): TraceOptions | undefined =>
    trace === undefined || trace === false ? undefined : trace === true ? {} : trace

const playerBuffIdsOf = (globalBuffs: readonly Buff[], damage: Damage, buffIndex: BuffIndex): string[] => {
    const seen = new Set<string>()
    const ids: string[] = []
    for (const buffId of [...globalBuffs.map((buff) => buff.id), ...damage.activated_buffs]) {
        if (seen.has(buffId)) continue
        seen.add(buffId)
        const buff = buffIndex.get(buffId)
        if (!buff || buff.role === 'stat') continue
        ids.push(buffId)
    }
    return ids
}

const contributionsOf = (
    registry: CoreRegistry,
    table: GeneralTable,
    buffIndex: BuffIndex,
    globalBuffs: readonly Buff[],
    entryIndex: number,
    damageIndex: number,
    full: DamageResult,
    traceOptions: TraceOptions
): BuffContribution[] => {
    const damage = table.damage_entries[entryIndex]!.damages[damageIndex]!
    const ids = playerBuffIdsOf(globalBuffs, damage, buffIndex)
    const mode = traceOptions.mode ?? 'loo'

    if (mode === 'shapley') {
        const result = shapleyValues({
            players: ids.length,
            metrics: ['expectedRaw'],
            exactUpTo: traceOptions.exactUpTo ?? 8,
            samples: traceOptions.samples ?? 200,
            seed: traceOptions.seed ?? 0,
            evaluate: (members) => {
                const includeBuffIds = new Set(members.map((index) => ids[index]!))
                const value = computeDamage(registry, table, buffIndex, globalBuffs, entryIndex, damageIndex, {
                    includeBuffIds
                })
                return { expectedRaw: value.expectedRaw }
            }
        })
        return ids.map((buffId, index) => {
            const buff = buffIndex.get(buffId)!
            const raw = result.values[index]!.expectedRaw
            const deltaExpected = Math.round(raw)
            return {
                buffId,
                applyTo: buff.effects.map((effect) => effect.applyTo),
                deltaExpected,
                deltaRaw: raw,
                share: full.expectedRaw === 0 ? 0 : raw / full.expectedRaw,
                mode: 'shapley',
                ...(result.mode === 'sampled'
                    ? {
                          samples: result.samples,
                          stdErr: result.standardErrors?.[index]?.expectedRaw ?? 0
                      }
                    : {})
            }
        })
    }

    return ids.map((buffId) => {
        const buff = buffIndex.get(buffId)!
        const without = computeDamage(registry, table, buffIndex, globalBuffs, entryIndex, damageIndex, {
            excludeBuffId: buffId
        })
        const deltaExpected = full.expected - without.expected
        return {
            buffId,
            applyTo: buff.effects.map((effect) => effect.applyTo),
            deltaExpected,
            deltaRaw: full.expectedRaw - without.expectedRaw,
            share: full.expected === 0 ? 0 : deltaExpected / full.expected,
            mode: 'loo'
        }
    })
}

export const computeGeneralTable = (
    registry: CoreRegistry,
    table: GeneralTable,
    options?: { trace?: boolean | TraceOptions }
): CoreResult => {
    const buffIndex = buffIndexOf(table)
    const globalBuffs = resolveBuffs(table.global_buffs, buffIndex)
    const damages: DamageResult[] = []
    const traceOptions = traceOptionsOf(options?.trace)
    for (const [entryIndex, entry] of table.damage_entries.entries()) {
        for (const [damageIndex] of entry.damages.entries()) {
            const damage = computeDamage(registry, table, buffIndex, globalBuffs, entryIndex, damageIndex)
            if (traceOptions) {
                damage.contributions = contributionsOf(
                    registry,
                    table,
                    buffIndex,
                    globalBuffs,
                    entryIndex,
                    damageIndex,
                    damage,
                    traceOptions
                )
            }
            damages.push(damage)
        }
    }
    return {
        damages,
        total: damages.reduce((sum, damage) => sum + damage.expected, 0)
    }
}
