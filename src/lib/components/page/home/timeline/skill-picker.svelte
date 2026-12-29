<script lang="ts">
    import CachedImage from '$lib/components/ui/cached-image.svelte'
    import { tick } from 'svelte'
    import {
        getSkillPickerLoading,
        getSkillPickerCharacter,
        getSkillPickerGroups,
        getSkillPickerSelected,
        setSkillPickerSelected,
        getSkillPickerHitHits,
        setSkillPickerHitHits,
        getTeam,
        getTeamCharNames,
        getSkillPickerOrder,
        getCharIconMap,
        getCharElementMap,
        getCustomSkillHits,
        addCustomHit,
        removeCustomHit,
        duplicateCustomHit,
        updateCustomHit,
        switchSkillPickerTab,
        getLocked,
        getDamageConfigOpen,
        getDamageConfigTab,
        setDamageConfigTab,
        applyDamageConfig,
        closeDamageConfig,
        getNonDirectPickerEffects,
        updateNonDirectPickerEffect,
        getNonDirectPickerResponders,
        setNonDirectPickerResponders,
        getNonDirectPickerBurstLayers,
        setNonDirectPickerBurstLayers,
        getNonDirectPickerTuneTrigger,
        setNonDirectPickerTuneTrigger,
        getNonDirectPickerTriggerHits,
        updateNonDirectPickerTriggerHits,
        charHasResponseSkill,
        isSkillCacheReady,
        ensureSkillCache,
        elementColor
    } from '$lib/project/timeline.store.svelte'
    import { parseRatioHits } from '$lib/timeline/skill-segments'
    import { isResponseHit } from '$knowledge/rules/responses'
    import { customHitRatio } from '$lib/timeline/custom-hit'
    import {
        DAMAGE_TYPES,
        DAMAGE_TYPE_SHORT,
        ELEMENTS,
        PCT_UNITS,
        NON_DIRECT_CONFIGS,
        NON_DIRECT_ELEMENT,
        SKILL_TYPE_TUNE_BREAK
    } from '$knowledge/data/game-terms'
    import type { CustomHit } from '$lib/calc/timeline.types'
    import { addToast } from '$lib/data/toast.svelte'
    import QuickLookup from '$lib/components/page/home/quick-lookup/quick-lookup.svelte'
    import Icon from '@iconify/svelte'
    import Modal from '$lib/components/layout/modal.svelte'
    import Button from '$lib/components/ui/button.svelte'
    import Select from '$lib/components/ui/select.svelte'
    import Avatar from '$lib/components/ui/avatar.svelte'
    import Slider from '$lib/components/ui/slider.svelte'
    import SectionTitle from '$lib/components/ui/section-title.svelte'

    let showLookup = $state(false)
    let showCustomModal = $state(false)
    let customName = $state('')
    let customParts = $state<{ kind: 'flat' | 'pct'; value: string; unit: string }[]>([
        { kind: 'pct', value: '', unit: '攻击%' }
    ])
    let customElement = $state('物理')
    let customDamageTypes = $state<string[]>(['其它类型伤害'])
    let showUnitMenu = $state(false)
    let hasFlat = $state(false)
    let hasPct = $state(false)
    let customHitsCount = $state(1) /** @desc 正在编辑的自定义直伤 id；null = 新建（同一个弹窗复用两种模式） */
    let editingHitId = $state<string | null>(null)
    /** @desc 上区域选中的现有倍率（含自定义）唯一键；空 = 未选 */
    let pickedKey = $state('')
    /** @desc 下区域逐段选中集合（索引对应 segmentHits） */
    let segmentSelected = $state<Set<number>>(new Set())

    interface RatioOption {
        key: string
        name: string
        /** @desc 供 parseRatioHits 解析的倍率串 */
        ratio: string
        element: string
        custom: boolean
    }

    /** @desc 上区域可选倍率：当前角色的技能命中（含声骸、排除自定义/谐度/响应）+ 已有自定义直伤 */
    let ratioOptions = $derived.by<RatioOption[]>(() => {
        const out: RatioOption[] = []
        for (const group of getSkillPickerGroups()) {
            if (group.type === '自定义' || group.type === '谐度破坏') continue
            for (const hit of group.hits) {
                if (hit.name.includes('响应')) continue
                out.push({
                    key: `skill|${hit.name}`,
                    name: hit.name,
                    ratio: hit.ratio,
                    element: hit.element,
                    custom: false
                })
            }
        }
        for (const ch of existingCustomHits) {
            out.push({
                key: `custom|${ch.id}`,
                name: ch.name,
                ratio: customHitRatio(ch),
                element: ch.element,
                custom: true
            })
        }
        return out
    })
    let pickedOption = $derived(ratioOptions.find((o) => o.key === pickedKey) ?? null)
    let segmentHits = $derived(pickedOption ? parseRatioHits(pickedOption.ratio) : [])
    let selectedSegmentHits = $derived(segmentHits.filter((_, i) => segmentSelected.has(i)))
    let existingCustomHits = $derived(getCustomSkillHits()[getSkillPickerCharacter()] ?? [])

    /** @desc 选中一条现有倍率：切换来源并清空已选段 */
    function pickRatio(key: string) {
        pickedKey = key
        segmentSelected = new Set()
    }

    function toggleSegment(index: number) {
        const next = new Set(segmentSelected)
        if (next.has(index)) next.delete(index)
        else next.add(index)
        segmentSelected = next
    }

    /** @desc 取用所选段：逐段写入倍率成分，不合并、不折算段数 */
    function applySegments() {
        const option = pickedOption
        if (!option || selectedSegmentHits.length === 0) {
            addToast('请先选择倍率并勾选要取用的段', 'info')
            return
        }
        customName = option.name
        if (option.element) customElement = option.element
        customParts = selectedSegmentHits.map((segment) => ({
            kind: segment.kind === '%' ? 'pct' : 'flat',
            value: String(segment.value),
            unit: segment.unit || '攻击%'
        }))
        addToast(
            `已取用 ${selectedSegmentHits.length} 段，逐段写入 ${selectedSegmentHits.length} 个倍率成分`,
            'success'
        )
    }

    /** @desc 关闭新建/编辑弹窗；清掉编辑目标，下次打开默认是「新建」 */
    function closeCustomModal() {
        showCustomModal = false
        editingHitId = null
    }

    function openAddCustom() {
        editingHitId = null
        customName = ''
        customParts = [{ kind: 'pct', value: '', unit: '攻击%' }]
        customElement = '物理'
        customDamageTypes = ['其它类型伤害']
        pickedKey = ''
        segmentSelected = new Set()
        showCustomModal = true
    }

    /** @desc 复用新建弹窗编辑已有自定义直伤：回填字段后确认走 `updateCustomHit` */
    function openEditCustom(hit: CustomHit) {
        editingHitId = hit.id
        customName = hit.name
        // 固定值 / 百分比其中一个为 0 时也要保持该字段可编辑；两个都为 0 时都打开，
        // 避免编辑零值条目时因为「至少填写一个」的校验被挡住
        customParts = hit.parts?.length
            ? hit.parts.map((part) => ({
                  kind: part.kind,
                  value: String(part.value),
                  unit: part.unit ?? hit.pctUnit
              }))
            : [
                  ...(hit.flatValue > 0
                      ? [{ kind: 'flat' as const, value: String(hit.flatValue), unit: hit.pctUnit }]
                      : []),
                  ...(hit.pctValue > 0
                      ? [{ kind: 'pct' as const, value: String(hit.pctValue), unit: hit.pctUnit }]
                      : [])
              ]
        if (customParts.length === 0) customParts = [{ kind: 'pct', value: '', unit: hit.pctUnit }]
        customElement = hit.element
        customDamageTypes = hit.damageTypes?.length ? [...hit.damageTypes] : ['其它类型伤害']
        pickedKey = ''
        segmentSelected = new Set()
        showUnitMenu = false
        showCustomModal = true
    }

    function confirmCustom(charName: string) {
        const name = customName.trim()
        if (!name) {
            addToast('请输入直伤名称', 'info')
            return
        }
        if (!editingHitId && !customParts.some((part) => parseFloat(part.value) > 0)) {
            addToast('请添加至少一个倍率成分', 'info')
            return
        }
        if (customDamageTypes.length === 0) {
            addToast('请至少选择一种伤害类型', 'info')
            return
        }
        const parts = customParts
            .map((part) => ({
                kind: part.kind,
                value: parseFloat(part.value),
                unit: part.kind === 'pct' ? part.unit : undefined
            }))
            .filter((part) => Number.isFinite(part.value) && part.value > 0)
        if (parts.length === 0) {
            addToast('请添加至少一个有效倍率成分', 'info')
            return
        }
        const firstPct = parts.find((part) => part.kind === 'pct')
        const data = {
            name,
            flatValue: parts.filter((part) => part.kind === 'flat').reduce((sum, part) => sum + part.value, 0),
            pctValue: parts.filter((part) => part.kind === 'pct').reduce((sum, part) => sum + part.value, 0),
            pctUnit: firstPct?.unit ?? '攻击%',
            parts,
            element: customElement,
            damageTypes: [...customDamageTypes],
            hits: 1
        }
        if (editingHitId) {
            if (!updateCustomHit(charName, editingHitId, data)) {
                addToast('要编辑的自定义直伤已不存在', 'info')
                return
            }
            addToast('已更新自定义直伤', 'success')
            closeCustomModal()
            return
        }
        const hit: CustomHit = {
            id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            ...data
        }
        addCustomHit(charName, hit)
        // 新建后自动勾选并带上段数，省一次手动 ×N 输入
        const key = `${charName}|自定义|${hit.id}`
        const nextSelected = new Set(getSkillPickerSelected())
        nextSelected.add(key)
        setSkillPickerSelected(nextSelected)
        setSkillPickerHitHits({ ...getSkillPickerHitHits(), [key]: hit.hits ?? 1 })
        closeCustomModal()
    }

    function openAddCustomWithName(name: string) {
        openAddCustom()
        customName = name
    }

    function toggleSkillSelection(key: string) {
        const next = new Set(getSkillPickerSelected())
        if (next.has(key)) next.delete(key)
        else next.add(key)
        setSkillPickerSelected(next)
    }

    // ── 统一弹窗的「效应 / 处决 / 响应」页：逻辑从 non-direct-picker 内联，计算管线不变 ──
    const MAX_HITS = 99
    const NEUTRAL_TRACK = 'color-mix(in srgb, var(--theme-modal-text) 45%, transparent)'
    const ROW_CLASS = 'flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 px-2 py-1'
    const teamNames = $derived([...new Set(getTeamCharNames())])
    const skillsReady = $derived(isSkillCacheReady(teamNames))
    $effect(() => {
        if (teamNames.length > 0) void ensureSkillCache(teamNames)
    })
    const triggerConfigs = NON_DIRECT_CONFIGS.filter((c) => c.category === '处决' || c.category === '响应')
    const effectConfigs = NON_DIRECT_CONFIGS.filter((c) => c.category === '效应')
    const chosenOf = (name: string, category: string): string[] => {
        if (category === '处决') {
            const trigger = getNonDirectPickerTuneTrigger()
            return trigger ? [trigger] : []
        }
        return getNonDirectPickerResponders()[name] ?? []
    }
    const toggleTrigger = (name: string, category: string, char: string) => {
        if (category === '处决') {
            setNonDirectPickerTuneTrigger(getNonDirectPickerTuneTrigger() === char ? null : char)
            return
        }
        const list = getNonDirectPickerResponders()[name] ?? []
        const next = list.includes(char) ? list.filter((n) => n !== char) : [...list, char]
        setNonDirectPickerResponders({ ...getNonDirectPickerResponders(), [name]: next })
    }
    const effectValueOf = (name: string) => getNonDirectPickerEffects()[name] ?? { layers: 0, hits: 1 }
    const setHits = (name: string, hits: number) =>
        updateNonDirectPickerEffect(name, { hits: Math.min(MAX_HITS, Math.max(1, hits)) })

    /** @desc 胶囊 tab：三个角色 + 效应；切到角色 tab 时同步直伤选择器的角色 */
    const CAPSULE_TABS = $derived([...teamNames, '效应'])
    const activeTab = $derived(getDamageConfigTab())

    /** @desc 胶囊动画：测量当前 tab 的位置/宽度，驱动滑动指示器（同 ui/tabs.svelte 的弹簧过渡） */
    let capsuleRoot: HTMLDivElement | undefined = $state()
    let capsuleMetrics = $state({ left: 0, width: 0 })
    const measureCapsule = () => {
        const buttons = capsuleRoot?.querySelectorAll<HTMLButtonElement>('[role="tab"]')
        const active = buttons?.[Math.max(0, CAPSULE_TABS.indexOf(activeTab))]
        if (!active) return
        capsuleMetrics = { left: active.offsetLeft, width: active.offsetWidth }
    }
    $effect(() => {
        // 依赖 tab 数量与当前选中项；DOM 更新后再量
        CAPSULE_TABS.length
        activeTab
        void tick().then(measureCapsule)
    })
    $effect(() => {
        if (!capsuleRoot) return
        const observer = new ResizeObserver(measureCapsule)
        observer.observe(capsuleRoot)
        return () => observer.disconnect()
    })

    function switchCapsule(tab: string) {
        setDamageConfigTab(tab)
        if (tab !== '效应') switchSkillPickerTab(tab)
    }
    // ── 处决 / 响应：改成与直伤同款的卡片交互（点击选中 + ×N 段数），计算仍走 nonDirectEntries ──
    // 注：activeTab 已在上方胶囊动画区定义（PR #33 调整后的位置），此处不再重复声明
    const responseConfigs = $derived(triggerConfigs.filter((c) => c.category === '响应'))
    /** @desc 当前角色 tab 下可绑定的响应配置（该角色拥有该响应技能；缓存未就绪时不隐藏以免闪断） */
    const availableResponses = $derived(
        responseConfigs.filter((c) => !skillsReady || charHasResponseSkill(activeTab, c.name))
    )
    const triggerHitsOf = (name: string) => getNonDirectPickerTriggerHits(name)
    const setTriggerHits = (name: string, hits: number) =>
        updateNonDirectPickerTriggerHits(name, Math.min(MAX_HITS, Math.max(1, hits)))
    const isTriggerSelected = (name: string, category: string): boolean => chosenOf(name, category).includes(activeTab)

    /** @desc 命中行是否属于任一偏谐响应（震谐/骇破/恒谐） */
    const isAnyResponseHit = (hitName: string): boolean => responseConfigs.some((c) => isResponseHit(hitName, c.name))

    /** @desc 普通技能分组：排除谐度破坏（改为独立栏目单卡片）与响应命中（改为响应卡片区） */
    const normalGroups = $derived(
        getSkillPickerGroups()
            .filter((g) => g.type !== SKILL_TYPE_TUNE_BREAK)
            .map((g) => ({ ...g, hits: g.hits.filter((h) => !isAnyResponseHit(h.name)) }))
            .filter((g) => g.hits.length > 0)
    )
