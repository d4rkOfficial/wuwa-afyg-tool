<script lang="ts">
    import Icon from '@iconify/svelte'
    import Modal from '$lib/components/layout/modal.svelte'
    import CharacterPicker from '$lib/components/page/home/team/pickers/character-picker.svelte'
    import { getCharacterIcons, getCharacterList } from '$lib/api/data-cache'
    import type { Character } from '$lib/api/types'
    import type { ComponentsProps } from '$lib/types'
    import { mergeClass } from '$lib/utils/component-style'

    interface Props extends ComponentsProps {
        open: boolean
        onclose: () => void
        oncreate: (name: string, characters: [string, string, string]) => void
    }

    let { open, onclose, oncreate, class: className, style: styleProp }: Props = $props()

    let name = $state('')
    let characters = $state<Character[]>([])
    let icons = $state<Record<string, string>>({})
    let picked = $state<[string, string, string]>(['', '', ''])
    let pickerSlot = $state<number | null>(null)
    let loading = $state(false)

    $effect(() => {
        if (!open) return
        name = ''
        picked = ['', '', '']
        pickerSlot = null
        loading = true
        Promise.allSettled([getCharacterList(), getCharacterIcons()]).then(([list, iconMap]) => {
            if (list.status === 'fulfilled') characters = list.value
            if (iconMap.status === 'fulfilled') icons = iconMap.value
            loading = false
        })
    })

    const iconOf = (character: string) => icons[character] ?? '/icons/placeholder-character.svg'
    const pickerCharacters = $derived(
        pickerSlot === null
            ? characters
            : characters.filter(
                  (character) => !picked.some((name, index) => index !== pickerSlot && name === character.name)
              )
    )
    const selectedNames = $derived(picked.filter(Boolean))
    const duplicate = $derived(new Set(selectedNames).size !== selectedNames.length)
    const canCreate = $derived(Boolean(name.trim()) && selectedNames.length === 3 && !duplicate)

    const submit = () => {
        if (!canCreate) return
        oncreate(name.trim(), picked)
        onclose()
    }
</script>

<Modal {open} {onclose} class={mergeClass(['w-[min(94vw,760px)]', className])} style={styleProp}>
    {#snippet title()}
        <span class="flex min-w-0 items-center gap-2">
            <Icon icon="mdi:folder-plus-outline" class="size-5 shrink-0" />
            <span class="one-line text-xl font-semibold">新建工程</span>
        </span>
    {/snippet}

    <div class="flex flex-col gap-3">
        <input
            bind:value={name}
            placeholder="工程名称"
            class="h-12 w-full rounded-xl border border-(--theme-card-border) bg-(--theme-input-bg) px-4 text-base text-(--theme-modal-text) outline-none placeholder:text-(--theme-modal-text)/30 focus:border-(--theme-accent-bg)"
            onkeydown={(e) => e.key === 'Enter' && submit()}
        />

        <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {#each [0, 1, 2] as index (index)}
                {@const current = picked[index]}
                <div class="bento-flat flex flex-col gap-3 p-3" style="--i: {index + 1}">
                    <button
                        type="button"
                        onclick={() => (pickerSlot = index)}
                        class="flex w-full items-center gap-3 rounded-xl text-left"
                    >
                        <span
                            class="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-full bg-(--theme-input-bg)"
                        >
                            {#if current}
                                <img src={iconOf(current)} alt="" class="size-full object-cover" />
                            {:else}
                                <Icon icon="mdi:account-outline" class="size-7 text-(--theme-modal-text)/25" />
                            {/if}
                        </span>
                        <span class="flex min-w-0 flex-1 flex-col gap-1">
                            <span class="one-line text-xs font-medium text-(--theme-modal-text)/40"
                                >{index + 1} 号位</span
                            >
                            <span class="one-line text-sm font-semibold text-(--theme-modal-text)">
                                {current || (loading ? '加载角色…' : '选择角色')}
                            </span>
                        </span>
                        <Icon icon="mdi:chevron-down" class="size-5 shrink-0 text-(--theme-modal-text)/35" />
                    </button>
                </div>
            {/each}
        </div>

        {#if duplicate}
            <div class="one-line text-sm text-(--theme-danger-text)">三名角色不能重复</div>
        {/if}
    </div>

    {#snippet footer()}
        <div class="flex justify-end gap-2 pt-4">
            <button
                type="button"
                onclick={onclose}
                class="h-11 rounded-full border border-(--theme-card-border) px-5 text-sm text-(--theme-modal-text)/65"
            >
                <span class="one-line">取消</span>
            </button>
            <button
                type="button"
                onclick={submit}
                disabled={!canCreate}
                class="h-11 rounded-full bg-(--theme-accent-bg) px-5 text-sm font-medium text-(--theme-accent-text-on-bg) disabled:pointer-events-none disabled:opacity-40"
            >
                <span class="one-line">创建</span>
            </button>
        </div>
    {/snippet}
</Modal>

<CharacterPicker
    open={pickerSlot !== null}
    layer="nested"
    characters={pickerCharacters}
    {icons}
    currentName={pickerSlot !== null ? picked[pickerSlot] : ''}
    onselect={(character) => {
        if (pickerSlot !== null && character) {
            const next = [...picked] as [string, string, string]
            next[pickerSlot] = character.name
            picked = next
        }
        pickerSlot = null
    }}
    onclose={() => (pickerSlot = null)}
/>
