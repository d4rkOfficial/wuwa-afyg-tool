// 拉表可用性门槛回归，两块：
//
// ① 「追加型双暴 buff 不允许勾到处决/响应/效应条目」——
//    引擎口径（`formulaAcceptsRef`）：系数基类条目的双暴是它自己临时的一份，直接写入（追加 / 覆盖）都生效，
//    只有「引用写入」被剔除 —— 所以判断可用性时要看过不过 `formulaAcceptsRef`。
//    拉表的可用性判定（`buffUsableByEntry`，铺开表与下拉表共用）必须同步挡住，否则是「勾得上、数值毫无变化」的假可勾。
//
// ② 「非直伤条目的乘区条件必须带条目上下文」——
//    非直伤条目也要带条目上下文：传空上下文（`{}`）会一律触发 `evaluateCondition` 的「需要条目上下文的子句视为不满足」，
//    把带属性/类型条件的乘区全判成不匹配。实测症状：效应条目上带「导电/效应」条件的加深 buff 挂不上，
//    但引擎其实吃它。此处钉住「拉表条件过滤 == 引擎贡献判定」这条不变式。
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import {
    buildDamageTypesByEntry,
    buffZonesConditionOk,
    buffRelevantForNonDirect,
    buffUsableByEntry,
    cellBlockReasonOf,
    zoneUsableByNonDirect
} from '$lib/components/page/home/calculation/damage-table.utils'
import { buffContributesToEntry } from '$lib/calc/entry-resolution'
import { DEFAULT_CONDITION_PROFILE } from '$knowledge/rules/conditions'
import type { BuffCondition, BuffInstance, BuffRule, BuffZoneValue, DamageEntry } from '$lib/calc/calculation.types'

const effectEntry: DamageEntry = {
    id: 'eff',
    hitName: '光噪效应',
    displayName: '光噪效应3层',
    skillType: '效应结算',
    formula: 'effect',
    ratioValue: 3,
    ratioUnit: '%',
    damageBaseType: '效应系数',
    damageElement: '衍射',
    sourceTimelineBlockId: 'b1',
    hits: 1
}

const tuneEntry: DamageEntry = {
    ...effectEntry,
    id: 'tuneBreak',
    formula: 'tuneBreak',
    skillType: '谐度破坏',
    damageBaseType: '偏谐系数'
}

const directEntry: DamageEntry = {
    ...effectEntry,
    id: 'direct',
    formula: 'direct',
    character: '测试角色',
    skillType: '常态攻击',
    hitName: '常态攻击第1段伤害',
    damageBaseType: '攻击',
    damageElement: '冷凝',
    damageTypes: ['普攻伤害']
}

/** @desc 效应系数直伤：倍率带 `效应系数` 单位的命中行（同一 `effect` 公式，有源角色） */
const effectCoeffEntry: DamageEntry = {
    ...effectEntry,
    id: 'effect-coeff',
    formula: 'effect',
    character: '测试角色',
    skillType: '共鸣技能',
    hitName: '效应系数伤害',
    damageElement: '衍射'
}

const zone = (zoneId: BuffZoneValue['zoneId'], value: number, override = false): BuffZoneValue => ({
    zoneId,
    value,
    ...(override ? { override: true } : {})
})

/** @desc 带乘区级条件的乘区（用户实际场景：加深 + 条件「导电/效应」） */
const condZone = (zoneId: BuffZoneValue['zoneId'], value: number, condition: BuffCondition): BuffZoneValue => ({
    zoneId,
    value,
    condition
})

const buff = (zones: BuffZoneValue[]): BuffInstance => ({ id: 'b1', name: '测试buff', zones, scope: 'all' })

/** @desc 引擎的乘区条件上下文（`computeAllCore` 的 `zoneCtx` 就是这两项）+ 拉表的条件判定，两侧一起比 */
const conditionAgrees = (bs: BuffInstance, entry: DamageEntry): { ui: boolean; engine: boolean } => {
    const damageTypes = buildDamageTypesByEntry([entry], {}, {}, {}).get(entry.id)
    return {
        ui: buffZonesConditionOk(bs, entry, damageTypes, DEFAULT_CONDITION_PROFILE),
        engine: buffContributesToEntry(
            bs,
            { element: entry.damageElement, damageTypes: damageTypes ?? [] },
            DEFAULT_CONDITION_PROFILE,
            -1
        )
    }
}

