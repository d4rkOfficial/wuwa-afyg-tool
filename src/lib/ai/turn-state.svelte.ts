/**
 * @desc AI 回合的会话级临时状态（响应式，不持久化，刷新即恢复默认）：
 * 上下文分段快照、实时运行情况、token 用量、工作摘要、目标。
 */
import type { TurnSegment, TurnSegmentId } from './turn-context'
import { createOpenCodeSessionId } from './provider-headers'
import {
    emptySessionUsageTotals,
    emptyUsageTotals,
    type SessionUsageTotals,
    type TokenUsage,
    type TurnSummary,
    type UsageTotals
} from './token-usage'

let _sessionId = createOpenCodeSessionId()
export const getAiSessionId = (): string => _sessionId

// ── 上下文分段 ─────────────────────────────────────────────────────────

let _segments = $state<TurnSegment[]>([])
let _disabled = $state<TurnSegmentId[]>([])

export interface ContextSegmentView {
    id: TurnSegmentId
    label: string
    text: string
    enabled: boolean
    empty: boolean
    charCount: number
    tokens: number
    ratio: number
}

export const setContextSnapshot = (segments: TurnSegment[]): void => {
    _segments = segments
}

export const hasContextSnapshot = (): boolean => _segments.length > 0
export const getDisabledSegments = (): TurnSegmentId[] => _disabled
export const isSegmentDisabled = (id: TurnSegmentId): boolean => _disabled.includes(id)

export const toggleSegmentDisabled = (id: TurnSegmentId): void => {
    _disabled = isSegmentDisabled(id) ? _disabled.filter((x) => x !== id) : [..._disabled, id]
}

export const resetDisabledSegments = (): void => {
    _disabled = []
}

export const getContextSegments = (): ContextSegmentView[] => {
    const total = _segments
        .filter((s) => !_disabled.includes(s.id) && s.messages.length > 0)
        .reduce((sum, s) => sum + s.tokens, 0)
    return _segments.map((s) => {
        const enabled = !_disabled.includes(s.id)
        const empty = s.messages.length === 0
        return {
            id: s.id,
            label: s.label,
            text: s.text,
            enabled,
            empty,
            charCount: s.text.length,
            tokens: s.tokens,
            ratio: enabled && !empty && total > 0 ? s.tokens / total : 0
        }
    })
}

// ── 实时运行情况 ───────────────────────────────────────────────────────

export type TurnPhase = 'idle' | 'thinking' | 'streaming' | 'tool' | 'waiting'

export interface LiveToolCall {
    name: string
    args: Record<string, unknown>
    startedAt: number
    endedAt?: number
    durationMs?: number
    ok?: boolean
    summary?: string
}

export interface TurnRuntime {
    running: boolean
    phase: TurnPhase
    toolName?: string
    detail?: string
    startedAt: number | null
    elapsedMs: number
    toolCalls: LiveToolCall[]
}

const IDLE_RUNTIME: TurnRuntime = {
    running: false,
    phase: 'idle',
    startedAt: null,
    elapsedMs: 0,
    toolCalls: []
}

const CLOCK_TICK_MS = 200

let _runtime = $state<TurnRuntime>({ ...IDLE_RUNTIME })
let _turnUsage = $state<UsageTotals>(emptyUsageTotals())
let _sessionUsage = $state<SessionUsageTotals>(emptySessionUsageTotals())
let _lastSummary = $state<TurnSummary | null>(null)
let _lastPromptTokens = $state<number | undefined>(undefined)

export interface CompactionRecord {
    summarizedCount: number
    tokensBefore: number
    tokensAfter: number
}

let _lastCompaction = $state<CompactionRecord | null>(null)
let _workSummary = $state('')
let _goal = $state('')
let _goalActive = $state(false)
let _goalContinuations = $state(0)
let _clock: ReturnType<typeof setInterval> | null = null

const stopClock = (): void => {
    if (_clock !== null) {
        clearInterval(_clock)
        _clock = null
    }
}

const startClock = (): void => {
    stopClock()
    if (typeof window === 'undefined') return
    _clock = setInterval(() => {
        if (!_runtime.running || !_runtime.startedAt) return
        _runtime = { ..._runtime, elapsedMs: Date.now() - _runtime.startedAt }
    }, CLOCK_TICK_MS)
}

export const getTurnRuntime = (): TurnRuntime => _runtime

export const describeTurnPhase = (runtime: Pick<TurnRuntime, 'running' | 'phase' | 'toolName' | 'detail'>): string => {
    if (!runtime.running) return '空闲'
    if (runtime.phase === 'tool' && runtime.toolName) return `正在调用工具「${runtime.toolName}」`
    if (runtime.phase === 'thinking') return '思考中'
    if (runtime.phase === 'streaming') return '收到流式文本'
    return runtime.detail ? `等待工具结果（${runtime.detail}）` : '等待工具结果'
}

// ── 目标（goal）──────────────────────────────────────────────────────

export const getGoal = (): string => _goal
export const isGoalActive = (): boolean => _goalActive
export const getGoalContinuations = (): number => _goalContinuations

export const setGoalState = (text: string, active: boolean): void => {
    const next = text.trim()
    const wasActive = _goalActive
    if (next) _goal = next
    _goalActive = active && Boolean(next || _goal)
    if (active && !wasActive) _goalContinuations = 0
    if (!_goalActive && !next) _goal = ''
}

export const completeGoal = (): void => {
    _goalActive = false
    _goalContinuations = 0
}

export const markGoalContinuation = (): void => {
    _goalContinuations += 1
}

export const resetGoal = (): void => {
    _goal = ''
    _goalActive = false
    _goalContinuations = 0
}

// ── 回合生命周期 ───────────────────────────────────────────────────────

