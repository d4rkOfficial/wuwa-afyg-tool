// fast-calc 界面契约：卡片、flex、无 Tailwind、原生 dialog、自绘下拉与滚动条、表格内部滚动
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const PAGE = 'src/routes/fast-calc/+page.svelte'
const SELECT = 'src/lib/components/page/fast-calc/fc-select.svelte'
const LAYOUT = 'src/routes/layout.css'

test('fast-calc 使用 flex 卡片布局，不使用 Tailwind 工具类或 grid', () => {
    const source = readFileSync(PAGE, 'utf8')
    const style = source.match(/<style>([\s\S]*)<\/style>/)?.[1] ?? ''
    assert.match(style, /\.fc-card \{[\s\S]*?display: flex/)
    assert.match(style, /\.fc-team \{[\s\S]*?display: flex/)
    assert.equal(style.includes('display: grid'), false)
    assert.equal(style.includes('@apply'), false)
    assert.equal(style.includes('class="flex '), false)
    assert.equal(source.includes('<h1'), false)
    assert.equal(source.includes('<h3'), false)
})

test('表格内部滚动、单元格单行、横向扩展且不带动页面滚动', () => {
    const source = readFileSync(PAGE, 'utf8')
    const style = source.match(/<style>([\s\S]*)<\/style>/)?.[1] ?? ''
    assert.match(source, /class="fc-table-scroll fc-scrollbar"/)
    assert.match(style, /\.fc-table-scroll \{[\s\S]*?max-width: 100%/)
    assert.match(style, /\.fc-table-scroll \{[\s\S]*?overflow: auto/)
    assert.match(style, /\.fc-table-scroll \{[\s\S]*?overscroll-behavior: contain/)
    assert.match(style, /\.fc-table th,\s*\.fc-table td \{[\s\S]*?white-space: nowrap/)
    assert.match(style, /\.fc-table \{[\s\S]*?width: max-content/)
    assert.match(style, /@media \(max-width: 720px\)/)
})

test('无动画，黑白卡片变量与自绘滚动条', () => {
    const source = readFileSync(PAGE, 'utf8')
    const style = source.match(/<style>([\s\S]*)<\/style>/)?.[1] ?? ''
    assert.equal(/animation\s*:/.test(style), false)
    assert.equal(/@keyframes/.test(style), false)
    assert.equal(/transition\s*:/.test(style), false)
    assert.match(style, /\.fc-dialog \{[\s\S]*?border: 0/)
    assert.match(style, /\.fc-dialog::backdrop/)
    const layout = readFileSync(LAYOUT, 'utf8')
    assert.match(layout, /\.fc-scrollbar::-webkit-scrollbar/)
    assert.match(layout, /\.fc-scrollbar \{[\s\S]*?scrollbar-width: thin/)
})

test('弹窗使用原生 dialog，下拉使用自绘 FcSelect 而非原生 select', () => {
    const source = readFileSync(PAGE, 'utf8')
    assert.match(source, /<dialog /)
    assert.equal(source.includes('<select'), false)
    assert.match(source, /<FcSelect/)
    const select = readFileSync(SELECT, 'utf8')
    assert.match(select, /aria-haspopup="listbox"/)
    assert.match(select, /role="listbox"/)
    assert.match(select, /class="fc-select-menu fc-scrollbar"/)
    assert.equal(select.includes('class="flex '), false)
})

test('Buff 拖拽与编辑器契约：删除投放区、虚线容器、卡片摘要、关闭即保存', () => {
    const phase = readFileSync('src/lib/components/page/home/buff/buff-phase.svelte', 'utf8')
    assert.match(phase, /min-h-11 min-w-0 flex-1 items-stretch gap-1 rounded-\(--radius-sm\) border border-dashed/)
    assert.match(phase, /data-buff-drop="global"/)
    assert.match(phase, /data-buff-drop="delete"/)
    assert.match(phase, /试试拖动Buff\.\.\./)
    assert.match(phase, /拖到此处并入全局/)
    assert.match(phase, /拖到此处移除全局/)
    assert.match(phase, /拖到此处删除/)
    assert.match(phase, /w-36/)
    assert.match(phase, /w-20/)
    assert.match(phase, /max-w-0/)
    assert.match(phase, /transition-\[max-width,opacity\]/)
    assert.match(phase, /transition-\[width\]/)
    assert.match(phase, /duration-\(--motion-base\)/)
    assert.match(phase, /删除所选 BUFF/)
    assert.match(phase, /requestDeleteIds\(ids\)/)
    assert.match(phase, /summarizeBuffCard/)
    const grid = readFileSync('src/lib/components/page/home/buff/buff-grid.svelte', 'utf8')
    assert.match(grid, /effectSummary\?: string/)
    assert.match(grid, /conditionSummary\?: string/)
    assert.match(grid, /作用：\{item\.effectSummary\}/)
    assert.match(grid, /条件：\{item\.conditionSummary\}/)
    assert.match(grid, /outline: 1px solid var\(--theme-accent-bg\)/)
    const editor = readFileSync('src/lib/components/page/home/buff/buff-editor-modal.svelte', 'utf8')
    assert.equal(editor.includes('oncopy'), false)
    assert.equal(editor.includes('并入全局'), false)
    assert.equal(editor.includes('移出全局'), false)
    assert.equal(editor.includes('max(8px, calc(100vw - 336px))'), true)
    assert.equal(editor.includes('leftInset'), true)
    assert.equal(editor.includes('leftWidthEffect'), true)
})
