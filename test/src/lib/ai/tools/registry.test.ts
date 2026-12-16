// 工具注册表与六类新工具的核心契约
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
    availableTools,
    buildTools,
    defineTool,
    executeTool,
    isToolAvailable,
    toolRequires
} from '$lib/ai/tools/registry'
import '$lib/ai/tools'
import type { AskRequest, AskResult } from '$lib/ai/tools/ask-user.types'

test('defineTool 重复注册同名工具时去重，且以后一次定义为准', async () => {
    defineTool('__dup_test', {
        description: '第一版',
        parameters: { type: 'object', properties: { a: { type: 'string' } } },
        handler: () => 'v1'
    })
    defineTool('__dup_test', {
        description: '第二版',
        parameters: { type: 'object', properties: { b: { type: 'string' } } },
        handler: () => 'v2'
    })
    const names = buildTools().map((t) => t.function.name)
    assert.equal(names.filter((n) => n === '__dup_test').length, 1)
    assert.equal(buildTools().find((t) => t.function.name === '__dup_test')?.function.description, '第二版')
    const result = JSON.parse(await executeTool({}, '__dup_test', { b: 'x' })) as { ok: boolean; data: string }
    assert.equal(result.ok, true)
    assert.equal(result.data, 'v2')
})

test('新架构只暴露六类工具，旧工具已移除', () => {
    const names = new Set(buildTools().map((t) => t.function.name))
    for (const name of [
        'phase',
        'team',
        'config',
        'timeline',
        'timeline_damage',
        'buff',
        'table',
        'result',
        'note',
        'sandbox',
        'set_summary',
        'set_goal',
        'manage_memory',
        'subagent',
        'ask_user',
        'ask_table',
        'workshop_projects',
        'workshop_game',
        'workshop_data',
        'draw',
        'manage_projects',
        'manage_substat',
        'manage_settings',
        'skill'
    ]) {
        assert.equal(names.has(name), true, `缺少新工具：${name}`)
    }
    for (const name of [
        'lock_phase',
        'unlock_phase',
        'open_panel',
        'get_panels_state',
        'web_fetch',
        'run_js',
        'switch_view',
        'set_active_project',
        'get_timeline_summary',
        'generate_buffs',
        'create_buff_conf'
    ]) {
        assert.equal(names.has(name), false, `旧工具不应存在：${name}`)
        assert.equal(toolRequires(name), undefined)
    }
    assert.ok(names.size <= 30, '工具总数应保持精简')
})

test('能力门控：ask_user / ask_table 需要 askUser，draw 需要 drawHtml，subagent 需要 runSubagent', async () => {
    assert.equal(toolRequires('ask_user'), 'askUser')
    assert.equal(toolRequires('ask_table'), 'askUser')
    assert.equal(toolRequires('draw'), 'drawHtml')
    assert.equal(toolRequires('subagent'), 'runSubagent')
    assert.equal(isToolAvailable({}, 'ask_user'), false)
    assert.equal(
        isToolAvailable({ askUser: async () => ({ kind: 'fill', submitted: true, answers: [] }) }, 'ask_user'),
        true
    )
    const names = availableTools({}).map((t) => t.function.name)
    assert.equal(names.includes('ask_user'), false)
    assert.equal(names.includes('draw'), false)
    assert.equal(names.includes('subagent'), false)
    const denied = JSON.parse(await executeTool({}, 'ask_user', { questions: [{ question: 'x' }] })) as {
        ok: boolean
        error: string
    }
    assert.equal(denied.ok, false)
    assert.match(denied.error, /askUser/)
    assert.equal(
        buildTools().some((t) => t.function.name === 'ask_user'),
        true
    )
})

