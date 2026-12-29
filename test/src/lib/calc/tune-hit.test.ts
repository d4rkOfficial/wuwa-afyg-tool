// 偏谐系数直伤（处决）的公式归属回归：
// 命中行倍率带 `偏谐系数` 单位时，基值是**目标侧偏谐系数**（处决倍率 × 敌人系数），
// 不是角色面板攻击；因此不吃增伤区 / 攻击 Buff，吃谐度区（谐度破坏增幅）。

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { buildDamageEntriesFromTimeline } from '$lib/project/calculation.store.svelte'
import { computeAllCore } from '$lib/calc/compute-facade'
import { TUNE_COEFF_MAP } from '$knowledge/data/tune'
import { computeAllViaCore } from '$lib/calc/compute-facade'
import type { ComputeRequest } from '$lib/calc/request.types'
import type { BuffInstance } from '$lib/calc/calculation.types'
import type { ConfigState, EchoSlotConfig } from '$lib/calc/config.types'
import type { DamageBlock, TimelineData } from '$lib/calc/timeline.types'
import type { CharacterInfo, WeaponInfo } from '$lib/api/types'
import type { CharSlot } from '$lib/types/project'

const CHAR = '露西'
const WEAPON = '武器W'
/** 游戏内倍率：911.83% 偏谐系数 */
const RATIO = '911.83%偏谐系数'

const HIT: DamageBlock['skillHits'][number] = {
    character: CHAR,
    skillType: '共鸣回路',
    hitName: '运动失能',
    ratio: RATIO,
    hits: 1,
    element: '衍射'
}

const blockOf = (hits: DamageBlock['skillHits']): DamageBlock => ({
    id: 'd1',
    trackIndex: 0,
    sourceType: 'op',
    sourceId: 'op-d1',
    skillHits: hits,
    nonDirectEntries: []
})

const timelineOf = (hits: DamageBlock['skillHits']): TimelineData => ({
    refLines: [],
    opBlocks: [],
    damageBlocks: [blockOf(hits)]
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
const tuneBreakBuff: BuffInstance = {
    id: 'tuneBreak',
    name: '谐度破坏增幅 +50%',
    zones: [{ zoneId: 'tuneBreakBoost', value: 50 }],
    scope: 'all'
}

const totalOf = (buffs: BuffInstance[]): number => computeAllViaCore(requestOf(buffs))[0]!.totalDamage

describe('命中行的偏谐系数段走系数基类公式', () => {
    it('倍率串带 `偏谐系数` 时公式为 tuneBreak，基值类型为偏谐系数', () => {
        assert.equal(entries.length, 1)
        assert.equal(entries[0]!.formula, 'tuneBreak')
        assert.equal(entries[0]!.damageBaseType, '偏谐系数')
        assert.equal(entries[0]!.ratioValue, 911.83)
    })

    it('基值 = 敌人偏谐系数 × 倍率，不是角色面板攻击', () => {
        const [result] = computeAllViaCore(requestOf([]))
        const expected = Math.round(TUNE_COEFF_MAP.BOSS! * 9.1183)
        assert.equal(result!.baseValue, expected)
        assert.equal(Math.round(result!.baseAtk), 10027)
        assert.notEqual(result!.baseAtk, charInfo[CHAR]!.lv90BaseStats.atk)
    })

    it('攻击 Buff 不影响该条目，谐度破坏增幅按谐度区乘进去', () => {
        const plain = totalOf([])
        assert.equal(totalOf([atkBuff]), plain, '系数基类不吃增伤区 / 面板攻击')
        const boosted = totalOf([tuneBreakBuff])
        assert.ok(boosted > plain, '谐度破坏增幅应提高处决伤害')
        assert.ok(Math.abs(boosted - plain * 1.5) <= 1, '谐度区 = 1 + 50%')
    })

    it('引擎与内核两条路径结果一致', () => {
        const [core] = computeAllViaCore(requestOf([tuneBreakBuff]))
        const [engine] = computeAllCore(
            [...entries],
            [tuneBreakBuff],
            { [entries[0]!.id]: [tuneBreakBuff.id] },
            {},
            config,
            [...team],
            { ...charInfo },
            { ...weaponInfo }
        )
        assert.equal(core!.baseValue, engine!.baseValue)
        assert.equal(core!.totalDamage, engine!.totalDamage)
    })
})
