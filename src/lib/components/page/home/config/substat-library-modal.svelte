<script lang="ts">
    /**
     * @desc 词条集弹窗（两套 UI，由打开入口决定）：
     * - project（标题「快速词条方案」）：从工程打开 → 编队三个角色各一栏，每栏列出该角色全部方案（标准14词条在最前，其余为自定义），可就地套用/重命名/删除；
     * - home（标题「词条集」）：从主页打开（此时没有工程）→ 全角色管理视图，标准14词条可修改/可从工坊同步（不可删除），自定义方案可增删改。
     */
    import CachedImage from '$lib/components/ui/cached-image.svelte'
    import Icon from '@iconify/svelte'
    import type { ComponentsProps } from '$lib/types'
    import Modal from '$lib/components/layout/modal.svelte'
    import Button from '$lib/components/ui/button.svelte'
    import SubstatPlanCard from './substat-plan-card.svelte'
    import SubstatPlanEditModal from './substat-plan-edit-modal.svelte'
    import {
        deleteSubstatPlan,
        fetchSubstatPlansFromShare,
        getStoredStandardPlan,
        getSubstatPlansFor,
        loadSubstatLibrary,
        renameSubstatPlan,
        ensureStandardPlan,
        resetStandardPlan,
        saveSubstatPlan,
        type SubstatPlan
    } from '$lib/data/substat-library.svelte'
    import {
        closeSubstatLibrary,
        consumeKuroSyncPreviewRequest,
        getSubstatLibraryCharacter,
        getSubstatLibraryMode,
        getSubstatLibraryOpen
    } from '$lib/data/substat-library-ui.svelte'
    import { ensureCharInfo, getCharInfoMap } from '$lib/data/char-info.svelte'
    // 手动同步成功后登记到「设置 → 工坊同步」的时机记录（与 buff 面板同一口径）
    import { buildBlankSlots, cloneSlots, samePlanSlots, STANDARD_PLAN_NAME } from '$lib/substat/standard'
    import { getConfig, setEchoSlots } from '$lib/project/config.store.svelte'
    import { getActiveProject, updateConfig } from '$lib/data/project.svelte'
    import { getCharacterIcons, getCharacterList, getElementIcons, getCharacterPortraits } from '$lib/api/data-cache'
    import type { Character } from '$lib/api/types'
    import type { EchoSlotConfig } from '$lib/calc/config.types'
    import { addToast } from '$lib/data/toast.svelte'
    import {
        isKuroLoggedIn,
        refreshKuroSession,
        requestKuroSettings,
        waitForKuroLogin
    } from '$lib/kuro-app/kuro.svelte'
    import { openPanel } from '$lib/ai/panels.svelte'
    import { ELEMENT_ORDER } from '$lib/consts/game-terms'
    import { compareRoverStarName, groupInOrder } from '$lib/utils/grouping'
    import {
        applyKuroSync,
        previewSubstatPlansFromKuro,
        type KuroPlanPick,
        type KuroSyncPreview
    } from '$lib/kuro-app/kuro-sync.svelte'
    import KuroSyncPreviewModal from './kuro-sync-preview-modal.svelte'
    import { mergeComponentsStyle } from '$lib/utils/component-style'
    import EmptyState from '$lib/components/ui/empty-state.svelte'

    interface Props extends ComponentsProps {}

    let { backgroundImage, textColor, class: className, style: styleProp }: Props = $props()

    let mergedStyle = $derived(mergeComponentsStyle({ backgroundImage, textColor, style: styleProp }))

    /** @desc 工程版栏内的一张方案卡片数据（标准14词条 + 自定义方案统一成一种结构） */
    interface PlanRow {
        key: string
        standard: boolean
        name: string
        slots: EchoSlotConfig[]
        origin?: string
        plan?: SubstatPlan
    }

    let selected = $state('')
    let query = $state('')
    /** @desc 卡片展开状态：标准14词条默认展开，自定义默认收起；逐卡片独立，互不影响 */
    let expandOverride = $state<Record<string, boolean>>({})
    /** @desc 正在编辑的方案（主页管理视图）：key 为卡片 key，新建的方案用 draft- 前缀 */
    let editing = $state<{ key: string; name: string; standard: boolean; slots: EchoSlotConfig[] } | null>(null)
    let saving = $state(false)
    let syncing = $state(false)
    /** @desc 库街区同步进行中（与工坊同步分开，两者可各自独立禁用） */
    let kuroSyncing = $state(false)
    /** @desc 库街区同步预览（确认弹窗展示，确认后才落盘） */
    let kuroPreview = $state<KuroSyncPreview | null>(null)
    let kuroPreviewOpen = $state(false)
    /** @desc 预览用的数据是否来自本地暂存（来自缓存时不打上游，只给「刷新数据」按钮） */
    let kuroPreviewFromCache = $state(false)
    /** @desc 预览数据的时间戳（弹窗据此计算刷新冷却与显示数据时间） */
    let kuroPreviewFetchedAt = $state(0)
    let renameId = $state<string | null>(null)
    let renameText = $state('')

    let characters = $state<Character[]>([])
    let icons = $state<Record<string, string>>({})
    let portraits = $state<Record<string, string>>({})
    let elementIcons = $state<Record<string, string>>({})
    let dataLoaded = false

    const open = $derived(getSubstatLibraryOpen())
    const mode = $derived(getSubstatLibraryMode())
    const project = $derived(getActiveProject())
    /** @desc 工程版要求确实有工程与编队，否则自动回落到管理视图 */
    const isProjectMode = $derived(mode === 'project' && !!project)
    const charInfoMap = $derived(getCharInfoMap())

    /** @desc 编队三角色（按位次，忽略空位） */
    const teamChars = $derived((project?.team ?? []).map((s) => s.character).filter((name): name is string => !!name))

    $effect(() => {
        if (dataLoaded) return
        dataLoaded = true
        Promise.allSettled([getCharacterList(), getCharacterIcons(), getElementIcons(), getCharacterPortraits()]).then(
            (results) => {
                const [list, iconMap, elementMap, portraitMap] = results
                if (list.status === 'fulfilled') characters = list.value
                if (iconMap.status === 'fulfilled') icons = iconMap.value
                if (elementMap.status === 'fulfilled') elementIcons = elementMap.value
                if (portraitMap.status === 'fulfilled') portraits = portraitMap.value
            }
        )
    })

    /** @desc 打开时：懒加载本地库，并把初始角色（词条页传入）设为管理视图选中项 */
    let prevOpen = $state(false)
    $effect(() => {
        if (open && !prevOpen) {
            void loadSubstatLibrary()
            const initial = getSubstatLibraryCharacter()
            selected = initial ?? ''
            expandOverride = {}
        }
        prevOpen = open
        // AI/WS 工具请求打开「从库街区同步」预览：面板已在工具里打开，这里补上弹窗
        if (open && consumeKuroSyncPreviewRequest()) void syncFromKuro()
    })

    /** @desc 角色数据（用于自定义方案起点与界面展示） */
    $effect(() => {
        if (!open) return
        for (const name of teamChars) void ensureCharInfo(name)
        if (!isProjectMode && selected) void ensureCharInfo(selected)
    })

    /** @desc 标准词条按需向工坊请求（无数据库行时工坊生成）；打开面板与切换角色都会触发 */
    $effect(() => {
        if (!open) return
        const names = new Set([...teamChars, ...(selected ? [selected] : [])])
        for (const name of names) void ensureStandardPlan(name)
    })

    /** @desc 某角色的标准 14 词条：只读工坊下发（无数据库行时工坊按角色生成） */
    const standardSlotsFor = (character: string): EchoSlotConfig[] | null =>
        getStoredStandardPlan(character)?.slots ?? null

    /** @desc 该角色是否已取到工坊下发的标准14词条 */
    const hasStoredStandard = (character: string): boolean => !!getStoredStandardPlan(character)

    /** @desc 标准14词条的来源标签：工坊入库 / 工坊按角色生成 */
    const standardOriginTagFor = (character: string): string => {
        const stored = getStoredStandardPlan(character)
        if (!stored) return '未同步'
        return stored.note?.includes('自动生成') ? '工坊生成' : '工坊14词'
    }

    /** @desc 某角色的全部方案：标准14词条在最前，其余为该角色的自定义方案（按名称排序） */
    const planRowsFor = (character: string): PlanRow[] => {
        const rows: PlanRow[] = []
        const standardSlots = standardSlotsFor(character)
        if (standardSlots) {
            rows.push({
                key: `standard|${character}`,
                standard: true,
                name: STANDARD_PLAN_NAME,
                slots: standardSlots,
                origin: standardOriginTagFor(character)
            })
        }
        for (const plan of getSubstatPlansFor(character)
            .filter((p) => !p.standard)
            .sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'))) {
            rows.push({ key: plan.id, standard: false, name: plan.name, slots: plan.slots, plan })
        }
        return rows
    }

    /** @desc 一级角色卡：工程版只列编队三角色，词条集版列全部角色；有立绘用立绘 */
    let characterCards = $derived.by(() => {
        const byName = new Map(characters.map((c) => [c.name, c]))
        const q = query.trim().toLowerCase()
        const names = isProjectMode ? teamChars : characters.map((c) => c.name)
        const items = names
            .filter((name) => (q ? name.toLowerCase().includes(q) : true))
            .map((name) => ({
                name,
                star: byName.get(name)?.star,
                element: byName.get(name)?.element ?? ''
            }))
        return groupInOrder(items, (item) => item.element, ELEMENT_ORDER).flatMap((group) =>
            [...group.items].sort(compareRoverStarName)
        )
    })

    let selectedCharacter = $derived(characterCards.find((item) => item.name === selected) ?? null)
    const portraitOf = (character: string): string | undefined => portraits[character] ?? icons[character]

    const teamIndexOf = (character: string) => project?.team.findIndex((s) => s.character === character) ?? -1

    /** @desc 当前工程里该角色已配置的词条（用于判断某方案是否「已是当前方案」） */
    const currentSlotsFor = (character: string): EchoSlotConfig[] => {
        const idx = teamIndexOf(character)
        return idx >= 0 ? (getConfig().characters[idx]?.echoes ?? []) : []
    }

    const isCurrentPlan = (character: string, slots: EchoSlotConfig[]) =>
        samePlanSlots(currentSlotsFor(character), slots)

    /** @desc 展开状态：标准14词条默认展开，自定义默认收起；逐卡片记忆，互不影响 */
    const isExpanded = (row: PlanRow) => expandOverride[row.key] ?? false

    const toggleExpand = (row: PlanRow) => {
        expandOverride = { ...expandOverride, [row.key]: !isExpanded(row) }
    }

    function applyPlan(character: string, slots: EchoSlotConfig[], label: string) {
        const idx = teamIndexOf(character)
        if (idx < 0) {
            addToast('该角色不在当前编队中：请先把角色编入队伍', 'info')
            return
        }
        if (!setEchoSlots(idx, cloneSlots(slots))) {
            addToast('套用失败：方案结构非法或声骸总 cost 超过 12', 'error')
            return
        }
        void updateConfig(getConfig())
        addToast(`已把「${character}」的声骸词条替换为「${label}」`, 'success')
    }

    async function commitRename(plan: SubstatPlan) {
        const name = renameText.trim()
        if (!name || name === plan.name) {
            renameId = null
            return
        }
        const ok = await renameSubstatPlan(plan.id, name)
        addToast(ok ? `已重命名为「${name}」` : '重命名失败', ok ? 'success' : 'error')
        renameId = null
    }

    async function removePlan(plan: SubstatPlan) {
        const ok = await deleteSubstatPlan(plan.id)
        addToast(ok ? `已删除方案「${plan.name}」` : '删除失败', ok ? 'success' : 'info')
    }

    async function resetStandard(character: string) {
        await resetStandardPlan(character)
        addToast('已清掉本地缓存：下次打开时向工坊重新请求标准词条', 'success')
    }

    /** @desc 从工坊同步全部角色的标准14词条集（主页管理视图用） */
    async function syncFromShare() {
        if (syncing) return
        syncing = true
        const result = await fetchSubstatPlansFromShare()
        syncing = false
        if (result.ok) {
            addToast(`已从工坊同步 ${result.added} 个角色的标准词条集`, 'success')
        } else addToast(`同步失败：${result.error ?? '未知错误'}`, 'error')
    }

    /** @desc 库街区同步：把账号下鸣潮角色「当前装配的声骸」存成自定义方案（同名覆盖，可重复同步）；
     *  与 AI/WS 工具共用 kuro-sync 里的同一份实现。
     *  没登录时不直接报错：先按 cookie 读会话，仍没登录就打开设置（连接配置）并等登录结果，登录完自动继续；
     *  不做「检验有效性」——那是设置里的入口。 */
    async function syncFromKuro() {
        if (kuroSyncing) return
        kuroSyncing = true
        try {
            if (!isKuroLoggedIn()) {
                await refreshKuroSession(false)
            }
            // 有本地暂存就直接用（不打上游）；没有才请求一次
            if (!isKuroLoggedIn()) {
                requestKuroSettings()
                openPanel('settings', true)
                addToast('请先在「设置 → 连接配置 → 库街区账号」登录，登录完成后会自动继续同步', 'info')
                const loggedIn = await waitForKuroLogin()
                if (!loggedIn) {
                    addToast('未完成库街区登录，已取消同步', 'error')
                    return
                }
            }
            // 只读预览：优先用本地暂存的声骸数据（没缓存才请求上游，避免被风控）。
            // 上游风控时服务端会直接回明确的「被风控」错误，这里原样提示。
            await openKuroPreview()
        } finally {
            kuroSyncing = false
        }
    }

    /** @desc 打开/更新预览弹窗：refresh=true 表示用户手动刷新（受 5 分钟限流） */
    async function openKuroPreview(refresh = false) {
        const res = await previewSubstatPlansFromKuro({ refresh })
        if (!res.preview) {
            addToast(`库街区同步失败：${res.error ?? '未知错误'}`, 'error')
            return
        }
        // 有数据但一个都没能落到方案上时，也要把确认弹窗打开：里面能看到每个角色被跳过的原因
        if (!res.ok) addToast(`库街区同步：${res.error ?? '没有可同步的角色'}`, 'error')
        kuroPreview = res.preview
        kuroPreviewFromCache = !!res.fromCache
        kuroPreviewFetchedAt = res.fetchedAt ?? 0
        kuroPreviewOpen = true
    }

    /** @desc 预览弹窗里的「刷新数据」：重新拉一次上游（5 分钟内只允许一次） */
    async function refreshKuroPreview() {
        if (kuroSyncing) return
        kuroSyncing = true
        try {
            await openKuroPreview(true)
        } catch (e) {
            addToast(`刷新失败：${e instanceof Error ? e.message : String(e)}`, 'error')
        } finally {
            kuroSyncing = false
        }
    }

    /** @desc 确认弹窗里点「写入」：按勾选角色落盘（同名方案覆盖），漂泊者等形态在弹窗里已指定 */
    async function confirmKuroSync(opts: { planName: string; picks: KuroPlanPick[] }) {
        if (!kuroPreview) return
        kuroSyncing = true
        const result = await applyKuroSync(kuroPreview, opts)
        kuroSyncing = false
        kuroPreviewOpen = false
        if (!result.ok) {
            addToast(`库街区同步失败：${result.error ?? '未知错误'}`, 'error')
            return
        }
        addToast(
            `已从库街区同步 ${result.synced} 个角色的声骸方案${result.skipped.length > 0 ? `，跳过 ${result.skipped.length} 个` : ''}`,
            'success'
        )
        if (result.unmatchedNames.length > 0) {
            addToast(`有未识别的词条名：${result.unmatchedNames.slice(0, 4).join('、')}`, 'error')
        }
        kuroPreview = null
    }

    /** @desc 进入编辑：标准卡带出当前标准方案，自定义卡带出该方案；新建卡以标准14词条为起点 */
    const startEdit = (key: string, name: string, standard: boolean, slots: EchoSlotConfig[]) => {
        editing = { key, name, standard, slots: cloneSlots(slots) }
    }

    const cancelEdit = () => {
        editing = null
    }

    /** @desc 新建自定义方案：可选以该角色标准14词条为起点，或从空白骨架（43311、无主副词条）开始 */
    const startNewPlan = (character: string, fromStandard: boolean) => {
        const standard = fromStandard ? standardSlotsFor(character) : null
        if (fromStandard && !standard) {
            addToast('角色数据还没加载完，请稍候再试', 'info')
            return
        }
        const count = getSubstatPlansFor(character).filter((p) => !p.standard).length
        const name = `方案${count + 1}`
        startEdit(`draft|${character}|${name}`, name, false, standard ?? buildBlankSlots())
    }

    /** @desc 保存编辑器草稿：标准14词条要求恰好 14 条副词条（数据层会再校验一次） */
    async function saveEditing(slots: EchoSlotConfig[]) {
        const target = editing
        if (!target || !selected) return
        saving = true
        const id = await saveSubstatPlan({
            character: selected,
            name: target.standard ? STANDARD_PLAN_NAME : target.name,
            standard: target.standard,
            slots
        })
        saving = false
        if (!id) {
            addToast(target.standard ? '保存失败：标准词条集需要恰好 14 条副词条' : '保存失败：方案结构非法', 'error')
            return
        }
        editing = null
        addToast(`已保存方案「${target.name}」`, 'success')
    }
