// 效应系数直伤（`effectHit`）回归：
// 命中行倍率带 `效应系数` 单位时，基值是**效应系数面板落值**（效应基础值 + Buff 写入），
// 与效应结算同为系数基类（不吃增伤区、双暴基准 0%/100%），但倍率来自命中行而不是效应层数表。

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { buildDamageEntriesFromTimeline } from '$lib/project/calculation.store.svelte'
import { computeAll } from '$lib/calc/compute'
import { computeAllViaCore } from '$lib/calc/compute-facade'
import { EFFECT_BASE_VALUE } from '$lib/consts/effect-data'
import type { ComputeRequest } from '$lib/calc/request.types'
import type { BuffInstance } from '$lib/calc/calculation.types'
import type { ConfigState, EchoSlotConfig } from '$lib/calc/config.types'
import type { DamageBlock, TimelineData } from '$lib/calc/timeline.types'
import type { CharacterInfo, WeaponInfo } from '$lib/api/types'
import type { CharSlot } from '$lib/types/project'

const CHAR = '甲'
const WEAPON = '武器W'

const HIT: DamageBlock['skillHits'][number] = {
    character: CHAR,
    skillType: '共鸣技能',
    hitName: '效应系数伤害',
    ratio: '120%效应系数',
    hits: 1,
    element: '衍射'
}

const blockOf = (hits: DamageBlock['skillHits'], extra: DamageBlock['nonDirectEntries'] = []): DamageBlock => ({
    id: 'd1',
    trackIndex: 0,
    sourceType: 'op',
    sourceId: 'op-d1',
    skillHits: hits,
    nonDirectEntries: extra
})

const timelineOf = (hits: DamageBlock['skillHits'], extra: DamageBlock['nonDirectEntries'] = []): TimelineData => ({
    refLines: [],
    opBlocks: [],
    damageBlocks: [blockOf(hits, extra)]
})

const slot = (character: string | null, weapon: string | null): CharSlot =>
    ({ character, weapon, triggerSets: [], echoes: [], chain: 0 }) as unknown as CharSlot

const team = [slot(CHAR, WEAPON), slot(null, null), slot(null, null)] as unknown as [CharSlot, CharSlot, CharSlot]

const charInfo: Record<string, CharacterInfo> = {
    [CHAR]: {
        rarity: 5,
        element: '衍射',
        weaponType: '长刃',
        tags: [],
        lv90BaseStats: { hp: 12000, atk: 1013, def: 600, tuneBreakBoost: 0 },
        skills: [],
        statNodes: [],
        chains: []
    }
}

const weaponInfo: Record<string, WeaponInfo> = {
    [WEAPON]: {
        rarity: 5,
        type: '长刃',
        lv90BaseAtk: 600,
        substat: { name: '攻击%', value: '12' },
        effect: { name: '', desc: '' }
    }
}

const EMPTY_ECHOES: EchoSlotConfig[] = []
const config = {
    characters: [{ echoes: EMPTY_ECHOES }, { echoes: EMPTY_ECHOES }, { echoes: EMPTY_ECHOES }],
    enemy: {
        type: 'BOSS',
        level: 90,
        defense: 1000,
        resistances: { 物理: 10, 冷凝: 10, 热熔: 10, 导电: 10, 气动: 10, 衍射: 10, 湮灭: 10 },
        dmgReduction: 0
    }
} as unknown as ConfigState

const entries = buildDamageEntriesFromTimeline(timelineOf([HIT]), team)

const requestOf = (buffs: BuffInstance[]): ComputeRequest => ({
    entries,
    buffs,
    bindings: Object.fromEntries(entries.map((entry) => [entry.id, buffs.map((buff) => buff.id)])),
    damageTypes: {},
    config,
    team,
    charInfo,
    weaponInfo
})

const atkBuff: BuffInstance = { id: 'atk', name: '攻击 +50%', zones: [{ zoneId: 'atkPct', value: 50 }], scope: 'all' }
const bonusBuff: BuffInstance = {
    id: 'bonus',
    name: '增伤 +30%',
    zones: [{ zoneId: 'bonusDmg', value: 30 }],
    scope: 'all'
}
const coeffBuff: BuffInstance = {
    id: 'coeff',
    name: '效应系数 +1000',
    zones: [{ zoneId: 'effectCoeff', value: 1000 }],
    scope: 'all'
}

const facadeOf = (buffs: BuffInstance[]) => computeAllViaCore(requestOf(buffs))[0]!

describe('命中行的效应系数段走效应系数直伤公式', () => {
    it('倍率串带 `效应系数` 时公式为 effectHit，基值类型为效应系数', () => {
        assert.equal(entries.length, 1)
        assert.equal(entries[0]!.formula, 'effectHit')
        assert.equal(entries[0]!.damageBaseType, '效应系数')
        assert.equal(entries[0]!.ratioValue, 120)
    })

    it('基值 = 效应系数（效应基础值）× 倍率，不是角色面板攻击', () => {
        const result = facadeOf([])
        assert.equal(result.baseValue, Math.round(EFFECT_BASE_VALUE * 1.2))
        assert.equal(result.baseAtk, EFFECT_BASE_VALUE)
        assert.notEqual(result.baseAtk, charInfo[CHAR]!.lv90BaseStats.atk)
    })

    it('攻击 / 增伤 Buff 不影响该条目，效应系数 Buff 抬高基值', () => {
        const plain = facadeOf([]).totalDamage
        assert.equal(facadeOf([atkBuff]).totalDamage, plain, '系数基类不吃面板攻击')
        assert.equal(facadeOf([bonusBuff]).totalDamage, plain, '系数基类不吃增伤区')
        const boosted = facadeOf([coeffBuff])
        assert.equal(boosted.baseAtk, EFFECT_BASE_VALUE + 1000, '效应系数写入计入基值')
        assert.ok(boosted.totalDamage > plain)
        assert.ok(Math.abs(boosted.totalDamage - (plain * (EFFECT_BASE_VALUE + 1000)) / EFFECT_BASE_VALUE) <= 1)
    })

    it('引擎与内核两条路径结果一致', () => {
        const [core] = computeAllViaCore(requestOf([coeffBuff]))
        const [engine] = computeAll(
            [...entries],
            [coeffBuff],
            { [entries[0]!.id]: [coeffBuff.id] },
            {},
            config,
            [...team],
            { ...charInfo },
            { ...weaponInfo }
        )
        assert.equal(core!.baseValue, engine!.baseValue)
        assert.equal(core!.totalDamage, engine!.totalDamage)
    })

    it('效应结算公式不受影响（层数倍率仍来自效应表）', () => {
        const settled = buildDamageEntriesFromTimeline(
            timelineOf([], [{ name: '光噪效应', category: '效应', layers: 10, hits: 1 }]),
            team
        )
        assert.equal(settled[0]!.formula, 'effect')
        assert.equal(settled[0]!.damageBaseType, '效应系数')
        const [result] = computeAllViaCore({ ...requestOf([]), entries: settled })
        assert.ok(result!.totalDamage > 0)
    })
})
