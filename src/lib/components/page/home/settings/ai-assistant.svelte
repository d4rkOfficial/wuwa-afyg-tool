<script lang="ts">
    /**
     * @desc AI 助手侧边栏：交互分组（一次发送到下一次发送为一次交互）、步骤卡片、整体收起、
     * 提问/表格卡、持久化同意卡、HTML 绘制块、会话历史与上下文面板。
     */
    import { onMount, tick, untrack } from 'svelte'
    import Icon from '@iconify/svelte'
    import Button from '$lib/components/ui/button.svelte'
    import Modal from '$lib/components/layout/modal.svelte'
    import { runAiTurn, type SessionEvent } from '$lib/ai/session'
    import { loadAiConfig } from '$lib/ai/config.svelte'
    import { loadGenPrefs } from '$lib/data/ai-prefs.svelte'
    import { loadSkills } from '$lib/data/ai-skills.svelte'
    import {
        createAiSession,
        deleteAiSession,
        getActiveAiSession,
        getAiSessions,
        loadAiChatSessions,
        saveActiveAiSession,
        selectAiSession,
        getActiveAiSessionId
    } from '$lib/data/ai-sessions.svelte'
    import { getActiveProject, updateCalculation, getPhaseOrder } from '$lib/data/project.svelte'
    import { notifyCalcUpdate, getCalcState } from '$lib/project/calculation.store.svelte'
    import { resolveAiConfig } from '$lib/ai/session-overrides.svelte'
    import { applyCompaction, planCompaction, summarizeMessages } from '$lib/ai/compaction'
    import { AiClientError, type ChatMessage } from '$lib/ai/client'
    import type { AskRequest, AskResult } from '$lib/ai/tools/ask-user.types'
    import { resetPersistConsent, type PersistKind } from '$lib/ai/persist-consent'
    import { clearTempNotesForActiveSession, loadNotes } from '$lib/data/ai-notes.svelte'
    import { loadSandboxSnippets } from '$lib/data/ai-sandbox.svelte'
    import type { DocumentAttachment } from '$lib/ai/documents'
    import type { AssistantActivity, ChatInteraction } from '$lib/ai/chat-types'
    import { INTERACTION_ACTIVITY_LIMIT, INTERACTION_PAGE_SIZE } from '$lib/ai/chat-types'
    import {
        describeTurnPhase,
        getAiSessionId,
        getGoal,
        getGoalContinuations,
        getLastTurnSummary,
        getSessionUsage,
        getTurnRuntime,
        getWorkSummary,
        isGoalActive,
        recordCompaction,
        resetAiSessionState
    } from '$lib/ai/turn-state.svelte'
    import { formatDuration, summarizeTurn } from '$lib/ai/token-usage'
    import { MOTION_MS } from '$lib/utils/motion'
    import { addToast } from '$lib/data/toast.svelte'
    import AiComposer from './ai-composer.svelte'
    import AiContextPanel from './ai-context-panel.svelte'
    import AiSessionsModal from './ai-sessions-modal.svelte'
    import AskUserCard from './ask-user-card.svelte'
    import { cancelResultOf, settleOnce } from './ask-user-card.utils'
    import AiActivityView from './ai-activity-view.svelte'
    import {
        appendCompactionActivity,
        appendHtmlActivity,
        appendNotice,
        applyAiDelta,
        applyToolEventToActivities,
        createInteraction
    } from './ai-tools.utils'
    import type { ComponentsProps } from '$lib/types'

    interface Props extends ComponentsProps {
        embedded?: boolean
        viewPhase?: string
        viewShowResult?: boolean
        onRequestView?: (phase: string) => void
    }

    let {
        embedded = true,
        viewPhase = 'team',
        viewShowResult = false,
        onRequestView,
        class: className,
        style: styleProp
    }: Props = $props()

    const VIEW_LABELS: Record<string, string> = {
        team: '编队',
        timeline: '排轴',
        buff: '增益',
        calculation: '拉表',
        config: '配置',
        result: '结果'
    }

    interface AskCardState {
        request: AskRequest
        resolve: (result: AskResult) => void
    }
    interface ConsentCardState {
        kind: PersistKind
        detail: string
        resolve: (ok: boolean) => void
    }

    let busy = $state(false)
    let messages = $state<ChatMessage[]>([])
    let interactions = $state<ChatInteraction[]>([])
    let sessionsOpen = $state(false)
    let previewImage = $state<string | null>(null)
    let sessionsReady = $state(false)
    let statusOpen = $state(false)
    let abortCtrl = $state<AbortController | null>(null)
    let compacting = $state(false)
    let askCard = $state.raw<AskCardState | null>(null)
    let consentCard = $state.raw<ConsentCardState | null>(null)
    let visibleInteractions = $state(INTERACTION_PAGE_SIZE)
    let activityLimits = $state<Record<string, number>>({})
    let bodyEl: HTMLDivElement | undefined = $state()
    let composerAnchor = $state<HTMLDivElement | undefined>()
    let pendingComposerMove = false
    let stickToBottom = $state(true)
    let scrollScheduled = false
    const NEAR_BOTTOM_PX = 48

    const workSummary = $derived(getWorkSummary())
    const goalActive = $derived(isGoalActive())
    const hasPendingCard = $derived(askCard !== null || consentCard !== null)
    const goalText = $derived(getGoal())
    const goalContinuations = $derived(getGoalContinuations())
    const runtime = $derived(getTurnRuntime())
    const turnSummary = $derived(getLastTurnSummary())
    const sessionStatus = $derived.by(() => {
        const usage = getSessionUsage()
        if (usage.turns === 0 && usage.steps === 0) return ''
        return `${usage.turns} 轮 · ${usage.steps} 步`
    })
    const statusText = $derived.by(() => {
        if (runtime.running) return `${describeTurnPhase(runtime)} · ${formatDuration(runtime.elapsedMs)}`
        return turnSummary ? summarizeTurn(turnSummary) : ''
    })
    const visibleStart = $derived(Math.max(0, interactions.length - visibleInteractions))
    const visibleList = $derived(interactions.slice(visibleStart))

    const contextState = $derived.by(() => {
        const p = getActiveProject()
        const project = p ? `「${p.name}」（${p.id}）` : '无'
        const view = viewShowResult ? '结果' : (VIEW_LABELS[viewPhase] ?? viewPhase)
        if (!p) return `工程：无；视图：${view}`
        const order = getPhaseOrder()
        const phases = order.map((k) => `${k}${p.phases[k]?.locked ? '已锁' : '未锁'}`).join('，')
        const current = order.find((k) => !p.phases[k]?.locked) ?? null
        return `工程：${project}；视图：${view}；当前阶段：${current ?? '结果'}；环节：${phases}`
    })

    $effect.pre(() => {
        const count = interactions.length
        if (!pendingComposerMove) return
        pendingComposerMove = false
        const el = untrack(() => composerAnchor)
        if (!el) return
        const before = el.getBoundingClientRect()
        void tick().then(() => {
            if (!composerAnchor) return
            const after = composerAnchor.getBoundingClientRect()
            const deltaY = before.top - after.top
            if (Math.abs(deltaY) < 1) return
            composerAnchor.animate([{ transform: `translateY(${deltaY}px)` }, { transform: 'translateY(0)' }], {
                duration: MOTION_MS.base,
                easing: 'cubic-bezier(0.22, 1, 0.36, 1)'
            })
        })
    })

    onMount(() => {
        loadAiConfig()
        void loadGenPrefs()
        void loadSkills()
        void loadNotes()
        void loadSandboxSnippets()
        void (async () => {
            await loadAiChatSessions()
            const session = getActiveAiSession()
            messages = (session?.messages ?? []) as ChatMessage[]
            interactions = (session?.interactions ?? []) as ChatInteraction[]
            visibleInteractions = INTERACTION_PAGE_SIZE
            sessionsReady = true
            await tick()
            scrollToBottom(true)
        })()
    })

    $effect(() => {
        if (!sessionsReady) return
        const nextMessages = messages
        const nextInteractions = interactions
        untrack(() => saveActiveAiSession(nextMessages, nextInteractions))
    })

    function isNearBottom(): boolean {
        if (!bodyEl) return true
        return bodyEl.scrollHeight - bodyEl.scrollTop - bodyEl.clientHeight <= NEAR_BOTTOM_PX
    }

    function onBodyScroll() {
        stickToBottom = isNearBottom()
    }

    function scrollToBottom(force = false) {
        if (force) stickToBottom = true
        else if (!stickToBottom) return
        if (scrollScheduled) return
        scrollScheduled = true
        void tick().then(() => {
            scrollScheduled = false
            if (!bodyEl || !stickToBottom) return
            bodyEl.scrollTop = bodyEl.scrollHeight
        })
    }

    function updateLastActivities(fn: (activities: AssistantActivity[]) => AssistantActivity[]) {
        const last = interactions[interactions.length - 1]
        if (!last) return
        interactions[interactions.length - 1] = {
            ...last,
            assistant: { ...last.assistant, activities: fn(last.assistant.activities) }
        }
    }

    function markLastDone() {
        const last = interactions[interactions.length - 1]
        if (!last) return
        interactions[interactions.length - 1] = { ...last, assistant: { ...last.assistant, done: true } }
    }

    function toggleInteraction(id: string) {
        interactions = interactions.map((inter) =>
            inter.id === id ? { ...inter, collapsed: !inter.collapsed } : inter
        )
    }

    function activityLimitOf(interactionId: string): number {
        return activityLimits[interactionId] ?? INTERACTION_ACTIVITY_LIMIT
    }

    function showEarlierActivities(interactionId: string) {
        activityLimits = {
            ...activityLimits,
            [interactionId]: activityLimitOf(interactionId) + INTERACTION_ACTIVITY_LIMIT
        }
    }

    async function showEarlierInteractions() {
        if (!bodyEl || visibleStart === 0) return
        const beforeHeight = bodyEl.scrollHeight
        const beforeTop = bodyEl.scrollTop
        visibleInteractions += INTERACTION_PAGE_SIZE
        await tick()
        if (!bodyEl) return
        bodyEl.scrollTop = beforeTop + (bodyEl.scrollHeight - beforeHeight)
    }

    function cancelPendingCards() {
        const ask = askCard
        const consent = consentCard
        askCard = null
        consentCard = null
        if (ask) ask.resolve(cancelResultOf(ask.request))
        if (consent) consent.resolve(false)
    }

    function stopGenerating() {
        abortCtrl?.abort()
        cancelPendingCards()
    }

    function loadSession(session: ReturnType<typeof getActiveAiSession>) {
        messages = (session?.messages ?? []) as ChatMessage[]
        interactions = (session?.interactions ?? []) as ChatInteraction[]
        visibleInteractions = INTERACTION_PAGE_SIZE
        activityLimits = {}
        sessionsOpen = false
        statusOpen = false
        resetAiSessionState()
        resetPersistConsent()
        void tick().then(() => scrollToBottom(true))
    }

    function openSession(id: string) {
        if (busy) return
        const session = selectAiSession(id)
        if (session) loadSession(session)
    }

    function newSession() {
        if (busy) return
        loadSession(createAiSession())
    }

    function removeSession(id: string) {
        if (busy) return
        const activeId = getActiveAiSessionId()
        deleteAiSession(id)
        if (id === activeId) loadSession(getActiveAiSession())
    }

    function clearConversation() {
        abortCtrl?.abort()
        cancelPendingCards()
        messages = []
        interactions = []
        visibleInteractions = INTERACTION_PAGE_SIZE
        activityLimits = {}
        sessionsOpen = false
        statusOpen = false
        resetAiSessionState()
        resetPersistConsent()
        clearTempNotesForActiveSession()
    }

    async function compactHistory() {
        if (compacting) return
        const plan = planCompaction(messages)
        if (!plan) {
            addToast('历史太短，或切点之后找不到用户消息，暂不压缩', 'info')
            return
        }
        compacting = true
        try {
            const sessionId = getAiSessionId()
            const outcome = await summarizeMessages(resolveAiConfig(), plan.older)
            if (sessionId !== getAiSessionId()) return
            if (!outcome.ok) {
                addToast(`压缩失败：${outcome.error}`, 'error')
                return
            }
            const applied = applyCompaction(messages, plan, outcome.summary)
            messages = applied.history
            updateLastActivities((acts) =>
                appendCompactionActivity(acts, {
                    summarizedCount: applied.summarizedCount,
                    tokensBefore: applied.tokensBefore,
                    tokensAfter: applied.tokensAfter
                })
            )
            recordCompaction({
                summarizedCount: applied.summarizedCount,
                tokensBefore: applied.tokensBefore,
                tokensAfter: applied.tokensAfter
            })
            addToast(`已压缩 ${applied.summarizedCount} 条历史`, 'success')
            scrollToBottom()
        } finally {
            compacting = false
        }
    }

    function handleEvent(evt: SessionEvent) {
        if (evt.type === 'ai') {
            updateLastActivities((acts) => applyAiDelta(acts, 'text', evt.text ?? ''))
        } else if (evt.type === 'reasoning') {
            updateLastActivities((acts) => applyAiDelta(acts, 'reasoning', evt.text ?? ''))
        } else if (evt.type === 'tool') {
            updateLastActivities((acts) => applyToolEventToActivities(acts, evt))
            if (evt.resultLen !== undefined && (evt.toolName === 'manage_projects' || evt.toolName === 'phase')) {
                // 工程/阶段切换 toast 由上下文面板状态反映，这里不重复
            }
        } else if (evt.type === 'error') {
            updateLastActivities((acts) => appendNotice(acts, evt.message ?? 'AI 请求失败', 'error'))
        } else if (evt.type === 'goal') {
            updateLastActivities((acts) => appendNotice(acts, evt.message ?? '自动继续', 'info'))
        } else if (evt.type === 'compaction' && evt.compaction) {
            updateLastActivities((acts) => appendCompactionActivity(acts, evt.compaction!))
        }
        scrollToBottom()
    }

    async function send(text: string, images: string[], documents: DocumentAttachment[]) {
        const trimmed = text.trim()
        if ((!trimmed && images.length === 0 && documents.length === 0) || busy) return
        busy = true
        abortCtrl = new AbortController()
        const user = {
            text: trimmed,
            ...(images.length > 0 ? { images } : {}),
            ...(documents.length > 0 ? { documents } : {})
        }
        if (interactions.length === 0) pendingComposerMove = true
        interactions = [...interactions, createInteraction(user)]
        stickToBottom = true
        scrollToBottom(true)

        try {
            await runAiTurn({
                history: messages,
                newUserMessage: trimmed,
                images,
                documents,
                context: contextState,
                signal: abortCtrl.signal,
                onMessages: (msgs) => {
                    messages = msgs
                },
                requestView: onRequestView,
                onCalcUpdate: () => {
                    notifyCalcUpdate()
                    updateCalculation(getCalcState())
                },
                onEvent: handleEvent,
                onAskUser: (request) =>
                    new Promise<AskResult>((resolve) => {
                        cancelPendingCards()
                        const resolveOnce = settleOnce<AskResult>((result) => {
                            if (askCard && askCard.request === request) askCard = null
                            resolve(result)
                        })
                        askCard = { request, resolve: resolveOnce }
                        scrollToBottom()
                    }),
                onDrawHtml: (request) => {
                    let blockId = ''
                    updateLastActivities((acts) => {
                        const out = appendHtmlActivity(acts, request)
                        blockId = out.id
                        return out.activities
                    })
                    scrollToBottom()
                    return { id: blockId, ok: true }
                },
                onPersistConsent: (kind, detail) =>
                    new Promise<boolean>((resolve) => {
                        const resolveOnce = settleOnce<boolean>((ok) => {
                            if (consentCard && consentCard.kind === kind && consentCard.detail === detail)
                                consentCard = null
                            resolve(ok)
                        })
                        consentCard = { kind, detail, resolve: resolveOnce }
                        scrollToBottom()
                    })
            })
        } catch (e) {
            const aborted = abortCtrl?.signal.aborted === true || (e instanceof AiClientError && e.debug === 'aborted')
            if (aborted) {
                updateLastActivities((acts) => appendNotice(acts, '已停止生成', 'info'))
            } else {
                updateLastActivities((acts) =>
                    appendNotice(acts, e instanceof Error ? e.message : 'AI 请求失败', 'error')
                )
            }
        } finally {
            cancelPendingCards()
            markLastDone()
            busy = false
            abortCtrl = null
            scrollToBottom()
        }
    }
