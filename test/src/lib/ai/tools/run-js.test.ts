import { test } from 'node:test'
import assert from 'node:assert/strict'
import { defineTool, executeTool } from '$lib/ai/tools/registry'
import '$lib/ai/tools'
import type { RunScriptFn, RunScriptRequest } from '$lib/ai/sandbox/protocol'

defineTool('__script_probe', {
    description: '探针',
    parameters: { type: 'object', properties: {} },
    handler: (args) => ({ echoed: args.value ?? null })
})

interface Output {
    ok: boolean
    data?: { value?: unknown; logs?: string[] }
    error?: string
}

const parse = (raw: string): Output => JSON.parse(raw) as Output

test('script：沙箱路径注入工具名（排除 script 自身）并把调用桥回真正的 executeTool', async () => {
    const seen: RunScriptRequest[] = []
    const sandboxRun: RunScriptFn = async (request) => {
        seen.push(request)
        const raw = await request.invoke?.('__script_probe', { value: 42 })
        assert.equal(raw, JSON.stringify({ ok: true, data: { echoed: 42 } }))
        return { ok: true, value: '结果', logs: ['一行日志'] }
    }
    const out = parse(await executeTool({ sandboxRun }, 'script', { action: 'run', code: 'return 1' }))
    assert.equal(out.ok, true)
    assert.deepEqual(out.data, { value: '结果', logs: ['一行日志'] })
    assert.equal(seen.length, 1)
    assert.equal(seen[0].source, 'return 1')
    assert.equal(seen[0].toolNames?.includes('__script_probe'), true)
    assert.equal(seen[0].toolNames?.includes('script'), false)
    assert.equal(typeof seen[0].invoke, 'function')
    assert.equal(seen[0].unlimitedToolCalls, false)
})

test('script：真 window 路径只给脚本文本，不注入工具与调用桥', async () => {
    const seen: RunScriptRequest[] = []
    const windowRun: RunScriptFn = async (request) => {
        seen.push(request)
        return { ok: true, value: 'window 结果', logs: [] }
    }
    const out = parse(await executeTool({ windowRun }, 'script', { action: 'run', code: 'return 1' }))
    assert.equal(out.ok, true)
    assert.equal(seen.length, 1)
    assert.equal(seen[0].source, 'return 1')
    assert.equal(seen[0].toolNames, undefined)
    assert.equal(seen[0].invoke, undefined)
})

test('script：两种运行器同时存在时优先走沙箱', async () => {
    const used: string[] = []
    const out = parse(
        await executeTool(
            {
                sandboxRun: async () => {
                    used.push('sandbox')
                    return { ok: true, value: 1, logs: [] }
                },
                windowRun: async () => {
                    used.push('window')
                    return { ok: true, value: 2, logs: [] }
                }
            },
            'script',
            { action: 'run', code: 'return 1' }
        )
    )
    assert.equal(out.ok, true)
    assert.deepEqual(used, ['sandbox'])
})

test('script：没有运行器、缺少 code、脚本失败（带日志）都给出可读错误', async () => {
    const none = parse(await executeTool({}, 'script', { action: 'run', code: 'return 1' }))
    assert.equal(none.ok, false)
    assert.match(none.error ?? '', /不支持脚本执行/)
    const noCode = parse(
        await executeTool({ windowRun: async () => ({ ok: true, value: null, logs: [] }) }, 'script', {})
    )
    assert.equal(noCode.ok, false)
    const failed = parse(
        await executeTool(
            { sandboxRun: async () => ({ ok: false, error: 'TypeError: x is not a function', logs: ['先输出一行'] }) },
            'script',
            { action: 'run', code: 'x()' }
        )
    )
    assert.equal(failed.ok, false)
    assert.match(failed.error ?? '', /TypeError/)
    assert.match(failed.error ?? '', /先输出一行/)
})

test('script：保存片段为临时，persist 需要用户同意', async () => {
    const saved = parse(
        await executeTool({}, 'script', { action: 'save', name: 'helper', code: 'globalThis.helper = () => 1' })
    )
    assert.equal(saved.ok, true)
    const denied = parse(await executeTool({}, 'script', { action: 'save', name: 'p', code: '1', scope: 'persist' }))
    assert.equal(denied.ok, false)
    let asked = 0
    const allowed = parse(
        await executeTool(
            {
                persistConsent: async () => {
                    asked += 1
                    return true
                }
            },
            'script',
            { action: 'save', name: 'p', code: '1', scope: 'persist' }
        )
    )
    assert.equal(allowed.ok, true)
    assert.equal(asked, 1)
})

test('script：goal 模式进行中时标记 unlimitedToolCalls，目标未激活时不标记', async () => {
    const seen: boolean[] = []
    const sandboxRun: RunScriptFn = async (request) => {
        seen.push(request.unlimitedToolCalls === true)
        return { ok: true, value: null, logs: [] }
    }
    await executeTool({ sandboxRun, goalActive: () => true }, 'script', { action: 'run', code: 'return 1' })
    await executeTool({ sandboxRun, goalActive: () => false }, 'script', { action: 'run', code: 'return 1' })
    assert.deepEqual(seen, [true, false])
})
