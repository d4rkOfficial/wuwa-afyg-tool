<script lang="ts">
    /**
     * @desc 库街区同步预览/确认弹窗（企业级卡片风）：
     *  - 头像叠底的大卡片、四列排布，点卡片即选/取消（无勾选框、无打勾）
     *  - 属性分组小标题用属性图片；被跳过的角色也以灰化卡片混在同一列表里（不可选）
     *  - 整个弹窗只有一个滚动条（由 Modal 的 footer 模式提供），刷新按钮在底栏最左侧
     */
    import Icon from '@iconify/svelte'
    import Modal from '$lib/components/layout/modal.svelte'
    import { ELEMENT_COLORS, ELEMENT_ORDER } from '$lib/consts/game-terms'
    import type { Character } from '$lib/api/types'
    import type { ComponentsProps } from '$lib/types'
    import { KURO_PLAN_NAME, type KuroPlanPick, type KuroSyncPreview } from '$lib/kuro-app/kuro-sync.svelte'
    import type { KuroPlanDraft } from '$lib/kuro-app/kuro-plan'
    import { KURO_REFRESH_COOLDOWN_MS } from '$lib/kuro-app/kuro-echo-cache.svelte'
    import EmptyState from '$lib/components/ui/empty-state.svelte'

    interface Props extends ComponentsProps {
        open: boolean
        preview: KuroSyncPreview | null
        /** @desc 工具箱角色名录（取星级 / 属性，用于分组排序） */
        characters?: Character[]
        /** @desc 角色头像表（角色名 → 图像地址） */
        icons?: Record<string, string>
        /** @desc 角色立绘表（角色名 → 图像地址） */
        portraits?: Record<string, string>
        /** @desc 属性图标表（属性名 → 图像地址），用作分组小标题图标 */
        elementIcons?: Record<string, string>
        /** @desc 数据取自本地暂存（没有请求上游） */
        fromCache?: boolean
        /** @desc 数据取到的时间戳 */
        fetchedAt?: number
        /** @desc 手动刷新上游数据（内部 5 分钟限流） */
        onrefresh?: () => void
        /** @desc 写入中：禁用确认按钮 */
        busy?: boolean
        onconfirm: (opts: { planName: string; picks: KuroPlanPick[] }) => void
        onclose: () => void
    }

    let {
        open,
        preview,
        characters = [],
        icons = {},
        portraits = {},
        elementIcons = {},
        fromCache = false,
        fetchedAt = 0,
        onrefresh,
        busy = false,
        onconfirm,
        onclose,
        class: className,
        style: styleProp
    }: Props = $props()

    let planName = $state(KURO_PLAN_NAME)
    /** @desc 选中的角色（按上游名定位；默认一张都不选） */
    let picked = $state<string[]>([])
    /** @desc 需要指定形态的角色：上游名 → 选中的工具箱角色名（如漂泊者的属性） */
    let forms = $state<Record<string, string>>({})
    /** @desc 三级导航：角色 → 方案 → 方案详情 */
    let level = $state<1 | 2 | 3>(1)
    let activeKey = $state<string | null>(null)
    /** @desc 上一份预览：只在预览对象变化时重置选择，避免用户手动取消后被重新选上 */
    let lastPreview: KuroSyncPreview | null = null

    $effect(() => {
        const p = preview
        if (!p || p === lastPreview) return
        lastPreview = p
        picked = []
        level = 1
        activeKey = null
        forms = Object.fromEntries(
            p.plans.filter((plan) => plan.options?.length).map((plan) => [plan.upstreamName, plan.options?.[0] ?? ''])
        )
        planName = KURO_PLAN_NAME
    })

    /** @desc 刷新冷却：由数据时间戳推算（弹窗打开期间每 30s 走一次，保证文案跟着变） */
    let now = $state(Date.now())
    let prevOpen = false
    $effect(() => {
        if (open && !prevOpen) now = Date.now()
        prevOpen = open
        if (!open) return
        const timer = setInterval(() => (now = Date.now()), 30000)
        return () => clearInterval(timer)
    })
    const cooldownLeft = $derived(fetchedAt ? Math.max(0, KURO_REFRESH_COOLDOWN_MS - (now - fetchedAt)) : 0)
    const cooldownText = $derived(cooldownLeft > 0 ? `${Math.ceil(cooldownLeft / 60000)} 分钟后可刷新` : '')
    const fetchedAtText = $derived(
        fetchedAt
            ? new Date(fetchedAt).toLocaleString('zh-CN', {
                  hour12: false,
                  month: '2-digit',
                  day: '2-digit',
                  hour: '2-digit',
                  minute: '2-digit'
              })
            : ''
    )

    /** @desc 角色名 → 名录条目（星级 / 属性） */
    const charByName = $derived(new Map(characters.map((c) => [c.name, c])))
    const elementOf = (name: string, fallback?: string) => fallback || charByName.get(name)?.element || ''
    const starOf = (name: string) => charByName.get(name)?.star ?? 0
    const elementColor = (name: string, fallback?: string) =>
        ELEMENT_COLORS[elementOf(name, fallback)] ?? 'var(--theme-accent-bg)'

    const isPicked = (upstreamName: string) => picked.includes(upstreamName)
    const toggle = (upstreamName: string) => {
        picked = isPicked(upstreamName) ? picked.filter((k) => k !== upstreamName) : [...picked, upstreamName]
    }

    /** @desc 该角色最终写入用的名字：需要指定形态时取 badge 选中值 */
    const characterOf = (plan: KuroPlanDraft) =>
        plan.options?.length ? (forms[plan.upstreamName] ?? '') : plan.character

    /** @desc 确认时把「上游名 → 写入角色名」一起带上，避免漂泊者写错属性 */
    const collectPicks = (): KuroPlanPick[] =>
        (preview?.plans ?? [])
            .filter((plan) => isPicked(plan.upstreamName))
            .map((plan) => ({ upstreamName: plan.upstreamName, character: characterOf(plan) }))
            .filter((pick) => !!pick.character)

    /** @desc 方案 cost 布局：43311 / 33111 / 44111（按 cost 从大到小） */
    const costString = (plan: KuroPlanDraft) =>
        plan.slots
            .map((s) => s.cost)
            .sort((a, b) => b - a)
            .join('')

    /**
     * @desc 卡片头像：主角（漂泊者）统一用**衍射**属性的头像；其余用角色自己的头像
     *  （上游只给「漂泊者」时它没有形态名，所以固定取 漂泊者·衍射）
     */
    const avatarOf = (name: string, hasOptions: boolean): string | undefined => {
        if (hasOptions || name.startsWith('漂泊者')) {
            return portraits['漂泊者·衍射'] ?? icons['漂泊者·衍射'] ?? portraits[name] ?? icons[name]
        }
        return portraits[name] ?? icons[name]
    }

    interface KuroCard {
        key: string
        name: string
        element: string
        star: number
        plan?: KuroPlanDraft
        reason?: string
    }

    /** @desc 统一卡片列表：可写入的方案卡 + 灰化的跳过卡 */
    const allCards = $derived.by<KuroCard[]>(() => {
        const plans = preview?.plans ?? []
        const skipped = preview?.skipped ?? []
        return [
            ...plans.map((plan) => ({
                key: plan.upstreamName,
                name: plan.options?.length ? plan.upstreamName : plan.character || plan.upstreamName,
                element: elementOf(plan.character || plan.upstreamName, plan.element),
                star: starOf(plan.character),
                plan
            })),
            ...skipped.map((s) => ({
                key: `skip:${s.character}`,
                name: s.character,
                element: elementOf(s.character, s.element),
                star: starOf(s.character),
                reason: s.reason
            }))
        ]
    })

    const activeCard = $derived(allCards.find((card) => card.key === activeKey) ?? null)

    /** @desc 按属性分组的角色卡（漂泊者/多形态排最前） */
    const groups = $derived.by(() => {
        const multi = allCards.filter((c) => c.plan?.options?.length)
        const rest = allCards.filter((c) => !c.plan?.options?.length)
        const byElement = new Map<string, KuroCard[]>()
        for (const card of rest) {
            const key = card.element || '其它'
            const bucket = byElement.get(key)
            if (bucket) bucket.push(card)
            else byElement.set(key, [card])
        }
        const sortCards = (list: KuroCard[]) =>
            [...list].sort(
                (a, b) =>
                    (a.plan ? 0 : 1) - (b.plan ? 0 : 1) || b.star - a.star || a.name.localeCompare(b.name, 'zh-Hans-CN')
            )
        const out: { key: string; cards: KuroCard[] }[] = []
        if (multi.length > 0) out.push({ key: 'multi', cards: sortCards(multi) })
        for (const element of [...ELEMENT_ORDER, '其它'] as string[]) {
            const list = byElement.get(element)
            if (list?.length) out.push({ key: element, cards: sortCards(list) })
        }
        return out
    })

    const openCard = (card: KuroCard) => {
        activeKey = card.key
        level = 2
    }
    const goBack = () => {
        if (level === 3) level = 2
        else if (level === 2) level = 1
        else activeKey = null
    }
    const isPickedCard = (card: KuroCard | null): boolean => !!card?.plan && isPicked(card.plan.upstreamName)
    const toggleActive = () => {
        if (activeCard?.plan) toggle(activeCard.plan.upstreamName)
    }
