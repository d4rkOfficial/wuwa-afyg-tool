import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { CoconutCore, type Buff, type BuffEffect, type GeneralTable } from '$coconut-core'
import { buildCoconutCoreConfig } from '$lib/calc/core-config'

const core = () => new CoconutCore().init(buildCoconutCoreConfig())

const tableOf = (
    buffs: readonly Buff[],
    damage: {
        activated_buffs: readonly string[]
        slot: number
        slotProfiles: readonly string[]
    }
): GeneralTable => ({
    global_buffs: buffs.filter((buff) => buff.role === 'stat').map((buff) => buff.id),
    buffs,
    damage_entries: [
        {
            source: 'A',
            damages: [
                {
                    value: '100%',
                    element: '冷凝',
                    formula: 'direct',
                    hits: 1,
                    activated_buffs: damage.activated_buffs,
                    slot: damage.slot,
                    slotProfiles: damage.slotProfiles
                }
            ]
        }
    ]
})

const effect = (applyTo: string, value: BuffEffect['value'], slot = 0): BuffEffect => ({ applyTo, value, slot })

describe('CoconutCore：多槽位与动态转模', () => {
    it('引用可读取另一个角色槽位的面板', () => {
        const table = tableOf(
            [
                { id: 'atk0', role: 'stat', effects: [effect('atkBase', '100', 0)] },
                { id: 'atk1', role: 'stat', effects: [effect('atkBase', '200', 1)] },
                {
                    id: 'ref',
                    effects: [
                        {
                            applyTo: 'extraRatio',
                            slot: 0,
                            value: {
                                refStat: 'totalAtk',
                                baseLine: 0,
                                sourceUnit: '',
                                targetUnit: '',
                                sourceSlot: 1,
                                pct: 10
                            }
                        }
                    ]
                }
            ],
            { activated_buffs: ['ref'], slot: 0, slotProfiles: ['panel', 'panel'] }
        )
        assert.equal(core().compute(table).damages[0]!.baseValue, 120)
    })

    it('引用链按 readDeps 排序，后声明的上游先解析', () => {
        const table = tableOf(
            [
                { id: 'atk', role: 'stat', effects: [effect('atkBase', '100', 0)] },
                {
                    id: 'refExtra',
                    effects: [
                        {
                            applyTo: 'extraRatio',
                            slot: 0,
                            value: {
                                refStat: 'totalAtk',
                                baseLine: 0,
                                sourceUnit: '',
                                targetUnit: '',
                                pct: 10
                            }
                        }
                    ]
                },
                {
                    id: 'refFlat',
                    effects: [
                        {
                            applyTo: 'atkFlat',
                            slot: 0,
                            value: {
                                refStat: 'baseAtk',
                                baseLine: 0,
                                sourceUnit: '',
                                targetUnit: '',
                                pct: 50
                            }
                        }
                    ]
                }
            ],
            { activated_buffs: ['refExtra', 'refFlat'], slot: 0, slotProfiles: ['panel'] }
        )
        assert.equal(core().compute(table).damages[0]!.baseValue, 172.5)
    })

    it('自引用环读取进入环前的面板快照', () => {
        const table = tableOf(
            [
                { id: 'atk', role: 'stat', effects: [effect('atkBase', '100', 0)] },
                {
                    id: 'ref',
                    effects: [
                        {
                            applyTo: 'atkFlat',
                            slot: 0,
                            value: {
                                refStat: 'totalAtk',
                                baseLine: 0,
                                sourceUnit: '',
                                targetUnit: '',
                                pct: 10
                            }
                        }
                    ]
                }
            ],
            { activated_buffs: ['ref'], slot: 0, slotProfiles: ['panel'] }
        )
        assert.equal(core().compute(table).damages[0]!.baseValue, 110)
    })

    it('trace 摘除来源 Buff 时会重算引用', () => {
        const buffs: Buff[] = [
            {
                id: 'baseAtk',
                role: 'stat',
                effects: [{ applyTo: 'atkBase', value: '100', slot: 0 }]
            },
            { id: 'baseHp', role: 'stat', effects: [{ applyTo: 'hpBase', value: '10000', slot: 0 }] },
            { id: 'hp', effects: [effect('hpFlat', '1000', 0)] },
            {
                id: 'ref',
                effects: [
                    {
                        applyTo: 'extraRatio',
                        slot: 0,
                        value: {
                            refStat: 'totalHp',
                            baseLine: 0,
                            sourceUnit: '',
                            targetUnit: '',
                            pct: 10
                        }
                    }
                ]
            }
        ]
        const table = tableOf(buffs, { activated_buffs: ['hp', 'ref'], slot: 0, slotProfiles: ['panel'] })
        const full = core().compute(table, { trace: true }).damages[0]!
        const withoutHp = tableOf(buffs, { activated_buffs: ['ref'], slot: 0, slotProfiles: ['panel'] })
        const baseline = core().compute(withoutHp).damages[0]!
        const hp = full.contributions.find((item) => item.buffId === 'hp')!
        assert.ok(hp.deltaRaw > 0, 'hp 对伤害的贡献来自被引用后的集谐倍率变化')
        assert.ok(Math.abs(hp.deltaRaw - (full.expectedRaw - baseline.expectedRaw)) < 1e-9)
    })

    it('离散档位与线性换算字段在 StatRef 上生效', () => {
        const table = tableOf(
            [
                { id: 'atk', role: 'stat', effects: [effect('atkBase', '1000', 0)] },
                {
                    id: 'ref',
                    effects: [
                        {
                            applyTo: 'atkFlat',
                            slot: 0,
                            value: {
                                refStat: 'baseAtk',
                                baseLine: 0,
                                sourceUnit: '',
                                targetUnit: '',
                                discrete: true,
                                divisor: 100,
                                multiplier: 5
                            }
                        }
                    ]
                }
            ],
            { activated_buffs: ['ref'], slot: 0, slotProfiles: ['panel'] }
        )
        const panel = core().compute(table).damages[0]!.panel
        assert.equal(panel.zones.atkFlat, 50)
    })
})
