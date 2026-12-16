import { test } from 'node:test'
import assert from 'node:assert/strict'
import { executeTool } from '$lib/ai/tools/registry'
import '$lib/ai/tools'
import { createProjectData, __seedProjectsForTest, getActiveProject } from '$lib/data/project.svelte'
import { reloadActiveProjectStores } from '$lib/data/project-reload'

const call = async <T = unknown>(
    name: string,
    args: Record<string, unknown>,
    ctx: Record<string, unknown> = {}
): Promise<{ ok: boolean; data?: T; error?: string }> => JSON.parse(await executeTool(ctx, name, args))

test('环节锁定时写工具返回可读错误（不会静默成功）', async () => {
    const project = createProjectData('锁定测试工程')
    project.encounter.buff.locked = true
    project.phases.buff.locked = true
    __seedProjectsForTest([project], project.id)
    try {
        const out = await call('buff', { action: 'create', name: '锁定测试' })
        assert.equal(out.ok, false)
        assert.match(out.error ?? '', /增益/)
        assert.match(out.error ?? '', /已锁定/)
    } finally {
        __seedProjectsForTest([], '')
    }
})

test('解锁后同一写工具不被锁定守卫拦截', async () => {
    const project = createProjectData('解锁测试工程')
    project.encounter.buff.locked = false
    project.phases.buff.locked = false
    __seedProjectsForTest([project], project.id)
    try {
        const out = await call('buff', { action: 'create', name: '解锁测试' })
        assert.equal(out.ok, true)
    } finally {
        __seedProjectsForTest([], '')
    }
})

test('phase status 感知当前第一个未锁定阶段', async () => {
    const project = createProjectData('阶段测试')
    project.encounter.teamLocked = true
    project.encounter.timeline.locked = true
    project.phases.team.locked = true
    project.phases.timeline.locked = true
    __seedProjectsForTest([project], project.id)
    reloadActiveProjectStores()
    try {
        const out = await call<{ currentPhase: string; currentLabel: string }>('phase', { action: 'status' })
        assert.equal(out.ok, true)
        assert.equal(out.data?.currentPhase, 'buff')
        assert.equal(out.data?.currentLabel, '增益')
    } finally {
        __seedProjectsForTest([], '')
    }
})

test('phase next 锁定当前阶段并切到下一阶段，prev 解锁上一阶段并切回', async () => {
    const project = createProjectData('阶段切换测试')
    __seedProjectsForTest([project], project.id)
    reloadActiveProjectStores()
    const views: string[] = []
    try {
        const next = await call<{ lockedNow: string; switchedTo: string; currentPhase: string }>(
            'phase',
            { action: 'next' },
            { requestView: (v: string) => views.push(v) }
        )
        assert.equal(next.ok, true)
        assert.equal(next.data?.lockedNow, 'team')
        assert.equal(next.data?.switchedTo, 'timeline')
        assert.equal(next.data?.currentPhase, 'timeline')
        assert.equal(getActiveProject()?.phases.team.locked, true)
        assert.deepEqual(views, ['timeline'])

        const prev = await call<{ unlockedNow: string; switchedTo: string; currentPhase: string }>(
            'phase',
            { action: 'prev' },
            { requestView: (v: string) => views.push(v) }
        )
        assert.equal(prev.ok, true)
        assert.equal(prev.data?.unlockedNow, 'team')
        assert.equal(prev.data?.currentPhase, 'team')
        assert.equal(getActiveProject()?.phases.team.locked, false)
        assert.deepEqual(views, ['timeline', 'team'])
    } finally {
        __seedProjectsForTest([], '')
    }
})
