// 倍率串解析：系数类单位（偏谐系数 / 效应系数）必须原样保留为基础类型，其余百分比默认攻击。

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { parseValueString } from '$lib/utils/parse-value-string'

describe('parseValueString', () => {
    it('系数类单位成为基础类型', () => {
        assert.deepEqual(parseValueString('911.83%偏谐系数'), [
            { ratioNum: 911.83, baseType: '偏谐系数', implicitSuffix: false, mult: undefined }
        ])
        assert.deepEqual(parseValueString('120%效应系数'), [
            { ratioNum: 120, baseType: '效应系数', implicitSuffix: false, mult: undefined }
        ])
    })

    it('省略单位按攻击；生命 / 防御照旧', () => {
        assert.deepEqual(parseValueString('60%'), [
            { ratioNum: 60, baseType: '攻击', implicitSuffix: true, mult: undefined }
        ])
        assert.equal(parseValueString('12%生命')[0]!.baseType, '生命')
        assert.equal(parseValueString('8%防御')[0]!.baseType, '防御')
    })

    it('多段混合与固定值各自成段', () => {
        const parts = parseValueString('100%效应系数+200')
        assert.deepEqual(
            parts.map((part) => part.baseType),
            ['效应系数', '固定']
        )
        assert.equal(parts[1]!.flatValue, 200)
    })
})