describe('非直伤条目的可用性门槛：双暴只挡「引用写入」', () => {
    it('效应条目：直接写入的双暴（追加 / 覆盖）都可用', () => {
        assert.equal(buffUsableByEntry(buff([zone('critRate', 20)]), effectEntry), true, '追加暴击率是条目自己的一份')
        assert.equal(buffUsableByEntry(buff([zone('critDmg', 30)]), effectEntry), true, '追加暴击伤害同上')
        assert.equal(buffUsableByEntry(buff([zone('critRate', 100, true)]), effectEntry), true, '覆盖型暴击率可用')
        assert.equal(buffUsableByEntry(buff([zone('critDmg', 200, true)]), effectEntry), true, '覆盖型暴击伤害可用')
    })

    it('处决/响应条目同一口径', () => {
        assert.equal(buffUsableByEntry(buff([zone('critRate', 20)]), tuneEntry), true)
        assert.equal(buffUsableByEntry(buff([zone('critDmg', 20, true)]), tuneEntry), true)
    })

    it('同一 buff 里另有可吃乘区时仍可用（只是双暴那部分不参与）', () => {
        const mixed = buff([zone('critRate', 20), zone('deepenDmg', 15)])
        assert.equal(buffUsableByEntry(mixed, effectEntry), true, '加深是可吃乘区 ⇒ 这个 buff 仍可勾')
    })

    it('覆盖型带引用 ⇒ 按引用处理，仍不可用', () => {
        const refOverride: BuffZoneValue = {
            zoneId: 'critDmg',
            value: 0,
            override: true,
            ref: { characterIdx: 0, zoneId: 'totalAtk', threshold: 2000, pct: 10 }
        }
        assert.equal(zoneUsableByNonDirect(refOverride, effectEntry), false)
    })
})

describe('非直伤条目的可用性门槛：只排除增伤区', () => {
    it('增伤区不可用，其余乘区（加深 / 谐度 / 易伤 / 集谐）都可用', () => {
        assert.equal(buffUsableByEntry(buff([zone('bonusDmg', 20)]), effectEntry), false, '效应不吃增伤区')
        assert.equal(buffUsableByEntry(buff([zone('deepenDmg', 15)]), effectEntry), true, '效应吃加深')
        assert.equal(buffUsableByEntry(buff([zone('dmgTakenInc', 10)]), effectEntry), true, '效应吃易伤')
        assert.equal(buffUsableByEntry(buff([zone('tuneBreakBoost', 10)]), tuneEntry), true, '处决吃谐度增幅')
        assert.equal(buffUsableByEntry(buff([zone('deepenDmg', 15)]), tuneEntry), true, '处决吃加深')
        assert.equal(buffUsableByEntry(buff([zone('tuneStrainLayer', 3)]), tuneEntry), true, '处决吃集谐层数')
        assert.equal(buffUsableByEntry(buff([zone('bonusDmg', 20)]), tuneEntry), false, '处决不吃增伤区')
    })

    it('直伤条目：任何乘区都可用（新规则只针对系数基类条目）', () => {
        assert.equal(buffUsableByEntry(buff([zone('critRate', 20)]), directEntry), true)
        assert.equal(buffUsableByEntry(buff([zone('bonusDmg', 20)]), directEntry), true)
    })

    it('效应系数直伤按系数基类口径：不吃增伤 / 面板攻击，吃效应系数与其余乘区', () => {
        assert.equal(buffUsableByEntry(buff([zone('bonusDmg', 20)]), effectCoeffEntry), false, '不吃增伤区')
        assert.equal(buffUsableByEntry(buff([zone('atkPct', 30)]), effectCoeffEntry), false, '不吃面板攻击')
        assert.equal(buffUsableByEntry(buff([zone('effectCoeff', 100)]), effectCoeffEntry), true, '效应系数写进基值')
        assert.equal(buffUsableByEntry(buff([zone('deepenDmg', 15)]), effectCoeffEntry), true)
    })

    it('`buffRelevantForNonDirect` 与 `buffUsableByEntry` 在非直伤上同口径', () => {
        for (const entry of [effectEntry, tuneEntry, effectCoeffEntry]) {
            for (const zones of [
                [zone('critRate', 20)],
                [zone('critRate', 20, true)],
                [zone('deepenDmg', 15)],
                [zone('bonusDmg', 20)]
            ]) {
                const bs = buff(zones)
                assert.equal(buffUsableByEntry(bs, entry), buffRelevantForNonDirect(bs, entry))
            }
        }
    })
})

