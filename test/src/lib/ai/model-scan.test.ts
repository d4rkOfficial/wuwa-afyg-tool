// 扫描模型列表解析单测：兼容常见 /models 响应形状并去重
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseModelIds } from '$lib/ai/model-scan'

test('parseModelIds：支持 OpenAI data、models 与纯数组形状', () => {
    assert.deepEqual(parseModelIds({ data: [{ id: 'a' }, { id: 'b' }] }), ['a', 'b'])
    assert.deepEqual(parseModelIds({ models: [{ name: 'm1' }, { model: 'm2' }] }), ['m1', 'm2'])
    assert.deepEqual(parseModelIds(['x', 'y']), ['x', 'y'])
    assert.deepEqual(parseModelIds(null), [])
    assert.deepEqual(parseModelIds({ data: [{}, { id: '' }] }), [])
})

test('parseModelIds：去空白、去重、保序', () => {
    assert.deepEqual(parseModelIds({ data: [{ id: ' a ' }, { id: 'a' }, { id: 'b' }, { name: 'b' }] }), ['a', 'b'])
})
