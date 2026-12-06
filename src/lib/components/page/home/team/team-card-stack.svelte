<script lang="ts">
    import Icon from '@iconify/svelte'
    import type { ComponentsProps } from '$lib/types'
    import type { TeamCardBaseProps } from './team-card.types'
    import { fallbackIcon } from '$lib/utils/icons'
    import { formatSetSelection } from '$lib/utils/set-selection'
    import { mergeClass } from '$lib/utils/component-style'

    interface Props extends ComponentsProps, TeamCardBaseProps {
        /** @desc 卡片错峰动画序号（写入 `--i`，与 `.bento` 的全局入场动画配合） */
        index: number
    }

    let {
        slot,
        index,
        charData,
        weaponData,
        portraits,
        characterIcons,
        weaponIcons,
        echoIcons,
        echoSetIcons,
        elementIcons,
        weaponTypeIcons,
        locked,
        autoRecommending,
        onPickCharacter,
        onPickWeapon,
        onPickEcho,
        onPickSets,
        class: className,
        style: styleProp
    }: Props = $props()

    const characterName = $derived(slot.character ?? '')
    const hasCharacter = $derived(Boolean(characterName))
    const portrait = $derived(
        characterName
            ? (portraits[characterName] ?? characterIcons[characterName] ?? '/icons/placeholder-character.svg')
            : '/icons/placeholder-character.svg'
    )
    const avatar = $derived(
        characterName
            ? (characterIcons[characterName] ?? '/icons/placeholder-character.svg')
            : '/icons/placeholder-character.svg'
    )
    const elementColor = $derived(charData ? `var(--theme-element-${charData.element})` : 'var(--theme-accent-bg)')
    const elementIcon = $derived(charData ? (elementIcons[charData.element] ?? '') : '')
    const weaponTypeIcon = $derived(charData ? (weaponTypeIcons[charData.weaponType] ?? '') : '')

    const weaponImage = $derived(
        slot.weapon ? (weaponIcons[slot.weapon] ?? '/icons/placeholder-weapon.svg') : '/icons/placeholder-weapon.svg'
    )
    const weaponStars = $derived(weaponData ? '★'.repeat(weaponData.star) : '')

    const echoName = $derived(slot.echoes[0].name ?? '')
    const echoImage = $derived(
        echoName ? (echoIcons[echoName] ?? '/icons/placeholder-echo.svg') : '/icons/placeholder-echo.svg'
    )
    const echoCost = $derived(echoName ? `C${slot.echoes[0].cost}` : '')

    const setSummary = $derived(slot.triggerSets.length > 0 ? formatSetSelection(slot.triggerSets) : '')
    const setNames = $derived([...new Set(slot.triggerSets.map((set) => set.name))].slice(0, 3))
    const setIcons = $derived(setNames.map((setName) => echoSetIcons[setName] ?? '/icons/placeholder-echo-set.svg'))
    const serial = $derived(String(index + 1).padStart(2, '0'))
</script>

<article
    class={mergeClass(['bento group relative flex min-h-0 flex-1 flex-col overflow-hidden', className])}
    style="--i: {index}; --team-element: {elementColor}; {styleProp || ''}"
