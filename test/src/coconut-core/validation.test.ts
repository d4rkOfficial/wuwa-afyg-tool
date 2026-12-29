// CoconutCore：注册校验、表校验、引用依赖、覆盖与 hits 语义回归。
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import {
    CoconutCore,
    type BuffActionDef,
    type BuffEffect,
    type CharacterPanel,
    type GeneralTable,
    type RefSourceDef,
    type StatRef
} from '$coconut-core'
import { defineFormula } from '$coconut-core/formulas'
import { config as currentConfig, v4_0 } from '$knowledge/core'
import { buildCoconutCoreConfig } from '$lib/calc/core-config'

const baseActions: readonly BuffActionDef[] = [
    { id: 'atkBase', side: 'character', combine: 'sum', panel: { base: 'atk' }, overridable: true, init: 0 },
    {
        id: 'atkFlat',
        side: 'character',
        combine: 'sum',
        panel: { flat: 'atk', total: 'atk' },
        overridable: true,
        init: 0
    },
    { id: 'atkPct', side: 'character', combine: 'sum', panel: { pct: 'atk' }, overridable: false, init: 0 },
    { id: 'critRate', side: 'character', combine: 'sum', overridable: true, init: 5 },
    { id: 'critDmg', side: 'character', combine: 'sum', overridable: true, init: 150 }
]

const statRef = (refStat: string): StatRef => ({
    refStat,
    baseLine: 0,
    sourceUnit: '',
    targetUnit: '',
    lowerLimit: 0,
    Upperlimit: 100000
})

const valueTable = (atk: string, extraEffects: readonly BuffEffect[] = []): GeneralTable => ({
    global_buffs: ['base'],
    buffs: [
        { id: 'base', role: 'stat', effects: [{ applyTo: 'atkBase', value: atk }] },
        ...extraEffects.map((effect, index) => ({ id: `e${index}`, effects: [effect] }))
    ],
    damage_entries: [
        {
            source: 'A',
            damages: [
                {
                    value: '100%',
                    activated_buffs: extraEffects.map((_, index) => `e${index}`),
                    element: 'x',
                    formula: 'direct'
                }
            ]
        }
    ]
})

describe('CoconutCore：配置校验', () => {
    it('公式输入拼错时 init 抛错', () => {
        const bad = defineFormula(
            { id: 'bad', inputs: ['critRate', 'critDamage'] as const },
            ({ critRate, critDamage }) => critRate + critDamage
        )
        assert.throws(
            () =>
                new CoconutCore().init({
                    actions: baseActions,
                    refSources: [],
                    multipliers: [bad],
                    formulas: [{ id: 'direct', base: { kind: 'panelStat' }, chain: [bad], profile: 'panel' }]
                }),
            /unknown input critDamage/
        )
    })

    it('配置包导出 v4_0，当前 config 指向它', () => {
        assert.equal(currentConfig, v4_0)
    })
})

describe('CoconutCore：表校验', () => {
    const core = new CoconutCore().init(buildCoconutCoreConfig())

    it('未登记的作用抛错', () => {
        const table = valueTable('100', [{ applyTo: 'atkPtc', value: '20' }])
        assert.throws(() => core.compute(table), /unknown action: atkPtc/)
    })

    it('未登记的 Buff id 抛错', () => {
        const table: GeneralTable = {
            global_buffs: [],
            buffs: [],
            damage_entries: [
                {
                    source: 'A',
                    damages: [{ value: '100%', activated_buffs: ['nope'], element: 'x', formula: 'direct' }]
                }
            ]
        }
        assert.throws(() => core.compute(table), /unknown buff id: nope/)
    })

    it('未登记的引用来源与引用覆盖写抛错', () => {
        const unknownRef = valueTable('100', [{ applyTo: 'atkFlat', value: statRef('missing') }])
        assert.throws(() => core.compute(unknownRef), /unknown refStat: missing/)

        const overrideRef = valueTable('100', [{ applyTo: 'atkFlat', value: statRef('totalAtk'), write: 'override' }])
        assert.throws(() => core.compute(overrideRef), /StatRef supports only write: add/)
    })
})

describe('CoconutCore：覆盖与面板重算', () => {
    const core = new CoconutCore().init(buildCoconutCoreConfig())

    it('不可覆盖的 atkPct 收到 override 后退化为相加并重算合计', () => {
        const table = valueTable('1000', [{ applyTo: 'atkPct', value: '20', write: 'override' }])
        const damage = core.compute(table).damages[0]!
        assert.equal(damage.panel.zones.atkPct, 20)
        assert.equal(damage.panel.total.atk, 1200)
    })
})

describe('CoconutCore：引用依赖顺序', () => {
    it('后写入的引用读取前面引用的写入结果', () => {
        const actions: readonly BuffActionDef[] = [
            ...baseActions,
            { id: 'x', side: 'character', combine: 'sum', overridable: true, init: 0 },
            { id: 'y', side: 'character', combine: 'sum', overridable: true, init: 0 },
            { id: 'z', side: 'character', combine: 'sum', overridable: true, init: 0 }
        ]
        const refSources: readonly RefSourceDef[] = [
            { id: 'readX', get: (panel: CharacterPanel) => panel.zones.x ?? 0, readDeps: ['x'] },
            { id: 'readY', get: (panel: CharacterPanel) => panel.zones.y ?? 0, readDeps: ['y'] }
        ]
        const core = new CoconutCore().init({
            actions,
            refSources,
            multipliers: [],
            formulas: [{ id: 'direct', base: { kind: 'panelStat' }, chain: [], profile: 'panel' }]
        })
        const table: GeneralTable = {
            global_buffs: [],
            buffs: [
                { id: 'seed', effects: [{ applyTo: 'x', value: '10' }] },
                // 故意把读取 y 的引用放在写入 y 的引用之前，验证依赖排序
                { id: 'late', effects: [{ applyTo: 'z', value: statRef('readY') }] },
                { id: 'early', effects: [{ applyTo: 'y', value: statRef('readX') }] }
            ],
            damage_entries: [
                {
                    source: 'A',
                    damages: [
                        {
                            value: '100%',
                            activated_buffs: ['seed', 'late', 'early'],
                            element: 'x',
                            formula: 'direct'
                        }
                    ]
                }
            ]
        }
        const damage = core.compute(table).damages[0]!
        assert.equal(damage.panel.zones.y, 10)
        assert.equal(damage.panel.zones.z, 10)
    })
})

describe('CoconutCore：hits 语义', () => {
    const core = new CoconutCore().init(buildCoconutCoreConfig())

    const damageOf = (hits: number) =>
        core.compute({
            global_buffs: ['base'],
            buffs: [
                { id: 'base', role: 'stat', effects: [{ applyTo: 'atkBase', value: '1000' }] },
                { id: 'extra', effects: [{ applyTo: 'extraRatio', value: '50' }] }
            ],
            damage_entries: [
                {
                    source: 'A',
                    damages: [
                        {
                            value: '100%',
                            hits,
                            activated_buffs: ['extra'],
                            element: 'x',
                            formula: 'direct'
                        }
                    ]
                }
            ]
        }).damages[0]!
    it('hits 不放大主倍率，只放大 extraRatio', () => {
        assert.equal(damageOf(1).baseValue, 1500)
        assert.equal(damageOf(3).baseValue, 2500)
    })
})
