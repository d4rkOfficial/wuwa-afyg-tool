<script lang="ts">
    /**
     * @desc 文件管理器式 Buff 网格：文件夹在前、Buff 在后，块状大卡片。
     * 纯展示 + 事件回传，数据/拖拽/选择全部由父组件持有；导入弹窗复用同一网格。
     *
     * 拖拽走指针事件（不是 HTML5 拖放）：Windows Tauri WebView2 由宿主接管 OS 拖放，
     * 页内 `dragover` / `drop` 不派发，而指针事件不受影响。拖动阈值 6px；
     * 触屏先长按再拖，长按前移动视为滚动。落点由 `document.elementFromPoint` 命中带
     * `data-buff-drop` 标记的元素，交给父组件解析（见 `$lib/buff/drag.ts`）。
     */
    import Icon from '@iconify/svelte'
    import type { ComponentsProps } from '$lib/types'
    import { BUFF_DROP_ATTR } from '$lib/buff/drag'
    import { mergeClass } from '$lib/utils/component-style'
    import { portal } from '$lib/utils/portal'

    export type BuffGridKind = 'folder' | 'buff' | 'entity' | 'type'

    export interface BuffGridItem {
        key: string
        /** @desc 业务 id（文件夹 id / Buff id / 实体 key）；导入层级也用它回跳 */
        id?: string
        kind: BuffGridKind
        name: string
        icon?: string
        /** @desc 右上角数量徽标（文件夹内 Buff 数 / 可选条数） */
        count?: number
        /** @desc 名称下方状态徽标（通用 / 全队 / 3人 / 全局） */
        badge?: string
        badgeIcon?: string
        checked?: boolean
        partial?: boolean
        checkable?: boolean
        selected?: boolean
        /** @desc 允许指针拖拽（DOM 上固定 `draggable="false"`：拖动走指针事件，不触发原生 HTML5 拖放） */
        draggable?: boolean
        /** @desc 允许长按打开设置（目前仅文件夹） */
        longPressable?: boolean
        dimmed?: boolean
        /** @desc 文件夹卡片的角色立绘叠底 */
        portrait?: string
        iconImage?: string
        /** @desc 悬停提示（名称之外的信息一律走 title / aria-label） */
        title?: string
        /** @desc 卡片摘要：主要内部作用 */
        effectSummary?: string
        /** @desc 卡片摘要：作用域与生效条件 */
        conditionSummary?: string
    }

    interface Props extends ComponentsProps {
        items: BuffGridItem[]
        /** @desc manager：悬停显形勾选；import：勾选常显 */
        mode?: 'manager' | 'import'
        /** @desc grid：大卡片网格；list：三列文件树里的紧凑行 */
        layout?: 'grid' | 'list'
        dropTargetKey?: string | null
        draggingKeys?: ReadonlySet<string>
        onactivate?: (item: BuffGridItem, event: MouseEvent) => void
        oncontextmenu?: (item: BuffGridItem, event: MouseEvent) => void
        ontogglecheck?: (item: BuffGridItem, event: MouseEvent) => void
        onlongpress?: (item: BuffGridItem, event: PointerEvent) => void
        /** @desc 指针拖拽开始（越过阈值 / 触屏长按后）：父组件记录被拖节点 */
        onstartdrag?: (item: BuffGridItem) => void
        /** @desc 拖拽中命中的落点元素（带 data-buff-drop 标记，已取到最近一层） */
        ondragmove?: (target: Element | null) => void
        /** @desc 抬手落点：父组件按落点执行移动 */
        ondragdrop?: (target: Element | null) => void
        /** @desc 拖拽取消（触屏滚动 / pointercancel / Esc / 失焦） */
        ondragcancel?: () => void
    }

    let {
        items,
        mode = 'manager',
        layout = 'grid',
        dropTargetKey = null,
        draggingKeys,
        onactivate,
        oncontextmenu,
        ontogglecheck,
        onlongpress,
        onstartdrag,
        ondragmove,
        ondragdrop,
        ondragcancel,
        class: className,
        style: styleProp
    }: Props = $props()

    const ICON_FALLBACK: Record<BuffGridKind, string> = {
        folder: 'mdi:folder',
        buff: 'mdi:tune-variant',
        entity: 'mdi:account-outline',
        type: 'mdi:shape-outline'
    }

    const iconOf = (item: BuffGridItem): string => item.icon ?? ICON_FALLBACK[item.kind]

    /** @desc 越过该距离才算拖动，避免与单击 / 选中冲突 */
    const DRAG_THRESHOLD_PX = 6
    /** @desc 触屏长按进入拖拽的等待时长（长按前移动按滚动处理） */
    const TOUCH_DRAG_DELAY_MS = 450
    /** @desc 触屏长按前允许的移动量，超过即视为滚动 */
    const TOUCH_SCROLL_SLOP_PX = 10

    let longPressTimer: ReturnType<typeof setTimeout> | null = null
    let pressX = 0
    let pressY = 0
    let suppressClick = false

    const clearLongPress = () => {
        if (longPressTimer !== null) clearTimeout(longPressTimer)
        longPressTimer = null
    }

    const isCoarsePointer = () => typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches

    const handleClick = (item: BuffGridItem, event: MouseEvent) => {
        if (suppressClick) {
            suppressClick = false
            return
        }
        onactivate?.(item, event)
    }

    const handleKeydown = (item: BuffGridItem, event: KeyboardEvent) => {
        if (event.target !== event.currentTarget) return
        if (event.key !== 'Enter' && event.key !== ' ') return
        event.preventDefault()
        onactivate?.(item, new MouseEvent('click'))
    }

    const checkboxVisible = (item: BuffGridItem): boolean =>
        mode === 'import' || item.checked === true || item.partial === true

    // ── 长按（文件夹设置） ──

    const startLongPress = (item: BuffGridItem, event: PointerEvent) => {
        if (isCoarsePointer()) return
        if (!onlongpress || !item.longPressable || event.button !== 0) return
        pressX = event.clientX
        pressY = event.clientY
        clearLongPress()
        longPressTimer = setTimeout(() => {
            longPressTimer = null
            suppressClick = true
            endDragSession('quiet')
            onlongpress(item, event)
        }, 560)
    }

    const moveLongPress = (event: PointerEvent) => {
        if (longPressTimer === null) return
        if (Math.abs(event.clientX - pressX) + Math.abs(event.clientY - pressY) > 10) clearLongPress()
    }

    // ── 指针拖拽 ──

    type DragSession = {
        item: BuffGridItem
        pointerType: string
        startX: number
        startY: number
        dragging: boolean
        /** @desc 触屏长按已就绪：下一次移动即进入拖拽（长按本身不改数据） */
        armed: boolean
        timer: ReturnType<typeof setTimeout> | null
        target: Element | null
        /** @desc 拖拽源卡片：松开在自身范围内按取消处理，避免误排序到末尾 */
        sourceEl: HTMLElement | null
    }

    let dragSession: DragSession | null = null
    let dragGhost = $state<{ item: BuffGridItem; x: number; y: number } | null>(null)

    /** @desc 触屏拖拽期间阻断滚动：指针事件取消不了滚动，只能拦 `touchmove` */
    const blockTouchScroll = (event: TouchEvent) => {
        if (event.cancelable) event.preventDefault()
    }

    /** @desc 命中光标下最近的落点元素；拖拽中的源元素已 `pointer-events: none`，不会挡住下层 */
    const dropTargetAt = (x: number, y: number): Element | null =>
        typeof document === 'undefined'
            ? null
            : (document.elementFromPoint(x, y)?.closest(`[${BUFF_DROP_ATTR}]`) ?? null)

    const endDragSession = (outcome: 'drop' | 'cancel' | 'quiet') => {
        const session = dragSession
        if (!session) return
        dragSession = null
        dragGhost = null
        if (session.timer !== null) clearTimeout(session.timer)
        window.removeEventListener('pointermove', onDragPointerMove)
        window.removeEventListener('pointerup', onDragPointerUp)
        window.removeEventListener('pointercancel', onDragPointerCancel)
        window.removeEventListener('keydown', onDragKeydown)
        window.removeEventListener('blur', onDragBlur)
        document.removeEventListener('touchmove', blockTouchScroll)
        document.documentElement.classList.remove('is-pointer-dragging')
        if (!session.dragging) return
        if (outcome === 'drop') ondragdrop?.(session.target)
        else if (outcome === 'cancel') ondragcancel?.()
    }

    const beginDrag = () => {
        const session = dragSession
        if (!session || session.dragging) return
        clearLongPress()
        session.dragging = true
        session.target = null
        suppressClick = true
        document.addEventListener('touchmove', blockTouchScroll, { passive: false })
        document.documentElement.classList.add('is-pointer-dragging')
        window.addEventListener('keydown', onDragKeydown)
        onstartdrag?.(session.item)
    }

    const onDragPointerMove = (event: PointerEvent) => {
        const session = dragSession
        if (!session) return
        // 鼠标在窗口外松开时拿不到 pointerup：按键已抬起就按取消收尾，避免拖拽卡住
        if (session.dragging && session.pointerType === 'mouse' && event.buttons === 0) {
            endDragSession('cancel')
            return
        }
        const dx = event.clientX - session.startX
        const dy = event.clientY - session.startY
        if (!session.dragging) {
            if (session.pointerType === 'touch' && !session.armed) {
                if (Math.abs(dx) + Math.abs(dy) > TOUCH_SCROLL_SLOP_PX) endDragSession('quiet')
                return
            }
            if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return
            beginDrag()
        }
        if (event.cancelable) event.preventDefault()
        session.target = dropTargetAt(event.clientX, event.clientY)
        dragGhost = { item: session.item, x: event.clientX, y: event.clientY }
        ondragmove?.(session.target)
    }

    const onDragPointerUp = (event: PointerEvent) => {
        const session = dragSession
        if (!session) return
        if (session.dragging) {
            const rect = session.sourceEl?.getBoundingClientRect()
            const onSource =
                rect !== undefined &&
                event.clientX >= rect.left &&
                event.clientX <= rect.right &&
                event.clientY >= rect.top &&
                event.clientY <= rect.bottom
            if (onSource) {
                endDragSession('cancel')
                return
            }
            session.target = dropTargetAt(event.clientX, event.clientY)
            endDragSession('drop')
            return
        }
        if (session.armed) suppressClick = true
        endDragSession('quiet')
    }

    const onDragPointerCancel = () => endDragSession('cancel')

    const onDragKeydown = (event: KeyboardEvent) => {
        if (event.key !== 'Escape') return
        event.preventDefault()
        endDragSession('cancel')
    }

    const onDragBlur = () => endDragSession('cancel')

    const onPointDown = (item: BuffGridItem, event: PointerEvent) => {
        if (event.button !== 0) return
        suppressClick = false
        if (item.draggable !== true) return
        if ((event.target as HTMLElement | null)?.closest('button')) return
        endDragSession('quiet')
        dragSession = {
            item,
            pointerType: event.pointerType,
            startX: event.clientX,
            startY: event.clientY,
            dragging: false,
            armed: false,
            timer: null,
            target: null,
            sourceEl: event.currentTarget as HTMLElement | null
        }
        if (event.pointerType === 'touch') {
            dragSession.timer = setTimeout(() => {
                const session = dragSession
                if (!session || session.dragging) return
                session.timer = null
                session.armed = true
                // 长按就绪即挡住滚动，避免接下来的移动被浏览器当成滚动而取消指针序列
                document.addEventListener('touchmove', blockTouchScroll, { passive: false })
            }, TOUCH_DRAG_DELAY_MS)
        }
        window.addEventListener('pointermove', onDragPointerMove)
        window.addEventListener('pointerup', onDragPointerUp)
        window.addEventListener('pointercancel', onDragPointerCancel)
        window.addEventListener('blur', onDragBlur)
    }

    $effect(() => () => {
        clearLongPress()
        dragGhost = null
        endDragSession('quiet')
    })
