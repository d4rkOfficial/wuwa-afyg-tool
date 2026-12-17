/**
 * @desc 工程版本迁移链（v0 → 当前版本）。
 */

import type { ConfigState } from '$lib/calc/config.types'
import type { TimelineData } from '$lib/calc/timeline.types'
import { bindPaneEffectSources, entryOwnersFromTimeline } from '$lib/buff/pane-effects'
import type { PhaseKey, ResultAnalysisData } from '$lib/types/project'
import { migrateCalcState } from './buff'
import { migrateBuffFolderNaming } from './buff-folders'
import {
    DEFAULT_SLOTS,
    asRecord,
    isRecord,
    lockedOf,
    normalizeTeam,
    pickNum,
    teamLockedOf,
    type ComparisonPoint,
    type Migration
} from './shared'
import { migrateHeavyPressOpBlocks } from './timeline'
import { legacyEntryModeTargetsOf } from './result-modes'

/** @desc 迁移 v0（无版本号的 phases[].data 结构）→ v1（显式 encounter + 链阶落到角色槽位 + variant 归一化） */
const migrateV0toV1: Migration = {
    from: 0,
    to: 1,
    migrate(raw) {
        const phases = asRecord(raw.phases)
        const phaseData = (key: PhaseKey): unknown => asRecord(phases[key]).data ?? null
        const phaseLocked = (key: PhaseKey): boolean => asRecord(phases[key]).locked === true

        const team = normalizeTeam(raw.team)
        const calcState = migrateCalcState(phaseData('calculation'))

        // v0 的 conditionProfile → 角色槽位链/精炼（链阶真源是 team）
        const profile = asRecord(raw.conditionProfile)
        const chains = Array.isArray(profile.chains) ? profile.chains : []
        const refinements = Array.isArray(profile.refinements) ? profile.refinements : []
        for (const i of DEFAULT_SLOTS) {
            team[i].chain = Math.max(0, pickNum(chains[i], team[i].chain ?? 0))
            team[i].refinement = pickNum(refinements[i], team[i].refinement ?? 1)
        }

        return {
            ...raw,
            version: 1,
            team,
            encounter: {
                teamLocked: phaseLocked('team'),
                timeline: { locked: phaseLocked('timeline'), data: phaseData('timeline') as TimelineData | null },
                calculation: { locked: phaseLocked('calculation'), data: calcState },
                config: { locked: phaseLocked('config'), data: phaseData('config') as ConfigState | null }
            },
            buffs: calcState.buffSets,
            analysis:
                (raw.resultAnalysis as ResultAnalysisData | undefined) ??
                (raw.analysis as ResultAnalysisData | undefined),
            comparison: (raw.comparisonPoints ?? raw.comparison ?? undefined) as ComparisonPoint[] | undefined
        }
    }
}

/** @desc 迁移 v1 → v2（当前版本）：清理空全局 buff 残留、统一没有变体的 buff、链阶落到角色槽位 */
const migrateV1toV2: Migration = {
    from: 1,
    to: 2,
    migrate(raw) {
        const encounter = asRecord(raw.encounter)
        const calcRaw = asRecord(encounter.calculation).data ?? asRecord(raw.calc)
        const calcState = migrateCalcState(calcRaw)
        const team = normalizeTeam(raw.team)

        return {
            ...raw,
            version: 2,
            team,
            encounter: {
                teamLocked: teamLockedOf(encounter),
                timeline: {
                    locked: lockedOf(encounter, 'timeline'),
                    data: (asRecord(encounter.timeline).data ?? null) as TimelineData | null
                },
                calculation: { locked: lockedOf(encounter, 'calculation'), data: calcState },
                config: {
                    locked: lockedOf(encounter, 'config'),
                    data: (asRecord(encounter.config).data ?? null) as ConfigState | null
                }
            },
            buffs: calcState.buffSets
        }
    }
}

