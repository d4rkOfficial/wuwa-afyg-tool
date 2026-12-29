<script lang="ts">
    import CachedImage from '$lib/components/ui/cached-image.svelte'
    import type { Character } from '$lib/api/types'
    import type { ComponentsProps } from '$lib/types'
    import Icon from '@iconify/svelte'
    import { ELEMENT_ORDER, ELEMENT_COLORS } from '$knowledge/data/game-terms'
    import { getElementIcons } from '$lib/api/data-cache'
    import EmptyState from '$lib/components/ui/empty-state.svelte'
    import Modal from '$lib/components/layout/modal.svelte'
    import PickerSearch from './picker-search.svelte'
    import PickerFooter from './picker-footer.svelte'
    import { mergeClass } from '$lib/utils/component-style'
    import { pickerCardClass } from './picker-card-class'

    interface GroupData {
        rover: Character[]
        fiveStar: Character[]
        fourStar: Character[]
    }

    const ELEMENT_FALLBACK: Record<string, string> = {
        冷凝: 'mdi:snowflake',
        热熔: 'mdi:fire',
        导电: 'mdi:lightning-bolt',
        气动: 'mdi:weather-windy',
        衍射: 'mdi:white-balance-sunny',
        湮灭: 'mdi:moon-waning-crescent'
    }

    interface Props extends ComponentsProps {
        open: boolean
        onclose: () => void
        onselect: (character: Character | null) => void
        characters: Character[]
        icons: Record<string, string>
        elementIcons?: Record<string, string>
        currentName?: string
        layer?: 'modal' | 'nested' | 'deep'
    }

    let {
        open,
        onclose,
        onselect,
        characters,
        icons,
        elementIcons = {},
        currentName,
        layer = 'modal',
        class: className,
        style: styleProp
    }: Props = $props()

    let query = $state('')
    let groupRefs: Record<string, HTMLDivElement | null> = {}
    let localSelected = $state<Character | null>(null)
    let loadedElementIcons = $state<Record<string, string>>({})

    const activeElementIcons = $derived(Object.keys(elementIcons).length > 0 ? elementIcons : loadedElementIcons)

    $effect(() => {
        if (!open || Object.keys(elementIcons).length > 0) return
        void getElementIcons().then((map) => (loadedElementIcons = map))
    })

    $effect(() => {
        if (open) {
            localSelected = characters.find((c) => c.name === currentName) ?? null
            query = ''
        }
    })

    let groupedCharacters = $derived.by(() => {
        const map = new Map<string, GroupData>()
        for (const el of ELEMENT_ORDER) {
            map.set(el, { rover: [], fiveStar: [], fourStar: [] })
        }
        for (const c of characters) {
            const group = map.get(c.element)
            if (!group) continue
            if (c.name.includes('漂泊者')) {
                group.rover.push(c)
            } else if (c.star === 5) {
                group.fiveStar.push(c)
            } else if (c.star === 4) {
                group.fourStar.push(c)
            }
        }
        return map
    })

    let showSearchResults = $derived(query.length > 0)

    let searchResults = $derived(characters.filter((c) => c.name.includes(query)))

    function scrollToElement(element: string) {
        groupRefs[element]?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }

    function toggleSelect(c: Character) {
        if (localSelected?.name === c.name) {
            localSelected = null
        } else {
            localSelected = c
        }
    }

    function handleConfirm() {
        onselect(localSelected)
        onclose()
    }

    function isSelected(c: Character): boolean {
        return localSelected?.name === c.name
    }
</script>

<Modal {open} {onclose} {layer} class={mergeClass(['w-170 max-w-[90vw] min-h-[50vh]', className])} style={styleProp}>
    {#snippet title()}
        <PickerSearch bind:value={query} placeholder="搜索角色..." />
    {/snippet}

    <div class="flex">
        <div class="min-w-0 flex-1 p-4">
            {#if showSearchResults}
                {#if searchResults.length === 0}
                    <EmptyState size="lg">无匹配角色</EmptyState>
                {:else}
                    <div class="flex flex-wrap gap-2">
                        {#each searchResults as c (c.name)}
                            {@render characterCard(c)}
                        {/each}
                    </div>
                {/if}
            {:else}
                {#each ELEMENT_ORDER as el (el)}
                    {@const group = groupedCharacters.get(el)}
                    {#if group && (group.rover.length > 0 || group.fiveStar.length > 0 || group.fourStar.length > 0)}
                        <div bind:this={groupRefs[el]} class="mb-4">
                            <div
                                class="mb-3 flex items-center gap-2 px-1 text-sm font-black tracking-tight text-(--theme-modal-text)/70"
                            >
                                {#if activeElementIcons[el]}
                                    <img src={activeElementIcons[el]} alt="" class="size-5 shrink-0 object-contain" />
                                {:else}
                                    <Icon
                                        icon={ELEMENT_FALLBACK[el] ?? 'mdi:circle'}
                                        class="size-5 shrink-0"
                                        style="color: {ELEMENT_COLORS[el] ?? 'var(--theme-accent-text)'};"
                                    />
                                {/if}
                                <span class="one-line">{el}</span>
                            </div>
                            <div class="flex flex-wrap gap-2">
                                {#each ([] as Character[]).concat(group.rover, group.fiveStar, group.fourStar) as c (c.name)}
                                    {@render characterCard(c)}
                                {/each}
                            </div>
                        </div>
                    {/if}
                {/each}
            {/if}
        </div>

        {#if !showSearchResults}
            <div class="w-14 shrink-0 p-3">
                <div class="sticky top-3 flex flex-col items-center gap-2 rounded-xl bg-(--theme-input-bg) p-1.5">
                    {#each ELEMENT_ORDER as el (el)}
                        <button
                            type="button"
                            onclick={() => scrollToElement(el)}
                            class="flex size-9 items-center justify-center rounded-lg p-1 text-(--theme-modal-text)/45 transition-colors hover:bg-(--theme-card-bg-hover) hover:text-(--theme-modal-text)"
                            aria-label={el}
                        >
                            {#if activeElementIcons[el]}
                                <img src={activeElementIcons[el]} alt="" class="size-full object-contain" />
                            {:else}
                                <Icon
                                    icon={ELEMENT_FALLBACK[el] ?? 'mdi:circle'}
                                    class="size-5"
                                    style="color: {ELEMENT_COLORS[el] ?? 'var(--theme-accent-text)'};"
                                />
                            {/if}
                        </button>
                    {/each}
                </div>
            </div>
        {/if}
    </div>

    {#snippet footer()}
        <PickerFooter onconfirm={handleConfirm} />
    {/snippet}
</Modal>

{#snippet characterCard(c: Character)}
    <button
        type="button"
        data-press=""
        onclick={() => toggleSelect(c)}
        class={pickerCardClass(isSelected(c), 'w-[120px]')}
    >
        <span class="size-14 shrink-0 overflow-hidden rounded-full bg-(--theme-input-bg)">
            {#if icons[c.name]}
                <CachedImage
                    src={icons[c.name]}
                    alt=""
                    fallback="/icons/placeholder-character.svg"
                    class="size-full object-cover"
                />
            {:else}
                <span class="flex size-full items-center justify-center text-sm text-(--theme-modal-text)/40">
                    {c.name.charAt(0)}
                </span>
            {/if}
        </span>
        <span class="one-line w-full text-center text-sm font-black leading-tight text-(--theme-modal-text)"
            >{c.name}</span
        >
    </button>
{/snippet}
