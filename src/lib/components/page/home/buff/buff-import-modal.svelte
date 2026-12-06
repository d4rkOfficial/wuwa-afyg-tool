<script lang="ts">
    import Icon from '@iconify/svelte'
    import type { ComponentsProps } from '$lib/types'
    import type { CharSlot } from '$lib/types/project'
    import Modal from '$lib/components/layout/modal.svelte'
    import Skeleton from '$lib/components/ui/skeleton.svelte'
    import {
        getBuffEntities,
        getBuffLibraryLoading,
        loadBuffLibrary,
        type BuffEntityType,
        type BuffLibraryBuff
    } from '$lib/data/buff-library.svelte'
    import { getCharacterIcons, getWeaponIcons, getEchoIcons, getEchoSetIcons } from '$lib/api/data-cache'
    import { importBuffSetsWithDecisions, type ImportBuffInput } from '$lib/project/calculation.store.svelte'
    import { dedupeImportItems, toImportItem } from '$lib/buff/import-utils'
    import { buffLeafName } from '$lib/buff/name'
    import { addToast } from '$lib/data/toast.svelte'
    import { mergeClass } from '$lib/utils/component-style'

    interface Props extends ComponentsProps {
        open: boolean
        team: [CharSlot, CharSlot, CharSlot]
        /** @desc 工程完全没有 Buff 时，打开后默认选中所有可用实体 */
        autoSelectAll?: boolean
        onclose?: () => void
        onimported?: () => void
    }

    interface EntityCard {
        key: string
        label: string
        typeLabel: string
        icon?: string
        fallbackIcon: string
        entityKeys: string[]
        ownerIndex: number
        disabled: boolean
    }

    interface CharacterGroup {
        label: string
        avatar?: string
        cards: EntityCard[]
    }

    let { open, team, autoSelectAll = false, onclose, onimported, class: className, style: styleProp }: Props = $props()

    let selected = $state<Set<string>>(new Set())
    let opening = $state(false)
    let initialized = $state(false)
    let icons = $state<{
        character: Record<string, string>
        weapon: Record<string, string>
        echo: Record<string, string>
        set: Record<string, string>
    }>({ character: {}, weapon: {}, echo: {}, set: {} })

    let entities = $derived(getBuffEntities())
    let loading = $derived(getBuffLibraryLoading())
    let entityByKey = $derived(new Map(entities.map((entity) => [`${entity.entityType}/${entity.entityName}`, entity])))

    const iconOf = (type: BuffEntityType, name: string): string | undefined => {
        if (type === 'character') return icons.character[name]
        if (type === 'weapon') return icons.weapon[name]
        if (type === 'echo') return icons.echo[name]
        return icons.set[name]
    }

    const findKeys = (type: BuffEntityType, name: string | null | undefined): string[] => {
        if (!name) return []
        return [`${type}/${name}`].filter((key) => entityByKey.has(key))
    }

    const setKeys = (names: string[]): string[] => {
        const out: string[] = []
        for (const name of names) {
            for (const type of ['1set', '2set', '3set', '4set', '5set'] as BuffEntityType[]) {
                const key = `${type}/${name}`
                if (entityByKey.has(key)) out.push(key)
            }
        }
        return out
    }

    let groups = $derived.by<CharacterGroup[]>(() =>
        team.map((slot, index) => {
            const character = slot.character
            const weapon = slot.weapon
            const echo = slot.echoes.find((item) => item.name)?.name ?? null
            const sets = slot.triggerSets.map((set) => set.name).filter(Boolean)
            const cards: EntityCard[] = [
                {
                    key: `character:${index}`,
                    label: character ?? '未选择角色',
                    typeLabel: '角色',
                    icon: character ? iconOf('character', character) : undefined,
                    fallbackIcon: 'mdi:account-outline',
                    entityKeys: findKeys('character', character),
                    ownerIndex: index,
                    disabled: !character
                },
                {
                    key: `weapon:${index}`,
                    label: weapon ?? '未装备武器',
                    typeLabel: '武器',
                    icon: weapon ? iconOf('weapon', weapon) : undefined,
                    fallbackIcon: 'mdi:sword',
                    entityKeys: findKeys('weapon', weapon),
                    ownerIndex: index,
                    disabled: !weapon
                },
                {
                    key: `echo:${index}`,
                    label: echo ?? '未装备声骸',
                    typeLabel: '声骸',
                    icon: echo ? iconOf('echo', echo) : undefined,
                    fallbackIcon: 'mdi:cube-outline',
                    entityKeys: findKeys('echo', echo),
                    ownerIndex: index,
                    disabled: !echo
                },
                {
                    key: `set:${index}`,
                    label: sets[0] ?? '未触发套装',
                    typeLabel: '套装',
                    icon: sets[0] ? iconOf('2set', sets[0]) : undefined,
                    fallbackIcon: 'mdi:layers-outline',
                    entityKeys: setKeys(sets),
                    ownerIndex: index,
                    disabled: sets.length === 0
                }
            ]
            for (const card of cards) {
                if (card.entityKeys.length === 0) card.disabled = true
            }
            return {
                label: character ?? `角色 ${index + 1}`,
                avatar: character ? iconOf('character', character) : undefined,
                cards
            }
        })
    )

    let availableKeys = $derived(
        groups.flatMap((group) => group.cards.filter((card) => !card.disabled).map((card) => card.key))
    )

    $effect(() => {
        if (!open) {
            opening = false
            initialized = false
            return
        }
        if (!opening) {
            opening = true
            loadBuffLibrary()
            selected = new Set()
            initialized = false
            void Promise.allSettled([getCharacterIcons(), getWeaponIcons(), getEchoIcons(), getEchoSetIcons()]).then(
                ([characters, weapons, echoes, sets]) => {
                    icons = {
                        character: characters.status === 'fulfilled' ? characters.value : {},
                        weapon: weapons.status === 'fulfilled' ? weapons.value : {},
                        echo: echoes.status === 'fulfilled' ? echoes.value : {},
                        set: sets.status === 'fulfilled' ? sets.value : {}
                    }
                }
            )
        }
        if (!initialized && !loading && entities.length > 0) {
            initialized = true
            selected = new Set(autoSelectAll ? availableKeys : [])
        }
    })

    const toggle = (card: EntityCard) => {
        if (card.disabled) return
        const next = new Set(selected)
        if (next.has(card.key)) next.delete(card.key)
        else next.add(card.key)
        selected = next
    }

    const buildItems = (): ImportBuffInput[] => {
        const out: ImportBuffInput[] = []
        for (const group of groups) {
            for (const card of group.cards) {
                if (card.disabled || !selected.has(card.key)) continue
                for (const key of card.entityKeys) {
                    const entity = entityByKey.get(key)
                    if (!entity) continue
                    for (const buff of entity.buffs) {
                        out.push(
                            toImportItem(toSource(buff), card.ownerIndex, team, {
                                entityType: entity.entityType,
                                entityName: entity.entityName
                            })
                        )
                    }
                }
            }
        }
        return out
    }

    const toSource = (buff: BuffLibraryBuff) => ({
        name: buff.buffName,
        scope: buff.scope,
        ...(buff.condition ? { condition: buff.condition } : {}),
        ...(buff.rules ? { rules: buff.rules } : {}),
        zones: buff.zones
    })

    const runImport = () => {
        const items = dedupeImportItems(buildItems())
        if (items.length === 0) {
            addToast('请选择要导入的实体', 'info')
            return
        }
        const report = importBuffSetsWithDecisions(items, { autoRename: true }, -1, team.length)
        addToast(report.added > 0 ? 'Buff 已导入' : '没有新增 Buff', report.added > 0 ? 'success' : 'info')
        onimported?.()
        onclose?.()
    }
