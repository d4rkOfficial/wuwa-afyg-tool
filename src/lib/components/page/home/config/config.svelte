<script lang="ts">
    import CachedImage from '$lib/components/ui/cached-image.svelte'
    import {
        init,
        getConfig,
        getEchoSlot,
        setEchoCost,
        setMainStat,
        addSubstat,
        removeSubstat,
        moveSubstat,
        updateSubstatValue,
        getCalcState
    } from '$lib/project/config.store.svelte'
    import { MAIN_STAT_POOL } from '$knowledge/data/stats'
    import { addToast } from '$lib/data/toast.svelte'
    import type { CharSlot } from '$lib/types/project'
    import type { ConfigState } from '$lib/calc/config.types'
    import { getCharIconMap, elementColor } from '$lib/project/timeline.store.svelte'
    import { getActiveId } from '$lib/data/project.svelte'
    import { attachSessionScroll, readSessionScroll, readSessionTab, writeSessionTab } from '$lib/data/view-session'
    import EnemyPanel from './enemy-panel.svelte'
    import RandomEnhanceModal from './random-enhance-modal.svelte'
    import EchoSlotCard from './echo-slot-card.svelte'
    import SubstatPickerModal from './substat-picker-modal.svelte'
    import Icon from '@iconify/svelte'
    import type { ComponentsProps } from '$lib/types'
    import { mergeClass } from '$lib/utils/component-style'

    interface Props extends ComponentsProps {
        team: [CharSlot, CharSlot, CharSlot]
        data: ConfigState | null
        locked?: boolean
        onupdate: (state: ConfigState) => void
    }

    let { team, data, locked = false, onupdate, class: className, style: styleProp }: Props = $props()

    type ConfigTab = 'char0' | 'char1' | 'char2' | 'enemy'
    const CONFIG_TABS: readonly ConfigTab[] = ['char0', 'char1', 'char2', 'enemy']
    const isConfigTab = (v: string | null): v is ConfigTab => v !== null && CONFIG_TABS.includes(v as ConfigTab)

    /** @desc 视角记忆所属工程：本组件随工程切换重挂载（+page 的 `{#key activeProject.id}`），取挂载时的活动工程即可 */
    const sessionProjectId = getActiveId()
    /** @desc 打开的页签：初值取本工程上次看的那个（会话记忆，见 `$lib/data/view-session`） */
    const rememberedTab = readSessionTab(sessionProjectId, 'config')
    let activeTab = $state<ConfigTab>(isConfigTab(rememberedTab) ? rememberedTab : 'char0')
    let showMainStatMenu = $state<{ ci: number; si: number } | null>(null)
    let showSubstatModal = $state<{ ci: number; si: number } | null>(null)
    let showEnhanceModal = $state<{ ci: number; si: number } | null>(null)
    let dragState = $state<{ ci: number; si: number; idx: number; dropIdx: number; outside: boolean } | null>(null)
    let mainStatMenuPos = $state<{ left: number; top: number; width: number } | null>(null)
    let mainStatMenuEl: HTMLElement | undefined = $state()
    let mainStatOverlayEl: HTMLDivElement | undefined = $state()
    /** @desc 角色声骸区 / 敌人配置区滚动容器（各自记滚动位置） */
    let charAreaEl = $state<HTMLDivElement | undefined>()
    let enemyAreaEl = $state<HTMLDivElement | undefined>()

    /** @desc 切页签：记住本次选择（切走再回来、切工程再回来都回到这里） */
    const selectTab = (tab: ConfigTab) => {
        activeTab = tab
        writeSessionTab(sessionProjectId, 'config', tab)
        closeMainStatMenu()
        showSubstatModal = null
    }

    /**
     * @desc 角色声骸区的滚动位置：**按页签分别记** —— 三个角色页签复用同一个滚动容器（节点不重建），
     * 只记一份的话切角色会串位。
     *
     * 恢复落定前不记录（`restoredCharTab`，用 `$state` 让记录 effect 在恢复后重新挂上监听）：切页签时
     * 浏览器会把 scrollTop 夹到新内容高度并补发一次 scroll 事件，记下来就把新页签的位置覆盖成夹后的值。
     */
    let restoredCharTab = $state('')
    $effect(() => {
        const el = charAreaEl
        const tab = activeTab
        if (!el || tab === 'enemy' || restoredCharTab !== tab) return
        return attachSessionScroll(el, sessionProjectId, 'config', tab, { restore: false })
    })
    $effect(() => {
        const el = charAreaEl
        const tab = activeTab
        if (!el || tab === 'enemy' || restoredCharTab === tab) return
        restoredCharTab = tab
        const pos = readSessionScroll(sessionProjectId, 'config', tab)
        if (!pos) return
        el.scrollTop = pos.top
        el.scrollLeft = pos.left
    })

    /** @desc 敌人配置区的滚动位置 */
    $effect(() => {
        const el = enemyAreaEl
        if (!el) return
        return attachSessionScroll(el, sessionProjectId, 'config', 'enemy')
    })

    function getMainStatTrigger(ci: number, si: number): HTMLButtonElement | null {
        return document.querySelector(`[data-main-stat-trigger="${ci}:${si}"]`)
    }

    function closeMainStatMenu() {
        showMainStatMenu = null
        mainStatMenuPos = null
    }

    function toggleMainStatMenu(ci: number, si: number) {
        if (showMainStatMenu?.ci === ci && showMainStatMenu?.si === si) {
            closeMainStatMenu()
            return
        }
        const el = getMainStatTrigger(ci, si)
        if (!el) return
        const r = el.getBoundingClientRect()
        // 先按视口坐标暂存；渲染后 rAF 里再换算为相对遮罩容器（fixed 定位受 glass surface backdrop-filter 影响）
        mainStatMenuPos = { left: r.left, top: r.bottom + 4, width: r.width }
        showMainStatMenu = { ci, si }
    }

    let mainStatMenuData = $derived.by(() => {
        if (!showMainStatMenu) return null
        const { ci, si } = showMainStatMenu
        return config.characters[ci]?.echoes[si] ?? null
    })

    // 打开期间监听页面级滚动：任何滚动（含 window scroll）都关闭菜单，避免菜单残留错位；
    // 菜单自身内部滚动（滚动选项列表）不触发关闭
    $effect(() => {
        if (!showMainStatMenu) return
        const onScroll = (e: Event) => {
            const t = e.target as HTMLElement | null
            if (t && mainStatMenuEl?.contains(t)) return
            closeMainStatMenu()
        }
        window.addEventListener('scroll', onScroll, true)
        return () => window.removeEventListener('scroll', onScroll, true)
    })

    $effect(() => {
        if (!showMainStatMenu || !mainStatMenuEl || !mainStatOverlayEl) return
        requestAnimationFrame(() => {
            const el = mainStatMenuEl
            const overlay = mainStatOverlayEl
            const menu = showMainStatMenu
            if (!el || !overlay || !menu) return
            const br = getMainStatTrigger(menu.ci, menu.si)?.getBoundingClientRect()
            const or = overlay.getBoundingClientRect()
            if (!br) return
            const cw = document.documentElement.clientWidth
            const ch = document.documentElement.clientHeight
            const menuW = br.width
            const menuH = el.offsetHeight
            let left = br.left - or.left
            let top = br.bottom + 4 - or.top
            if (br.right > cw - 8) left = cw - menuW - 8 - or.left
            if (br.bottom + 4 + menuH > ch - 8) top = br.top - menuH - 4 - or.top
            el.style.left = left + 'px'
            el.style.top = top + 'px'
            el.style.width = menuW + 'px'
        })
    })

    $effect(() => {
        init(data, locked)
    })

    let config = $derived(getConfig())
    let tabCharacters = $derived(team.map((s) => s.character))
    let charIcons = $derived(getCharIconMap())
    let charCostStrings = $derived(
        [0, 1, 2].map((ci) =>
            config.characters[ci].echoes
                .map((e) => e.cost)
                .sort((a, b) => b - a)
                .join('')
        )
    )

    const TAB_LABELS = ['角色1', '角色2', '角色3', '敌人']

    function handleSetCost(ci: number, si: number, cost: number) {
        const slots = config.characters[ci].echoes
        const other = slots.reduce((s, e, i) => s + (i === si ? 0 : e.cost), 0)
        if (other + cost > 12) return
        setEchoCost(ci, si, cost)
        onupdate(getCalcState())
    }

    function handleSetMainStat(ci: number, si: number, stat: { type: string; value: number; unit: string } | null) {
        setMainStat(ci, si, stat)
        closeMainStatMenu()
        onupdate(getCalcState())
    }

    function handleAddSubstat(ci: number, si: number, label: string) {
        addSubstat(ci, si, label)
        onupdate(getCalcState())
    }

    function handleRemoveSubstat(ci: number, si: number, idx: number) {
        removeSubstat(ci, si, idx)
        onupdate(getCalcState())
    }

    function handleMoveSubstat(ci: number, si: number, fromIdx: number, toIdx: number) {
        moveSubstat(ci, si, fromIdx, toIdx)
        onupdate(getCalcState())
    }

    function handleClearSubstats(ci: number, si: number) {
        const slot = getConfig().characters[ci].echoes[si]
        for (let i = slot.substats.length - 1; i >= 0; i--) {
            removeSubstat(ci, si, i)
        }
        onupdate(getCalcState())
    }

    function handleUpdateSubstatValue(ci: number, si: number, idx: number, value: number) {
        updateSubstatValue(ci, si, idx, value)
        onupdate(getCalcState())
    }

    function handleEnhanceResult(ci: number, si: number) {
        return (result: { substats: import('$knowledge/data/types').EchoStat[]; attempts: number }) => {
            for (const s of result.substats) {
                addSubstat(ci, si, s.type)
                const slot = getConfig().characters[ci].echoes[si]
                const idx = slot.substats.findIndex((x) => x.type === s.type)
                if (idx !== -1) updateSubstatValue(ci, si, idx, s.value)
            }
            onupdate(getCalcState())
            addToast(`消耗了 ${result.attempts} 个声骸胚子`, 'success', 5000)
        }
    }

    function startDrag(e: PointerEvent, ci: number, si: number, idx: number) {
        if ((e.target as HTMLElement).closest('input')) return
        const el = e.currentTarget as HTMLElement
        el.setPointerCapture(e.pointerId)
        dragState = { ci, si, idx, dropIdx: idx, outside: false }
    }

    function onDragMove(e: PointerEvent) {
        if (!dragState) return
        const el = e.currentTarget as HTMLElement
        const card = el.closest('[data-echo-card]') as HTMLElement | null
        const container = el.closest('[data-substat-list]') as HTMLElement | null
        if (!card || !container) return

        const cr = card.getBoundingClientRect()
        const margin = 30
        const outside =
            e.clientX < cr.left - margin ||
            e.clientX > cr.right + margin ||
            e.clientY < cr.top - margin ||
            e.clientY > cr.bottom + margin

        if (outside) {
            dragState = { ...dragState, outside: true, dropIdx: -1 }
            return
        }

        const rows = container.querySelectorAll(':scope > [data-substat]')
        let dropIdx = rows.length
        rows.forEach((row, i) => {
            const r = row.getBoundingClientRect()
            if (e.clientY < r.top + r.height / 2 && dropIdx === rows.length) dropIdx = i
        })
        dragState = { ...dragState, outside: false, dropIdx }
    }

    function onDragEnd(_e: PointerEvent, ci: number, si: number, idx: number) {
        if (!dragState) return
        if (dragState.outside) {
            handleRemoveSubstat(ci, si, idx)
        } else if (dragState.dropIdx !== idx) {
            handleMoveSubstat(ci, si, idx, dragState.dropIdx)
        }
        dragState = null
    }