describe('非直伤条目也要带条目上下文判乘区条件（含属性/类型条件的 buff 不被误藏）', () => {
    /** @desc 用户实例：武器 1 阶 + 乘区「加深(条件 导电/效应)」的 buff 挂不上电磁效应 */
    const weaponGate: BuffRule[] = [{ kind: 'refinement', charIdx: 0, min: 1 }]
    const conductiveEffectEntry: DamageEntry = {
        ...effectEntry,
        id: 'dianci',
        hitName: '电磁效应',
        damageElement: '导电'
    }

    it('效应条目 + 加深(条件 导电/效应伤害)：可见性判定与引擎一致，均可吃', () => {
        const bs: BuffInstance = {
            ...buff([condZone('deepenDmg', 15, { elements: ['导电'], damageTypes: ['效应伤害'] })]),
            rules: weaponGate
        }
        assert.deepEqual(conditionAgrees(bs, conductiveEffectEntry), { ui: true, engine: true })
        assert.equal(buffUsableByEntry(bs, conductiveEffectEntry), true)
    })

    it('属性/类型对不上时两侧同样都判否（不是把过滤关掉）', () => {
        const wrongElement: BuffInstance = buff([condZone('deepenDmg', 15, { elements: ['热熔'] })])
        assert.deepEqual(conditionAgrees(wrongElement, conductiveEffectEntry), { ui: false, engine: false })
        const wrongType: BuffInstance = buff([condZone('deepenDmg', 15, { damageTypes: ['普攻伤害'] })])
        assert.deepEqual(conditionAgrees(wrongType, conductiveEffectEntry), { ui: false, engine: false })
    })

    it('处决/响应条目：按推断出的伤害类型判（谐度破坏 → 处决）', () => {
        const otherType: BuffInstance = buff([condZone('finalDmg', 8, { damageTypes: ['处决'] })])
        assert.deepEqual(conditionAgrees(otherType, tuneEntry), { ui: true, engine: true })
        const normalAttack: BuffInstance = buff([condZone('finalDmg', 8, { damageTypes: ['普攻伤害'] })])
        assert.deepEqual(conditionAgrees(normalAttack, tuneEntry), { ui: false, engine: false })
    })

    it('`buildDamageTypesByEntry` 必须覆盖非直伤条目（否则条件判定没有上下文）', () => {
        const map = buildDamageTypesByEntry([effectEntry, tuneEntry, directEntry], {}, {}, {})
        assert.deepEqual(map.get('eff'), ['效应伤害'], '效应结算 → 效应伤害')
        assert.deepEqual(map.get('tuneBreak'), ['处决'], '处决 → 推断为「处决」类型')
        assert.deepEqual(map.get('direct'), ['普攻伤害'], '直伤按技能类型兜底')
    })
})

// ────────────────────────── 单元格状态：不可勾的原因（灰色禁止图标） ──────────────────────────

describe('cellBlockReasonOf：不可勾的原因分层', () => {
    const profile = DEFAULT_CONDITION_PROFILE
    const conductiveZone = (): BuffZoneValue => ({
        zoneId: 'bonusDmg',
        value: 10,
        condition: { elements: ['导电'] }
    })

    it('作用域不覆盖 → scope（硬门槛，整列也不保留）', () => {
        const bs: BuffInstance = { ...buff([zone('bonusDmg', 10)]), scope: [1] }
        assert.equal(cellBlockReasonOf(bs, directEntry, 0, ['普攻伤害'], profile), 'scope')
    })

    it('非直伤吃不到该乘区 → zone（硬门槛）', () => {
        assert.equal(cellBlockReasonOf(buff([zone('bonusDmg', 10)]), effectEntry, -1, ['效应伤害'], profile), 'zone')
    })

    it('伤害属性/类型条件对不上 → condition（软条件：列保留、单格灰禁）', () => {
        assert.equal(cellBlockReasonOf(buff([conductiveZone()]), directEntry, 0, ['普攻伤害'], profile), 'condition')
    })

    it('属性对得上 → 可勾（null）', () => {
        const electroEntry: DamageEntry = { ...directEntry, damageElement: '导电' }
        assert.equal(cellBlockReasonOf(buff([conductiveZone()]), electroEntry, 0, ['普攻伤害'], profile), null)
    })
})

// 恒谐响应（4.0）无视防御：公式链上没有防御区，减防、穿防类 Buff 不该出现在它的可勾集合里
// （否则是「勾得上、数值毫无变化」的假可勾）。
describe('恒谐条目：防御区不在公式链上', () => {
    const constantTuneEntry: DamageEntry = {
        ...tuneEntry,
        id: 'constant-tune',
        formula: 'constantTune',
        skillType: '偏谐响应',
        hitName: '恒谐响应',
        displayName: '恒谐响应'
    }

    it('减防 / 穿防不可勾，加深照常可勾', () => {
        assert.equal(buffUsableByEntry(buff([zone('defDown', 50)]), constantTuneEntry), false)
        assert.equal(buffUsableByEntry(buff([zone('defPen', 20)]), constantTuneEntry), false)
        assert.equal(buffUsableByEntry(buff([zone('deepenDmg', 20)]), constantTuneEntry), true)
    })

    it('同一个减防 buff：处决能勾，恒谐不能勾', () => {
        const defDown = buff([zone('defDown', 50)])
        assert.equal(buffUsableByEntry(defDown, tuneEntry), true)
        assert.equal(buffUsableByEntry(defDown, constantTuneEntry), false)
    })
})
