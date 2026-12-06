<script lang="ts">
    /**
     * @desc 数据分析 → 伤害占比（队伍横向比例条 + 三角色直伤类型环形图）。
     *
     * 环形图的画布、Chart 实例随区块抽出（绘制体在 `./chart-utils`）；
     * 队伍占比色板 `shareItems` 由外壳计算（依赖 KPI 同源口径），此处只渲染。
     */
    import { onMount, untrack } from 'svelte'
    import Icon from '@iconify/svelte'
    import { COMPARISON_PALETTE } from '$lib/result/comparison'
    import { aggregateDirectDamageByType } from '$lib/calc/utils'
    import type { ResultEntry } from '$lib/calc/result.types'
    import { mergeClass } from '$lib/utils/component-style'
    import type { ComponentsProps } from '$lib/types'
    import { cssVar, renderTypeCharts, type DoughnutChartInstance } from './chart-utils'
    import type { ShareItem } from './types'

    interface Props extends ComponentsProps {
        entries: ResultEntry[]
        /** @desc 队伍占比条数据（角色在前、效应在后，已按伤害降序并配好淡化色） */
        shareItems: ShareItem[]
        /** @desc 整段总伤害（占比基准，不随选中时段变化） */
        totalDamage: number
        /** @desc 角色 → 元素 映射（决定类型卡配色） */
        charElements: Record<string, string>
    }

    let { entries, shareItems, totalDamage, charElements, class: className, style: styleProp }: Props = $props()

    // ── 角色直伤类型占比：环形饼图，三角色并排；多类型伤害独立成「a&b」组合类别 ──
    let directDamageByType = $derived(aggregateDirectDamageByType(entries))
    let typeCharts: DoughnutChartInstance[] = []
    const typeChartCanvasMap = new Map<string, HTMLCanvasElement>()

    function registerTypeChartCanvas(node: HTMLCanvasElement, charName: string) {
        typeChartCanvasMap.set(charName, node)
        return {
            destroy() {
                typeChartCanvasMap.delete(charName)
            }
        }
    }

    const drawTypeCharts = () => {
        for (const c of typeCharts) c.destroy()
        typeCharts = renderTypeCharts(directDamageByType, typeChartCanvasMap)
    }

    $effect(() => {
        directDamageByType
        untrack(() => drawTypeCharts())
    })

    onMount(() => {
        return () => {
            for (const c of typeCharts) c.destroy()
        }
    })
</script>

<!-- ── 伤害占比：队伍 + 角色直伤类型 ── -->
<section class={mergeClass(['bento-flat overflow-hidden', className])} style={styleProp}>
    <div class="p-4">
        <div class="flex items-center gap-2">
            <Icon icon="mdi:chart-pie" class="size-4 shrink-0" style="color: var(--theme-accent-text);" />
            <h3 class="text-lg font-black tracking-tight" style="color: var(--theme-modal-text);">伤害占比</h3>
        </div>
    </div>
    <div class="px-4 pb-4">
        <!-- 队伍占比：横向比例条 -->
        <div class="mb-4 rounded-(--radius-md) border p-4" style="border-color: var(--theme-card-border);">
            <div class="mb-3 flex items-center justify-between text-sm" style="color: var(--theme-modal-text);">
                <span class="one-line font-black tracking-tight">队伍伤害占比</span>
                <span class="tabular-nums" style="opacity: 0.6;">{Math.round(totalDamage).toLocaleString()}</span>
            </div>
            <div
                class="flex h-4 w-full overflow-hidden rounded-full"
                style="background: color-mix(in srgb, var(--theme-input-bg) 85%, transparent);"
            >
                {#if totalDamage > 0}
                    {#each shareItems as item, i (item.key)}
                        {#if i > 0}
                            <div
                                class="w-0.5 shrink-0"
                                style="background: color-mix(in srgb, var(--theme-modal-bg) 92%, transparent);"
                            ></div>
                        {/if}
                        <div
                            class="h-full transition-all"
                            style="flex-grow: {item.damage}; background: {item.color};"
                            title="{item.label} {((item.damage / totalDamage) * 100).toFixed(1)}%"
                        ></div>
                    {/each}
                {/if}
            </div>
            <div class="mt-3 flex flex-wrap gap-x-4 gap-y-2">
                {#each shareItems as item (item.key)}
                    <div class="flex items-center gap-1.5 text-sm" style="color: var(--theme-modal-text);">
                        <span class="size-2.5 rounded-sm shrink-0" style="background: {item.color};"></span>
                        <span class="one-line font-medium">{item.label}</span>
                        <span class="shrink-0 tabular-nums">
                            {Math.round(item.damage).toLocaleString()}
                            <span style="opacity: 0.5;">({((item.damage / totalDamage) * 100).toFixed(1)}%)</span>
                        </span>
                    </div>
                {/each}
            </div>
        </div>

        <!-- 三角色直伤类型占比，并排 -->
        {#if directDamageByType.length === 0}
            <div class="py-8 text-center text-sm" style="color: var(--theme-modal-text); opacity: 0.5;">
                暂无直伤数据
            </div>
        {:else}
            <div class="grid grid-cols-1 gap-3 md:grid-cols-3">
                {#each directDamageByType as agg, index (agg.character)}
                    {@const el = charElements[agg.character]}
                    {@const color = el ? cssVar(`--theme-element-${el}`, '') : 'var(--theme-muted-text)'}
                    <div
                        class="bento-flat overflow-hidden p-4"
                        style="--i: {index}; border-color: color-mix(in srgb, {color} 45%, var(--theme-card-border));"
                    >
                        <div class="mb-2 flex items-center justify-between gap-2">
                            <span class="flex items-center gap-1.5 text-sm font-black" style="color: {color};">
                                <span class="size-2 rounded-full" style="background: {color};"></span>
                                {agg.character}
                            </span>
                            <span class="text-xs tabular-nums" style="color: var(--theme-modal-text); opacity: 0.5;">
                                {Math.round(agg.total).toLocaleString()}
                            </span>
                        </div>
                        <div class="mx-auto my-3 size-40">
                            <canvas use:registerTypeChartCanvas={agg.character} class="size-full"></canvas>
                        </div>
                        <div class="space-y-1.5">
                            {#each agg.slices as s, ti (s.label)}
                                <div class="flex items-center gap-1.5 text-sm" style="color: var(--theme-modal-text);">
                                    <span
                                        class="size-2 rounded-full shrink-0"
                                        style="background: var({COMPARISON_PALETTE[ti % COMPARISON_PALETTE.length]});"
                                    ></span>
                                    <span class="one-line" title={s.label}>{s.label}</span>
                                    <span class="ml-auto shrink-0 tabular-nums" style="opacity: 0.6;">
                                        {s.pct.toFixed(1)}%
                                    </span>
                                </div>
                            {/each}
                        </div>
                    </div>
                {/each}
            </div>
        {/if}
    </div>
</section>
