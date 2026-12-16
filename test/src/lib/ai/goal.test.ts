// goal 自动继续判定：目标未完成（激活且未中断）时不受轮次上限约束
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { canAutoContinue } from '$lib/ai/goal'

test('canAutoContinue：仅要求目标激活且未中断，不受轮次限制', () => {
    assert.equal(canAutoContinue({ active: true, aborted: false }), true)
    assert.equal(canAutoContinue({ active: false, aborted: false }), false)
    assert.equal(canAutoContinue({ active: true, aborted: true }), false)
})
