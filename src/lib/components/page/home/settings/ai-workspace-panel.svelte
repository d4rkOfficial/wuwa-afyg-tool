<script lang="ts">
    /** @desc 笔记与脚本入口：打开各自独立快照弹窗；快照在点击时复制，弹窗不订阅实时 store */
    import { onMount } from 'svelte'
    import Icon from '@iconify/svelte'
    import type { ComponentsProps } from '$lib/types'
    import { mergeClass } from '$lib/utils/component-style'
    import { loadNotes, getTempNotes, getPersistNotes, snapshotNotes } from '$lib/data/ai-notes.svelte'
    import {
        loadSandboxSnippets,
        getTempSandboxSnippets,
        getPersistSandboxSnippets,
        snapshotSandboxSnippets
    } from '$lib/data/ai-sandbox.svelte'
    import { buildNoteSnapshot, buildScriptSnapshot, type SnapshotData } from './ai-snapshot.utils'
    import AiNotesSnapshotModal from './ai-notes-snapshot-modal.svelte'
    import AiScriptsSnapshotModal from './ai-scripts-snapshot-modal.svelte'

    interface Props extends ComponentsProps {}

    let { class: className, style: styleProp }: Props = $props()

    onMount(() => {
        void loadNotes()
        void loadSandboxSnippets()
    })

    const notesCounts = $derived({
        persist: Object.keys(getPersistNotes()).length,
        temp: Object.keys(getTempNotes()).length
    })
    const scriptCounts = $derived({
        persist: Object.keys(getPersistSandboxSnippets()).length,
        temp: Object.keys(getTempSandboxSnippets()).length
    })

    let notesOpen = $state(false)
    let scriptsOpen = $state(false)
    let notesSnapshot = $state<SnapshotData>({ persist: [], temp: [] })
    let scriptsSnapshot = $state<SnapshotData>({ persist: [], temp: [] })
    let notesTakenAt = $state(0)
    let scriptsTakenAt = $state(0)

    const openNotes = async () => {
        await loadNotes()
        const snapshot = snapshotNotes()
        notesSnapshot = {
            persist: buildNoteSnapshot(snapshot.persist),
            temp: buildNoteSnapshot(snapshot.temp)
        }
        notesTakenAt = Date.now()
        notesOpen = true
    }

    const openScripts = async () => {
        await loadSandboxSnippets()
        const snapshot = snapshotSandboxSnippets()
        scriptsSnapshot = {
            persist: buildScriptSnapshot(snapshot.persist),
            temp: buildScriptSnapshot(snapshot.temp)
        }
        scriptsTakenAt = Date.now()
        scriptsOpen = true
    }
</script>

<div class={mergeClass(['grid gap-2 sm:grid-cols-2', className])} style={styleProp}>
    <button
        type="button"
        onclick={openNotes}
        class="bento-flat flex w-full items-center gap-2.5 p-3 text-left transition-colors hover:bg-(--theme-card-bg-hover)"
        title="打开笔记（KV）快照弹窗"
    >
        <span
            class="flex size-9 shrink-0 items-center justify-center rounded-(--radius-sm) bg-(--theme-accent-bg)/15 text-(--theme-accent-text)"
        >
            <Icon icon="mdi:notebook-outline" class="size-5" />
        </span>
        <span class="min-w-0 flex-1">
            <span class="block text-sm font-black tracking-tight">笔记（KV）</span>
            <span class="block text-xs text-(--theme-modal-text)/45">
                持久化 {notesCounts.persist} 条 · 临时 {notesCounts.temp} 条
            </span>
        </span>
        <Icon icon="mdi:chevron-right" class="size-4 shrink-0 text-(--theme-modal-text)/30" />
    </button>
    <button
        type="button"
        onclick={openScripts}
        class="bento-flat flex w-full items-center gap-2.5 p-3 text-left transition-colors hover:bg-(--theme-card-bg-hover)"
        title="打开脚本代码快照弹窗"
    >
        <span
            class="flex size-9 shrink-0 items-center justify-center rounded-(--radius-sm) bg-(--theme-accent-bg)/15 text-(--theme-accent-text)"
        >
            <Icon icon="mdi:code-braces" class="size-5" />
        </span>
        <span class="min-w-0 flex-1">
            <span class="block text-sm font-black tracking-tight">脚本代码</span>
            <span class="block text-xs text-(--theme-modal-text)/45">
                持久化 {scriptCounts.persist} 个 · 临时 {scriptCounts.temp} 个
            </span>
        </span>
        <Icon icon="mdi:chevron-right" class="size-4 shrink-0 text-(--theme-modal-text)/30" />
    </button>
</div>

{#if notesOpen}
    <AiNotesSnapshotModal open onclose={() => (notesOpen = false)} snapshot={notesSnapshot} takenAt={notesTakenAt} />
{/if}
{#if scriptsOpen}
    <AiScriptsSnapshotModal
        open
        onclose={() => (scriptsOpen = false)}
        snapshot={scriptsSnapshot}
        takenAt={scriptsTakenAt}
    />
{/if}
