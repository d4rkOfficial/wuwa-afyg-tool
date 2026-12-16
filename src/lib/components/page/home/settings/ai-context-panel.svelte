<script lang="ts">
    import Icon from '@iconify/svelte'
    import type { ComponentsProps } from '$lib/types'
    import Modal from '$lib/components/layout/modal.svelte'
    import { mergeClass } from '$lib/utils/component-style'
    import { portal } from '$lib/utils/portal'
    import AiWorkspacePanel from './ai-workspace-panel.svelte'
    import {
        describeTurnPhase,
        getContextSegments,
        getLastCompaction,
        getLastTurnSummary,
        getSessionUsage,
        getTurnRuntime,
        getTurnUsage,
        resetDisabledSegments,
        toggleSegmentDisabled
    } from '$lib/ai/turn-state.svelte'
    import { clearChanges, getChangeCount } from '$lib/ai/change-queue.svelte'
    import { addToast } from '$lib/data/toast.svelte'
    import {
        cacheHitRate,
        formatDuration,
        formatPercent,
        formatTokens,
        summarizeTurn,
        type UsageTotals
    } from '$lib/ai/token-usage'

    interface Props extends ComponentsProps {
        // 弹窗是否打开（入口在助手头部标题下方状态行；默认关闭）
        open?: boolean
        onclose?: () => void
        // 清空对话历史（由助手宿主执行，面板不持有消息）
        onClearHistory?: () => void
        /** @desc 压缩历史（由助手宿主执行：面板不持有消息，也不发请求） */
        onCompactHistory?: () => void
        /** @desc 压缩请求进行中：按钮禁用并换文案 */
        compacting?: boolean
    }

    let {
        open = false,
        onclose,
        onClearHistory,
        onCompactHistory,
        compacting = false,
        class: className,
        style: styleProp
    }: Props = $props()

    const segments = $derived(getContextSegments())
    const runtime = $derived(getTurnRuntime())
    const turnUsage = $derived(getTurnUsage())
    const sessionUsage = $derived(getSessionUsage())
    const summary = $derived(getLastTurnSummary())
    const lastCompaction = $derived(getLastCompaction())
    const changeCount = $derived(getChangeCount())

    // 分段合计：仅统计「启用且非空」的段（它们才会进本轮请求）
    const totalTokens = $derived(segments.filter((s) => s.enabled && !s.empty).reduce((sum, s) => sum + s.tokens, 0))
    const activeSegments = $derived(segments.filter((s) => s.enabled && !s.empty).length)
    const disabledSegments = $derived(segments.filter((s) => !s.enabled).length)

    interface UsageRow {
        label: string
        value: string
    }

    /** @desc usage 行（字段缺失显示「—」，不臆造；有估算回退时在标题处标注） */
    const usageRows = (usage: UsageTotals, requests: number): UsageRow[] => {
        if (requests === 0) return [{ label: 'usage', value: '—（尚未返回 usage）' }]
        const hit = usage.cacheHitTokens
        const miss = usage.cacheMissTokens
        const cacheDetail =
            hit === undefined
                ? '（服务商未提供）'
                : `（hit ${formatTokens(hit)}${miss === undefined ? '' : ` · miss ${formatTokens(miss)}`}）`
        return [
            { label: 'prompt', value: formatTokens(usage.promptTokens) },
            { label: 'completion', value: formatTokens(usage.completionTokens) },
            { label: '合计', value: formatTokens(usage.totalTokens) },
            { label: '缓存命中', value: `${formatPercent(cacheHitRate(usage))}${cacheDetail}` }
        ]
    }

    const phaseText = $derived(describeTurnPhase(runtime))

    const usageSource = (usage: UsageTotals, requests: number): string => {
        if (requests === 0) return '—'
        if (usage.estimatedRequests === 0) return '服务商 usage'
        if (usage.estimatedRequests >= requests) return '本地估算（服务商未提供）'
        return `服务商 usage + ${usage.estimatedRequests} 次本地估算`
    }

    const onClearChanges = () => {
        const count = changeCount
        clearChanges()
        addToast(count > 0 ? `已清空 ${count} 条待上报变化` : '变化队列本就是空的', 'info')
    }
</script>

