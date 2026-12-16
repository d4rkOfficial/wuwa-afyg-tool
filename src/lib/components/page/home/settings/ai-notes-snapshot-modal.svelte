<script lang="ts">
    /** @desc 设置页笔记（KV）快照弹窗：独立 Modal 层，打开时固定快照，内容不随 Agent 实时写入更新 */
    import Icon from '@iconify/svelte'
    import type { ComponentsProps } from '$lib/types'
    import Modal from '$lib/components/layout/modal.svelte'
    import { portal } from '$lib/utils/portal'
    import { mergeClass } from '$lib/utils/component-style'
    import AiSnapshotBody from './ai-snapshot-body.svelte'
    import type { SnapshotData } from './ai-snapshot.utils'

    interface Props extends ComponentsProps {
        open: boolean
        onclose?: () => void
        snapshot: SnapshotData
        takenAt?: number
    }

    let { open, onclose, snapshot, takenAt, class: className, style: styleProp }: Props = $props()
</script>

{#if open}
    <div use:portal>
        <Modal
            {open}
            {onclose}
            backdropClose
            noScroll
            class={mergeClass(['h-[min(78vh,620px)] w-[min(94vw,780px)]', className])}
            style={styleProp}
        >
            {#snippet title()}
                <div class="flex min-w-0 items-center gap-2">
                    <Icon
                        icon="mdi:notebook-outline"
                        class="size-5 shrink-0"
                        style="color: var(--theme-accent-text);"
                    />
                    <span>笔记（KV）</span>
                </div>
            {/snippet}
            <AiSnapshotBody kind="notes" {snapshot} {takenAt} />
        </Modal>
    </div>
{/if}
