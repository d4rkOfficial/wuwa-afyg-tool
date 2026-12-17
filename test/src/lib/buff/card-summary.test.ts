// Buff 卡片摘要：展示内部作用与条件（作用域、Buff 规则、乘区条件）
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { summarizeBuffCard } from '$lib/buff/card-summary'
import type { BuffConf } from '$lib/calc/calculation.types'

const team = ['安娜', '守岸人', '锁暝']

test('卡片摘要包含乘区作用、作用域与规则条件', () => {
    const buff: BuffConf = {
        id: 'b1',
        name: '安娜-熔山裂谷',
        zones: [{ zoneId: 'bonusDmg', value: 30, condition: { elements: ['热熔'] } }],
        scope: [0],
        rules: [{ kind: 'chain', charIdx: 0, min: 0 }]
    }
    const summary = summarizeBuffCard(buff, team)
    assert.match(summary.effect, /增伤.*30%/)
    assert.match(summary.condition, /安娜/)
    assert.match(summary.condition, /本体/)
    assert.match(summary.condition, /热熔/)
})

test('通用作用域与引用乘区摘要', () => {
    const buff: BuffConf = {
        id: 'b2',
        name: '引用测试',
        zones: [
            {
                zoneId: 'atkPct',
                value: 0,
                ref: { characterIdx: 1, zoneId: 'atkBase', threshold: 0, pct: 1 }
            }
        ],
        scope: 'all'
    }
    const summary = summarizeBuffCard(buff, team)
    assert.match(summary.effect, /引用/)
    assert.match(summary.condition, /通用/)
})

test('无乘区与无条件时给出稳定摘要，超过三项截断', () => {
    const empty = summarizeBuffCard({ id: 'b3', name: '空', zones: [], scope: [] }, team)
    assert.equal(empty.effect, '无乘区效果')
    assert.match(empty.condition, /仅效应/)
    const many = summarizeBuffCard(
        {
            id: 'b4',
            name: '多区',
            zones: [
                { zoneId: 'atkPct', value: 1 },
                { zoneId: 'hpPct', value: 2 },
                { zoneId: 'defPct', value: 3 },
                { zoneId: 'critRate', value: 4 }
            ],
            scope: [0, 1, 2]
        },
        team
    )
    assert.match(many.effect, /等 4 项/)
    assert.match(many.condition, /全队/)
})
