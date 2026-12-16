// 会话管理与当前会话状态弹窗的静态契约：独立 Modal、portal 到 body，助手头部无操作按钮
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const ASSISTANT = 'src/lib/components/page/home/settings/ai-assistant.svelte'
const SESSIONS = 'src/lib/components/page/home/settings/ai-sessions-modal.svelte'
const STATUS = 'src/lib/components/page/home/settings/ai-context-panel.svelte'

test('助手头部没有操作按钮，弹窗状态通过功能按钮打开', () => {
    const source = readFileSync(ASSISTANT, 'utf8')
    assert.equal(/sessionOpen|contextOpen/.test(source), false)
    assert.equal(source.includes('aria-label="上下文面板"'), false)
    assert.equal(source.includes('aria-label="历史对话"'), false)
    assert.equal(source.includes('aria-label="新建对话"'), false)
    assert.equal(source.includes('icon="mdi:history"'), false)
    assert.equal(source.includes('icon="mdi:layers-triple-outline"'), false)
    assert.equal(source.includes('aria-label="打开对话管理"'), false)
    assert.equal(source.includes('aria-label="打开当前 Agent 状态"'), false)
    const header = source.slice(
        source.indexOf('{#if interactions.length > 0 && workSummary}'),
        source.indexOf('{#if goalActive')
    )
    assert.equal(/<button/.test(header), false, '顶部仅展示摘要，不放按钮')
    assert.match(source, /<AiSessionsModal/)
    assert.match(source, /<AiContextPanel/)
})

test('会话管理与当前会话状态都使用独立 Modal 并 portal 到 body', () => {
    const sessions = readFileSync(SESSIONS, 'utf8')
    const status = readFileSync(STATUS, 'utf8')
    for (const source of [sessions, status]) {
        assert.match(source, /<Modal/)
        assert.match(source, /use:portal/)
        assert.match(source, /backdropClose/)
        assert.match(source, /noScroll/)
    }
    assert.match(sessions, /对话管理/)
    assert.match(sessions, /oncreate/)
    assert.match(status, /当前会话状态/)
})
