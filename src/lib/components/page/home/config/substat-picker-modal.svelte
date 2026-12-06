<script lang="ts">
    /** @desc 副词条选择弹窗（工程-词条配置页与词条集的方案编辑器共用）：已存在的词条置灰不可重复选择 */
    import Modal from '$lib/components/layout/modal.svelte'
    import Icon from '@iconify/svelte'
    import type { ComponentsProps } from '$lib/types'
    import { SUBSTAT_OPTIONS } from '$lib/consts/stat-data'

    interface Props extends ComponentsProps {
        open: boolean
        /** @desc 该声骸已有的副词条类型（置灰） */
        existingTypes: string[]
        onpick: (label: string) => void
        onclose: () => void
    }

    let { open, existingTypes, onpick, onclose, class: className, style: styleProp }: Props = $props()
</script>

<Modal {open} {onclose} backdropClose class="w-96 max-w-[92vw] {className}" style={styleProp}>
    {#snippet title()}
        <Icon icon="mdi:tune-variant" class="size-4 shrink-0" style="color: var(--theme-accent-text);" />
        <span class="one-line text-lg font-black">选择副词条</span>
    {/snippet}
    <div class="theme-scrollbar max-h-72 space-y-1 overflow-y-auto p-0.5">
        {#each SUBSTAT_OPTIONS as opt (opt.label)}
            {@const exists = existingTypes.includes(opt.label)}
            <button
                type="button"
                data-press=""
                onclick={() => {
                    if (!exists) onpick(opt.label)
                }}
                disabled={exists}
                class={[
                    'bento-flat flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm transition-colors',
                    exists
                        ? 'cursor-not-allowed text-(--theme-modal-text)/20'
                        : 'text-(--theme-modal-text) hover:border-(--theme-accent-bg) hover:bg-(--theme-card-bg-focused)'
                ].join(' ')}
            >
                <span class="one-line min-w-0 flex-1 font-black">{opt.label}</span>
                <span class="one-line shrink-0 text-xs font-black text-(--theme-modal-text)/40">{opt.unit}</span>
                {#if exists}
                    <Icon icon="mdi:check" class="size-4 shrink-0 text-(--theme-accent-text)" />
                {/if}
            </button>
        {/each}
    </div>
</Modal>
