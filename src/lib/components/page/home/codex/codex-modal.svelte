<script lang="ts">
    /**
     * @desc 图鉴一级弹窗：选实体类型与实体；详情在二级弹窗打开。
     */
    import CachedImage from '$lib/components/ui/cached-image.svelte'
    import Icon from '@iconify/svelte'
    import Modal from '$lib/components/layout/modal.svelte'
    import Skeleton from '$lib/components/ui/skeleton.svelte'
    import type { ComponentsProps } from '$lib/types'
    import {
        getCharacterIcons,
        getCharacterList,
        getCharacterPortraits,
        getEchoIcons,
        getEchoList,
        getEchoSetIcons,
        getEchoSetList,
        getWeaponIcons,
        getWeaponList
    } from '$lib/api/data-cache'
    import { ELEMENT_COLORS, ELEMENT_ORDER, WEAPON_TYPES } from '$lib/consts/game-terms'
    import CodexDetailModal from './codex-detail-modal.svelte'
    import type { CodexCorrectionKind, CodexType, EntityItem } from './codex.utils'

    interface Props extends ComponentsProps {
        open: boolean
        onclose: () => void
        /** @desc 纠错：把工坊编辑页深链交给主页在 iframe 中打开 */
        oncorrect?: (path: string, kind: CodexCorrectionKind) => void
    }

    let { open, onclose, oncorrect, class: className, style: styleProp }: Props = $props()

    const TABS: { value: CodexType; label: string; icon: string }[] = [
        { value: 'character', label: '角色', icon: 'mdi:account-star-outline' },
        { value: 'weapon', label: '武器', icon: 'mdi:sword' },
        { value: 'echo', label: '声骸', icon: 'mdi:image-outline' },
        { value: 'echo-set', label: '套装', icon: 'mdi:layers-outline' }
    ]

    let tab = $state<CodexType>('character')
    let query = $state('')
    let items = $state<EntityItem[]>([])
    let icons = $state<Record<string, string>>({})
    let portraits = $state<Record<string, string>>({})
    let loading = $state(false)
    let error = $state('')
    let loadedTab = ''
    let detail = $state<{ type: CodexType; name: string; icon: string; portrait: string } | null>(null)

    const typeLabel = $derived(TABS.find((t) => t.value === tab)?.label ?? '')

    interface Group {
        key: string
        title: string
        hint: string
        color?: string
        items: EntityItem[]
    }

    const groups = $derived.by<Group[]>(() => {
        const q = query.trim()
        const filtered = q ? items.filter((item) => item.name.includes(q)) : items
        const map = new Map<string, Group>()
        const push = (key: string, title: string, hint: string, item: EntityItem, color?: string) => {
            const group = map.get(key) ?? { key, title, hint, color, items: [] }
            group.items.push(item)
            map.set(key, group)
        }
        if (tab === 'character') {
            for (const item of filtered) {
                const element = item.element ?? '其它'
                push(element, element, `${item.star ?? '?'}★ · ${item.weaponType ?? ''}`, item, ELEMENT_COLORS[element])
            }
        } else if (tab === 'weapon') {
            for (const item of filtered) {
                const type = item.weaponType ?? '其它'
                push(type, type, '武器', item)
            }
        } else if (tab === 'echo') {
            for (const item of filtered) {
                const cost = item.cost ?? 0
                push(String(cost), `${cost} cost`, '声骸', item)
            }
        } else {
            for (const item of filtered) {
                const pieces = (item.pieces ?? []).join(' / ') || '其它'
                push(pieces, `${pieces} 件套`, '套装', item)
            }
        }
        return [...map.values()].sort((a, b) => {
            if (tab === 'character')
                return (
                    ELEMENT_ORDER.indexOf(a.title as (typeof ELEMENT_ORDER)[number]) -
                    ELEMENT_ORDER.indexOf(b.title as (typeof ELEMENT_ORDER)[number])
                )
            if (tab === 'weapon')
                return (
                    WEAPON_TYPES.indexOf(a.title as (typeof WEAPON_TYPES)[number]) -
                    WEAPON_TYPES.indexOf(b.title as (typeof WEAPON_TYPES)[number])
                )
            if (tab === 'echo') return Number(b.title.split(' ')[0]) - Number(a.title.split(' ')[0])
            return a.title.localeCompare(b.title, 'zh-Hans-CN')
        })
    })

    const total = $derived(groups.reduce((sum, group) => sum + group.items.length, 0))

    const loadList = async () => {
        loading = true
        error = ''
        items = []
        icons = {}
        portraits = {}
        try {
            if (tab === 'character') {
                items = (await getCharacterList()) as EntityItem[]
                icons = await getCharacterIcons()
                portraits = await getCharacterPortraits()
            } else if (tab === 'weapon') {
                items = (await getWeaponList()) as EntityItem[]
                icons = await getWeaponIcons()
            } else if (tab === 'echo') {
                items = (await getEchoList()) as EntityItem[]
                icons = await getEchoIcons()
            } else {
                items = (await getEchoSetList()) as EntityItem[]
                icons = await getEchoSetIcons()
            }
        } catch (e) {
            error = e instanceof Error ? e.message : '工坊数据暂不可用'
        } finally {
            loading = false
        }
    }

    $effect(() => {
        if (!open) {
            loadedTab = ''
            detail = null
            return
        }
        if (loadedTab === tab) return
        loadedTab = tab
        detail = null
        void loadList()
    })

    const openDetail = (item: EntityItem) => {
        detail = {
            type: tab,
            name: item.name,
            icon: icons[item.name] ?? '',
            portrait: portraits[item.name] ?? ''
        }
    }

    const metaOf = (item: EntityItem): string => {
        if (tab === 'character') return `${item.star ?? '?'}★ · ${item.weaponType ?? ''}`
        if (tab === 'weapon') return `${item.star ?? '?'}★ · ${item.weaponType ?? ''}`
        if (tab === 'echo') return `${item.cost ?? '?'} cost · ${(item.sets ?? []).slice(0, 2).join(' / ')}`
        return `${(item.pieces ?? []).join(' / ')} 件套`
    }
