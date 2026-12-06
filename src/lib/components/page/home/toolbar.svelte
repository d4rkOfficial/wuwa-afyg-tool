<script lang="ts">
    import Icon from '@iconify/svelte'
    import type { ComponentsProps } from '$lib/types'
    import type { PhaseKey, CharSlot } from '$lib/types/project'
    import { getGpuAccel } from '$lib/data/render-prefs.svelte'
    import {
        getQuickMode,
        toggleQuickMode,
        formatTimeline,
        undo as undoTimeline,
        redo as redoTimeline,
        canUndo as canUndoTimeline,
        canRedo as canRedoTimeline
    } from '$lib/project/timeline.store.svelte'
    import {
        getConditionProfile,
        undoTable,
        redoTable,
        canUndoTable,
        canRedoTable
    } from '$lib/project/calculation.store.svelte'
    import { getScrollAxisDefault, setScrollAxisDefault } from '$lib/data/calc-view.svelte'
    import { openSubstatLibrary } from '$lib/data/substat-library-ui.svelte'
    import { addToast } from '$lib/data/toast.svelte'
    import { mergeClass } from '$lib/utils/component-style'

    interface Props extends ComponentsProps {
        simplifyToolbar: boolean
        activePhase: PhaseKey
        showResult: boolean
        phaseLocked: boolean
        canLock: boolean
        team?: [CharSlot, CharSlot, CharSlot]
        resultView?: 'overview' | 'check' | 'contribution' | 'compare'
        comparisonEligible?: boolean
        onResultView?: (view: 'overview' | 'check' | 'contribution' | 'compare') => void
        onCharDetail: () => void
        onrefresh: () => void
        onLockToggle: () => void
    }

    let {
        simplifyToolbar,
        activePhase,
        showResult,
        phaseLocked,
        canLock,
        team,
        resultView = 'check',
        comparisonEligible = false,
        onResultView,
        onCharDetail,
        onrefresh,
        onLockToggle,
        class: className,
        style: styleProp
    }: Props = $props()

    let chainLabel = $derived.by(() => {
        const profile = getConditionProfile()
        return [0, 1, 2]
            .map((i) => {
                if (!team?.[i]?.character) return '00'
                return `${profile.chains[i] ?? 0}${profile.refinements[i] ?? 0}`
            })
            .join('')
    })

    const showUndoRedo = $derived(!showResult && (activePhase === 'timeline' || activePhase === 'calculation'))
    const undoDisabled = $derived(activePhase === 'timeline' ? !canUndoTimeline() : !canUndoTable())
    const redoDisabled = $derived(activePhase === 'timeline' ? !canRedoTimeline() : !canRedoTable())
    const undoTitle = $derived(activePhase === 'timeline' ? '撤销排轴操作' : '撤销拉表操作')
    const handleUndo = () => (activePhase === 'timeline' ? undoTimeline() : undoTable())
    const handleRedo = () => (activePhase === 'timeline' ? redoTimeline() : redoTable())

    const RESULT_TABS = [
        { value: 'overview' as const, label: '总览' },
        { value: 'check' as const, label: '检查' },
        { value: 'contribution' as const, label: '贡献' },
        { value: 'compare' as const, label: '对比' }
    ]

    let toolbarEl = $state<HTMLElement | null>(null)
    let toolbarX = $state<number | null>(null)
    let toolbarDrag = $state(false)
    let toolbarDragMoved = $state(false)
    let toolbarStart = $state({ mx: 0, x: 0 })
    const toolbarScale = $derived(toolbarDrag && toolbarDragMoved ? 1.04 : 1)
    const gpuAccel = $derived(getGpuAccel())

    function toolbarDown(e: PointerEvent) {
        if (!simplifyToolbar) return
        e.preventDefault()
        toolbarDrag = true
        toolbarDragMoved = false
        const current = toolbarEl?.getBoundingClientRect().left ?? toolbarX ?? window.innerWidth - 180
        toolbarStart = { mx: e.clientX, x: current }
        window.addEventListener('pointermove', toolbarMove)
        window.addEventListener('pointerup', toolbarUp)
        window.addEventListener('pointercancel', toolbarUp)
    }

    function toolbarMove(e: PointerEvent) {
        if (!toolbarDrag) return
        if (Math.abs(e.clientX - toolbarStart.mx) > 4) toolbarDragMoved = true
        const width = toolbarEl?.offsetWidth ?? 0
        const viewport = window.innerWidth
        let next = toolbarStart.x + (e.clientX - toolbarStart.mx)
        next = Math.max(16, Math.min(next, viewport - width - 16))
        if (Math.abs(next - 16) < 48) next = 16
        if (Math.abs(next - (viewport - width - 20)) < 48) next = viewport - width - 20
        toolbarX = next
    }

    function toolbarUp() {
        toolbarDrag = false
        window.removeEventListener('pointermove', toolbarMove)
        window.removeEventListener('pointerup', toolbarUp)
        window.removeEventListener('pointercancel', toolbarUp)
    }

    function toolbarClickCapture(e: MouseEvent) {
        if (!toolbarDragMoved) return
        e.stopPropagation()
        toolbarDragMoved = false
    }

    $effect(() => {
        if (!simplifyToolbar) return
        const onResize = () => {
            if (toolbarX !== null && toolbarEl) {
                toolbarX = Math.max(16, Math.min(toolbarX, window.innerWidth - toolbarEl.offsetWidth - 16))
            }
        }
        window.addEventListener('resize', onResize)
        return () => window.removeEventListener('resize', onResize)
    })
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
    data-sf="toolbar"
    bind:this={toolbarEl}
    role="toolbar"
    tabindex="-1"
    onpointerdown={toolbarDown}
    onpointermove={toolbarMove}
    onpointerup={toolbarUp}
    onpointercancel={toolbarUp}
    onclickcapture={toolbarClickCapture}
    data-press={simplifyToolbar ? 'none' : undefined}
    class={mergeClass([
        '@container flex items-center gap-2',
        simplifyToolbar
            ? 'simplified-toolbar fixed bottom-5 z-(--z-sticky) cursor-grab touch-none select-none rounded-full border border-(--theme-card-border) p-2 active:cursor-grabbing'
            : 'glass rounded-2xl px-3 py-2',
        className
    ])}
    style={simplifyToolbar
        ? `--i: 0; ${gpuAccel ? `transform: translate(${toolbarX ?? 0}px, 0) scale(${toolbarScale});` : `left: ${toolbarX ?? 0}px; transform: scale(${toolbarScale});`} ${
              toolbarX === null ? 'right: 20px; left: auto;' : ''
          } transition: ${toolbarDrag ? 'none' : 'transform var(--motion-hover) var(--ease-out), left var(--motion-hover) var(--ease-out)'}; ${styleProp ?? ''}`
        : styleProp}
