import { test } from 'node:test'
import assert from 'node:assert/strict'
import { executeTool } from '$lib/ai/tools/registry'
import '$lib/ai/tools'
import { createProjectData, __seedProjectsForTest, getActiveId, getProjects } from '$lib/data/project.svelte'
import { reloadActiveProjectStores } from '$lib/data/project-reload'
import { getOpBlocks } from '$lib/project/timeline.store.svelte'
import type { Project } from '$lib/types/project'

const withOp = (name: string, key: string): Project => {
    const project = createProjectData(name)
    const timeline = {
        opBlocks: [{ id: `op-${key}`, trackIndex: 0, pos: 0, key, desc: '', intro: false, switchback: false }],
        refLines: [],
        damageBlocks: []
    }
    project.encounter.timeline.data = timeline
    project.phases.timeline.data = timeline
    return project
}

test('manage_projects 切换工程后立即重载排轴 store，不残留上一个工程', async () => {
    const first = withOp('切换测试 A', '普攻')
    const second = withOp('切换测试 B', '共鸣解放')
    __seedProjectsForTest([first, second], first.id)
    reloadActiveProjectStores()
    assert.equal(getOpBlocks()[0]?.key, '普攻')
    try {
        const result = JSON.parse(await executeTool({}, 'manage_projects', { action: 'switch', id: second.id })) as {
            ok: boolean
            data: { active: string }
        }
        assert.equal(result.ok, true)
        assert.equal(result.data.active, second.id)
        assert.equal(getActiveId(), second.id)
        assert.equal(getOpBlocks()[0]?.key, '共鸣解放')
    } finally {
        __seedProjectsForTest([], '')
    }
})

test('manage_projects 支持列出、重命名与新建', async () => {
    const first = createProjectData('旧名')
    __seedProjectsForTest([first], first.id)
    try {
        const list = JSON.parse(await executeTool({}, 'manage_projects', { action: 'list' })) as {
            ok: boolean
            data: { projects: Array<{ id: string; name: string }> }
        }
        assert.equal(list.ok, true)
        assert.equal(list.data.projects[0].name, '旧名')
        const renamed = JSON.parse(
            await executeTool({}, 'manage_projects', { action: 'rename', id: first.id, name: '新名' })
        ) as { ok: boolean }
        assert.equal(renamed.ok, true)
        assert.equal(getProjects()[0].name, '新名')
        const created = JSON.parse(
            await executeTool({}, 'manage_projects', { action: 'create', name: '第二个工程' })
        ) as { ok: boolean; data: { id: string } }
        assert.equal(created.ok, true)
        assert.equal(getProjects().length, 2)
    } finally {
        __seedProjectsForTest([], '')
    }
})