</script>

<div
    class="ai-assistant animate-pop-in glass relative flex h-full min-h-0 w-full flex-col overflow-hidden rounded-(--radius-xl) border {className ||
        ''}"
    style="background: color-mix(in srgb, var(--theme-modal-bg) 78%, transparent); color: var(--theme-modal-text); border-color: var(--theme-divider-border); {styleProp ||
        ''}"
>
    {#if interactions.length > 0 && workSummary}
        <div class="flex shrink-0 items-center gap-2 px-2.5 pt-2.5 pb-1.5">
            <div class="min-w-0 flex-1 truncate text-sm font-black tracking-tight" title={workSummary}>
                {workSummary}
            </div>
        </div>
    {/if}

    {#if goalActive || goalText}
        <div
            class="mx-2.5 mb-1 flex items-start gap-1.5 rounded-(--radius-sm) border px-2 py-1 text-xs"
            style="border-color: var(--theme-divider-border); background: color-mix(in srgb, var(--theme-accent-bg) 8%, transparent);"
        >
            <Icon
                icon={goalActive ? 'mdi:flag-outline' : 'mdi:flag-checkered'}
                class="mt-0.5 size-3.5 shrink-0"
                style="color: var(--theme-accent-text);"
            />
            <span class="min-w-0 flex-1 break-words text-(--theme-modal-text)/75">
                {goalActive ? '目标：' : '已完成目标：'}{goalText}
                {#if goalActive && goalContinuations > 0}
                    <span class="text-(--theme-modal-text)/40"> · 自动继续 {goalContinuations} 次</span>
                {/if}
            </span>
        </div>
    {/if}

    {#if interactions.length > 0}
        <!-- 消息 / 交互区 -->
        <div
            class="theme-scrollbar min-h-0 flex-1 overflow-y-auto px-2 py-1"
            bind:this={bodyEl}
            onscroll={onBodyScroll}
        >
            {#if visibleStart > 0}
                <button
                    type="button"
                    onclick={showEarlierInteractions}
                    class="mb-2 w-full rounded-(--radius-sm) px-2 py-1.5 text-xs font-bold text-(--theme-accent-text) transition-colors hover:bg-(--theme-accent-bg)/10"
                >
                    显示更早的 {visibleStart} 次交互（仅渲染最近 {INTERACTION_PAGE_SIZE} 次）
                </button>
            {/if}
            {#each visibleList as inter (inter.id)}
                {@const limit = activityLimitOf(inter.id)}
                {@const acts = inter.assistant.activities}
                {@const shownActs = acts.length > limit ? acts.slice(acts.length - limit) : acts}
                <div
                    class="mb-2 overflow-hidden rounded-(--radius-lg) border"
                    style="border-color: var(--theme-divider-border);"
                >
                    <!-- 用户消息行 -->
                    <div class="flex items-start gap-2 px-2.5 py-2">
                        <div class="flex min-w-0 flex-1 flex-col items-end">
                            {#if inter.user.text || inter.user.images?.length || inter.user.documents?.length}
                                <div
                                    class="flex max-w-[85%] flex-col items-end gap-1.5 rounded-2xl rounded-tr-md px-3 py-1.5 text-sm leading-relaxed shadow-sm"
                                    style="background: var(--theme-accent-bg); color: var(--theme-accent-text-on-bg);"
                                >
                                    {#if inter.user.text}
                                        <div class="self-stretch whitespace-pre-wrap break-words">
                                            {inter.user.text}
                                        </div>
                                    {/if}
                                    {#if inter.user.images && inter.user.images.length > 0}
                                        <div class="flex flex-wrap justify-end gap-1.5">
                                            {#each inter.user.images as url, i (i)}
                                                <button
                                                    type="button"
                                                    onclick={() => (previewImage = url)}
                                                    title="点击放大图片"
                                                    aria-label={`放大图片 ${i + 1}`}
                                                    class="block max-w-full cursor-zoom-in overflow-hidden rounded-xl border border-(--theme-accent-text-on-bg)/30 transition-opacity hover:opacity-90"
                                                >
                                                    <img
                                                        src={url}
                                                        alt={`图片 ${i + 1}`}
                                                        class="block h-auto max-h-56 w-auto max-w-full object-contain"
                                                    />
                                                </button>
                                            {/each}
                                        </div>
                                    {/if}
                                    {#if inter.user.documents && inter.user.documents.length > 0}
                                        <div class="flex flex-wrap justify-end gap-1.5">
                                            {#each inter.user.documents as doc, i (i)}
                                                <span
                                                    class="inline-flex max-w-full items-center gap-1 rounded-lg border border-(--theme-accent-text-on-bg)/30 bg-(--theme-accent-text-on-bg)/10 px-1.5 py-0.5 text-xs"
                                                >
                                                    <Icon icon="mdi:file-document-outline" class="size-3 shrink-0" />
                                                    <span class="max-w-36 truncate">{doc.name}</span>
                                                </span>
                                            {/each}
                                        </div>
                                    {/if}
                                </div>
                            {/if}
                        </div>
                        <button
                            type="button"
                            onclick={() => toggleInteraction(inter.id)}
                            class="shrink-0 rounded-lg p-1 text-(--theme-modal-text)/35 transition-colors hover:bg-(--theme-modal-text)/5 hover:text-(--theme-modal-text)"
                            title={inter.collapsed ? '展开本次交互的全部步骤' : '收起本次交互的全部步骤'}
                            aria-label={inter.collapsed ? '展开本次交互' : '收起本次交互'}
                            aria-expanded={!inter.collapsed}
                        >
                            <Icon icon={inter.collapsed ? 'mdi:chevron-down' : 'mdi:chevron-up'} class="size-4" />
                        </button>
                    </div>

                    {#if inter.collapsed}
                        <div
                            class="border-t px-2.5 py-1 text-xs text-(--theme-modal-text)/35"
                            style="border-color: var(--theme-divider-border);"
                        >
                            已收起 · {acts.length} 个步骤{acts.length === 0 && !inter.assistant.done
                                ? '（处理中）'
                                : ''}
                        </div>
                    {:else}
                        <div
                            class="flex flex-col gap-1.5 border-t px-2.5 py-2"
                            style="border-color: var(--theme-divider-border);"
                        >
                            {#if acts.length === 0 && !inter.assistant.done}
                                <div class="flex items-center gap-1.5 text-xs text-(--theme-modal-text)/45">
                                    <Icon icon="mdi:loading" class="size-3.5 animate-spin" />
                                    正在思考…
                                </div>
                            {/if}
                            {#if acts.length > limit}
                                <button
                                    type="button"
                                    onclick={() => showEarlierActivities(inter.id)}
                                    class="self-start rounded px-1.5 py-0.5 text-xs font-bold text-(--theme-accent-text) transition-colors hover:bg-(--theme-accent-bg)/10"
                                >
                                    显示更早的 {acts.length - limit} 个步骤
                                </button>
                            {/if}
                            {#each shownActs as activity (activity.id)}
                                <AiActivityView {activity} />
                            {/each}
                            {#if !inter.assistant.done && acts.length > 0 && runtime.running}
                                <div class="flex items-center gap-1.5 pl-1.5 text-xs text-(--theme-modal-text)/35">
                                    <span
                                        class="inline-block size-1.5 rounded-full"
                                        style="background: var(--theme-accent-bg);"
                                    ></span>
                                    {describeTurnPhase(runtime)}
                                </div>
                            {/if}
                        </div>
                    {/if}
                </div>
            {/each}
        </div>

        {#if !stickToBottom}
            <button
                type="button"
                onclick={() => scrollToBottom(true)}
                class="mx-auto mb-1 flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-xs text-(--theme-modal-text)/70 shadow"
                style="border-color: var(--theme-divider-border); background: var(--theme-modal-bg);"
            >
                <Icon icon="mdi:arrow-down" class="size-3.5" />
                回到底部
            </button>
        {/if}
    {/if}

    <div
        bind:this={composerAnchor}
        class={interactions.length === 0 ? 'flex min-h-0 flex-1 flex-col justify-center' : 'shrink-0'}
    >
        {#if interactions.length === 0}
            <div
                class="px-2.5 pb-2 text-center text-2xl font-black tracking-tight text-(--theme-modal-text)/75"
                style="text-shadow: 0.45px 0 0 currentColor, -0.45px 0 0 currentColor;"
            >
                Coconut Agent
            </div>
        {/if}
        {@render composer()}
    </div>

    {#if interactions.length > 0}
        <!-- 状态行 -->
        <div class="flex shrink-0 items-center gap-2 px-3 pb-2 text-xs text-(--theme-modal-text)/40">
            <span class="min-w-0 flex-1 truncate tabular-nums">{statusText || '空闲'}</span>
            {#if sessionStatus}
                <span class="shrink-0 tabular-nums">{sessionStatus}</span>
            {/if}
        </div>
    {/if}

    <AiSessionsModal
        open={sessionsOpen}
        onclose={() => (sessionsOpen = false)}
        sessions={getAiSessions()}
        activeId={getActiveAiSession()?.id ?? ''}
        {busy}
        onopen={openSession}
        onremove={removeSession}
        oncreate={newSession}
    />
    <AiContextPanel
        open={statusOpen}
        onclose={() => (statusOpen = false)}
        onClearHistory={clearConversation}
        onCompactHistory={compactHistory}
        {compacting}
    />
    <Modal
        open={previewImage !== null}
        onclose={() => (previewImage = null)}
        layer="nested"
        noScroll
        backdropClose
        class="w-auto max-w-[94vw]"
    >
        {#snippet title()}
            <span class="one-line text-sm font-black tracking-tight">图片预览</span>
        {/snippet}
        <div class="flex min-h-0 items-center justify-center p-1">
            {#if previewImage}
                <img
                    src={previewImage}
                    alt="图片预览"
                    class="block h-auto max-h-[76vh] w-auto max-w-[84vw] rounded-xl object-contain"
                />
            {/if}
        </div>
    </Modal>
</div>

{#snippet composer()}
    <AiComposer
        {busy}
        onsend={send}
        onstop={stopGenerating}
        pending={hasPendingCard ? pendingCard : undefined}
        onOpenSessions={() => (sessionsOpen = true)}
        onOpenStatus={() => (statusOpen = true)}
    />
{/snippet}

{#snippet pendingCard()}
    {#if askCard}
        <div class="flex flex-col gap-2">
            {#key askCard.request}
                <AskUserCard request={askCard.request} onresolve={(result) => askCard?.resolve(result)} embedded />
            {/key}
        </div>
    {:else if consentCard}
        <div class="flex flex-col gap-2 text-xs">
            <div class="flex items-start gap-2">
                <Icon
                    icon="mdi:database-lock-outline"
                    class="mt-0.5 size-4 shrink-0"
                    style="color: var(--theme-accent-text);"
                />
                <div class="min-w-0 flex-1">
                    <div class="font-black tracking-tight text-(--theme-modal-text)">
                        请求持久化{consentCard.kind === 'note' ? '笔记' : '脚本片段'}
                    </div>
                    <div class="mt-0.5 break-words leading-relaxed text-(--theme-modal-text)/55">
                        {consentCard.detail}
                    </div>
                    <div class="mt-1 text-(--theme-modal-text)/40">
                        允许后会写入本机持久化存储，跨对话保留；拒绝则本次不保存。
                    </div>
                </div>
            </div>
            <div class="flex justify-end gap-1.5">
                <Button type="button" compact variant="text" onclick={() => consentCard?.resolve(false)}>拒绝</Button>
                <Button
                    type="button"
                    compact
                    variant="text"
                    onclick={() => consentCard?.resolve(true)}
                    backgroundImage="var(--theme-accent-bg)"
                    textColor="var(--theme-accent-text-on-bg)"
                >
                    允许持久化
                </Button>
            </div>
        </div>
    {/if}
{/snippet}

<style>
    .ai-md > :first-child {
        margin-top: 0;
    }
    .ai-md > :last-child {
        margin-bottom: 0;
    }
    :global(.ai-md) {
        min-width: 0;
        max-width: 100%;
        overflow-wrap: anywhere;
        word-break: break-word;
        user-select: text;
        -webkit-user-select: text;
    }
    :global(.ai-md p) {
        margin: 0.25em 0;
        white-space: pre-wrap;
        overflow: visible;
        text-overflow: clip;
    }
    :global(.ai-md h1),
    :global(.ai-md h2),
    :global(.ai-md h3),
    :global(.ai-md h4),
    :global(.ai-md h5),
    :global(.ai-md h6) {
        margin: 0.5em 0 0.25em;
        font-weight: 900;
        line-height: 1.3;
        white-space: pre-wrap;
        overflow: visible;
        text-overflow: clip;
    }
    :global(.ai-md h1) {
        font-size: 1.1em;
    }
    :global(.ai-md h2) {
        font-size: 1.05em;
    }
    :global(.ai-md h3),
    :global(.ai-md h4),
    :global(.ai-md h5),
    :global(.ai-md h6) {
        font-size: 1em;
    }
    :global(.ai-md ul),
    :global(.ai-md ol) {
        margin: 0.25em 0;
        padding-left: 1.2em;
        list-style: disc;
    }
    :global(.ai-md ol) {
        list-style: decimal;
    }
    :global(.ai-md li) {
        margin: 0.15em 0;
    }
    :global(.ai-md code) {
        padding: 0.1em 0.35em;
        border-radius: 0;
        font-size: 0.92em;
        font-family: 'JetBrains Mono', ui-monospace, monospace;
        background: color-mix(in srgb, var(--theme-accent-bg) 14%, transparent);
    }
    :global(.ai-md pre) {
        margin: 0.35em 0;
        padding: 0.5em 0.6em;
        border-radius: 0;
        max-width: 100%;
        overflow-x: hidden;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
        word-break: break-word;
        font-family: 'JetBrains Mono', ui-monospace, monospace;
        background: color-mix(in srgb, var(--theme-modal-bg) 80%, var(--theme-mask-ink));
    }
    :global(.ai-md pre code) {
        padding: 0;
        background: none;
    }
    :global(.ai-md strong) {
        font-weight: 600;
    }
    :global(.ai-md a) {
        color: var(--theme-accent-text);
        text-decoration: underline;
    }
    :global(.ai-md blockquote) {
        margin: 0.35em 0;
        padding-left: 0.6em;
        border-left: 2px solid var(--theme-divider-border);
        color: color-mix(in srgb, var(--theme-modal-text) 70%, transparent);
    }
    :global(.ai-md table) {
        margin: 0.35em 0;
        border-collapse: collapse;
        width: 100%;
        max-width: 100%;
        table-layout: fixed;
        overflow-x: hidden;
    }
    :global(.ai-md th),
    :global(.ai-md td) {
        padding: 0.2em 0.5em;
        border: 1px solid var(--theme-divider-border);
        overflow-wrap: anywhere;
        word-break: break-word;
    }
    :global(.ai-md th) {
        font-weight: 600;
    }
    :global(.ai-md hr) {
        margin: 0.5em 0;
        border: 0;
        border-top: 1px solid var(--theme-divider-border);
    }
</style>
