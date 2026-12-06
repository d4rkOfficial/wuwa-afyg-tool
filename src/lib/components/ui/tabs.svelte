<script lang="ts">
    import Icon from '@iconify/svelte'
    import { tick } from 'svelte'
    import type { ComponentsProps } from '$lib/types'
    import { joinStyle, mergeClass } from '$lib/utils/component-style'

    interface TabItem {
        value: string
        label: string
        icon?: string
        suffix?: string
        title?: string
    }

    interface Props extends ComponentsProps {
        items: TabItem[]
        value: string
        onchange?: (value: string) => void
        compact?: boolean
        /** @desc segment = 等宽分段；pill = 内容宽度、可横向滚动 */
        variant?: 'segment' | 'pill'
    }

    let {
        items,
        value,
        onchange,
        compact = false,
        variant = 'segment',
        backgroundImage,
        textColor,
        class: className,
        style: styleProp
    }: Props = $props()

    let rootEl: HTMLDivElement | undefined = $state()
    let metrics = $state({ left: 0, width: 0 })
    let activeIndex = $derived(
        Math.max(
            0,
            items.findIndex((item) => item.value === value)
        )
    )
    let pills = $derived(variant === 'pill')

    const measure = () => {
        const tabs = rootEl?.querySelectorAll<HTMLButtonElement>('[role="tab"]')
        const active = tabs?.[activeIndex]
        if (!rootEl || !active) return
        metrics = { left: active.offsetLeft, width: active.offsetWidth }
    }

    const scrollActiveIntoView = () => {
        if (!pills) return
        const active = rootEl?.querySelectorAll<HTMLButtonElement>('[role="tab"]')?.[activeIndex]
        active?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' })
    }

    $effect(() => {
        items.length
        value
        variant
        void tick().then(() => {
            measure()
            scrollActiveIntoView()
        })
    })

    $effect(() => {
        if (!rootEl) return
        const observer = new ResizeObserver(() => measure())
        observer.observe(rootEl)
        return () => observer.disconnect()
    })

    let indicatorStyle = $derived(
        pills
            ? `left: 0; width: ${metrics.width}px; transform: translateX(${metrics.left}px); background: ${
                  backgroundImage ?? 'var(--theme-accent-bg)'
              };`
            : `width: calc((100% - 0.5rem) / ${Math.max(1, items.length)}); transform: translateX(${
                  activeIndex * 100
              }%); background: ${backgroundImage ?? 'var(--theme-accent-bg)'};`
    )
</script>

<div
    bind:this={rootEl}
    class={mergeClass([
        'relative flex rounded-full border border-(--theme-card-border) bg-(--theme-input-bg) p-1',
        pills ? 'w-full gap-1 overflow-x-auto hide-scrollbar' : 'w-full gap-0.5 overflow-hidden',
        className
    ])}
    style={joinStyle([styleProp])}
    role="tablist"
>
    {#if items.length > 0}
        <span
            aria-hidden="true"
            class={mergeClass([
                'pointer-events-none absolute top-1 bottom-1 rounded-full transition-[transform,width,background-color] duration-(--motion-tab) ease-(--ease-spring) motion-reduce:transition-none',
                pills ? 'left-0' : 'left-1'
            ])}
            style={indicatorStyle}
        ></span>
    {/if}
    {#each items as item, i (item.value)}
        <button
            type="button"
            role="tab"
            aria-selected={i === activeIndex}
            title={item.title}
            onclick={() => onchange?.(item.value)}
            class={mergeClass([
                'relative z-1 inline-flex items-center justify-center gap-1.5 rounded-full font-medium transition-colors duration-(--motion-fast) ease-(--ease-out) motion-reduce:transition-none',
                compact ? 'px-3 py-1.5 text-xs' : 'px-4 py-2 text-sm',
                pills ? 'shrink-0 whitespace-nowrap' : 'min-w-0 flex-1',
                i === activeIndex
                    ? 'text-(--theme-accent-text-on-bg)'
                    : 'text-(--theme-card-text)/55 hover:text-(--theme-card-text)'
            ])}
            style={i === activeIndex && textColor ? `color: ${textColor};` : ''}
        >
            {#if item.icon}
                <Icon icon={item.icon} class="size-4 shrink-0" />
            {/if}
            <span class="one-line">{item.label}</span>
            {#if item.suffix}<span class="shrink-0 text-xs opacity-65">{item.suffix}</span>{/if}
        </button>
    {/each}
</div>
