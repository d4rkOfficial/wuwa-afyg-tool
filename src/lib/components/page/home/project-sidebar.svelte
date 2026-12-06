<script lang="ts">
    import { untrack } from 'svelte'
    import Icon from '@iconify/svelte'
    import ContextMenu from '$lib/components/layout/context-menu.svelte'
    import QuickLookupContent from '$lib/components/page/home/quick-lookup/quick-lookup-content.svelte'
    import AiAssistant from '$lib/components/page/home/settings/ai-assistant.svelte'
    import type { Project, PhaseKey, CharSlot } from '$lib/types/project'
    import { getActiveId as getActiveThemeId } from '$lib/theme'
    import { getCharElementMap } from '$lib/data/char-elements.svelte'
    import { getSidebarActions } from '$lib/data/interaction-prefs.svelte'
    import { shortName } from '$lib/utils/character'
    import { slide } from 'svelte/transition'
    import { MOTION_MS, slideParams } from '$lib/utils/motion'
    import favicon from '$lib/assets/favicon.svg'
    import { getShareState, shareCooldownLabel, refreshShareCooldown, getReopenableShare } from '$lib/data/share.svelte'
    import type { ShareSnapshot } from '$lib/data/share.utils'
    import type { ComponentsProps } from '$lib/types'
    import { mergeClass } from '$lib/utils/component-style'

    interface Props extends ComponentsProps {
        projects: Project[]
        activeId: string
        width?: number
        dragging?: boolean
        sidebarLookupOpen?: boolean
        sidebarAiOpen?: boolean
        sidebarWide?: boolean
        team?: [CharSlot, CharSlot, CharSlot]
        /** @desc 当前阶段是否锁定（透传给速查右键菜单） */
        locked?: boolean
        onToggleSidebarLookup?: () => void
        onToggleSidebarAi?: () => void
        onExpandSidebar?: () => void
        onactivity?: () => void
        viewPhase?: string
        viewShowResult?: boolean
        onRequestView?: (phase: string) => void
        /** @desc 底部操作区（新建 / 从本地导入 / 从工坊下载）；显示与否由「设置-交互相关」开关控制，默认开启 */
        oncreate: () => void
        onimport: () => void
        onhome: () => void
        onworkshop: () => void
        onshare: (id: string) => void
        onrename: (id: string) => void
        onclone: (id: string) => void
        onexport: (id: string) => void
        onarchive: (id: string) => void
        ondelete: (id: string) => void
        onselect: (id: string) => void
    }

    let {
        projects,
        activeId,
        width = 240,
        dragging = false,
        sidebarLookupOpen = false,
        sidebarAiOpen = false,
        sidebarWide = false,
        team,
        locked = false,
        onToggleSidebarLookup,
        onToggleSidebarAi,
        onExpandSidebar,
        onactivity,
        viewPhase = 'team',
        viewShowResult = false,
        onRequestView,
        oncreate,
        onimport,
        onhome,
        onworkshop,
        onshare,
        onrename,
        onclone,
        onexport,
        onarchive,
        ondelete,
        onselect,
        class: className,
        style: styleProp
    }: Props = $props()

    let ctxMenuOpen = $state(false)
    let ctxX = $state(0)
    let ctxY = $state(0)
    let ctxTargetId = $state<string | null>(null)
    /** @desc 右键目标就是刚分享过的工程时，冷却期内仍可点开分享弹窗（链接与二维码已就绪） */
    let ctxShareSnapshot = $state<ShareSnapshot | null>(null)
    let expandedKeys = $state<Set<string>>(new Set())
    let hoveredHeaderKey = $state<string | null>(null)
    let surfaceRadius = 6

    let compact = $derived(width <= 144)
    /** @desc 侧栏偏窄时隐藏顶部「椰果工具箱」标题文本（仅留图标），避免与右侧按钮挤在一起 */
    let showTitle = $derived(width >= 233)
    /** @desc 速查页占满主体（非紧凑 + 速查开启）；紧凑模式仅显示图标栏 */
    let lookupPage = $derived(sidebarLookupOpen && !compact)
    let aiPage = $derived(sidebarAiOpen && !compact)

    function handleContextMenu(e: MouseEvent, id: string) {
        e.preventDefault()
        ctxTargetId = id
        ctxX = e.clientX
        ctxY = e.clientY
        // 每次右键重新取：过期判定依赖当前时间，不能靠 derived 缓存
        ctxShareSnapshot = getReopenableShare(id)
        ctxMenuOpen = true
    }

    let shareStateRef = $derived(getShareState())
    /** @desc 分享频率限制：冷却中禁用分享菜单项并显示剩余时间 */
    let shareCoolingDown = $derived(shareStateRef.cooldownRemaining > 0)
    let shareDisabled = $derived(shareCoolingDown && !ctxShareSnapshot)

    let ctxMenuItems = $derived([
        {
            label: '重命名',
            icon: 'mdi:rename-outline',
            action: () => {
                if (ctxTargetId) onrename(ctxTargetId)
            }
        },
        {
            label: '复制',
            icon: 'mdi:content-copy',
            action: () => {
                if (ctxTargetId) onclone(ctxTargetId)
            }
        },
        {
            label: '导出',
            icon: 'mdi:file-export',
            action: () => {
                if (ctxTargetId) onexport(ctxTargetId)
            }
        },
        ...(shareStateRef.available
            ? [
                  {
                      label: shareDisabled ? `分享（${shareCooldownLabel()}）` : '分享',
                      icon: 'mdi:share-variant',
                      disabled: shareDisabled,
                      action: () => {
                          if (!ctxTargetId || shareDisabled) return
                          onshare(ctxTargetId)
                      }
                  }
              ]
            : []),
        {
            label: '归档',
            icon: 'mdi:archive-outline',
            action: () => {
                if (ctxTargetId) onarchive(ctxTargetId)
            }
        },
        {
            label: '删除',
            icon: 'mdi:delete-outline',
            action: () => {
                if (ctxTargetId) ondelete(ctxTargetId)
            }
        }
    ])

    let currentTheme = $derived(getActiveThemeId())
    /**
     * @desc 统一圆角（px），只给**两处 SVG 占位图标**的 `<rect rx>` 用。
     * 为什么这里不用 CSS 变量：`rx` 是 SVG 的**几何属性**，属性值写不了 `var()`；
     * 而把它当 CSS 属性（`rect { rx: var(…) }`）在部分浏览器上还没支持，会静默退回直角。
     * 其余 DOM 一律走 `layout.css` 的 `sf-radius` / 未分层圆角规则，不要在这里扩散。
     */

    function selectProject(id: string) {
        onselect(id)
    }

    let charElementMap = $derived(getCharElementMap())

    let activeGroupKey = $derived.by(() => {
        const p = projects.find((p) => p.id === activeId)
        return p?.lockedTeamKey ?? null
    })

    /** 队伍渐变图标的单色分量：属性色，mixPct>0 时按比例与黑/白混合（暗色主题加深、亮色主题提亮） */
    const teamStopColor = (name: string, mixPct: number): string => {
        const el = name ? charElementMap[name] : undefined
        const base = el ? `var(--theme-element-${el})` : 'var(--theme-muted-text)'
        if (mixPct <= 0) return base
        const mixColor = currentTheme === 'light' ? 'var(--theme-mask-paper)' : 'var(--theme-mask-ink)'
        return `color-mix(in srgb, ${base} ${100 - mixPct}%, ${mixColor})`
    }

    interface TeamGroup {
        key: string
        displayNames: string[]
        projects: Project[]
    }

    let grouped = $derived.by(() => {
        const map = new Map<string, TeamGroup>()
        const raw: Project[] = []

        for (const p of projects) {
            if (p.archived) continue
            if (p.lockedTeamKey) {
                if (!map.has(p.lockedTeamKey)) {
                    map.set(p.lockedTeamKey, {
                        key: p.lockedTeamKey,
                        displayNames: p.lockedTeamNames ?? [],
                        projects: []
                    })
                }
                map.get(p.lockedTeamKey)!.projects.push(p)
            } else {
                raw.push(p)
            }
        }

        const sortedGroups = [...map.values()].sort((a, b) => b.projects[0].createdAt - a.projects[0].createdAt)
        raw.sort((a, b) => b.createdAt - a.createdAt)

        return { groups: sortedGroups, ungrouped: raw }
    })

    let prevGroupKey = $state<string | null>(untrack(() => activeGroupKey))

    $effect(() => {
        const current = activeGroupKey
        if (current === prevGroupKey) return
        prevGroupKey = current
        // 手风琴：活动工程的分组 key 变化时（切换活动工程，或锁定 team 后从未分组进入队伍文件夹），
        // 展开 / 切换到其所属队伍文件夹
        if (current && !expandedKeys.has(current)) {
            untrack(() => {
                expandedKeys = new Set([current])
            })
        }
    })

    function toggleGroup(key: string) {
        // 手风琴：每次只展开一个队伍文件夹（已在展开则收起，否则替换为新展开项）
        expandedKeys = expandedKeys.has(key) ? new Set() : new Set([key])
    }
