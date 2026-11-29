import assert from 'node:assert/strict'
import { it, type TestContext } from 'node:test'
import { chatCompletionStream } from '$lib/ai/client'
import { summarizeMessages } from '$lib/ai/compaction'
import { generateBuffs } from '$lib/ai/generate'
import { beginTurn, finishTurn, getAiSessionId, resetAiSessionState } from '$lib/ai/turn-state.svelte'

const ZEN = 'https://opencode.ai/zen/v1'
const GO = 'https://opencode.ai/zen/go/v1'
const MESSAGES = [{ role: 'user', content: '测试' }] as const

interface WireBody {
    baseUrl?: string
    apiKey?: string
    sessionId?: string
    body?: { messages: Array<{ role: string; content: string }> }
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

it('会话编号跨回合稳定，历史压缩沿用指定编号，清空时轮换', async (t) => {
    const requests = captureRequests(t)
    t.after(resetAiSessionState)
    const firstId = getAiSessionId()
    beginTurn()
    assert.equal(getAiSessionId(), firstId)
    finishTurn()
    assert.equal(getAiSessionId(), firstId)
    assert.deepEqual(
        await summarizeMessages({ baseUrl: GO, apiKey: 'key', model: 'test', sessionId: firstId }, MESSAGES),
        {
            ok: true,
            summary: '完成'
        }
    )
    const body = (await requests[0].json()) as WireBody
    assert.equal(body.sessionId, firstId)

    resetAiSessionState()
    const nextId = getAiSessionId()
    assert.notEqual(nextId, firstId)
    assert.match(nextId, /^ses_[A-Za-z0-9._:-]+$/)
})

it('Buff 生成的工具往返和自动修复沿用任务编号，各任务使用独立编号', async (t) => {
    const buff = { buffName: '测试增益', scope: 'self', zones: [{ zoneId: 'atkPct', value: 10 }] }
    const complete = { content: JSON.stringify({ buffs: [buff] }) }
    const requests = captureRequests(t, [
        toolDelta('list_entities', '{"entityType":"character"}'),
        { content: '返回的文本需要修复' },
        complete,
        complete,
        complete
    ])

    const options = {
        apiKey: 'key',
        entityName: '测试角色',
        entityType: 'character',
        baseUrl: ZEN,
        data: {
            target: 'buff-set' as const,
            listEntities: async () => ['测试角色'],
            getEntityInfo: async () => null,
            getCharacterTerms: async () => null,
            getExistingBuffs: async () => ({ total: 0, buffs: [] })
        }
    }
    const first = await generateBuffs({ ...options, sessionId: 'bad\n' })
    const [second, overridden] = await Promise.all([
        generateBuffs(options),
        generateBuffs({ ...options, sessionId: 'ses_task' })
    ])
    for (const result of [first, second, overridden]) {
        assert.equal(result.parseError, null)
        assert.equal(result.buffs?.[0].buffName, buff.buffName)
    }

    const bodies = (await Promise.all(requests.map((request) => request.json()))) as WireBody[]
    const [firstId, toolId, repairId, nextId, explicitId] = bodies.map(({ sessionId }) => sessionId)
    assert.match(firstId ?? '', /^ses_[A-Za-z0-9._:-]+$/)
    assert.match(nextId ?? '', /^ses_[A-Za-z0-9._:-]+$/)
    assert.equal(toolId, firstId)
    assert.equal(repairId, firstId)
    assert.notEqual(nextId, firstId)
    assert.notEqual(firstId, getAiSessionId())
    assert.equal(explicitId, 'ses_task')
    assert.ok(bodies[1].body?.messages.some(({ role, content }) => role === 'tool' && content.includes('测试角色')))
    assert.match(bodies[2].body?.messages.at(-1)?.content ?? '', /请重新只输出/)
})
