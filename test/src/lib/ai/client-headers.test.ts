import assert from 'node:assert/strict'
import { it, type TestContext } from 'node:test'
import { chatCompletionStream } from '$lib/ai/client'
import { COMPACTION_INSTRUCTION, summarizeMessages } from '$lib/ai/compaction'
import { addProfile, deleteProfile } from '$lib/ai/config.svelte'
import { runAiTurn } from '$lib/ai/session'
import { beginTurn, finishTurn, getAiSessionId, resetAiSessionState } from '$lib/ai/turn-state.svelte'

const ZEN = 'https://opencode.ai/zen/v1'
const GO = 'https://opencode.ai/zen/go/v1'
const MESSAGES = [{ role: 'user', content: '测试' }] as const
const SUPPLIED_ID = 'ses_shared_fixture'
const SESSION_ID_PATTERN = /^ses_[A-Za-z0-9._:-]{1,124}$/
interface WireBody {
    baseUrl?: string
    apiKey?: string
    sessionId?: string
    body?: { messages: Array<{ role: string; content: string; tool_call_id?: string }> }
}

const toolDelta = (name: string, args: string) => ({
    tool_calls: [{ index: 0, id: 'tool-1', function: { name, arguments: args } }]
})

const captureRequests = (t: TestContext, deltas: Array<Record<string, unknown>> = []) => {
    const requests: Request[] = []
    t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
        const request = new Request(new URL(url, 'http://localhost'), init)
        requests.push(request)
        const delta = deltas[requests.length - 1] ?? { content: '完成' }
        const data = JSON.stringify({ choices: [{ delta }] })
        return new Response(`data: ${data}\n\ndata: [DONE]\n\n`, {
            headers: { 'Content-Type': 'text/event-stream' }
        })
    })
    return requests
}

it('Zen 代理通过 JSON 传会话编号，Go 直连只添加会话请求头', async (t) => {
    const requests = captureRequests(t)
    const proxy = await chatCompletionStream('key', [...MESSAGES], { baseUrl: ZEN, sessionId: 'ses_zen' })
    const direct = await chatCompletionStream('key', [...MESSAGES], {
        baseUrl: GO,
        direct: true,
        sessionId: 'ses_go'
    })

    assert.equal(proxy.content, '完成')
    assert.equal(direct.content, '完成')
    assert.equal(new URL(requests[0].url).pathname, '/api/ai/stream')
    assert.deepEqual(Object.fromEntries(requests[0].headers), { 'content-type': 'application/json' })
    const proxyInput = (await requests[0].json()) as WireBody
    assert.equal(proxyInput.baseUrl, ZEN)
    assert.equal(proxyInput.apiKey, 'key')
    assert.equal(proxyInput.sessionId, 'ses_zen')
    assert.deepEqual(proxyInput.body?.messages, MESSAGES)
    assert.equal(requests[1].url, `${GO}/chat/completions`)
    assert.equal(requests[1].redirect, 'error')
    assert.deepEqual(Object.fromEntries(requests[1].headers), {
        authorization: 'Bearer key',
        'content-type': 'application/json',
        'x-opencode-session': 'ses_go'
    })
})

it('直连缺少编号或代理收到非法编号时生成可用的请求编号', async (t) => {
    const requests = captureRequests(t)
    await chatCompletionStream('key', [...MESSAGES], { baseUrl: GO, direct: true })
    await chatCompletionStream('key', [...MESSAGES], { baseUrl: ZEN, sessionId: 'bad\r\nExtra: 1' })
    const proxyInput = (await requests[1].json()) as WireBody
    assert.match(requests[0].headers.get('x-opencode-session') ?? '', /^ses_[A-Za-z0-9._:-]+$/)
    assert.match(proxyInput.sessionId ?? '', /^ses_[A-Za-z0-9._:-]+$/)
})