</script>

<Modal {open} {onclose} hideClose class="w-[min(96vw,86rem)] {className}" style={styleProp}>
    {#snippet title()}
        <span class="flex items-center gap-2">
            <Icon icon="mdi:account-sync-outline" class="size-4 shrink-0" style="color: var(--theme-accent-text);" />
            <span class="text-base font-black tracking-wide text-(--theme-modal-text)">从库街区同步</span>
            {#if preview}
                <span class="one-line text-sm text-(--theme-modal-text)/40"
                    >{preview.roleName} · {preview.upstreamCount} 个角色{#if fetchedAtText}
                        · {fetchedAtText}{fromCache ? '（暂存）' : ''}{/if}</span
                >
            {/if}
        </span>
    {/snippet}

    <div class="flex flex-col gap-3">
        <div class="bento-flat flex flex-wrap items-center gap-2 p-2">
            {#if level > 1}
                <button
                    type="button"
                    onclick={goBack}
                    class="glass flex size-9 shrink-0 items-center justify-center rounded-(--radius-sm)"
                    style="color: var(--theme-card-text);"
                    title="返回上一级"
                    aria-label="返回上一级"
                >
                    <Icon icon="mdi:arrow-left" class="size-4" />
                </button>
            {/if}
            <div class="glass flex min-w-[16rem] flex-1 items-center gap-2 rounded-(--radius-sm) px-3 py-1.5">
                <Icon icon="mdi:tag-outline" class="size-4 shrink-0" style="color: var(--theme-muted-text);" />
                <input
                    bind:value={planName}
                    class="min-w-0 flex-1 bg-transparent text-sm outline-none"
                    style="color: var(--theme-modal-text);"
                    aria-label="方案名"
                    title="同名方案会被覆盖"
                />
            </div>
            {#if level === 1}
                <span class="one-line text-sm text-(--theme-modal-text)/45">
                    已选 <b class="text-base text-(--theme-accent-text)">{picked.length}</b> / {preview?.plans.length ??
                        0}
                </span>
            {:else if activeCard}
                <span class="one-line text-sm font-black">{activeCard.name}</span>
                {#if elementIcons[activeCard.element]}
                    <img src={elementIcons[activeCard.element]} alt="" class="size-5 object-contain" />
                {/if}
            {/if}
        </div>

        {#if !preview}
            <EmptyState size="md">没有可同步的数据</EmptyState>
        {:else if level === 1}
            <!-- 一级：选角色 -->
            <div class="theme-scrollbar max-h-[60vh] overflow-y-auto pr-1">
                <div class="space-y-4">
                    {#each groups as group (group.key)}
                        <div>
                            <div class="mb-2 flex items-center gap-2">
                                {#if elementIcons[group.key]}
                                    <img src={elementIcons[group.key]} alt="" class="size-5 shrink-0 object-contain" />
                                {/if}
                                <span class="text-sm font-black tracking-[0.14em] text-(--theme-modal-text)/70"
                                    >{group.key}</span
                                >
                                <span class="text-sm text-(--theme-modal-text)/30">{group.cards.length}</span>
                            </div>
                            <div class="grid grid-cols-2 gap-2.5 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
                                {#each group.cards as card, index (card.key)}
                                    {@const plan = card.plan}
                                    {@const selected = !!plan && isPicked(plan.upstreamName)}
                                    {@const avatar = avatarOf(card.name, !!plan?.options?.length)}
                                    <button
                                        type="button"
                                        onclick={() => openCard(card)}
                                        class="bento group relative h-44 overflow-hidden p-0 text-left"
                                        style="--i: {index}; {plan ? '' : 'opacity: 0.45;'}"
                                        title={plan?.matched === false
                                            ? `工具箱名录里没有「${plan.upstreamName}」，将按上游名写入`
                                            : card.name}
                                        aria-label={card.name}
                                    >
                                        {#if avatar}
                                            <img
                                                src={avatar}
                                                alt=""
                                                class="absolute inset-0 size-full object-cover object-top transition-transform duration-300 group-hover:scale-105"
                                            />
                                        {:else}
                                            <span class="absolute inset-0 flex items-center justify-center">
                                                <Icon
                                                    icon="mdi:account-outline"
                                                    class="size-14"
                                                    style="color: var(--theme-muted-text);"
                                                />
                                            </span>
                                        {/if}
                                        <span
                                            class="absolute inset-0"
                                            style="background: linear-gradient(to top, var(--theme-card-bg) 4%, color-mix(in srgb, var(--theme-card-bg) 55%, transparent) 34%, transparent 68%);"
                                        ></span>
                                        <span class="absolute left-2.5 top-2.5 flex items-center gap-1.5">
                                            {#if elementIcons[card.element]}
                                                <img
                                                    src={elementIcons[card.element]}
                                                    alt=""
                                                    class="size-5 object-contain"
                                                />
                                            {/if}
                                            {#if selected}
                                                <span
                                                    class="glass flex size-6 items-center justify-center rounded-(--radius-xs)"
                                                    style="color: var(--theme-accent-text);"
                                                >
                                                    <Icon icon="mdi:check" class="size-4" />
                                                </span>
                                            {/if}
                                        </span>
                                        <span class="absolute inset-x-0 bottom-0 flex flex-col gap-1 p-3">
                                            <span class="break-words text-base font-black leading-tight tracking-tight"
                                                >{card.name}</span
                                            >
                                            <span class="one-line text-sm text-(--theme-modal-text)/50">
                                                {plan ? costString(plan) : (card.reason ?? '无法写入')}
                                            </span>
                                        </span>
                                    </button>
                                {/each}
                            </div>
                        </div>
                    {/each}
                </div>
            </div>
        {:else if level === 2 && activeCard}
            <!-- 二级：该角色的方案（紧凑网格） -->
            <div class="theme-scrollbar max-h-[60vh] overflow-y-auto pr-1">
                {#if activeCard.plan}
                    <div class="grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-3">
                        <button
                            type="button"
                            onclick={() => (level = 3)}
                            class="bento flex flex-col gap-3 p-4 text-left"
                            style="--i: 0"
                            title="查看词条详情"
                        >
                            <span class="flex items-center gap-2">
                                <Icon
                                    icon="mdi:clipboard-text-outline"
                                    class="size-4"
                                    style="color: var(--theme-accent-text);"
                                />
                                <span class="one-line min-w-0 flex-1 text-sm font-black">{planName}</span>
                                {#if isPickedCard(activeCard)}
                                    <span class="glass rounded-(--radius-xs) px-2 py-0.5 text-sm">已选</span>
                                {/if}
                            </span>
                            <span class="flex flex-wrap items-center gap-2 text-sm text-(--theme-modal-text)/55">
                                <span class="tabular-nums">{costString(activeCard.plan)}</span>
                                <span>·</span>
                                <span>{activeCard.plan.echoCount}/5 声骸</span>
                                <span>·</span>
                                <span
                                    >{activeCard.plan.slots.reduce((n, slot) => n + slot.substats.length, 0)} 副词条</span
                                >
                            </span>
                            <span class="text-sm text-(--theme-accent-text)">查看词条</span>
                        </button>
                    </div>
                {:else}
                    <EmptyState size="md">{activeCard.reason ?? '无法写入'}</EmptyState>
                {/if}
            </div>
        {:else if level === 3 && activeCard?.plan}
            <!-- 三级：该方案的声骸词条详情（多行紧凑网格） -->
            <div class="flex flex-col gap-3">
                {#if activeCard.plan.options?.length}
                    <div class="flex flex-wrap items-center gap-2">
                        <span class="text-sm text-(--theme-modal-text)/50">形态</span>
                        {#each activeCard.plan.options as opt (opt)}
                            {@const active = (forms[activeCard.plan.upstreamName] ?? '') === opt}
                            {@const color = ELEMENT_COLORS[elementOf(opt)] ?? 'var(--theme-accent-bg)'}
                            <button
                                type="button"
                                onclick={() => {
                                    forms[activeCard.plan!.upstreamName] = opt
                                    if (!isPicked(activeCard.plan!.upstreamName)) {
                                        picked = [...picked, activeCard.plan!.upstreamName]
                                    }
                                }}
                                class="glass rounded-(--radius-xs) px-2.5 py-1 text-sm font-black"
                                style="color: {active ? color : `var(--theme-modal-text)`}; border-color: {active
                                    ? color
                                    : 'transparent'};"
                                title="写入为 {opt}"
                            >
                                {elementOf(opt) || opt}
                            </button>
                        {/each}
                    </div>
                {/if}

                <div class="theme-scrollbar max-h-[54vh] overflow-y-auto pr-1">
                    <div class="grid grid-cols-1 gap-2.5 md:grid-cols-2 2xl:grid-cols-3">
                        {#each activeCard.plan.slots as slot, index (index)}
                            {@const main = slot.mainStat
                                ? `${slot.mainStat.type} ${slot.mainStat.value}${slot.mainStat.unit}`
                                : '未选主词条'}
                            <div class="bento-flat flex flex-col gap-2 p-3" style="--i: {index}">
                                <div class="flex items-center gap-2">
                                    <span
                                        class="flex size-9 shrink-0 items-center justify-center rounded-(--radius-xs) text-sm font-black tabular-nums"
                                        style="background: color-mix(in srgb, var(--theme-accent-bg) 14%, transparent); color: var(--theme-accent-text);"
                                        >{slot.cost}C</span
                                    >
                                    <span class="one-line min-w-0 flex-1 text-sm font-black" title={main}>{main}</span>
                                    <span class="shrink-0 text-sm tabular-nums text-(--theme-modal-text)/45"
                                        >{slot.substats.length}</span
                                    >
                                </div>
                                <div class="flex flex-wrap gap-1">
                                    {#each slot.substats as sub, subIndex (subIndex)}
                                        <span class="glass rounded-(--radius-xs) px-1.5 py-0.5 text-sm"
                                            >{sub.type} {sub.value}{sub.unit}</span
                                        >
                                    {/each}
                                </div>
                            </div>
                        {/each}
                    </div>
                </div>

                <div class="bento-flat flex items-center justify-between gap-2 p-2">
                    <span class="text-sm text-(--theme-modal-text)/50">
                        {costString(activeCard.plan)} · {activeCard.plan.echoCount}/5 声骸
                    </span>
                    <button
                        type="button"
                        onclick={toggleActive}
                        class="flex h-9 items-center gap-1.5 rounded-(--radius-sm) px-3 text-sm font-black"
                        style={isPickedCard(activeCard)
                            ? 'background: var(--theme-input-bg); color: var(--theme-modal-text);'
                            : 'background: var(--theme-accent-bg); color: var(--theme-accent-text-on-bg);'}
                    >
                        <Icon icon={isPickedCard(activeCard) ? 'mdi:close' : 'mdi:check'} class="size-4" />
                        {isPickedCard(activeCard) ? '移出同步' : '加入同步'}
                    </button>
                </div>
                {#if preview.unmatchedNames.length > 0}
                    <div class="one-line text-sm text-(--theme-danger-text)">
                        未识别词条：{preview.unmatchedNames.join('、')}
                    </div>
                {/if}
            </div>
        {/if}
    </div>

    {#snippet footer()}
        <div class="flex items-center gap-2 pt-3">
            {#if onrefresh}
                <button
                    onclick={onrefresh}
                    disabled={busy || cooldownLeft > 0}
                    class="glass flex items-center gap-1.5 rounded-(--radius-sm) px-3 py-1.5 text-sm font-black text-(--theme-modal-text)/70 disabled:opacity-40"
                    title={cooldownLeft > 0
                        ? `同一份数据 5 分钟只能刷新一次（${cooldownText}）`
                        : '重新从库街区拉取一次声骸数据'}
                >
                    <Icon icon={busy ? 'mdi:loading' : 'mdi:refresh'} class={busy ? 'size-4 animate-spin' : 'size-4'} />
                    刷新数据
                </button>
            {/if}
            <div class="ml-auto flex items-center gap-2">
                <button
                    onclick={onclose}
                    class="glass rounded-(--radius-sm) px-3 py-1.5 text-sm text-(--theme-modal-text)/60"
                >
                    取消
                </button>
                <button
                    onclick={() => onconfirm({ planName, picks: collectPicks() })}
                    disabled={busy || picked.length === 0}
                    class="flex items-center gap-1.5 rounded-(--radius-sm) px-3 py-1.5 text-sm font-black transition-all hover:brightness-125 disabled:opacity-40"
                    style="background: var(--theme-accent-bg); color: var(--theme-accent-text-on-bg);"
                >
                    <Icon
                        icon={busy ? 'mdi:loading' : 'mdi:download'}
                        class={busy ? 'size-4 animate-spin' : 'size-4'}
                    />
                    写入 {picked.length} 个方案
                </button>
            </div>
        </div>
    {/snippet}
</Modal>