/** @desc 迁移 v2 → v3（当前版本）：引用语义修正 —— 把 v1/v2 工程数据里的「跨角色副作用 buff」补勾到引用它们的伤害段 */
const migrateV2toV3: Migration = {
    from: 2,
    to: 3,
    migrate(raw) {
        const encounter = asRecord(raw.encounter)
        const calcContainer = asRecord(encounter.calculation)
        const calcState = migrateCalcState(calcContainer.data ?? asRecord(raw.calc))
        const team = normalizeTeam(raw.team)
        const owners = entryOwnersFromTimeline(asRecord(encounter.timeline).data)
        const bindings = bindPaneEffectSources(calcState.buffSets, calcState.damageEntryBuffSetIds, owners, team)

        return {
            ...raw,
            version: 3,
            team,
            encounter: {
                ...encounter,
                timeline: {
                    locked: lockedOf(encounter, 'timeline'),
                    data: (asRecord(encounter.timeline).data ?? null) as TimelineData | null
                },
                calculation: { ...calcContainer, data: { ...calcState, damageEntryBuffSetIds: bindings } },
                config: {
                    locked: lockedOf(encounter, 'config'),
                    data: (asRecord(encounter.config).data ?? null) as ConfigState | null
                }
            },
            buffs: calcState.buffSets
        }
    }
}

/** @desc 迁移 v3 → v4（当前版本）：乘区改名（v3 的乘区 id 重映射）+ 「同名变体」拍平为单层乘区条目列表 */
const migrateV3toV4: Migration = {
    from: 3,
    to: 4,
    migrate(raw) {
        const encounter = asRecord(raw.encounter)
        const calcContainer = asRecord(encounter.calculation)
        // migrateCalcState 内部经 normalizeBuff → normalizeZones 完成：
        // ① v3 的乘区 id（customFinalDmg / customFinalDmgMul）重映射为 specialFinal1 / specialFinal2
        // ② variants[] 拍平进 zones[]（变体级子条件下放到其每个条目），damageEntryBuffVariantIds 随之丢弃
        const calcState = migrateCalcState(calcContainer.data ?? asRecord(raw.calc))

        return {
            ...raw,
            version: 4,
            encounter: {
                ...encounter,
                calculation: { ...calcContainer, data: calcState }
            },
            buffs: calcState.buffSets
        }
    }
}

/** @desc 迁移 v4 → v5：把 v4 里「备注即重击」的普攻块升级为独立重击图标块 */
const migrateV4toV5: Migration = {
    from: 4,
    to: 5,
    migrate(raw) {
        const encounter = asRecord(raw.encounter)
        const phases = asRecord(raw.phases)
        // 真源 encounter 与兼容视图 phases 都可能承载四阶段数据（导出文件只写 phases），两处都洗一遍
        const patchTimeline = (container: Record<string, unknown>): Record<string, unknown> => {
            const phase = asRecord(container.timeline)
            const data = migrateHeavyPressOpBlocks(phase.data)
            if (data === phase.data) return container
            return { ...container, timeline: { ...phase, data } }
        }
        const nextEncounter = patchTimeline(encounter)
        const nextPhases = patchTimeline(phases)

        return {
            ...raw,
            version: 5,
            ...(nextEncounter === encounter ? {} : { encounter: nextEncounter }),
            ...(nextPhases === phases ? {} : { phases: nextPhases })
        }
    }
}

/** @desc 迁移 v5 → v6（当前版本）：Buff 文件夹命名迁移 + v5 及更早的导入按实体归档（声骸 / 套装 / 武器） */
const migrateV5toV6: Migration = {
    from: 5,
    to: 6,
    migrate(raw) {
        const encounter = asRecord(raw.encounter)
        const phases = asRecord(raw.phases)
        const encounterCalc = asRecord(encounter.calculation)
        const phasesCalc = asRecord(phases.calculation)
        // 真源 encounter 优先；本地导出 / 工坊文件只写兼容视图 phases
        const source = encounterCalc.data !== undefined ? encounterCalc.data : (phasesCalc.data ?? asRecord(raw.calc))
        const team = normalizeTeam(raw.team)
        const calcState = migrateBuffFolderNaming(migrateCalcState(source), team)
        return {
            ...raw,
            version: 6,
            team,
            buffs: calcState.buffSets,
            encounter: { ...encounter, calculation: { ...encounterCalc, data: calcState } },
            ...(phasesCalc.data !== undefined
                ? { phases: { ...phases, calculation: { ...phasesCalc, data: calcState } } }
                : {})
        }
    }
}

