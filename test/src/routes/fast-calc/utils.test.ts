// fast-calc 纯逻辑回归：工程文件解析、空配置初始化、编辑结果回写。
// 这些是页面与父窗口协议之间的全部「计算」，不允许再依赖计算引擎的运行时行为。

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
    applyEdits,
    applyProjectEntryModes,
    chainsOf,
    entryModeIdsOf,
    initialConfig,
    mainStatOptions,
    readProjectFile,
    refinementsOf,
    segmentsOf
} from '$src/routes/fast-calc/utils'
import type { ResultEntry } from '$lib/calc/result.types'

const project = () => ({
    version: 5,
    name: '测试工程',
    team: [
        {
            character: '今汐',
            weapon: '时和岁稔',
            triggerSets: [],
            echoes: [
                { name: 'a', cost: 4 },
                { name: 'b', cost: 3 },
                { name: 'c', cost: 3 },
                { name: 'd', cost: 1 },
                { name: 'e', cost: 1 }
            ]
        },
        {
            character: '折枝',
            weapon: null,
            triggerSets: [],
            echoes: [
                { name: null, cost: 1 },
                { name: null, cost: 1 },
                { name: null, cost: 1 },
                { name: null, cost: 1 },
                { name: null, cost: 1 }
            ]
        },
        {
            character: null,
            weapon: null,
            triggerSets: [],
            echoes: [
                { name: null, cost: 1 },
                { name: null, cost: 1 },
                { name: null, cost: 1 },
                { name: null, cost: 1 },
                { name: null, cost: 1 }
            ]
        }
    ]
})

describe('readProjectFile', () => {
    it('兼容导出信封与直接工程对象', () => {
        const wrapped = readProjectFile(JSON.stringify({ version: 5, exportedAt: 1, project: project() }))
        assert.equal(wrapped.project.name, '测试工程')
        assert.equal((wrapped.root as { project?: unknown }).project, wrapped.project)

        const direct = readProjectFile(JSON.stringify(project()))
        assert.equal(direct.project.name, '测试工程')
        assert.equal(direct.root, direct.project)
    })

    it('非法 JSON / 缺 team 时抛错', () => {
        assert.throws(() => readProjectFile('not json'))
        assert.throws(() => readProjectFile('{"name":"x"}'))
    })
})

describe('链阶与空配置', () => {
    it('链阶优先取 team，其次取 conditionProfile', () => {
        const file = readProjectFile(
            JSON.stringify({
                project: {
                    ...project(),
                    conditionProfile: { chains: [2, 3, 4], refinements: [1, 2, 3] }
                }
            })
        )
        assert.deepEqual(chainsOf(file.project), [2, 3, 4])
        assert.deepEqual(refinementsOf(file.project), [1, 2, 3])
    })

    it('没有配置时按队伍声骸 cost 建空槽', () => {
        const file = readProjectFile(JSON.stringify(project()))
        const config = initialConfig(file.project)
        assert.equal(config.characters.length, 3)
        assert.deepEqual(
            config.characters[0].echoes.map((echo) => echo.cost),
            [4, 3, 3, 1, 1]
        )
        assert.deepEqual(
            config.characters[0].echoes.map((echo) => echo.secondMainStat?.type),
            ['攻击', '攻击', '攻击', '生命', '生命']
        )
        assert.equal(config.characters[0].echoes[0].mainStat, null)
        assert.equal(mainStatOptions(4).length > 0, true)
    })
})

describe('applyEdits', () => {
    it('回写 team 链阶、conditionProfile 与 phases.config', () => {
        const file = readProjectFile(JSON.stringify({ project: { ...project(), phases: {} } }))
        const config = initialConfig(file.project)
        config.characters[0].echoes[0].mainStat = { type: '暴击率', value: 22, unit: '%' }
        const root = applyEdits(file, config, [6, 0, 1], [5, 1, 0]) as {
            project: {
                team: { chain: number; refinement: number }[]
                conditionProfile: { chains: number[]; refinements: number[] }
                phases: { config: { data: { characters: { echoes: { mainStat: { type: string } }[] }[] } } }
            }
        }
        assert.equal(root.project.team[0].chain, 6)
        assert.equal(root.project.team[2].refinement, 0)
        assert.deepEqual(root.project.conditionProfile.chains, [6, 0, 1])
        assert.equal(root.project.phases.config.data.characters[0].echoes[0].mainStat.type, '暴击率')
    })

    it('回写参考线记点到 analysis.timings', () => {
        const file = readProjectFile(JSON.stringify({ project: { ...project(), phases: {} } }))
        const config = initialConfig(file.project)
        const root = applyEdits(
            file,
            config,
            [0, 0, 0],
            [1, 1, 1],
            [{ refLineId: 'end', label: '结束', seconds: 12.5 }]
        ) as { project: { analysis: { timings: { refLineId: string; seconds: number | null }[] } } }
        assert.deepEqual(root.project.analysis.timings, [{ refLineId: 'end', seconds: 12.5 }])
    })
})

