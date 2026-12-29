<script lang="ts">
    /**
     * @desc 图鉴 Buff 面板：角色按链、武器按阶、套装按件数分块，每个分块以标题展示双列瀑布流卡片。
     */
    import type { ComponentsProps } from '$lib/types'
    import { actionLabel } from '$knowledge/display'
    import { mergeClass } from '$lib/utils/component-style'
    import {
        groupBuffRows,
        ownerLabelsOf,
        ruleText,
        scopeText,
        zoneConditionText,
        zoneRefInfo,
        zoneValueText,
        type BuffRow,
        type CodexType
    } from './codex.utils'

    interface Props extends ComponentsProps {
        rows: BuffRow[]
        type: CodexType
    }

    let { rows, type, class: className, style: styleProp }: Props = $props()

    const groups = $derived(groupBuffRows(rows, type))

    const scopeClass = (scope: BuffRow['buff']['scope']): string => {
        if (scope === 'self')
            return 'text-(--theme-success-text) border-(--theme-success-border) bg-(--theme-success-bg)'
        if (scope === 'self_except')
            return 'text-(--theme-warning-text) border-(--theme-warning-border) bg-(--theme-warning-bg)'
        if (scope === 'team' || scope === 'team_only')
            return 'text-(--theme-info-text) border-(--theme-info-border) bg-(--theme-info-bg)'
        if (scope === 'effect_only')
            return 'text-(--theme-accent-text) border-(--theme-accent-border) bg-(--theme-accent-bg)/10'
        return 'text-(--theme-modal-text)/55 border-(--theme-divider-border) bg-(--theme-input-bg)'
    }
</script>

