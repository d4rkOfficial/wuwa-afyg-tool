import { test } from 'node:test'
import assert from 'node:assert/strict'
import { executeTool } from '$lib/ai/tools/registry'
import '$lib/ai/tools'

interface Result<T = unknown> {
    ok: boolean
    data?: T
    error?: string
}

const call = async <T = unknown>(action: string, args: Record<string, unknown> = {}): Promise<Result<T>> =>
    JSON.parse(await executeTool({}, 'skill', { action, ...args })) as Result<T>

test('内置技能只有 grill with docs 与 draw presentation', async () => {
    const list = await call<{ skills: Array<{ name: string; builtin: boolean; mode: string }> }>('list')
    assert.equal(list.ok, true)
    const builtins = (list.data?.skills ?? []).filter((s) => s.builtin).map((s) => s.name)
    assert.deepEqual(builtins, ['grill with docs', 'draw presentation'])
    const got = await call<{ body: string }>('use', { name: 'draw presentation' })
    assert.equal(got.ok, true)
    assert.match(got.data?.body ?? '', /draw/)
    const noSlang = await call('get', { name: '黑话词典' })
    assert.equal((noSlang.data as { ok: boolean }).ok, false)
})

test('自定义技能完整生命周期；重名/缺正文/非法 mode 被拒；内置不可删', async () => {
    const created = await call<{ created: boolean; skill: { name: string; body: string; mode: string } }>('create', {
        name: '__skill_test__',
        description: '初始描述',
        body: '初始正文',
        mode: 'active'
    })
    assert.equal(created.ok, true)
    assert.equal(created.data?.skill.body, '初始正文')
    const dup = await call('create', { name: '__skill_test__', body: 'x' })
    assert.equal(dup.ok, false)
    const noBody = await call('create', { name: '__skill_no_body__', body: '   ' })
    assert.equal(noBody.ok, false)
    const badMode = await call('update', { name: '__skill_test__', mode: 'weird' })
    assert.equal(badMode.ok, false)
    assert.match(badMode.error ?? '', /active 或 passive/)

    const updated = await call<{ skill: { body: string; mode: string; enabled: boolean } }>('update', {
        name: '__skill_test__',
        body: '新正文',
        mode: 'passive',
        enabled: false
    })
    assert.equal(updated.ok, true)
    assert.equal(updated.data?.skill.body, '新正文')
    assert.equal(updated.data?.skill.mode, 'passive')
    assert.equal(updated.data?.skill.enabled, false)

    const deleted = await call<{ deleted: boolean }>('delete', { name: '__skill_test__' })
    assert.equal(deleted.ok, true)
    const missing = await call('get', { name: '__skill_test__' })
    assert.equal((missing.data as { ok: boolean }).ok, false)

    const delBuiltin = await call('delete', { name: 'grill with docs' })
    assert.equal(delBuiltin.ok, false)
    assert.match(delBuiltin.error ?? '', /内置技能不可删除/)
    const renameBuiltin = await call('update', { name: 'grill with docs', newName: 'x' })
    assert.equal(renameBuiltin.ok, false)
})
