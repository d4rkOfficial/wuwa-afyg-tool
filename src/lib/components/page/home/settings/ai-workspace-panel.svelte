<script lang="ts">
    /** @desc 笔记与代码沙箱状态面板（设置页与助手上下文面板共用） */
    import { onMount } from 'svelte'
    import Icon from '@iconify/svelte'
    import type { ComponentsProps } from '$lib/types'
    import { mergeClass } from '$lib/utils/component-style'
    import {
        loadNotes,
        getTempNotes,
        getPersistNotes,
        deleteNote,
        clearNotes,
        type NoteEntry
    } from '$lib/data/ai-notes.svelte'
    import {
        loadSandboxSnippets,
        getTempSandboxSnippets,
        getPersistSandboxSnippets,
        getSandboxStats,
        deleteSandboxSnippet,
        type SandboxSnippet
    } from '$lib/data/ai-sandbox.svelte'

    interface Props extends ComponentsProps {}

    let { class: className, style: styleProp }: Props = $props()

    onMount(() => {
        void loadNotes()
        void loadSandboxSnippets()
    })

    const tempNotes = $derived(Object.values(getTempNotes()).sort((a, b) => a.key.localeCompare(b.key)))
    const persistNotes = $derived(Object.values(getPersistNotes()).sort((a, b) => a.key.localeCompare(b.key)))
    const tempSnippets = $derived(Object.values(getTempSandboxSnippets()).sort((a, b) => a.name.localeCompare(b.name)))
    const persistSnippets = $derived(
        Object.values(getPersistSandboxSnippets()).sort((a, b) => a.name.localeCompare(b.name))
    )
    const allSnippets = $derived([
        ...tempSnippets.map((s) => ({ ...s, scope: 'temp' as const })),
        ...persistSnippets.map((s) => ({ ...s, scope: 'persist' as const }))
    ])
    const stats = $derived(getSandboxStats())

    const formatTime = (ts: number): string => new Date(ts).toLocaleString('zh-CN', { hour12: false })
    const previewOf = (entry: NoteEntry): string => {
        const raw = typeof entry.value === 'string' ? entry.value : JSON.stringify(entry.value)
        return raw.length > 120 ? `${raw.slice(0, 120)}…` : raw
    }
    const docSize = (text: string): string =>
        text.length >= 1024 ? `${(text.length / 1024).toFixed(1)} KB` : `${text.length} 字符`

    async function removePersistNote(key: string) {
        await deleteNote('persist', key)
    }
    async function clearPersistNotes() {
        await clearNotes('persist')
    }
    async function removePersistSnippet(name: string) {
        await deleteSandboxSnippet('persist', name)
    }
</script>

