// 原 v11 → v12 迁移已移除：保留 v12 版本号，但不再把效应 / 处决 / 响应默认写成不暴击。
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
            skillHits: [],
            nonDirectEntries: [
                { name: '谐度破坏', category: '处决', layers: 0, responders: ['甲'] },
                { name: '震谐响应', category: '响应', layers: 0, responders: ['乙'] },
                { name: '光噪效应', category: '效应', layers: 1, responders: [] }
            ]
        }
    ]
})

const raw = (version: number) => ({
    version,
    id: 'v12-test',
    name: 'v12 保留',
    team: [role('甲'), role('乙'), role('')],
    encounter: {
        teamLocked: false,
        timeline: { locked: false, data: timelineOf() },
        buff: { locked: false, data: { buffSets: [] } },
        calculation: { locked: false, data: { damageEntryBuffSetIds: {} } },
        config: { locked: false, data: null }
    },
    analysis: { timings: [] }
})

describe('保留 v12 版本号，但移除 v12 默认不暴击迁移', () => {
    it('PROJECT_VERSION 保持 12，v11 / v12 工程都不写入默认不暴击列表', () => {
        assert.equal(PROJECT_VERSION, 12)
        for (const version of [11, 12]) {
            const project = migrateProject(raw(version))
            assert.equal(project.version, 12)
            assert.deepEqual(project.analysis?.noCritEntryIds ?? [], [])
            assert.deepEqual(project.analysis?.expectEntryIds ?? [], [])
        }
    })

    it('迁移结果幂等', () => {
        const once = migrateProject(raw(11))
        const twice = migrateProject(JSON.parse(JSON.stringify(once)))
        assert.deepEqual(twice, once)
    })
})
