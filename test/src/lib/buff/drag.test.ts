// Buff 指针拖拽：落点标记解析与顶部投放区的方向 / 文案。
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { BUFF_DROP_ATTR, globalDropHintOf, globalDropTargetOf, parseBuffDropTarget } from '$lib/buff/drag'

describe('Buff 拖拽落点标记', () => {
    it('标记名与组件约定一致', () => {
        assert.equal(BUFF_DROP_ATTR, 'data-buff-drop')
    })

    it('顶部全局投放区与删除投放区', () => {
        assert.deepEqual(parseBuffDropTarget('global'), { kind: 'global' })
        assert.deepEqual(parseBuffDropTarget('delete'), { kind: 'delete' })
    })

    it('三列容器只接受 0 / 1 / 2', () => {
        assert.deepEqual(parseBuffDropTarget('column:0'), { kind: 'column', index: 0 })
        assert.deepEqual(parseBuffDropTarget('column:1'), { kind: 'column', index: 1 })
        assert.deepEqual(parseBuffDropTarget('column:2'), { kind: 'column', index: 2 })
        assert.equal(parseBuffDropTarget('column:3'), null)
        assert.equal(parseBuffDropTarget('column:-1'), null)
        assert.equal(parseBuffDropTarget('column:'), null)
        assert.equal(parseBuffDropTarget('column:1.5'), null)
        assert.equal(parseBuffDropTarget('column:x'), null)
    })

    it('作用域页签只接受两种作用域', () => {
        assert.deepEqual(parseBuffDropTarget('tab:global'), { kind: 'tab', tab: 'global' })
        assert.deepEqual(parseBuffDropTarget('tab:nonGlobal'), { kind: 'tab', tab: 'nonGlobal' })
        assert.equal(parseBuffDropTarget('tab:'), null)
        assert.equal(parseBuffDropTarget('tab:other'), null)
    })

    it('网格项保留原 key（文件夹 / Buff 前缀）', () => {
        assert.deepEqual(parseBuffDropTarget('folder:f-1'), { kind: 'item', key: 'folder:f-1' })
        assert.deepEqual(parseBuffDropTarget('buff:b-1'), { kind: 'item', key: 'buff:b-1' })
    })

    it('空值与未知标记不构成落点', () => {
        assert.equal(parseBuffDropTarget(undefined), null)
        assert.equal(parseBuffDropTarget(null), null)
        assert.equal(parseBuffDropTarget(''), null)
        assert.equal(parseBuffDropTarget('global:1'), null)
        assert.equal(parseBuffDropTarget('type:角色'), null)
    })
})

describe('顶部投放区', () => {
    it('非全局拖上来并入全局，全局拖上来移出全局', () => {
        assert.equal(globalDropTargetOf('nonGlobal'), true)
        assert.equal(globalDropTargetOf('global'), false)
    })

    it('空闲无字，拖拽中按来源给文案', () => {
        assert.equal(globalDropHintOf(false, 'nonGlobal'), '')
        assert.equal(globalDropHintOf(false, null), '')
        assert.equal(globalDropHintOf(true, null), '')
        assert.equal(globalDropHintOf(true, 'nonGlobal'), '并入全局')
        assert.equal(globalDropHintOf(true, 'global'), '移出全局')
    })
})
