// 空会话状态静态契约：居中聊天框上方显示居中加粗问候语 Coconut Agent；顶部只在有内容且存在摘要时显示摘要
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const ASSISTANT = 'src/lib/components/page/home/settings/ai-assistant.svelte'

test('空会话居中显示聊天框，上方居中问候语 Coconut Agent 用实心阴影加粗', () => {
    const source = readFileSync(ASSISTANT, 'utf8')
    assert.equal(source.includes('从文字轴到整张伤害表'), false)
    assert.equal(source.includes('描述你的需求，例如编队'), false)
    assert.match(source, /Coconut Agent/)
    assert.match(
        source,
        /class="px-2\.5 pb-2 text-center text-2xl font-black tracking-tight text-\(--theme-modal-text\)\/75"/
    )
    assert.match(source, /text-shadow: 0\.45px 0 0 currentColor, -0\.45px 0 0 currentColor;/)
    assert.match(source, /bind:this=\{composerAnchor\}/)
    assert.match(
        source,
        /class=\{interactions\.length === 0 \? 'flex min-h-0 flex-1 flex-col justify-center' : 'shrink-0'\}/
    )
    assert.match(source, /\{#if interactions\.length === 0\}\s*<div\s+class="px-2\.5 pb-2 text-center text-2xl/)
    assert.match(source, /\{#if interactions\.length > 0\}\s*<!-- 状态行 -->/)
})

test('用户发送内容显示为有主题背景的聊天气泡并居右', () => {
    const source = readFileSync(ASSISTANT, 'utf8')
    assert.match(source, /class="flex min-w-0 flex-1 flex-col items-end"/)
    assert.match(source, /class="flex max-w-\[85%\] flex-col items-end gap-1\.5 rounded-2xl rounded-tr-md/)
    assert.match(source, /style="background: var\(--theme-accent-bg\); color: var\(--theme-accent-text-on-bg\);"/)
})

test('顶部只显示摘要：无 AI 图标、无标题、无交互次数，空会话不显示', () => {
    const source = readFileSync(ASSISTANT, 'utf8')
    assert.match(source, /\{#if interactions\.length > 0 && workSummary\}/)
    assert.match(
        source,
        /<div class="min-w-0 flex-1 truncate text-sm font-black tracking-tight" title=\{workSummary\}>\s*\{workSummary\}/
    )
    assert.equal(source.includes('mdi:robot-outline'), false)
    assert.equal(source.includes('${interactions.length} 次交互'), false)
})
