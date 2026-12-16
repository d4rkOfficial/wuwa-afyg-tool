import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildTurnSegments, renderWorkSummaryMessage, segmentsToMessages } from '$lib/ai/turn-context'

test('renderWorkSummaryMessage：空摘要时要求「本轮先写一条」且点名 set_summary', () => {
    const text = renderWorkSummaryMessage('')
    assert.equal(text.includes('set_summary'), true)
    assert.equal(text.includes('目前还没有摘要'), true)
    assert.equal(text.includes('上一轮的摘要'), false)
})

test('renderWorkSummaryMessage：有摘要时带上上一轮内容', () => {
    const text = renderWorkSummaryMessage('给椿配装，正在对比两把武器')
    assert.equal(text.includes('给椿配装，正在对比两把武器'), true)
    assert.equal(text.includes('目前还没有摘要'), false)
})

test('buildTurnSegments：工作摘要段无条件注入，且空摘要时也带一条 system 消息', () => {
    const segments = buildTurnSegments({ systemPrompt: '人设' })
    const segment = segments.find((s) => s.id === 'workSummary')
    assert.ok(segment)
    assert.equal(segment.messages.length, 1)
    assert.equal(segment.messages[0].role, 'system')
    assert.ok(segment.text.length > 0)
})

test('buildTurnSegments：分段顺序固定，含目标段', () => {
    const ids = buildTurnSegments({ systemPrompt: '人设', context: '工程 A' }).map((s) => s.id)
    assert.deepEqual(ids, [
        'persona',
        'passiveSkills',
        'activeSkills',
        'context',
        'workSummary',
        'goal',
        'changes',
        'history',
        'user'
    ])
})

test('buildTurnSegments：目标段只在传入 goal 时有内容；文档与图片拼入用户消息', () => {
    const withGoal = buildTurnSegments({ systemPrompt: '人设', goal: '拉表' })
    assert.ok(withGoal.find((s) => s.id === 'goal')?.text.includes('拉表'))
    const plain = buildTurnSegments({ systemPrompt: '人设' })
    assert.equal(plain.find((s) => s.id === 'goal')?.messages.length, 0)

    const input = buildTurnSegments({
        systemPrompt: '人设',
        userMessage: '看看',
        userDocuments: [{ name: 'a.md', type: 'text/markdown', content: '正文' }],
        userImages: ['data:image/png;base64,xx']
    })
    const user = input.find((s) => s.id === 'user')!
    assert.equal(user.messages.length, 1)
    assert.match(user.messages[0].content, /<document name="a\.md">/)
    assert.equal(user.messages[0].documents?.length, 1)
    assert.equal(user.messages[0].images?.length, 1)
    assert.match(user.text, /附文档：a\.md/)
})

test('segmentsToMessages：工作摘要段可被临时禁用', () => {
    const segments = buildTurnSegments({ systemPrompt: '人设' })
    const messages = segmentsToMessages(segments, ['workSummary'])
    assert.equal(
        messages.some((m) => typeof m.content === 'string' && m.content.includes('set_summary')),
        false
    )
})