/**
 * @desc 迁移 v6 → v7：Buff 级条件改版（`rules`）+ 移除星标。
 *
 * - v6 实例级 `condition` 的链/阶子句换算为 `chain` / `refinement` 规则（**链与阶可以并存**，
 *   v6 数据里被拆开的双条件 Buff **不合并**）；
 * - 实例级 `elements` / `damageTypes` 属于乘区级条件，原样下放到乘区条目（`normalizeZones` 负责）；
 * - `starred` 与 `conditionRefCharIdx` 不在白名单内，一律抹除（`normalizeBuff` 只输出白名单字段）。
 *
 * 真源 `encounter` 与兼容视图 `phases` 都可能承载拉表态数据（导出文件只写 phases），两处都洗一遍。
 * 本步骤完全由幂等的 `migrateCalcState` 完成：重跑不会二次改写数据。
 */
const migrateV6toV7: Migration = {
    from: 6,
    to: 7,
    migrate(raw) {
        const encounter = asRecord(raw.encounter)
        const phases = asRecord(raw.phases)
        const encounterCalc = asRecord(encounter.calculation)
        const phasesCalc = asRecord(phases.calculation)
        const source = encounterCalc.data !== undefined ? encounterCalc.data : (phasesCalc.data ?? asRecord(raw.calc))
        const calcState = migrateCalcState(source)
        return {
            ...raw,
            version: 7,
            buffs: calcState.buffSets,
            encounter: { ...encounter, calculation: { ...encounterCalc, data: calcState } },
            ...(phasesCalc.data !== undefined
                ? { phases: { ...phases, calculation: { ...phasesCalc, data: calcState } } }
                : {})
        }
    }
}

/**
 * @desc 迁移 v7 → v8：把「伤害名等于」并入「伤害名正则」。
 *
 * `normalizeRule` 对 `damageNameEquals` 的兼容分支会转成锚定正则（转义元字符 + `^…$`），
 * 因此这里仍只需重跑幂等的 `migrateCalcState`；最终数据里只可能出现 `damageNameRegex`。
 * 真源 `encounter` 与兼容视图 `phases` 两处都洗。
 */
const migrateV7toV8: Migration = {
    from: 7,
    to: 8,
    migrate(raw) {
        const encounter = asRecord(raw.encounter)
        const phases = asRecord(raw.phases)
        const encounterCalc = asRecord(encounter.calculation)
        const phasesCalc = asRecord(phases.calculation)
        const source = encounterCalc.data !== undefined ? encounterCalc.data : (phasesCalc.data ?? asRecord(raw.calc))
        const calcState = migrateCalcState(source)
        return {
            ...raw,
            version: 8,
            buffs: calcState.buffSets,
            encounter: { ...encounter, calculation: { ...encounterCalc, data: calcState } },
            ...(phasesCalc.data !== undefined
                ? { phases: { ...phases, calculation: { ...phasesCalc, data: calcState } } }
                : {})
        }
    }
}

/**
 * @desc 迁移 v8 → v9：条件收敛。
 *
 * - `enemyType` 由单值 `type` 改为多选 `types`（`normalizeRule` 的兼容分支会把旧单值并进数组）；
 * - **同类条件只保留一条**（`normalizeRules` 按 kind 去重）。
 *
 * 与 v7 / v8 一样，全部由幂等的 `migrateCalcState` 完成；真源 `encounter` 与兼容视图 `phases` 两处都洗。
 */
const migrateV8toV9: Migration = {
    from: 8,
    to: 9,
    migrate(raw) {
        const encounter = asRecord(raw.encounter)
        const phases = asRecord(raw.phases)
        const encounterCalc = asRecord(encounter.calculation)
        const phasesCalc = asRecord(phases.calculation)
        const source = encounterCalc.data !== undefined ? encounterCalc.data : (phasesCalc.data ?? asRecord(raw.calc))
        const calcState = migrateCalcState(source)
        return {
            ...raw,
            version: 9,
            buffs: calcState.buffSets,
            encounter: { ...encounter, calculation: { ...encounterCalc, data: calcState } },
            ...(phasesCalc.data !== undefined
                ? { phases: { ...phases, calculation: { ...phasesCalc, data: calcState } } }
                : {})
        }
    }
}