</script>

<div
    class={mergeClass(['grid grid-cols-[repeat(auto-fill,minmax(196px,1fr))] content-start gap-3', className])}
    style={styleProp}
>
    {#each items as item, index (item.key)}
        <div
            class={mergeClass([
                'bento group relative flex min-h-40 cursor-pointer flex-col overflow-hidden p-4 outline-none',
                item.draggable ? 'drag-handle' : '',
                item.selected ? 'border-(--theme-accent-bg)' : '',
                item.dimmed ? 'opacity-40' : '',
                draggingKeys?.has(item.key) ? 'is-dragging' : '',
                dropTargetKey === item.key ? 'drop-target' : ''
            ])}
            style="--i: {index}; {item.selected ? 'border-color: var(--theme-accent-bg);' : ''}{item.kind ===
                'folder' && item.selected
                ? ' outline: 1px solid var(--theme-accent-bg); outline-offset: -1px;'
                : ''}"
            role="button"
            tabindex="0"
            title={item.title ?? item.name}
            aria-label={item.name}
            draggable="false"
            data-buff-drop={item.draggable ? item.key : undefined}
            onclick={(event) => handleClick(item, event)}
            onkeydown={(event) => handleKeydown(item, event)}
            oncontextmenu={(event) => {
                event.preventDefault()
                if (isCoarsePointer()) return
                oncontextmenu?.(item, event)
            }}
            ondblclick={(event) => {
                if (!isCoarsePointer() || !item.longPressable) return
                event.preventDefault()
                onlongpress?.(item, event as unknown as PointerEvent)
            }}
            onpointerdown={(event) => {
                startLongPress(item, event)
                onPointDown(item, event)
            }}
            onpointerup={clearLongPress}
            onpointercancel={clearLongPress}
            onpointerleave={clearLongPress}
            onpointermove={moveLongPress}
        >
            {#if item.portrait}
                <img
                    src={item.portrait}
                    alt=""
                    aria-hidden="true"
                    draggable="false"
                    class="pointer-events-none absolute inset-0 size-full object-cover opacity-20"
                    style="object-position: 50% 18%;"
                />
            {/if}
            <div class="relative flex items-start justify-between gap-2">
                <div class="flex min-w-0 items-center gap-2">
                    <span
                        class={mergeClass([
                            'flex shrink-0 items-center justify-center rounded-(--radius-sm)',
                            layout === 'list' ? 'size-9' : 'size-11'
                        ])}
                        style="background: color-mix(in srgb, var(--theme-accent-bg) 12%, transparent); color: var(--theme-accent-text);"
                    >
                        {#if item.iconImage}
                            <img
                                src={item.iconImage}
                                alt=""
                                draggable="false"
                                class={layout === 'list'
                                    ? 'size-9 rounded-lg object-cover'
                                    : 'size-11 rounded-lg object-cover'}
                            />
                        {:else}
                            <Icon icon={iconOf(item)} class={layout === 'list' ? 'size-5' : 'size-6'} />
                        {/if}
                    </span>
                    {#if item.badge}
                        <span
                            class="inline-flex min-w-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium"
                            style="background: color-mix(in srgb, var(--theme-accent-bg) 12%, transparent); color: var(--theme-accent-text);"
                            title={item.badge}
                        >
                            {#if item.badgeIcon}<Icon icon={item.badgeIcon} class="size-3.5 shrink-0" />{/if}
                            <span class="truncate">{item.badge}</span>
                        </span>
                    {/if}
                </div>
                <div class="flex items-center gap-1">
                    {#if item.checkable}
                        <button
                            type="button"
                            role="checkbox"
                            aria-checked={item.partial ? 'mixed' : item.checked === true}
                            aria-label={item.name}
                            title={item.name}
                            class={mergeClass([
                                'flex size-8 shrink-0 items-center justify-center rounded-(--radius-sm) transition-opacity',
                                checkboxVisible(item) ? 'opacity-100' : 'opacity-0 group-hover:opacity-100',
                                item.checked || item.partial
                                    ? 'text-(--theme-accent-text)'
                                    : 'text-(--theme-muted-text)'
                            ])}
                            style="background: color-mix(in srgb, var(--theme-input-bg) 82%, transparent);"
                            onclick={(event) => {
                                event.stopPropagation()
                                ontogglecheck?.(item, event)
                            }}
                        >
                            <Icon
                                icon={item.checked
                                    ? 'mdi:checkbox-marked'
                                    : item.partial
                                      ? 'mdi:minus-box-outline'
                                      : 'mdi:checkbox-blank-outline'}
                                class="size-5"
                            />
                        </button>
                    {/if}
                </div>
            </div>

            <div class={layout === 'list' ? 'min-w-0 pt-2' : 'mt-auto min-w-0 pt-3'}>
                <div
                    class="break-all text-sm font-black leading-snug"
                    style="color: var(--theme-card-text); white-space: normal; overflow-wrap: anywhere; word-break: break-word;"
                >
                    {item.name}
                </div>
                {#if item.effectSummary || item.conditionSummary}
                    <div class="mt-1 flex min-w-0 flex-col gap-0.5 text-xs" style="color: var(--theme-muted-text);">
                        {#if item.effectSummary}
                            <div class="one-line" title={'作用：' + item.effectSummary}>
                                作用：{item.effectSummary}
                            </div>
                        {/if}
                        {#if item.conditionSummary}
                            <div class="one-line" title={'条件：' + item.conditionSummary}>
                                条件：{item.conditionSummary}
                            </div>
                        {/if}
                    </div>
                {/if}
            </div>
        </div>
    {:else}
        <div class="bento-flat col-span-full flex min-h-40 items-center justify-center" aria-label="空">
            <Icon icon="mdi:folder-open-outline" class="size-8" style="color: var(--theme-muted-text);" />
        </div>
    {/each}
    {#if dragGhost}
        <div
            use:portal
            class="pointer-events-none fixed z-(--z-top) w-56"
            style="left: {dragGhost.x}px; top: {dragGhost.y}px; transform: translate({dragGhost.x < 260
                ? '14px'
                : 'calc(-100% - 14px)'}, -50%);"
        >
            <div class="bento flex flex-col gap-2 p-3 opacity-95 shadow-2xl">
                <div class="text-sm font-black leading-snug" style="color: var(--theme-card-text);">
                    {dragGhost.item.name}
                </div>
                {#if dragGhost.item.effectSummary}
                    <div class="one-line text-xs" style="color: var(--theme-muted-text);">
                        作用：{dragGhost.item.effectSummary}
                    </div>
                {/if}
                {#if dragGhost.item.conditionSummary}
                    <div class="one-line text-xs" style="color: var(--theme-muted-text);">
                        条件：{dragGhost.item.conditionSummary}
                    </div>
                {/if}
            </div>
        </div>
    {/if}
</div>
