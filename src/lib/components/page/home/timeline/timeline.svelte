<script lang="ts">
    import CachedImage from '$lib/components/ui/cached-image.svelte'
    import { untrack } from 'svelte'
    import type { ComponentsProps } from '$lib/types'
    import type { CharSlot } from '$lib/types/project'
    import type { TimelineData } from '$lib/calc/timeline.types'
    import {
        init,
        getRefLines,
        getOpBlocks,
        getDamageBlocks,
        getLocked,
        getUiBtnIcons,
        getEditingId,
        getEditValue,
        setEditingId,
        setEditValue,
        getTimingRefLineIds,
        getDraggingId,
        getDragBlockId,
        getDragBlockVisualPositions,
        getIsGroupDrag,
        getBlockWidths,
        getCharIconMap,
        getBlockMenu,
        getEditingBlockId,
        getEditingBlockDesc,
        setEditingBlockId,
        setEditingBlockDesc,
        getContextMenu,
        getTrackMenu,
        getTRACKS,
        getTableWidth,
        getMaxPos,
        vx,
        damageBlockLeft,
        getDamageBlocksStacked,
        getSegments,
        elementColor,
        startDrag,
        startBlockDrag,
        onDrag,
        onBlockDrag,
        stopDrag,
        stopBlockDrag,
        confirmEdit,
        confirmBlockDesc,
        handleBlockDblclick,
        setBlockWidths,
        setContextMenu,
        setTrackMenu,
        setBlockMenu,
        getMultiBlockMenu,
        setMultiBlockMenu,
        reflowTrack,
        getSelectedBlockIds,
        getSelectedRefLineIds,
        getSelectionRect,
        toggleBlockSelection,
        toggleRefLineSelection,
        clearBlockSelection,
        startSelectionRect,
        updateSelectionRect,
        endSelectionRect,
        removeSelection,
        undo,
        redo,
        copySelection,
        cutSelection,
        pasteSelection,
        selectAll,
        setPointerX,
        hasClipboard,
        getQuickMode,
        getQuickCharIndex,
        toggleQuickMode,
        enterQuickMode,
        quickInput,
        quickUndoLast,
        quickAddRefLine,
        quickEditLastDesc,
        quickOpenLastBind,
        cycleQuickSpecial,
        getLastQuickOpBlockId,
        openNonDirectPicker,
        getSkillPickerBlockId,
        getNonDirectPickerBlockId,
        getBlockKeyPickerId,
        applySkillHits,
        applyNonDirectEntries,
        setQuickCharIndex
    } from '$lib/project/timeline.store.svelte'
    import { remapDuplicatedDamageBuffs } from '$lib/project/calculation.store.svelte'
    import { SIDE_PAD, NON_DIRECT_ELEMENT, GAMEPAD_BUTTONS } from '$lib/timeline/consts'
    import type { OpBlock, DamageBlock } from '$lib/calc/timeline.types'
    import ContextMenu from './timeline-menus.svelte'
    import SkillPicker from './skill-picker.svelte'
    import NonDirectPicker from './non-direct-picker.svelte'
    import DamageList from './damage-list.svelte'
    import { getKeyMapEntries, getDefaultBlockKey } from '$lib/data/keymap.svelte'
    import { getActiveId } from '$lib/data/project.svelte'
    import { attachSessionScroll } from '$lib/data/view-session'
    import { getGpuAccel } from '$lib/data/render-prefs.svelte'
    import { getInputShortcutId, getShortcutKey, normalizeShortcutEvent } from '$lib/data/shortcuts.svelte'
    import { addToast } from '$lib/data/toast.svelte'
    import { blockStyle as blockStyleOf, refLineLeft as refLineLeftOf } from './timeline-styles.utils'
    import TimelineDamageOverlay from './timeline-damage-overlay.svelte'
    import QuickInputBar from './quick-input-bar.svelte'

    interface Props extends ComponentsProps {
        team: [CharSlot, CharSlot, CharSlot]
        locked: boolean
        data: TimelineData | null
        onupdate: (data: TimelineData) => void
    }

    let { team, locked, data, onupdate, class: className, style: styleProp }: Props = $props()

    let timelineEl: HTMLDivElement | undefined = $state()
    let editInput: HTMLInputElement | undefined = $state()
    let blockEditInput: HTMLInputElement | undefined = $state()
    // 长按 Enter：非直伤配置触发（定时器 + 标记，短按松开执行倍率绑定）
    let enterHoldTimer: ReturnType<typeof setTimeout> | null = null
    let enterLongPressed = false
    // 最近一次 Enter 按下是否来自输入框（备注编辑 Enter 保存后不应触发倍率绑定/长按定时器）
    let enterFromInput = false

    let uiBtnIconMap = $derived(new Map(getUiBtnIcons()))
    /** @desc 已配置时间记点的参考线 id：标签放大加粗，一眼区分「会切段」的线 */
    let timingRefLineIds = $derived(getTimingRefLineIds())
    // 手柄图标（游戏原生，blockKey 为手柄 id 时使用）
    const gamepadIconMap = new Map(GAMEPAD_BUTTONS.filter((b) => b.icon).map((b) => [b.id, b.icon as string]))
    // 查找索引：伤害层每帧渲染走 O(1) 查表（避免逐块 find）
    let teamByChar = $derived(new Map(team.map((s) => [s.character ?? '', s])))
    let opBlockById = $derived(new Map(getOpBlocks().map((b) => [b.id, b])))
    let damageStack = $derived(getDamageBlocksStacked())
    // GPU 合成加速：开启时拖拽/动画用 transform 定位（合成层），关闭回退 left/top 布局定位
    const gpuAccel = $derived(getGpuAccel())

    function blockStyle(block: OpBlock, highlighted: boolean, dimmed: boolean, isDragTarget: boolean): string {
        return blockStyleOf(
            block.pos,
            getDragBlockVisualPositions()[block.id] ?? block.pos,
            highlighted,
            dimmed,
            isDragTarget,
            gpuAccel
        )
    }

    function refLineLeft(id: string, pos: number): string {
        return refLineLeftOf(vx(id, pos), pos, gpuAccel)
    }

    /** @desc 伤害块叠层已抽成 `./timeline-damage-overlay.svelte`，其高度由该组件自行派生 */

    $effect(() => {
        data
        onupdate
        team
        locked
        untrack(() => init(data, onupdate, team, locked))
    })

    /** @desc 视角记忆所属工程：本组件随工程切换重挂载（+page 的 `{#key activeProject.id}`），取挂载时的活动工程即可 */
    const sessionProjectId = getActiveId()
    /** @desc 时间轴横向滚动位置（切页签/切工程再回来时回到上次的视野） */
    $effect(() => {
        const el = timelineEl
        if (!el) return
        return attachSessionScroll(el, sessionProjectId, 'timeline', 'timeline')
    })

    $effect(() => {
        if (getEditingId()) editInput?.focus()
    })
    $effect(() => {
        if (getEditingBlockId()) blockEditInput?.focus()
    })

    // 卸载时清掉长按定时器，并提交/结束未完成的触摸拖拽
    $effect(() => () => {
        clearTouchPress()
        if (!touchDragging) return
        touchDragging = false
        stopDrag()
        stopBlockDrag()
    })

    const onWindowMouseDown = (e: MouseEvent) => {
        // 触摸长按后浏览器补发的合成 mousedown：忽略，避免立刻关掉长按打开的菜单/重复启动拖拽
        if (suppressTouchCompat()) return
        const target = e.target as HTMLElement
        if (getContextMenu() && !target.closest('[data-context-menu]')) setContextMenu(null)
        if (getMultiBlockMenu() && !target.closest('[data-context-menu]')) setMultiBlockMenu(null)
        if (getTrackMenu() && !target.closest('[data-track-menu]')) setTrackMenu(null)
        if (getBlockMenu() && !target.closest('[data-block-menu]')) setBlockMenu(null)
        const trackEl = target.closest<HTMLElement>('[data-track-index]')
        if (getLocked()) return
        if (timelineEl && target.closest('[data-block]')) {
            if (e.button === 0 && !e.ctrlKey) {
                const clickedId = (target.closest('[data-block]') as HTMLElement)?.dataset.block ?? ''
                if (!getSelectedBlockIds()[clickedId]) clearBlockSelection()
            }
            return
        }
        if (timelineEl && target.closest('[data-ref-line]')) {
            if (e.button === 0 && !e.ctrlKey) {
                const clickedId = (target.closest('[data-ref-line]') as HTMLElement)?.dataset.refLine ?? ''
                if (!getSelectedRefLineIds()[clickedId]) clearBlockSelection()
            }
            return
        }
        if (timelineEl && trackEl && !target.closest('.sticky') && !e.ctrlKey) {
            const rect = timelineEl.getBoundingClientRect()
            const scrollL = timelineEl.scrollLeft
            const mx = e.clientX - rect.left + scrollL - 80
            if (mx >= 0) startSelectionRect(mx)
        }
    }

    // 时间轴视口度量缓存：mousemove 每帧读取（避免 layout 读），在滚动/尺寸变化时刷新
    let tlMetrics = $state({ left: 0, top: 0, width: 0, height: 0, scrollLeft: 0 })

    function refreshTimelineMetrics() {
        if (!timelineEl) return
        const r = timelineEl.getBoundingClientRect()
        tlMetrics = {
            left: r.left,
            top: r.top,
            width: r.width,
            height: r.height,
            scrollLeft: timelineEl.scrollLeft
        }
    }

    $effect(() => {
        timelineEl
        refreshTimelineMetrics()
        const obs = new ResizeObserver(refreshTimelineMetrics)
        if (timelineEl) obs.observe(timelineEl)
        return () => obs.disconnect()
    })

    const onWindowMouseMove = (e: MouseEvent) => {
        if (suppressTouchCompat() || !timelineEl) return
        const rect = tlMetrics
        const rawX = contentXOf(e.clientX)
        if (e.clientX >= rect.left && e.clientX <= rect.left + rect.width) {
            setPointerX(rawX)
        }
        if (getSelectionRect()) {
            updateSelectionRect(rawX)
        }
        onDrag(rawX)
        onBlockDrag(rawX)
    }

    const onWindowMouseUp = () => {
        if (suppressTouchCompat()) return
        endSelectionRect()
        stopDrag()
        stopBlockDrag()
    }

    const onWindowMouseLeave = () => {
        stopDrag()
        stopBlockDrag()
    }

    const onWheel = (e: WheelEvent) => {
        if (!timelineEl) return
        e.preventDefault()
        timelineEl.scrollLeft += e.deltaY
        refreshTimelineMetrics()
    }

    // 块宽测量批量提交：首帧 N 个块各自 setBlockWidth 会触发 N 次整表重排
    // （damageStack $derived 随每次写重算）；先入 pending，微任务统一写一次 store。
    // 注：伤害块的同类批处理随 `./timeline-damage-overlay.svelte` 一起搬走了（两者读写不同字段）。
    let pendingBlockWidths = new Map<string, number>()
    let widthFlushScheduled = false

    function scheduleWidthFlush() {
        if (widthFlushScheduled) return
        widthFlushScheduled = true
        queueMicrotask(() => {
            widthFlushScheduled = false
            if (pendingBlockWidths.size === 0) return
            setBlockWidths(Object.fromEntries(pendingBlockWidths))
            pendingBlockWidths.clear()
        })
    }

    function measureWidth(node: HTMLElement, blockId: string) {
        const set = () => {
            pendingBlockWidths.set(blockId, node.offsetWidth)
            scheduleWidthFlush()
        }
        set()
        const ro = new ResizeObserver(set)
        return { destroy: () => ro.disconnect() }
    }

    function blockIconKey(block: OpBlock): string {
        const entry = getKeyMapEntries().find((e) => getDefaultBlockKey(e.id) === block.key)
        return entry ? entry.blockKey : block.key
    }

    function onTrackContextMenu(e: MouseEvent, i: number) {
        // 触摸长按落在空白轨道：不弹「添加操作块/创建参考线」菜单，也不让浏览器弹原生菜单
        if (isTouchContextMenu(e)) return
        if (getQuickMode() || i >= getTRACKS().length - 1 || !timelineEl || getLocked()) return
        const rect = timelineEl.getBoundingClientRect()
        const scrollL = timelineEl.scrollLeft
        const x = e.clientX - rect.left + scrollL - 80
        const pos2 = Math.max(SIDE_PAD, Math.min(getMaxPos(), x))
        setTrackMenu({ x: e.clientX, y: e.clientY, trackIndex: i, pos: pos2 })
    }

    const isCoarsePointer = () => typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches

    /** @desc 触摸触发的 contextmenu（长按）不走桌面右键菜单，改由指针长按处理；鼠标/键盘右键保持原样 */
    const isTouchContextMenu = (e: MouseEvent) => {
        if (isCoarsePointer()) return true
        return (e as PointerEvent).pointerType === 'touch'
    }

    /** @desc 视口坐标 → 时间轴内容坐标（mousemove 与触摸拖拽共用） */
    const contentXOf = (clientX: number) => clientX - tlMetrics.left + tlMetrics.scrollLeft - 80

    // ── 触摸长按 ──
    const TOUCH_LONG_PRESS_MS = 500
    const TOUCH_MOVE_TOLERANCE_PX = 10
    // 长按后浏览器补发的合成 mousedown/mouseup/click 抑制窗口
    const TOUCH_COMPAT_SUPPRESS_MS = 400

    interface TouchPress {
        pointerId: number
        kind: 'blank' | 'block' | 'ref'
        id: string | null
        startClientX: number
        startClientY: number
        source: PointerEvent
        timer: ReturnType<typeof setTimeout> | null
        longPressed: boolean
        dragging: boolean
    }

    let touchPress: TouchPress | null = null
    let touchCompatSuppressUntil = 0
    // 触摸拖拽中：阻止 touchmove 默认滚动，否则浏览器接管手势并 pointercancel 中断拖拽
    let touchDragging = false

    const suppressTouchCompat = () => Date.now() < touchCompatSuppressUntil

    const clearTouchPress = () => {
        if (touchPress?.timer) clearTimeout(touchPress.timer)
        touchPress = null
    }

    /** @desc 关闭其它浮层：桌面右键前有 window mousedown 兜底，触摸长按没有 */
    const closeTimelineMenus = () => {
        setContextMenu(null)
        setTrackMenu(null)
        setBlockMenu(null)
        setMultiBlockMenu(null)
    }

    const openBlockMenuAt = (clientX: number, clientY: number, blockId: string) => {
        closeTimelineMenus()
        const selected = getSelectedBlockIds()
        if (Object.keys(selected).length > 1 && selected[blockId]) {
            setMultiBlockMenu({ x: clientX, y: clientY })
        } else {
            toggleBlockSelection(blockId, false)
            setBlockMenu({ x: clientX, y: clientY, blockId })
        }
    }

    const openRefMenuAt = (clientX: number, clientY: number, refId: string) => {
        closeTimelineMenus()
        const selectedRefs = getSelectedRefLineIds()
        const selectedBlocks = getSelectedBlockIds()
        const totalSelected = Object.keys(selectedRefs).length + Object.keys(selectedBlocks).length
        if (totalSelected > 1 && selectedRefs[refId]) {
            setMultiBlockMenu({ x: clientX, y: clientY })
        } else {
            toggleRefLineSelection(refId, false)
            setContextMenu({ x: clientX, y: clientY, id: refId })
        }
    }

    function onBlockContextMenu(e: MouseEvent, blockId: string) {
        if (isTouchContextMenu(e)) {
            e.preventDefault()
            return
        }
        if (getQuickMode() || getLocked()) return
        const target = e.target as HTMLElement
        if (target.closest('input, textarea, [contenteditable]')) return
        e.preventDefault()
        e.stopPropagation()
        openBlockMenuAt(e.clientX, e.clientY, blockId)
    }

    function onRefContextMenu(e: MouseEvent, refId: string) {
        if (isTouchContextMenu(e)) {
            e.preventDefault()
            return
        }
        if (getQuickMode() || getLocked()) return
        e.preventDefault()
        e.stopPropagation()
        openRefMenuAt(e.clientX, e.clientY, refId)
    }

    /** @desc 长按命中块/线时启动拖拽：复用 store 的 startBlockDrag/startDrag（指针事件就是 MouseEvent 子类） */
    const startTouchDrag = (press: TouchPress) => {
        if (!press.id) return
        if (press.kind === 'block') {
            startBlockDrag(press.source, press.id, contentXOf(press.startClientX))
            press.dragging = getDragBlockId() === press.id
        } else {
            startDrag(press.source, press.id)
            press.dragging = getDraggingId() === press.id
        }
        touchDragging = press.dragging
    }

    const endTouchDrag = (press: TouchPress) => {
        if (!press.dragging) return
        press.dragging = false
        touchDragging = false
        stopDrag()
        stopBlockDrag()
    }

    const onTouchLongPress = (press: TouchPress) => {
        if (touchPress !== press) return
        press.timer = null
        press.longPressed = true
        // 空白长按：不弹创建菜单
        if (press.kind === 'blank' || !press.id) return
        if (getQuickMode()) {
            startTouchDrag(press)
            return
        }
        if (getLocked()) return
        if (press.kind === 'block') openBlockMenuAt(press.startClientX, press.startClientY, press.id)
        else openRefMenuAt(press.startClientX, press.startClientY, press.id)
    }

    const onWindowPointerDown = (e: PointerEvent) => {
        if (e.pointerType !== 'touch' || !e.isPrimary || e.button !== 0) return
        if (!timelineEl) return
        const target = e.target as HTMLElement | null
        if (!target || !timelineEl.contains(target)) return
        if (target.closest('input, textarea, [contenteditable]')) return
        refreshTimelineMetrics()
        if (touchPress) endTouchDrag(touchPress)
        clearTouchPress()
        const refEl = target.closest<HTMLElement>('[data-ref-line]')
        const blockEl = target.closest<HTMLElement>('[data-block]')
        const kind: TouchPress['kind'] = refEl ? 'ref' : blockEl ? 'block' : 'blank'
        const id = refEl?.dataset.refLine ?? blockEl?.dataset.block ?? null
        const press: TouchPress = {
            pointerId: e.pointerId,
            kind,
            id,
            startClientX: e.clientX,
            startClientY: e.clientY,
            source: e,
            timer: null,
            longPressed: false,
            dragging: false
        }
        press.timer = setTimeout(() => onTouchLongPress(press), TOUCH_LONG_PRESS_MS)
        touchPress = press
    }

    const onWindowPointerMove = (e: PointerEvent) => {
        const press = touchPress
        if (!press || e.pointerId !== press.pointerId) return
        if (!press.longPressed) {
            const moved = Math.abs(e.clientX - press.startClientX) + Math.abs(e.clientY - press.startClientY)
            if (moved > TOUCH_MOVE_TOLERANCE_PX) clearTouchPress()
            return
        }
        if (!press.dragging) return
        const rawX = contentXOf(e.clientX)
        onDrag(rawX)
        onBlockDrag(rawX)
    }

    const endTouchPress = (e: PointerEvent) => {
        const press = touchPress
        if (!press || e.pointerId !== press.pointerId) return
        clearTouchPress()
        if (!press.longPressed) return
        // 松手后浏览器会补发合成 mousedown/mouseup/click：短暂忽略，避免菜单被立刻关掉或二次启动拖拽
        touchCompatSuppressUntil = Date.now() + TOUCH_COMPAT_SUPPRESS_MS
        endTouchDrag(press)
    }

    const onTimelineTouchMove = (e: TouchEvent) => {
        if (!touchDragging || !e.cancelable) return
        e.preventDefault()
    }

    // 触摸长按拖拽期间必须同步阻止 touchmove 滚动：Svelte 事件属性把 touchmove 标成 passive，
    // 只能手动挂 non-passive 监听，否则浏览器接管手势并 pointercancel 中断拖拽
    $effect(() => {
        const el = timelineEl
        if (!el) return
        el.addEventListener('touchmove', onTimelineTouchMove, { passive: false })
        return () => el.removeEventListener('touchmove', onTimelineTouchMove)
    })

    // 长按产生的合成 click 可能落在刚弹出的菜单上（菜单根节点 onclick = 关闭），捕获阶段拦掉
    const onWindowClickCapture = (e: MouseEvent) => {
        if (!suppressTouchCompat()) return
        e.preventDefault()
        e.stopPropagation()
        // 合成序列以 click 收尾：立刻解除，后续轻点照常生效
        touchCompatSuppressUntil = 0
    }

    function scrollQuickBlockIntoView(id: string) {
        if (!timelineEl) return
        const block = getOpBlocks().find((b) => b.id === id)
        if (!block) return
        const width = getBlockWidths()[id] ?? 56
        const x = 80 + block.pos - width / 2
        const left = timelineEl.scrollLeft
        const right = left + timelineEl.clientWidth
        if (x < left + 12 || x + width > right - 12) {
            timelineEl.scrollTo({ left: Math.max(0, x - 24), behavior: 'smooth' })
        }
    }