/**
 * @desc 迁移 v9 → v10：**作用的条件能力位生效**。
 *
 * 只有 \`damageMatchable\` 的作用才能挂「伤害匹配」条件（伤害属性 / 伤害类型）——
 * 「热熔共鸣效率」「热熔集谐层数」这类组合在模型上不存在。清理本身由幂等的
 * \`normalizeZones\`（\`migration/buff.ts\`）在每次载入时完成，这里只负责推进版本号并
 * 把两份视图都洗一遍。
 */
const migrateV9toV10: Migration = {
    from: 9,
    to: 10,
    migrate(raw) {
        const encounter = asRecord(raw.encounter)
        const phases = asRecord(raw.phases)
        const encounterCalc = asRecord(encounter.calculation)
        const phasesCalc = asRecord(phases.calculation)
        const source = encounterCalc.data !== undefined ? encounterCalc.data : (phasesCalc.data ?? asRecord(raw.calc))
        const calcState = migrateCalcState(source)
        return {
            ...raw,
            version: 10,
            buffs: calcState.buffSets,
            encounter: { ...encounter, calculation: { ...encounterCalc, data: calcState } },
            ...(phasesCalc.data !== undefined
                ? { phases: { ...phases, calculation: { ...phasesCalc, data: calcState } } }
                : {})
        }
    }
}

/**
 * @desc 迁移 v10 → v11：拉表拆分为增益 + 拉表。
 *
 * 旧 `calculation.data` 是完整 CalcState：Buff 实例/文件夹树归增益，条目绑定/显示名归拉表。
 * 伤害类型改由工坊 info 提供，旧的 `damageEntryDamageTypes` 丢弃。
 */
const migrateV10toV11: Migration = {
    from: 10,
    to: 11,
    migrate(raw) {
        const encounter = asRecord(raw.encounter)
        const phases = asRecord(raw.phases)
        const encounterCalc = asRecord(encounter.calculation)
        const phasesCalc = asRecord(phases.calculation)
        const source = encounterCalc.data !== undefined ? encounterCalc.data : (phasesCalc.data ?? asRecord(raw.calc))
        const calc = migrateCalcState(source)
        const sourceRecord = asRecord(source)
        const buffData = {
            buffSets: calc.buffSets ?? (Array.isArray(raw.buffs) ? raw.buffs : []),
            ...(calc.buffTree ? { buffTree: calc.buffTree } : {})
        }
        const tableData = {
            damageEntryBuffSetIds: calc.damageEntryBuffSetIds ?? {},
            ...(isRecord(sourceRecord.damageEntryDisplayNames)
                ? { damageEntryDisplayNames: sourceRecord.damageEntryDisplayNames as Record<string, string> }
                : calc.damageEntryDisplayNames
                  ? { damageEntryDisplayNames: calc.damageEntryDisplayNames }
                  : {})
        }
        const locked = encounterCalc.locked === true || phasesCalc.locked === true
        const nextEncounter = {
            ...encounter,
            buff: { locked, data: buffData },
            calculation: { locked, data: tableData }
        }
        const nextPhases =
            Object.keys(phases).length > 0
                ? {
                      ...phases,
                      buff: { locked, data: buffData },
                      calculation: { locked, data: tableData }
                  }
                : phases
        const customSkillHits = asRecord(raw.customSkillHits)
        const normalizedHits = Object.fromEntries(
            Object.entries(customSkillHits).map(([character, list]) => [
                character,
                (Array.isArray(list) ? list : []).map((hit) => {
                    const record = asRecord(hit)
                    const types = Array.isArray(record.damageTypes)
                        ? (record.damageTypes as string[]).filter(Boolean)
                        : []
                    return { ...record, damageTypes: types.length > 0 ? types : ['其它类型伤害'] }
                })
            ])
        )
        return {
            ...raw,
            version: 11,
            buffs: buffData.buffSets,
            customSkillHits: normalizedHits,
            encounter: nextEncounter,
            ...(nextPhases !== phases ? { phases: nextPhases } : {})
        }
    }
}

