// 助手界面的静态契约：交互分组、整体收起、渲染数量限制、步骤卡片与安全 HTML 块
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const ASSISTANT = 'src/lib/components/page/home/settings/ai-assistant.svelte'
const ACTIVITY = 'src/lib/components/page/home/settings/ai-activity-view.svelte'
const HTML_BLOCK = 'src/lib/components/page/home/settings/chat-html-block.svelte'

test('交互分组渲染数量受限，且每次交互支持整体收起/展开', () => {
    const source = readFileSync(ASSISTANT, 'utf8')
    assert.match(source, /INTERACTION_PAGE_SIZE/, '应限制每次渲染的交互数')
    assert.match(source, /interactions\.length - visibleInteractions/, '只渲染最近 N 次交互')
    assert.match(source, /visibleInteractions \+= INTERACTION_PAGE_SIZE/, '可加载更早交互')
    assert.match(source, /inter\.collapsed \? 'mdi:chevron-down' : 'mdi:chevron-up'/, '交互头部有整体展开收起按钮')
    assert.match(source, /function toggleInteraction/, '整体收起应可切换')
    assert.match(source, /inter\.collapsed/, '收起时隐藏助手步骤')
})

test('步骤以活动流组件渲染，工具卡片不直出原始 args JSON', () => {
    const source = readFileSync(ASSISTANT, 'utf8')
    assert.match(source, /{#each shownActs as activity \(activity\.id\)}/)
    assert.match(source, /<AiActivityView \{activity\} \/>/)
    assert.equal(source.includes('JSON.stringify(activity.args'), false)
    assert.equal(source.includes('JSON.stringify(tool.args'), false)
    assert.equal(source.includes('TabPanel'), false)
    const view = readFileSync(ACTIVITY, 'utf8')
    assert.match(view, /formatToolActivityDetail\(activity\)/)
    assert.match(view, /activity\.kind === 'html'/)
    assert.match(view, /toolDetail\.requestText/)
})

test('绘制块使用沙箱 iframe + CSP，模型返回值不包含 HTML 源码', () => {
    const block = readFileSync(HTML_BLOCK, 'utf8')
    assert.match(block, /buildSafeHtmlDocument\(html/)
    assert.match(block, /sandbox="allow-scripts"/)
    assert.match(block, /referrerpolicy="no-referrer"/)
    const tool = readFileSync('src/lib/ai/tools/draw.ts', 'utf8')
    assert.match(tool, /不返回 HTML 源码/)
    assert.match(tool, /MAX_DRAW_HTML_CHARS/)
    const safe = readFileSync('src/lib/ai/safe-html.ts', 'utf8')
    assert.match(safe, /default-src 'none'/)
    assert.match(safe, /connect-src 'none'/)
    assert.match(safe, /frame-src 'none'/)
    assert.equal(safe.includes('allow-same-origin'), false)
})

test('已移除危险操作确认与旧弹窗开关逻辑', () => {
    const source = readFileSync(ASSISTANT, 'utf8')
    assert.equal(source.includes('onConfirm'), false)
    assert.equal(source.includes('dangerMode'), false)
    assert.equal(source.includes('getEffectiveDangerMode'), false)
    assert.equal(source.includes('confirmCard'), false)
    assert.match(source, /onAskUser/)
    assert.match(source, /onDrawHtml/)
    assert.match(source, /onPersistConsent/)
})

test('Markdown 内容区不产生横向滚动，代码块与表格自动换行', () => {
    const source = readFileSync(ASSISTANT, 'utf8')
    assert.match(source, /:global\(\.ai-md pre\)[\s\S]*?overflow-x: hidden;[\s\S]*?white-space: pre-wrap;/)
    assert.match(source, /:global\(\.ai-md table\)[\s\S]*?table-layout: fixed;[\s\S]*?overflow-x: hidden;/)
})
