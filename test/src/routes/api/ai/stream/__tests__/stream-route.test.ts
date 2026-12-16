import assert from 'node:assert/strict'
import { it, type TestContext } from 'node:test'
import { POST } from '$src/routes/api/ai/stream/+server'
import { handleStreamProxyRequest } from '$src/routes/api/ai/stream/stream.utils'

const ZEN = 'https://opencode.ai/zen/v1'
const BODY = { model: 'example', stream: true, messages: [{ role: 'user', content: '测试' }] }
const OUTPUT = 'data: {"choices":[{"delta":{"content":"测试"}}]}\n\ndata: [DONE]\n\n'
const BASE_HEADERS = { authorization: 'Bearer key', 'content-type': 'application/json' }
const OPEN_CODE_HEADERS = { ...BASE_HEADERS, 'user-agent': 'wuwa-afyg-tool/0.0.1' }
const CUSTOM_HEADERS = { 'x-unrelated': 'value' }

const proxyRequest = (baseUrl: string, sessionId?: unknown): Request =>
    new Request('http://localhost/api/ai/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ baseUrl, apiKey: 'key', body: BODY, sessionId, headers: { 'X-Unrelated': 'value' } })
    })

const captureUpstream = (t: TestContext, responses: Response[]): Request[] => {
    const requests: Request[] = []
    t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
        const response = responses[requests.length]
        requests.push(new Request(url, init))
        assert.ok(response, '请求超出上游响应数量')
        return response
    })
    return requests
}

it('代理向 Zen 转发指定编号和应用标识，并返回上游 SSE 正文', async (t) => {
    const requests = captureUpstream(t, [new Response(OUTPUT)])

    const res = await handleStreamProxyRequest(proxyRequest(`${ZEN}/`, 'ses_client'), true)
    assert.equal(res.status, 200)
    assert.equal(res.headers.get('content-type'), 'text/event-stream; charset=utf-8')
    assert.equal(res.headers.get('cache-control'), 'no-store')
    assert.equal(await res.text(), OUTPUT)
    assert.equal(requests.length, 1)
    assert.equal(requests[0].url, `${ZEN}/chat/completions`)
    assert.equal(requests[0].redirect, 'manual')
    assert.deepEqual(Object.fromEntries(requests[0].headers), {
        ...OPEN_CODE_HEADERS,
        ...CUSTOM_HEADERS,
        'x-opencode-session': 'ses_client'
    })
    assert.deepEqual(await requests[0].json(), BODY)
})

it('代理丢弃含换行的编号，两跳 OpenCode 请求共用新编号，跨站时移除专用头', async (t) => {
    const requests = captureUpstream(t, [
        Response.redirect('https://api.opencode.ai/zen/go/v1', 307),
        Response.redirect('https://opencode.ai.example.com/v1', 307),
        Response.redirect('https://opencode.ai/zen/go/v1', 307),
        new Response(OUTPUT)
    ])

    const res = await handleStreamProxyRequest(proxyRequest(ZEN, 'ses_bad\r\nX-Injected: 1'), true)
    assert.equal(res.status, 200)
    assert.equal(await res.text(), OUTPUT)
    assert.equal(requests.length, 4)
    assert.deepEqual(
        requests.map(({ url }) => url),
        [
            `${ZEN}/chat/completions`,
            'https://api.opencode.ai/zen/go/v1/chat/completions',
            'https://opencode.ai.example.com/v1/chat/completions',
            'https://opencode.ai/zen/go/v1/chat/completions'
        ]
    )
    const sessionId = requests[0].headers.get('x-opencode-session')
    assert.match(sessionId ?? '', /^ses_[A-Za-z0-9._:-]{1,124}$/)
    for (const index of [0, 1, 3]) {
        assert.deepEqual(Object.fromEntries(requests[index].headers), {
            ...OPEN_CODE_HEADERS,
            ...CUSTOM_HEADERS,
            'x-opencode-session': sessionId
        })
    }
    assert.deepEqual(Object.fromEntries(requests[2].headers), { ...BASE_HEADERS, ...CUSTOM_HEADERS })
})

it('非 OpenCode 代理只发送原有请求头，并保留上游错误状态与正文', async (t) => {
    const upstreamError = { error: { message: '无效密钥' } }
    const requests = captureUpstream(t, [Response.json(upstreamError, { status: 401 })])

    const res = await POST({ request: proxyRequest('https://1.1.1.1/v1', 'ses_unused') })
    assert.equal(res.status, 401)
    assert.deepEqual(await res.json(), upstreamError)
    assert.equal(requests.length, 1)
    assert.deepEqual(Object.fromEntries(requests[0].headers), { ...BASE_HEADERS, ...CUSTOM_HEADERS })
})

it('生产路由在发起请求前拒绝明文 HTTP 目标', async (t) => {
    const requests = captureUpstream(t, [])

    const res = await POST({ request: proxyRequest('http://opencode.ai/zen/v1') })
    assert.equal(res.status, 400)
    assert.match((await res.json()).message, /仅支持 https/)
    assert.equal(requests.length, 0)
})
