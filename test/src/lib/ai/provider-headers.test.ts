// 请求头组装单测：自定义请求头、默认 OpenCode 会话头与 User-Agent
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildRequestHeaders, DEFAULT_OPENCODE_HEADERS, normalizeRequestHeaders } from '$lib/ai/provider-headers'

test('normalizeRequestHeaders：过滤非法头名与换行注入', () => {
    assert.deepEqual(normalizeRequestHeaders({ 'x-a': ' 1\r\n2 ', 'bad header': 'x', '': 'y' }), { 'x-a': '1 2' })
    assert.deepEqual(normalizeRequestHeaders(null), {})
    assert.deepEqual(normalizeRequestHeaders(['x']), {})
})

test('buildRequestHeaders：空值 x-opencode-session 自动补会话编号，自定义头可追加', () => {
    assert.deepEqual(Object.keys(DEFAULT_OPENCODE_HEADERS), ['x-opencode-session'])
    const headers = buildRequestHeaders(
        'https://opencode.ai/zen/go/v1',
        { ...DEFAULT_OPENCODE_HEADERS, 'X-Custom': 'v' },
        { apiKey: 'key', sessionId: 'ses_abc', includeUserAgent: true }
    )
    assert.equal(headers.Authorization, 'Bearer key')
    assert.equal(headers['Content-Type'], 'application/json')
    assert.equal(headers['x-opencode-session'], 'ses_abc')
    assert.equal(headers['X-Custom'], 'v')
    assert.equal(headers['User-Agent'], 'wuwa-afyg-tool/0.0.1')
})

test('buildRequestHeaders：非 OpenCode 不自动补专用头，也不加 User-Agent', () => {
    const headers = buildRequestHeaders('https://api.example.com/v1', {}, { apiKey: 'key', sessionId: 'ses_abc' })
    assert.deepEqual(headers, { 'Content-Type': 'application/json', Authorization: 'Bearer key' })
})
