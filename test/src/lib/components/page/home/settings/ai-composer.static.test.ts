// composer 的布局契约：功能按钮在输入框外上方展开（带 slide 动画、自适应图文），附件卡片在输入框外正上方
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const COMPOSER = 'src/lib/components/page/home/settings/ai-composer.svelte'
const ASSISTANT = 'src/lib/components/page/home/settings/ai-assistant.svelte'

test('底部三个按钮：左侧功能按钮外框是上下文圆圈，右侧模型切换弹窗，最右发送或停止', () => {
    const source = readFileSync(COMPOSER, 'utf8')
    assert.match(source, /class="@container /)
    assert.match(source, /<AiUsageRing/)
    assert.match(source, /used={lastPromptTokens}/)
    assert.match(source, /total={config\.contextWindow}/)
    assert.match(source, /onclick=\{\(\) => \(functionOpen = !functionOpen\)\}/)
    assert.match(source, /onclick=\{\(\) => \(modelPickerOpen = true\)\}/)
    assert.match(source, /<AiModelPickerModal/)
    assert.match(source, /onclick=\{\(\) => \(busy \? onstop\(\) : submit\(\)\)\}/)
    assert.match(source, /DOCUMENT_ACCEPT_ATTR/)
    assert.match(source, /resolveAiConfig/)
    assert.equal(source.includes('openMenu'), false)
    assert.equal(source.includes('DANGER_MODE_OPTIONS'), false)
})

test('三个功能按钮在输入框外上方、靠左、按宽度切换图文密度并带展开收起动画', () => {
    const source = readFileSync(COMPOSER, 'utf8')
    assert.match(source, /transition:slide\|local=\{slideParams\(MOTION_MS\.base\)\}/)
    assert.match(source, /functionDensity = width > 420 \? 'full' : width > 310 \? 'text' : 'icon'/)
    assert.match(source, /functionDensity !== 'text'/)
    assert.match(source, /functionDensity !== 'icon'/)
    assert.match(source, /class="flex items-center justify-start gap-1\.5 pb-1\.5"/)
    assert.match(source, /上传图片\/文档/)
    assert.match(source, /管理会话/)
    assert.match(source, /当前会话状态/)
    assert.match(source, /onclick=\{openUpload\}/)
    assert.match(source, /onclick=\{openSessions\}/)
    assert.match(source, /onclick=\{openStatus\}/)
    const panelIdx = source.indexOf('{#if functionOpen}')
    const chatIdx = source.indexOf('data-sf="widget"')
    assert.ok(panelIdx > 0 && chatIdx > panelIdx, '功能按钮需位于输入框外且在其上方')
    assert.match(readFileSync(ASSISTANT, 'utf8'), /pending=\{hasPendingCard \? pendingCard : undefined\}/)
})

test('附件卡片位于输入框外正上方，正方形且右上角有移除按钮', () => {
    const source = readFileSync(COMPOSER, 'utf8')
    const attachIdx = source.indexOf('{#if draftImages.length > 0 || draftDocuments.length > 0}')
    const chatIdx = source.indexOf('data-sf="widget"')
    assert.ok(attachIdx > 0 && chatIdx > attachIdx, '附件需位于输入框外正上方')
    assert.match(source, /class="size-16 overflow-hidden rounded-xl border"/)
    assert.match(source, /class="flex size-16 flex-col items-center justify-center/)
    assert.equal((source.match(/absolute -top-1\.5 -right-1\.5 flex size-5/g) ?? []).length, 2)
    assert.match(source, /placeholder="描述你的需求。"/)
    const assistant = readFileSync(ASSISTANT, 'utf8')
    assert.match(assistant, /onOpenSessions=\{\(\) => \(sessionsOpen = true\)\}/)
    assert.match(assistant, /onOpenStatus=\{\(\) => \(statusOpen = true\)\}/)
})

test('输入框默认 1 行、随行数增高，最多显示 5 行并在第 6 行前内部滚动', () => {
    const source = readFileSync(COMPOSER, 'utf8')
    assert.match(source, /const maxHeight = lineHeight \* 5 \+ padding/)
    assert.match(source, /const minHeight = lineHeight \+ padding/)
    assert.match(source, /el\.style\.overflowY = el\.scrollHeight > maxHeight \? 'auto' : 'hidden'/)
    assert.match(source, /rows="1"/)
})

test('输入第一条内容时聊天框位置变化有动画', () => {
    const assistant = readFileSync(ASSISTANT, 'utf8')
    assert.match(assistant, /pendingComposerMove = true/)
    assert.match(assistant, /bind:this=\{composerAnchor\}/)
    assert.match(assistant, /composerAnchor\.animate\(/)
    assert.match(assistant, /duration: MOTION_MS\.base/)
})

test('粘贴纯文本按上传文档处理，文档读取限制在 txt/md/js/ts', () => {
    const source = readFileSync(COMPOSER, 'utf8')
    assert.match(source, /const onPaste = \(e: ClipboardEvent\)/)
    assert.match(source, /makePastedDocument\(text/)
    assert.match(source, /MAX_DOCUMENTS/)
    const docs = readFileSync('src/lib/ai/documents.ts', 'utf8')
    assert.match(docs, /\['\.txt', '\.md', '\.js', '\.ts'\]/)
})
