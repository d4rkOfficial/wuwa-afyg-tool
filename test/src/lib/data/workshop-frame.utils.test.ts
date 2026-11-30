// 工坊 iframe 协议的纯逻辑回归：请求解析 / 工程摘要 / 应答形状。

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
    parseWorkshopFrameRequest,
    summarizeWorkshopProject,
    workshopProjectErrorReply,
    workshopProjectReply,
    workshopProjectsReply,
    workshopToolboxReply
} from '$lib/data/workshop-frame.utils'

describe('parseWorkshopFrameRequest', () => {
    it('识别三种请求', () => {
        assert.deepEqual(parseWorkshopFrameRequest({ type: 'coconut:hello' }), { type: 'coconut:hello' })
        assert.deepEqual(parseWorkshopFrameRequest({ type: 'coconut:request-projects' }), {
            type: 'coconut:request-projects'
        })
        assert.deepEqual(parseWorkshopFrameRequest({ type: 'coconut:request-project', id: 'p1' }), {
            type: 'coconut:request-project',
            id: 'p1'
        })
    })

    it('拒绝非本协议与缺 id 的消息', () => {
        const rejected = [
            null,
            undefined,
            'coconut:hello',
            42,
            [],
            {},
            { type: 'other' },
            { type: 'coconut:request-project' },
            { type: 'coconut:request-project', id: '' },
            { type: 'coconut:project', payload: {} }
        ]
        for (const data of rejected) assert.equal(parseWorkshopFrameRequest(data), null)
    })
})

describe('summarizeWorkshopProject', () => {
    it('只保留已配置的角色名，保持号位顺序', () => {
        const summary = summarizeWorkshopProject({
            id: 'p1',
            name: '长船露',
            createdAt: 1,
            team: [{ character: '长离' }, { character: null }, { character: '露帕' }]
        })
        assert.deepEqual(summary, { id: 'p1', name: '长船露', createdAt: 1, team: ['长离', '露帕'] })
    })
})

describe('应答', () => {
    it('宿主确认 / 工程列表 / 工程文件 / 失败原因', () => {
        assert.deepEqual(workshopToolboxReply(), { type: 'coconut:toolbox' })
        assert.deepEqual(workshopProjectsReply([]), { type: 'coconut:projects', projects: [] })
        assert.deepEqual(workshopProjectReply('p1', { name: 'x', fileText: '{}' }), {
            type: 'coconut:project',
            id: 'p1',
            payload: { name: 'x', fileText: '{}' }
        })
        assert.deepEqual(workshopProjectErrorReply('p1', '没有这个工程'), {
            type: 'coconut:project',
            id: 'p1',
            error: '没有这个工程'
        })
    })
})