>
    <div class="pointer-events-none absolute inset-0 select-none overflow-hidden" aria-hidden="true">
        {#if hasCharacter}
            <img
                src={portrait}
                alt=""
                use:fallbackIcon={'/icons/placeholder-character.svg'}
                class="absolute right-0 top-0 h-full w-[62%] object-cover opacity-30"
                style="object-position: 50% 16%;"
            />
        {/if}
        <div
            class="absolute inset-0"
            style="background: linear-gradient(90deg, var(--theme-card-bg) 0%, color-mix(in srgb, var(--theme-card-bg) 72%, transparent) 42%, transparent 78%), linear-gradient(180deg, color-mix(in srgb, var(--team-element) 10%, transparent) 0%, transparent 46%)"
        ></div>
    </div>

    <div class="relative z-1 flex min-w-0 flex-1 flex-col gap-2 p-3">
        <div class="flex items-center gap-2">
            <span
                class="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-(--theme-input-bg)"
            >
                {#if characterName}
                    <img
                        src={avatar}
                        alt=""
                        use:fallbackIcon={'/icons/placeholder-character.svg'}
                        class="size-full object-cover"
                    />
                {:else}
                    <Icon icon="mdi:account-outline" class="size-7 text-(--theme-card-text)/20" />
                {/if}
            </span>
            <button
                type="button"
                data-press=""
                disabled={locked}
                onclick={() => onPickCharacter(index)}
                aria-label="选择角色"
                class={mergeClass([
                    'min-w-0 flex-1 rounded-xl text-left',
                    locked ? 'cursor-default' : 'cursor-pointer'
                ])}
            >
                {#if characterName}
                    <span class="flex min-w-0 items-center gap-2">
                        <span class="one-line min-w-0 text-lg font-black leading-tight text-(--theme-card-text)"
                            >{characterName}</span
                        >
                        <span class="flex shrink-0 items-center gap-1.5">
                            {#if elementIcon}
                                <img src={elementIcon} alt="" class="size-5 shrink-0 object-contain" />
                            {/if}
                            {#if weaponTypeIcon}
                                <img
                                    src={weaponTypeIcon}
                                    alt=""
                                    class="size-5 shrink-0 object-contain"
                                    style="filter: var(--theme-w-icon-filter)"
                                />
                            {/if}
                        </span>
                    </span>
                {:else}
                    <span class="flex h-6 items-center gap-1.5">
                        <span class="block h-5 w-2/3 rounded-lg bg-(--theme-card-text)/12"></span>
                        {#if elementIcon}
                            <img src={elementIcon} alt="" class="size-5 shrink-0 object-contain opacity-45" />
                        {/if}
                        {#if weaponTypeIcon}
                            <img
                                src={weaponTypeIcon}
                                alt=""
                                class="size-5 shrink-0 object-contain opacity-45"
                                style="filter: var(--theme-w-icon-filter)"
                            />
                        {/if}
                    </span>
                {/if}
            </button>

            <span
                class="shrink-0 rounded-lg bg-(--theme-card-bg)/80 px-2 py-1 text-xs font-black tabular-nums text-(--theme-card-text)/65"
                >{serial}</span
            >
        </div>

        <div class="mt-auto grid grid-cols-2 gap-1.5">
            {@render gearRow(
                weaponImage,
                slot.weapon ?? '',
                weaponStars,
                '选择武器',
                '/icons/placeholder-weapon.svg',
                !slot.weapon,
                locked || !hasCharacter,
                autoRecommending,
                () => onPickWeapon(index)
            )}
            {@render gearRow(
                echoImage,
                echoName,
                echoCost,
                '选择首位声骸',
                '/icons/placeholder-echo.svg',
                !echoName,
                locked || !hasCharacter,
                false,
                () => onPickEcho(index)
            )}
        </div>

        <button
            type="button"
            data-press=""
            disabled={locked || !hasCharacter}
            onclick={() => onPickSets(index)}
            aria-label="选择触发套装"
            class={mergeClass([
                'bento-flat @container flex min-w-0 items-center gap-2 rounded-xl px-2.5 py-1.5 text-left transition-colors',
                locked || !hasCharacter
                    ? 'pointer-events-none opacity-45'
                    : 'cursor-pointer hover:border-(--theme-accent-bg) hover:bg-(--theme-card-bg-focused)'
            ])}
        >
            {#if setIcons.length > 0}
                <span class="flex shrink-0 items-center -space-x-1.5">
                    {#each setIcons as setIcon, setIndex (setIndex)}
                        <img
                            src={setIcon}
                            alt=""
                            use:fallbackIcon={'/icons/placeholder-echo-set.svg'}
                            class="size-7 rounded-md border-2 border-(--theme-card-bg) bg-(--theme-input-bg) object-contain"
                        />
                    {/each}
                </span>
            {:else}
                <span
                    class="flex size-7 shrink-0 items-center justify-center rounded-lg bg-(--theme-input-bg) text-(--theme-card-text)/40"
                >
                    <Icon icon="mdi:layers-outline" class="size-4" />
                </span>
            {/if}
            <span class="hidden min-w-0 flex-1 @[11rem]:block">
                {#if setSummary}
                    <span class="one-line block text-sm font-black text-(--theme-card-text)">{setSummary}</span>
                {:else}
                    <span class="block h-2.5 w-24 rounded-full bg-(--theme-card-text)/12"></span>
                {/if}
            </span>
            <Icon icon="mdi:chevron-right" class="size-4 shrink-0 text-(--theme-card-text)/25" />
        </button>
    </div>
</article>

{#snippet gearRow(
    image: string,
    value: string,
    meta: string,
    aria: string,
    placeholder: string,
    empty: boolean,
    disabled: boolean,
    loading: boolean,
    pick: () => void
)}
    <button
        type="button"
        data-press=""
        {disabled}
        onclick={pick}
        aria-label={aria}
        class={mergeClass([
            'bento-flat flex min-w-0 items-center gap-2 rounded-xl px-2.5 py-1.5 text-left transition-colors',
            disabled
                ? 'pointer-events-none opacity-45'
                : 'cursor-pointer hover:border-(--theme-accent-bg) hover:bg-(--theme-card-bg-focused)'
        ])}
    >
        <span class="relative flex size-7 shrink-0 items-center justify-center">
            <img
                src={image}
                alt=""
                use:fallbackIcon={placeholder}
                class="size-7 object-contain {empty ? 'opacity-45' : ''}"
            />
            {#if loading}
                <span class="absolute inset-0 flex items-center justify-center rounded-lg bg-(--theme-card-bg)/70">
                    <Icon icon="mdi:loading" class="size-3.5 animate-spin text-(--theme-accent-text)" />
                </span>
            {/if}
        </span>
        <span class="min-w-0 flex-1">
            {#if value}
                <span class="one-line block text-sm font-black text-(--theme-card-text)">{value}</span>
            {:else}
                <span class="block h-2.5 w-24 rounded-full bg-(--theme-card-text)/12"></span>
            {/if}
        </span>
        {#if meta}
            <span class="one-line shrink-0 text-xs text-(--theme-card-text)/55">{meta}</span>
        {/if}
        <Icon icon="mdi:chevron-right" class="size-4 shrink-0 text-(--theme-card-text)/25" />
    </button>
{/snippet}
