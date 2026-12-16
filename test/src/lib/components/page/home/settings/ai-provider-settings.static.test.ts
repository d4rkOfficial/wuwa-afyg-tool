// 提供商配置与设置弹窗静态契约
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const SETTINGS = 'src/lib/components/page/home/settings/settings-modal.svelte'
const SECTION = 'src/lib/components/page/home/settings/sections/ai.svelte'
const PROFILE_MODAL = 'src/lib/components/page/home/settings/ai-profile-edit-modal.svelte'
const PICKER = 'src/lib/components/page/home/settings/ai-model-picker-modal.svelte'

test('Agent 设置拆分为配置文件与工作细节', () => {
    const settings = readFileSync(SETTINGS, 'utf8')
    assert.match(settings, /label: '配置文件'/)
    assert.match(settings, /label: '工作细节'/)
    assert.equal(settings.includes('接入配置'), false)
    assert.equal(settings.includes('提示词 \/ 技能 \/ 笔记'), false)
    const section = readFileSync(SECTION, 'utf8')
    assert.match(section, /提供商配置文件/)
    assert.match(section, /尚未扫描模型/)
    assert.equal(section.includes('p\.model}'), false)
    assert.equal(section.includes('工作细节'), true)
})

test('提供商编辑支持自定义请求头、默认 OpenCode 头、模型列表扫描与手动添加', () => {
    const source = readFileSync(PROFILE_MODAL, 'utf8')
    assert.match(source, /自定义请求头/)
    assert.match(source, /默认 OpenCode 头/)
    assert.match(source, /DEFAULT_OPENCODE_HEADERS/)
    assert.match(source, /handleScanModels/)
    assert.match(source, /scanProviderModels/)
    assert.match(source, /扫描模型列表/)
    assert.match(source, /addManualModels/)
    assert.match(source, /模型列表/)
    assert.equal(source.includes('思考强度'), false)
})

test('聊天框模型与思考强度弹窗：上部分思考强度、下部分按提供商折叠模型且默认展开第一个', () => {
    const source = readFileSync(PICKER, 'utf8')
    assert.match(source, /<Modal/)
    assert.match(source, /use:portal/)
    assert.match(source, /THINKING_LEVELS/)
    assert.match(source, /THINKING_LABELS/)
    assert.match(source, /setSessionThinkingLevel/)
    assert.match(source, /setSessionModel/)
    assert.match(source, /list\.length > 0 \? \{ \[list\[0\]\.id\]: true \} : \{\}/)
    assert.match(source, /chevron-down' : 'mdi:chevron-right'/)
    assert.match(source, /profile\.models as model/)
    assert.match(source, /思考强度[\s\S]*模型选择/)
})

test('思考强度档位文案为不思考、低、中、高', async () => {
    const { THINKING_LABELS, THINKING_LEVELS } = await import('$lib/ai/thinking')
    assert.deepEqual(
        THINKING_LEVELS.map((level) => THINKING_LABELS[level]),
        ['不思考', '低', '中', '高']
    )
})
