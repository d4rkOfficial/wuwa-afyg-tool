<script lang="ts">
    import CachedImage from '$lib/components/ui/cached-image.svelte'
    import type { Weapon } from '$lib/api/types'
    import type { ComponentsProps } from '$lib/types'
    import EmptyState from '$lib/components/ui/empty-state.svelte'
    import Modal from '$lib/components/layout/modal.svelte'
    import PickerSearch from './picker-search.svelte'
    import PickerFooter from './picker-footer.svelte'
    import { mergeClass } from '$lib/utils/component-style'
    import { pickerCardClass } from './picker-card-class'

    interface Props extends ComponentsProps {
        open: boolean
        onclose: () => void
        onselect: (weapon: Weapon | null) => void
        weapons: Weapon[]
        icons: Record<string, string>
        currentName?: string
    }

    let { open, onclose, onselect, weapons, icons, currentName, class: className, style: styleProp }: Props = $props()

    let query = $state('')
    let localSelected = $state<Weapon | null>(null)

    $effect(() => {
        if (open) {
            localSelected = weapons.find((w) => w.name === currentName) ?? null
            query = ''
        }
    })

    let filtered = $derived.by(() => {
        let list = weapons.filter((w) => !w.name.startsWith('投影·'))
        if (query) list = list.filter((w) => w.name.includes(query))
        return list.sort((a, b) => b.star - a.star)
    })

    let groupedByStar = $derived.by(() => {
        const map = new Map<number, Weapon[]>()
        for (const w of filtered) {
            const arr = map.get(w.star) || []
            arr.push(w)
            map.set(w.star, arr)
        }
        return [...map.entries()].sort(([a], [b]) => b - a)
    })

    function toggleSelect(w: Weapon) {
        if (localSelected?.name === w.name) {
            localSelected = null
        } else {
            localSelected = w
        }
    }

    function handleConfirm() {
        onselect(localSelected)
        onclose()
    }

    function isSelected(w: Weapon): boolean {
        return localSelected?.name === w.name
    }
</script>

<Modal {open} {onclose} class={mergeClass(['w-160 max-w-[90vw] min-h-[40vh]', className])} style={styleProp}>
    {#snippet title()}
        <PickerSearch bind:value={query} placeholder="搜索武器..." />
    {/snippet}
    {#if query}
        {#if filtered.length === 0}
            <EmptyState size="lg">无匹配武器</EmptyState>
        {:else}
            <div class="flex flex-wrap gap-2">
                {#each filtered as w (w.name)}
                    {@render weaponCard(w)}
                {/each}
            </div>
        {/if}
    {:else}
        {#each groupedByStar as [star, list] (star)}
            <div class="mb-4">
                <div
                    class="mb-3 flex items-center gap-2 px-1 text-sm font-black tracking-tight text-(--theme-modal-text)/70"
                >
                    <span class="one-line">{star}★</span>
                </div>
                <div class="flex flex-wrap gap-2">
                    {#each list as w (w.name)}
                        {@render weaponCard(w)}
                    {/each}
                </div>
            </div>
        {/each}
    {/if}
    {#snippet footer()}
        <PickerFooter onconfirm={handleConfirm} />
    {/snippet}
</Modal>

{#snippet weaponCard(w: Weapon)}
    <button
        type="button"
        data-press=""
        onclick={() => toggleSelect(w)}
        class={pickerCardClass(isSelected(w), 'w-[120px]')}
    >
        <span
            class="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-(--theme-input-bg) p-1"
        >
            {#if icons[w.name]}
                <CachedImage
                    src={icons[w.name]}
                    alt=""
                    fallback="/icons/placeholder-weapon.svg"
                    class="size-full object-contain"
                />
            {:else}
                <span class="text-sm text-(--theme-modal-text)/40">{w.name.charAt(0)}</span>
            {/if}
        </span>
        <span class="one-line w-full text-center text-sm font-black leading-tight text-(--theme-modal-text)"
            >{w.name}</span
        >
        <span class="one-line text-xs font-black tabular-nums text-(--theme-accent-text)">{'★'.repeat(w.star)}</span>
    </button>
{/snippet}
