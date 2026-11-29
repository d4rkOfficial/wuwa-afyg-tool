import assert from 'node:assert/strict'
import { it } from 'node:test'
import fc from 'fast-check'
import {
    buildProviderHeaders,
    createOpenCodeSessionId,
    isOpenCodeBaseUrl,
    normalizeOpenCodeSessionId,
    OPENCODE_SESSION_HEADER
} from '$lib/ai/provider-headers'

it('OpenCode 请求头仅适用于 HTTP(S) 的 OpenCode 主域名和子域名', () => {
    for (const url of [
        'https://opencode.ai/zen/v1',
        'https://opencode.ai/zen/go/v1',
        'http://API.OpenCode.AI.:8080/zen/v1'
    ]) {
        assert.equal(isOpenCodeBaseUrl(url), true, url)
        assert.deepEqual(buildProviderHeaders(url, { sessionId: 'ses_abc:123', includeUserAgent: true }), {
            'x-opencode-session': 'ses_abc:123',
            'User-Agent': 'wuwa-afyg-tool/0.0.1'
        })
    }

    for (const url of [
        'https://notopencode.ai/zen/v1',
        'https://opencode.ai.example.com/zen/v1',
        'https://example.com/opencode.ai',
        'https://opencode.ai@example.com',
        'ftp://opencode.ai',
        'opencode.ai',
        ''
    ]) {
        assert.equal(isOpenCodeBaseUrl(url), false, url)
        assert.deepEqual(buildProviderHeaders(url, { sessionId: 'ses_abc', includeUserAgent: true }), {})
    }
})

it('合法会话编号写入 HTTP 请求头，脏输入回退为合法的新编号', (t) => {
    const allowed = fc.constantFrom(...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789._:-')
    const valid = fc.string({ unit: allowed, minLength: 1, maxLength: 128 })
    const invalid = fc.oneof(
        fc.constantFrom('', ' ', '\ufeff', '\r\n', null, undefined, 0, {}, ['ses_123'], 'x'.repeat(129)),
        fc
            .tuple(valid, fc.constantFrom('\ufeff', '\r\n', '\n', '\r', '\t', '\0', ' ', '中文', '🙂', '#'))
            .map(([id, suffix]) => id + suffix)
    )
    const url = 'https://opencode.ai/zen/v1'
    const seed = 20261130
    const numRuns = 300
    let samples = 0
    fc.assert(
        fc.property(valid, invalid, (id, invalidId) => {
            samples += 1
            assert.equal(normalizeOpenCodeSessionId(id), id)
            assert.equal(new Headers(buildProviderHeaders(url, { sessionId: id })).get(OPENCODE_SESSION_HEADER), id)
            assert.equal(normalizeOpenCodeSessionId(invalidId), undefined)
            const fallback = new Headers(buildProviderHeaders(url, { sessionId: invalidId as string })).get(
                OPENCODE_SESSION_HEADER
            )
            assert.match(fallback ?? '', /^ses_[A-Za-z0-9._:-]{1,124}$/)
        }),
        {
            seed,
            numRuns,
            examples: [
                ['A', null],
                ['Z'.repeat(128), 'Z'.repeat(129)],
                ['ses_ok', 'ses_ok\r\nUser-Agent: extra']
            ]
        }
    )
    t.diagnostic(`fast-check seed=${seed} samples=${samples} examples=3`)
})

it('UUID API 抛错时使用随机字节', (t) => {
    t.mock.method(globalThis.crypto, 'randomUUID', () => {
        throw new Error('UUID API 不可用')
    })
    assert.match(createOpenCodeSessionId(), /^ses_[0-9a-f]{32}$/)
})

it('没有 Crypto API 时，同一毫秒生成的会话编号仍各不相同', (t) => {
    t.mock.getter(globalThis, 'crypto', () => undefined)
    t.mock.method(Date, 'now', () => 1764460800000)
    const first = createOpenCodeSessionId()
    const second = createOpenCodeSessionId()
    assert.match(first, /^ses_[A-Za-z0-9._:-]{1,124}$/)
    assert.match(second, /^ses_[A-Za-z0-9._:-]{1,124}$/)
    assert.notEqual(first, second)
})