</script>

<!-- escapable={false}：Esc 由宿主（timeline.svelte 的 window 监听）处理为「保存并关闭」，
     外壳若自行 onclose 会先清空 blockId，使 applySkillHits() 直接 return -->
<Modal
    open={getDamageConfigOpen()}
    onclose={closeDamageConfig}
    backdropClose
    layer="nested"
    escapable={false}
    blockPageShortcuts
    class="w-full max-w-xl"
>
    {#snippet title()}
        <Icon icon="mdi:sword-cross" class="size-4 shrink-0" style="color: var(--theme-accent-text);" />
        <span class="font-black tracking-tight">伤害配置</span>
    {/snippet}

    <!-- 角色 / 效应胶囊 tab：与 app 顶部工具栏同款（外框胶囊 + 滑动指示器动画），独立成行避免边框被标题栏裁切 -->
    <div
        bind:this={capsuleRoot}
        role="tablist"
        class="relative mb-3 flex w-full items-center gap-1 overflow-x-auto rounded-full border border-(--theme-card-border) bg-(--theme-input-bg) p-1 hide-scrollbar"
    >
        {#if CAPSULE_TABS.length > 0}
            <span
                aria-hidden="true"
                class="pointer-events-none absolute top-1 bottom-1 left-0 rounded-full transition-[transform,width,background-color] duration-(--motion-tab) ease-(--ease-spring) motion-reduce:transition-none"
                style="width: {capsuleMetrics.width}px; transform: translateX({capsuleMetrics.left}px); background: var(--theme-accent-bg);"
            ></span>
        {/if}
        {#each CAPSULE_TABS as tab (tab)}
            {@const active = activeTab === tab}
            {@const isEffect = tab === '效应'}
            <button
                type="button"
                role="tab"
                aria-selected={active}
                class="relative z-1 flex h-8 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-sm transition-colors duration-(--motion-fast) ease-(--ease-out) motion-reduce:transition-none {active
                    ? 'font-medium text-(--theme-accent-text-on-bg)'
                    : 'text-(--theme-modal-text)/55 hover:text-(--theme-modal-text)'}"
                onclick={() => switchCapsule(tab)}
                title={tab}
            >
                {#if isEffect}
                    <Icon icon="mdi:flare" class="size-4 shrink-0" />
                    <span class="one-line">效应</span>
                {:else if getCharIconMap()[tab]}
                    <CachedImage
                        src={getCharIconMap()[tab]}
                        alt={tab}
                        draggable="false"
                        fallback="/icons/placeholder-character.svg"
                        class="size-6 shrink-0 rounded-full object-cover object-top"
                    />
                    <span class="one-line">{tab}</span>
                {:else}
                    <span class="one-line">{tab}</span>
                {/if}
            </button>
        {/each}
    </div>

    {#if activeTab === '效应'}
        <!-- 效应结算：原「配置非直伤」弹窗的效应部分，计算管线不变 -->
        <div class="flex flex-col gap-3">
            <section class="bento p-3" style="--i: 1">
                <SectionTitle>效应结算</SectionTitle>
                <div class="flex flex-col gap-1">
                    {#each effectConfigs as cfg (cfg.name)}
                        {@const value = effectValueOf(cfg.name)}
                        {@const element = NON_DIRECT_ELEMENT[cfg.name]}
                        {@const accent = element ? `var(--theme-element-${element})` : 'var(--theme-accent-bg)'}
                        {@const active = value.layers > 0}
                        <div
                            class={ROW_CLASS}
                            data-sf="widget"
                            data-sf-flat
                            style={active
                                ? `background: color-mix(in srgb, ${accent} 14%, var(--sf-mix, transparent));`
                                : '--sf-base: var(--theme-input-bg);'}
                        >
                            <span
                                class="w-20 shrink-0 truncate text-xs font-black tracking-tight {active
                                    ? 'text-(--theme-modal-text)'
                                    : 'text-(--theme-modal-text)/45'}">{cfg.name}</span
                            >
                            <Slider
                                class="min-w-0 flex-1"
                                inline
                                thumbBadge
                                label={cfg.name}
                                value={value.layers}
                                min={0}
                                max={cfg.max}
                                valueText="{value.layers}/{cfg.max}"
                                color={active ? accent : NEUTRAL_TRACK}
                                oninput={(v) => updateNonDirectPickerEffect(cfg.name, { layers: v })}
                            />
                            {#if active}
                                <span class="flex shrink-0 items-center gap-1">
                                    <span class="text-xs text-(--theme-modal-text)/40">段数</span>
                                    <Button
                                        variant="icon"
                                        size="none"
                                        pad="p-0.5"
                                        bare
                                        class="text-xs text-(--theme-modal-text)/50 hover:text-(--theme-modal-text)"
                                        icon="mdi:minus"
                                        aria-label="减少段数"
                                        onclick={() => setHits(cfg.name, value.hits - 1)}
                                    />
                                    <span class="w-4 text-center text-xs tabular-nums text-(--theme-modal-text)"
                                        >{value.hits}</span
                                    >
                                    <Button
                                        variant="icon"
                                        size="none"
                                        pad="p-0.5"
                                        bare
                                        class="text-xs text-(--theme-modal-text)/50 hover:text-(--theme-modal-text)"
                                        icon="mdi:plus"
                                        aria-label="增加段数"
                                        onclick={() => setHits(cfg.name, value.hits + 1)}
                                    />
                                </span>
                            {/if}
                        </div>
                        {#if cfg.name === '电磁效应' && active}
                            {@const burstLayers = getNonDirectPickerBurstLayers()['burst'] ?? 0}
                            <div
                                class="ml-6 {ROW_CLASS}"
                                style="--sf-base: var(--theme-input-bg);"
                                data-sf="widget"
                                data-sf-flat
                            >
                                <span
                                    class="w-16 shrink-0 truncate text-xs font-black tracking-tight text-(--theme-modal-text)/70"
                                    >电磁爆发</span
                                >
                                <Slider
                                    class="min-w-0 flex-1"
                                    inline
                                    thumbBadge
                                    label="电磁爆发"
                                    value={burstLayers}
                                    min={0}
                                    max={cfg.max}
                                    valueText="{burstLayers}/{cfg.max}"
                                    color={accent}
                                    oninput={(v) => setNonDirectPickerBurstLayers({ burst: v })}
                                />
                            </div>
                        {/if}
                    {/each}
                </div>
            </section>
        </div>
    {:else if getSkillPickerLoading()}
        <div class="flex items-center justify-center py-8">
            <span class="text-xs text-(--theme-modal-text)/50">加载中…</span>
        </div>
    {:else if normalGroups.length === 0 && availableResponses.length === 0}
        <div class="flex items-center justify-center py-8">
            <span class="text-xs text-(--theme-modal-text)/50">无可用倍率数据</span>
        </div>
    {:else}
        <div class="space-y-1">
            {#each normalGroups as group, gi (gi)}
                <div
                    class="flex items-center gap-1.5 px-2 pt-2 pb-1 text-xs font-black tracking-tight text-(--theme-modal-text)/50"
                >
                    <Icon
                        icon="mdi:format-list-bulleted"
                        class="size-4 shrink-0"
                        style="color: var(--theme-accent-text);"
                    />
                    <span>
                        {group.type} ({group.hits.length})
                    </span>
                    {#if group.type === '自定义'}
                        <button
                            onclick={() => openAddCustom()}
                            class="ml-auto flex items-center gap-0.5 text-xs text-(--theme-accent-text) transition-colors hover:brightness-110"
                        >
                            <Icon icon="mdi:plus" class="size-3" /> 添加
                        </button>
                    {/if}
                </div>
                <div class="grid grid-cols-1 items-start gap-1.5 md:grid-cols-2 lg:grid-cols-3">
                    {#each group.hits as hit, hii (hii)}
                        {@const key = getSkillPickerCharacter() + '|' + group.type + '|' + hit.name}
                        {@const order = getSkillPickerSelected().has(key) ? getSkillPickerOrder().indexOf(key) + 1 : 0}
                        {@const slot = getTeam().find((s) => s.character === getSkillPickerCharacter())}
                        {@const echoName = slot?.echoes?.[0]?.name}
                        {@const isResponseHit = hit.name.includes('响应')}
                        {@const damageLabel = hit.damageTypes?.length ? hit.damageTypes.join(' / ') : group.type}
                        {@const displayName =
                            group.type === '声骸技能' && echoName
                                ? echoName + '·' + hit.name
                                : group.type === '自定义'
                                  ? ((getCustomSkillHits()[getSkillPickerCharacter()] ?? []).find(
                                        (c) => c.id === hit.name
                                    )?.name ?? hit.name)
                                  : hit.name}
                        {@const customHit =
                            group.type === '自定义'
                                ? (getCustomSkillHits()[getSkillPickerCharacter()] ?? []).find((c) => c.id === hit.name)
                                : undefined}
                        <!-- svelte-ignore a11y_click_events_have_key_events -->
                        <!-- svelte-ignore a11y_no_static_element_interactions -->
                        <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
                        <div
                            tabindex={group.type === '谐度破坏' || isResponseHit ? -1 : 0}
                            class={[
                                'relative flex min-h-20 flex-col gap-1.5 rounded-xl border bg-(--theme-card-bg) px-4 py-2.5 text-xs shadow-sm transition-colors',
                                group.type === '谐度破坏' || isResponseHit
                                    ? 'border-(--theme-divider-border) opacity-40 cursor-not-allowed select-none text-(--theme-modal-text)/60'
                                    : getSkillPickerSelected().has(key)
                                      ? 'border-(--theme-accent-bg) bg-(--theme-accent-bg)/12 text-(--theme-modal-text)'
                                      : 'border-(--theme-divider-border) text-(--theme-modal-text)/60 hover:bg-(--theme-modal-text)/5',
                                group.type !== '谐度破坏' && !isResponseHit
                                    ? 'focus-visible:outline-none focus-visible:bg-(--theme-modal-text)/5 focus-visible:ring-1 focus-visible:ring-(--theme-accent-bg)'
                                    : ''
                            ].join(' ')}
                            onclick={() => {
                                if (group.type === '谐度破坏' || isResponseHit) return
                                toggleSkillSelection(key)
                            }}
                            onkeydown={(e) => {
                                if (group.type === '谐度破坏' || isResponseHit) return
                                // 段数输入框的 Enter 由输入框自身处理，不触发选中切换
                                if (e.target !== e.currentTarget) return
                                if (e.key !== 'Enter' && e.key !== ' ') return
                                e.preventDefault()
                                toggleSkillSelection(key)
                            }}
                        >
                            <div class="flex min-w-0 flex-wrap items-center gap-1.5 pr-8">
                                <span
                                    class="min-w-0 break-words text-sm font-semibold text-(--theme-modal-text)"
                                    title={displayName}
                                >
                                    {displayName}
                                </span>
                                <span
                                    class="rounded-full px-2 py-0.5 text-xs"
                                    style="background: color-mix(in srgb, var(--theme-accent-bg) 10%, transparent); color: var(--theme-modal-text)/60;"
                                >
                                    {damageLabel || '未标注类型'}
                                </span>
                                {#if hit.element}
                                    <span
                                        class="rounded-full px-2 py-0.5 text-xs"
                                        style="background: color-mix(in srgb, var(--theme-element-{hit.element}) 14%, transparent); color: var(--theme-element-{hit.element});"
                                    >
                                        {hit.element}
                                    </span>
                                {/if}
                            </div>
                            <div class="text-xs text-(--theme-modal-text)/45">{hit.ratio}</div>
                            <div class="mt-1 flex flex-wrap items-center justify-end gap-2">
                                {#if getSkillPickerSelected().has(key) && group.type !== '谐度破坏' && !isResponseHit}
                                    <span class="flex items-center gap-1" onclick={(e) => e.stopPropagation()}>
                                        <span class="text-xs text-(--theme-modal-text)/50">×</span>
                                        <input
                                            type="number"
                                            min="0"
                                            value={getSkillPickerHitHits()[key] ?? customHit?.hits ?? 1}
                                            oninput={(e) => {
                                                const v = parseInt((e.target as HTMLInputElement).value)
                                                setSkillPickerHitHits({
                                                    ...getSkillPickerHitHits(),
                                                    [key]: Math.max(0, isNaN(v) ? 1 : v)
                                                })
                                            }}
                                            class="h-7 w-10 rounded-lg border bg-(--theme-modal-bg)/60 text-center text-xs tabular-nums text-(--theme-modal-text) outline-none"
                                            style="border-color: var(--theme-divider-border);"
                                        />
                                    </span>
                                {/if}
                                {#if group.type === '自定义'}
                                    <div
                                        class="flex items-center gap-0.5 rounded-lg border border-(--theme-divider-border) bg-(--theme-input-bg) p-0.5"
                                    >
                                        <button
                                            onclick={(e) => {
                                                e.stopPropagation()
                                                if (customHit) openEditCustom(customHit)
                                            }}
                                            class="flex size-6 items-center justify-center rounded-md text-(--theme-modal-text)/45 transition-colors hover:bg-(--theme-card-bg) hover:text-(--theme-accent-text)"
                                            title="编辑这条自定义直伤"
                                            ><Icon icon="mdi:pencil" class="size-3.5" /></button
                                        >
                                        <button
                                            onclick={(e) => {
                                                e.stopPropagation()
                                                const id = duplicateCustomHit(getSkillPickerCharacter(), hit.name)
                                                if (id) addToast('已复制该自定义直伤', 'success')
                                            }}
                                            class="flex size-6 items-center justify-center rounded-md text-(--theme-modal-text)/45 transition-colors hover:bg-(--theme-card-bg) hover:text-(--theme-accent-text)"
                                            title="复制这条倍率"
                                            ><Icon icon="mdi:content-copy" class="size-3.5" /></button
                                        >
                                        <button
                                            onclick={(e) => {
                                                e.stopPropagation()
                                                removeCustomHit(getSkillPickerCharacter(), hit.name)
                                            }}
                                            class="flex size-6 items-center justify-center rounded-md text-(--theme-modal-text)/45 transition-colors hover:bg-(--theme-danger-bg) hover:text-(--theme-danger-text)"
                                            title="删除这条自定义直伤"
                                            ><Icon icon="mdi:close" class="size-3.5" /></button
                                        >
                                    </div>
                                {/if}
                            </div>
                            <div
                                class="absolute right-2 top-2 flex size-6 items-center justify-center rounded-full border text-xs font-bold {order >
                                    0 &&
                                group.type !== '谐度破坏' &&
                                !isResponseHit
                                    ? 'border-transparent bg-(--theme-accent-bg) text-(--theme-accent-text-on-bg)'
                                    : 'border-(--theme-divider-border) text-(--theme-modal-text)/35'}"
                            >
                                {#if order > 0 && group.type !== '谐度破坏' && !isResponseHit}{order}{/if}
                            </div>
                        </div>
                    {/each}
                </div>
            {/each}
        </div>

        <!-- 谐度破坏：独立栏目 + 单卡片，像普通伤害一样点击选中并设段数（写入 nonDirectEntries·处决，计算口径不变） -->
        <section class="bento mt-3 p-3">
            <div
                class="mb-1 flex items-center gap-1.5 px-2 text-xs font-black tracking-tight text-(--theme-modal-text)/50"
            >
                <Icon
                    icon="mdi:format-list-bulleted"
                    class="size-4 shrink-0"
                    style="color: var(--theme-accent-text);"
                />
                <span>谐度破坏 (1)</span>
            </div>
            <div class="grid grid-cols-1 items-start gap-1.5 md:grid-cols-2 lg:grid-cols-3">
                <!-- svelte-ignore a11y_click_events_have_key_events -->
                <!-- svelte-ignore a11y_no_static_element_interactions -->
                <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
                <div
                    tabindex="0"
                    role="button"
                    class={[
                        'relative flex min-h-20 flex-col gap-1.5 rounded-xl border bg-(--theme-card-bg) px-4 py-2.5 text-xs shadow-sm transition-colors',
                        isTriggerSelected(SKILL_TYPE_TUNE_BREAK, '处决')
                            ? 'border-(--theme-accent-bg) bg-(--theme-accent-bg)/12 text-(--theme-modal-text)'
                            : 'border-(--theme-divider-border) text-(--theme-modal-text)/60 hover:bg-(--theme-modal-text)/5',
                        'cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-(--theme-accent-bg)'
                    ].join(' ')}
                    title={isTriggerSelected(SKILL_TYPE_TUNE_BREAK, '处决')
                        ? `点击取消 ${activeTab} 的谐度破坏绑定`
                        : `点击绑定 ${activeTab} 触发谐度破坏`}
                    onclick={() => toggleTrigger(SKILL_TYPE_TUNE_BREAK, '处决', activeTab)}
                    onkeydown={(e) => {
                        if (e.target !== e.currentTarget) return
                        if (e.key !== 'Enter' && e.key !== ' ') return
                        e.preventDefault()
                        toggleTrigger(SKILL_TYPE_TUNE_BREAK, '处决', activeTab)
                    }}
                >
                    <div class="flex min-w-0 flex-wrap items-center gap-1.5 pr-8">
                        <Avatar
                            src={getCharIconMap()[activeTab]}
                            alt={activeTab}
                            size="xs"
                            class={isTriggerSelected(SKILL_TYPE_TUNE_BREAK, '处决') ? '' : 'opacity-50'}
                        />
                        <span class="min-w-0 break-words text-sm font-semibold text-(--theme-modal-text)">谐度破坏</span
                        >
                        <span
                            class="rounded-full px-2 py-0.5 text-xs tabular-nums"
                            style="background: color-mix(in srgb, var(--theme-accent-bg) 12%, transparent); color: var(--theme-accent-text);"
                            >1600% 伤害倍率</span
                        >
                    </div>
                    <div class="text-xs text-(--theme-modal-text)/45">偏谐系数 · 物理</div>
                    <div class="mt-1 flex flex-wrap items-center justify-end gap-2">
                        {#if isTriggerSelected(SKILL_TYPE_TUNE_BREAK, '处决')}
                            <span class="flex items-center gap-1" onclick={(e) => e.stopPropagation()}>
                                <span class="text-xs text-(--theme-modal-text)/50">×</span>
                                <input
                                    type="number"
                                    min="1"
                                    max={MAX_HITS}
                                    value={triggerHitsOf(SKILL_TYPE_TUNE_BREAK)}
                                    oninput={(e) => {
                                        const v = parseInt((e.target as HTMLInputElement).value)
                                        setTriggerHits(SKILL_TYPE_TUNE_BREAK, isNaN(v) ? 1 : v)
                                    }}
                                    class="h-7 w-10 rounded-lg border bg-(--theme-modal-bg)/60 text-center text-xs tabular-nums text-(--theme-modal-text) outline-none"
                                    style="border-color: var(--theme-divider-border);"
                                />
                            </span>
                        {/if}
                    </div>
                    <div
                        class="absolute right-2 top-2 flex size-6 items-center justify-center rounded-full border text-xs font-bold {isTriggerSelected(
                            SKILL_TYPE_TUNE_BREAK,
                            '处决'
                        )
                            ? 'border-transparent bg-(--theme-accent-bg) text-(--theme-accent-text-on-bg)'
                            : 'border-(--theme-divider-border) text-(--theme-modal-text)/35'}"
                    >
                        {#if isTriggerSelected(SKILL_TYPE_TUNE_BREAK, '处决')}<Icon
                                icon="mdi:check"
                                class="size-3.5"
                            />{/if}
                    </div>
                </div>
            </div>
        </section>

        <!-- 响应：可点击卡片，像普通伤害一样选中并设段数（写入 nonDirectEntries·响应，计算口径不变） -->
        {#if availableResponses.length > 0}
            <section class="bento mt-3 p-3">
                <div
                    class="mb-1 flex items-center gap-1.5 px-2 text-xs font-black tracking-tight text-(--theme-modal-text)/50"
                >
                    <Icon
                        icon="mdi:format-list-bulleted"
                        class="size-4 shrink-0"
                        style="color: var(--theme-accent-text);"
                    />
                    <span>响应 ({availableResponses.length})</span>
                </div>
                <div class="grid grid-cols-1 items-start gap-1.5 md:grid-cols-2 lg:grid-cols-3">
                    {#each availableResponses as cfg (cfg.name)}
                        {@const respSelected = chosenOf(cfg.name, '响应').includes(activeTab)}
                        {@const el = NON_DIRECT_ELEMENT[cfg.name] ?? getCharElementMap()[activeTab] ?? '偏谐系数'}
                        <!-- svelte-ignore a11y_click_events_have_key_events -->
                        <!-- svelte-ignore a11y_no_static_element_interactions -->
                        <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
                        <div
                            tabindex="0"
                            role="button"
                            class={[
                                'relative flex min-h-20 flex-col gap-1.5 rounded-xl border bg-(--theme-card-bg) px-4 py-2.5 text-xs shadow-sm transition-colors',
                                respSelected
                                    ? 'border-(--theme-accent-bg) bg-(--theme-accent-bg)/12 text-(--theme-modal-text)'
                                    : 'border-(--theme-divider-border) text-(--theme-modal-text)/60 hover:bg-(--theme-modal-text)/5',
                                'cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-(--theme-accent-bg)'
                            ].join(' ')}
                            title={respSelected
                                ? `点击取消 ${activeTab} 的${cfg.name}绑定`
                                : `点击绑定 ${activeTab} 触发${cfg.name}`}
                            onclick={() => toggleTrigger(cfg.name, '响应', activeTab)}
                            onkeydown={(e) => {
                                if (e.target !== e.currentTarget) return
                                if (e.key !== 'Enter' && e.key !== ' ') return
                                e.preventDefault()
                                toggleTrigger(cfg.name, '响应', activeTab)
                            }}
                        >
                            <div class="flex min-w-0 flex-wrap items-center gap-1.5 pr-8">
                                <Avatar
                                    src={getCharIconMap()[activeTab]}
                                    alt={activeTab}
                                    size="xs"
                                    class={respSelected ? '' : 'opacity-50'}
                                />
                                <span class="min-w-0 break-words text-sm font-semibold text-(--theme-modal-text)"
                                    >{cfg.name}</span
                                >
                            </div>
                            <div class="text-xs text-(--theme-modal-text)/45">偏谐系数 · {el}</div>
                            <div class="mt-1 flex flex-wrap items-center justify-end gap-2">
                                {#if respSelected}
                                    <span class="flex items-center gap-1" onclick={(e) => e.stopPropagation()}>
                                        <span class="text-xs text-(--theme-modal-text)/50">×</span>
                                        <input
                                            type="number"
                                            min="1"
                                            max={MAX_HITS}
                                            value={triggerHitsOf(cfg.name)}
                                            oninput={(e) => {
                                                const v = parseInt((e.target as HTMLInputElement).value)
                                                setTriggerHits(cfg.name, isNaN(v) ? 1 : v)
                                            }}
                                            class="h-7 w-10 rounded-lg border bg-(--theme-modal-bg)/60 text-center text-xs tabular-nums text-(--theme-modal-text) outline-none"
                                            style="border-color: var(--theme-divider-border);"
                                        />
                                    </span>
                                {/if}
                            </div>
                            <div
                                class="absolute right-2 top-2 flex size-6 items-center justify-center rounded-full border text-xs font-bold {respSelected
                                    ? 'border-transparent bg-(--theme-accent-bg) text-(--theme-accent-text-on-bg)'
                                    : 'border-(--theme-divider-border) text-(--theme-modal-text)/35'}"
                            >
                                {#if respSelected}<Icon icon="mdi:check" class="size-3.5" />{/if}
                            </div>
                        </div>
                    {/each}
                </div>
            </section>
        {/if}
    {/if}
    {#snippet footer()}
        <div class="mt-4 flex items-center justify-between gap-2">
            <div class="flex items-center gap-1">
                {#if activeTab !== '效应'}
                    <button
                        class="flex items-center gap-1 rounded-sm px-2 py-1 text-xs text-(--theme-accent-text) transition-colors hover:bg-(--theme-modal-text)/5"
                        onclick={() => openAddCustom()}
                    >
                        <Icon icon="mdi:plus-circle-outline" class="size-3.5" />
                        添加自定义直伤
                    </button>
                    <button
                        onclick={() => (showLookup = true)}
                        class="flex items-center gap-1 rounded-sm px-2 py-1 text-xs text-(--theme-accent-text) transition-colors hover:bg-(--theme-modal-text)/5"
                    >
                        <Icon icon="mdi:magnify" class="size-3.5" />
                        速查
                    </button>
                {/if}
            </div>
            <div class="flex items-center gap-2">
                <Button
                    variant="text"
                    compact
                    bare
                    backgroundImage="var(--theme-accent-bg)"
                    textColor="var(--theme-accent-text-on-bg)"
                    class="transition-colors"
                    onclick={applyDamageConfig}>确认</Button
                >
            </div>
        </div>
    {/snippet}
</Modal>

<!-- Custom Hit Add Modal -->
<Modal open={showCustomModal} onclose={closeCustomModal} layer="deep" class="w-[min(92vw,72rem)]">
    {#snippet title()}
        <Icon
            icon={editingHitId ? 'mdi:pencil' : 'mdi:plus-circle-outline'}
            class="size-6 shrink-0"
            style="color: var(--theme-accent-text);"
        />
        <span class="text-xl font-semibold">{editingHitId ? '编辑自定义直伤' : '自定义直伤'}</span>
    {/snippet}

    <!-- 左半：现有倍率 / 伤害段，各自独立卡片 -->
    <div class="flex gap-4">
        <div class="flex h-[30rem] w-[25rem] shrink-0 flex-col gap-3">
            <div
                class="flex min-h-0 flex-[1.15] flex-col rounded-2xl border border-(--theme-divider-border) bg-(--theme-card-bg)/55 p-3"
            >
                <div class="mb-2 flex shrink-0 items-center justify-between gap-2">
                    <span class="flex items-center gap-1.5 text-sm font-semibold text-(--theme-modal-text)">
                        <Icon
                            icon="mdi:format-list-bulleted"
                            class="size-4 shrink-0"
                            style="color: var(--theme-accent-text);"
                        />
                        从现有倍率选取
                    </span>
                    <span class="text-sm text-(--theme-modal-text)/45">{ratioOptions.length} 条</span>
                </div>
                <div class="theme-scrollbar -mr-1 min-h-0 flex-1 space-y-1 overflow-y-auto pr-1">
                    {#each ratioOptions as option (option.key)}
                        <button
                            onclick={() => pickRatio(option.key)}
                            class={[
                                'flex w-full items-center gap-2 rounded-xl border bg-(--theme-card-bg) px-2.5 py-2 text-left text-sm transition-colors',
                                pickedKey === option.key
                                    ? 'border-(--theme-accent-bg) text-(--theme-modal-text)'
                                    : 'border-(--theme-divider-border) text-(--theme-modal-text)/70 hover:bg-(--theme-modal-text)/5'
                            ].join(' ')}
                            style={pickedKey === option.key
                                ? 'background: color-mix(in srgb, var(--theme-accent-bg) 12%, transparent);'
                                : ''}
                            title={`${option.name}：${option.ratio || '无倍率数据'}`}
                        >
                            <span
                                class="size-2.5 shrink-0 rounded-full"
                                style="background: var(--theme-element-{option.element});"
                            ></span>
                            <span class="min-w-0 flex-1 truncate">{option.name}</span>
                            {#if option.custom}
                                <span
                                    class="shrink-0 rounded-full bg-(--theme-input-bg) px-2 py-0.5 text-sm text-(--theme-modal-text)/45"
                                    >自定义</span
                                >
                            {/if}
                            <span class="shrink-0 tabular-nums text-(--theme-modal-text)/45">{option.ratio || '—'}</span
                            >
                        </button>
                    {/each}
                    {#if ratioOptions.length === 0}
                        <div
                            class="rounded-xl border border-dashed px-3 py-4 text-center text-sm text-(--theme-modal-text)/40"
                            style="border-color: var(--theme-divider-border);"
                        >
                            暂无可选取的倍率数据
                        </div>
                    {/if}
                </div>
            </div>

            <div
                class="flex min-h-0 flex-1 flex-col rounded-2xl border border-(--theme-divider-border) bg-(--theme-card-bg)/55 p-3"
            >
                <div class="mb-2 flex shrink-0 items-center justify-between gap-2">
                    <span class="flex items-center gap-1.5 text-sm font-semibold text-(--theme-modal-text)">
                        <Icon
                            icon="mdi:format-list-numbered"
                            class="size-4 shrink-0"
                            style="color: var(--theme-accent-text);"
                        />
                        伤害段
                    </span>
                    <span class="text-sm text-(--theme-modal-text)/45">
                        {#if pickedOption}{pickedOption.name} · {segmentHits.length} 段{:else}请先选倍率{/if}
                    </span>
                </div>
                <div class="theme-scrollbar -mr-1 min-h-0 flex-1 overflow-y-auto pr-1">
                    {#if pickedOption && segmentHits.length > 0}
                        <div class="flex flex-wrap gap-1.5">
                            {#each segmentHits as segment, i (i)}
                                <button
                                    onclick={() => toggleSegment(i)}
                                    class={[
                                        'rounded-full border px-2.5 py-1 text-sm tabular-nums transition-colors',
                                        segmentSelected.has(i)
                                            ? 'border-(--theme-accent-bg) bg-(--theme-accent-bg)/12 text-(--theme-accent-text)'
                                            : 'border-(--theme-divider-border) bg-(--theme-input-bg) text-(--theme-modal-text)/55 hover:text-(--theme-modal-text)'
                                    ].join(' ')}
                                    title={`第 ${i + 1} 段：${segment.value}${segment.kind === '%' ? '%' : ''}`}
                                >
                                    {segment.value}{segment.kind === '%' ? '%' : ''}
                                    <span class="ml-0.5 opacity-50">#{i + 1}</span>
                                </button>
                            {/each}
                        </div>
                    {:else if pickedOption}
                        <div class="py-2 text-sm text-(--theme-modal-text)/40">该倍率没有可拆分的分段</div>
                    {:else}
                        <div class="py-2 text-sm text-(--theme-modal-text)/40">先在上方选一条倍率</div>
                    {/if}
                </div>
                <div class="mt-2 shrink-0 space-y-2">
                    <div class="text-sm text-(--theme-modal-text)/60">
                        {#if selectedSegmentHits.length > 0}
                            将逐段写入 {selectedSegmentHits.length} 个倍率成分
                        {:else}
                            未选中任何段
                        {/if}
                    </div>
                    <button
                        onclick={applySegments}
                        disabled={selectedSegmentHits.length === 0}
                        class="w-full rounded-full border border-(--theme-accent-bg) bg-(--theme-accent-bg)/10 px-3 py-2 text-sm text-(--theme-accent-text) transition-colors hover:bg-(--theme-accent-bg)/18 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                        取用所选段{#if selectedSegmentHits.length > 0}（{selectedSegmentHits.length}）{/if}
                    </button>
                </div>
            </div>
        </div>

        <!-- 右半：编辑区 -->
        <div class="min-w-0 flex-1 space-y-3">
            <div class="rounded-2xl border border-(--theme-divider-border) bg-(--theme-card-bg)/55 p-3">
                <label for="custom-name" class="mb-2 block text-sm font-semibold text-(--theme-modal-text)">名称</label>
                <input
                    id="custom-name"
                    type="text"
                    bind:value={customName}
                    placeholder="输入名称"
                    class="h-10 w-full rounded-xl border border-(--theme-divider-border) bg-(--theme-input-bg) px-3 text-sm outline-none text-(--theme-modal-text) placeholder:text-(--theme-modal-text)/30"
                />
            </div>

            <div class="rounded-2xl border border-(--theme-divider-border) bg-(--theme-card-bg)/55 p-3">
                <div class="mb-2 flex items-center justify-between gap-2">
                    <span class="text-sm font-semibold text-(--theme-modal-text)">倍率组成</span>
                    <button
                        type="button"
                        onclick={() => (customParts = [...customParts, { kind: 'pct', value: '', unit: '攻击%' }])}
                        class="flex items-center gap-1 rounded-full border border-(--theme-accent-bg) bg-(--theme-accent-bg)/10 px-3 py-1.5 text-sm text-(--theme-accent-text) transition-colors hover:bg-(--theme-accent-bg)/18"
                    >
                        <Icon icon="mdi:plus" class="size-4" /> 添加成分
                    </button>
                </div>
                <div class="flex flex-col gap-2">
                    {#each customParts as part, index (index)}
                        <div
                            class="flex flex-wrap items-center gap-2 rounded-xl border border-(--theme-divider-border) bg-(--theme-card-bg) p-2.5 shadow-sm"
                        >
                            <div
                                class="flex shrink-0 rounded-full border border-(--theme-divider-border) bg-(--theme-input-bg) p-0.5"
                            >
                                <button
                                    type="button"
                                    onclick={() => (customParts[index].kind = 'flat')}
                                    class="rounded-full px-3 py-1.5 text-sm {part.kind === 'flat'
                                        ? 'bg-(--theme-accent-bg) text-(--theme-accent-text-on-bg)'
                                        : 'text-(--theme-modal-text)/55'}"
                                >
                                    固定值
                                </button>
                                <button
                                    type="button"
                                    onclick={() => (customParts[index].kind = 'pct')}
                                    class="rounded-full px-3 py-1.5 text-sm {part.kind === 'pct'
                                        ? 'bg-(--theme-accent-bg) text-(--theme-accent-text-on-bg)'
                                        : 'text-(--theme-modal-text)/55'}"
                                >
                                    百分比
                                </button>
                            </div>
                            <input
                                type="number"
                                min="0"
                                bind:value={customParts[index].value}
                                placeholder="0"
                                class="h-10 min-w-20 flex-1 rounded-xl border border-(--theme-divider-border) bg-(--theme-input-bg) px-2 text-center text-sm tabular-nums outline-none"
                                style="color: var(--theme-modal-text);"
                            />
                            {#if part.kind === 'pct'}
                                <Select
                                    options={PCT_UNITS.map((unit) => ({ value: unit, label: unit }))}
                                    value={part.unit}
                                    onchange={(unit) => (customParts[index].unit = unit)}
                                    size="sm"
                                    class="w-32 shrink-0"
                                />
                            {/if}
                            <button
                                type="button"
                                disabled={customParts.length === 1}
                                onclick={() => (customParts = customParts.filter((_, i) => i !== index))}
                                class="flex size-10 items-center justify-center rounded-full border border-(--theme-divider-border) bg-(--theme-input-bg) text-(--theme-modal-text)/55 hover:border-(--theme-danger-bg) hover:text-(--theme-danger-text) disabled:opacity-20"
                                title="删除成分"
                            >
                                <Icon icon="mdi:close" class="size-4" />
                            </button>
                        </div>
                    {/each}
                </div>
            </div>

            <div
                role="group"
                aria-label="属性"
                class="rounded-2xl border border-(--theme-divider-border) bg-(--theme-card-bg)/55 p-3"
            >
                <span class="mb-2 block text-sm font-semibold text-(--theme-modal-text)">属性</span>
                <div class="flex flex-wrap gap-2">
                    {#each ELEMENTS as el (el)}
                        <button
                            onclick={() => (customElement = el)}
                            class={[
                                'rounded-full border px-3 py-1.5 text-sm font-medium transition-colors',
                                el === customElement
                                    ? 'text-(--theme-modal-text)'
                                    : 'border-(--theme-divider-border) bg-(--theme-input-bg) text-(--theme-modal-text)/55 hover:text-(--theme-modal-text)'
                            ].join(' ')}
                            style={el === customElement
                                ? `color: var(--theme-element-${el}); background: color-mix(in srgb, var(--theme-element-${el}) 15%, transparent); border-color: var(--theme-element-${el})`
                                : undefined}
                        >
                            {el}
                        </button>
                    {/each}
                </div>
            </div>

            <div
                role="group"
                aria-label="伤害类型"
                class="rounded-2xl border border-(--theme-divider-border) bg-(--theme-card-bg)/55 p-3"
            >
                <span class="mb-2 block text-sm font-semibold text-(--theme-modal-text)">伤害类型</span>
                <div class="flex flex-wrap gap-2">
                    {#each DAMAGE_TYPES as type (type)}
                        {@const on = customDamageTypes.includes(type)}
                        <button
                            onclick={() =>
                                (customDamageTypes = on
                                    ? customDamageTypes.filter((t) => t !== type)
                                    : [...customDamageTypes, type])}
                            class={[
                                'rounded-full border px-3 py-1.5 text-sm font-medium transition-colors',
                                on
                                    ? 'text-(--theme-accent-text)'
                                    : 'border-(--theme-divider-border) bg-(--theme-input-bg) text-(--theme-modal-text)/55 hover:text-(--theme-modal-text)'
                            ].join(' ')}
                            style={on
                                ? 'background: color-mix(in srgb, var(--theme-accent-bg) 18%, transparent); border-color: color-mix(in srgb, var(--theme-accent-bg) 45%, transparent);'
                                : undefined}
                        >
                            {DAMAGE_TYPE_SHORT[type] ?? type}
                        </button>
                    {/each}
                </div>
            </div>
        </div>
    </div>
    {#snippet footer()}
        <div class="mt-4 flex items-center justify-end">
            <div class="flex items-center gap-2">
                <button
                    onclick={closeCustomModal}
                    class="rounded-full border border-(--theme-divider-border) bg-(--theme-input-bg) px-4 py-2 text-sm text-(--theme-modal-text)/65 transition-colors hover:text-(--theme-modal-text)"
                    >取消</button
                >
                <button
                    onclick={() => confirmCustom(getSkillPickerCharacter())}
                    class="rounded-full border border-(--theme-accent-bg) px-5 py-2 text-sm font-medium transition-all hover:brightness-110"
                    style="background: var(--theme-accent-bg); color: var(--theme-accent-text-on-bg);">确认</button
                >
            </div>
        </div>
    {/snippet}
</Modal>

<QuickLookup
    locked={getLocked()}
    open={showLookup}
    team={getTeam()}
    onCreateCustomHit={(name) => openAddCustomWithName(name)}
    onclose={() => (showLookup = false)}
/>