<div class={mergeClass(['flex flex-col gap-2', className])} style={styleProp || ''}>
    <!-- 笔记 -->
    <div class="bento-flat flex flex-col gap-1.5 p-2.5">
        <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span class="flex items-center gap-1 text-sm font-black tracking-tight">
                <Icon icon="mdi:notebook-outline" class="size-4" style="color: var(--theme-accent-text);" />
                笔记
            </span>
            <span class="text-xs text-(--theme-modal-text)/40">
                临时 {tempNotes.length} 条（当前对话） · 持久化 {persistNotes.length} 条
            </span>
            <span class="min-w-0 flex-1"></span>
            {#if persistNotes.length > 0}
                <button
                    type="button"
                    onclick={clearPersistNotes}
                    class="rounded px-1.5 py-0.5 text-xs text-(--theme-modal-text)/40 transition-colors hover:text-(--theme-danger-text)"
                    title="清空全部持久化笔记"
                >
                    清空持久化
                </button>
            {/if}
        </div>
        {#if tempNotes.length === 0 && persistNotes.length === 0}
            <div class="text-xs text-(--theme-modal-text)/35">暂无笔记（助手默认使用临时笔记，持久化需你同意）</div>
        {:else}
            <div class="flex max-h-44 flex-col gap-1 overflow-y-auto">
                {#if tempNotes.length > 0}
                    <div class="text-xs font-black tracking-wide text-(--theme-modal-text)/35">临时笔记</div>
                    {#each tempNotes as entry (entry.key)}
                        <div
                            class="rounded-(--radius-xs) border px-2 py-1 text-xs"
                            style="border-color: var(--theme-divider-border);"
                        >
                            <div class="flex items-center gap-1.5">
                                <span class="shrink-0 font-mono font-bold text-(--theme-modal-text)/80"
                                    >{entry.key}</span
                                >
                                <span
                                    class="min-w-0 flex-1 truncate text-(--theme-modal-text)/55"
                                    title={previewOf(entry)}>{previewOf(entry)}</span
                                >
                            </div>
                        </div>
                    {/each}
                {/if}
                {#if persistNotes.length > 0}
                    <div class="mt-1 text-xs font-black tracking-wide text-(--theme-modal-text)/35">持久化笔记</div>
                    {#each persistNotes as entry (entry.key)}
                        <div
                            class="rounded-(--radius-xs) border px-2 py-1 text-xs"
                            style="border-color: var(--theme-divider-border);"
                        >
                            <div class="flex items-center gap-1.5">
                                <Icon
                                    icon="mdi:database-lock-outline"
                                    class="size-3.5 shrink-0 text-(--theme-accent-text)"
                                />
                                <span class="shrink-0 font-mono font-bold text-(--theme-modal-text)/80"
                                    >{entry.key}</span
                                >
                                <span
                                    class="min-w-0 flex-1 truncate text-(--theme-modal-text)/55"
                                    title={previewOf(entry)}>{previewOf(entry)}</span
                                >
                                <span
                                    class="shrink-0 text-xs text-(--theme-modal-text)/30"
                                    title={formatTime(entry.updatedAt)}
                                >
                                    {new Date(entry.updatedAt).toLocaleDateString('zh-CN')}
                                </span>
                                <button
                                    type="button"
                                    onclick={() => removePersistNote(entry.key)}
                                    class="shrink-0 rounded p-0.5 text-(--theme-modal-text)/30 transition-colors hover:text-(--theme-danger-text)"
                                    title="删除持久化笔记"
                                >
                                    <Icon icon="mdi:close" class="size-3" />
                                </button>
                            </div>
                        </div>
                    {/each}
                {/if}
            </div>
        {/if}
    </div>

    <!-- 代码沙箱 -->
    <div class="bento-flat flex flex-col gap-1.5 p-2.5">
        <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span class="flex items-center gap-1 text-sm font-black tracking-tight">
                <Icon icon="mdi:code-braces" class="size-4" style="color: var(--theme-accent-text);" />
                代码沙箱
            </span>
            <span class="text-xs text-(--theme-modal-text)/40">
                临时片段 {tempSnippets.length} 个 · 持久化 {persistSnippets.length} 个
            </span>
            <span class="min-w-0 flex-1"></span>
            <span class="text-xs text-(--theme-modal-text)/40 tabular-nums">
                已运行 {stats.runs} 次{stats.runs > 0
                    ? ` · 上次${stats.lastOk ? '成功' : '失败'}${stats.lastDurationMs ? `（${stats.lastDurationMs}ms）` : ''}`
                    : ''}
            </span>
        </div>
        {#if tempSnippets.length === 0 && persistSnippets.length === 0}
            <div class="text-xs text-(--theme-modal-text)/35">暂无保存的复用函数（临时沙箱状态在页面刷新后清空）</div>
        {:else}
            <div class="flex max-h-44 flex-col gap-1 overflow-y-auto">
                {#each allSnippets as snippet (snippet.scope + ':' + snippet.name)}
                    {@const isPersist = snippet.scope === 'persist'}
                    <details
                        class="rounded-(--radius-xs) border px-2 py-1 text-xs"
                        style="border-color: var(--theme-divider-border);"
                    >
                        <summary class="flex cursor-pointer list-none items-center gap-1.5">
                            <Icon
                                icon={isPersist ? 'mdi:database-lock-outline' : 'mdi:function-variant'}
                                class="size-3.5 shrink-0 text-(--theme-accent-text)"
                            />
                            <span class="shrink-0 font-mono font-bold text-(--theme-modal-text)/80">{snippet.name}</span
                            >
                            <span class="min-w-0 flex-1 text-(--theme-modal-text)/35"
                                >{isPersist ? '持久化' : '临时'} · {docSize(snippet.code)}</span
                            >
                            {#if isPersist}
                                <button
                                    type="button"
                                    onclick={(e) => {
                                        e.preventDefault()
                                        removePersistSnippet(snippet.name)
                                    }}
                                    class="shrink-0 rounded p-0.5 text-(--theme-modal-text)/30 transition-colors hover:text-(--theme-danger-text)"
                                    title="删除持久化片段"
                                >
                                    <Icon icon="mdi:close" class="size-3" />
                                </button>
                            {/if}
                        </summary>
                        <pre
                            class="theme-scrollbar mt-1 max-h-32 overflow-auto rounded-(--radius-xs) p-1.5 font-mono text-xs leading-relaxed"
                            style="background: color-mix(in srgb, var(--theme-modal-text) 6%, transparent);">{snippet.code}</pre>
                    </details>
                {/each}
            </div>
        {/if}
    </div>
</div>