export const beginTurn = (): void => {
    _turnUsage = emptyUsageTotals()
    _runtime = { running: true, phase: 'thinking', startedAt: Date.now(), elapsedMs: 0, toolCalls: [] }
    startClock()
}

export const setTurnPhase = (phase: TurnPhase, detail?: { toolName?: string; text?: string }): void => {
    if (!_runtime.running) return
    _runtime = { ..._runtime, phase, toolName: detail?.toolName, detail: detail?.text }
}

export const markStreaming = (): void => {
    if (!_runtime.running || _runtime.phase === 'streaming') return
    _runtime = { ..._runtime, phase: 'streaming', toolName: undefined, detail: undefined }
}

export const markToolWaiting = (detail: string, toolName?: string): void => {
    if (!_runtime.running) return
    _runtime = { ..._runtime, phase: 'waiting', detail, toolName: toolName ?? _runtime.toolName }
}

export const beginToolCall = (name: string, args: Record<string, unknown>): number => {
    const call: LiveToolCall = { name, args, startedAt: Date.now() }
    _runtime = { ..._runtime, toolCalls: [..._runtime.toolCalls, call] }
    setTurnPhase('tool', { toolName: name })
    return _runtime.toolCalls.length - 1
}

export const endToolCall = (index: number, ok: boolean | undefined, summary?: string): void => {
    const endedAt = Date.now()
    _runtime = {
        ..._runtime,
        toolCalls: _runtime.toolCalls.map((call, i) =>
            i === index ? { ...call, endedAt, durationMs: endedAt - call.startedAt, ok, summary } : call
        ),
        phase: _runtime.running ? 'thinking' : _runtime.phase,
        toolName: undefined,
        detail: undefined
    }
}

export const recordRequestUsage = (
    providerUsage: TokenUsage | null,
    fallback?: { promptTokens?: number; completionTokens?: number }
): void => {
    const useFallback = providerUsage === null
    const prompt = providerUsage?.promptTokens ?? (useFallback ? fallback?.promptTokens : undefined)
    const completion = providerUsage?.completionTokens ?? (useFallback ? fallback?.completionTokens : undefined)
    const total =
        providerUsage?.totalTokens ??
        (prompt !== undefined && completion !== undefined ? prompt + completion : undefined)
    const add = (base: number | undefined, delta: number | undefined): number | undefined =>
        delta === undefined ? base : (base ?? 0) + delta
    _turnUsage = {
        promptTokens: _turnUsage.promptTokens + (prompt ?? 0),
        completionTokens: _turnUsage.completionTokens + (completion ?? 0),
        totalTokens: _turnUsage.totalTokens + (total ?? 0),
        cacheHitTokens: add(_turnUsage.cacheHitTokens, providerUsage?.cacheHitTokens),
        cacheMissTokens: add(_turnUsage.cacheMissTokens, providerUsage?.cacheMissTokens),
        requests: _turnUsage.requests + 1,
        estimatedRequests: _turnUsage.estimatedRequests + (providerUsage === null ? 1 : 0)
    }
    if (prompt !== undefined) _lastPromptTokens = prompt
}

export const getTurnUsage = (): UsageTotals => _turnUsage
export const getSessionUsage = (): SessionUsageTotals => _sessionUsage
export const getLastPromptTokens = (): number | undefined => _lastPromptTokens
export const getLastCompaction = (): CompactionRecord | null => _lastCompaction

export const recordCompaction = (record: CompactionRecord): void => {
    _lastCompaction = record
}

export const getWorkSummary = (): string => _workSummary
export const setWorkSummary = (summary: string): void => {
    _workSummary = summary.trim()
}
export const getLastTurnSummary = (): TurnSummary | null => _lastSummary

export const finishTurn = (): void => {
    if (!_runtime.running) return
    const elapsedMs = _runtime.startedAt ? Date.now() - _runtime.startedAt : _runtime.elapsedMs
    stopClock()
    const toolCalls = _runtime.toolCalls
    _runtime = { ..._runtime, running: false, phase: 'idle', elapsedMs, toolName: undefined, detail: undefined }
    _lastSummary = {
        elapsedMs,
        toolCalls: toolCalls.length,
        failedTools: toolCalls.filter((c) => c.ok === false).length,
        usage: { ..._turnUsage }
    }
    _sessionUsage = {
        promptTokens: _sessionUsage.promptTokens + _turnUsage.promptTokens,
        completionTokens: _sessionUsage.completionTokens + _turnUsage.completionTokens,
        totalTokens: _sessionUsage.totalTokens + _turnUsage.totalTokens,
        cacheHitTokens:
            _turnUsage.cacheHitTokens === undefined
                ? _sessionUsage.cacheHitTokens
                : (_sessionUsage.cacheHitTokens ?? 0) + _turnUsage.cacheHitTokens,
        cacheMissTokens:
            _turnUsage.cacheMissTokens === undefined
                ? _sessionUsage.cacheMissTokens
                : (_sessionUsage.cacheMissTokens ?? 0) + _turnUsage.cacheMissTokens,
        requests: _sessionUsage.requests + _turnUsage.requests,
        estimatedRequests: _sessionUsage.estimatedRequests + _turnUsage.estimatedRequests,
        steps: _sessionUsage.steps + toolCalls.length,
        turns: _sessionUsage.turns + 1
    }
}

export const resetAiSessionState = (): void => {
    stopClock()
    _sessionId = createOpenCodeSessionId()
    _runtime = { ...IDLE_RUNTIME, toolCalls: [] }
    _turnUsage = emptyUsageTotals()
    _sessionUsage = emptySessionUsageTotals()
    _lastSummary = null
    _lastPromptTokens = undefined
    _lastCompaction = null
    _workSummary = ''
    resetGoal()
    _segments = []
}