</script>

<Modal
    {open}
    onclose={closeSubstatLibrary}
    backdropClose
    noScroll
    class="h-[84vh] w-[min(96vw,94rem)] {className}"
    style={mergedStyle}
>
    {#snippet title()}
        <span class="flex items-center gap-2">
            <Icon icon="mdi:clipboard-text-outline" class="size-4" style="color: var(--theme-accent-text);" />
            <span class="font-black tracking-tight">{isProjectMode ? '快速词条方案' : '词条集'}</span>
            <span
                class="rounded-(--radius-xs) px-2 py-0.5 text-sm tabular-nums"
                style="background: var(--theme-input-bg); color: var(--theme-muted-text);"
                >{selected ? planRowsFor(selected).length : characterCards.length}</span
            >
        </span>
    {/snippet}

    {#if isProjectMode}
        <div class="grid h-full min-h-0 grid-cols-1 gap-3 overflow-y-auto pr-1 md:grid-cols-3">
            {#each teamChars as character (character)}
                <section class="bento flex min-h-0 flex-col overflow-hidden p-0">
                    <div class="relative h-40 shrink-0 overflow-hidden">
                        {#if portraitOf(character)}
                            <CachedImage
                                src={portraitOf(character)}
                                alt=""
                                class="absolute inset-0 size-full object-cover"
                                style="object-position: 50% 18%;"
                            />
                        {/if}
                        <span
                            class="absolute inset-0"
                            style="background: linear-gradient(to top, var(--theme-card-bg) 4%, color-mix(in srgb, var(--theme-card-bg) 45%, transparent) 42%, transparent 76%);"
                        ></span>
                        <div class="absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 p-3">
                            <div class="min-w-0">
                                <div class="break-words text-base font-black text-(--theme-card-text)">{character}</div>
                                <div class="text-sm text-(--theme-modal-text)/55">
                                    {planRowsFor(character).length} 套方案
                                </div>
                            </div>
                            {#if elementIcons[characterCards.find((c) => c.name === character)?.element ?? '']}
                                <img
                                    src={elementIcons[characterCards.find((c) => c.name === character)?.element ?? '']}
                                    alt=""
                                    class="size-6 shrink-0 object-contain"
                                />
                            {/if}
                        </div>
                    </div>
                    <div class="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-2.5">
                        {#each planRowsFor(character) as row, rowIndex (row.key)}
                            <SubstatPlanCard
                                index={rowIndex}
                                name={row.name}
                                slots={row.slots}
                                standard={row.standard}
                                origin={row.origin}
                                expanded={isExpanded(row)}
                                onexpand={() => toggleExpand(row)}
                            >
                                {#snippet actions()}
                                    {#if isCurrentPlan(character, row.slots)}
                                        <span class="glass rounded-full px-2.5 py-1 text-sm">已是当前方案</span>
                                    {:else}
                                        <button
                                            type="button"
                                            onclick={() => applyPlan(character, row.slots, row.name)}
                                            class="rounded-full px-3 py-1.5 text-sm font-medium"
                                            style="background: var(--theme-accent-bg); color: var(--theme-accent-text-on-bg);"
                                        >
                                            一键套用
                                        </button>
                                    {/if}
                                {/snippet}
                            </SubstatPlanCard>
                        {/each}
                    </div>
                </section>
            {/each}
        </div>
    {:else if !selected}
        <!-- 一级：选角色 -->
        <div class="flex h-full min-h-0 flex-col gap-3">
            <div class="bento-flat flex flex-wrap items-center gap-2 p-2">
                <div class="glass flex min-w-56 flex-1 items-center gap-2 rounded-(--radius-sm) px-3 py-1.5">
                    <Icon icon="mdi:magnify" class="size-4 shrink-0" style="color: var(--theme-muted-text);" />
                    <input
                        bind:value={query}
                        placeholder="搜索角色…"
                        class="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-(--theme-modal-text)/35"
                        style="color: var(--theme-modal-text);"
                        aria-label="搜索角色"
                    />
                </div>
                {#if !isProjectMode}
                    <button
                        onclick={syncFromKuro}
                        disabled={kuroSyncing}
                        class="glass flex h-9 items-center gap-1.5 rounded-(--radius-sm) px-3 text-sm font-medium"
                        style="color: var(--theme-accent-text);"
                        title="登录库街区后，把账号下角色当前装配的声骸同步成自定义方案"
                    >
                        <Icon
                            icon={kuroSyncing ? 'mdi:loading' : 'mdi:account-sync-outline'}
                            class={kuroSyncing ? 'size-4 animate-spin' : 'size-4'}
                        />
                        库街区同步
                    </button>
                    <Button
                        variant="icon-text"
                        size="none"
                        bare
                        keepDisabled
                        onclick={syncFromShare}
                        disabled={syncing}
                        backgroundImage="var(--theme-accent-bg)"
                        textColor="var(--theme-accent-text-on-bg)"
                        class="h-9 gap-1 px-3 text-sm font-medium transition-all hover:brightness-125"
                        title="拉取工坊已入库的标准14词条"
                    >
                        <Icon
                            icon={syncing ? 'mdi:loading' : 'mdi:download'}
                            class={syncing ? 'size-4 animate-spin' : 'size-4'}
                        />
                        工坊同步
                    </Button>
                {/if}
            </div>

            <div class="theme-scrollbar min-h-0 flex-1 overflow-y-auto pr-1">
                {#if characterCards.length === 0}
                    <EmptyState size="md">没有匹配的角色</EmptyState>
                {:else}
                    <div class="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
                        {#each characterCards as card, index (card.name)}
                            <button
                                type="button"
                                onclick={() => {
                                    selected = card.name
                                    query = ''
                                }}
                                class="bento group relative h-48 overflow-hidden p-0 text-left"
                                style="--i: {index}"
                                title={card.name}
                                aria-label={card.name}
                            >
                                {#if portraitOf(card.name)}
                                    <CachedImage
                                        src={portraitOf(card.name)}
                                        alt=""
                                        class="absolute inset-0 size-full object-cover object-top transition-transform duration-300 group-hover:scale-105"
                                    />
                                {:else}
                                    <span class="absolute inset-0 flex items-center justify-center">
                                        <Icon
                                            icon="mdi:account-outline"
                                            class="size-16"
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
                                        <img src={elementIcons[card.element]} alt="" class="size-5 object-contain" />
                                    {/if}
                                    {#if hasStoredStandard(card.name)}
                                        <span
                                            class="glass rounded-(--radius-xs) px-1.5 py-0.5 text-sm"
                                            style="color: var(--theme-accent-text);">14</span
                                        >
                                    {/if}
                                </span>
                                <span class="absolute inset-x-0 bottom-0 flex flex-col gap-1 p-3">
                                    <span class="break-words text-base font-black leading-tight tracking-tight"
                                        >{card.name}</span
                                    >
                                    <span class="flex items-center gap-1.5 text-sm text-(--theme-modal-text)/55">
                                        <Icon icon="mdi:clipboard-text-outline" class="size-3.5" />
                                        <span class="tabular-nums">{planRowsFor(card.name).length}</span>
                                    </span>
                                </span>
                            </button>
                        {/each}
                    </div>
                {/if}
            </div>
        </div>
    {:else}
        <!-- 二级：该角色的词条方案（多行紧凑网格） -->
        <div class="flex h-full min-h-0 flex-col gap-3">
            <div class="bento-flat flex flex-wrap items-center gap-2 p-2">
                <button
                    type="button"
                    onclick={() => (selected = '')}
                    class="glass flex size-9 shrink-0 items-center justify-center rounded-(--radius-sm)"
                    style="color: var(--theme-card-text);"
                    title="返回角色"
                    aria-label="返回角色"
                >
                    <Icon icon="mdi:arrow-left" class="size-4" />
                </button>
                {#if portraitOf(selected)}
                    <CachedImage
                        src={portraitOf(selected)}
                        alt=""
                        class="size-10 shrink-0 rounded-(--radius-sm) object-cover object-top"
                    />
                {/if}
                <span class="one-line text-base font-black tracking-tight">{selected}</span>
                {#if selectedCharacter?.element && elementIcons[selectedCharacter.element]}
                    <img src={elementIcons[selectedCharacter.element]} alt="" class="size-5 object-contain" />
                {/if}
                <span class="flex-1"></span>
                {#if !isProjectMode}
                    <button
                        onclick={() => startNewPlan(selected, true)}
                        class="glass flex h-8 items-center gap-1 rounded-(--radius-sm) px-2.5 text-sm"
                        style="color: var(--theme-accent-text);"
                        title="以该角色的标准14词条为起点新建方案"
                    >
                        <Icon icon="mdi:star-four-points-outline" class="size-4" />
                        从14词条
                    </button>
                    <button
                        onclick={() => startNewPlan(selected, false)}
                        class="glass flex h-8 items-center gap-1 rounded-(--radius-sm) px-2.5 text-sm"
                        style="color: var(--theme-card-text);"
                        title="从空白骨架新建方案"
                    >
                        <Icon icon="mdi:plus" class="size-4" />
                        空白
                    </button>
                {/if}
            </div>

            <div class="theme-scrollbar min-h-0 flex-1 overflow-y-auto pr-1">
                <div class="grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-3">
                    {#each planRowsFor(selected) as row, rowIndex (row.key)}
                        <SubstatPlanCard
                            index={rowIndex}
                            name={row.name}
                            slots={row.slots}
                            standard={row.standard}
                            origin={row.origin}
                            expanded={isExpanded(row)}
                            onexpand={() => toggleExpand(row)}
                        >
                            {#snippet actions()}
                                {#if isProjectMode}
                                    {#if row.standard}
                                        {#if isCurrentPlan(selected, standardSlotsFor(selected) ?? [])}
                                            <span class="glass rounded-(--radius-xs) px-2.5 py-1 text-sm"
                                                >已是当前方案</span
                                            >
                                        {:else}
                                            <button
                                                onclick={() =>
                                                    applyPlan(
                                                        selected,
                                                        standardSlotsFor(selected) ?? [],
                                                        STANDARD_PLAN_NAME
                                                    )}
                                                disabled={teamIndexOf(selected) < 0}
                                                class="glass rounded-(--radius-xs) px-2.5 py-1 text-sm disabled:opacity-40"
                                                style="color: var(--theme-accent-text);">一键套用</button
                                            >
                                        {/if}
                                    {:else if row.plan}
                                        {#if isCurrentPlan(selected, row.plan.slots)}
                                            <span class="glass rounded-(--radius-xs) px-2.5 py-1 text-sm"
                                                >已是当前方案</span
                                            >
                                        {:else}
                                            <button
                                                onclick={() => applyPlan(selected, row.plan!.slots, row.plan!.name)}
                                                disabled={teamIndexOf(selected) < 0}
                                                class="glass rounded-(--radius-xs) px-2.5 py-1 text-sm disabled:opacity-40"
                                                style="color: var(--theme-accent-text);">套用</button
                                            >
                                        {/if}
                                    {/if}
                                {:else if renameId === row.key && row.plan}
                                    <input
                                        bind:value={renameText}
                                        class="h-8 min-w-0 flex-1 rounded-(--radius-xs) bg-transparent px-2 text-sm outline-none"
                                        style="color: var(--theme-modal-text); border: 1px solid var(--theme-divider-border);"
                                    />
                                    <button
                                        onclick={() => commitRename(row.plan!)}
                                        class="glass rounded-(--radius-xs) px-2.5 py-1 text-sm"
                                        style="color: var(--theme-accent-text);">确定</button
                                    >
                                    <button
                                        onclick={() => (renameId = null)}
                                        class="glass rounded-(--radius-xs) px-2.5 py-1 text-sm"
                                        style="color: var(--theme-modal-text)/45;">取消</button
                                    >
                                {:else if row.standard}
                                    <button
                                        onclick={async () => {
                                            await resetStandardPlan(selected)
                                            await ensureStandardPlan(selected)
                                            addToast('已重新向工坊请求该角色的标准词条', 'success')
                                        }}
                                        class="glass rounded-(--radius-xs) px-2.5 py-1 text-sm"
                                        style="color: var(--theme-accent-text);"
                                        title="重新向工坊请求该角色的标准词条">重新获取</button
                                    >
                                {:else if row.plan}
                                    <button
                                        onclick={() => startEdit(row.plan!.id, row.plan!.name, false, row.plan!.slots)}
                                        class="glass rounded-(--radius-xs) px-2.5 py-1 text-sm"
                                        style="color: var(--theme-accent-text);">修改</button
                                    >
                                    <button
                                        onclick={() => {
                                            renameId = row.plan!.id
                                            renameText = row.plan!.name
                                        }}
                                        class="glass rounded-(--radius-xs) px-2.5 py-1 text-sm"
                                        style="color: var(--theme-modal-text)/60;">重命名</button
                                    >
                                    <button
                                        onclick={() => removePlan(row.plan!)}
                                        class="glass rounded-(--radius-xs) px-2.5 py-1 text-sm"
                                        style="color: var(--theme-modal-text)/45;">删除</button
                                    >
                                {/if}
                            {/snippet}
                        </SubstatPlanCard>
                    {/each}
                </div>
                {#if planRowsFor(selected).length === 0}
                    <EmptyState size="md">正在加载角色数据…</EmptyState>
                {/if}
            </div>
        </div>
    {/if}
</Modal>

<!-- 方案编辑弹窗：三级，复用工程配置页的声骸编辑 UI -->
<SubstatPlanEditModal
    open={editing !== null}
    character={selected}
    name={editing?.name ?? ''}
    standard={editing?.standard ?? false}
    slots={editing?.slots ?? []}
    {saving}
    onsave={saveEditing}
    oncancel={cancelEdit}
/>

<!-- 库街区同步预览/确认弹窗：与列表弹窗同级、DOM 在后，因此叠在列表之上 -->
<KuroSyncPreviewModal
    open={kuroPreviewOpen}
    preview={kuroPreview}
    {characters}
    {icons}
    {portraits}
    {elementIcons}
    fromCache={kuroPreviewFromCache}
    fetchedAt={kuroPreviewFetchedAt}
    onrefresh={refreshKuroPreview}
    busy={kuroSyncing}
    onconfirm={confirmKuroSync}
    onclose={() => {
        kuroPreviewOpen = false
        kuroPreview = null
    }}
/>