{#if open}
    <div use:portal>
        <Modal
            {open}
            {onclose}
            backdropClose
            noScroll
            class={mergeClass(['w-[min(94vw,44rem)]', className])}
            style={styleProp}
        >
            {#snippet title()}
                <div class="flex min-w-0 items-center gap-2">
                    <Icon
                        icon="mdi:layers-triple-outline"
                        class="size-5 shrink-0"
                        style="color: var(--theme-accent-text);"
                    />
                    <span>当前会话状态</span>
                </div>
            {/snippet}
            <div class="theme-scrollbar flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pr-1">
                <!-- 用量（本轮 / 本会话累计） -->
                <div class="bento-flat flex flex-col gap-1.5 p-2.5">
                    <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span class="flex items-center gap-1 text-sm font-black tracking-tight">
                            <Icon
                                icon="mdi:chart-timeline-variant"
                                class="size-4"
                                style="color: var(--theme-accent-text);"
                            />
                            用量
                        </span>
                        <span class="text-sm text-(--theme-modal-text)/40">本轮</span>
                        <span class="one-line min-w-0 flex-1 text-sm text-(--theme-modal-text)/35">
                            {usageSource(turnUsage, turnUsage.requests)}
                        </span>
                    </div>
                    <div class="flex flex-wrap gap-x-3 gap-y-1 tabular-nums">
                        {#each usageRows(turnUsage, turnUsage.requests) as row (row.label)}
                            <span class="flex items-baseline gap-1 text-sm">
                                <span class="text-(--theme-modal-text)/40">{row.label}</span>
                                <span class="font-black break-all">{row.value}</span>
                            </span>
                        {/each}
                    </div>
                    <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1 tabular-nums">
                        <span class="text-sm text-(--theme-modal-text)/40">
                            累计（本会话 {sessionUsage.turns} 轮 / {sessionUsage.requests} 请求）
                        </span>
                        {#each usageRows(sessionUsage, sessionUsage.requests) as row (row.label)}
                            <span class="flex items-baseline gap-1 text-sm">
                                <span class="text-(--theme-modal-text)/40">{row.label}</span>
                                <span class="break-all">{row.value}</span>
                            </span>
                        {/each}
                    </div>
                </div>

                <!-- 上下文分段 -->
                <div class="bento-flat flex flex-col gap-1.5 p-2.5">
                    <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span class="flex items-center gap-1 text-sm font-black tracking-tight">
                            <Icon
                                icon="mdi:layers-triple-outline"
                                class="size-4"
                                style="color: var(--theme-accent-text);"
                            />
                            上下文分段
                        </span>
                        <span class="text-sm text-(--theme-modal-text)/40 tabular-nums">
                            合计 {formatTokens(totalTokens)} token（估算） · 启用 {activeSegments}/{segments.length}
                            {#if disabledSegments > 0}
                                · <span class="text-(--theme-danger-text)/70"
                                    >已禁用 {disabledSegments}（下一轮生效）</span
                                >
                            {/if}
                        </span>
                        {#if disabledSegments > 0}
                            <button
                                onclick={resetDisabledSegments}
                                class="glass rounded-(--radius-xs) px-2 py-0.5 text-sm text-(--theme-modal-text)/50 transition-colors hover:text-(--theme-modal-text)"
                            >
                                全部恢复
                            </button>
                        {/if}
                    </div>

                    {#if segments.length === 0}
                        <div class="flex items-center gap-2 py-2 text-sm text-(--theme-modal-text)/35">
                            <Icon icon="mdi:layers-off-outline" class="size-4 shrink-0" />
                            <span class="tabular-nums">0</span>
                        </div>
                    {:else}
                        <div class="flex flex-col gap-1">
                            {#each segments as seg (seg.id)}
                                <div
                                    class="glass flex items-center gap-1.5 rounded-(--radius-xs) px-2 py-1 {seg.enabled
                                        ? ''
                                        : 'opacity-45'}"
                                    title={seg.text ? seg.text.slice(0, 400) : '该段本轮无内容'}
                                >
                                    <input
                                        type="checkbox"
                                        checked={seg.enabled}
                                        onchange={() => toggleSegmentDisabled(seg.id)}
                                        class="size-4 shrink-0 cursor-pointer accent-(--theme-accent-bg)"
                                        title={seg.enabled ? '临时禁用该段（仅本会话影响，不写入设置）' : '恢复该段'}
                                    />
                                    <span
                                        class="shrink-0 text-sm {seg.enabled
                                            ? 'font-black'
                                            : 'font-black line-through'}"
                                    >
                                        {seg.label}
                                    </span>
                                    {#if seg.empty}
                                        <span class="shrink-0 text-sm text-(--theme-modal-text)/30">无内容</span>
                                    {:else if !seg.enabled}
                                        <span class="shrink-0 text-sm text-(--theme-danger-text)/70">已禁用</span>
                                    {/if}
                                    <span class="min-w-0 flex-1"></span>
                                    <span class="shrink-0 text-sm text-(--theme-modal-text)/40 tabular-nums">
                                        {seg.charCount} 字符 · ≈{formatTokens(seg.tokens)} · {Math.round(
                                            seg.ratio * 100
                                        )}%
                                    </span>
                                    <span
                                        class="h-1 w-10 shrink-0 overflow-hidden rounded-(--radius-xs)"
                                        style="background: color-mix(in srgb, var(--theme-modal-text) 12%, transparent);"
                                    >
                                        <span
                                            class="block h-full"
                                            style="width: {Math.round(seg.ratio * 100)}%; background: {seg.enabled
                                                ? 'var(--theme-accent-bg)'
                                                : 'var(--theme-modal-text)'};"
                                        ></span>
                                    </span>
                                </div>
                            {/each}
                        </div>
                    {/if}
                </div>

                <!-- 笔记与代码沙箱 -->
                <AiWorkspacePanel />

                <!-- 实时运行情况 -->
                <div class="bento-flat flex flex-col gap-1.5 p-2.5">
                    <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span class="flex items-center gap-1 text-sm font-black tracking-tight">
                            <Icon icon="mdi:speedometer" class="size-4" style="color: var(--theme-accent-text);" />
                            运行情况
                        </span>
                        <span class="flex items-center gap-1 text-sm tabular-nums">
                            <span
                                class="inline-block size-1.5 shrink-0 rounded-full"
                                style="background: {runtime.running
                                    ? 'var(--theme-accent-bg)'
                                    : 'currentColor'}; opacity: {runtime.running ? 1 : 0.3};"
                            ></span>
                            {phaseText}
                        </span>
                        <span class="text-sm text-(--theme-modal-text)/40 tabular-nums">
                            {runtime.running ? `已耗时 ${formatDuration(runtime.elapsedMs)}` : ''}
                        </span>
                    </div>

                    {#if summary && !runtime.running}
                        <div class="text-sm break-words text-(--theme-modal-text)/50 tabular-nums">
                            {summarizeTurn(summary)}
                        </div>
                    {/if}

                    {#if runtime.toolCalls.length > 0}
                        <div class="flex flex-col gap-0.5">
                            {#each runtime.toolCalls as call, i (i)}
                                <div class="flex items-center gap-1.5 text-sm">
                                    <Icon
                                        icon={call.ok === false
                                            ? 'mdi:close-circle-outline'
                                            : call.ok === undefined
                                              ? 'mdi:loading'
                                              : 'mdi:check-circle'}
                                        class="size-4 shrink-0"
                                        style="color: {call.ok === false
                                            ? 'var(--theme-danger-text)'
                                            : 'var(--theme-accent-text)'};"
                                    />
                                    <span class="shrink-0 font-black">{call.name}</span>
                                    <span class="shrink-0 text-(--theme-modal-text)/40 tabular-nums">
                                        {call.durationMs === undefined ? '执行中…' : formatDuration(call.durationMs)}
                                    </span>
                                    {#if call.summary}
                                        <span class="one-line min-w-0 flex-1 text-(--theme-modal-text)/40"
                                            >{call.summary}</span
                                        >
                                    {/if}
                                </div>
                            {/each}
                        </div>
                    {/if}
                </div>

                {#if lastCompaction}
                    <!-- 上次压缩的结果：只展示统计，摘要正文在对话区的压缩标记里可展开 -->
                    <div class="glass flex flex-wrap items-center gap-x-2 gap-y-1 rounded-(--radius-sm) p-2.5 text-sm">
                        <span class="flex items-center gap-1 font-black tracking-tight">
                            <Icon
                                icon="mdi:archive-arrow-down-outline"
                                class="size-4"
                                style="color: var(--theme-accent-text);"
                            />
                            上次压缩
                        </span>
                        <span class="text-(--theme-modal-text)/45 tabular-nums">
                            已压掉 {lastCompaction.summarizedCount} 条 · 历史 ≈{formatTokens(
                                lastCompaction.tokensBefore
                            )} → ≈{formatTokens(lastCompaction.tokensAfter)} token（估算）
                        </span>
                    </div>
                {/if}

                <!-- 操作 -->
                <div class="flex flex-wrap gap-1.5">
                    <button
                        type="button"
                        onclick={() => onCompactHistory?.()}
                        disabled={compacting}
                        class="glass flex items-center gap-1 rounded-(--radius-sm) px-2.5 py-1.5 text-sm text-(--theme-modal-text)/60 transition-colors hover:text-(--theme-modal-text) disabled:opacity-45"
                        title="把较旧的历史交给模型压成一份摘要，用「摘要 + 最近若干条原文」替换它（不删对话气泡）"
                    >
                        <Icon icon={compacting ? 'mdi:loading' : 'mdi:archive-arrow-down-outline'} class="size-3.5" />
                        {compacting ? '正在压缩…' : '压缩历史'}
                    </button>
                    <button
                        type="button"
                        onclick={() => onClearHistory?.()}
                        class="glass flex items-center gap-1 rounded-(--radius-sm) px-2.5 py-1.5 text-sm text-(--theme-modal-text)/60 transition-colors hover:text-(--theme-modal-text)"
                        title="清空对话历史与本会话用量累计"
                    >
                        <Icon icon="mdi:broom" class="size-3.5" />
                        清空对话历史
                    </button>
                    <button
                        type="button"
                        onclick={onClearChanges}
                        class="glass flex items-center gap-1 rounded-(--radius-sm) px-2.5 py-1.5 text-sm text-(--theme-modal-text)/60 transition-colors hover:text-(--theme-modal-text)"
                        title="丢弃队列里待上报的工程变化（已注入的历史消息不回退）"
                    >
                        <Icon icon="mdi:delete-sweep-outline" class="size-3.5" />
                        清空变化队列（待上报 {changeCount}）
                    </button>
                </div>
            </div>
        </Modal>
    </div>
{/if}
