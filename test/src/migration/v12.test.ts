// v11 → v12：旧的效应 / 角色处决 / 响应默认从期望改为不暴击；有覆盖暴击率 Buff 的条目保持期望。
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { migrateProject } from '$src/migration'
import { PROJECT_VERSION } from '$lib/types/project'

const role = (character: string) => ({
    character,
    weapon: null,
    triggerSets: [],
    echoes: [
        { name: null, cost: 0 },
        { name: null, cost: 0 },
        { name: null, cost: 0 },
        { name: null, cost: 0 },
        { name: null, cost: 0 }
    ]
})

const timelineOf = () => ({
    opBlocks: [],
    refLines: [],
    damageBlocks: [
        {
            id: 'd1',
            trackIndex: 0,
            sourceType: 'op',
            sourceId: 'o1',
            skillHits: [
                {
                    hitName: '普攻',
                    skillType: '常态攻击',
                    ratio: '100%攻击',
                    element: '热熔',
                    character: '甲'
                }
            ],
            nonDirectEntries: [
                { name: '谐度破坏', category: '处决', layers: 0, responders: ['甲'] },
                { name: '震谐响应', category: '响应', layers: 0, responders: ['乙'] },
                { name: '光噪效应', category: '效应', layers: 1, responders: [] }
            ]
        },
        {
            id: 'd2',
            trackIndex: 0,
            sourceType: 'op',
            sourceId: 'o1',
            skillHits: [],
            nonDirectEntries: [{ name: '电磁效应', category: '效应', layers: 2, responders: [] }]
        }
    ]
})

const rawV11 = (overrides: Record<string, unknown> = {}) => {
    const buffs = [
        {
            id: 'b-crit-override',
            name: '覆盖暴击率',
            zones: [{ zoneId: 'critRate', value: 100, override: true }],
            scope: 'all'
        }
    ]
    const bindings = { 'd2-nd|电磁效应': ['b-crit-override'] }
    const timeline = timelineOf()
    return {
        version: 11,
        id: 'v12-test',
        name: 'v12 迁移',
        team: [role('甲'), role('乙'), { ...role(''), character: null }],
        encounter: {
            teamLocked: false,
            timeline: { locked: false, data: timeline },
            buff: { locked: false, data: { buffSets: buffs } },
            calculation: { locked: false, data: { damageEntryBuffSetIds: bindings } },
            config: { locked: false, data: null }
        },
        phases: {
            timeline: { locked: false, data: timeline },
            buff: { locked: false, data: { buffSets: buffs } },
            calculation: { locked: false, data: { damageEntryBuffSetIds: bindings } }
        },
        ...overrides
    }
}

describe('v11 → v12：结果页默认暴击展示', () => {
    it('效应 / 角色处决 / 响应默认改为不暴击，覆盖暴击率 Buff 的条目保持期望', () => {
        const raw = rawV11({
            analysis: {
                timings: [{ refLineId: 'r1', seconds: 10 }],
                rigCritEntryIds: ['d1-常态攻击|普攻#攻击'],
                noCritEntryIds: [],
                missEntryIds: []
            }
        })
        const project = migrateProject(raw)
        assert.equal(project.version, PROJECT_VERSION)
        assert.equal(PROJECT_VERSION, 12)
        const analysis = project.analysis!
        assert.deepEqual(analysis.noCritEntryIds, ['d1-nd|谐度破坏', 'd1-nd|震谐响应#乙', 'd1-nd|光噪效应'])
        assert.deepEqual(analysis.expectEntryIds, ['d2-nd|电磁效应'])
        assert.deepEqual(analysis.rigCritEntryIds, ['d1-常态攻击|普攻#攻击'])
        assert.deepEqual(analysis.timings, [{ refLineId: 'r1', seconds: 10 }])
        assert.equal(analysis.noCritEntryIds!.includes('d1-常态攻击|普攻#攻击'), false)
        assert.equal(analysis.noCritEntryIds!.includes('d2-nd|电磁效应'), false)
    })

    it('没有 analysis 的旧工程也会为目标条目建立不暴击列表', () => {
        const project = migrateProject(rawV11())
        assert.equal(project.version, 12)
        assert.equal(project.analysis?.noCritEntryIds?.includes('d1-nd|光噪效应'), true)
        assert.equal(project.analysis?.expectEntryIds?.includes('d2-nd|电磁效应'), true)
        assert.deepEqual(project.analysis?.timings, [])
    })

    it('保留旧工程显式凹暴、未命中与不暴设置', () => {
        const raw = rawV11({
            analysis: {
                timings: [],
                rigCritEntryIds: ['d1-nd|谐度破坏'],
                noCritEntryIds: ['d1-nd|震谐响应#乙'],
                missEntryIds: ['d1-nd|光噪效应'],
                expectEntryIds: []
            }
        })
        const analysis = migrateProject(raw).analysis!
        assert.deepEqual(analysis.rigCritEntryIds, ['d1-nd|谐度破坏'])
        assert.deepEqual(analysis.missEntryIds, ['d1-nd|光噪效应'])
        assert.deepEqual(analysis.noCritEntryIds, ['d1-nd|震谐响应#乙'])
        assert.deepEqual(analysis.expectEntryIds, ['d2-nd|电磁效应'])
    })

    it('迁移两次结果一致', () => {
        const once = migrateProject(rawV11({ analysis: { timings: [] } }))
        const twice = migrateProject(JSON.parse(JSON.stringify(once)))
        assert.deepEqual(twice, once)
    })
})