</script>

<div data-sf="content" class={mergeClass(['flex h-full min-h-0 flex-col p-4 sm:p-5', className])} style={styleProp}>
    <div
        role="tablist"
        aria-label="配置目标"
        class="bento-flat mb-3 grid shrink-0 grid-cols-2 gap-1.5 rounded-xl p-1.5 sm:grid-cols-4"
    >
        {#each TAB_LABELS as label, i (i)}
            {@const isActive = i < 3 ? activeTab === `char${i}` : activeTab === 'enemy'}
            {@const name = i < 3 ? tabCharacters[i] : null}
            {@const accent = name ? elementColor(name) : 'var(--theme-accent-text)'}
            <button
                type="button"
                role="tab"
                aria-selected={isActive}
                onclick={() => {
                    selectTab(i < 3 ? (`char${i}` as ConfigTab) : 'enemy')
                }}
                class={mergeClass([
                    'relative flex min-w-0 items-center gap-2.5 rounded-lg border px-2.5 py-2 text-left transition-colors',
                    isActive ? 'border-(--theme-accent-bg)' : 'border-transparent hover:bg-(--theme-card-bg)'
                ])}
                style={isActive
                    ? `--tab-accent: ${accent}; background: color-mix(in srgb, var(--tab-accent) 13%, var(--theme-card-bg)); color: var(--tab-accent);`
                    : ''}
            >
                <span
                    class="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-(--theme-input-bg)"
                >
                    {#if i === 3}
                        <Icon icon="mdi:skull-outline" class="size-5" />
                    {:else if name && charIcons[name]}
                        <CachedImage
                            src={charIcons[name]}
                            alt=""
                            fallback="/icons/placeholder-character.svg"
                            class="size-full object-cover"
                        />
                    {:else}
                        <Icon icon="mdi:account-details-outline" class="size-5 text-(--theme-card-text)/35" />
                    {/if}
                </span>
                <span class="min-w-0 flex-1">
                    {#if i === 3}
                        <span class="one-line block text-sm font-black">{label}</span>
                        <span class="one-line mt-0.5 block text-xs opacity-50">{config.enemy.type}</span>
                    {:else}
                        <span class="one-line block text-sm font-black">{name ?? label}</span>
                        {#if name}
                            <span class="one-line mt-0.5 block text-xs tabular-nums opacity-50"
                                >{charCostStrings[i]}</span
                            >
                        {:else}
                            <span class="mt-1 block h-2.5 w-12 rounded-full bg-(--theme-card-text)/12"></span>
                        {/if}
                    {/if}
                </span>
            </button>
        {/each}
    </div>

    {#if activeTab === 'enemy'}
        <div class="min-h-0 flex-1 overflow-y-auto pr-0.5" bind:this={enemyAreaEl}>
            <EnemyPanel />
        </div>
    {:else}
        {@const ci = parseInt(activeTab.replace('char', ''))}
        <div
            class="grid min-h-0 flex-1 auto-rows-max content-start items-start gap-3 overflow-y-auto pr-0.5 sm:grid-cols-2 xl:grid-cols-3"
            bind:this={charAreaEl}
            onscroll={closeMainStatMenu}
        >
            {#each config.characters[ci].echoes as slot, si (si)}
                <EchoSlotCard
                    index={si}
                    {slot}
                    costTabsAside
                    otherCost={config.characters[ci].echoes.reduce((sum, e, i) => sum + (i === si ? 0 : e.cost), 0)}
                    mainStatTriggerKey={`${ci}:${si}`}
                    oncost={(c) => handleSetCost(ci, si, c)}
                    onmainstat={() => toggleMainStatMenu(ci, si)}
                    onclearsubstats={() => handleClearSubstats(ci, si)}
                    onaddsubstat={() =>
                        (showSubstatModal =
                            showSubstatModal?.ci === ci && showSubstatModal?.si === si ? null : { ci, si })}
                    onsubstatvalue={(idx, value) => handleUpdateSubstatValue(ci, si, idx, value)}
                    onenhance={() => (showEnhanceModal = { ci, si })}
                    dragIndex={dragState?.ci === ci && dragState?.si === si ? dragState.idx : null}
                    dropIndex={dragState?.ci === ci && dragState?.si === si ? dragState.dropIdx : null}
                    dragOutside={dragState?.outside ?? false}
                    ondragstart={(e, idx) => startDrag(e, ci, si, idx)}
                    ondragmove={onDragMove}
                    ondragend={(e, idx) => onDragEnd(e, ci, si, idx)}
                />
            {/each}
        </div>
    {/if}

    <!-- Main stat selector popup -->
    {#if showMainStatMenu && mainStatMenuData}
        {@const menu = showMainStatMenu}
        {@const slot = mainStatMenuData}
        <!-- svelte-ignore a11y_click_events_have_key_events -->
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div
            bind:this={mainStatOverlayEl}
            class="fixed inset-0 z-(--z-modal)"
            role="presentation"
            onclick={closeMainStatMenu}
            onkeydown={(e) => e.key === 'Escape' && closeMainStatMenu()}
        >
            <div
                bind:this={mainStatMenuEl}
                class="animate-pop-in glass theme-scrollbar absolute max-h-56 overflow-y-auto rounded-xl border p-1.5"
                style="left: {mainStatMenuPos?.left ?? 0}px; top: {mainStatMenuPos?.top ??
                    0}px; width: {mainStatMenuPos?.width ??
                    0}px; background: color-mix(in srgb, var(--theme-modal-bg) 92%, transparent); border-color: var(--theme-divider-border);"
                onclick={(e) => e.stopPropagation()}
            >
                <button
                    onclick={() => handleSetMainStat(menu.ci, menu.si, null)}
                    class="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-(--theme-modal-text)/45 transition-colors hover:bg-(--theme-input-bg)"
                >
                    <Icon icon="mdi:close" class="size-4 shrink-0" />
                    <span class="one-line flex-1">未选择</span>
                </button>
                {#each (MAIN_STAT_POOL as Record<string, { label: string; maxValue: number; unit: string }[]>)[slot.cost] || [] as opt (opt.label)}
                    <button
                        onclick={() =>
                            handleSetMainStat(menu.ci, menu.si, {
                                type: opt.label,
                                value: opt.maxValue,
                                unit: opt.unit
                            })}
                        class="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-(--theme-modal-text) transition-colors hover:bg-(--theme-input-bg)"
                    >
                        <span class="one-line min-w-0 flex-1 font-black">{opt.label}</span>
                        <span class="one-line shrink-0 text-xs font-black text-(--theme-modal-text)/40"
                            >{opt.maxValue}{opt.unit}</span
                        >
                        {#if slot.mainStat?.type === opt.label}<Icon
                                icon="mdi:check"
                                class="size-4 shrink-0 text-(--theme-accent-text)"
                            />{/if}
                    </button>
                {/each}
            </div>
        </div>
    {/if}

    <!-- Substat selector modal -->
    <SubstatPickerModal
        open={showSubstatModal !== null}
        existingTypes={showSubstatModal
            ? config.characters[showSubstatModal.ci].echoes[showSubstatModal.si].substats.map((s) => s.type)
            : []}
        onpick={(label) => {
            if (showSubstatModal) handleAddSubstat(showSubstatModal.ci, showSubstatModal.si, label)
            showSubstatModal = null
        }}
        onclose={() => (showSubstatModal = null)}
    />

    <!-- Random enhance modal -->
    {#if showEnhanceModal}
        {@const em = showEnhanceModal}
        {@const emSlot = config.characters[em.ci].echoes[em.si]}
        <RandomEnhanceModal
            existingTypes={emSlot.substats.map((s) => s.type)}
            onclose={() => (showEnhanceModal = null)}
            onresult={handleEnhanceResult(em.ci, em.si)}
        />
    {/if}
</div>
