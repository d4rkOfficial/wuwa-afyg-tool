<script lang="ts">
    /**
     * @desc 图鉴二级弹窗：左侧实体 info（富文本），右侧相关 Buff。
     */
    import CachedImage from '$lib/components/ui/cached-image.svelte'
    import Icon from '@iconify/svelte'
    import Modal from '$lib/components/layout/modal.svelte'
    import RichText from '$lib/components/ui/rich-text.svelte'
    import type { ComponentsProps } from '$lib/types'
    import type { CharacterInfo, EchoInfo, EchoSetInfo, WeaponInfo } from '$lib/api/types'
    import {
        getCharacterInfo,
        getEchoInfo,
        getEchoSetInfo,
        getElementIcons,
        getTagIcons,
        getWeaponInfo,
        getWeaponList,
        getWeaponTypeIcons
    } from '$lib/api/data-cache'
    import { getBuffEntities } from '$lib/data/buff-library.svelte'
    import { ELEMENT_COLORS } from '$lib/consts/game-terms'
    import { getAccent, getActiveId as getThemeMode, tagColorOf } from '$lib/theme'
    import { hexToOklch } from '$lib/theme/tag-ink'
    import CodexBuffPanel from './codex-buff-panel.svelte'
    import {
        codexCorrectionPath,
        collectBuffRows,
        damageTypeIcon,
        damageTypeText,
        type CodexCorrectionKind,
        type CodexType
    } from './codex.utils'

    interface Props extends ComponentsProps {
        type: CodexType
        name: string
        icon?: string
        portrait?: string
        onclose: () => void
        /** @desc 点「纠错」并把工坊编辑页深链交给上层（由 iframe 打开默认工坊对应界面） */
        oncorrect?: (path: string, kind: CodexCorrectionKind) => void
    }

    let {
        type,
        name,
        icon = '',
        portrait = '',
        onclose,
        oncorrect,
        class: className,
        style: styleProp
    }: Props = $props()

    let correctionMenuOpen = $state(false)
    /** @desc 纠正目标：实体 info 或该实体的 Buff 集，均跳工坊对应编辑页 */
    const correct = (kind: CodexCorrectionKind) => {
        correctionMenuOpen = false
        oncorrect?.(codexCorrectionPath(kind, type, name), kind)
    }

    const formatWeaponSubstat = (value: string): string => {
        const text = value.trim()
        const numeric = Number.parseFloat(text)
        if (!Number.isFinite(numeric) || text.includes('%')) return text
        if (numeric > 0 && numeric <= 1) return `${Number((numeric * 100).toFixed(1))}%`
        return text
    }

    let info = $state<CharacterInfo | WeaponInfo | EchoInfo | EchoSetInfo | null>(null)
    let loading = $state(true)
    let error = $state('')
    let weaponFallback = $state(false)
    /** @desc 元素 / 武器类型 / 角色标签图标（静态资源 + 工坊 batch-images） */
    let elementIcons = $state<Record<string, string>>({})
    let weaponTypeIcons = $state<Record<string, string>>({})
    let tagIcons = $state<Record<string, string>>({})

    const load = async () => {
        loading = true
        error = ''
        weaponFallback = false
        try {
            if (type === 'character') info = await getCharacterInfo(name)
            else if (type === 'weapon') {
                try {
                    info = await getWeaponInfo(name)
                } catch (weaponError) {
                    // 上游个别武器详情缺失（列表有、详情 404）：用列表数据合成只读头部，不阻断整个弹窗。
                    const list = await getWeaponList().catch(() => [])
                    const item = list.find((weapon) => weapon.name === name)
                    if (!item) throw weaponError
                    info = {
                        rarity: item.star as WeaponInfo['rarity'],
                        type: item.weaponType as WeaponInfo['type'],
                        lv90BaseAtk: 0,
                        substat: { name: '', value: '' },
                        effect: { name: '', desc: '' }
                    }
                    weaponFallback = true
                }
            } else if (type === 'echo') info = await getEchoInfo(name)
            else info = await getEchoSetInfo(name)
        } catch (e) {
            info = null
            const message = e instanceof Error ? e.message : `未找到「${name}」的信息`
            error = type === 'weapon' ? '武器详情暂不可用' : message
        } finally {
            loading = false
        }
    }

    $effect(() => {
        void load()
    })

    const loadIcons = async () => {
        const [elements, weaponTypes, tags] = await Promise.allSettled([
            getElementIcons(),
            getWeaponTypeIcons(),
            getTagIcons()
        ])
        if (elements.status === 'fulfilled') elementIcons = elements.value
        if (weaponTypes.status === 'fulfilled') weaponTypeIcons = weaponTypes.value
        if (tags.status === 'fulfilled') tagIcons = tags.value
    }

    $effect(() => {
        void loadIcons()
    })

    const rows = $derived(collectBuffRows(getBuffEntities(), type, name))

    const elementColor = (element: string | undefined): string =>
        element ? (ELEMENT_COLORS[element] ?? 'var(--theme-muted-text)') : 'var(--theme-muted-text)'

    const accent = $derived(getAccent())
    const themeMode = $derived(getThemeMode() === 'light' ? ('light' as const) : ('dark' as const))
    const tagColorOfRaw = (raw: string): string =>
        raw
            ? tagColorOf(raw, accent.column, accent.row, themeMode, (hex) => hexToOklch(hex).h)
            : 'var(--theme-accent-text)'

    const numberText = (value: number): string =>
        Number.isInteger(value) ? String(value) : value.toFixed(1).replace(/\.0$/, '')
