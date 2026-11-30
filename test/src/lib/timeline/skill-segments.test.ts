// 技能倍率串逐段解析：系数类单位（偏谐系数 / 效应系数）不再是「攻击%」。

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { parseRatioHits } from '$lib/timeline/skill-segments'

describe('parseRatioHits', () => {
    it('系数类单位原样保留', () => {
        assert.deepEqual(parseRatioHits('911.83%偏谐系数'), [{ value: 911.83, unit: '偏谐系数', kind: '%' }])
        assert.deepEqual(parseRatioHits('120%效应系数'), [{ value: 120, unit: '效应系数', kind: '%' }])
    })

    it('普通百分比补 % 后缀，生命 / 防御照旧', () => {
        assert.deepEqual(parseRatioHits('60%'), [{ value: 60, unit: '攻击%', kind: '%' }])
        assert.deepEqual(parseRatioHits('12%生命'), [{ value: 12, unit: '生命%', kind: '%' }])
    })

    it('固定值与 *N 展开', () => {
        assert.deepEqual(parseRatioHits('100'), [{ value: 100, unit: '', kind: 'fixed' }])
        assert.deepEqual(parseRatioHits('10%效应系数*2'), [
            { value: 10, unit: '效应系数', kind: '%' },
            { value: 10, unit: '效应系数', kind: '%' }
        ])
    })
})