</script>

<Modal {open} {onclose} noScroll class="w-[min(96rem,96vw)] {className}" style={styleProp}>
    {#snippet title()}
        <span class="flex min-w-0 items-center gap-3">
            <Icon icon="mdi:book-open-variant" class="size-4" />
            <span class="one-line text-xl font-black tracking-tight">图鉴</span>
        </span>
    {/snippet}

    <div class="flex h-[80vh] min-h-0 flex-col">
        <header class="shrink-0 px-4 pb-3 pt-1">
            <div class="flex flex-wrap items-center justify-between gap-3">
                <div class="bento-flat flex min-w-0 flex-wrap gap-1 rounded-xl p-1">
                    {#each TABS as item (item.value)}
                        {@const on = tab === item.value}
                        <button
                            type="button"
                            data-press=""
                            onclick={() => (tab = item.value)}
                            class={[
                                'flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-sm font-black transition-colors',
                                on
                                    ? 'text-(--theme-accent-text)'
                                    : 'text-(--theme-modal-text)/50 hover:bg-(--theme-card-bg-hover) hover:text-(--theme-modal-text)'
                            ].join(' ')}
                            style={on ? 'background: color-mix(in srgb, var(--theme-accent-bg) 13%, transparent);' : ''}
                        >
                            <Icon icon={item.icon} class="size-4 shrink-0" />
                            <span class="one-line">{item.label}</span>
                        </button>
                    {/each}
                </div>
                <div class="bento-flat flex w-full max-w-72 items-center gap-2 rounded-xl px-3 py-1.5">
                    <Icon icon="mdi:magnify" class="size-4 shrink-0 text-(--theme-modal-text)/30" />
                    <input
                        value={query}
                        oninput={(e) => (query = (e.target as HTMLInputElement).value)}
                        placeholder={`搜索${typeLabel}`}
                        class="min-w-0 flex-1 bg-transparent py-1 text-sm text-(--theme-modal-text) outline-none placeholder:text-(--theme-modal-text)/30"
                    />
                </div>
            </div>
        </header>

        <div class="theme-scrollbar min-h-0 flex-1 overflow-y-auto px-4 py-3">
            {#if loading}
                <Skeleton variant="card" count={8} class="sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4" />
            {:else if error}
                <div class="flex h-56 flex-col items-center justify-center gap-3 text-sm text-(--theme-modal-text)/40">
                    <Icon icon="mdi:cloud-alert-outline" class="size-10" />
                    {error}
                </div>
            {:else if total === 0}
                <div class="flex h-56 flex-col items-center justify-center gap-3 text-sm text-(--theme-modal-text)/40">
                    <Icon icon="mdi:magnify-close" class="size-10" />
                    没有匹配的{typeLabel}
                </div>
            {:else}
                {#each groups as group (group.key)}
                    <section class="mb-4 last:mb-0">
                        <div class="mb-2.5 flex items-center gap-2.5 px-1">
                            <span
                                class="size-2 rounded-full"
                                style="background: {group.color ??
                                    'var(--theme-accent-bg)'}; box-shadow: 0 0 12px {group.color ??
                                    'var(--theme-accent-bg)'};"
                            ></span>
                            <h3 class="one-line text-sm font-black tracking-tight">{group.title}</h3>
                            <span class="one-line text-xs tabular-nums text-(--theme-modal-text)/30"
                                >{group.items.length}</span
                            >
                        </div>
                        <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
                            {#each group.items as item, itemIndex (group.key + ':' + itemIndex + ':' + item.name)}
                                <button
                                    type="button"
                                    data-press=""
                                    onclick={() => openDetail(item)}
                                    class="bento group relative flex min-h-24 items-center gap-3 overflow-hidden px-3.5 py-3 text-left"
                                    style="--i: {itemIndex}"
                                >
                                    {#if tab === 'character' && portraits[item.name]}
                                        <CachedImage
                                            src={portraits[item.name]}
                                            alt=""
                                            loading="lazy"
                                            fallback="/icons/placeholder-character.svg"
                                            class="pointer-events-none absolute -bottom-2 right-0 h-28 w-24 object-contain object-bottom opacity-15 transition-opacity group-hover:opacity-30"
                                        />
                                    {/if}
                                    <div
                                        class="bento-flat relative flex size-14 shrink-0 items-center justify-center rounded-xl"
                                    >
                                        {#if icons[item.name]}
                                            <CachedImage
                                                src={icons[item.name]}
                                                alt=""
                                                loading="lazy"
                                                fallback="/icons/placeholder-{tab}.svg"
                                                class="size-12 object-contain"
                                            />
                                        {:else}
                                            <img
                                                src="/icons/placeholder-{tab === 'echo-set' ? 'echo-set' : tab}.svg"
                                                alt=""
                                                loading="lazy"
                                                class="size-12 object-contain opacity-45"
                                            />
                                        {/if}
                                    </div>
                                    <span class="relative min-w-0 flex-1">
                                        <span
                                            class="one-line block text-base font-black tracking-tight text-(--theme-card-text)"
                                            >{item.name}</span
                                        >
                                        <span class="one-line mt-0.5 block text-xs text-(--theme-card-text)/45"
                                            >{metaOf(item)}</span
                                        >
                                    </span>
                                    <Icon
                                        icon="mdi:chevron-right"
                                        class="relative size-4 shrink-0 text-(--theme-card-text)/25 transition-transform group-hover:translate-x-0.5 group-hover:text-(--theme-accent-text)"
                                    />
                                </button>
                            {/each}
                        </div>
                    </section>
                {/each}
            {/if}
        </div>
    </div>
</Modal>

{#if detail}
    <CodexDetailModal
        type={detail.type}
        name={detail.name}
        icon={detail.icon}
        portrait={detail.portrait}
        onclose={() => (detail = null)}
        {oncorrect}
    />
{/if}
