import { test } from 'node:test'
import assert from 'node:assert/strict'
import { executeTool } from '$lib/ai/tools/registry'
import '$lib/ai/tools'
import { createProjectData, __seedProjectsForTest } from '$lib/data/project.svelte'
import { reloadActiveProjectStores } from '$lib/data/project-reload'
import { getSubstatPlans } from '$lib/data/substat-library.svelte'
import { cloneSlots } from '$lib/substat/standard'
import { defaultConfig } from '$lib/project/config.consts'
import { init as initConfig } from '$lib/project/config.store.svelte'
import type { EchoSlotConfig } from '$lib/calc/config.types'

const run = async (action: string, args: Record<string, unknown> = {}) =>
    JSON.parse(await executeTool({}, 'manage_substat', { action, ...args }))

test('manage_substat：导出当前声骸快照为可回滚方案，并避免静默覆盖', async () => {
    const project = createProjectData('词条快照测试')
    __seedProjectsForTest([project], project.id)
    reloadActiveProjectStores()
    project.team[0].character = '测试甲'

    const stat = (type: string, value: number, unit: string) => ({ type, value, unit })
    const slots: EchoSlotConfig[] = [
        {
            cost: 4,
            mainStat: stat('暴击伤害', 44, '%'),
            secondMainStat: stat('攻击', 150, ''),
            substats: [
                stat('暴击率', 8.1, '%'),
                stat('暴击伤害', 16.2, '%'),
                stat('攻击%', 8.6, '%'),
                stat('攻击', 40, '')
            ]
        },
        {
            cost: 3,
            mainStat: stat('冷凝伤害加成', 30, '%'),
            secondMainStat: stat('攻击', 100, ''),
            substats: [
                stat('暴击率', 8.1, '%'),
                stat('暴击伤害', 16.2, '%'),
                stat('攻击%', 8.6, '%'),
                stat('攻击', 40, '')
            ]
        },
        {
            cost: 3,
            mainStat: stat('冷凝伤害加成', 30, '%'),
            secondMainStat: stat('攻击', 100, ''),
            substats: [stat('暴击率', 8.1, '%'), stat('暴击伤害', 16.2, '%')]
        },
        {
            cost: 1,
            mainStat: stat('攻击%', 18, '%'),
            secondMainStat: stat('生命', 2280, ''),
            substats: [stat('暴击率', 8.1, '%'), stat('暴击伤害', 16.2, '%')]
        },
        {
            cost: 1,
            mainStat: stat('攻击%', 18, '%'),
            secondMainStat: stat('生命', 2280, ''),
            substats: [stat('暴击率', 8.1, '%'), stat('暴击伤害', 16.2, '%')]
        }
    ]
    const config = defaultConfig()
    config.characters[0].echoes = cloneSlots(slots) as [
        EchoSlotConfig,
        EchoSlotConfig,
        EchoSlotConfig,
        EchoSlotConfig,
        EchoSlotConfig
    ]
    initConfig(config, false)

    const exported = await run('export', { character: '测试甲', name: '回滚快照' })
    assert.equal(exported.ok, true)
    assert.equal(exported.data.name, '回滚快照')
    assert.equal(exported.data.substatTotal, 14)
    assert.ok(getSubstatPlans().some((p) => p.character === '测试甲' && p.name === '回滚快照'))

    const list = await run('list')
    const listed = list.data.characters.find((c: { character: string }) => c.character === '测试甲')
    assert.equal(listed.planCount, 1)
    assert.deepEqual(listed.plans, [{ name: '回滚快照', cost: exported.data.cost, substatTotal: 14 }])

    const again = await run('export', { character: '测试甲', name: '回滚快照' })
    assert.equal(again.ok, false)
    assert.match(again.error, /已存在/)
    assert.equal((await run('delete', { character: '测试甲', name: '回滚快照' })).ok, true)
})
