<script lang="ts">
    import { tick } from 'svelte'
    import Icon from '@iconify/svelte'
    import type { ComponentsProps } from '$lib/types'
    import type { Project, PhaseKey } from '$lib/types/project'
    import { canEditPhase, getPhaseOrder } from '$lib/data/project.svelte'
    import Modal from '$lib/components/layout/modal.svelte'
    import {
        WS_ICON,
        WS_LABEL,
        getWsTarget,
        getWsStatus,
        getWsUrl,
        getWsLastError,
        getWsToolCount,
        getWsRecentTools,
        disconnectWs,
        connectWs,
        pushState
    } from '$lib/ws-remote/ws-remote.svelte'
    import { getPanelsState } from '$lib/ai/panels.svelte'
    import WsStatusChip from './ws-status-chip.svelte'

    interface PhaseTab {
        key: PhaseKey
        label: string
        locked: boolean
        disabled: boolean
    }

    const TAB_LABELS: Record<PhaseKey, string> = {
        team: '编队',
        timeline: '排轴',
        buff: '增益',
        calculation: '拉表',
        config: '配置'
    }

    interface Props extends ComponentsProps {
        project: Project
        active: PhaseKey
        onchange: (key: PhaseKey) => void
        showResult?: boolean
        resultEnabled?: boolean
        onresult?: () => void
        onunlock?: (key: PhaseKey) => void
        onlock?: (key: PhaseKey) => void
    }

    let {
        project,
        active,
        onchange,
        showResult = false,
        resultEnabled = false,
        onresult,
        onunlock,
        onlock,
        class: className,
        style: styleProp
    }: Props = $props()

    let barEl: HTMLDivElement | undefined = $state()
    let tabRefs: Record<string, HTMLElement | null> = {}
    let indicator = $state({ left: 0, top: 0, width: 0, height: 0 })
    let tabs = $derived<PhaseTab[]>(
        getPhaseOrder().map((key) => ({
            key,
            label: TAB_LABELS[key],
            locked: project.phases[key]?.locked === true,
            disabled: !canEditPhase(project, key)
        }))
    )

    let wsTarget = $derived(getWsTarget())
    let wsStatus = $derived(getWsStatus())
    let wsUrl = $derived(getWsUrl())
    let wsLastError = $derived(getWsLastError())
    let wsToolCount = $derived(getWsToolCount())
    let wsRecentTools = $derived(getWsRecentTools())
    let wsModal = $state(false)

    const scrollToActive = () => {
        void tick().then(() => {
            const el = barEl?.querySelector<HTMLElement>('[data-phase-active="true"]')
            el?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' })
        })
    }

    $effect(() => {
        active
        showResult
        tabs.length
        void tick().then(() => {
            scrollToActive()
            const key = showResult ? 'result' : active
            const el = tabRefs[key]
            if (!el) return
            indicator = {
                left: el.offsetLeft,
                top: el.offsetTop,
                width: el.offsetWidth,
                height: el.offsetHeight
            }
        })
    })

    $effect(() => {
        if (getWsStatus() !== 'connected') return
        project.id
        project.phases.team?.locked
        project.phases.timeline?.locked
        project.phases.buff?.locked
        project.phases.calculation?.locked
        project.phases.config?.locked
        active
        showResult
        getPanelsState()
        pushState()
    })
</script>

