import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
    buildFillResult,
    buildTableResult,
    cancelResultOf,
    clampTableDraft,
    fillDraftOf,
    settleOnce,
    tableDraftOf
} from '$lib/components/page/home/settings/ask-user-card.utils'
import type { AskTableRequest, AskUserRequest } from '$lib/ai/tools/ask-user.types'

test('fill：草稿初始化、提交结果与空白跳过', () => {
    const request: AskUserRequest = {
        kind: 'fill',
        title: '确认',
        questions: [
            { id: 'a', question: '角色？' },
            { id: 'b', question: '武器？' }
        ]
    }
    const draft = fillDraftOf(request)
    draft.a = ' 椿 '
    const result = buildFillResult(request, draft, true)
    assert.equal(result.kind, 'fill')
    assert.equal(result.submitted, true)
    assert.deepEqual(result.answers, [
        { id: 'a', question: '角色？', answer: '椿', skipped: false },
        { id: 'b', question: '武器？', answer: '', skipped: true }
    ])
})

test('table：草稿、限制 10 行、提交结果与取消', () => {
    const request: AskTableRequest = {
        kind: 'table',
        columns: ['角色', '等级'],
        rows: [
            ['椿', ''],
            ['守岸人', '90']
        ]
    }
    const draft = tableDraftOf(request)
    assert.deepEqual(draft, [
        ['椿', ''],
        ['守岸人', '90']
    ])
    draft[0][1] = ' 90 '
    const result = buildTableResult(request, draft, true)
    assert.equal(result.kind, 'table')
    assert.deepEqual(result.rows, [
        ['椿', '90'],
        ['守岸人', '90']
    ])
    const cancelled = cancelResultOf(request)
    assert.equal(cancelled.submitted, false)
    assert.equal(cancelled.kind === 'table' && cancelled.rows.length, 2)
    assert.equal(
        clampTableDraft(
            ['a'],
            Array.from({ length: 12 }, (_, i) => [String(i)])
        ).length,
        10
    )
})

test('settleOnce 只让第一次调用生效', () => {
    const seen: number[] = []
    const settle = settleOnce<number>((v) => seen.push(v))
    settle(1)
    settle(2)
    assert.deepEqual(seen, [1])
})