<div class={mergeClass(['flex min-h-0 flex-col', className])} style={styleProp}>
    <div class="theme-scrollbar min-h-0 flex-1 overflow-y-auto p-3">
        {#if rows.length === 0}
            <div class="flex h-40 flex-col items-center justify-center gap-2 text-sm text-(--theme-modal-text)/35">
                工坊暂无该实体的 Buff
            </div>
        {:else}
            <div class="space-y-5">
                {#each groups as group (group.key)}
                    <section>
                        <div class="mb-2.5 flex items-center gap-2 px-0.5">
                            <span
                                class="size-1.5 shrink-0 rounded-full"
                                style="background: var(--theme-accent-bg); box-shadow: 0 0 10px var(--theme-accent-bg);"
                            ></span>
                            <h3 class="one-line text-sm font-black tracking-tight text-(--theme-modal-text)">
                                {group.title}
                            </h3>
                            <span class="one-line text-xs tabular-nums text-(--theme-modal-text)/35"
                                >{group.rows.length}</span
                            >
                            <span class="h-px min-w-4 flex-1 bg-(--theme-divider-border)"></span>
                        </div>
                        <div class="columns-2 gap-x-2.5">
                            {#each group.rows as row, rowIndex (row.key + ':' + rowIndex)}
                                {@const labels = ownerLabelsOf(row.entityType, row.entityName)}
                                <article
                                    class="bento-flat mb-2.5 break-inside-avoid rounded-xl px-3 py-2.5"
                                    style="border-color: var(--theme-divider-border); background: var(--theme-card-bg);"
                                >
                                    <div class="flex items-start gap-2">
                                        <div class="min-w-0 flex-1">
                                            <div
                                                class="break-words text-sm font-black leading-5 tracking-tight text-(--theme-modal-text)"
                                            >
                                                {row.leaf}
                                            </div>
                                            {#if row.folder !== '未分组'}
                                                <div class="mt-1 flex min-w-0 items-center gap-1">
                                                    <span
                                                        class="break-all text-xs leading-4 text-(--theme-modal-text)/40"
                                                        title={row.folder}>{row.folder}</span
                                                    >
                                                </div>
                                            {/if}
                                        </div>
                                        <div class="flex shrink-0 flex-wrap justify-end gap-1">
                                            <span
                                                class="inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-xs {scopeClass(
                                                    row.buff.scope
                                                )}"
                                            >
                                                {scopeText(row.buff.scope)}
                                            </span>
                                            {#if row.buff.exclusive}
                                                <span
                                                    class="inline-flex items-center gap-1 rounded-full border border-(--theme-warning-border) bg-(--theme-warning-bg) px-1.5 py-0.5 text-xs text-(--theme-warning-text)"
                                                >
                                                    互斥
                                                </span>
                                            {/if}
                                        </div>
                                    </div>

                                    {#if row.buff.zones.length > 0}
                                        <div class="mt-2.5 flex flex-col gap-1.5">
                                            {#each row.buff.zones as zone, zoneIndex (zone.zoneId + zoneIndex)}
                                                {@const refInfo = zoneRefInfo(zone, labels)}
                                                <div
                                                    class="rounded-lg px-2.5 py-2"
                                                    style="background: var(--theme-input-bg);"
                                                >
                                                    <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
                                                        <span
                                                            class="one-line text-xs font-bold text-(--theme-modal-text)/75"
                                                            >{actionLabel(zone.zoneId)}</span
                                                        >
                                                        {#if zone.override}
                                                            <span
                                                                class="inline-flex shrink-0 items-center gap-1 rounded-full border border-(--theme-warning-border) bg-(--theme-warning-bg) px-1.5 py-0.5 text-xs text-(--theme-warning-text)"
                                                            >
                                                                覆盖
                                                            </span>
                                                        {/if}
                                                        {#if refInfo}
                                                            <span
                                                                class="inline-flex shrink-0 items-center gap-1 rounded-full border border-(--theme-accent-border) bg-(--theme-accent-bg)/10 px-1.5 py-0.5 text-xs text-(--theme-accent-text)"
                                                            >
                                                                转模
                                                            </span>
                                                        {:else}
                                                            <span
                                                                class="ml-auto text-sm font-black tabular-nums text-(--theme-accent-text)"
                                                                >{zoneValueText(zone)}</span
                                                            >
                                                        {/if}
                                                    </div>

                                                    {#if refInfo}
                                                        <div
                                                            class="mt-1.5 flex flex-col gap-1.5 rounded-lg border px-2.5 py-2"
                                                            style="border-color: color-mix(in srgb, var(--theme-accent-bg) 24%, var(--theme-divider-border)); background: color-mix(in srgb, var(--theme-accent-bg) 5%, transparent);"
                                                        >
                                                            <div class="flex flex-wrap items-center gap-1.5 text-xs">
                                                                <span
                                                                    class="inline-flex min-w-0 items-center gap-1 rounded-md bg-(--theme-card-bg) px-1.5 py-0.5 text-(--theme-modal-text)/75"
                                                                >
                                                                    <span class="one-line min-w-0"
                                                                        >{refInfo.owner} · {refInfo.sourceLabel}</span
                                                                    >
                                                                </span>
                                                                <span class="shrink-0 text-(--theme-accent-text)"
                                                                    >→</span
                                                                >
                                                                <span
                                                                    class="inline-flex min-w-0 items-center gap-1 rounded-md bg-(--theme-accent-bg) px-1.5 py-0.5 font-bold text-(--theme-accent-text-on-bg)"
                                                                >
                                                                    <span class="one-line min-w-0"
                                                                        >{refInfo.targetLabel}</span
                                                                    >
                                                                </span>
                                                            </div>
                                                            <div class="flex flex-wrap gap-1">
                                                                <span
                                                                    class="inline-flex items-center gap-1 rounded-md bg-(--theme-accent-bg)/12 px-1.5 py-0.5 text-xs font-bold tabular-nums text-(--theme-accent-text)"
                                                                >
                                                                    {#if refInfo.mode === 'discrete'}
                                                                        离散 每 {refInfo.divisor}{refInfo.sourceUnit}
                                                                        → {refInfo.multiplier}{refInfo.targetUnit}
                                                                    {:else}
                                                                        线性 {refInfo.pct}%
                                                                    {/if}
                                                                </span>
                                                                {#if refInfo.threshold !== undefined}
                                                                    <span
                                                                        class="inline-flex items-center gap-1 rounded-md border border-(--theme-divider-border) px-1.5 py-0.5 text-xs text-(--theme-modal-text)/55"
                                                                    >
                                                                        超过 {refInfo.threshold}{refInfo.sourceUnit}
                                                                        的部分
                                                                    </span>
                                                                {/if}
                                                                {#if refInfo.lower !== undefined}
                                                                    <span
                                                                        class="inline-flex items-center gap-1 rounded-md border border-(--theme-divider-border) px-1.5 py-0.5 text-xs text-(--theme-modal-text)/55"
                                                                    >
                                                                        下限 {refInfo.lower}{refInfo.targetUnit}
                                                                    </span>
                                                                {/if}
                                                                {#if refInfo.upper !== undefined}
                                                                    <span
                                                                        class="inline-flex items-center gap-1 rounded-md border border-(--theme-divider-border) px-1.5 py-0.5 text-xs text-(--theme-modal-text)/55"
                                                                    >
                                                                        上限 {refInfo.upper}{refInfo.targetUnit}
                                                                    </span>
                                                                {/if}
                                                            </div>
                                                        </div>
                                                    {/if}

                                                    {#if zoneConditionText(zone).length > 0}
                                                        <div class="mt-1.5 flex flex-wrap gap-1">
                                                            {#each zoneConditionText(zone) as text (text)}
                                                                <span
                                                                    class="inline-flex max-w-full items-center gap-1 rounded-md border border-(--theme-divider-border) px-1.5 py-0.5 text-xs text-(--theme-modal-text)/50"
                                                                >
                                                                    <span class="one-line">{text}</span>
                                                                </span>
                                                            {/each}
                                                        </div>
                                                    {/if}
                                                </div>
                                            {/each}
                                        </div>
                                    {:else}
                                        <div class="mt-2 text-xs text-(--theme-modal-text)/30" aria-label="无数值效果">
                                            —
                                        </div>
                                    {/if}

                                    {#if row.buff.rules?.length}
                                        <div class="mt-2 flex flex-wrap gap-1">
                                            {#each row.buff.rules as rule, ruleIndex (ruleIndex)}
                                                <span
                                                    class="inline-flex max-w-full items-start gap-1 rounded-md border border-(--theme-divider-border) px-1.5 py-0.5 text-xs leading-4 text-(--theme-modal-text)/65"
                                                >
                                                    <span class="min-w-0 break-words">{ruleText(rule, labels)}</span>
                                                </span>
                                            {/each}
                                        </div>
                                    {/if}
                                </article>
                            {/each}
                        </div>
                    </section>
                {/each}
            </div>
        {/if}
    </div>
</div>