</script>

<svelte:window
    onmousedown={onWindowMouseDown}
    onmousemove={onWindowMouseMove}
    onmouseup={onWindowMouseUp}
    onmouseleave={onWindowMouseLeave}
    onpointerdown={onWindowPointerDown}
    onpointermove={onWindowPointerMove}
    onpointerup={endTouchPress}
    onpointercancel={endTouchPress}
    onclickcapture={onWindowClickCapture}
    oncontextmenu={(e) => {
        const target = e.target as HTMLElement
        if (target.closest('input, textarea, [contenteditable]')) return
        e.preventDefault()
    }}
    oncopy={(e) => {
        const target = e.target as HTMLElement
        if (target.closest('input, textarea, [contenteditable]')) return
        if (Object.keys(getSelectedBlockIds()).length > 0 || Object.keys(getSelectedRefLineIds()).length > 0) {
            e.preventDefault()
            copySelection()
        }
    }}
    oncut={(e) => {
        const target = e.target as HTMLElement
        if (target.closest('input, textarea, [contenteditable]')) return
        if (Object.keys(getSelectedBlockIds()).length > 0 || Object.keys(getSelectedRefLineIds()).length > 0) {
            e.preventDefault()
            cutSelection()
        }
    }}
    onpaste={(e) => {
        const target = e.target as HTMLElement
        if (target.closest('input, textarea, [contenteditable]')) return
        if (!hasClipboard()) return
        e.preventDefault()
        const damageMap = pasteSelection()
        if (Object.keys(damageMap).length > 0) remapDuplicatedDamageBuffs(damageMap)
    }}
    onkeydown={(e) => {
        const quickConfigKey = getShortcutKey('timeline-quick.config')
        // Enter 按下的瞬间记录来源（输入框/弹窗内按下后元素可能销毁，keyup 的 target 会变成 body）
        if (normalizeShortcutEvent(e) === quickConfigKey) {
            const fromInput =
                e.target instanceof HTMLElement && !!e.target.closest('input, textarea, [contenteditable]')
            const fromModal = getSkillPickerBlockId() !== null || getNonDirectPickerBlockId() !== null
            // 一旦来自输入框/弹窗，保持抑制直到 keyup 重置（元素销毁后 repeat 的 target 会落到别的节点上）
            enterFromInput = enterFromInput || fromInput || fromModal
        }
        // 直伤/非直伤弹窗：ESC=保存并退出（全局兜底，弹窗内部事件也冒泡至此）；Enter 留给弹窗内点击
        if (e.key === 'Escape') {
            if (getSkillPickerBlockId() !== null) {
                e.preventDefault()
                applySkillHits()
                return
            }
            if (getNonDirectPickerBlockId() !== null) {
                e.preventDefault()
                applyNonDirectEntries()
                return
            }
        }
        const target = e.target as HTMLElement
        if (target.closest('input, textarea, [contenteditable]')) return
        const norm = normalizeShortcutEvent(e)
        // PageUp/PageDown：快速左右滚动（弹窗/菜单打开时不拦截）
        if (
            (norm === getShortcutKey('timeline.scroll-left') || norm === getShortcutKey('timeline.scroll-right')) &&
            !getSkillPickerBlockId() &&
            !getNonDirectPickerBlockId() &&
            !getBlockKeyPickerId() &&
            !getContextMenu() &&
            !getTrackMenu() &&
            !getBlockMenu() &&
            !getMultiBlockMenu()
        ) {
            e.preventDefault()
            const amount = timelineEl?.clientWidth ?? 800
            timelineEl?.scrollBy({
                left: norm === getShortcutKey('timeline.scroll-left') ? -amount : amount,
                behavior: 'smooth'
            })
            return
        }
        const key = e.key.toLowerCase()
        if ((e.ctrlKey || e.metaKey) && key === 'a') {
            e.preventDefault()
            selectAll()
            return
        }
        if ((e.ctrlKey || e.metaKey) && (key === 'z' || key === 'y')) {
            e.preventDefault()
            if (key === 'y' || e.shiftKey) redo()
            else undo()
            return
        }
        if (norm === getShortcutKey('timeline.quick-mode') && !e.repeat) {
            toggleQuickMode()
            return
        }
        if (
            getQuickMode() &&
            !getSkillPickerBlockId() &&
            !getNonDirectPickerBlockId() &&
            !getBlockKeyPickerId() &&
            !getContextMenu() &&
            !getTrackMenu() &&
            !getBlockMenu() &&
            !getMultiBlockMenu()
        ) {
            if (norm === quickConfigKey) {
                // 长按（≥500ms）：为最近输入的操作块打开非直伤配置；短按松开 = 打开倍率绑定
                e.preventDefault()
                if (enterHoldTimer === null && !enterLongPressed && !enterFromInput) {
                    enterHoldTimer = setTimeout(() => {
                        enterHoldTimer = null
                        enterLongPressed = true
                        const blockId = getLastQuickOpBlockId()
                        if (blockId) openNonDirectPicker('op', blockId)
                        else addToast('没有可配置的操作块', 'info')
                    }, 500)
                }
                return
            }
            if (norm === getShortcutKey('timeline-quick.quick-undo')) {
                e.preventDefault()
                quickUndoLast()
                return
            }
            if (norm === getShortcutKey('timeline-quick.ref-line')) {
                e.preventDefault()
                quickAddRefLine(true)
                return
            }
            if (norm === getShortcutKey('timeline-quick.cycle-next')) {
                e.preventDefault()
                cycleQuickSpecial(1)
                return
            }
            if (norm === getShortcutKey('timeline-quick.cycle-prev')) {
                e.preventDefault()
                cycleQuickSpecial(-1)
                return
            }
            if (norm === getShortcutKey('timeline-quick.edit-desc')) {
                e.preventDefault()
                quickEditLastDesc()
                return
            }
            if (norm === getShortcutKey('timeline-quick.char-1')) {
                e.preventDefault()
                setQuickCharIndex(0)
                return
            }
            if (norm === getShortcutKey('timeline-quick.char-2')) {
                e.preventDefault()
                setQuickCharIndex(1)
                return
            }
            if (norm === getShortcutKey('timeline-quick.char-3')) {
                e.preventDefault()
                setQuickCharIndex(2)
                return
            }
            // 输入键（普攻/重击/闪避/Q/E/R/F/T/跳跃）按配置匹配，支持修饰组合；置于修饰键拦截之前
            const inputId = getInputShortcutId(norm)
            if (inputId !== null) {
                e.preventDefault()
                const res = quickInput(norm)
                if (res !== null) scrollQuickBlockIntoView(res)
                return
            }
            // 未匹配到任何配置键的修饰键组合（复制/粘贴等）不触发快速输入
            if (e.ctrlKey || e.metaKey || e.altKey) return
        }
        if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key === 'Delete' || e.key === 'Backspace')) {
            e.preventDefault()
            removeSelection()
        }
    }}
    onkeyup={(e) => {
        if (normalizeShortcutEvent(e) !== getShortcutKey('timeline-quick.config')) return
        // 输入框内（备注编辑等）的 Enter 已由输入框自身处理，不触发倍率绑定
        if (enterFromInput) {
            enterFromInput = false
            return
        }
        if (enterHoldTimer !== null) {
            clearTimeout(enterHoldTimer)
            enterHoldTimer = null
        }
        // 短按 Enter：打开最近操作块的倍率绑定（长按已进入非直伤配置则跳过）
        const quickActive =
            getQuickMode() &&
            !getSkillPickerBlockId() &&
            !getNonDirectPickerBlockId() &&
            !getBlockKeyPickerId() &&
            !getContextMenu() &&
            !getTrackMenu() &&
            !getBlockMenu() &&
            !getMultiBlockMenu()
        if (!enterLongPressed && quickActive) {
            void quickOpenLastBind()
        }
        enterLongPressed = false
    }}