</script>

<Modal
    {open}
    {onclose}
    flush
    noScroll
    blockPageShortcuts
    class={mergeClass(['h-[min(86vh,820px)] w-[min(94vw,1100px)]', className])}
    style={styleProp}
>
    {#snippet title()}
        <span class="flex min-w-0 items-center gap-2">
            <Icon icon="mdi:import" class="size-5 shrink-0" />
            <span class="one-line text-xl font-semibold">导入 Buff</span>
        </span>
    {/snippet}

    <div class="flex min-h-0 flex-1 flex-col gap-3 p-3">
        <div class="theme-scrollbar min-h-0 flex-1 overflow-y-auto pr-1">
            {#if loading}
                <div class="grid gap-3">
                    <Skeleton variant="card" count={3} class="min-h-48" />
                </div>
            {:else}
                <div class="flex flex-col gap-4">
                    {#each groups as group (group.label)}
                        <section class="bento-flat p-3">
                            <div class="mb-3 flex items-center gap-2">
                                <span
                                    class="flex size-8 items-center justify-center overflow-hidden rounded-full bg-(--theme-input-bg)"
                                >
                                    {#if group.avatar}
                                        <img src={group.avatar} alt="" class="size-full object-cover" />
                                    {:else}
                                        <Icon icon="mdi:account-outline" class="size-4" />
                                    {/if}
                                </span>
                                <span class="one-line text-sm font-black">{group.label}</span>
                            </div>
                            <div class="grid grid-cols-2 gap-3 sm:grid-cols-4">
                                {#each group.cards as card (card.key)}
                                    <button
                                        type="button"
                                        disabled={card.disabled}
                                        onclick={() => toggle(card)}
                                        class={mergeClass([
                                            'flex min-h-24 flex-col items-start gap-2 rounded-xl border p-3 text-left transition-colors',
                                            selected.has(card.key)
                                                ? 'border-(--theme-accent-bg) bg-(--theme-accent-bg)/10'
                                                : 'border-(--theme-card-border) bg-(--theme-input-bg)',
                                            card.disabled
                                                ? 'cursor-not-allowed opacity-40'
                                                : 'hover:border-(--theme-accent-bg)'
                                        ])}
                                    >
                                        <span class="flex w-full items-start justify-between gap-2">
                                            <span
                                                class="flex size-9 items-center justify-center rounded-lg bg-(--theme-card-bg)"
                                            >
                                                {#if card.icon}
                                                    <img src={card.icon} alt="" class="size-7 object-contain" />
                                                {:else}
                                                    <Icon icon={card.fallbackIcon} class="size-5" />
                                                {/if}
                                            </span>
                                            {#if selected.has(card.key)}
                                                <Icon
                                                    icon="mdi:check-circle"
                                                    class="size-5 text-(--theme-accent-text)"
                                                />
                                            {/if}
                                        </span>
                                        <span class="one-line w-full text-sm font-semibold">{card.label}</span>
                                        <span class="one-line text-xs text-(--theme-modal-text)/40"
                                            >{card.typeLabel}</span
                                        >
                                    </button>
                                {/each}
                            </div>
                        </section>
                    {/each}
                </div>
            {/if}
        </div>

        <div class="flex shrink-0 justify-end">
            <button
                type="button"
                disabled={selected.size === 0}
                onclick={runImport}
                class="flex h-11 items-center gap-2 rounded-full bg-(--theme-accent-bg) px-5 text-sm font-medium text-(--theme-accent-text-on-bg) disabled:pointer-events-none disabled:opacity-40"
            >
                <Icon icon="mdi:import" class="size-4" />
                <span class="one-line">一键导入</span>
            </button>
        </div>
    </div>
</Modal>