describe('载入迁移与结果模式（与工具箱结果页同口径）', () => {
    it('v11 工程载入迁到当前 v12，保留信封且不再写默认不暴击列表', () => {
        const timeline = {
            opBlocks: [],
            refLines: [{ id: 'end', pos: 100, name: '结束' }],
            damageBlocks: [
                {
                    id: 'd1',
                    trackIndex: 0,
                    sourceType: 'op',
                    sourceId: 'o1',
                    skillHits: [],
                    nonDirectEntries: [{ name: '光噪效应', category: '效应', layers: 1, responders: [] }]
                }
            ]
        }
        const raw = {
            version: 11,
            exportedAt: 123,
            project: {
                ...project(),
                version: 11,
                phases: {
                    timeline: { locked: false, data: timeline },
                    buff: { locked: false, data: { buffSets: [] } },
                    calculation: { locked: false, data: { damageEntryBuffSetIds: {} } },
                    config: { locked: false, data: null }
                }
            }
        }
        const loaded = readProjectFile(JSON.stringify(raw))
        assert.equal(loaded.project.version, 12)
        assert.equal((loaded.root as { exportedAt?: number }).exportedAt, 123)
        assert.deepEqual(loaded.project.analysis?.noCritEntryIds ?? [], [])
        assert.deepEqual(loaded.project.analysis?.expectEntryIds ?? [], [])
        assert.equal((loaded.root as { project?: unknown }).project, loaded.project)
    })

    it('应用凹暴 / 不暴 / 未命中 / 显式期望，默认找平与工具箱一致', () => {
        const base = {
            id: 'e',
            character: '甲',
            hitName: '伤害',
            skillType: '共鸣技能',
            displayName: '伤害',
            element: '热熔',
            ratioNum: 100,
            hits: 1,
            sourceTimelineBlockId: 'd1',
            formula: 'direct',
            baseUnit: '攻击',
            damageTypes: ['热熔伤害'],
            expectedPerHit: 100,
            totalDamage: 100,
            totalDamageRaw: 100,
            nonCritPerHit: 60,
            critPerHit: 140,
            canCrit: true
        } as ResultEntry
        const effect = {
            ...base,
            id: 'eff',
            formula: 'effect',
            skillType: '效应结算',
            baseUnit: '效应系数',
            damageTypes: ['效应伤害']
        } as ResultEntry
        const direct = { ...base, id: 'direct' } as ResultEntry
        const project = (analysis: Record<string, unknown>) =>
            ({ team: [], analysis }) as Parameters<typeof applyProjectEntryModes>[1]

        const defaults = applyProjectEntryModes([effect, direct], project({}))
        assert.equal(defaults[0].totalDamage, 100)
        assert.equal(defaults[0].expectedPerHit, 100)
        assert.equal(defaults[1].totalDamage, 100)

        const explicitNoCrit = applyProjectEntryModes([effect], project({ noCritEntryIds: ['eff'] }))
        assert.equal(explicitNoCrit[0].totalDamage, 60)
        assert.equal(explicitNoCrit[0].expectedPerHit, 60)

        const overridden = applyProjectEntryModes(
            [effect, direct],
            project({
                rigCritEntryIds: ['direct'],
                expectEntryIds: ['eff']
            })
        )
        assert.deepEqual(entryModeIdsOf(project({ expectEntryIds: ['eff'] })), {
            rigCritEntryIds: [],
            noCritEntryIds: [],
            missEntryIds: [],
            expectEntryIds: ['eff']
        })
        assert.equal(overridden[0].totalDamage, 100)
        assert.equal(overridden[1].totalDamage, 140)

        const missed = applyProjectEntryModes([effect], project({ missEntryIds: ['eff'] }))
        assert.equal(missed[0].totalDamage, 0)
        assert.equal(missed[0].expectedPerHit, 0)
    })
})

describe('segmentsOf：条目覆盖不重不漏', () => {
    it('边界 / 计时后的条目进入「未落入时段」，覆盖全部条目', () => {
        const makeEntry = (id: string, source: string, total: number) =>
            ({
                id,
                sourceTimelineBlockId: source,
                totalDamage: total
            }) as never
        const entries = [
            makeEntry('a', 'op1', 10),
            makeEntry('b', 'rl1', 20),
            makeEntry('c', 'op2', 30),
            makeEntry('d', 'op3', 40)
        ]
        const project = {
            team: [],
            phases: {
                timeline: {
                    data: {
                        refLines: [
                            { id: 'r1', pos: 100, name: '第一段' },
                            { id: 'end', pos: 200, name: '结束' }
                        ],
                        opBlocks: [
                            { id: 'op1', pos: 50 },
                            { id: 'op2', pos: 200 },
                            { id: 'op3', pos: 250 }
                        ],
                        damageBlocks: [
                            { id: 'b1', sourceId: 'op1', sourceType: 'op' },
                            { id: 'b2', sourceId: 'rl1', sourceType: 'ref' },
                            { id: 'b3', sourceId: 'op2', sourceType: 'op' },
                            { id: 'b4', sourceId: 'op3', sourceType: 'op' }
                        ]
                    }
                }
            }
        } as unknown as Parameters<typeof segmentsOf>[2]
        const timings = [
            { refLineId: 'r1', label: '第一段', seconds: 10 },
            { refLineId: 'end', label: '结束', seconds: 20 }
        ]
        const result = segmentsOf(entries, timings, project)
        const ids = result.flatMap((segment) => segment.entries.map((entry) => entry.id))
        assert.deepEqual(ids.sort(), ['a', 'b', 'c', 'd'])
        assert.equal(new Set(ids).size, entries.length)
        assert.equal(
            result.reduce((sum, segment) => sum + segment.total, 0),
            100
        )
        const rest = result.find((segment) => segment.key === '__unassigned__')
        assert.ok(rest)
        assert.equal(rest.time, '未落入时段')
        assert.deepEqual(
            rest.entries.map((entry) => entry.id),
            ['b', 'c', 'd']
        )
    })
})
