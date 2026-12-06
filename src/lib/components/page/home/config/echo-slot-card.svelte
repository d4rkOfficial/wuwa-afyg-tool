<script lang="ts">
    /**
     * @desc 单个声骸词条卡片（工程-词条配置页与词条集的方案编辑器共用）：
     * cost 水印 + cost 选择 + 主词条按钮 + 副词条（档位滑块，可选拖动排序 / 逐个移除）。
     * 数据由父组件持有，本组件只渲染与回调，不直接读写 store。
     * costTabsAside=true 时为左右结构（cost 页签竖排在卡片左侧、文本 4C/3C/1C，左侧无重置）；
     * 不传（默认）则维持上下结构，词条集方案编辑器使用。
     */
    import Icon from '@iconify/svelte'
    import { slide } from 'svelte/transition'
    import { MOTION_MS, slideParams } from '$lib/utils/motion'
    import type { ComponentsProps } from '$lib/types'
    import type { EchoSlotConfig } from '$lib/calc/config.types'
    import { SECOND_MAIN_STAT, SUBSTAT_OPTIONS } from '$lib/consts/stat-data'
    import { mergeClass } from '$lib/utils/component-style'

    interface Props extends ComponentsProps {
        slot: EchoSlotConfig
        /** @desc 卡片错峰动画序号（写入 `--i`） */
        index?: number
        /** @desc 副词条区域固定预留 5 行高度（词条集编辑器用，使各卡片内容行高一致） */
        reserveSubstatRows?: boolean
        /** @desc cost 页签放卡片左侧、卡片改左右结构，页签文案用 4C/3C/1C（工程-词条配置页用） */
        costTabsAside?: boolean
        /** @desc 其余槽位 cost 合计（用于判断能否切换本槽 cost） */
        otherCost: number
        /** @desc 主词条按钮的定位锚点（工程配置页用于弹出菜单） */
        mainStatTriggerKey?: string
        oncost: (cost: number) => void
        onmainstat: () => void
        onclearsubstats: () => void
        onaddsubstat: () => void
        onsubstatvalue: (index: number, value: number) => void
        /** @desc 逐个移除副词条（词条集编辑器用；不传则不显示移除按钮） */
        onremovesubstat?: (index: number) => void
        /** @desc 随机强化（不传则不显示该入口） */
        onenhance?: () => void
        /** @desc 拖动排序相关（不传则不启用拖动） */
        dragIndex?: number | null
        dropIndex?: number | null
        dragOutside?: boolean
        ondragstart?: (e: PointerEvent, index: number) => void
        ondragmove?: (e: PointerEvent) => void
        ondragend?: (e: PointerEvent, index: number) => void
    }

    let {
        slot,
        index = 0,
        otherCost,
        mainStatTriggerKey,
        reserveSubstatRows = false,
        costTabsAside = false,
        oncost,
        onmainstat,
        onclearsubstats,
        onaddsubstat,
        onsubstatvalue,
        onremovesubstat,
        onenhance,
        dragIndex = null,
        dropIndex = null,
        dragOutside = false,
        ondragstart,
        ondragmove,
        ondragend,
        class: className,
        style: styleProp
    }: Props = $props()

    const COST_OPTIONS = [4, 3, 1]

    const DAMAGE_SHORT: Record<string, string> = {
        普攻伤害加成: '普攻加成',
        重击伤害加成: '重击加成',
        共鸣技能伤害加成: '共技加成',
        共鸣解放伤害加成: '共解加成'
    }
    const shortLabel = (label: string) => DAMAGE_SHORT[label] ?? label

    const second = $derived(SECOND_MAIN_STAT[slot.cost as keyof typeof SECOND_MAIN_STAT])

    /** @desc 补足到 5 行的占位行序号（仅在预留模式下非空，占位行不参与交互、不可见但撑高） */
    const placeholderRows = $derived(
        reserveSubstatRows ? Array.from({ length: Math.max(0, 5 - slot.substats.length) }, (_, i) => i) : []
    )

    /** @desc 选中态 cost 页签的强调强度（4C / 3C / 1C 依次 25% / 15% / 8%） */
    const COST_ACTIVE_ALPHA: Record<number, number> = { 4: 25, 3: 15, 1: 8 }

    const getTierIndex = (tiers: number[], value: number): number => {
        if (value <= 0) return -1
        let closest = 0
        for (let i = 0; i < tiers.length; i++) {
            if (Math.abs(tiers[i] - value) < Math.abs(tiers[closest] - value)) closest = i
        }
        return closest
    }
</script>

