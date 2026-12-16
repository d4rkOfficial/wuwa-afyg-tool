// ai-tools.utils：工具卡片描述（除 JS 代码外不展示原始请求 JSON）与活动流合并
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
    appendCompactionActivity,
    appendHtmlActivity,
    appendNotice,
    applyAiDelta,
    applyToolEventToActivities,
    createInteraction,
    describeToolCall,
    describeToolResult,
    formatToolActivityDetail,
    parseAskRequest,
    parseToolResult
} from '$lib/components/page/home/settings/ai-tools.utils'

test('describeToolCall：普通工具给出清晰中文描述，不泄露原始 JSON 请求', () => {
    const draw = describeToolCall('team', { action: 'set', slot: 1, character: '椿', weapon: '千古洑流' })
    assert.match(draw.title, /编队/)
    assert.match(draw.detail, /角色「椿」/)
    assert.equal(draw.requestText.includes('{'), false)

    const phase = describeToolCall('phase', { action: 'next' })
    assert.match(phase.detail, /锁定当前阶段/)
    const note = describeToolCall('note', { action: 'set', key: '偏好', scope: 'persist' })
    assert.match(note.detail, /持久化/)
    assert.equal(note.requestText.includes('"scope"'), false)
})

test('describeToolCall：只有沙箱运行把 JS 代码作为请求展示', () => {
    const code = 'const a = 1\nreturn a'
    const sandbox = describeToolCall('sandbox', { action: 'run', code })
    assert.equal(sandbox.requestText, code)
    const detail = formatToolActivityDetail({
        id: 't1',
        kind: 'tool',
        name: 'sandbox',
        args: { action: 'run', code },
        status: 'done',
        icon: 'mdi:code-braces',
        title: '代码沙箱 · 运行 JS',
        detail: 'const a = 1',
        requestText: code,
        responseText: '执行成功'
    })
    assert.equal(detail.requestLabel, 'JS 代码')
    assert.equal(detail.requestText, code)

    const team = describeToolCall('team', { action: 'set', slot: 1, character: '椿' })
    const teamDetail = formatToolActivityDetail({
        id: 't2',
        kind: 'tool',
        name: 'team',
        args: { action: 'set', slot: 1, character: '椿' },
        status: 'done',
        icon: 'mdi:account-group-outline',
        title: team.title,
        detail: team.detail,
        requestText: team.requestText,
        responseText: '已更新槽位 1'
    })
    assert.equal(teamDetail.requestText.includes('"action"'), false)
})

test('describeToolResult：错误与常见成功结果都转成简短人话', () => {
    assert.match(
        describeToolResult('team', {}, parseToolResult('{"ok":false,"error":"未找到角色"}')),
        /失败：未找到角色/
    )
    assert.match(
        describeToolResult(
            'phase',
            { action: 'status' },
            parseToolResult('{"ok":true,"data":{"currentPhase":"timeline","projectName":"A"}}')
        ),
        /当前阶段：排轴/
    )
    assert.match(
        describeToolResult(
            'sandbox',
            { action: 'run' },
            parseToolResult('{"ok":true,"data":{"value":1,"logs":["a"]}}')
        ),
        /执行成功（1 条日志）/
    )
    assert.match(
        describeToolResult(
            'table',
            { action: 'bind_buff' },
            parseToolResult('{"ok":true,"data":{"entry":"x","buffName":"B"}}')
        ),
        /已绑定「B」/
    )
    assert.match(
        describeToolResult('draw', {}, parseToolResult('{"ok":true,"data":{"title":"对比"}}')),
        /已绘制 HTML 块「对比」/
    )
})

test('工具事件按 seq 配对；同一工具重复调用不会串卡', () => {
    let acts = applyToolEventToActivities([], { toolName: 'note', toolArgs: { action: 'get' }, seq: 1 })
    acts = applyToolEventToActivities(acts, { toolName: 'note', toolArgs: { action: 'get' }, seq: 2 })
    acts = applyToolEventToActivities(acts, {
        toolName: 'note',
        toolArgs: { action: 'get' },
        seq: 1,
        resultLen: 10,
        resultText: '{"ok":true,"data":{"found":false}}'
    })
    assert.equal(acts.length, 2)
    const tools = acts.filter((a) => a.kind === 'tool')
    assert.equal(tools[0].status, 'done')
    assert.equal(tools[1].status, 'running')
    acts = applyToolEventToActivities(acts, {
        toolName: 'note',
        toolArgs: { action: 'get' },
        seq: 2,
        resultLen: 10,
        resultText: '{"ok":false,"error":"boom"}'
    })
    const toolsAfter = acts.filter((a) => a.kind === 'tool')
    assert.equal(toolsAfter[1].status, 'error')
    assert.match(toolsAfter[1].responseText ?? '', /boom/)
})

test('活动流合并：文本追加、提示合并、HTML 块写入、压缩记录', () => {
    let acts = applyAiDelta([], 'text', '你')
    acts = applyAiDelta(acts, 'text', '好')
    assert.equal(acts.length, 1)
    assert.equal(acts[0].kind === 'text' && acts[0].text, '你好')
    acts = appendNotice(acts, '第一行')
    acts = appendNotice(acts, '第二行')
    const notices = acts.filter((a) => a.kind === 'notice')
    assert.equal(notices.length, 1)
    assert.match(notices[0].kind === 'notice' ? notices[0].text : '', /第一行\n第二行/)
    const html = appendHtmlActivity(acts, { html: '<b>hi</b>', title: '演示', height: 9999 })
    assert.match(html.id, /^html-/)
    const htmlAct = html.activities[html.activities.length - 1]
    assert.equal(htmlAct.kind, 'html')
    assert.equal(htmlAct.kind === 'html' && htmlAct.height, 720)
    const compacted = appendCompactionActivity(html.activities, {
        summarizedCount: 5,
        tokensBefore: 100,
        tokensAfter: 40
    })
    assert.equal(compacted.at(-1)?.kind, 'compaction')
})

test('parseAskRequest / createInteraction 基础契约', () => {
    const user = { text: '拉个表' }
    const inter = createInteraction(user)
    assert.equal(inter.assistant.done, false)
    assert.equal(inter.user.text, '拉个表')
    assert.equal(parseAskRequest({ kind: 'fill', questions: [] })?.kind, 'fill')
    assert.equal(parseAskRequest({ kind: 'table', columns: ['a'], rows: [] })?.kind, 'table')
    assert.equal(parseAskRequest({ questions: [] }), null)
})