</script>

<aside
    data-sf="sidebar"
    class={mergeClass(['glass flex h-dvh shrink-0 flex-col overflow-hidden rounded-r-2xl', className])}
    style="width: {width}px;{dragging
        ? ''
        : ' transition: width var(--motion-hover) var(--ease-out);'} color: var(--theme-sidebar-text); {styleProp ||
        ''}"
    oncontextmenu={(e) => e.preventDefault()}
    onpointermove={() => onactivity?.()}
    onpointerdown={() => onactivity?.()}
    onwheel={() => onactivity?.()}
    onkeydown={() => onactivity?.()}
>
    <div class="flex items-center gap-2 rounded-xl p-2">
        <button
            type="button"
            onclick={onhome}
            class="flex min-w-0 items-center gap-2 rounded-xl p-0.5 text-left transition-colors hover:bg-(--theme-sidebar-text)/6"
            title="返回工作台"
        >
            <span class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-(--theme-card-bg)">
                <img src={favicon} alt="椰果工具箱" class="size-6" />
            </span>
            {#if showTitle}<span class="one-line shrink-0 text-sm font-semibold">椰果工具箱</span>{/if}
        </button>
        <span class="flex-1"></span>
        {#if !compact}
            {#if activeId}
                <button
                    type="button"
                    onclick={() => onToggleSidebarLookup?.()}
                    class="flex size-9 items-center justify-center rounded-full {sidebarLookupOpen
                        ? 'bg-(--theme-accent-bg) text-(--theme-accent-text-on-bg)'
                        : 'text-(--theme-sidebar-text)/55 hover:bg-(--theme-card-bg)'}"
                    title="速查"
                >
                    <Icon icon="mdi:book-search-outline" class="size-5" />
                </button>
            {/if}
            <button
                type="button"
                onclick={() => onToggleSidebarAi?.()}
                class="flex size-9 items-center justify-center rounded-full {sidebarAiOpen
                    ? 'bg-(--theme-accent-bg) text-(--theme-accent-text-on-bg)'
                    : 'text-(--theme-sidebar-text)/55 hover:bg-(--theme-card-bg)'}"
                title="AI 助手"
            >
                <Icon icon="mdi:robot-outline" class="size-5" />
            </button>
        {/if}
    </div>

    {#if compact}
        <div class="flex flex-col items-center gap-2 px-2 pb-2">
            {#if activeId}
                <button
                    type="button"
                    onclick={() => onToggleSidebarLookup?.()}
                    class="flex size-10 items-center justify-center rounded-full bg-(--theme-card-bg) text-(--theme-sidebar-text)/70"
                    title="速查"
                >
                    <Icon icon="mdi:book-search-outline" class="size-5" />
                </button>
            {/if}
            <button
                type="button"
                onclick={() => onToggleSidebarAi?.()}
                class="flex size-10 items-center justify-center rounded-full bg-(--theme-card-bg) text-(--theme-sidebar-text)/70"
                title="AI 助手"
            >
                <Icon icon="mdi:robot-outline" class="size-5" />
            </button>
            <button
                type="button"
                onclick={() => onExpandSidebar?.()}
                class="flex size-10 items-center justify-center rounded-full bg-(--theme-card-bg) text-(--theme-sidebar-text)/70"
                title="展开侧栏"
            >
                <Icon icon="mdi:arrow-expand" class="size-5" />
            </button>
        </div>
    {:else if aiPage}
        <div class="min-h-0 flex-1 p-2 pt-0">
            <AiAssistant embedded {viewPhase} {viewShowResult} {onRequestView} />
        </div>
    {:else if lookupPage && team}
        <div class="flex min-h-0 flex-1 flex-col p-2 pt-0">
            <QuickLookupContent
                {team}
                {locked}
                showCustomHitOption={false}
                tabBarPosition="bottom"
                onclose={onToggleSidebarLookup}
            />
        </div>
    {:else}
        <div class="theme-scrollbar min-h-0 flex-1 space-y-3 overflow-y-auto p-2 pt-0">
            {#each grouped.groups as group, i (group.key)}
                <div class="bento-flat overflow-hidden p-2">
                    <div
                        data-press=""
                        class="flex w-full cursor-pointer items-center gap-2 rounded-xl px-2 py-2 text-sm font-medium transition-colors {group.key ===
                        activeGroupKey
                            ? 'bg-(--theme-card-bg-focused) text-(--theme-sidebar-text)'
                            : 'text-(--theme-sidebar-text)/65 hover:bg-(--theme-card-bg) hover:text-(--theme-sidebar-text)'}"
                        onclick={() => toggleGroup(group.key)}
                        onmouseenter={() => (hoveredHeaderKey = group.key)}
                        onmouseleave={() => (hoveredHeaderKey = null)}
                    >
                        <svg viewBox="0 0 16 16" class="size-6 shrink-0">
                            <defs>
                                <linearGradient id="teamGrad-{i}" x1="0" y1="0" x2="1" y2="1">
                                    <stop
                                        offset="0%"
                                        style={`stop-color: ${teamStopColor(group.displayNames[0] ?? '', 0)}`}
                                    />
                                    <stop
                                        offset="50%"
                                        style={`stop-color: ${teamStopColor(group.displayNames[1] ?? '', 25)}`}
                                    />
                                    <stop
                                        offset="100%"
                                        style={`stop-color: ${teamStopColor(group.displayNames[2] ?? '', 25)}`}
                                    />
                                </linearGradient>
                            </defs>
                            <rect x="0" y="0" width="16" height="16" rx={surfaceRadius} fill={`url(#teamGrad-${i})`} />
                        </svg>
                        {#if !compact}
                            <span class="flex min-w-0 flex-1 items-center gap-1">
                                {#each group.displayNames as name, idx (idx)}
                                    {#if idx > 0}<span class="shrink-0 text-(--theme-sidebar-text)/35">/</span>{/if}
                                    <span class="one-line">{shortName(name)}</span>
                                {/each}
                            </span>
                            <Icon
                                icon={expandedKeys.has(group.key) ? 'mdi:chevron-down' : 'mdi:chevron-right'}
                                class="size-5 shrink-0 text-(--theme-sidebar-text)/40"
                            />
                        {/if}
                    </div>
                    {#if expandedKeys.has(group.key)}
                        <div transition:slide|local={slideParams(MOTION_MS.base)} class="mt-2 space-y-2">
                            {#each group.projects as project (project.id)}
                                <div
                                    data-press=""
                                    onclick={() => selectProject(project.id)}
                                    oncontextmenu={(e) => handleContextMenu(e, project.id)}
                                    class={[
                                        'flex w-full cursor-pointer items-center rounded-xl px-3 py-2.5 text-sm transition-colors',
                                        compact ? 'justify-center' : 'gap-2',
                                        project.id === activeId
                                            ? 'bg-(--theme-accent-bg) text-(--theme-accent-text-on-bg)'
                                            : 'bg-(--theme-card-bg) text-(--theme-sidebar-text)/70 hover:bg-(--theme-card-bg-focused) hover:text-(--theme-sidebar-text)'
                                    ].join(' ')}
                                >
                                    {#if compact}
                                        <span
                                            class="flex size-7 items-center justify-center rounded-lg bg-(--theme-sidebar-text)/10 text-xs"
                                        >
                                            {project.name[0]}
                                        </span>
                                    {:else}
                                        <span class="one-line flex-1">{project.name}</span>
                                    {/if}
                                </div>
                            {/each}
                        </div>
                    {/if}
                </div>
            {/each}

            {#if grouped.ungrouped.length > 0}
                <div class="bento-flat space-y-2 p-2">
                    <div
                        class="flex w-full items-center gap-2 rounded-xl px-2 py-2 text-sm font-medium text-(--theme-sidebar-text)/55"
                    >
                        <svg viewBox="0 0 16 16" class="size-6 shrink-0">
                            <rect
                                x="0"
                                y="0"
                                width="16"
                                height="16"
                                rx={surfaceRadius}
                                fill="color-mix(in srgb, var(--theme-sidebar-text) 45%, transparent)"
                            />
                        </svg>
                        {#if !compact}<span class="one-line flex-1">未锁定编队</span>{/if}
                    </div>
                    {#each grouped.ungrouped as project (project.id)}
                        <div
                            data-press=""
                            onclick={() => selectProject(project.id)}
                            oncontextmenu={(e) => handleContextMenu(e, project.id)}
                            class={[
                                'flex w-full cursor-pointer items-center rounded-xl px-3 py-2.5 text-sm transition-colors',
                                compact ? 'justify-center' : 'gap-2',
                                project.id === activeId
                                    ? 'bg-(--theme-accent-bg) text-(--theme-accent-text-on-bg)'
                                    : 'bg-(--theme-card-bg) text-(--theme-sidebar-text)/70 hover:bg-(--theme-card-bg-focused) hover:text-(--theme-sidebar-text)'
                            ].join(' ')}
                        >
                            {#if compact}
                                <span
                                    class="flex size-7 items-center justify-center rounded-lg bg-(--theme-sidebar-text)/10 text-xs"
                                >
                                    {project.name[0]}
                                </span>
                            {:else}
                                <span class="one-line flex-1">{project.name}</span>
                            {/if}
                        </div>
                    {/each}
                </div>
            {/if}

            {#if grouped.groups.length === 0 && grouped.ungrouped.length === 0}
                <button
                    type="button"
                    onclick={oncreate}
                    class="bento-flat flex w-full flex-col items-center justify-center gap-3 p-6 text-(--theme-sidebar-text)/55"
                >
                    <Icon icon="mdi:folder-plus-outline" class="size-8 text-(--theme-accent-text)" />
                    <span class="one-line text-sm">新建工程</span>
                </button>
            {/if}
        </div>
    {/if}

    {#if !compact && !aiPage && !lookupPage && getSidebarActions()}
        <div class="shrink-0 p-2 pt-0">
            <div class="bento-flat grid gap-1 p-2">
                {#if compact}
                    <button
                        type="button"
                        onclick={oncreate}
                        class="flex h-10 items-center justify-center rounded-full bg-(--theme-card-bg) text-(--theme-sidebar-text)"
                        title="新建工程"
                    >
                        <Icon icon="mdi:plus" class="size-5" />
                    </button>
                    <button
                        type="button"
                        onclick={onimport}
                        class="flex h-10 items-center justify-center rounded-full bg-(--theme-card-bg) text-(--theme-sidebar-text)"
                        title="从本地导入"
                    >
                        <Icon icon="mdi:file-import-outline" class="size-5" />
                    </button>
                    <button
                        type="button"
                        onclick={onworkshop}
                        class="flex h-10 items-center justify-center rounded-full bg-(--theme-card-bg) text-(--theme-sidebar-text)"
                        title="从工坊下载"
                    >
                        <Icon icon="mdi:storefront-outline" class="size-5" />
                    </button>
                {:else}
                    <button
                        type="button"
                        onclick={oncreate}
                        class="flex h-10 items-center gap-2 rounded-xl bg-(--theme-accent-bg) px-3 text-sm font-medium text-(--theme-accent-text-on-bg)"
                    >
                        <Icon icon="mdi:plus" class="size-5" />
                        <span class="one-line">新建工程</span>
                    </button>
                    <button
                        type="button"
                        onclick={onimport}
                        class="flex h-10 items-center gap-2 rounded-xl bg-(--theme-card-bg) px-3 text-sm text-(--theme-sidebar-text)"
                    >
                        <Icon icon="mdi:file-import-outline" class="size-5" />
                        <span class="one-line">本地导入</span>
                    </button>
                    <button
                        type="button"
                        onclick={onworkshop}
                        class="flex h-10 items-center gap-2 rounded-xl bg-(--theme-card-bg) px-3 text-sm text-(--theme-sidebar-text)"
                    >
                        <Icon icon="mdi:storefront-outline" class="size-5" />
                        <span class="one-line">工坊下载</span>
                    </button>
                {/if}
            </div>
        </div>
    {/if}
</aside>

<ContextMenu x={ctxX} y={ctxY} items={ctxMenuItems} open={ctxMenuOpen} onclose={() => (ctxMenuOpen = false)} />
