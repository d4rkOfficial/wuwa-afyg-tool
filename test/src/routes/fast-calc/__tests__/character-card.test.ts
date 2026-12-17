// fast-calc 角色卡片与编辑弹窗契约：主界面只读卡片，链阶与词条在原生 dialog 中修改
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { formatFirstEcho, formatTriggerSets } from '$src/routes/fast-calc/utils'
import type { CharSlot } from '$lib/types/project'

const PAGE = 'src/routes/fast-calc/+page.svelte'

test('角色卡片摘要：首位声骸与触发套装文案', () => {
    const base = {
        character: '安娜',
        weapon: '魇欲',
        chain: 2,
        refinement: 1,
        triggerSets: [{ name: '熔山裂谷', pieces: 5 }],
        echoes: [
            { name: '梦魇·无常凶鹭', cost: 4 },
            { name: null, cost: 0 },
            { name: null, cost: 0 },
            { name: null, cost: 0 },
            { name: null, cost: 0 }
        ]
    } as CharSlot
    assert.equal(formatFirstEcho(base), '梦魇·无常凶鹭（4 cost）')
    const emptyEchoes = Array.from({ length: 5 }, () => ({ name: null, cost: 0 })) as unknown as CharSlot['echoes']
    assert.equal(formatFirstEcho({ ...base, echoes: emptyEchoes }), '未设置')
    assert.equal(formatTriggerSets(base.triggerSets), '熔山裂谷 5件')
    assert.equal(formatTriggerSets([]), '未配置')
})

test('主界面角色卡片只展示摘要，编辑入口打开独立原生 dialog 弹窗', () => {
    const source = readFileSync(PAGE, 'utf8')
    const teamStart = source.indexOf('<section class="fc-team">')
    const dialogStart = source.indexOf('<dialog\n            bind:this={characterEditDialog}')
    assert.equal(teamStart > 0, true)
    assert.equal(dialogStart > teamStart, true)
    const teams = source.slice(teamStart, dialogStart)
    assert.equal(teams.includes('<input'), false)
    assert.equal(teams.includes('<FcSelect'), false)
    assert.equal(teams.includes('<select'), false)
    assert.match(teams, /fc-character-card/)
    assert.match(teams, /编辑链阶与词条/)
    assert.match(teams, /fc-summary-label">武器/)
    assert.match(teams, /fc-summary-label">首位声骸/)
    assert.match(teams, /fc-summary-label">触发套装/)
    assert.match(teams, /fc-title-sub/)
    assert.match(teams, /openCharacterEditor\(charIndex\)/)
    assert.match(source, /class="fc-dialog fc-edit-dialog"/)
    assert.match(source, /characterEditDialog\.showModal\(\)/)
    assert.match(source, /bind:this={characterEditDialog}/)
    assert.match(source, /editingCharacterIndex = null/)
    const editDialog = source.slice(dialogStart, source.indexOf('</dialog>', dialogStart))
    assert.match(editDialog, /<FcSelect/)
    assert.match(editDialog, /setChain\(charIndex, value\)/)
    assert.match(editDialog, /setRefinement\(charIndex, value\)/)
    assert.match(editDialog, /setMainStat\(charIndex, slotIndex, value\)/)
})
