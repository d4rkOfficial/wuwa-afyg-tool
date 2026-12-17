// v10 → v11：拉表拆成增益 + 拉表；伤害类型改由工坊 info 提供。
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { migrateProject } from '$src/migration'
import { PROJECT_VERSION, type Project } from '$lib/types/project'

const rawProject = (): Record<string, unknown> => ({
    version: 10,
    id: 'v11-test',
    name: 'v11 迁移',
    createdAt: 1,
    team: [{ character: '甲', weapon: '武器A', triggerSets: [], echoes: [] }, {}, {}],
    customSkillHits: {
        甲: [
            {
                id: 'custom-1',
                name: '自定义重击',
                flatValue: 0,
                pctValue: 100,
                pctUnit: '攻击%',
                element: '物理',
                hits: 1
            }
        ]
    },
    buffs: [{ id: 'b1', name: '攻击加成', scope: 'all', zones: [{ zoneId: 'atkPct', value: 12 }] }],
    encounter: {
        teamLocked: true,
        timeline: { locked: true, data: { refLines: [], opBlocks: [], damageBlocks: [] } },
        calculation: {
            locked: true,
            data: {
                buffSets: [{ id: 'b1', name: '攻击加成', scope: 'all', zones: [{ zoneId: 'atkPct', value: 12 }] }],
                damageEntryBuffSetIds: { e1: ['b1'] },
                damageEntryDamageTypes: { e1: ['普攻伤害'] },
                damageEntryDisplayNames: { e1: '改名后' }
            }
        },
        config: { locked: true, data: null }
    }
})

describe('v10 → v11：增益 / 拉表拆分', () => {
    it('Buff 实例进增益阶段，绑定与显示名进拉表阶段', () => {
        const project: Project = migrateProject(rawProject())
        assert.equal(project.version, PROJECT_VERSION)
        assert.equal(project.encounter.buff.data?.buffSets[0]?.id, 'b1')
        assert.deepEqual(project.encounter.calculation.data?.damageEntryBuffSetIds, { e1: ['b1'] })
        assert.deepEqual(project.encounter.calculation.data?.damageEntryDisplayNames, { e1: '改名后' })
        assert.equal(project.phases.buff.locked, true, '旧拉表锁定状态同步到增益')
        assert.equal(project.phases.calculation.locked, true)
    })

    it('旧伤害类型映射被丢弃，自定义直伤补默认类型', () => {
        const project = migrateProject(rawProject())
        const table = project.encounter.calculation.data as unknown as Record<string, unknown>
        assert.equal('damageEntryDamageTypes' in table, false)
        const custom = project.customSkillHits['甲']?.[0]
        assert.deepEqual(custom?.damageTypes, ['其它类型伤害'])
    })

    it('导出的 phases 视图同时含有 buff 与 calculation', () => {
        const project = migrateProject(rawProject())
        assert.ok(project.phases.buff.data)
        assert.ok(project.phases.calculation.data)
    })
})
