<script lang="ts">
    /** @desc 设置页笔记/脚本快照浏览体：胶囊 tab 切换持久化/临时，同行检索框防抖检索并高亮关键词、按相关性排序 */
    import Icon from '@iconify/svelte'
    import type { ComponentsProps } from '$lib/types'
    import EmptyState from '$lib/components/ui/empty-state.svelte'
    import Tabs from '$lib/components/ui/tabs.svelte'
    import { mergeClass } from '$lib/utils/component-style'
    import {
        SNAPSHOT_SEARCH_DEBOUNCE_MS,
        SNAPSHOT_SCOPES,
        parseSearchTerms,
        sortSnapshotEntries,
        splitHighlightSegments,
        type SnapshotData,
        type SnapshotScope
    } from './ai-snapshot.utils'

    interface Props extends ComponentsProps {
        kind: 'notes' | 'scripts'
        snapshot: SnapshotData
        takenAt?: number
    }

    let { kind, snapshot, takenAt = 0, class: className, style: styleProp }: Props = $props()

    let scope = $state<SnapshotScope>('persist')
    let query = $state('')
    let terms = $state<string[]>([])

    $effect(() => {
        const current = query
        const timer = setTimeout(() => {
            terms = parseSearchTerms(current)
        }, SNAPSHOT_SEARCH_DEBOUNCE_MS)
        return () => clearTimeout(timer)
    })

    const tabs = $derived(
        SNAPSHOT_SCOPES.map((item) => ({
            value: item.value,
            label: item.label,
            suffix: String(snapshot[item.value]?.length ?? 0)
        }))
    )
    const scopedItems = $derived(snapshot[scope] ?? [])
    const visibleItems = $derived(sortSnapshotEntries(scopedItems, terms))
    const scopeLabel = $derived(scope === 'persist' ? '持久化' : '临时')
    const itemLabel = $derived(kind === 'notes' ? '笔记' : '脚本片段')
    const isEmpty = $derived(scopedItems.length === 0)
    const hasQuery = $derived(query.trim().length > 0)
    const snapshotTime = $derived(takenAt > 0 ? new Date(takenAt).toLocaleTimeString('zh-CN', { hour12: false }) : '')
    const formatTime = (ts: number): string => (ts > 0 ? new Date(ts).toLocaleString('zh-CN', { hour12: false }) : '—')
    const selectScope = (value: string) => {
        scope = value === 'temp' ? 'temp' : 'persist'
    }
</script>

<div class={mergeClass(['flex min-h-0 flex-1 flex-col gap-2', className])} style={styleProp}>
    <div class="flex shrink-0 items-center gap-2">
        <div style="width: 11rem; flex-shrink: 0">
            <Tabs items={tabs} value={scope} onchange={selectScope} compact />
        </div>
        <span aria-hidden="true" class="mx-1 my-1.5 h-6 w-px shrink-0 bg-(--theme-divider-border)"></span>
        <label class="relative flex min-w-0 flex-1 items-center">
            <Icon
                icon="mdi:magnify"
                class="pointer-events-none absolute left-2.5 size-4 shrink-0 text-(--theme-modal-text)/35"
            />
            <input
                type="text"
                bind:value={query}
                aria-label="检索快照"
                placeholder={kind === 'notes' ? '检索笔记键名或 KV 值…' : '检索脚本名或代码…'}
                class="h-9 w-full min-w-0 rounded-(--radius-sm) border border-(--theme-divider-border) bg-(--theme-input-bg) pl-8 pr-2.5 text-sm outline-none placeholder:text-(--theme-modal-text)/30 focus-visible:border-(--theme-accent-bg)/60"
            />
        </label>
    </div>

    <div class="flex shrink-0 items-center justify-between gap-2 text-xs text-(--theme-modal-text)/40">
        <span>
            {scopeLabel} · {scopedItems.length}
            {itemLabel === '笔记' ? '条' : '个'}{#if hasQuery}
                · 匹配 {visibleItems.length} {itemLabel === '笔记' ? '条' : '个'}{/if}
        </span>
        <span class="shrink-0 tabular-nums">
            {snapshotTime ? `快照于 ${snapshotTime} · ` : ''}持久化 {snapshot.persist.length} · 临时 {snapshot.temp
                .length}
        </span>
    </div>

    <div class="theme-scrollbar flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pr-1">
        {#if isEmpty}
            <EmptyState size="sm">暂无{scopeLabel}{itemLabel}</EmptyState>
        {:else if visibleItems.length === 0}
            <EmptyState size="sm">没有匹配「{query.trim()}」的{itemLabel}</EmptyState>
        {:else}
            {#each visibleItems as item (item.id)}
                <div class="bento-flat flex flex-col gap-1.5 p-3">
                    <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span class="break-all font-mono text-sm font-bold text-(--theme-modal-text)/85"
                            >{@render highlight(item.title)}</span
                        >
                        <span class="min-w-0 flex-1"></span>
                        <span class="shrink-0 text-xs tabular-nums text-(--theme-modal-text)/35">
                            {formatTime(item.updatedAt)}
                        </span>
                    </div>
                    {#if kind === 'scripts'}
                        <code
                            class="block max-h-80 overflow-y-auto whitespace-pre-wrap break-words rounded-(--radius-sm) p-2 font-mono text-xs leading-relaxed"
                            style="background: color-mix(in srgb, var(--theme-modal-text) 6%, transparent);"
                            >{@render highlight(item.text)}</code
                        >
                    {:else}
                        <div
                            class="max-h-80 overflow-y-auto whitespace-pre-wrap break-words rounded-(--radius-sm) p-2 text-sm leading-relaxed"
                            style="background: color-mix(in srgb, var(--theme-modal-text) 6%, transparent);"
                        >
                            {@render highlight(item.text)}
                        </div>
                    {/if}
                </div>
            {/each}
        {/if}
    </div>
</div>

{#snippet highlight(value: string)}
    {#each splitHighlightSegments(value, terms) as segment, index (index)}{#if segment.match}<mark
                class="rounded-(--radius-xs) bg-(--theme-accent-bg)/25 px-0.5 font-semibold text-(--theme-accent-text)"
                >{segment.text}</mark
            >{:else}{segment.text}{/if}{/each}
{/snippet}
