import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { shortKeyOf } from '$lib/ai/short-key'
import { executeTool } from '$lib/ai/tools/registry'
import '$lib/ai/tools'
import { MIN_GAP } from '$lib/timeline/consts'
import { getTimelineState, init } from '$lib/project/timeline.store.svelte'
import type { TimelineData } from '$lib/calc/timeline.types'
import { __seedProjectsForTest, createProjectData } from '$lib/data/project.svelte'

const setup = (t: TestContext, endPos: number) => {
    const project = createProjectData('排轴工具测试')
    const timeline: TimelineData = {
        refLines: [
            { id: 'left', name: '', pos: 0 },
            { id: 'right', name: '结束', pos: endPos }
        ],
        opBlocks: [],
        damageBlocks: []
    }
    __seedProjectsForTest([project], project.id)
    init(timeline, () => {}, project.team, false)
    t.after(() => {
        __seedProjectsForTest([], '')
        init(null, () => {}, project.team, false)
    })
    return project
}

const call = async <T = unknown>(args: Record<string, unknown>): Promise<T> => {
    const result = JSON.parse(await executeTool({}, 'timeline', args))
    assert.equal(result.ok, true, result.error)
    return result.data as T
}

test('timeline：连续追加参考线并返回稳定短索引', async (t) => {
    setup(t, 300)
    const first = await call<{ line: string; lineId: string }>({ action: 'add_ref_line' })
    const second = await call<{ line: string; lineId: string }>({ action: 'add_ref_line' })
    const { refLines } = getTimelineState()
    assert.deepEqual(
        refLines.map((r) => r.id),
        ['left', first.lineId, second.lineId, 'right']
    )
    assert.equal(first.line, shortKeyOf(first.lineId))
    assert.equal(second.line, shortKeyOf(second.lineId))
    assert.equal(refLines[1].pos, MIN_GAP)
})

test('timeline：添加操作块、格式化与撤销重做', async (t) => {
    setup(t, 300)
    const added = await call<{ block: string; blockId: string }>({
        action: 'add_block',
        track: 2,
        key: '共鸣技能',
        desc: '共鸣技能'
    })
    assert.equal(getTimelineState().opBlocks.length, 1)
    assert.equal(getTimelineState().opBlocks[0].id, added.blockId)
    assert.equal(getTimelineState().opBlocks[0].key, 'E')
    await call({ action: 'move_block', block: added.block, position: { pos: 120 } })
    assert.ok(getTimelineState().opBlocks[0].pos > 0)
    const undo = await call<{ undone?: boolean; canUndo?: boolean }>({ action: 'undo' })
    assert.equal(undo.undone ?? undo.canUndo !== undefined, true)
    const redo = await call<{ redone?: boolean; canRedo?: boolean }>({ action: 'redo' })
    assert.equal(redo.redone ?? redo.canRedo !== undefined, true)
    await call({ action: 'remove_block', block: added.block })
    assert.equal(getTimelineState().opBlocks.length, 0)
})

test('timeline：无效按键名给出可读错误', async (t) => {
    setup(t, 300)
    const bad = JSON.parse(await executeTool({}, 'timeline', { action: 'add_block', track: 1, key: '不存在' }))
    assert.equal(bad.ok, false)
    assert.match(bad.error, /无效按键名/)
})
