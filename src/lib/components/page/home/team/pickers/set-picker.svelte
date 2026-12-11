<script lang="ts">
    import CachedImage from '$lib/components/ui/cached-image.svelte'
    import type { SelectedSet } from '$lib/types/project'
    import type { EchoSetItem } from '$lib/api/types'
    import type { ComponentsProps } from '$lib/types'
    import Icon from '@iconify/svelte'
    import { mergeClass } from '$lib/utils/component-style'
    import {
        MAX_SET_PIECES,
        canPickPiece,
        formatSetSelection,
        togglePieceSelection,
        totalPiecesOf
    } from '$lib/utils/set-selection'
    import EmptyState from '$lib/components/ui/empty-state.svelte'
    import Modal from '$lib/components/layout/modal.svelte'
    import PickerFooter from './picker-footer.svelte'

    interface Props extends ComponentsProps {
        open: boolean
        onclose: () => void
        onconfirm: (sets: SelectedSet[]) => void
        echoSets: EchoSetItem[]
        pinnedSets: string[]
        initialSets: SelectedSet[]
        icons?: Record<string, string>
    }

    let {
        open,
        onclose,
        onconfirm,
        echoSets,
        pinnedSets,
        initialSets,
        icons = {},
        class: className,
        style: styleProp
    }: Props = $props()

    let selected = $state<SelectedSet[]>([])

    $effect(() => {
        if (open) selected = initialSets.map((s) => ({ ...s }))
    })

    /** @desc 有效件数 / 剩余部位 / 可点判定 / 切换 / 文案全部走 `$lib/utils/set-selection`（与 AI 工具同一口径） */
    let totalPieces = $derived(totalPiecesOf(selected))

    let pinnedList = $derived(
        pinnedSets.map((name) => echoSets.find((s) => s.name === name)).filter((s): s is EchoSetItem => s !== undefined)
    )
    let otherList = $derived(echoSets.filter((s) => !pinnedSets.includes(s.name)))

    function isSelected(name: string): SelectedSet | undefined {
        return selected.find((s) => s.name === name)
    }

    function isPieceSelected(name: string, pieces: number): boolean {
        return selected.some((s) => s.name === name && s.pieces === pieces)
    }

    function isPieceAvailable(name: string, pieces: number): boolean {
        return canPickPiece(selected, name, pieces)
    }

    function togglePiece(name: string, pieces: number) {
        selected = togglePieceSelection(selected, name, pieces)
    }

    function handleConfirm() {
        onconfirm(selected)
        onclose()
    }

    const formatSets = formatSetSelection
</script>

<Modal {open} {onclose} backdropClose class={mergeClass(['w-150 max-w-[90vw]', className])} style={styleProp}>
    {#snippet title()}
        <Icon icon="mdi:layers-outline" class="size-5 shrink-0" style="color: var(--theme-accent-text);" />
        <h3 class="one-line">套装</h3>
    {/snippet}

    {#if pinnedList.length > 0}
        <div class="mb-3 flex items-center gap-2 px-1 text-sm font-black tracking-tight text-(--theme-modal-text)/70">
            <Icon icon="mdi:star" class="size-4 shrink-0" />
            <span class="one-line">首位套装</span>
        </div>
        <div class="grid grid-cols-1 gap-2 xl:grid-cols-2 xl:gap-x-4">
            {#each pinnedList as set (set.name)}
                <div class="bento-flat flex flex-col gap-3 rounded-xl p-4">
                    <div class="flex min-w-0 items-center gap-2">
                        {#if icons[set.name]}
                            <CachedImage src={icons[set.name]} alt="" class="size-8 shrink-0 object-contain" />
                        {/if}
                        <span class="one-line min-w-0 text-sm font-black">{set.name}</span>
                    </div>
                    <div class="flex flex-wrap gap-1.5">
                        {#each set.pieces as piece (piece)}
                            <button
                                type="button"
                                data-press=""
                                onclick={() => togglePiece(set.name, piece)}
                                disabled={!isPieceAvailable(set.name, piece)}
                                class={mergeClass([
                                    'rounded-lg border px-3 py-1.5 text-sm font-black transition-colors',
                                    isPieceSelected(set.name, piece)
                                        ? 'border-(--theme-accent-bg) bg-[color-mix(in_srgb,var(--theme-accent-bg)_15%,transparent)] text-(--theme-accent-text)'
                                        : 'border-(--theme-card-border) text-(--theme-modal-text)/65 hover:border-(--theme-accent-bg) hover:text-(--theme-modal-text)',
                                    !isPieceAvailable(set.name, piece) && !isSelected(set.name)
                                        ? 'pointer-events-none opacity-30'
                                        : ''
                                ])}
                            >
                                {piece}件套
                            </button>
                        {/each}
                    </div>
                </div>
            {/each}
        </div>
        <div class="mt-4"></div>
    {/if}

    {#if otherList.length === 0}
        <EmptyState size="md">无其他套装</EmptyState>
    {:else}
        <div class="mb-3 flex items-center gap-2 px-1 text-sm font-black tracking-tight text-(--theme-modal-text)/70">
            <Icon icon="mdi:layers-outline" class="size-4 shrink-0" />
            <span class="one-line">其它套装</span>
        </div>
        <div class="grid grid-cols-1 gap-2 xl:grid-cols-2 xl:gap-x-4">
            {#each otherList as set (set.name)}
                <div class="bento-flat flex flex-col gap-3 rounded-xl p-4">
                    <div class="flex min-w-0 items-center gap-2">
                        {#if icons[set.name]}
                            <CachedImage
                                src={icons[set.name]}
                                alt=""
                                fallback="/icons/placeholder-echo-set.svg"
                                class="size-8 shrink-0 object-contain"
                            />
                        {/if}
                        <span class="one-line min-w-0 text-sm font-black">{set.name}</span>
                    </div>
                    <div class="flex flex-wrap gap-1.5">
                        {#each set.pieces as piece (piece)}
                            <button
                                type="button"
                                data-press=""
                                onclick={() => togglePiece(set.name, piece)}
                                disabled={!isPieceAvailable(set.name, piece)}
                                class={mergeClass([
                                    'rounded-lg border px-3 py-1.5 text-sm font-black transition-colors',
                                    isPieceSelected(set.name, piece)
                                        ? 'border-(--theme-accent-bg) bg-[color-mix(in_srgb,var(--theme-accent-bg)_15%,transparent)] text-(--theme-accent-text)'
                                        : 'border-(--theme-card-border) text-(--theme-modal-text)/65 hover:border-(--theme-accent-bg) hover:text-(--theme-modal-text)',
                                    !isPieceAvailable(set.name, piece) && !isSelected(set.name)
                                        ? 'pointer-events-none opacity-30'
                                        : ''
                                ])}
                            >
                                {piece}件套
                            </button>
                        {/each}
                    </div>
                </div>
            {/each}
        </div>
    {/if}
    {#snippet footer()}
        <PickerFooter onconfirm={handleConfirm} center>
            {#snippet label()}确认 ({formatSets(selected)} = {totalPieces}/{MAX_SET_PIECES}){/snippet}
        </PickerFooter>
    {/snippet}
</Modal>