it('其他服务商的直连请求头与代理请求体保持原样', async (t) => {
    const requests = captureRequests(t)
    await chatCompletionStream('key', [...MESSAGES], { sessionId: 'ses_unused' })
    await chatCompletionStream('key', [...MESSAGES], {
        baseUrl: 'https://notopencode.ai/v1',
        sessionId: 'ses_unused'
    })
    assert.equal(requests[0].url, 'https://api.deepseek.com/chat/completions')
    assert.equal(requests[0].redirect, 'follow')
    assert.deepEqual(Object.fromEntries(requests[0].headers), {
        authorization: 'Bearer key',
        'content-type': 'application/json'
    })
    assert.deepEqual(Object.keys((await requests[1].json()) as WireBody), ['baseUrl', 'apiKey', 'body'])
})

it('OpenCode 直连遇到 CORS 错误时向界面报告且只发起直连', async (t) => {
    const fetch = t.mock.method(globalThis, 'fetch', async () => {
        throw new TypeError('Failed to fetch')
    })
    await assert.rejects(chatCompletionStream('key', [...MESSAGES], { baseUrl: GO, direct: true }), /Failed to fetch/)
    assert.equal(fetch.mock.callCount(), 1)
    assert.equal(fetch.mock.calls[0].arguments[0], `${GO}/chat/completions`)
})

it('会话编号跨回合稳定，历史压缩沿用对话编号，清空时轮换', async (t) => {
    const requests = captureRequests(t)
    t.after(resetAiSessionState)
    const firstId = getAiSessionId()
    beginTurn()
    assert.equal(getAiSessionId(), firstId)
    finishTurn()
    assert.equal(getAiSessionId(), firstId)
    assert.deepEqual(await summarizeMessages({ baseUrl: GO, apiKey: 'key', model: 'test' }, MESSAGES), {
        ok: true,
        summary: '完成'
    })
    const body = (await requests[0].json()) as WireBody
    assert.equal(body.sessionId, firstId)

    resetAiSessionState()
    const nextId = getAiSessionId()
    assert.notEqual(nextId, firstId)
    assert.match(nextId, /^ses_[A-Za-z0-9._:-]+$/)
})

it('重复传入合法编号时，对话、工具回喂与压缩共用对话编号，清空后共用新编号', async (t) => {
    const config = { baseUrl: GO, apiKey: 'key', model: 'test', directRequest: false }
    const profile = await addProfile('对话编号测试', config)
    t.after(async () => {
        resetAiSessionState()
        await deleteProfile(profile.id)
    })
    const tool = toolDelta('set_summary', '{}')
    const reply = { content: '对话回复' }
    const summary = { content: '历史摘要' }
    const requests = captureRequests(t, [reply, tool, reply, summary, tool, reply, summary])
    const suppliedTurn = { newUserMessage: '继续对话', sessionId: SUPPLIED_ID }
    const suppliedConfig = { ...config, sessionId: SUPPLIED_ID }

    const firstId = getAiSessionId()
    assert.deepEqual(await runAiTurn({ newUserMessage: '开始对话' }), { ok: true, text: '对话回复' })
    assert.deepEqual(await runAiTurn(suppliedTurn), { ok: true, text: '对话回复' })
    assert.deepEqual(await summarizeMessages(suppliedConfig, MESSAGES), { ok: true, summary: '历史摘要' })

    resetAiSessionState()
    const nextId = getAiSessionId()
    assert.match(nextId, SESSION_ID_PATTERN)
    assert.notEqual(nextId, firstId)
    assert.deepEqual(await runAiTurn(suppliedTurn), { ok: true, text: '对话回复' })
    assert.deepEqual(await summarizeMessages(suppliedConfig, MESSAGES), { ok: true, summary: '历史摘要' })

    const bodies = (await Promise.all(requests.map((request) => request.json()))) as WireBody[]
    assert.deepEqual(
        bodies.map(({ sessionId }) => sessionId),
        [firstId, firstId, firstId, firstId, nextId, nextId, nextId]
    )
    for (const index of [2, 5]) {
        assert.ok(
            bodies[index].body?.messages.some(({ role, tool_call_id }) => role === 'tool' && tool_call_id === 'tool-1')
        )
    }
    for (const index of [3, 6]) {
        assert.equal(bodies[index].body?.messages.at(-1)?.content, COMPACTION_INSTRUCTION)
    }
})
