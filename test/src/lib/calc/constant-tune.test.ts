// 恒谐响应（鸣潮 4.0）：真实伤害、**无视防御**。
//
// 与处决 / 震谐 / 骇破共用同一套基值（目标侧偏谐系数）与大部分乘区，但公式链里**没有防御区**：
// 减防 / 穿防对它不生效，数值应与同倍率的 `tuneBreak` 恰好相差一个防御区乘子。

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { computeAllViaCore } from '$lib/calc/compute-facade'
import { FORMULAS } from '$lib/calc/core-config'
import type { ComputeRequest } from '$lib/calc/request.types'
import type { BuffInstance, DamageEntry } from '$lib/calc/calculation.types'
import type { ConfigState, EchoSlotConfig } from '$lib/calc/config.types'
import type { CharacterInfo, WeaponInfo } from '$lib/api/types'
import type { CharSlot } from '$lib/types/project'

const CHAR = '露西'
const WEAPON = '武器W'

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

/** 同一条恒谐响应，只切换公式：用于对照「有 / 无防御区」的差值 */
const entryOf = (formula: DamageEntry['formula']): DamageEntry => ({
    id: 'e1',
    character: CHAR,
    skillType: '偏谐响应',
    hitName: '恒谐响应',
    displayName: '恒谐响应',
    formula,
    ratioValue: 362.81,
    ratioUnit: '%',
    damageBaseType: '偏谐系数',
    damageElement: '衍射',
    sourceTimelineBlockId: 'db',
    hits: 1
})

const requestOf = (formula: DamageEntry['formula'], buffs: BuffInstance[] = []): ComputeRequest => ({
    entries: [entryOf(formula)],
    buffs,
    bindings: { e1: buffs.map((buff) => buff.id) },
    damageTypes: {},
    config,
    team,
    charInfo,
    weaponInfo
})

const defDownBuff: BuffInstance = {
    id: 'defDown',
    name: '减防 50%',
    zones: [{ zoneId: 'defDown', value: 50 }],
    scope: 'all'
}

const defPenBuff: BuffInstance = {
    id: 'defPen',
    name: '穿防 20%',
    zones: [{ zoneId: 'defPen', value: 20 }],
    scope: 'all'
}

describe('恒谐公式：与处决同源，但没有防御区', () => {
    it('链上包含谐度区 / 抗性区，不包含防御区', () => {
        const chain = FORMULAS.constantTune!.chain.map((handle) => String(handle.id))
        assert.ok(chain.includes('resist'), '恒谐仍吃抗性区')
        assert.ok(chain.includes('tuneBreak'), '恒谐仍吃谐度区')
        assert.equal(chain.includes('defense'), false, '恒谐无视防御：链上不应出现防御区')
        assert.equal(chain.includes('bonus'), false, '系数基类不吃增伤区')
    })

    it('结算明细里没有防御区，defMulti 按恒等乘子 1 上报', () => {
        const [result] = computeAllViaCore(requestOf('constantTune'))
        assert.ok(result)
        assert.equal(
            result!.multiplierZones.some((zone) => zone.id === 'defense'),
            false,
            '防御区不应出现在乘区明细里'
        )
        assert.equal(result!.defMulti, 1)
    })

    it('同倍率下：恒谐 = 处决 / 防御区乘子', () => {
        const [tune] = computeAllViaCore(requestOf('tuneBreak'))
        const [constant] = computeAllViaCore(requestOf('constantTune'))
        assert.ok(tune && constant)
        const expected = tune!.totalDamage / tune!.defMulti
        assert.ok(
            Math.abs(constant!.totalDamage - expected) <= 1,
            `恒谐应等于处决除以防御区乘子：期望 ${expected.toFixed(2)}，实际 ${constant!.totalDamage}`
        )
    })

    it('减防 / 穿防只抬处决，不动恒谐', () => {
        const [tune] = computeAllViaCore(requestOf('tuneBreak'))
        const [tuneDefDown] = computeAllViaCore(requestOf('tuneBreak', [defDownBuff, defPenBuff]))
        const [constant] = computeAllViaCore(requestOf('constantTune'))
        const [constantDefDown] = computeAllViaCore(requestOf('constantTune', [defDownBuff, defPenBuff]))
        assert.ok(tune && tuneDefDown && constant && constantDefDown)
        assert.ok(tuneDefDown!.totalDamage > tune!.totalDamage, '处决应吃减防 / 穿防')
        assert.equal(constantDefDown!.totalDamage, constant!.totalDamage, '恒谐不吃减防 / 穿防')
    })
})
