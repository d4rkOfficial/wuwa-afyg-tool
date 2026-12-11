<script lang="ts">
    import CachedImage from '$lib/components/ui/cached-image.svelte'
    import type { Echo } from '$lib/api/types'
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
        onselect: (echo: Echo | null) => void
        echoes: Echo[]
        icons: Record<string, string>
        currentName?: string
    }

    let { open, onclose, onselect, echoes, icons, currentName, class: className, style: styleProp }: Props = $props()

    let query = $state('')
    let localSelected = $state<Echo | null>(null)

    $effect(() => {
        if (open) {
            localSelected = echoes.find((e) => e.name === currentName) ?? null
            query = ''
        }
    })

    let filtered = $derived.by(() => {
        let list = query ? echoes.filter((e) => e.name.includes(query)) : echoes
        return [...list].sort((a, b) => b.cost - a.cost)
    })

    let groupedByCost = $derived.by(() => {
        const map = new Map<number, Echo[]>()
        for (const e of filtered) {
            const arr = map.get(e.cost) || []
            arr.push(e)
            map.set(e.cost, arr)
        }
        return [...map.entries()].sort(([a], [b]) => b - a)
    })

    function toggleSelect(e: Echo) {
        if (localSelected?.name === e.name) {
            localSelected = null
        } else {
            localSelected = e
        }
    }

    function handleConfirm() {
        onselect(localSelected)
        onclose()
    }

    function isSelected(e: Echo): boolean {
        return localSelected?.name === e.name
    }
</script>

<Modal {open} {onclose} class={mergeClass(['w-160 max-w-[90vw] min-h-[40vh]', className])} style={styleProp}>
    {#snippet title()}
        <PickerSearch bind:value={query} placeholder="搜索声骸..." />
    {/snippet}
    {#if filtered.length === 0}
        <EmptyState size="lg">无匹配声骸</EmptyState>
    {:else}
        {#if query}
            <div class="flex flex-wrap gap-2">
                {#each filtered as e (e.name)}
                    {@render echoCard(e)}
                {/each}
            </div>
        {:else}
            {#each groupedByCost as [cost, list] (cost)}
                <div class="mb-4">
                    <div
                        class="mb-3 flex items-center gap-2 px-1 text-sm font-black tracking-tight text-(--theme-modal-text)/70"
                    >
                        <span class="one-line">C{cost}</span>
                    </div>
                    <div class="flex flex-wrap gap-2">
                        {#each list as e (e.name)}
                            {@render echoCard(e)}
                        {/each}
                    </div>
                </div>
            {/each}
        {/if}
    {/if}
    {#snippet footer()}
        <PickerFooter onconfirm={handleConfirm} />
    {/snippet}
</Modal>

{#snippet echoCard(e: Echo)}
    <button
        type="button"
        data-press=""
        onclick={() => toggleSelect(e)}
        class={pickerCardClass(isSelected(e), 'w-[120px]')}
    >
        <span
            class="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-(--theme-input-bg) p-1"
        >
            {#if icons[e.name]}
                <CachedImage
                    src={icons[e.name]}
                    alt=""
                    fallback="/icons/placeholder-echo.svg"
                    class="size-full object-contain"
                />
            {:else}
                <span class="text-sm text-(--theme-modal-text)/40">{e.name.charAt(0)}</span>
            {/if}
        </span>
        <span class="one-line w-full text-center text-sm font-black leading-tight text-(--theme-modal-text)"
            >{e.name}</span
        >
        <span class="one-line text-xs font-black tabular-nums text-(--theme-accent-text)">C{e.cost}</span>
    </button>
{/snippet}
