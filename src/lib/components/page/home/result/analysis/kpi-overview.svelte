<script lang="ts">
    /**
     * @desc 数据分析 → KPI 总览。
     * 口径随「分段 DPS」里选中的时段切换（默认总计）。4 张卡按两种形状各用一个 snippet 收敛：
     * ①②「总值卡」（仅文案/底色/跨列不同）、③④「伤害卡」（仅头像叠底/标题/数值配色不同）。
     *
     * 卡片行改为「可伸缩 + 保底宽度 + 横向滚动」：卡少时均分铺满，卡多/窄屏时不再挤压成一堆，
     * 而是保持可读宽度横向滑出（总览卡越多越需要这样，否则数值会被压到换行/截断）。
     */
    import { SECTION_LABEL, STAT_CARD_GRADIENT_STYLE, STAT_CARD_GRADIENT_SUBTLE_STYLE } from '$lib/result/styles'
    import { mergeClass } from '$lib/utils/component-style'
    import type { ComponentsProps } from '$lib/types'
    import { cssVar } from './chart-utils'
    import type { CharCard, EffectCard, RangeStats } from './types'

    interface Props extends ComponentsProps {
        /** @desc 选中范围标签：'总计' 或 '1.0s — 12.0s' */
        rangeLabel: string
        /** @desc 选中范围统计口径（总计 = 整段，时段 = 该段） */
        rangeStats: RangeStats
        /** @desc 角色伤害卡数据（已按当前口径降序） */
        charCards: CharCard[]
        /** @desc 效应伤害卡数据（已按当前口径降序） */
        effectCards: EffectCard[]
    }

    let { rangeStats, charCards, effectCards, class: className, style: styleProp }: Props = $props()
</script>

<section class={mergeClass(['space-y-3', className])} style={styleProp}>
    {#snippet statCard(label: string, value: string, cardStyle: string, index: number)}
        <div class="bento min-w-36 flex-1 p-5 sm:min-w-40" style="--i: {index}; {cardStyle}">
            <div class={`${SECTION_LABEL} text-(--theme-modal-text)/50`}>{label}</div>
            <div
                class="mt-2 text-3xl font-black leading-none tabular-nums [text-shadow:0_0_3px_var(--theme-halo-color)]"
                style="color: var(--theme-accent-text);"
            >
                {value}
            </div>
        </div>
    {/snippet}

    {#snippet damageCard(
        card: { damage: number; count: number; element: string; icon?: string; label?: string },
        name: string,
        useElementColor: boolean,
        index: number
    )}
        {@const color = card.element ? cssVar(`--theme-element-${card.element}`, '') : 'var(--theme-muted-text)'}
        <div class="bento relative min-w-36 flex-1 overflow-hidden p-5 sm:min-w-40" style="--i: {index};">
            {#if card.icon}
                <div
                    class="pointer-events-none absolute -bottom-2 -right-2 z-0 size-24 opacity-40"
                    style="-webkit-mask-image: linear-gradient(to left, transparent, var(--theme-mask-ink) 40%), linear-gradient(to bottom, transparent, var(--theme-mask-ink) 40%); -webkit-mask-composite: source-in; mask-image: linear-gradient(to left, transparent, var(--theme-mask-ink) 40%), linear-gradient(to bottom, transparent, var(--theme-mask-ink) 40%); mask-composite: intersect;"
                >
                    <img src={card.icon} alt="" class="size-full object-cover" />
                </div>
            {/if}
            <div class="relative z-10">
                <div class="flex items-center gap-1.5">
                    <span class="size-2 rounded-full shrink-0" style="background: {color};"></span>
                    <span class="one-line text-sm font-black" style="color: {color};" title={card.label}>{name}</span>
                </div>
                <div
                    class="mt-2 text-2xl font-black leading-none tabular-nums [text-shadow:0_0_3px_var(--theme-halo-color)]"
                    style="color: {useElementColor ? color : 'var(--theme-modal-text)'};"
                >
                    {Math.round(card.damage).toLocaleString()}
                </div>
            </div>
        </div>
    {/snippet}

    <div class="hide-scrollbar flex gap-3 overflow-x-auto pb-1">
        <!-- ① 总伤害 -->
        {@render statCard('总伤害', Math.round(rangeStats.damage).toLocaleString(), STAT_CARD_GRADIENT_STYLE, 0)}
        <!-- ② 总 DPS -->
        {@render statCard(
            '总 DPS',
            rangeStats.dps > 0 ? Math.round(rangeStats.dps).toLocaleString() : '—',
            STAT_CARD_GRADIENT_SUBTLE_STYLE,
            1
        )}
        <!-- ③ 角色伤害（按当前口径伤害降序，头像叠底） -->
        {#each charCards as card, index (card.character)}
            {@render damageCard(card, card.character, false, index + 2)}
        {/each}
        <!-- ④ 效应伤害（非编队条目按来源效应分流，永远排在最后，按当前口径伤害降序） -->
        {#each effectCards as card, index (card.label)}
            {@render damageCard(card, card.label, true, charCards.length + index + 2)}
        {/each}
    </div>
</section>