{#snippet costWatermark()}
    <div class="pointer-events-none absolute inset-0 flex select-none items-center justify-center overflow-hidden">
        <span class="text-[180px] font-black leading-none text-(--theme-accent-text) opacity-[0.05]">{slot.cost}</span>
    </div>
{/snippet}

{#snippet costTabs()}
    {#each COST_OPTIONS as c (c)}
        <button
            type="button"
            data-press=""
            onclick={() => oncost(c)}
            disabled={c !== slot.cost && otherCost + c > 12}
            aria-label={`${c} cost`}
            class={mergeClass([
                'rounded-lg border text-xs font-black transition-colors disabled:cursor-not-allowed disabled:opacity-30',
                costTabsAside ? 'flex size-9 items-center justify-center' : 'h-8 min-w-0 flex-1 px-2',
                slot.cost === c
                    ? 'border-(--theme-accent-bg) text-(--theme-accent-text)'
                    : 'border-(--theme-card-border) text-(--theme-card-text)/45 hover:border-(--theme-accent-bg) hover:text-(--theme-card-text)'
            ])}
            style={slot.cost === c
                ? `background: color-mix(in srgb, var(--theme-accent-bg) ${COST_ACTIVE_ALPHA[c] ?? 8}%, transparent)`
                : ''}
        >
            {costTabsAside ? `${c}C` : `${c} COST`}
        </button>
    {/each}
{/snippet}

{#snippet statAndSubstats()}
    <div class="relative z-1 flex flex-col gap-2.5">
        <button
            data-main-stat-trigger={mainStatTriggerKey}
            onclick={onmainstat}
            class="bento-flat w-full rounded-xl px-3 py-2.5 text-left transition-colors hover:border-(--theme-accent-bg) hover:bg-(--theme-card-bg-focused)"
        >
            <span class="flex items-center gap-2.5">
                <span
                    class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-(--theme-input-bg) text-(--theme-accent-text)"
                >
                    <Icon icon="mdi:tune-variant" class="size-4" />
                </span>
                <span class="min-w-0 flex-1">
                    {#if slot.mainStat}
                        <span class="one-line block text-sm font-black text-(--theme-card-text)"
                            >{shortLabel(slot.mainStat.type)} {slot.mainStat.value}{slot.mainStat.unit}</span
                        >
                    {:else}
                        <span class="block h-3.5 w-2/3 rounded-full bg-(--theme-card-text)/12"></span>
                    {/if}
                    {#if second}
                        <span class="one-line mt-0.5 block text-xs text-(--theme-card-text)/45"
                            >{second.label} +{second.value}</span
                        >
                    {/if}
                </span>
                <Icon icon="mdi:chevron-down" class="size-4 shrink-0 text-(--theme-card-text)/35" />
            </span>
        </button>

        <div class="flex flex-col gap-1.5">
            <div class="flex items-center gap-1.5 px-1">
                <Icon icon="mdi:format-list-bulleted" class="size-4 shrink-0 text-(--theme-card-text)/40" />
                <span class="one-line text-xs font-black text-(--theme-card-text)/50">{slot.substats.length}/5</span>
                <span class="flex-1"></span>
                {#if slot.substats.length < 5}
                    <button
                        type="button"
                        data-press=""
                        onclick={onaddsubstat}
                        aria-label="添加副词条"
                        class="rounded-lg p-1 text-(--theme-accent-text) transition-colors hover:bg-(--theme-input-bg)"
                    >
                        <Icon icon="mdi:plus" class="size-4" />
                    </button>
                {/if}
                {#if slot.substats.length > 0}
                    <button
                        type="button"
                        data-press=""
                        onclick={onclearsubstats}
                        aria-label="清空副词条"
                        class="rounded-lg p-1 text-(--theme-card-text)/40 transition-colors hover:bg-(--theme-input-bg) hover:text-(--theme-danger-text)"
                    >
                        <Icon icon="mdi:refresh" class="size-4" />
                    </button>
                {/if}
            </div>

            <div data-substat-list class="flex flex-col gap-1.5">
                {#each slot.substats as sub, idx (sub.type)}
                    {@const opt = SUBSTAT_OPTIONS.find((o) => o.label === sub.type)}
                    {#if opt}
                        {@const tierIdx = getTierIndex(opt.tiers, sub.value)}
                        {@const maxTier = opt.tiers.length - 1}
                        {@const pct = tierIdx > 0 ? (tierIdx / maxTier) * 100 : 0}
                        {@const isDragged = dragIndex === idx}
                        {#if dragIndex !== null && !dragOutside && dropIndex === idx}
                            <div class="h-1 rounded-full bg-(--theme-accent-bg)"></div>
                        {/if}
                        <!-- svelte-ignore a11y_no_static_element_interactions -->
                        <div
                            data-substat
                            role="listitem"
                            transition:slide={slideParams(MOTION_MS.base)}
                            class={mergeClass([
                                'bento-flat flex touch-none items-center gap-2 rounded-lg border border-(--theme-card-border) bg-(--theme-input-bg) px-2.5 py-1.5 transition-all',
                                ondragstart ? 'cursor-grab active:cursor-grabbing' : '',
                                isDragged && !dragOutside ? 'ring-2 ring-(--theme-accent-bg)' : '',
                                isDragged && dragOutside ? 'opacity-50 ring-2 ring-(--theme-danger-border)' : ''
                            ])}
                            onpointerdown={(e) => ondragstart?.(e, idx)}
                            onpointermove={ondragmove}
                            onpointerup={(e) => ondragend?.(e, idx)}
                        >
                            <span class="one-line w-20 shrink-0 text-xs font-black text-(--theme-card-text)/75"
                                >{shortLabel(sub.type)}</span
                            >
                            <div class="relative h-5 flex-1">
                                <div
                                    class="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-(--theme-card-text)/10"
                                >
                                    <div
                                        class="h-full rounded-full"
                                        style="width: {pct}%; background: var(--theme-accent-bg)"
                                    ></div>
                                </div>
                                <div
                                    class="pointer-events-none absolute top-1/2 z-10 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-md px-1.5 py-0.5 text-xs font-black"
                                    style="left: {pct}%; background: var(--theme-accent-bg); color: var(--theme-accent-text-on-bg);"
                                >
                                    {sub.value}{opt.unit}
                                </div>
                                <input
                                    type="range"
                                    min="0"
                                    max={maxTier}
                                    value={tierIdx > 0 ? tierIdx : 0}
                                    aria-label={`${sub.type} 档位`}
                                    oninput={(e) => onsubstatvalue(idx, opt.tiers[parseInt(e.currentTarget.value)])}
                                    class="absolute inset-0 z-0 h-full w-full cursor-pointer opacity-0"
                                />
                            </div>
                            {#if onremovesubstat}
                                <button
                                    type="button"
                                    data-press=""
                                    onclick={() => onremovesubstat(idx)}
                                    aria-label="移除副词条"
                                    class="shrink-0 rounded-lg p-1 text-(--theme-card-text)/40 transition-colors hover:bg-(--theme-card-bg-focused) hover:text-(--theme-danger-text)"
                                >
                                    <Icon icon="mdi:close" class="size-3.5" />
                                </button>
                            {/if}
                        </div>
                    {/if}
                {/each}
                {#if dragIndex !== null && !dragOutside && dropIndex === slot.substats.length}
                    <div class="h-1 rounded-full bg-(--theme-accent-bg)"></div>
                {/if}
                <!-- 占位行：与真实副词条行同结构、不可见，用于把区域撑到 5 行高度 -->
                {#each placeholderRows as i (i)}
                    <div
                        aria-hidden="true"
                        transition:slide={slideParams(MOTION_MS.base)}
                        class="invisible flex items-center gap-2 rounded-lg border border-transparent px-2.5 py-1.5"
                    >
                        <span class="one-line w-20 shrink-0 text-xs font-black">占位</span>
                        <div class="relative h-5 flex-1"></div>
                        {#if onremovesubstat}
                            <span class="shrink-0 p-1"><Icon icon="mdi:close" class="size-3.5" /></span>
                        {/if}
                    </div>
                {/each}
            </div>

            {#if slot.substats.length === 0 && onenhance}
                <button
                    type="button"
                    data-press=""
                    onclick={onenhance}
                    class="flex items-center justify-center gap-1.5 rounded-lg border border-(--theme-card-border) px-2.5 py-2 text-sm font-black text-(--theme-accent-text) transition-colors hover:border-(--theme-accent-bg) hover:bg-(--theme-input-bg)"
                >
                    <Icon icon="mdi:dice-5" class="size-4" />
                    随机强化
                </button>
            {/if}
        </div>
    </div>
{/snippet}

<div
    data-echo-card
    class={mergeClass(['bento relative min-w-[14rem] shrink-0 overflow-hidden rounded-xl p-3', className])}
    style="--i: {index}; {styleProp || ''}"
>
    {#if costTabsAside}
        <div class="relative z-1 flex items-stretch gap-3">
            <div class="bento-flat flex shrink-0 flex-col items-center gap-1.5 self-start rounded-xl p-1.5">
                {@render costTabs()}
            </div>
            <div class="relative min-w-0 flex-1">
                {@render costWatermark()}
                {@render statAndSubstats()}
            </div>
        </div>
    {:else}
        {@render costWatermark()}
        <div class="relative z-1 flex flex-col gap-3">
            <div class="bento-flat flex items-center gap-1.5 rounded-xl p-1.5">{@render costTabs()}</div>
            {@render statAndSubstats()}
        </div>
    {/if}
</div>
