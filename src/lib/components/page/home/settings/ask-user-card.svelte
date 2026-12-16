<script lang="ts">
    /**
     * @desc AI 助手的交互提问卡：填空题（ask_user）与待填表格（ask_table）。
     * 用户提交 → onresolve(submitted=true)；卸载/放弃 → onresolve(submitted=false)。
     */
    import { onDestroy } from 'svelte'
    import Icon from '@iconify/svelte'
    import Button from '$lib/components/ui/button.svelte'
    import { mergeClass } from '$lib/utils/component-style'
    import type { ComponentsProps } from '$lib/types'
    import type { AskRequest, AskResult } from '$lib/ai/tools/ask-user.types'
    import {
        buildFillResult,
        buildTableResult,
        cancelResultOf,
        clampTableDraft,
        fillDraftOf,
        settleOnce,
        tableDraftOf
    } from './ask-user-card.utils'
    import { MAX_TABLE_ROWS } from '$lib/ai/tools/ask-user.types'

    interface Props extends ComponentsProps {
        request: AskRequest
        onresolve: (result: AskResult) => void
        embedded?: boolean
    }

    let { request, onresolve, embedded = false, class: className, style: styleProp }: Props = $props()

    const uid = $props.id()
    let settled = false
    let fillDraft = $state<Record<string, string>>(request.kind === 'fill' ? fillDraftOf(request) : {})
    let tableDraft = $state<string[][]>(request.kind === 'table' ? tableDraftOf(request) : [])
    let submitted = false
    const settle = settleOnce((result: AskResult) => {
        settled = true
        onresolve(result)
    })

    // request 换新时重置草稿（父组件通常用 {#key} 重挂，这里兜底）
    $effect(() => {
        if (request.kind === 'fill') fillDraft = fillDraftOf(request)
        else tableDraft = tableDraftOf(request)
    })

    function submit() {
        submitted = true
        if (request.kind === 'table')
            settle(buildTableResult(request, clampTableDraft(request.columns, tableDraft), true))
        else settle(buildFillResult(request, fillDraft, true))
    }

    function addRow() {
        if (request.kind !== 'table' || tableDraft.length >= MAX_TABLE_ROWS) return
        tableDraft = [...tableDraft, request.columns.map(() => '')]
    }

    onDestroy(() => {
        if (!settled && !submitted) settle(cancelResultOf(request))
    })
</script>

<div
    class={mergeClass(['flex flex-col gap-2 text-sm', embedded ? '' : 'glass rounded-(--radius-lg) p-3', className])}
    style={styleProp || ''}
>
    <div class="flex items-start gap-2">
        <Icon
            icon={request.kind === 'table' ? 'mdi:table-edit' : 'mdi:comment-question-outline'}
            class="mt-0.5 size-4 shrink-0"
            style="color: var(--theme-accent-text);"
        />
        <div class="min-w-0 flex-1">
            <div id={`${uid}-title`} class="font-black tracking-tight text-(--theme-modal-text)">
                {request.title || (request.kind === 'table' ? '请填写表格' : '请回答问题')}
            </div>
            {#if request.description}
                <div class="mt-0.5 text-xs leading-relaxed text-(--theme-modal-text)/55">{request.description}</div>
            {/if}
        </div>
    </div>

    {#if request.kind === 'fill'}
        <div class="flex flex-col gap-2">
            {#each request.questions as q, qi (q.id ?? qi)}
                {@const id = q.id ?? ''}
                <label class="flex flex-col gap-1">
                    <span class="text-xs font-bold leading-snug text-(--theme-modal-text)/80">
                        {qi + 1}. {q.question}
                        {#if q.required}<span style="color: var(--theme-danger-text);"> *</span>{/if}
                    </span>
                    {#if q.description}
                        <span class="text-xs leading-snug text-(--theme-modal-text)/50">{q.description}</span>
                    {/if}
                    <input
                        type="text"
                        bind:value={fillDraft[id]}
                        placeholder={q.placeholder || '填写你的答案（留空视为跳过）'}
                        class="h-9 w-full rounded-lg border border-(--theme-card-border) bg-(--theme-input-bg) px-3 text-sm outline-none placeholder:text-(--theme-modal-text)/30 focus:border-(--theme-accent-bg)"
                    />
                </label>
            {/each}
        </div>
    {:else}
        <div class="overflow-x-auto rounded-lg border border-(--theme-card-border)">
            <table class="w-full border-collapse text-xs">
                <thead>
                    <tr>
                        {#each request.columns as col, ci (ci)}
                            <th
                                class="border-b border-r border-(--theme-card-border) px-2 py-1.5 text-left font-black text-(--theme-modal-text)/75 last:border-r-0"
                            >
                                {col}
                            </th>
                        {/each}
                    </tr>
                </thead>
                <tbody>
                    {#each tableDraft as row, ri (ri)}
                        <tr>
                            {#each request.columns as _, ci (ci)}
                                <td class="border-b border-r border-(--theme-card-border) p-0 last:border-r-0">
                                    <input
                                        type="text"
                                        bind:value={row[ci]}
                                        placeholder="填写…"
                                        class="h-8 w-full min-w-20 bg-transparent px-2 text-xs outline-none placeholder:text-(--theme-modal-text)/25 focus:bg-(--theme-accent-bg)/10"
                                    />
                                </td>
                            {/each}
                        </tr>
                    {/each}
                </tbody>
            </table>
        </div>
        {#if tableDraft.length < MAX_TABLE_ROWS}
            <button
                type="button"
                onclick={addRow}
                class="self-start rounded-lg px-2 py-1 text-xs font-bold text-(--theme-accent-text) transition-colors hover:bg-(--theme-accent-bg)/15"
            >
                + 添加一行（{tableDraft.length}/{MAX_TABLE_ROWS}）
            </button>
        {/if}
    {/if}

    <div class="flex items-center justify-between gap-2">
        <span class="text-xs text-(--theme-modal-text)/45">
            {request.kind === 'table' ? '留空的格子会以空字符串提交' : '留空的题会标记为未作答（跳过）'}
        </span>
        <Button
            type="button"
            variant="text"
            compact
            onclick={submit}
            backgroundImage="var(--theme-accent-bg)"
            textColor="var(--theme-accent-text-on-bg)"
            title="提交给助手"
        >
            提交
        </Button>
    </div>
</div>