/**
 * @desc 迁移 v11 → v12：效应 / 角色处决 / 响应伤害的默认暴击展示从期望改为不暴击。
 *
 * 旧工程里这些品类没有被显式标记为凹暴 / 不暴 / 未命中的，按旧默认视为期望：
 * - 新规则下改为不暴击（写入 `noCritEntryIds`）；
 * - 若条目绑定了带 `critRate` 覆盖的 Buff，则写入 `expectEntryIds` 保持期望。
 */
const migrateV11toV12: Migration = {
    from: 11,
    to: 12,
    migrate(raw) {
        const encounter = asRecord(raw.encounter)
        const phases = asRecord(raw.phases)
        const timelineCandidates = [
            asRecord(asRecord(encounter.timeline).data),
            asRecord(asRecord(phases.timeline).data),
            asRecord(raw.timeline)
        ]
        const timeline = timelineCandidates.find((item) => Array.isArray(item.damageBlocks)) ?? {}
        const buffCandidates = [
            asRecord(asRecord(encounter.buff).data),
            asRecord(asRecord(phases.buff).data),
            asRecord(asRecord(encounter.calculation).data),
            asRecord(asRecord(phases.calculation).data),
            asRecord(raw.calc)
        ]
        let buffs: unknown[] = []
        for (const candidate of buffCandidates) {
            if (Array.isArray(candidate.buffSets)) {
                buffs = candidate.buffSets
                break
            }
        }
        if (buffs.length === 0 && Array.isArray(raw.buffs)) buffs = raw.buffs
        let bindings: Record<string, unknown> = {}
        for (const candidate of buffCandidates) {
            if (isRecord(candidate.damageEntryBuffSetIds)) {
                bindings = candidate.damageEntryBuffSetIds
                break
            }
        }

        const targets = legacyEntryModeTargetsOf({ timeline, bindings, buffs })
        const rawAnalysis = isRecord(raw.analysis) ? raw.analysis : undefined
        let nextAnalysis = rawAnalysis
        if (targets.size > 0) {
            const stringList = (value: unknown): string[] =>
                Array.isArray(value)
                    ? value.filter((item): item is string => typeof item === 'string' && item.length > 0)
                    : []
            const rigSet = new Set(stringList(rawAnalysis?.rigCritEntryIds))
            const missSet = new Set(stringList(rawAnalysis?.missEntryIds))
            const noCritSet = new Set(stringList(rawAnalysis?.noCritEntryIds))
            const expectSet = new Set(stringList(rawAnalysis?.expectEntryIds))
            let changed = false
            for (const [entryId, hasCritRateOverride] of targets) {
                if (rigSet.has(entryId) || missSet.has(entryId) || noCritSet.has(entryId) || expectSet.has(entryId)) {
                    continue
                }
                if (hasCritRateOverride) expectSet.add(entryId)
                else noCritSet.add(entryId)
                changed = true
            }
            if (changed || !rawAnalysis) {
                nextAnalysis = {
                    ...(rawAnalysis ?? { timings: [] }),
                    noCritEntryIds: [...noCritSet],
                    ...(expectSet.size > 0 ? { expectEntryIds: [...expectSet] } : {})
                }
            }
        }
        return {
            ...raw,
            version: 12,
            ...(nextAnalysis !== rawAnalysis ? { analysis: nextAnalysis as unknown as Record<string, unknown> } : {})
        }
    }
}

export const PROJECT_MIGRATIONS: Migration[] = [
    migrateV0toV1,
    migrateV1toV2,
    migrateV2toV3,
    migrateV3toV4,
    migrateV4toV5,
    migrateV5toV6,
    migrateV6toV7,
    migrateV7toV8,
    migrateV8toV9,
    migrateV9toV10,
    migrateV10toV11,
    migrateV11toV12
]
