<script lang="ts">
    /**
     * @desc 文件管理器式 Buff 网格：文件夹在前、Buff 在后，块状大卡片。
     * 纯展示 + 事件回传，数据/拖拽/选择全部由父组件持有；导入弹窗复用同一网格。
     */
    import Icon from '@iconify/svelte'
    import type { ComponentsProps } from '$lib/types'
    import { mergeClass } from '$lib/utils/component-style'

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
        draggable?: boolean
        /** @desc 允许长按打开设置（目前仅文件夹） */
        longPressable?: boolean
        dimmed?: boolean
        /** @desc 文件夹卡片的角色立绘叠底 */
        portrait?: string
        iconImage?: string
        /** @desc 悬停提示（名称之外的信息一律走 title / aria-label） */
        title?: string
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
        onstartdrag?: (item: BuffGridItem, event: DragEvent) => void
        ondragend?: (item: BuffGridItem, event: DragEvent) => void
        ondragover?: (item: BuffGridItem, event: DragEvent) => void
        ondragleave?: (item: BuffGridItem, event: DragEvent) => void
        ondrop?: (item: BuffGridItem, event: DragEvent) => void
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
        ondragend,
        ondragover,
        ondragleave,
        ondrop,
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

    let longPressTimer: ReturnType<typeof setTimeout> | null = null
    let pressX = 0
    let pressY = 0
    let suppressClick = false

    const clearLongPress = () => {
        if (longPressTimer !== null) clearTimeout(longPressTimer)
        longPressTimer = null
    }

    $effect(() => () => clearLongPress())

    const isCoarsePointer = () => typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches

    const startLongPress = (item: BuffGridItem, event: PointerEvent) => {
        if (isCoarsePointer()) return
        if (!onlongpress || !item.longPressable || event.button !== 0) return
        pressX = event.clientX
        pressY = event.clientY
        clearLongPress()
        longPressTimer = setTimeout(() => {
            longPressTimer = null
            suppressClick = true
            onlongpress(item, event)
        }, 560)
    }

    const moveLongPress = (event: PointerEvent) => {
        if (longPressTimer === null) return
        if (Math.abs(event.clientX - pressX) + Math.abs(event.clientY - pressY) > 10) clearLongPress()
    }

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
</script>

<div
    class={mergeClass(['grid grid-cols-[repeat(auto-fill,minmax(196px,1fr))] content-start gap-3', className])}
    style={styleProp}
>
    {#each items as item, index (item.key)}
        <div
            class={mergeClass([
                'bento group relative flex min-h-40 cursor-pointer flex-col overflow-hidden p-4 outline-none',
                item.selected ? 'border-(--theme-accent-bg)' : '',
                item.dimmed ? 'opacity-40' : '',
                draggingKeys?.has(item.key) ? 'is-dragging' : '',
                dropTargetKey === item.key ? 'drop-target' : ''
            ])}
            style="--i: {index}; {item.selected ? 'border-color: var(--theme-accent-bg);' : ''}"
            role="button"
            tabindex="0"
            title={item.title ?? item.name}
            aria-label={item.name}
            draggable={item.draggable === true}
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
            onpointerdown={(event) => startLongPress(item, event)}
            onpointerup={clearLongPress}
            onpointercancel={clearLongPress}
            onpointerleave={clearLongPress}
            onpointermove={moveLongPress}
            ondragstart={(event) => {
                clearLongPress()
                onstartdrag?.(item, event)
            }}
            ondragend={(event) => {
                clearLongPress()
                ondragend?.(item, event)
            }}
            ondragover={(event) => {
                event.stopPropagation()
                ondragover?.(item, event)
            }}
            ondragleave={(event) => {
                event.stopPropagation()
                ondragleave?.(item, event)
            }}
            ondrop={(event) => {
                event.preventDefault()
                event.stopPropagation()
                ondrop?.(item, event)
            }}
        >
            {#if item.portrait}
                <img
                    src={item.portrait}
                    alt=""
                    aria-hidden="true"
                    class="pointer-events-none absolute inset-0 size-full object-cover object-top opacity-20"
                    style={items.length === 1 ? 'object-position: 50% 8%; transform: translateY(-6%) scale(1.04);' : ''}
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
            </div>
        </div>
    {:else}
        <div class="bento-flat col-span-full flex min-h-40 items-center justify-center" aria-label="空">
            <Icon icon="mdi:folder-open-outline" class="size-8" style="color: var(--theme-muted-text);" />
        </div>
    {/each}
</div>
