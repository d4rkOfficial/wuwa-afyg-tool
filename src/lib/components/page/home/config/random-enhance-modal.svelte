<script lang="ts">
    import { ROLLABLE_TYPES } from '$knowledge/data/substat-roll'
    import { simulateEnhancement } from '$lib/utils/substat-roll'
    import type { EchoStat } from '$knowledge/data/types'
    import type { ComponentsProps } from '$lib/types'
    import Icon from '@iconify/svelte'
    import Modal from '$lib/components/layout/modal.svelte'

    interface Props extends ComponentsProps {
        existingTypes: string[]
        onclose: () => void
        onresult: (result: { substats: EchoStat[]; attempts: number }) => void
    }

    let { existingTypes, onclose, onresult, class: className, style: styleProp }: Props = $props()

    const available = ROLLABLE_TYPES.filter((t) => !existingTypes.includes(t))
    const PRESELECT = available.filter((t) => t === '暴击率' || t === '暴击伤害')
    let selected = $state<string[]>(PRESELECT)
    let running = $state(false)

    function toggleType(type: string) {
        if (selected.includes(type)) {
            selected = selected.filter((t) => t !== type)
        } else if (selected.length < 5) {
            selected = [...selected, type]
        }
    }

    function handleStart() {
        if (selected.length === 0) return
        running = true
        setTimeout(() => {
            const result = simulateEnhancement(selected)
            onresult(result)
            running = false
            onclose()
        }, 50)
    }
</script>

<Modal open={true} {onclose} backdropClose class="w-96 max-w-[92vw] {className}" style={styleProp}>
    {#snippet title()}
        <Icon icon="mdi:dice-5" class="size-4 shrink-0" style="color: var(--theme-accent-text);" />
        <span class="one-line text-lg font-black">随机强化目标</span>
    {/snippet}
    <div class="mb-2 flex items-center justify-end gap-1.5 px-1">
        <Icon icon="mdi:format-list-bulleted" class="size-4 shrink-0 text-(--theme-modal-text)/35" />
        <span class="one-line text-xs font-black tabular-nums text-(--theme-modal-text)/45">{selected.length}/5</span>
    </div>
    <div class="theme-scrollbar mb-3 max-h-64 space-y-1 overflow-y-auto p-0.5">
        {#each available as type (type)}
            {@const isSelected = selected.includes(type)}
            <button
                type="button"
                data-press=""
                onclick={() => toggleType(type)}
                disabled={running}
                class={[
                    'bento-flat flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm transition-colors',
                    isSelected
                        ? 'border-(--theme-accent-bg) font-black text-(--theme-accent-text)'
                        : 'text-(--theme-modal-text)/60 hover:border-(--theme-accent-bg) hover:text-(--theme-modal-text)'
                ].join(' ')}
            >
                <span class="one-line min-w-0 flex-1">{type}</span>
                {#if isSelected}
                    <Icon icon="mdi:check" class="size-4 shrink-0" />
                {/if}
            </button>
        {/each}
    </div>
    <button
        type="button"
        data-press=""
        onclick={handleStart}
        disabled={selected.length === 0 || running}
        class={[
            'flex w-full items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 text-sm font-black transition-colors',
            selected.length > 0 && !running
                ? 'hover:opacity-85'
                : 'cursor-not-allowed bg-(--theme-input-bg) text-(--theme-modal-text)/30'
        ].join(' ')}
        style={selected.length > 0 && !running
            ? 'background: var(--theme-accent-bg); color: var(--theme-accent-text-on-bg);'
            : ''}
    >
        {#if running}
            <Icon icon="mdi:loading" class="size-4 animate-spin" />
            强化中…
        {:else}
            <Icon icon="mdi:dice-5" class="size-4" />
            开始强化
        {/if}
    </button>
</Modal>
