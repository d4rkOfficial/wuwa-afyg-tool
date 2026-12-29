/**
 * @desc **作用表**：鸣潮 1.0 的基础作用和后续版本新增的作用。
 *
 * 内核只认形状；展示文案、分组与展示形态在 `knowledge/display`。
 */
import type { BuffActionDef } from '$coconut-core'
import { PROFILE_COEFFICIENT } from './profiles'

export const ACTIONS_1_0 = [
    { id: 'atkBase', side: 'character', combine: 'sum', panel: { base: 'atk' }, overridable: true, init: 0 },
    { id: 'hpBase', side: 'character', combine: 'sum', panel: { base: 'hp' }, overridable: true, init: 0 },
    { id: 'defBase', side: 'character', combine: 'sum', panel: { base: 'def' }, overridable: true, init: 0 },
    { id: 'charLevel', side: 'character', combine: 'sum', overridable: true, init: 0 },
    {
        id: 'atkFlat',
        side: 'character',
        combine: 'sum',
        panel: { flat: 'atk', total: 'atk' },
        overridable: true,
        init: 0
    },
    {
        id: 'hpFlat',
        side: 'character',
        combine: 'sum',
        panel: { flat: 'hp', total: 'hp' },
        overridable: true,
        init: 0
    },
    {
        id: 'defFlat',
        side: 'character',
        combine: 'sum',
        panel: { flat: 'def', total: 'def' },
        overridable: true,
        init: 0
    },
    { id: 'atkPct', side: 'character', combine: 'sum', panel: { pct: 'atk' }, overridable: false, init: 0 },
    { id: 'hpPct', side: 'character', combine: 'sum', panel: { pct: 'hp' }, overridable: false, init: 0 },
    { id: 'defPct', side: 'character', combine: 'sum', panel: { pct: 'def' }, overridable: false, init: 0 },
    { id: 'recharge', side: 'character', combine: 'sum', overridable: true, init: 100 },
    { id: 'offTuneBuildupRate', side: 'character', combine: 'sum', overridable: true, init: 100 },
    {
        id: 'critRate',
        side: 'character',
        combine: 'sum',
        overridable: true,
        init: 5,
        initByProfile: { [PROFILE_COEFFICIENT]: 0 }
    },
    {
        id: 'critDmg',
        side: 'character',
        combine: 'sum',
        overridable: true,
        init: 150,
        initByProfile: { [PROFILE_COEFFICIENT]: 100 }
    },
    { id: 'bonusDmg', side: 'character', combine: 'sum', overridable: true, init: 0 },
    { id: 'deepenDmg', side: 'character', combine: 'sum', overridable: true, init: 0 },
    { id: 'dmgTakenInc', side: 'character', combine: 'sum', overridable: true, init: 0 },
    { id: 'finalDmg', side: 'character', combine: 'sum', overridable: true, init: 0 },
    { id: 'specialFinal1', side: 'character', combine: 'sum', overridable: true, init: 0 },
    { id: 'specialFinal2', side: 'character', combine: 'multiply', overridable: true, init: 1 },
    { id: 'extraRatio', side: 'character', combine: 'sum', overridable: false, init: 0 },
    { id: 'defDown', side: 'character', combine: 'sum', overridable: true, init: 0 },
    { id: 'resDown', side: 'character', combine: 'sum', overridable: true, init: 0 },
    { id: 'resPen', side: 'character', combine: 'sum', overridable: true, init: 0 },
    { id: 'defPen', side: 'character', combine: 'sum', overridable: true, init: 0 },
    { id: 'dmgRedPen', side: 'character', combine: 'sum', overridable: true, init: 0 },
    {
        id: 'enemyDmgReduction',
        side: 'target',
        combine: 'sum',
        overridable: true,
        init: 0,
        targetField: 'dmgReduction'
    },
    {
        id: 'enemyDefense',
        side: 'target',
        combine: 'sum',
        overridable: true,
        init: 0,
        targetField: 'defense'
    },
    {
        id: 'enemyType',
        side: 'target',
        combine: 'sum',
        overridable: true,
        init: 0,
        targetField: 'type'
    },
    {
        id: 'resistance',
        side: 'target',
        combine: 'sum',
        overridable: true,
        init: 0,
        targetField: 'resistance'
    }
] as const satisfies readonly BuffActionDef[]

/** @desc 鸣潮 3.0 处决：谐度破坏增幅 */
export const TUNE_BREAK_BOOST = {
    id: 'tuneBreakBoost',
    side: 'character',
    combine: 'sum',
    overridable: true,
    init: 0
} as const satisfies BuffActionDef

/** @desc 鸣潮 3.0 处决：偏谐系数（目标侧标量） */
export const ENEMY_COEFF = {
    id: 'enemyCoeff',
    side: 'target',
    combine: 'sum',
    overridable: true,
    init: 0,
    targetField: 'coefficient'
} as const satisfies BuffActionDef

/** @desc 鸣潮 2.0 效应：效应系数（效应结算的基值） */
export const EFFECT_COEFF = {
    id: 'effectCoeff',
    side: 'character',
    combine: 'sum',
    overridable: true,
    init: 0
} as const satisfies BuffActionDef

/** @desc 鸣潮 3.0 集谐区：集谐干涉层数（目标侧，全队共用一份） */
export const TUNE_STRAIN_LAYER = {
    id: 'tuneStrainLayer',
    side: 'target',
    combine: 'sum',
    overridable: true,
    init: 0
} as const satisfies BuffActionDef

/** @desc 鸣潮 3.7 同奏区：同奏增益层数 */
export const UNISON_BOON_LAYER = {
    id: 'unisonBoonLayer',
    side: 'character',
    combine: 'sum',
    overridable: true,
    init: 0
} as const satisfies BuffActionDef

/** @desc 全部作用 id（各版本并集） */
export type CalcActionId =
    | (typeof ACTIONS_1_0)[number]['id']
    | (typeof TUNE_BREAK_BOOST)['id']
    | (typeof ENEMY_COEFF)['id']
    | (typeof EFFECT_COEFF)['id']
    | (typeof TUNE_STRAIN_LAYER)['id']
    | (typeof UNISON_BOON_LAYER)['id']
