<script lang="ts">
    /**
     * @desc 词条集里的一张方案卡片：头部点击展开/收起 5 个声骸的主副词条明细，
     * 底部操作按钮由父组件通过 actions snippet 注入（套用/覆盖/重置/同步/重命名/删除随入口不同）。
     */
    import Icon from '@iconify/svelte'
    import { slide } from 'svelte/transition'
    import { MOTION_MS, slideParams } from '$lib/utils/motion'
    import type { Snippet } from 'svelte'
    import type { ComponentsProps } from '$lib/types'
    import type { EchoSlotConfig } from '$lib/calc/config.types'
    import { planSubstatTotal } from '$lib/substat/standard'
    import { abbrevMainStat, abbrevSubstat } from '$lib/utils/substat-abbrev'
    import { mergeClass } from '$lib/utils/component-style'

    interface Props extends ComponentsProps {
        name: string
        slots: EchoSlotConfig[]
        /** @desc 卡片错峰动画序号（写入 `--i`） */
        index?: number
        /** @desc 标准14词条卡片（显示来源角标、图标不同） */
        standard?: boolean
        /** @desc 标准方案的来源角标：工坊生成 / 工坊14词 */
        origin?: string
        expanded?: boolean
        onexpand?: () => void
        actions?: Snippet
    }

    let {
        name,
        slots,
        index = 0,
        standard = false,
        origin,
        expanded = false,
        onexpand,
        actions,
        class: className,
        style: styleProp
    }: Props = $props()

    const costString = () =>
        slots
            .map((s) => s.cost)
            .sort((a, b) => b - a)
            .join('')

    /** @desc 主词条简写：`<cost>C<主缩>`，如 4C暴击 */
    const mainAbbrev = (slot: EchoSlotConfig) =>
        slot.mainStat ? `${slot.cost}C${abbrevMainStat(slot.mainStat.type)}` : `${slot.cost}C`

    /** @desc 副词条简写：`<数值><副缩>` 以 / 连接，如 6.3暴 / 12.6爆 / 50小攻 / 11大攻 */
    const subsAbbrev = (slot: EchoSlotConfig) =>
        slot.substats.map((s) => `${s.value}${abbrevSubstat(s.type) || s.type}`).join(' / ')
</script>

<div class={mergeClass(['bento overflow-hidden rounded-xl', className])} style="--i: {index}; {styleProp || ''}">
    <button
        type="button"
        data-press="none"
        onclick={onexpand}
        class="flex w-full items-center gap-2.5 px-3.5 py-3 text-left transition-colors hover:bg-(--theme-card-bg-focused)"
    >
        <span
            class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-(--theme-input-bg) {standard
                ? 'text-(--theme-accent-text)'
                : 'text-(--theme-card-text)/45'}"
        >
            <Icon icon={standard ? 'mdi:star-four-points-outline' : 'mdi:clipboard-text-outline'} class="size-4" />
        </span>
        <span class="one-line min-w-0 flex-1 text-sm font-black text-(--theme-card-text)">{name}</span>
        {#if origin}
            <span
                class="one-line shrink-0 rounded-md bg-(--theme-input-bg) px-1.5 py-0.5 text-xs text-(--theme-card-text)/45"
                >{origin}</span
            >
        {/if}
        <span class="one-line shrink-0 text-xs font-black tabular-nums text-(--theme-card-text)/45"
            >{costString()} · {planSubstatTotal(slots)}</span
        >
        <Icon
            icon={expanded ? 'mdi:chevron-up' : 'mdi:chevron-down'}
            class="size-4 shrink-0 text-(--theme-card-text)/40"
        />
    </button>

    {#if expanded}
        <div transition:slide|local={slideParams(MOTION_MS.base)} class="flex flex-col gap-1.5 px-2 pb-2">
            {#each slots as slot, i (i)}
                <div class="bento-flat flex items-center gap-2 rounded-lg px-2.5 py-1.5">
                    <span class="one-line w-16 shrink-0 text-xs font-black text-(--theme-accent-text)"
                        >{mainAbbrev(slot)}</span
                    >
                    <span class="one-line min-w-0 flex-1 text-xs text-(--theme-card-text)/45">{subsAbbrev(slot)}</span>
                </div>
            {/each}
        </div>
    {/if}

    {#if actions}
        <div class="flex flex-wrap items-center gap-1.5 px-2 pb-2.5">
            {@render actions()}
        </div>
    {/if}
</div>