<div data-sf="toolbar" class="glass flex items-center gap-2 rounded-2xl px-3 py-2 {className}" style={styleProp}>
    <div bind:this={barEl} class="relative flex min-w-0 flex-1 gap-1 overflow-x-auto hide-scrollbar">
        <span
            aria-hidden="true"
            class="pointer-events-none absolute z-0 rounded-full bg-(--theme-accent-bg)"
            style="left: 0; top: {indicator.top}px; width: {indicator.width}px; height: {indicator.height}px; opacity: {indicator.width >
            0
                ? 1
                : 0}; transform: translateX({indicator.left}px); transition: transform var(--motion-tab) var(--ease-out), width var(--motion-tab) var(--ease-out), opacity var(--motion-fast) var(--ease-out);"
        ></span>
        {#each tabs as tab (tab.key)}
            {@const isActive = !showResult && active === tab.key}
            <button
                type="button"
                bind:this={tabRefs[tab.key]}
                data-phase-active={isActive}
                data-press="none"
                onclick={() => !tab.disabled && onchange(tab.key)}
                disabled={tab.disabled}
                title={tab.disabled ? '等待上一阶段锁定' : tab.label}
                class="relative z-1 flex shrink-0 items-center gap-1.5 rounded-full px-4 py-2 text-sm font-medium transition-colors {isActive
                    ? 'text-(--theme-accent-text-on-bg)'
                    : tab.disabled
                      ? 'cursor-not-allowed text-(--theme-tabs-text)/40'
                      : 'text-(--theme-tabs-text)/60 hover:bg-(--theme-card-bg-focused) hover:text-(--theme-tabs-text)'}"
            >
                {#if tab.locked}
                    <span
                        data-press=""
                        role="button"
                        tabindex="0"
                        onclick={(e) => {
                            e.stopPropagation()
                            onunlock?.(tab.key)
                        }}
                        onkeydown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                                e.stopPropagation()
                                onunlock?.(tab.key)
                            }
                        }}
                        class="inline-block"
                        title="解锁"
                    >
                        <Icon icon="mdi:lock" class="size-4" />
                    </span>
                {:else if tab.disabled}
                    <Icon icon="mdi:lock-outline" class="size-4 opacity-40" />
                {:else if isActive}
                    <span
                        data-press=""
                        role="button"
                        tabindex="0"
                        onclick={(e) => {
                            e.stopPropagation()
                            onlock?.(tab.key)
                        }}
                        onkeydown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                                e.stopPropagation()
                                onlock?.(tab.key)
                            }
                        }}
                        class="inline-block"
                        title="锁定"
                    >
                        <Icon icon="mdi:lock-open-outline" class="size-4 opacity-70" />
                    </span>
                {:else}
                    <span title="未锁定" class="inline-flex">
                        <Icon icon="mdi:lock-open-outline" class="size-4 opacity-45" />
                    </span>
                {/if}
                <span class="one-line">{tab.label}</span>
            </button>
        {/each}
        <button
            type="button"
            bind:this={tabRefs.result}
            data-phase-active={showResult}
            onclick={onresult}
            disabled={!resultEnabled}
            title={resultEnabled ? '结果' : '请先锁定配置'}
            class="relative z-1 flex shrink-0 items-center gap-1.5 rounded-full px-4 py-2 text-sm font-medium transition-colors {showResult
                ? 'text-(--theme-accent-text-on-bg)'
                : resultEnabled
                  ? 'text-(--theme-tabs-text)/60 hover:bg-(--theme-card-bg-focused) hover:text-(--theme-tabs-text)'
                  : 'cursor-not-allowed text-(--theme-tabs-text)/40'}"
        >
            <Icon icon="mdi:chart-box-outline" class="size-4" />
            <span class="one-line">结果</span>
        </button>
    </div>

    {#if wsTarget}
        <button
            type="button"
            onclick={() => (wsModal = true)}
            class="flex size-10 shrink-0 items-center justify-center rounded-full bg-(--theme-card-bg) text-(--theme-tabs-text)"
            title="WS 远程接管"
        >
            <Icon icon={WS_ICON[wsStatus]} class="size-5" />
        </button>
    {/if}
</div>

<Modal open={wsModal} onclose={() => (wsModal = false)} style="max-width: min(92vw, 520px);">
    {#snippet title()}
        <div class="flex items-center justify-between gap-3 pr-2">
            <span class="flex items-center gap-2 text-base font-semibold">
                <Icon icon={WS_ICON[wsStatus]} class="size-5 text-(--theme-accent-text)" />
                <span class="one-line">WS 远程接管</span>
            </span>
            <WsStatusChip />
        </div>
    {/snippet}

    <div class="grid gap-3 rounded-xl border border-(--theme-card-border) bg-(--theme-input-bg) p-4 text-sm">
        <div class="flex items-center justify-between gap-3">
            <span class="shrink-0 text-(--theme-modal-text)/55">地址</span>
            <span class="min-w-0 one-line text-(--theme-modal-text)">{wsUrl || wsTarget}</span>
        </div>
        <div class="flex items-center justify-between gap-3">
            <span class="shrink-0 text-(--theme-modal-text)/55">工具</span>
            <span class="text-(--theme-modal-text)">{wsToolCount}</span>
        </div>
        {#if wsLastError && wsStatus !== 'connected'}
            <div class="one-line text-(--theme-danger-text)">{wsLastError}</div>
        {/if}
    </div>

    {#if wsRecentTools.length > 0}
        <div class="mt-3 grid gap-2 rounded-xl border border-(--theme-card-border) bg-(--theme-input-bg) p-3">
            {#each wsRecentTools.slice(0, 6) as tool (tool.time)}
                <div class="flex items-center justify-between gap-3 text-xs">
                    <span class="min-w-0 one-line text-(--theme-modal-text)">{tool.tool}</span>
                    <span class="shrink-0 tabular-nums text-(--theme-modal-text)/45">{tool.ok ? 'OK' : 'FAIL'}</span>
                </div>
            {/each}
        </div>
    {/if}

    {#snippet footer()}
        <div class="flex gap-2 pt-4">
            <button
                type="button"
                onclick={() => disconnectWs()}
                class="h-11 flex-1 rounded-full border border-(--theme-card-border) text-sm text-(--theme-modal-text)"
            >
                <span class="one-line">断开</span>
            </button>
            <button
                type="button"
                onclick={() => connectWs(wsTarget)}
                class="h-11 flex-1 rounded-full bg-(--theme-accent-bg) text-sm text-(--theme-accent-text-on-bg)"
            >
                <span class="one-line">重连</span>
            </button>
        </div>
    {/snippet}
</Modal>