</script>

<Modal open layer="nested" noScroll class="w-[min(112rem,97vw)] {className}" style={styleProp} {onclose}>
    {#snippet title()}
        <span class="flex min-w-0 items-center gap-3">
            {#if icon}
                <CachedImage src={icon} alt="" class="size-9 shrink-0 object-contain" loading="lazy" />
            {/if}
            <span class="one-line text-lg font-black leading-tight tracking-tight">{name}</span>
            {#if oncorrect}
                <span class="relative shrink-0">
                    <button
                        type="button"
                        onclick={() => (correctionMenuOpen = !correctionMenuOpen)}
                        class="flex items-center gap-1 rounded-(--radius-sm) border border-(--theme-divider-border) px-2 py-1 text-sm font-medium text-(--theme-modal-text)/60 transition-colors hover:border-(--theme-accent-bg) hover:text-(--theme-accent-text)"
                        title="纠错：跳到工坊编辑对应实体或 Buff 集"
                        aria-haspopup="menu"
                        aria-expanded={correctionMenuOpen}
                    >
                        <Icon icon="mdi:pencil-outline" class="size-4" />
                        纠错
                    </button>
                    {#if correctionMenuOpen}
                        <span
                            class="bento absolute left-0 top-full z-20 mt-1 flex w-40 flex-col overflow-hidden rounded-(--radius-sm) p-1 shadow-lg"
                            style="background: var(--theme-card-bg);"
                            role="menu"
                        >
                            <button
                                type="button"
                                role="menuitem"
                                onclick={() => correct('entity')}
                                class="flex items-center gap-2 rounded-(--radius-xs) px-2 py-1.5 text-left text-sm text-(--theme-modal-text)/70 transition-colors hover:bg-(--theme-card-bg-hover) hover:text-(--theme-accent-text)"
                            >
                                <Icon icon="mdi:comment-edit" class="size-4 shrink-0" />
                                纠正实体资料
                            </button>
                            <button
                                type="button"
                                role="menuitem"
                                onclick={() => correct('buff')}
                                class="flex items-center gap-2 rounded-(--radius-xs) px-2 py-1.5 text-left text-sm text-(--theme-modal-text)/70 transition-colors hover:bg-(--theme-card-bg-hover) hover:text-(--theme-accent-text)"
                            >
                                <Icon icon="mdi:lightning-bolt-outline" class="size-4 shrink-0" />
                                纠正 Buff 集
                            </button>
                        </span>
                    {/if}
                </span>
            {/if}
        </span>
    {/snippet}

    <div class="flex h-[82vh] min-h-0">
        <div class="theme-scrollbar min-w-0 flex-1 overflow-y-auto p-3">
            {#if loading}
                <div class="flex h-full items-center justify-center gap-2 text-sm text-(--theme-modal-text)/40">
                    <Icon icon="mdi:loading" class="size-5 animate-spin" /> 读取工坊 info…
                </div>
            {:else if error}
                <div
                    class="flex h-full flex-col items-center justify-center gap-2 text-sm text-(--theme-modal-text)/40"
                >
                    <Icon icon="mdi:alert-circle-outline" class="size-8" />
                    {error}
                </div>
            {:else if info && type === 'character'}
                {@const char = info as CharacterInfo}
                {@const inherentSkills = char.inherentSkills ?? []}
                <header class="bento flex flex-wrap items-start gap-5 p-4">
                    {#if portrait}
                        <div
                            class="bento-flat relative h-64 w-44 shrink-0 overflow-hidden rounded-2xl"
                            style="border-color: var(--theme-divider-border); background: color-mix(in srgb, var(--theme-accent-bg) 8%, transparent);"
                        >
                            <CachedImage
                                src={portrait}
                                alt={name}
                                class="h-full w-full object-contain object-bottom drop-shadow-xl"
                                loading="lazy"
                                fallback="/icons/placeholder-character.svg"
                            />
                        </div>
                    {/if}
                    <div class="min-w-0 flex-1">
                        <div class="flex flex-wrap items-center gap-2">
                            <h2 class="text-3xl font-black tracking-tight" style="color: {elementColor(char.element)};">
                                {name}
                            </h2>
                            <span
                                class="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-bold text-(--theme-warning-text)"
                                style="border-color: color-mix(in srgb, currentColor 30%, transparent);"
                            >
                                <Icon icon="mdi:star" class="size-3 shrink-0" />
                                {char.rarity}
                            </span>
                            <span
                                class="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-bold"
                                style="color: {elementColor(
                                    char.element
                                )}; border-color: color-mix(in srgb, {elementColor(char.element)} 35%, transparent);"
                            >
                                {#if elementIcons[char.element]}
                                    <img
                                        src={elementIcons[char.element]}
                                        alt=""
                                        class="size-3.5 shrink-0 object-contain"
                                    />
                                {/if}
                                {char.element}
                            </span>
                            <span
                                class="inline-flex items-center gap-1 rounded-full border border-(--theme-divider-border) px-2.5 py-0.5 text-xs text-(--theme-modal-text)/55"
                            >
                                {#if weaponTypeIcons[char.weaponType]}
                                    <img
                                        src={weaponTypeIcons[char.weaponType]}
                                        alt=""
                                        class="size-3.5 shrink-0 object-contain"
                                        style="filter: var(--theme-w-icon-filter)"
                                    />
                                {/if}
                                {char.weaponType}
                            </span>
                        </div>
                        {#if char.tags.length > 0}
                            <div class="mt-3 flex flex-wrap gap-1.5">
                                {#each char.tags as tag, tagIndex (tag.id + ':' + tagIndex)}
                                    {@const tagColor = tagColorOfRaw(tag.color)}
                                    <span
                                        class="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium"
                                        style="border-color: {tagColor}; color: {tagColor}; background: color-mix(in srgb, {tagColor} 10%, transparent);"
                                    >
                                        {#if tagIcons[tag.icon]}
                                            <span
                                                class="inline-block size-3 shrink-0"
                                                style="-webkit-mask: url('{tagIcons[
                                                    tag.icon
                                                ]}') center / contain no-repeat; mask: url('{tagIcons[
                                                    tag.icon
                                                ]}') center / contain no-repeat; background-color: currentColor;"
                                            ></span>
                                        {/if}
                                        {tag.name}
                                    </span>
                                {/each}
                            </div>
                        {/if}
                        <div class="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                            {#each [['生命', char.lv90BaseStats.hp], ['攻击', char.lv90BaseStats.atk], ['防御', char.lv90BaseStats.def], ['谐度增幅', char.lv90BaseStats.tuneBreakBoost]] as [label, value] (label)}
                                <div
                                    class="bento-flat rounded-xl px-3 py-2.5"
                                    style="border-color: var(--theme-divider-border); background: var(--theme-input-bg);"
                                >
                                    <div class="text-xs font-bold tracking-[0.14em] text-(--theme-modal-text)/35">
                                        {label}
                                    </div>
                                    <div class="mt-0.5 text-lg font-black tabular-nums text-(--theme-modal-text)">
                                        {numberText(value as number)}
                                    </div>
                                </div>
                            {/each}
                        </div>
                    </div>
                </header>

                <section class="bento mt-3 p-4">
                    <div class="space-y-2">
                        {#each char.skills as skill (skill.name + skill.type)}
                            <article
                                class="bento-flat overflow-hidden rounded-xl"
                                style="border-color: var(--theme-divider-border); background: var(--theme-card-bg);"
                            >
                                <div class="flex flex-wrap items-baseline gap-x-2 gap-y-1 px-4 py-3">
                                    <span class="text-lg font-black tracking-tight text-(--theme-modal-text)">
                                        {skill.name || skill.type}
                                    </span>
                                    <span class="text-sm text-(--theme-modal-text)/40">{skill.type}</span>
                                </div>
                                <div class="px-4 pb-3 pt-1">
                                    {#if skill.desc}
                                        <RichText text={skill.desc} class="mb-3" />
                                    {/if}
                                    <div
                                        class="bento-flat overflow-hidden rounded-lg"
                                        style="border-color: var(--theme-divider-border);"
                                    >
                                        <table class="w-full text-left text-xs">
                                            <thead class="bg-(--theme-input-bg) text-xs text-(--theme-modal-text)/35">
                                                <tr>
                                                    <th class="px-2.5 py-2 font-bold">倍率</th>
                                                    <th class="px-2.5 py-2 font-bold">数值</th>
                                                    <th class="px-2.5 py-2 font-bold">属性</th>
                                                    <th class="px-2.5 py-2 font-bold">伤害类型</th>
                                                    <th class="px-2.5 py-2 font-bold">能量 / 偏谐</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {#each skill.values as row, rowIndex (row[0] + rowIndex)}
                                                    <tr
                                                        class="border-t"
                                                        style="border-color: var(--theme-divider-border);"
                                                    >
                                                        <td class="px-2.5 py-2 text-(--theme-modal-text)/70"
                                                            >{row[0]}</td
                                                        >
                                                        <td
                                                            class="px-2.5 py-2 font-bold tabular-nums text-(--theme-modal-text)"
                                                            >{row[1]}</td
                                                        >
                                                        <td class="px-2.5 py-2" style="color: {elementColor(row[2])};"
                                                            >{row[2] || '—'}</td
                                                        >
                                                        <td class="px-2.5 py-2">
                                                            {#if damageTypeText(skill.damageTypes?.[rowIndex])}
                                                                <span
                                                                    class="inline-flex items-center gap-1 rounded-md bg-(--theme-accent-bg)/10 px-1.5 py-0.5 text-xs font-bold text-(--theme-accent-text)"
                                                                >
                                                                    <Icon
                                                                        icon={damageTypeIcon(
                                                                            skill.damageTypes?.[rowIndex]
                                                                        )}
                                                                        class="size-3 shrink-0"
                                                                    />
                                                                    {damageTypeText(skill.damageTypes?.[rowIndex])}
                                                                </span>
                                                            {:else}
                                                                <span
                                                                    class="inline-flex items-center gap-1 text-(--theme-modal-text)/25"
                                                                >
                                                                    <Icon
                                                                        icon="mdi:minus-circle-outline"
                                                                        class="size-3 shrink-0"
                                                                    />
                                                                    非伤害
                                                                </span>
                                                            {/if}
                                                        </td>
                                                        <td
                                                            class="px-2.5 py-2 text-xs tabular-nums text-(--theme-modal-text)/40"
                                                        >
                                                            {row[3] || '—'} / {row[4] || '—'}
                                                        </td>
                                                    </tr>
                                                {/each}
                                            </tbody>
                                        </table>
                                    </div>
                                </div>
                            </article>
                        {/each}
                    </div>
                </section>

                {#if inherentSkills.length > 0}
                    <section class="bento mt-3 p-4">
                        <div class="grid gap-2">
                            {#each inherentSkills as node, index (node.name + index)}
                                <article
                                    class="bento-flat rounded-xl px-4 py-3"
                                    style="border-color: var(--theme-divider-border); background: var(--theme-card-bg);"
                                >
                                    <div class="text-xs font-bold">{node.name}</div>
                                    {#if node.desc}
                                        <RichText text={node.desc} class="mt-1 text-sm" />
                                    {/if}
                                </article>
                            {/each}
                        </div>
                    </section>
                {/if}

                {#if char.statNodes.length > 0}
                    <section class="bento mt-3 p-4">
                        <div class="grid grid-cols-2 gap-2">
                            {#each char.statNodes as node, index (node.name + index)}
                                <article
                                    class="bento-flat rounded-xl px-4 py-3"
                                    style="border-color: var(--theme-divider-border); background: var(--theme-card-bg);"
                                >
                                    <div class="text-xs font-bold">{node.name}</div>
                                    {#if node.desc}
                                        <RichText text={node.desc} class="mt-1 text-sm" />
                                    {/if}
                                </article>
                            {/each}
                        </div>
                    </section>
                {/if}

                {#if char.chains.length > 0}
                    <section class="bento mt-3 p-4">
                        <div class="grid gap-2">
                            {#each char.chains as chain, index (chain.name + index)}
                                <article
                                    class="bento-flat rounded-xl px-4 py-3"
                                    style="border-color: var(--theme-divider-border); background: var(--theme-card-bg);"
                                >
                                    <div class="flex items-center gap-2">
                                        <span
                                            class="inline-flex shrink-0 items-center gap-1 rounded-md bg-(--theme-accent-bg)/10 px-1.5 py-0.5 text-xs font-black text-(--theme-accent-text)/60"
                                        >
                                            <Icon icon="mdi:link-variant" class="size-3 shrink-0" />
                                            S{index + 1}
                                        </span>
                                        <span class="text-xs font-bold">{chain.name}</span>
                                    </div>
                                    {#if chain.desc}
                                        <RichText text={chain.desc} class="mt-1 text-sm" />
                                    {/if}
                                </article>
                            {/each}
                        </div>
                    </section>
                {/if}
            {:else if info && type === 'weapon'}
                {@const weapon = info as WeaponInfo}
                <header class="bento flex items-center gap-4 p-4">
                    <div
                        class="bento-flat flex size-24 shrink-0 items-center justify-center rounded-2xl"
                        style="border-color: var(--theme-divider-border); background: var(--theme-input-bg);"
                    >
                        {#if icon}<CachedImage src={icon} alt="" class="size-20 object-contain" loading="lazy" />{/if}
                    </div>
                    <div>
                        <h2 class="text-3xl font-black tracking-tight">{name}</h2>
                        <div class="mt-2 flex flex-wrap gap-1.5">
                            <span
                                class="inline-flex items-center gap-1 rounded-full border border-(--theme-warning-border) px-2.5 py-0.5 text-xs font-bold text-(--theme-warning-text)"
                            >
                                <Icon icon="mdi:star" class="size-3 shrink-0" />
                                {weapon.rarity}
                            </span>
                            <span
                                class="inline-flex items-center gap-1 rounded-full border border-(--theme-divider-border) px-2.5 py-0.5 text-xs text-(--theme-modal-text)/55"
                            >
                                {#if weaponTypeIcons[weapon.type]}
                                    <img
                                        src={weaponTypeIcons[weapon.type]}
                                        alt=""
                                        class="size-3.5 shrink-0 object-contain"
                                        style="filter: var(--theme-w-icon-filter)"
                                    />
                                {/if}
                                {weapon.type}
                            </span>
                        </div>
                    </div>
                    <div class="ml-auto shrink-0 text-right">
                        <div class="text-xs font-medium text-(--theme-modal-text)/45">90 级攻击</div>
                        <div class="mt-1 text-3xl font-black tabular-nums text-(--theme-accent-text)">
                            {weaponFallback ? '—' : weapon.lv90BaseAtk}
                        </div>
                    </div>
                </header>
                <section class="bento mt-3 grid gap-3 p-4">
                    {#if weaponFallback}
                        <div
                            class="bento-flat flex items-center gap-2 rounded-xl px-4 py-3 text-sm text-(--theme-modal-text)/45"
                        >
                            <Icon icon="mdi:cloud-alert-outline" class="size-5 shrink-0" />
                            <span class="one-line">详情暂不可用</span>
                        </div>
                    {:else}
                        <div
                            class="bento-flat rounded-xl px-4 py-3"
                            style="border-color: var(--theme-divider-border); background: var(--theme-card-bg);"
                        >
                            <div class="flex items-center gap-2">
                                <Icon icon="mdi:tune-variant" class="size-4 shrink-0 text-(--theme-accent-text)" />
                                <span class="one-line text-sm font-black">{weapon.substat.name}</span>
                                <span class="one-line text-lg font-black text-(--theme-accent-text)"
                                    >{formatWeaponSubstat(weapon.substat.value)}</span
                                >
                            </div>
                        </div>
                        <div
                            class="bento-flat rounded-xl px-4 py-3"
                            style="border-color: var(--theme-divider-border); background: var(--theme-card-bg);"
                        >
                            <div class="text-sm font-black">{weapon.effect.name}</div>
                            <RichText text={weapon.effect.desc} class="mt-2" />
                        </div>
                    {/if}
                </section>
            {:else if info && type === 'echo'}
                {@const echo = info as EchoInfo}
                <header class="bento flex items-center gap-4 p-4">
                    <div
                        class="bento-flat flex size-24 shrink-0 items-center justify-center rounded-2xl"
                        style="border-color: var(--theme-divider-border); background: var(--theme-input-bg);"
                    >
                        {#if icon}<CachedImage src={icon} alt="" class="size-20 object-contain" loading="lazy" />{/if}
                    </div>
                    <div>
                        <h2 class="one-line text-3xl font-black tracking-tight">{name}</h2>
                        <div class="mt-2 flex flex-wrap gap-1.5">
                            <span
                                class="inline-flex items-center gap-1 rounded-full border border-(--theme-accent-bg)/30 px-2.5 py-0.5 text-xs font-bold text-(--theme-accent-text)"
                            >
                                <Icon icon="mdi:circle-double" class="size-3 shrink-0" />
                                {echo.cost} cost
                            </span>
                            {#each echo.groups as group, groupIndex (group + ':' + groupIndex)}
                                <span
                                    class="inline-flex items-center gap-1 rounded-full border border-(--theme-divider-border) px-2.5 py-0.5 text-xs text-(--theme-modal-text)/55"
                                >
                                    <Icon icon="mdi:tag-outline" class="size-3 shrink-0" />
                                    {group}
                                </span>
                            {/each}
                        </div>
                    </div>
                </header>
                <section class="bento mt-3 p-4">
                    <div
                        class="bento-flat rounded-xl px-4 py-3"
                        style="border-color: var(--theme-divider-border); background: var(--theme-card-bg);"
                    >
                        <RichText text={echo.skill.desc} />
                        {#if echo.skill.values.length > 0}
                            <div
                                class="mt-3 overflow-hidden rounded-lg bento-flat"
                                style="border-color: var(--theme-divider-border);"
                            >
                                <table class="w-full text-left text-xs">
                                    <thead class="bg-(--theme-input-bg) text-xs text-(--theme-modal-text)/35">
                                        <tr
                                            ><th class="px-2.5 py-2 font-bold">倍率</th><th
                                                class="px-2.5 py-2 font-bold">数值</th
                                            ><th class="px-2.5 py-2 font-bold">属性</th><th
                                                class="px-2.5 py-2 font-bold">伤害类型</th
                                            ></tr
                                        >
                                    </thead>
                                    <tbody>
                                        {#each echo.skill.values as row, rowIndex (row[0] + rowIndex)}
                                            <tr class="border-t" style="border-color: var(--theme-divider-border);">
                                                <td class="px-2.5 py-2 text-(--theme-modal-text)/70">{row[0]}</td>
                                                <td class="px-2.5 py-2 font-bold tabular-nums">{row[1]}</td>
                                                <td class="px-2.5 py-2" style="color: {elementColor(row[2])};"
                                                    >{row[2] || '—'}</td
                                                >
                                                <td class="px-2.5 py-2">
                                                    {#if damageTypeText(echo.skill.damageTypes?.[rowIndex])}
                                                        <span
                                                            class="inline-flex items-center gap-1 rounded-md bg-(--theme-accent-bg)/10 px-1.5 py-0.5 text-xs font-bold text-(--theme-accent-text)"
                                                        >
                                                            <Icon
                                                                icon={damageTypeIcon(
                                                                    echo.skill.damageTypes?.[rowIndex]
                                                                )}
                                                                class="size-3 shrink-0"
                                                            />
                                                            {damageTypeText(echo.skill.damageTypes?.[rowIndex])}
                                                        </span>
                                                    {:else}
                                                        <span
                                                            class="inline-flex items-center gap-1 text-(--theme-modal-text)/25"
                                                        >
                                                            <Icon
                                                                icon="mdi:minus-circle-outline"
                                                                class="size-3 shrink-0"
                                                            />
                                                            非伤害
                                                        </span>
                                                    {/if}
                                                </td>
                                            </tr>
                                        {/each}
                                    </tbody>
                                </table>
                            </div>
                        {/if}
                    </div>
                </section>
            {:else if info && type === 'echo-set'}
                {@const set = info as EchoSetInfo}
                <header class="bento flex items-center gap-4 p-4">
                    <div
                        class="bento-flat flex size-24 shrink-0 items-center justify-center rounded-2xl"
                        style="border-color: var(--theme-divider-border); background: var(--theme-input-bg);"
                    >
                        {#if icon}<CachedImage src={icon} alt="" class="size-20 object-contain" loading="lazy" />{/if}
                    </div>
                    <div>
                        <h2 class="one-line text-3xl font-black tracking-tight">{name}</h2>
                        <div class="mt-2 flex flex-wrap gap-1.5">
                            <span
                                class="inline-flex items-center gap-1 rounded-full border border-(--theme-divider-border) px-2.5 py-0.5 text-xs font-bold tabular-nums text-(--theme-modal-text)/55"
                            >
                                <Icon icon="mdi:layers-triple-outline" class="size-3 shrink-0" />
                                {Object.keys(set.bonuses).length}
                            </span>
                        </div>
                    </div>
                </header>
                <section class="bento mt-3 p-4">
                    <div class="grid gap-2">
                        {#each Object.entries(set.bonuses) as [pieces, desc] (pieces)}
                            <article
                                class="bento-flat rounded-xl px-4 py-3"
                                style="border-color: var(--theme-divider-border); background: var(--theme-card-bg);"
                            >
                                <div class="flex items-center gap-2">
                                    <span
                                        class="inline-flex items-center gap-1 rounded-md bg-(--theme-accent-bg)/12 px-2 py-0.5 text-xs font-black text-(--theme-accent-text)"
                                    >
                                        <Icon icon="mdi:layers-outline" class="size-3 shrink-0" />
                                        {pieces} 件
                                    </span>
                                </div>
                                <RichText text={desc} class="mt-2" />
                            </article>
                        {/each}
                    </div>
                </section>
            {/if}
        </div>

        <aside class="bento-flat w-[30rem] shrink-0 overflow-hidden rounded-xl">
            <CodexBuffPanel {rows} {type} class="h-full" />
        </aside>
    </div>
</Modal>
