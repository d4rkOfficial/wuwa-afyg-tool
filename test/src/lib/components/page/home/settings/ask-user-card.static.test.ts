// 提问卡静态契约：只有填空题与最多 10 行 × 3 列的表格
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const CARD = 'src/lib/components/page/home/settings/ask-user-card.svelte'

test('填空卡只有文本输入，不出是否题/选择题选项', () => {
    const source = readFileSync(CARD, 'utf8')
    assert.match(source, /request\.kind === 'fill'/)
    assert.match(source, /bind:value=\{fillDraft\[id\]\}/)
    assert.equal(source.includes('type="radio"'), false)
    assert.equal(source.includes('type="checkbox"'), false)
    assert.equal(source.includes('BOOLEAN_TABS'), false)
})

test('表格卡最多 10 行、编辑提交并在达到上限后禁用添加行', () => {
    const source = readFileSync(CARD, 'utf8')
    assert.match(source, /request\.kind === 'table'/)
    assert.match(source, /MAX_TABLE_ROWS/)
    assert.match(source, /bind:value=\{row\[ci\]\}/)
    assert.match(source, /tableDraft\.length < MAX_TABLE_ROWS/)
    assert.match(source, /onDestroy/)
})
