/**
 * @desc Buff 列表拖拽的纯逻辑部分（界面只负责从 DOM 读出「目标父容器的行序列」与落点下标）。
 *
 * 列表是**派生**的：二级目录按链/阶条件算、三级数字目录按名字算，目录顺序也由名字自然序决定，
 * 所以拖拽唯一能改变的是 `BuffConf[]` 的相对顺序；而渲染顺序里只有「同一父容器内的行」受数组顺序影响
 * —— 于是把一次拖拽归一为：「把一个拖拽单元（单个 Buff / 数字目录整组）搬到某个父容器行序列的指定插入位」。
 */

/** @desc 拖拽单元种类：item=单个 Buff 条目；folder=数字前后缀目录（整组成员一起搬） */
export type BuffDragMode = 'item' | 'folder'

/** @desc 作用域：非全局 / 全局 */
export type BuffScopeTab = 'global' | 'nonGlobal'

/**
 * @desc 指针拖拽落点标记的属性名。
 *
 * 拖拽由指针事件驱动：落点靠 `document.elementFromPoint` 找最近的带此标记的元素。
 * Windows Tauri WebView2 的宿主进程接管 OS 拖放，页内 HTML5 拖放的 `dragover` / `drop`
 * 不派发；指针事件不受该接管影响。
 */
export const BUFF_DROP_ATTR = 'data-buff-drop'

/** @desc 拖拽落点：网格项 / 三列容器 / 作用域页签 / 顶部全局投放区 */
export type BuffDropTarget =
    | { kind: 'item'; key: string }
    | { kind: 'column'; index: 0 | 1 | 2 }
    | { kind: 'tab'; tab: BuffScopeTab }
    | { kind: 'global' }
    | { kind: 'delete' }

/**
 * @desc 解析 `data-buff-drop` 标记。
 *
 * | 标记 | 落点 |
 * | ---- | ---- |
 * | `global` | 顶部全局投放区 |
 * | `delete` | 顶部删除投放区 |
 * | `column:0..2` | 第 1~3 列 |
 * | `tab:global` / `tab:nonGlobal` | 作用域页签 |
 * | `folder:<id>` / `buff:<id>` | 网格项（key 原样保留） |
 *
 * 空值、越界列号、未知作用域与未知前缀一律返回 null（不构成落点）。
 */
export const parseBuffDropTarget = (value: string | null | undefined): BuffDropTarget | null => {
    if (!value) return null
    if (value === 'global') return { kind: 'global' }
    if (value === 'delete') return { kind: 'delete' }
    const column = /^column:([012])$/.exec(value)
    if (column) return { kind: 'column', index: Number(column[1]) as 0 | 1 | 2 }
    if (value.startsWith('column:')) return null
    const tab = /^tab:(global|nonGlobal)$/.exec(value)
    if (tab) return { kind: 'tab', tab: tab[1] as BuffScopeTab }
    if (value.startsWith('tab:')) return null
    if (value.startsWith('folder:') || value.startsWith('buff:')) return { kind: 'item', key: value }
    return null
}

/** @desc 顶部投放区的目标：来源在非全局 → 并入全局；来源在全局 → 移出全局 */
export const globalDropTargetOf = (sourceTab: BuffScopeTab): boolean => sourceTab === 'nonGlobal'

/** @desc 顶部投放区文案：空闲无字，拖拽中按来源给出去向（拖拽来源未知时也给不出方向，按无字处理） */
export const globalDropHintOf = (dragging: boolean, sourceTab: BuffScopeTab | null): string => {
    if (!dragging || !sourceTab) return ''
    return globalDropTargetOf(sourceTab) ? '并入全局' : '移出全局'
}

/** @desc 一次拖拽的落点描述 */
export interface BuffDragOrderInput {
    /** @desc 顺序真源：当前全部 Buff 的 id（数组顺序即各容器内行的相对顺序） */
    orderedIds: readonly string[]
    /** @desc 目标父容器的直接行 id 序列（DOM 顺序，可含拖拽单元自身的行） */
    parentRowIds: readonly string[]
    /** @desc 被搬运的 id（item=单个 / folder=整组） */
    unitIds: readonly string[]
    /** @desc 目标插入位：在「父容器行序列去掉拖拽单元」后的下标（0..n，n=插到末尾） */
    dropIdx: number
}

/** @desc 拖拽单元在「父容器行序列」中的起始下标（= 不移动时的落点下标）；单元不在该容器里（数字目录整组搬）返回 -1 */
export const dragBlockIndex = (parentRowIds: readonly string[], unitIds: readonly string[]): number => {
    const unit = new Set(unitIds)
    let count = 0
    for (const id of parentRowIds) {
        if (unit.has(id)) return count
        count++
    }
    return -1
}

/**
 * @desc 计算拖拽后的新顺序；以下情况返回 null（等价于「顺序不变」）：
 * - dropIdx 非法（负数 = 没产生有效落点，例如拖出列表或原地松开）
 * - 拖拽单元不在当前数据里（找不到可搬运的 id）
 * - 目标父容器没有任何可作锚点的行
 * - 算出来的顺序与现有顺序完全一致
 */
export const computeDraggedOrder = (input: BuffDragOrderInput): string[] | null => {
    const { orderedIds, parentRowIds, unitIds, dropIdx } = input
    if (!Number.isInteger(dropIdx) || dropIdx < 0) return null
    const unit = new Set(unitIds)
    const moved = orderedIds.filter((id) => unit.has(id))
    if (moved.length === 0) return null
    const rest = orderedIds.filter((id) => !unit.has(id))
    const targets = parentRowIds.filter((id) => !unit.has(id))
    if (targets.length === 0) return null
    // 落点在末尾时插到最后一个锚点行之后
    const before = dropIdx < targets.length ? targets[dropIdx] : null
    const anchor = before ?? targets[targets.length - 1]
    const at = rest.indexOf(anchor)
    if (at < 0) return null
    const insertAt = before === null ? at + 1 : at
    const next = [...rest.slice(0, insertAt), ...moved, ...rest.slice(insertAt)]
    return next.every((id, i) => id === orderedIds[i]) ? null : next
}
