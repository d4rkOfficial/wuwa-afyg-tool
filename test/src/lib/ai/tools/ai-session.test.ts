// set_summary / set_goal 工具单测：摘要与目标状态是助手回合控制的核心
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { executeTool } from '$lib/ai/tools/registry'
import '$lib/ai/tools'
import { getWorkSummary, getGoal, isGoalActive, getGoalContinuations, resetGoal } from '$lib/ai/turn-state.svelte'

interface RunOutput {
    ok: boolean
    data?: { summary?: string; cleared?: boolean; status?: string; active?: boolean; text?: string }
    error?: string
}

const run = async (name: string, args: Record<string, unknown>): Promise<RunOutput> =>
    JSON.parse(await executeTool({}, name, args)) as RunOutput

test('set_summary：写入摘要并同步到界面标题读取的状态', async () => {
    const out = await run('set_summary', { summary: '给椿配装，正在对比两把武器' })
    assert.equal(out.ok, true)
    assert.equal(out.data?.summary, '给椿配装，正在对比两把武器')
    assert.equal(out.data?.cleared, false)
    assert.equal(getWorkSummary(), '给椿配装，正在对比两把武器')
    const trimmed = await run('set_summary', { summary: '  排轴：调整第 3 段  ' })
    assert.equal(trimmed.data?.summary, '排轴：调整第 3 段')
    const cleared = await run('set_summary', { summary: '   ' })
    assert.equal(cleared.data?.cleared, true)
    assert.equal(getWorkSummary(), '')
})

test('set_goal：激活、完成、清空', async () => {
    resetGoal()
    const set = await run('set_goal', { text: '完成文字轴拉表' })
    assert.equal(set.ok, true)
    assert.equal(isGoalActive(), true)
    assert.equal(getGoal(), '完成文字轴拉表')
    assert.equal(getGoalContinuations(), 0)

    const empty = await run('set_goal', { status: 'active' })
    assert.equal(empty.ok, false)

    const done = await run('set_goal', { status: 'done' })
    assert.equal(done.ok, true)
    assert.equal(isGoalActive(), false)

    await run('set_goal', { text: '第二个目标' })
    const cleared = await run('set_goal', { status: 'clear' })
    assert.equal(cleared.ok, true)
    assert.equal(isGoalActive(), false)
    assert.equal(getGoal(), '')
})
