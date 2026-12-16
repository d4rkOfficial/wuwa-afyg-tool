<script lang="ts">
    /** @desc 渲染一条助手活动：正文 / 思考 / 提示 / 工具卡片 / 安全 HTML 块 / 压缩标记 */
    import Icon from '@iconify/svelte'
    import { renderMarkdown } from '$lib/ai/markdown'
    import { formatToolActivityDetail } from './ai-tools.utils'
    import ChatHtmlBlock from './chat-html-block.svelte'
    import type { AssistantActivity } from '$lib/ai/chat-types'
    import type { ComponentsProps } from '$lib/types'
    import { mergeClass } from '$lib/utils/component-style'

    interface Props extends ComponentsProps {
        activity: AssistantActivity
    }

    let { activity, class: className, style: styleProp }: Props = $props()
    let toolExpanded = $state(false)

    const toolDetail = $derived(activity.kind === 'tool' ? formatToolActivityDetail(activity) : null)
    const md = $derived(activity.kind === 'text' ? renderMarkdown(activity.text) : '')
    const noticeTone = $derived.by(() => {
        if (activity.kind !== 'notice') return 'info'
        if (activity.tone === 'error') return 'error'
        if (activity.tone === 'warn') return 'warn'
        return 'info'
    })
</script>

<div class={mergeClass(['min-w-0', className])} style={styleProp || ''}>
    {#if activity.kind === 'text'}
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div class="ai-md min-w-0 max-w-full pl-1.5 text-sm leading-relaxed" data-activity="text">
            {@html md}
        </div>
    {:else if activity.kind === 'reasoning'}
        <details class="pl-1.5 text-xs text-(--theme-modal-text)/55" data-activity="reasoning">
            <summary
                class="cursor-pointer select-none list-none font-bold text-(--theme-modal-text)/50 hover:text-(--theme-modal-text)/75"
            >
                <span class="inline-flex items-center gap-1">
                    <Icon icon="mdi:brain" class="size-3.5" />
                    思考过程
                </span>
            </summary>
            <div
                class="mt-1 whitespace-pre-wrap break-words border-l-2 pl-2 leading-relaxed"
                style="border-color: var(--theme-divider-border);"
            >
                {activity.text}
            </div>
        </details>
    {:else if activity.kind === 'notice'}
        <div
            class="flex items-start gap-1.5 rounded-(--radius-sm) border px-2 py-1.5 text-xs leading-relaxed"
            style="border-color: var(--theme-divider-border); color: {noticeTone === 'error'
                ? 'var(--theme-danger-text)'
                : 'var(--theme-modal-text)'}; background: color-mix(in srgb, {noticeTone === 'error'
                ? 'var(--theme-danger-bg)'
                : 'var(--theme-modal-text)'} 6%, transparent);"
        >
            <Icon
                icon={noticeTone === 'error' ? 'mdi:alert-circle-outline' : 'mdi:information-outline'}
                class="mt-0.5 size-3.5 shrink-0"
            />
            <span class="min-w-0 whitespace-pre-wrap break-words">{activity.text}</span>
        </div>
    {:else if activity.kind === 'tool' && toolDetail}
        <div
            class="overflow-hidden rounded-(--radius-sm) border"
            style="border-color: {activity.status === 'error'
                ? 'color-mix(in srgb, var(--theme-danger-text) 45%, var(--theme-divider-border))'
                : 'var(--theme-divider-border)'};"
            data-activity="tool"
        >
            <button
                type="button"
                onclick={() => (toolExpanded = !toolExpanded)}
                aria-expanded={toolExpanded}
                title={toolExpanded ? '收起详情' : '展开详情'}
                class="flex w-full items-center gap-1.5 px-2 py-1.5 text-left transition-colors hover:bg-(--theme-modal-text)/5"
            >
                <Icon
                    icon={activity.icon}
                    class="size-3.5 shrink-0"
                    style="color: {activity.status === 'error'
                        ? 'var(--theme-danger-text)'
                        : 'var(--theme-accent-text)'};"
                />
                <span class="shrink-0 text-xs font-black tracking-tight text-(--theme-modal-text)/80"
                    >{activity.title}</span
                >
                <span class="one-line min-w-0 flex-1 text-xs text-(--theme-modal-text)/45">{activity.detail}</span>
                {#if activity.status === 'running'}
                    <Icon icon="mdi:loading" class="size-3.5 shrink-0 animate-spin text-(--theme-accent-text)" />
                {:else if activity.status === 'error'}
                    <Icon icon="mdi:alert-circle" class="size-3.5 shrink-0" style="color: var(--theme-danger-text);" />
                {:else}
                    <Icon icon="mdi:check-circle" class="size-3.5 shrink-0" style="color: var(--theme-accent-text);" />
                {/if}
                <Icon
                    icon={toolExpanded ? 'mdi:chevron-up' : 'mdi:chevron-down'}
                    class="size-3.5 shrink-0 opacity-40"
                />
            </button>
            {#if toolExpanded}
                <div class="border-t px-2 py-1.5 text-xs" style="border-color: var(--theme-divider-border);">
                    <div class="text-xs font-black tracking-wide text-(--theme-modal-text)/40">
                        {toolDetail.requestLabel}
                    </div>
                    {#if activity.name === 'sandbox' && activity.args.action !== 'save'}
                        <pre
                            class="theme-scrollbar mt-1 max-h-40 overflow-auto rounded-(--radius-xs) p-1.5 font-mono text-xs leading-relaxed"
                            style="background: color-mix(in srgb, var(--theme-modal-text) 6%, transparent);">{toolDetail.requestText}</pre>
                    {:else if activity.name === 'sandbox' && activity.args.action === 'save'}
                        <pre
                            class="theme-scrollbar mt-1 max-h-40 overflow-auto rounded-(--radius-xs) p-1.5 font-mono text-xs leading-relaxed"
                            style="background: color-mix(in srgb, var(--theme-modal-text) 6%, transparent);">{toolDetail.requestText}</pre>
                    {:else}
                        <div class="mt-0.5 whitespace-pre-wrap break-words text-(--theme-modal-text)/70">
                            {toolDetail.requestText}
                        </div>
                    {/if}
                    <div class="mt-2 text-xs font-black tracking-wide text-(--theme-modal-text)/40">
                        {toolDetail.responseLabel}
                    </div>
                    <div
                        class="mt-0.5 whitespace-pre-wrap break-words"
                        style="color: {activity.status === 'error'
                            ? 'var(--theme-danger-text)'
                            : 'var(--theme-modal-text)/75'};"
                    >
                        {toolDetail.responseText || '执行中…'}
                    </div>
                </div>
            {/if}
        </div>
    {:else if activity.kind === 'html'}
        <ChatHtmlBlock html={activity.html} title={activity.title} height={activity.height} />
    {:else if activity.kind === 'compaction'}
        <div
            class="flex items-center gap-1.5 rounded-(--radius-sm) border px-2 py-1.5 text-xs text-(--theme-modal-text)/55"
            style="border-color: var(--theme-divider-border);"
            data-activity="compaction"
        >
            <Icon icon="mdi:archive-arrow-down-outline" class="size-3.5 shrink-0" />
            <span>
                已压缩 {activity.summarizedCount} 条历史 · 估算 {activity.tokensBefore} → {activity.tokensAfter} token（原始气泡仍保留在界面）
            </span>
        </div>
    {/if}
</div>
