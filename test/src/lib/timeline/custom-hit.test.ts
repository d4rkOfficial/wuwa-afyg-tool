// 自定义倍率串的单一格式化口径（界面与 AI 工具共用）
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { customHitRatio, customHitRatioBase } from '$lib/timeline/custom-hit'

const hit = (patch: Partial<Parameters<typeof customHitRatio>[0]> = {}) => ({
    flatValue: 0,
    pctValue: 0,
    pctUnit: '攻击%',
    hits: 1,
    ...patch
})

test('customHitRatio：固定值 / 百分比逐项拼接', () => {
    assert.equal(customHitRatio(hit({ flatValue: 100 })), '100')
    assert.equal(customHitRatio(hit({ pctValue: 12.5 })), '12.5%')
    assert.equal(customHitRatio(hit({ flatValue: 100, pctValue: 20 })), '100+20%')
})

test('customHitRatio：百分比单位与段数后缀', () => {
    assert.equal(customHitRatio(hit({ pctValue: 10, pctUnit: '生命%' })), '10%生命')
    assert.equal(customHitRatio(hit({ pctValue: 10, pctUnit: '防御%' })), '10%防御')
    assert.equal(customHitRatio(hit({ pctValue: 10, pctUnit: '偏谐系数' })), '10%偏谐系数')
    assert.equal(customHitRatio(hit({ pctValue: 120, pctUnit: '效应系数' })), '120%效应系数')
    assert.equal(customHitRatio(hit({ flatValue: 50, hits: 3 })), '50*3')
    assert.equal(customHitRatio(hit({ pctValue: 10, hits: 2 })), '10%*2')
})

test('customHitRatio：固定值或百分比为 0 时保留另一项', () => {
    assert.equal(customHitRatio(hit({ flatValue: 0, pctValue: 25 })), '25%')
    assert.equal(customHitRatio(hit({ flatValue: 200, pctValue: 0 })), '200')
})

test('customHitRatio：零值条目渲染为可解析的 0%（不吞掉倍率条目）', () => {
    assert.equal(customHitRatio(hit()), '0%')
    assert.equal(customHitRatio(hit({ pctUnit: '生命%' })), '0%生命')
    assert.equal(customHitRatio(hit({ flatValue: -1, pctValue: 0 })), '0%')
})

test('customHitRatioBase：不带段数后缀（段数由 SkillHit.hits 单独携带）', () => {
    assert.equal(customHitRatioBase(hit({ flatValue: 50, hits: 3 })), '50')
    assert.equal(customHitRatioBase(hit({ pctValue: 10, hits: 2 })), '10%')
    assert.equal(customHitRatioBase(hit({ flatValue: 50, pctValue: 10 })), '50+10%')
    assert.equal(customHitRatioBase(hit()), '0%')
})

test('customHitRatio：复合 parts 优先于旧字段，支持混合固定值与多种百分比单位', () => {
    const composite = hit({
        flatValue: 999,
        pctValue: 888,
        parts: [
            { kind: 'flat', value: 100 },
            { kind: 'pct', value: 20, unit: '攻击%' },
            { kind: 'pct', value: 15, unit: '生命%' }
        ]
    })
    assert.equal(customHitRatio(composite), '100+20%+15%生命')
    assert.equal(customHitRatioBase(composite), '100+20%+15%生命')
})
