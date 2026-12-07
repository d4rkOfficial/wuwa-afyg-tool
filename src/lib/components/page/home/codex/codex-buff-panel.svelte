<script lang="ts">
    /**
     * @desc 图鉴右侧 Buff 面板：按件数 / 文件夹组织，展示作用域、条件与乘区效果。
     */
    import Icon from '@iconify/svelte'
    import type { ComponentsProps } from '$lib/types'
    import { actionLabel } from '$lib/calc/display-meta'
    import { mergeClass } from '$lib/utils/component-style'
    import {
        buffMatchesQuery,
        ruleText,
        scopeText,
        zoneConditionText,
        zoneText,
        type BuffRow,
        type CodexType
    } from './codex.utils'

    interface Props extends ComponentsProps {
        rows: BuffRow[]
        type: CodexType
    }

    let { rows, type, class: className, style: styleProp }: Props = $props()

    let query = $state('')
    let collapsed = $state<Record<string, boolean>>({})

    interface BuffGroup {
        key: string
        title: string
        rows: BuffRow[]
    }

    const filteredRows = $derived(rows.filter((row) => buffMatchesQuery(row, query)))

    const groups = $derived.by<BuffGroup[]>(() => {
        const map = new Map<string, BuffGroup>()
        for (const row of filteredRows) {
            const key = type === 'echo-set' ? row.piece : row.folder
            const group = map.get(key) ?? { key, title: key, rows: [] }
            group.rows.push(row)
            map.set(key, group)
        }
        return [...map.values()]
    })

    const toggle = (key: string) => {
        collapsed = { ...collapsed, [key]: !collapsed[key] }
    }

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
    <div class="shrink-0 p-3">
        <div class="flex items-center gap-2 px-1">
            <Icon icon="mdi:lightning-bolt-outline" class="size-4 shrink-0 text-(--theme-accent-text)" />
            <span class="one-line text-sm font-black tabular-nums text-(--theme-modal-text)/55"
                >{filteredRows.length}</span
            >
        </div>
        <div class="bento-flat mt-2 flex items-center gap-2 rounded-xl px-3 py-1.5">
            <Icon icon="mdi:magnify" class="size-4 shrink-0 text-(--theme-modal-text)/30" />
            <input
                value={query}
                oninput={(e) => (query = (e.target as HTMLInputElement).value)}
                placeholder="搜索 Buff / 乘区 / 条件"
                class="min-w-0 flex-1 bg-transparent py-1 text-sm text-(--theme-modal-text) outline-none placeholder:text-(--theme-modal-text)/30"
            />
        </div>
    </div>

    <div class="theme-scrollbar min-h-0 flex-1 space-y-2 overflow-y-auto px-2.5 pb-3">
        {#if filteredRows.length === 0}
            <div class="flex h-40 flex-col items-center justify-center gap-2 text-sm text-(--theme-modal-text)/35">
                <Icon icon="mdi:lightning-bolt-outline" class="size-8" />
                {rows.length === 0 ? '工坊暂无该实体的 Buff' : '没有匹配的 Buff'}
            </div>
        {:else}
            {#each groups as group (group.key)}
                <section class="bento-flat overflow-hidden rounded-xl">
                    <button
                        type="button"
                        data-press=""
                        onclick={() => toggle(group.key)}
                        class="flex w-full items-center gap-2 px-3 py-2.5 text-left transition-colors hover:bg-(--theme-card-bg-focused)"
                    >
                        <Icon
                            icon={collapsed[group.key] ? 'mdi:chevron-right' : 'mdi:chevron-down'}
                            class="size-4 shrink-0 text-(--theme-modal-text)/35"
                        />
                        <span class="one-line min-w-0 flex-1 text-sm font-black tracking-tight">{group.title}</span>
                        <span
                            class="inline-flex shrink-0 items-center gap-1 rounded-lg bg-(--theme-input-bg) px-2 py-0.5 text-xs tabular-nums text-(--theme-modal-text)/45"
                        >
                            <Icon icon="mdi:format-list-bulleted" class="size-3 shrink-0" />
                            {group.rows.length}
                        </span>
                    </button>
                    {#if !collapsed[group.key]}
                        <div class="flex flex-col gap-1.5 px-2 pb-2">
                            {#each group.rows as row, rowIndex (row.key + ':' + rowIndex)}
                                <article class="bento-flat rounded-lg px-3 py-2.5">
                                    <div class="flex items-start gap-2">
                                        <div class="min-w-0 flex-1">
                                            <div class="one-line text-sm font-bold leading-5 text-(--theme-modal-text)">
                                                {row.leaf}
                                            </div>
                                            {#if type === 'echo-set'}
                                                <div class="mt-1 flex flex-wrap items-center gap-1">
                                                    <span
                                                        class="inline-flex items-center gap-1 rounded-md bg-(--theme-accent-bg)/10 px-1.5 py-0.5 text-xs text-(--theme-accent-text)"
                                                    >
                                                        <Icon icon="mdi:layers-outline" class="size-3 shrink-0" />
                                                        {row.piece}
                                                    </span>
                                                    {#if row.folder !== '未分组'}
                                                        <span class="one-line text-xs text-(--theme-modal-text)/40"
                                                            >{row.folder}</span
                                                        >
                                                    {/if}
                                                </div>
                                            {/if}
                                        </div>
                                        <div class="flex shrink-0 flex-wrap justify-end gap-1">
                                            <span
                                                class="inline-flex items-center gap-1 rounded-lg border px-1.5 py-0.5 text-xs {scopeClass(
                                                    row.buff.scope
                                                )}"
                                            >
                                                <Icon icon="mdi:account-group-outline" class="size-3 shrink-0" />
                                                {scopeText(row.buff.scope)}
                                            </span>
                                            {#if row.buff.exclusive}
                                                <span
                                                    class="inline-flex items-center gap-1 rounded-lg border border-(--theme-warning-border) bg-(--theme-warning-bg) px-1.5 py-0.5 text-xs text-(--theme-warning-text)"
                                                >
                                                    <Icon icon="mdi:compare-horizontal" class="size-3 shrink-0" />
                                                    互斥
                                                </span>
                                            {/if}
                                        </div>
                                    </div>

                                    {#if row.buff.zones.length > 0}
                                        <div class="mt-2 flex flex-col gap-1.5">
                                            {#each row.buff.zones as zone, zoneIndex (zone.zoneId + zoneIndex)}
                                                <div class="bento-flat rounded-lg px-2.5 py-1.5">
                                                    <div class="flex flex-wrap items-baseline gap-x-2">
                                                        <span
                                                            class="one-line text-xs font-medium text-(--theme-modal-text)/75"
                                                            >{actionLabel(zone.zoneId)}</span
                                                        >
                                                        <span
                                                            class="one-line font-black tabular-nums text-(--theme-accent-text)"
                                                            >{zone.ref ? '引用' : zone.override ? '覆盖' : ''}
                                                            {zone.ref
                                                                ? ''
                                                                : zoneText(zone).replace(
                                                                      `${actionLabel(zone.zoneId)} `,
                                                                      ''
                                                                  )}</span
                                                        >
                                                    </div>
                                                    {#if zone.ref}
                                                        <div
                                                            class="one-line mt-0.5 text-xs text-(--theme-modal-text)/45"
                                                        >
                                                            {zoneText(zone)}
                                                        </div>
                                                    {/if}
                                                    {#if zoneConditionText(zone).length > 0}
                                                        <div class="mt-1 flex flex-wrap gap-1">
                                                            {#each zoneConditionText(zone) as text (text)}
                                                                <span
                                                                    class="inline-flex max-w-full items-center gap-1 rounded-md border border-(--theme-divider-border) px-1.5 py-0.5 text-xs text-(--theme-modal-text)/50"
                                                                >
                                                                    <Icon
                                                                        icon="mdi:filter-outline"
                                                                        class="size-3 shrink-0"
                                                                    />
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
                                                    class="inline-flex max-w-full items-center gap-1 rounded-md border border-(--theme-divider-border) px-1.5 py-0.5 text-xs leading-4 text-(--theme-modal-text)/55"
                                                >
                                                    <Icon icon="mdi:filter-cog-outline" class="size-3 shrink-0" />
                                                    <span class="one-line">{ruleText(rule)}</span>
                                                </span>
                                            {/each}
                                        </div>
                                    {/if}
                                </article>
                            {/each}
                        </div>
                    {/if}
                </section>
            {/each}
        {/if}
    </div>
</div>
