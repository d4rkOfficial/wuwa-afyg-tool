// 分享源默认列表静态契约：本地部署也包含线上椰果工坊，并兼容旧持久化数据补齐
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const SOURCE = 'src/lib/data/workshop.svelte.ts'

test('默认分享源包含当前工坊、线上工坊与鸣算屋转接器', () => {
    const source = readFileSync(SOURCE, 'utf8')
    assert.equal(source.includes("import { DEFAULT_WORKSHOP_BASE, SHARE_BASE } from '$lib/api/consts'"), true)
    assert.equal(source.includes('new Set([DEFAULT_WORKSHOP_BASE, SHARE_BASE, WUWACALC_CONV_BASE])'), true)
    const constants = readFileSync('src/lib/api/consts.ts', 'utf8')
    assert.equal(constants.includes("SHARE_BASE = 'https://wuwa-afyg-share.200503.xyz'"), true)
    assert.equal(constants.includes("DEV_WORKSHOP_BASE = 'http://localhost:3000'"), true)
})

test('旧分享源持久化数据缺失线上工坊时补齐一次', () => {
    const source = readFileSync(SOURCE, 'utf8')
    assert.equal(source.includes('onlineShareAdded?: boolean'), true)
    assert.equal(source.includes('!saved.data.onlineShareAdded'), true)
    assert.equal(source.includes('instances = [...instances, { id: `ws-${Date.now()}`, url: SHARE_BASE }]'), true)
    assert.equal(source.includes('onlineShareAdded: true'), true)
})