/>

<div
    data-sf="content"
    class="relative flex h-full flex-col p-2 text-(--theme-timeline-text) {className}"
    style={styleProp}
>
    <div class="bento-flat flex min-h-0 flex-1 flex-col overflow-hidden">
        <div
            class="theme-scrollbar min-h-0 flex-1 overflow-x-auto overflow-y-hidden"
            bind:this={timelineEl}
            onscroll={refreshTimelineMetrics}
            onwheel={onWheel}
        >
            <div class="relative" style="width: {getTableWidth()}px; min-width: 100%; height: 100%;">
                <div class="flex h-full flex-col gap-2">
                    <!-- Header row -->
                    <div class="relative h-10 shrink-0">
                        <div
                            class="sticky left-0 z-(--z-sticky) flex h-full w-20 items-center justify-center px-1.5 py-1"
                            style="background: color-mix(in srgb, var(--theme-card-bg) 92%, transparent); backdrop-filter: blur(var(--glass-blur));"
                        ></div>
                    </div>

                    <!-- Track rows -->
                    {#each getTRACKS() as name, i (i)}
                        <!-- svelte-ignore a11y_no_static_element_interactions -->
                        <div
                            class="relative shrink-0 {i < getTRACKS().length - 1 ? 'h-18' : 'flex-1'}"
                            data-track-index={i}
                            style="border-radius: var(--radius-md);{getQuickMode() &&
                            i < getTRACKS().length - 1 &&
                            i === getQuickCharIndex()
                                ? ` background: color-mix(in srgb, ${elementColor(name)} 16%, transparent);`
                                : ' background: color-mix(in srgb, var(--theme-card-bg) 40%, transparent);'}"
                            oncontextmenu={(e) => {
                                e.preventDefault()
                                onTrackContextMenu(e, i)
                            }}
                        >
                            <!-- Sticky label column -->
                            <div
                                class="sticky left-0 z-(--z-sticky) flex h-full w-20 items-center justify-center px-1.5 py-1"
                                style="background: color-mix(in srgb, var(--theme-card-bg) 92%, transparent); backdrop-filter: blur(var(--glass-blur));"
                            >
                                {#if i < getTRACKS().length - 1}
                                    <button
                                        type="button"
                                        class="bento flex h-full w-full items-center justify-center overflow-hidden p-0"
                                        style="--i: {i +
                                            1}; border-radius: var(--radius-md); border-color: color-mix(in srgb, {elementColor(
                                            name
                                        )} 55%, var(--theme-card-border));{getQuickMode() && i === getQuickCharIndex()
                                            ? ' box-shadow: 0 0 0 2px color-mix(in srgb, var(--theme-accent-bg) 55%, transparent);'
                                            : ''}"
                                        title={name}
                                        aria-label={name}
                                        onclick={() => enterQuickMode(i)}
                                    >
                                        {#if getCharIconMap()[name]}
                                            <CachedImage
                                                src={getCharIconMap()[name]}
                                                alt={name}
                                                draggable="false"
                                                decoding="async"
                                                fallback="/icons/placeholder-character.svg"
                                                class="h-full w-full object-cover"
                                            />
                                        {:else}
                                            <span class="one-line text-xs font-black">{name}</span>
                                        {/if}
                                    </button>
                                {:else}
                                    <div
                                        class="bento-flat flex h-full w-full items-center justify-center overflow-hidden"
                                        style="border-radius: var(--radius-md); border-style: dashed; border-color: color-mix(in srgb, var(--theme-timeline-text) 40%, transparent);"
                                    >
                                        <div
                                            class="[writing-mode:vertical-rl] one-line text-xs font-black tracking-tight text-(--theme-timeline-text)/60"
                                        >
                                            伤害绑定
                                        </div>
                                    </div>
                                {/if}
                            </div>

                            <!-- Op blocks overlay -->
                            {#if i < getTRACKS().length - 1}
                                <div
                                    class="absolute pointer-events-none"
                                    style="left: 5rem; top: 0; right: 0; bottom: 0;"
                                >
                                    {#each getOpBlocks().filter((b: OpBlock) => b.trackIndex === i) as block, bi (block.id)}
                                        {@const effKey = blockIconKey(block)}
                                        {@const blockIcon = uiBtnIconMap.get(effKey) ?? gamepadIconMap.get(effKey)}
                                        {@const isGroupDrag = getIsGroupDrag()}
                                        {@const isHighlighted =
                                            getDragBlockId() === block.id ||
                                            (getSelectedBlockIds()[block.id] && isGroupDrag)}
                                        {@const isSelected = getSelectedBlockIds()[block.id] !== undefined}
                                        {@const isOtherBlockDimmed =
                                            (getDragBlockId() !== null &&
                                                block.id !== getDragBlockId() &&
                                                !getSelectedBlockIds()[block.id]) ||
                                            (isGroupDrag && !getSelectedBlockIds()[block.id])}
                                        <!-- svelte-ignore a11y_no_static_element_interactions -->
                                        <div
                                            class="absolute inset-y-0 flex items-center pointer-events-auto cursor-grab active:cursor-grabbing select-none"
                                            style={blockStyle(
                                                block,
                                                isHighlighted,
                                                isOtherBlockDimmed,
                                                getDragBlockId() === block.id && !isGroupDrag
                                            )}
                                            data-block={block.id}
                                            onmousedown={(e) => {
                                                if (suppressTouchCompat()) return
                                                if (e.ctrlKey) {
                                                    e.stopPropagation()
                                                    toggleBlockSelection(block.id, true)
                                                    return
                                                }
                                                if (!timelineEl) return
                                                const rect = timelineEl.getBoundingClientRect()
                                                const scrollL2 = timelineEl.scrollLeft
                                                const mx = e.clientX - rect.left + scrollL2 - 80
                                                startBlockDrag(e, block.id, mx)
                                            }}
                                            oncontextmenu={(e) => onBlockContextMenu(e, block.id)}
                                            ondblclick={() => {
                                                if (!getLocked()) handleBlockDblclick(block.id)
                                            }}
                                        >
                                            <!-- svelte-ignore a11y_click_events_have_key_events -->
                                            <div
                                                data-sf="widget"
                                                data-sf-flat
                                                class="bento-flat flex h-12 min-w-18 items-center gap-1.5 rounded-(--radius-sm) border px-3 text-sm whitespace-nowrap"
                                                style="--i: {bi}; border-color: {isHighlighted || isSelected
                                                    ? 'var(--theme-accent-bg)'
                                                    : 'var(--theme-divider-border)'};{isHighlighted || isSelected
                                                    ? ' background: color-mix(in srgb, var(--theme-accent-bg) 12%, transparent); box-shadow: 0 0 0 2px color-mix(in srgb, var(--theme-accent-bg) 50%, transparent);'
                                                    : ''}"
                                                use:measureWidth={block.id}
                                            >
                                                {#if block.intro}
                                                    <span class="shrink-0 text-xs font-black text-(--theme-intro-text)"
                                                        >变奏</span
                                                    >
                                                {/if}
                                                {#if block.switchback}
                                                    <span
                                                        class="shrink-0 text-xs font-black text-(--theme-switchback-text)"
                                                        >切回</span
                                                    >
                                                {/if}
                                                {#if blockIcon}
                                                    <img
                                                        src={blockIcon}
                                                        alt={effKey}
                                                        draggable="false"
                                                        decoding="async"
                                                        class="size-9 shrink-0 object-contain"
                                                    />
                                                {:else}
                                                    <span class="text-sm font-black text-(--theme-timeline-text)"
                                                        >{effKey}</span
                                                    >
                                                {/if}
                                                {#if getEditingBlockId() === block.id}
                                                    <input
                                                        bind:this={blockEditInput}
                                                        value={getEditingBlockDesc()}
                                                        oninput={(e) =>
                                                            setEditingBlockDesc((e.target as HTMLInputElement).value)}
                                                        onblur={confirmBlockDesc}
                                                        onkeydown={(e) => {
                                                            if (e.key === 'Enter') confirmBlockDesc()
                                                            if (e.key === 'Escape') setEditingBlockId(null)
                                                        }}
                                                        size={Math.max(6, (getEditingBlockDesc()?.length || 0) + 3)}
                                                        class="rounded-(--radius-xs) border bg-(--theme-input-bg) px-1 text-left text-xs text-(--theme-timeline-text) outline-none"
                                                        style="border-color: color-mix(in srgb, var(--theme-accent-bg) 50%, transparent);"
                                                    />
                                                {:else}
                                                    <span class="one-line max-w-64 text-(--theme-timeline-text)/60"
                                                        >{block.desc}</span
                                                    >
                                                {/if}
                                            </div>
                                        </div>
                                    {/each}
                                </div>
                            {:else}
                                <!-- Damage blocks overlay for track 3 -->
                                <TimelineDamageOverlay {damageStack} {team} {teamByChar} {opBlockById} {gpuAccel} />
                            {/if}
                        </div>
                    {/each}
                </div>

                <!-- Ref line overlay (vertical lines spanning all tracks) -->
                <div
                    class="absolute pointer-events-none"
                    style="left: 5rem; top: 2.5rem; right: 0; bottom: 0; z-index: 10;"
                >
                    {#each getRefLines() as rl (rl.id)}
                        <div
                            class="absolute top-0 bottom-0 border-l-2 border-dashed"
                            style="{refLineLeft(rl.id, rl.pos)}border-left-color: {getDraggingId() === rl.id ||
                            getSelectedRefLineIds()[rl.id]
                                ? 'var(--theme-accent-bg)'
                                : 'color-mix(in srgb, var(--theme-timeline-text) 30%, transparent)'};{gpuAccel &&
                            getDraggingId() === rl.id
                                ? ' will-change: transform;'
                                : ''}"
                        ></div>
                    {/each}
                </div>

                <!-- 参考线名称浮层（名称只是标签，不代表时间） -->
                <div class="absolute pointer-events-none" style="left: 5rem; top: 0; height: 2.5rem; z-index: 20;">
                    {#each getRefLines() as rl (rl.id)}
                        <div
                            class="absolute top-0 h-full flex items-center pointer-events-auto"
                            style="{gpuAccel
                                ? `left: ${rl.pos}px; transform: translateX(${vx(rl.id, rl.pos) - rl.pos}px) translateX(-50%);`
                                : `left: ${vx(rl.id, rl.pos)}px; transform: translateX(-50%);`} white-space: nowrap;"
                        >
                            {#if getEditingId() === rl.id && !(rl.id === 'left' || rl.id === 'right')}
                                <input
                                    bind:this={editInput}
                                    value={getEditValue()}
                                    oninput={(e) => setEditValue((e.target as HTMLInputElement).value)}
                                    onblur={confirmEdit}
                                    onkeydown={(e) => {
                                        if (e.key === 'Enter') confirmEdit()
                                        if (e.key === 'Escape') setEditingId(null)
                                    }}
                                    size={Math.max(5, (getEditValue()?.length || 0) + 2)}
                                    class="rounded-(--radius-xs) border bg-(--theme-input-bg) px-1 text-left text-xs text-(--theme-timeline-text) tabular-nums outline-none"
                                    style="border-color: color-mix(in srgb, var(--theme-accent-bg) 50%, transparent);"
                                />
                            {:else}
                                <span
                                    class="one-line max-w-40 cursor-pointer tabular-nums pointer-coarse:select-none {timingRefLineIds.has(
                                        rl.id
                                    )
                                        ? 'text-xs font-bold'
                                        : 'text-xs'}"
                                    style="color: {getDraggingId() === rl.id || getSelectedRefLineIds()[rl.id]
                                        ? 'var(--theme-accent-bg)'
                                        : 'var(--theme-timeline-text)'}; transform: scale({getDraggingId() === rl.id
                                        ? 1.2
                                        : 1});"
                                    data-ref-line={rl.id}
                                    onmousedown={(e) => {
                                        if (suppressTouchCompat()) return
                                        if (e.ctrlKey) {
                                            e.preventDefault()
                                            e.stopPropagation()
                                            toggleRefLineSelection(rl.id, true)
                                        }
                                    }}
                                    oncontextmenu={(e) => onRefContextMenu(e, rl.id)}
                                    role="button"
                                    tabindex="-1">{rl.name || ''}</span
                                >
                            {/if}
                        </div>
                    {/each}
                </div>

                <!-- Selection rect overlay -->
                {#if getSelectionRect()}
                    {@const sr = getSelectionRect()!}
                    {@const rectLeft = Math.min(sr.startX, sr.currentX)}
                    {@const rectWidth = Math.abs(sr.currentX - sr.startX)}
                    <div
                        class="absolute pointer-events-none"
                        style="{gpuAccel
                            ? `left:0;transform: translateX(${5 * 16 + rectLeft}px);`
                            : `left: ${5 * 16 + rectLeft}px;`} top: 2.5rem; width: {rectWidth}px; bottom: 0; z-index: 7; background: color-mix(in srgb, var(--theme-accent-bg) 12%, transparent); border-left: 1px solid color-mix(in srgb, var(--theme-accent-bg) 40%, transparent); border-right: 1px solid color-mix(in srgb, var(--theme-accent-bg) 40%, transparent);"
                    ></div>
                {/if}
                <!-- Drag hot zone overlay -->
                <div
                    class="absolute pointer-events-none"
                    style="top: 2.5rem; left: 5rem; right: 0; bottom: 0; z-index: 30;"
                >
                    {#each getRefLines() as rl (rl.id)}
                        <!-- svelte-ignore a11y_no_static_element_interactions -->
                        <div
                            class="absolute inset-y-0 pointer-events-auto cursor-col-resize"
                            style="{gpuAccel
                                ? `left: ${rl.pos - 10}px; transform: translateX(${vx(rl.id, rl.pos) - rl.pos}px);`
                                : `left: ${vx(rl.id, rl.pos) - 10}px;`} width: 20px;"
                            data-ref-line={rl.id}
                            onmousedown={(e) => {
                                if (suppressTouchCompat()) return
                                if (e.ctrlKey) {
                                    e.preventDefault()
                                    e.stopPropagation()
                                    toggleRefLineSelection(rl.id, true)
                                    return
                                }
                                startDrag(e, rl.id)
                            }}
                            oncontextmenu={(e) => onRefContextMenu(e, rl.id)}
                        ></div>
                    {/each}
                </div>
            </div>
        </div>
    </div>
    <QuickInputBar onreveal={scrollQuickBlockIntoView} />
</div>

<ContextMenu />
<SkillPicker />
<NonDirectPicker />
<DamageList />
