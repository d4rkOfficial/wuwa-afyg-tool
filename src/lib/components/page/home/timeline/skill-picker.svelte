<script lang="ts">
    import {
        getSkillPickerBlockId,
        setSkillPickerBlockId,
        getSkillPickerLoading,
        getSkillPickerCharacter,
        getSkillPickerGroups,
        getSkillPickerSelected,
        setSkillPickerSelected,
        setSkillPickerIsRef,
        getRefSkillPickerCache,
        getSkillPickerHitHits,
        setSkillPickerHitHits,
        getTeam,
        getTeamCharNames,
        getSkillPickerOrder,
        getCharIconMap,
        getCustomSkillHits,
        addCustomHit,
        removeCustomHit,
        duplicateCustomHit,
        updateCustomHit,
        applySkillHits,
        switchSkillPickerTab,
        getLocked
    } from '$lib/project/timeline.store.svelte'
    import { parseRatioHits, summarizeSelectedHits } from '$lib/timeline/skill-segments'
    import { customHitRatio } from '$lib/timeline/custom-hit'
    import { DAMAGE_TYPES, DAMAGE_TYPE_SHORT, ELEMENTS, PCT_UNITS } from '$lib/consts/game-terms'
    import type { CustomHit } from '$lib/calc/timeline.types'
    import { addToast } from '$lib/data/toast.svelte'
    import QuickLookup from '$lib/components/page/home/quick-lookup/quick-lookup.svelte'
    import Icon from '@iconify/svelte'
    import { fallbackIcon } from '$lib/utils/icons'
    import Modal from '$lib/components/layout/modal.svelte'
    import Button from '$lib/components/ui/button.svelte'
    import Select from '$lib/components/ui/select.svelte'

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
    let segmentSummary = $derived(selectedSegmentHits.length > 0 ? summarizeSelectedHits(selectedSegmentHits) : null)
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

    /** @desc 取用所选段：写入名称/倍率/段数（同倍率选择 → 倍率×段数；混合选择 → 合计倍率×1，保证总倍率精确） */
    function applySegments() {
        const summary = segmentSummary
        const option = pickedOption
        if (!summary || !option) {
            addToast('请先选择倍率并勾选要取用的段', 'info')
            return
        }
        customName = option.name
        if (option.element) customElement = option.element
        customParts = [
            {
                kind: summary.kind === '%' ? 'pct' : 'flat',
                value: String(summary.ratio),
                unit: summary.unit || '攻击%'
            }
        ]
        addToast(
            `已取用 ${selectedSegmentHits.length} 段：倍率 ${summary.ratio}${summary.kind === '%' ? '%' : ''} × ${summary.hits} 段`,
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
</script>

<!-- escapable={false}：Esc 由宿主（timeline.svelte 的 window 监听）处理为「保存并关闭」，
     外壳若自行 onclose 会先清空 blockId，使 applySkillHits() 直接 return -->
<Modal
    open={getSkillPickerBlockId() !== null}
    onclose={() => {
        setSkillPickerBlockId(null)
        setSkillPickerIsRef(false)
    }}
    backdropClose
    layer="nested"
    escapable={false}
    blockPageShortcuts
    class="w-full max-w-xl"
>
    {#snippet title()}
        <Icon icon="mdi:format-list-numbered" class="size-4 shrink-0" style="color: var(--theme-accent-text);" />
        <span>配置直伤倍率</span>
        <div class="mr-4 ml-auto flex items-center gap-1.5">
            {#each getTeamCharNames() as name (name)}
                {@const active = getSkillPickerCharacter() === name}
                <button
                    class="flex h-8 items-center gap-1.5 rounded-full px-1.5 pr-2.5 transition-colors {active
                        ? 'bg-(--theme-accent-bg)/14 text-(--theme-accent-text)'
                        : 'text-(--theme-modal-text)/55 hover:bg-(--theme-modal-text)/8'}"
                    style="box-shadow: 0 0 0 {active ? 1 : 1}px {active
                        ? 'var(--theme-accent-bg)'
                        : 'var(--theme-divider-border)'};"
                    onclick={() => switchSkillPickerTab(name)}
                    title={name}
                >
                    {#if getCharIconMap()[name]}
                        <img
                            src={getCharIconMap()[name]}
                            alt={name}
                            draggable="false"
                            use:fallbackIcon={'/icons/placeholder-character.svg'}
                            class="size-6 shrink-0 rounded-full object-cover object-top"
                        />
                    {:else}
                        <span
                            class="flex size-6 shrink-0 items-center justify-center rounded-full bg-(--theme-modal-bg)/80 text-xs font-medium text-(--theme-modal-text)/60"
                            >{name[0]}</span
                        >
                    {/if}
                    <span class="one-line text-sm font-medium">{name}</span>
                </button>
            {/each}
        </div>
    {/snippet}

    {#if getSkillPickerLoading()}
        <div class="flex items-center justify-center py-8">
            <span class="text-xs text-(--theme-modal-text)/50">加载中…</span>
        </div>
    {:else if getSkillPickerGroups().length === 0}
        <div class="flex items-center justify-center py-8">
            <span class="text-xs text-(--theme-modal-text)/50">无可用倍率数据</span>
        </div>
    {:else}
        <div class="space-y-1">
            {#each getSkillPickerGroups() as group, gi (gi)}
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
                        {#if group.type === '谐度破坏'}
                            <span class="text-(--theme-modal-text)/50 font-normal normal-case"
                                >(请到非直伤配置中配置)</span
                            >
                        {/if}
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
                <div class="grid grid-cols-1 items-start gap-1.5 xl:grid-cols-2">
                    {#each group.hits as hit, hii (hii)}
                        {@const key = getSkillPickerCharacter() + '|' + group.type + '|' + hit.name}
                        {@const order = getSkillPickerSelected().has(key) ? getSkillPickerOrder().indexOf(key) + 1 : 0}
                        {@const slot = getTeam().find((s) => s.character === getSkillPickerCharacter())}
                        {@const echoName = slot?.echoes?.[0]?.name}
                        {@const isResponseHit = hit.name.includes('响应')}
                        {@const damageLabel =
                            group.type === '自定义'
                                ? hit.damageTypes?.length
                                    ? hit.damageTypes.join(' / ')
                                    : '自定义'
                                : group.type}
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
                                'flex flex-col gap-2 rounded-xl border bg-(--theme-card-bg) px-2.5 py-2 text-xs shadow-sm transition-colors',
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
                            <div class="flex min-w-0 items-start gap-2">
                                <div
                                    class="size-5 shrink-0 rounded-full flex items-center justify-center {order > 0 &&
                                    group.type !== '谐度破坏' &&
                                    !isResponseHit
                                        ? 'bg-(--theme-accent-bg) text-(--theme-accent-text-on-bg)'
                                        : 'border'}"
                                    style="border-color: {order > 0 && group.type !== '谐度破坏' && !isResponseHit
                                        ? 'transparent'
                                        : 'var(--theme-divider-border)'};"
                                >
                                    {#if order > 0 && group.type !== '谐度破坏' && !isResponseHit}<span
                                            class="text-xs font-bold">{order}</span
                                        >{/if}
                                </div>
                                <span
                                    class="min-w-0 flex-1 truncate text-sm font-semibold text-(--theme-modal-text)"
                                    title={displayName}
                                >
                                    {displayName}
                                </span>
                                <span class="flex shrink-0 flex-col items-end gap-1">
                                    <span
                                        class="rounded-full px-1.5 py-0.5 text-xs"
                                        style="background: color-mix(in srgb, var(--theme-accent-bg) 10%, transparent); color: var(--theme-modal-text)/60;"
                                    >
                                        {damageLabel || '未标注类型'}
                                    </span>
                                    {#if hit.element}
                                        <span
                                            class="rounded-full px-1.5 py-0.5 text-xs"
                                            style="background: color-mix(in srgb, var(--theme-element-{hit.element}) 14%, transparent); color: var(--theme-element-{hit.element});"
                                        >
                                            {hit.element}
                                        </span>
                                    {/if}
                                </span>
                            </div>
                            <div class="flex items-center justify-between gap-2">
                                <span class="text-xs text-(--theme-modal-text)/45">{hit.ratio}</span>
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
                                            class="w-10 h-7 bg-(--theme-modal-bg)/60 text-xs text-(--theme-modal-text) text-center rounded-lg outline-none border tabular-nums"
                                            style="border-color: var(--theme-divider-border);"
                                        />
                                    </span>
                                {/if}
                            </div>
                            {#if group.type === '自定义'}
                                <div class="flex items-center justify-end gap-1">
                                    <button
                                        onclick={(e) => {
                                            e.stopPropagation()
                                            if (customHit) openEditCustom(customHit)
                                        }}
                                        class="rounded-sm p-0.5 text-(--theme-modal-text)/40 transition-colors hover:text-(--theme-accent-text)"
                                        title="编辑这条自定义直伤"><Icon icon="mdi:pencil" class="size-3.5" /></button
                                    >
                                    <button
                                        onclick={(e) => {
                                            e.stopPropagation()
                                            const id = duplicateCustomHit(getSkillPickerCharacter(), hit.name)
                                            if (id) addToast('已复制该自定义直伤', 'success')
                                        }}
                                        class="rounded-sm p-0.5 text-(--theme-modal-text)/40 transition-colors hover:text-(--theme-accent-text)"
                                        title="复制这条倍率（同名不同 Buff 的倍率可直接复用）"
                                        ><Icon icon="mdi:content-copy" class="size-3.5" /></button
                                    >
                                    <button
                                        onclick={(e) => {
                                            e.stopPropagation()
                                            removeCustomHit(getSkillPickerCharacter(), hit.name)
                                        }}
                                        class="rounded-sm p-0.5 text-(--theme-modal-text)/40 transition-colors hover:text-(--theme-danger-text)"
                                        ><Icon icon="mdi:close" class="size-3.5" /></button
                                    >
                                </div>
                            {/if}
                        </div>
                    {/each}
                </div>
            {/each}
        </div>
    {/if}
    {#snippet footer()}
        <div class="mt-4 flex items-center justify-between gap-2">
            <div class="flex items-center gap-1">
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
            </div>
            <div class="flex items-center gap-2">
                <Button
                    variant="text"
                    compact
                    bare
                    backgroundImage="color-mix(in srgb, var(--theme-modal-bg) 60%, transparent)"
                    class="text-(--theme-modal-text)/60 transition-colors hover:bg-(--theme-modal-text)/10"
                    onclick={() => {
                        setSkillPickerBlockId(null)
                        setSkillPickerIsRef(false)
                    }}>取消</Button
                >
                <Button
                    variant="text"
                    compact
                    bare
                    backgroundImage="var(--theme-accent-bg)"
                    textColor="var(--theme-accent-text-on-bg)"
                    class="transition-colors"
                    onclick={applySkillHits}>确认</Button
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

    <!-- 左半：上区域选现有倍率（含自定义），下区域选伤害段；右半：编辑当前直伤 -->
    <div class="flex gap-4">
        <div
            class="flex h-[30rem] w-[25rem] shrink-0 flex-col gap-2 border-r pr-4"
            style="border-color: var(--theme-divider-border);"
        >
            <!-- 上区域：现有倍率（角色技能 + 该角色已有自定义直伤），单选 -->
            <div class="flex shrink-0 items-center justify-between">
                <span class="flex items-center gap-1.5 text-xs font-black tracking-tight text-(--theme-modal-text)/50">
                    <Icon
                        icon="mdi:format-list-bulleted"
                        class="size-4 shrink-0"
                        style="color: var(--theme-accent-text);"
                    />
                    从现有倍率选取
                </span>
                <span class="text-xs text-(--theme-modal-text)/35">{ratioOptions.length} 条</span>
            </div>
            <div class="theme-scrollbar -mr-1 min-h-0 flex-1 space-y-0.5 overflow-y-auto pr-1">
                {#each ratioOptions as option (option.key)}
                    <button
                        onclick={() => pickRatio(option.key)}
                        class={[
                            'flex w-full items-center gap-2 rounded-sm border px-2 py-1.5 text-left text-xs transition-colors',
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
                            class="size-2 shrink-0 rounded-full"
                            style="background: var(--theme-element-{option.element});"
                        ></span>
                        <span class="min-w-0 flex-1 truncate">{option.name}</span>
                        {#if option.custom}
                            <span
                                class="shrink-0 rounded-sm px-1 text-xs text-(--theme-modal-text)/45"
                                style="background: var(--theme-input-bg);">自定义</span
                            >
                        {/if}
                        <span class="shrink-0 tabular-nums text-(--theme-modal-text)/45">{option.ratio || '—'}</span>
                    </button>
                {/each}
                {#if ratioOptions.length === 0}
                    <div
                        class="rounded-sm border border-dashed px-2 py-3 text-center text-xs text-(--theme-modal-text)/40"
                        style="border-color: var(--theme-divider-border);"
                    >
                        暂无可选取的倍率数据：请先在排轴页绑定该角色的技能倍率
                    </div>
                {/if}
            </div>

            <!-- 下区域：伤害段（直接点选，无全选/清空） -->
            <div
                class="flex shrink-0 items-center justify-between border-t pt-3"
                style="border-color: var(--theme-divider-border);"
            >
                <span class="flex items-center gap-1.5 text-xs font-black tracking-tight text-(--theme-modal-text)/50">
                    <Icon
                        icon="mdi:format-list-numbered"
                        class="size-4 shrink-0"
                        style="color: var(--theme-accent-text);"
                    />
                    伤害段
                </span>
                <span class="text-xs text-(--theme-modal-text)/35">
                    {#if pickedOption}{pickedOption.name} · 共 {segmentHits.length} 段{:else}请先选倍率{/if}
                </span>
            </div>
            <div class="theme-scrollbar -mr-1 min-h-0 flex-1 overflow-y-auto pr-1">
                {#if pickedOption && segmentHits.length > 0}
                    <div class="flex flex-wrap gap-1">
                        {#each segmentHits as segment, i (i)}
                            <button
                                onclick={() => toggleSegment(i)}
                                class={[
                                    'rounded-sm border px-1.5 py-0.5 text-xs tabular-nums transition-colors',
                                    segmentSelected.has(i)
                                        ? 'border-(--theme-accent-bg) text-(--theme-accent-text)'
                                        : 'border-(--theme-divider-border) text-(--theme-modal-text)/50 hover:text-(--theme-modal-text)'
                                ].join(' ')}
                                title={`第 ${i + 1} 段：${segment.value}${segment.kind === '%' ? '%' : ''}`}
                            >
                                {segment.value}{segment.kind === '%' ? '%' : ''}
                                <span class="ml-0.5 opacity-50">#{i + 1}</span>
                            </button>
                        {/each}
                    </div>
                {:else if pickedOption}
                    <div class="py-2 text-xs text-(--theme-modal-text)/40">该倍率没有可拆分的分段</div>
                {:else}
                    <div class="py-2 text-xs text-(--theme-modal-text)/40">
                        在上方选一条倍率后，这里会列出它的每一段
                    </div>
                {/if}
            </div>

            <!-- 取用：常态显示，未选中不可点 -->
            <div class="shrink-0 space-y-1.5 border-t pt-3" style="border-color: var(--theme-divider-border);">
                {#if segmentSummary}
                    <div class="text-xs text-(--theme-modal-text)/70">
                        合计 {segmentSummary.total}{segmentSummary.kind === '%' ? '%' : ''} → 写入
                        <b>{segmentSummary.ratio}{segmentSummary.kind === '%' ? '%' : ''}</b>
                        × <b>{segmentSummary.hits}</b> 段
                        {#if !segmentSummary.uniform}
                            <span class="opacity-50"
                                >（所选段倍率不一致：按「合计倍率 × 1 段」写入，保证总倍率精确）</span
                            >
                        {/if}
                    </div>
                {:else}
                    <div class="text-xs text-(--theme-modal-text)/35">未选中任何段</div>
                {/if}
                <button
                    onclick={applySegments}
                    disabled={selectedSegmentHits.length === 0}
                    class="w-full rounded-sm border px-2.5 py-1.5 text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-40"
                    style="border-color: var(--theme-accent-bg); color: var(--theme-accent-text);"
                >
                    取用所选段{#if selectedSegmentHits.length > 0}（{selectedSegmentHits.length}）{/if}
                </button>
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
