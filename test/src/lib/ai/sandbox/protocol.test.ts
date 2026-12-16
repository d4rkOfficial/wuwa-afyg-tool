// 脚本工具调用次数上限单测：目标（goal）模式进行中不受限
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { RUN_JS_MAX_TOOL_CALLS, isToolCallLimitReached } from '$lib/ai/sandbox/protocol'

test('isToolCallLimitReached：非 goal 模式到达 50 次拒绝，goal 模式不限', () => {
    assert.equal(isToolCallLimitReached(0), false)
    assert.equal(isToolCallLimitReached(RUN_JS_MAX_TOOL_CALLS - 1), false)
    assert.equal(isToolCallLimitReached(RUN_JS_MAX_TOOL_CALLS), true)
    assert.equal(isToolCallLimitReached(RUN_JS_MAX_TOOL_CALLS, true), false)
    assert.equal(isToolCallLimitReached(100000, true), false)
})
