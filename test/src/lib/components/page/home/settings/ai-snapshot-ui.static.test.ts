// 设置页快照弹窗与技能弹窗层契约
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const DIR = 'src/lib/components/page/home/settings'
const NOTES_MODAL = DIR + '/ai-notes-snapshot-modal.svelte'
const SCRIPTS_MODAL = DIR + '/ai-scripts-snapshot-modal.svelte'
const BODY = DIR + '/ai-snapshot-body.svelte'
const PANEL = DIR + '/ai-workspace-panel.svelte'
const SKILL_MODAL = DIR + '/ai-skill-edit-modal.svelte'
const SECTION = DIR + '/sections/ai.svelte'

test('笔记与脚本是两个独立 Modal 弹窗，且都 portal 到 body', () => {
    const notes = readFileSync(NOTES_MODAL, 'utf8')
    const scripts = readFileSync(SCRIPTS_MODAL, 'utf8')
    for (const source of [notes, scripts]) {
        assert.match(source, /<Modal/)
        assert.match(source, /use:portal/)
        assert.match(source, /backdropClose/)
        assert.match(source, /noScroll/)
        assert.match(source, /<AiSnapshotBody/)
    }
    assert.match(notes, /笔记（KV）/)
    assert.match(notes, /kind="notes"/)
    assert.match(scripts, /脚本代码/)
    assert.match(scripts, /kind="scripts"/)
    assert.notEqual(notes.replace(/notes/g, 'X'), scripts.replace(/scripts/g, 'X'))
})

test('快照弹窗：胶囊 tab 与检索框同行，竖线带上下 margin 分隔，防抖检索并高亮排序', () => {
    const body = readFileSync(BODY, 'utf8')
    assert.match(body, /<Tabs items={tabs}/)
    assert.match(body, /aria-label="检索快照"/)
    assert.match(body, /w-px shrink-0 bg-\(--theme-divider-border\)/)
    assert.match(body, /my-1\.5/)
    assert.match(body, /SNAPSHOT_SEARCH_DEBOUNCE_MS/)
    assert.match(body, /setTimeout\(\(\) => \{/)
    assert.match(body, /parseSearchTerms\(current\)/)
    assert.match(body, /sortSnapshotEntries\(scopedItems, terms\)/)
    assert.match(body, /splitHighlightSegments\(value, terms\)/)
    assert.match(body, /<mark/)
    assert.match(body, /SNAPSHOT_SCOPES/)
})

test('设置页只在打开弹窗时复制笔记与脚本快照，不在弹窗内订阅实时 store', () => {
    const panel = readFileSync(PANEL, 'utf8')
    assert.match(panel, /snapshotNotes\(\)/)
    assert.match(panel, /snapshotSandboxSnippets\(\)/)
    assert.match(panel, /<AiNotesSnapshotModal/)
    assert.match(panel, /<AiScriptsSnapshotModal/)
    assert.match(panel, /notesOpen = true/)
    assert.match(panel, /scriptsOpen = true/)
    const notes = readFileSync(NOTES_MODAL, 'utf8')
    const scripts = readFileSync(SCRIPTS_MODAL, 'utf8')
    const body = readFileSync(BODY, 'utf8')
    for (const source of [notes, scripts, body]) {
        assert.equal(source.includes('getTempNotes'), false)
        assert.equal(source.includes('getPersistNotes'), false)
        assert.equal(source.includes('getTempSandboxSnippets'), false)
        assert.equal(source.includes('getPersistSandboxSnippets'), false)
    }
})

test('工作细节不再有重复的「工作细节」说明卡，技能编辑使用独立 portal 弹窗层', () => {
    const section = readFileSync(SECTION, 'utf8')
    assert.equal(section.includes('label="工作细节"'), false)
    const skill = readFileSync(SKILL_MODAL, 'utf8')
    assert.match(skill, /use:portal/)
    assert.match(skill, /<Modal/)
    assert.match(skill, /layer="nested"/)
})
