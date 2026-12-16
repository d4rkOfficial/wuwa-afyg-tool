<script lang="ts">
    /**
     * @desc AI 对话管理弹窗：列出全部会话，支持切换、删除与新建。
     * 独立弹窗承载会话管理，不占用助手顶部区域；节点 portal 到 body，避免被侧栏的玻璃层裁切。
     */
    import Icon from '@iconify/svelte'
    import Modal from '$lib/components/layout/modal.svelte'
    import Button from '$lib/components/ui/button.svelte'
    import type { ComponentsProps } from '$lib/types'
    import { portal } from '$lib/utils/portal'
    import { mergeClass } from '$lib/utils/component-style'
    import type { AiChatSession } from '$lib/data/ai-sessions.svelte'

    interface Props extends ComponentsProps {
        open: boolean
        onclose: () => void
        sessions: AiChatSession[]
        activeId?: string
        busy?: boolean
        onopen: (id: string) => void
        onremove: (id: string) => void
        oncreate: () => void
    }

    let {
        open,
        onclose,
        sessions,
        activeId = '',
        busy = false,
        onopen,
        onremove,
        oncreate,
        class: className,
        style: styleProp
    }: Props = $props()

    const formatTime = (ts: number): string => {
        const date = new Date(ts)
        if (Number.isNaN(date.getTime())) return ''
        return date.toLocaleString('zh-CN', {
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit'
        })
    }
</script>

{#if open}
    <div use:portal>
        <Modal
            {open}
            {onclose}
            backdropClose
            noScroll
            class={mergeClass(['w-[min(92vw,30rem)] bg-(--theme-modal-bg)', className])}
            style={styleProp}
        >
            {#snippet title()}
                <div class="flex min-w-0 items-center gap-2">
                    <Icon icon="mdi:history" class="size-5 shrink-0" style="color: var(--theme-accent-text);" />
                    <span>对话管理</span>
                    <span class="text-sm font-normal text-(--theme-modal-text)/40">共 {sessions.length} 个会话</span>
                </div>
            {/snippet}

            <div class="theme-scrollbar flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto pr-1">
                {#if sessions.length === 0}
                    <div class="flex items-center justify-center py-8 text-sm text-(--theme-modal-text)/40">
                        暂无会话
                    </div>
                {:else}
                    {#each sessions as session (session.id)}
                        {@const active = session.id === activeId}
                        <div
                            class="flex items-center gap-1.5 rounded-(--radius-sm) border px-2 py-2 transition-colors {active
                                ? 'border-(--theme-accent-bg) bg-(--theme-accent-bg)/12'
                                : 'border-transparent hover:bg-(--theme-modal-text)/5'}"
                        >
                            <button
                                type="button"
                                onclick={() => onopen(session.id)}
                                disabled={busy}
                                class="min-w-0 flex-1 text-left disabled:opacity-50"
                                title={session.title}
                            >
                                <span
                                    class="block truncate text-sm {active
                                        ? 'font-black text-(--theme-accent-text)'
                                        : 'text-(--theme-modal-text)/75'}"
                                >
                                    {session.title || '新对话'}
                                </span>
                                <span class="mt-0.5 block truncate text-xs text-(--theme-modal-text)/35 tabular-nums">
                                    更新于 {formatTime(session.updatedAt)} · {session.interactions.length} 次交互
                                </span>
                            </button>
                            {#if active}
                                <span
                                    class="shrink-0 rounded-(--radius-xs) bg-(--theme-accent-bg)/20 px-1.5 py-0.5 text-xs font-bold text-(--theme-accent-text)"
                                >
                                    当前
                                </span>
                            {/if}
                            <button
                                type="button"
                                onclick={() => onremove(session.id)}
                                disabled={busy}
                                class="shrink-0 rounded-(--radius-xs) p-1 text-(--theme-modal-text)/30 transition-colors hover:text-(--theme-danger-text) disabled:opacity-30"
                                title="删除会话"
                                aria-label="删除会话「{session.title}」"
                            >
                                <Icon icon="mdi:close" class="size-4" />
                            </button>
                        </div>
                    {/each}
                {/if}
            </div>

            <div class="flex shrink-0 justify-end border-t pt-3" style="border-color: var(--theme-divider-border);">
                <Button type="button" variant="text" onclick={oncreate} disabled={busy}>
                    <Icon icon="mdi:plus" class="size-4" />
                    新建对话
                </Button>
            </div>
        </Modal>
    </div>
{/if}
