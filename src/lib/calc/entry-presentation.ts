import type { DamageEntry } from './calculation.types'
import type { ResultEntry, RatioFactor } from './result.types'
import type { CharacterPanel, FormulaCtx } from '$coconut-core'
import type { FormulaDef } from '$coconut-core'
import { EFFECT_COEFF_ACTION, RATIO_ZONE } from '$knowledge/core'
import { PANEL_BASE_DEFAULT, PANEL_BASE_TYPES, formulaOf } from '$knowledge/rules/calculation'
import { EFFECT_BASE_VALUE } from '$knowledge/data/effects'

// ── 复合倍率因子（结果页下拉的「每一因子的伤害」） ──

/**
 * @desc 把条目的倍率成分转成因子（`%` 条目为「百分比×成分乘数×段数」，固定值条目为「固定值×段数」）。
 *
 * 两个数刻意分开记：
 * - `weight` 参与伤害分摊（含成分乘数与段数）；
 * - `segmentRatio` 只描述该成分自身的单段倍率（倍率串里的 `47.22%*2` → 47.22%），界面「单段倍率」列用它。
 *
 * 命名：**只有一个技能成分**（或拿不到成分信息）时叫「技能单段」—— 这是「提取单段」的语义，
 * 与倍率链里的「段数」chunk 对应；多个成分时才用「技能成分 N」区分。
 */
export const skillRatioFactors = (entry: DamageEntry): RatioFactor[] => {
    const hits = entry.hits || 1
    const parts = entry.ratioParts ?? []
    if (parts.length === 0) {
        return [{ label: '技能单段', weight: entry.ratioValue, segmentRatio: entry.ratioValue / hits, kind: 'skill' }]
    }
    const single = parts.length === 1
    return parts.map((part, i) => {
        const flat = part.flatValue !== undefined
        return {
            label: flat ? `固定值成分 ${i + 1}` : single ? '技能单段' : `技能成分 ${i + 1}`,
            ...(part.mult && part.mult > 1 ? { note: `×${part.mult}` } : {}),
            weight: flat ? part.flatValue! * hits : part.ratioNum * (part.mult ?? 1) * hits,
            segmentRatio: flat ? part.flatValue! : part.ratioNum,
            kind: 'skill' as const
        }
    })
}

/** @desc 追加「额外倍率」因子（buff 提供；权重 = 额外倍率% × 段数，与技能倍率同一量纲） */
export const withExtraRatioFactor = (factors: RatioFactor[], extraRatio: number, hits: number): RatioFactor[] =>
    extraRatio === 0
        ? factors
        : [
              ...factors,
              {
                  label: '额外倍率',
                  weight: extraRatio * hits,
                  segmentRatio: extraRatio,
                  kind: 'buff',
                  note: 'Buff 提供'
              }
          ]
export interface ResolvedBase {
    /** @desc `ResultEntry.baseUnit` 的取值 */
    baseUnit: string
    /** @desc `ResultEntry.baseAtk` 的取值（面板攻击 / 偏谐系数 / 效应基础值） */
    baseAtkField: number
    /** @desc 有效倍率（含额外倍率与段数） */
    effectiveRatio: number
    /** @desc `ResultEntry.ratioNum` 的取值（直伤为原始倍率，其余为有效倍率） */
    reportedRatio: number
    baseValue: number
}