test('ask_user：只收填空题，补全 id，拒绝是否题/选择题字段，归一宿主作答', async () => {
    const seen: AskRequest[] = []
    const ctx = {
        askUser: async (request: AskRequest): Promise<AskResult> => {
            seen.push(request)
            return {
                kind: 'fill',
                submitted: true,
                answers: [
                    { id: 'q1', question: '你的配队？', answer: '椿 散华 守岸人', skipped: false },
                    { id: 'ghost', question: '幽灵', answer: 'x', skipped: false }
                ]
            }
        }
    }
    const raw = JSON.parse(
        await executeTool(ctx, 'ask_user', {
            title: '确认',
            questions: [{ question: '你的配队？', placeholder: '角色名' }]
        })
    ) as { ok: boolean; data: { answers: Array<{ id: string; answer: string; skipped: boolean }>; submitted: boolean } }
    assert.equal(raw.ok, true)
    assert.equal(raw.data.submitted, true)
    assert.deepEqual(raw.data.answers, [{ id: 'q1', question: '你的配队？', answer: '椿 散华 守岸人', skipped: false }])
    assert.equal(seen[0].kind, 'fill')

    const bad = JSON.parse(
        await executeTool(ctx, 'ask_user', { questions: [{ question: '是否继续？', type: 'boolean' }] })
    ) as { ok: boolean; error: string }
    assert.equal(bad.ok, false)
    assert.match(bad.error, /只支持填空题/)
    const bad2 = JSON.parse(
        await executeTool(ctx, 'ask_user', { questions: [{ question: '选哪个？', options: ['a', 'b'] }] })
    ) as { ok: boolean; error: string }
    assert.equal(bad2.ok, false)
    assert.match(bad2.error, /不要提供 type/)
})

test('ask_table：最多 10 行 × 3 列，超限报错；返回列与行', async () => {
    const seen: AskRequest[] = []
    const ctx = {
        askUser: async (request: AskRequest): Promise<AskResult> => {
            seen.push(request)
            return {
                kind: 'table',
                submitted: true,
                columns: request.kind === 'table' ? request.columns : [],
                rows: [['椿', '90', '已填']]
            }
        }
    }
    const rows = Array.from({ length: 10 }, () => ['', '', ''])
    const ok = JSON.parse(await executeTool(ctx, 'ask_table', { columns: ['角色', '等级', '备注'], rows })) as {
        ok: boolean
        data: { columns: string[]; rows: string[][]; submitted: boolean }
    }
    assert.equal(ok.ok, true)
    assert.deepEqual(ok.data.columns, ['角色', '等级', '备注'])
    assert.deepEqual(ok.data.rows, [['椿', '90', '已填']])
    assert.equal(seen[0].kind, 'table')

    const tooManyRows = JSON.parse(
        await executeTool(ctx, 'ask_table', { columns: ['a'], rows: Array.from({ length: 11 }, () => ['x']) })
    ) as { ok: boolean; error: string }
    assert.equal(tooManyRows.ok, false)
    assert.match(tooManyRows.error, /最多 10 行/)
    const tooManyCols = JSON.parse(
        await executeTool(ctx, 'ask_table', { columns: ['a', 'b', 'c', 'd'], rows: [['1']] })
    ) as { ok: boolean; error: string }
    assert.equal(tooManyCols.ok, false)
    assert.match(tooManyCols.error, /最多 3 列/)
})

test('note：默认临时笔记；持久化需要用户同意（拒绝则不写）', async () => {
    let allowed = false
    let asked = 0
    const ctx = {
        persistConsent: async () => {
            asked += 1
            return allowed
        }
    }
    const setTemp = JSON.parse(await executeTool(ctx, 'note', { action: 'set', key: 'k', value: 'v' })) as {
        ok: boolean
        data: { scope: string }
    }
    assert.equal(setTemp.ok, true)
    assert.equal(setTemp.data.scope, 'temp')
    assert.equal(asked, 0)

    const denied = JSON.parse(
        await executeTool(ctx, 'note', { action: 'set', key: 'p', value: 'v', scope: 'persist' })
    ) as { ok: boolean; error: string }
    assert.equal(denied.ok, false)
    assert.equal(asked, 1)
    const noConsent = JSON.parse(
        await executeTool({}, 'note', { action: 'set', key: 'p', value: 'v', scope: 'persist' })
    ) as { ok: boolean }
    assert.equal(noConsent.ok, false)

    allowed = true
    const granted = JSON.parse(
        await executeTool(ctx, 'note', { action: 'set', key: 'p', value: 'v', scope: 'persist' })
    ) as { ok: boolean; data: { scope: string } }
    assert.equal(granted.ok, true)
    assert.equal(granted.data.scope, 'persist')
    const got = JSON.parse(await executeTool(ctx, 'note', { action: 'get', key: 'p' })) as {
        data: { scope: string; note: { value: string } }
    }
    assert.equal(got.data.scope, 'persist')
    assert.equal(got.data.note.value, 'v')
})
