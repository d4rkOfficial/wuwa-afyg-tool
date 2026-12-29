import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { CoconutCore, partialDerivativeValues, shapleyValues, singleLossValues, type GeneralTable } from '$coconut-core'
import { buildCoconutCoreConfig } from '$lib/calc/core-config'

const tableOf = (table: Partial<GeneralTable>): GeneralTable => ({
    global_buffs: [],
    buffs: [],
    damage_entries: [],
    ...table
})

const core = () => new CoconutCore().init(buildCoconutCoreConfig())

const equipBuffs = [
    { id: 'atkBase', effects: [{ applyTo: 'atkBase', value: '900' }] },
    { id: 'enemy:defense', effects: [{ applyTo: 'enemyDefense', value: '1000' }] },
    { id: 'enemy:type', effects: [{ applyTo: 'enemyType', value: 'BOSS' }] }
]

const traceTable = (buffIds: readonly string[]) =>
    tableOf({
        global_buffs: equipBuffs.map((buff) => buff.id),
        buffs: [
            ...equipBuffs.map((buff) => ({ ...buff, role: 'stat' as const })),
            { id: 'a', effects: [{ applyTo: 'bonusDmg', value: '20' }] },
            { id: 'b', effects: [{ applyTo: 'finalDmg', value: '50' }] }
        ],
        damage_entries: [
            {
                source: 'A',
                damages: [
                    {
                        value: '100%',
                        activated_buffs: [...buffIds],
                        element: '冷凝',
                        formula: 'direct'
                    }
                ]
            }
        ]
    })

const numericValue = (members: readonly number[]) => {
    const has = (index: number) => members.includes(index)
    const value = 100 * (has(0) ? 1.2 : 1) * (has(1) ? 1.5 : 1)
    return { value, other: value + 1 }
}

describe('CoconutCore：Shapley 通用归因', () => {
    it('两个乘法玩家的精确 Shapley 值：A=25、B=55', () => {
        const result = shapleyValues({
            players: 2,
            metrics: ['value', 'other'],
            exactUpTo: 2,
            evaluate: numericValue
        })
        assert.equal(result.mode, 'exact')
        assert.equal(result.values[0]!.value, 25)
        assert.equal(result.values[1]!.value, 55)
        assert.equal(result.values[0]!.other, 25)
        assert.equal(result.values[1]!.other, 55)
    })

    it('空玩家与单玩家边界', () => {
        const empty = shapleyValues({ players: 0, metrics: ['value'], evaluate: numericValue })
        assert.deepEqual(empty.values, [])
        const single = shapleyValues({ players: 1, metrics: ['value'], evaluate: numericValue })
        assert.equal(single.mode, 'exact')
        assert.equal(single.values[0]!.value, 20)
    })

    it('对称玩家得到相同贡献，哑玩家得到 0', () => {
        const result = shapleyValues({
            players: 3,
            metrics: ['value'],
            exactUpTo: 8,
            evaluate: (members) => {
                const has = (i: number) => members.includes(i)
                return { value: 100 * (has(0) ? 1.2 : 1) * (has(1) ? 1.2 : 1) }
            }
        })
        assert.ok(Math.abs(result.values[0]!.value - result.values[1]!.value) < 1e-12)
        assert.equal(result.values[2]!.value, 0)
    })

    it('大玩家数用轨迹抽样，固定种子可复现且总量可加', () => {
        const options = {
            players: 5,
            metrics: ['value'] as const,
            exactUpTo: 2,
            samples: 64,
            seed: 7,
            evaluate: (members: readonly number[]) =>
                members.reduce<{ value: number }>((acc, index) => ({ value: acc.value * (1 + (index + 1) / 20) }), {
                    value: 100
                })
        }
        const first = shapleyValues(options)
        const second = shapleyValues(options)
        assert.equal(first.mode, 'sampled')
        assert.equal(first.samples, 64)
        assert.deepEqual(first.values, second.values)
        assert.ok(first.standardErrors)
        const all = first.values.reduce((sum, value) => sum + value.value, 0)
        const total = options.evaluate([0, 1, 2, 3, 4]).value - options.evaluate([]).value
        assert.ok(Math.abs(all - total) < 1e-9)
    })
})

describe('CoconutCore：单条损失与偏导数归因', () => {
    it('单条损失 = 基线减去移除后的值', () => {
        const result = singleLossValues({
            players: 2,
            metrics: ['value'],
            baseline: { value: 180 },
            evaluateRemoved: (player) => ({ value: player === 0 ? 150 : 120 })
        })
        assert.deepEqual(result, [{ value: 30 }, { value: 60 }])
    })

    it('偏导数按有限差分斜率乘当前词条值', () => {
        const result = partialDerivativeValues({
            players: 2,
            metrics: ['value'],
            baseline: { value: 120 },
            values: [20, 2],
            evaluatePerturbed: (_player, delta) => ({ value: 120 + delta })
        })
        assert.equal(result[0]!.value, 20)
        assert.ok(Math.abs(result[1]!.value - 2) < 1e-12)
    })

    it('偏导数可提供自定义步长', () => {
        const result = partialDerivativeValues({
            players: 1,
            metrics: ['value'],
            baseline: { value: 10 },
            values: [4],
            epsilonOf: () => 2,
            evaluatePerturbed: (_player, delta) => ({ value: 10 + delta })
        })
        assert.equal(result[0]!.value, 4)
    })
})

describe('CoconutCore：trace 的 Shapley 模式', () => {
    it('按 expectedRaw 给出可加的 Buff 贡献，排除 stat Buff', () => {
        const table = traceTable(['a', 'b'])
        const full = core().compute(table).damages[0]!
        const withoutPlayers = core().compute(traceTable([])).damages[0]!
        const result = core().compute(table, { trace: { mode: 'shapley', exactUpTo: 8 } })
        const damage = result.damages[0]!
        const contributions = damage.contributions
        assert.deepEqual(
            contributions.map((item) => item.buffId),
            ['a', 'b']
        )
        for (const contribution of contributions) {
            assert.equal(contribution.mode, 'shapley')
            assert.equal(contribution.samples, undefined)
            assert.equal(contribution.stdErr, undefined)
        }
        const a = contributions.find((item) => item.buffId === 'a')!
        const b = contributions.find((item) => item.buffId === 'b')!
        const base = full.expectedRaw / 1.8
        assert.ok(Math.abs(a.deltaRaw - base * 0.25) < 1e-9)
        assert.ok(Math.abs(b.deltaRaw - base * 0.55) < 1e-9)
        assert.ok(Math.abs(a.deltaRaw + b.deltaRaw - (full.expectedRaw - withoutPlayers.expectedRaw)) < 1e-9)
        assert.equal(a.deltaExpected, Math.round(a.deltaRaw))
        assert.ok(Math.abs(a.share - a.deltaRaw / full.expectedRaw) < 1e-12)
    })

    it('默认 trace 仍为 remove-one LOO，且新增字段保持原有语义', () => {
        const table = traceTable(['a', 'b'])
        const result = core().compute(table, { trace: true })
        const current = result.damages[0]!.contributions
        assert.ok(current.length === 2)
        for (const contribution of current) {
            assert.equal(contribution.mode, 'loo')
            assert.equal(contribution.share, contribution.deltaExpected / result.damages[0]!.expected)
        }
    })
})