/** @desc 解析基值（`base` 配方是数据，这里只是四个分支的执行体） */
export const resolveBase = (
    def: FormulaDef,
    entry: DamageEntry,
    panel: CharacterPanel,
    ctx: FormulaCtx
): ResolvedBase => {
    const hits = entry.hits || 1
    const extraRatio = panel.zones[RATIO_ZONE] ?? 0

    if (def.base.kind === 'fixed') {
        return {
            baseUnit: '固定',
            baseAtkField: 0,
            effectiveRatio: 1,
            reportedRatio: 1,
            baseValue: entry.ratioValue
        }
    }

    const ratio = entry.ratioUnit === '%' ? entry.ratioValue / 100 : entry.ratioValue
    const effectiveRatio = ratio + (extraRatio / 100) * hits

    if (def.base.kind === 'zone') {
        /** @desc 基值 = 效应系数面板落值（效应结算与效应系数直伤共用，倍率都由条目自带） */
        const coeff = panel.zones[EFFECT_COEFF_ACTION] ?? EFFECT_BASE_VALUE
        const baseValue = coeff * effectiveRatio
        return {
            baseUnit: '效应系数',
            baseAtkField: coeff,
            effectiveRatio,
            reportedRatio: effectiveRatio,
            baseValue: def.base.round ? Math.round(baseValue) : baseValue
        }
    }

    if (def.base.kind === 'targetStat') {
        /**
         * @desc 基值 = 目标侧偏谐系数（处决 / 偏谐系数直伤 / 偏谐响应）。
         *
         * 敌人配置的初值与 Buff 的写入是同一个标量：
         * - 内核路径把两者都写进 `target.scalars.coefficient`；
         * - 引擎路径（`buildTargetPanel`）把 Buff 增量留在 `target.zones.enemyCoeff`。
         * 两处相加即同一口径，且任一路径下另一项为 0。
         */
        const coeff = (ctx.target.scalars.coefficient ?? 0) + (ctx.target.zones.enemyCoeff ?? 0)
        return {
            baseUnit: '偏谐系数',
            baseAtkField: coeff,
            effectiveRatio,
            reportedRatio: effectiveRatio,
            baseValue: coeff * effectiveRatio
        }
    }

    // panelStat：基值类型决定取三维里的哪一项（映射见 `registry/formulas.ts` 的 `PANEL_BASE_TYPES`）
    const mapped = PANEL_BASE_TYPES[entry.damageBaseType] ?? PANEL_BASE_TYPES[PANEL_BASE_DEFAULT]
    return {
        baseUnit: mapped.unit,
        baseAtkField: panel.base.atk,
        effectiveRatio,
        reportedRatio: ratio,
        baseValue: (panel.total[mapped.dim] ?? 0) * effectiveRatio
    }
}

export function makeStubEntry(entry: DamageEntry): ResultEntry {
    return {
        id: entry.id,
        character: entry.character ?? '',
        hitName: entry.hitName,
        skillType: entry.skillType ?? '',
        displayName: entry.displayName,
        element: entry.damageElement,
        formula: formulaOf(entry) as ResultEntry['formula'],
        panel: { base: { atk: 0, hp: 0, def: 0 }, total: { atk: 0, hp: 0, def: 0 }, zones: {} },
        ratioNum: entry.ratioUnit === '%' ? entry.ratioValue / 100 : entry.ratioValue,
        hits: entry.hits,
        sourceTimelineBlockId: entry.sourceTimelineBlockId,
        baseValue: 0,
        baseUnit: '固定',
        totalMultiplier: 0,
        baseAtk: 0,
        totalAtk: 0,
        atkPctSum: 0,
        atkFlatSum: 0,
        baseHp: 0,
        totalHp: 0,
        hpPctSum: 0,
        hpFlatSum: 0,
        baseDef: 0,
        totalDef: 0,
        defPctSum: 0,
        defFlatSum: 0,
        totalTuneBreakBoost: 0,
        dmgBonus: 0,
        deepen: 0,
        critRate: 0,
        critDmg: 0,
        defMulti: 0,
        resMulti: 0,
        finalDmg: 0,
        finalTuneStrainMulti: 0,
        finalTuneBreakZone: 0,
        finalUnisonMulti: 0,
        customMult: 1,
        extraRatio: 0,
        vulnerability: 0,
        rawPerHit: 0,
        expectedPerHit: 0,
        totalDamage: 0,
        totalDamageRaw: 0,
        nonCritPerHit: 0,
        critPerHit: 0,
        canCrit: false,
        multiplierZones: [],
        damageTypes: [],
        ratioFactors: []
    }
}

export const entryResultKeyOf = (
    entry: DamageEntry,
    damageEntryBuffSetIds: Record<string, readonly string[]> = {},
    damageEntryDamageTypes: Record<string, readonly string[]> = {}
): string =>
    [
        entry.character ?? '',
        entry.skillType ?? '',
        entry.hitName,
        entry.displayName,
        entry.formula,
        entry.ratioUnit,
        String(entry.ratioValue),
        String(entry.hits),
        entry.damageBaseType,
        entry.damageElement,
        JSON.stringify(entry.ratioParts ?? []),
        (damageEntryBuffSetIds[entry.id] ?? []).join(','),
        (entry.damageTypes ?? damageEntryDamageTypes[entry.id] ?? []).join(',')
    ].join('\u0000')

/** @desc 复用已算好的结果：只换身份字段（其余字段由内容键保证一致） */
export const withEntryIdentity = (source: ResultEntry, entry: DamageEntry): ResultEntry => ({
    ...source,
    id: entry.id,
    displayName: entry.displayName,
    sourceTimelineBlockId: entry.sourceTimelineBlockId
})