>
    <button
        type="button"
        onclick={onCharDetail}
        class="flex h-10 shrink-0 items-center gap-2 rounded-full border border-(--theme-card-border) bg-(--theme-card-bg) px-3 text-sm text-(--theme-card-text)"
        title="角色详情配置"
    >
        <Icon icon="mdi:account-details" class="size-5" />
        <span class="hidden one-line @[720px]:inline">角色详情</span>
        <span class="shrink-0 font-mono text-xs text-(--theme-accent-text)">{chainLabel}</span>
    </button>

    {#if showResult}
        <span class="mx-1 h-6 w-px shrink-0 bg-(--theme-divider-border)"></span>
        <div
            class="flex shrink-0 items-center gap-1 rounded-full border border-(--theme-divider-border) bg-(--theme-input-bg) p-1"
        >
            {#each RESULT_TABS as tab (tab.value)}
                {#if tab.value !== 'compare' || comparisonEligible}
                    <button
                        type="button"
                        onclick={() => onResultView?.(tab.value)}
                        class="rounded-full px-3 py-1.5 text-sm transition-colors {resultView === tab.value
                            ? 'bg-(--theme-accent-bg) text-(--theme-accent-text-on-bg)'
                            : 'text-(--theme-card-text)/60 hover:text-(--theme-card-text)'}"
                    >
                        {tab.label}
                    </button>
                {/if}
            {/each}
        </div>
    {/if}

    {#if !showResult && activePhase === 'timeline'}
        <button
            type="button"
            onclick={formatTimeline}
            class="flex h-10 shrink-0 items-center gap-2 rounded-full bg-(--theme-card-bg) px-3 text-sm text-(--theme-card-text)"
            title="自动格式化"
        >
            <Icon icon="mdi:auto-fix" class="size-5" />
            <span class="hidden one-line @[820px]:inline">格式化</span>
        </button>
        <button
            type="button"
            onclick={toggleQuickMode}
            class="flex h-10 shrink-0 items-center gap-2 rounded-full px-3 text-sm {getQuickMode()
                ? 'bg-(--theme-accent-bg) text-(--theme-accent-text-on-bg)'
                : 'bg-(--theme-card-bg) text-(--theme-card-text)'}"
            title="快速排轴"
        >
            <Icon icon="mdi:keyboard-outline" class="size-5" />
            <span class="hidden one-line @[820px]:inline">快速排轴</span>
        </button>
    {/if}

    {#if !showResult && activePhase === 'config'}
        <button
            type="button"
            onclick={() => openSubstatLibrary()}
            disabled={phaseLocked}
            class="flex h-10 shrink-0 items-center gap-2 rounded-full bg-(--theme-card-bg) px-3 text-sm text-(--theme-card-text) disabled:opacity-35"
            title="快速词条方案"
        >
            <Icon icon="mdi:clipboard-text-outline" class="size-5" />
            <span class="hidden one-line @[820px]:inline">词条方案</span>
        </button>
    {/if}

    {#if !showResult && activePhase === 'calculation'}
        <button
            type="button"
            onclick={() => {
                const next = getScrollAxisDefault() === 'vertical' ? 'horizontal' : 'vertical'
                setScrollAxisDefault(next)
                addToast(next === 'horizontal' ? '默认横向滚动' : '默认纵向滚动', 'success')
            }}
            class="flex h-10 shrink-0 items-center gap-2 rounded-full px-3 text-sm {getScrollAxisDefault() ===
            'horizontal'
                ? 'bg-(--theme-accent-bg) text-(--theme-accent-text-on-bg)'
                : 'bg-(--theme-card-bg) text-(--theme-card-text)'}"
            title="默认滚动方向"
        >
            <Icon
                icon={getScrollAxisDefault() === 'horizontal' ? 'mdi:arrow-right-bold' : 'mdi:arrow-down'}
                class="size-5"
            />
            <span class="hidden one-line @[820px]:inline">滚动方向</span>
        </button>
        <span class="hidden shrink-0 text-xs text-(--theme-card-text)/35 @[1080px]:inline"
            >Ctrl 临时换向，Shift 持久换向</span
        >
    {/if}

    <div class="flex-1"></div>

    {#if showUndoRedo}
        <button
            type="button"
            onclick={handleUndo}
            disabled={undoDisabled}
            class="flex size-10 shrink-0 items-center justify-center rounded-full bg-(--theme-card-bg) text-(--theme-card-text) disabled:opacity-30"
            title={undoTitle}
        >
            <Icon icon="mdi:undo-variant" class="size-5" />
        </button>
        <button
            type="button"
            onclick={handleRedo}
            disabled={redoDisabled}
            class="flex size-10 shrink-0 items-center justify-center rounded-full bg-(--theme-card-bg) text-(--theme-card-text) disabled:opacity-30"
            title="重做"
        >
            <Icon icon="mdi:redo-variant" class="size-5" />
        </button>
    {/if}

    {#if showResult}
        <button
            type="button"
            onclick={onrefresh}
            class="flex h-10 shrink-0 items-center gap-2 rounded-full bg-(--theme-accent-bg) px-3 text-sm text-(--theme-accent-text-on-bg)"
            title="刷新结果"
        >
            <Icon icon="mdi:refresh" class="size-5" />
            <span class="hidden one-line @[820px]:inline">刷新</span>
        </button>
    {/if}

    {#if !showResult}
        <button
            type="button"
            onclick={onLockToggle}
            disabled={!phaseLocked && !canLock}
            class="flex h-10 shrink-0 items-center gap-2 rounded-full px-3 text-sm {phaseLocked
                ? 'bg-(--theme-accent-bg) text-(--theme-accent-text-on-bg)'
                : 'bg-(--theme-card-bg) text-(--theme-card-text)'} disabled:opacity-30"
            title={phaseLocked ? '解锁' : '锁定'}
        >
            <Icon icon={phaseLocked ? 'mdi:lock-open-variant-outline' : 'mdi:lock-outline'} class="size-5" />
            <span class="hidden one-line @[820px]:inline">{phaseLocked ? '解锁' : '锁定'}</span>
        </button>
    {/if}
</div>
