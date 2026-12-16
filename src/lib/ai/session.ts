// AI 对话会话：工具轮询循环 + 事件分发（ai/reasoning/tool/error/goal/compaction/done）
// 双协议：DeepSeek 官方 profile（Responses API + 原生服务端 web_search）与其他提供商（Chat Completions）
import { chatCompletionStream, isOutputTruncated, type ChatMessage } from './client'
import {
    responsesStream,
    supportsResponsesWebSearch,
    type ResponseFunctionCallItem,
    type ResponseWebSearchCallItem,
    type ResponsesItem
} from './responses'
import {
    availableTools,
    executeTool,
    summarizeToolOutput,
    type AskUserFn,
    type DrawHtmlRequest,
    type ToolContext
} from './tools'
import { resolveAiConfig, type ResolvedAiConfig } from './session-overrides.svelte'
import { toReasoningEffort } from './thinking'
import { hasImageAttachments, toResponseContentParts } from './image-parts'
import { ABORTED_TOOL_OUTPUT, raceWithAbort } from './abort'
import { runInSandbox } from '$lib/ai/sandbox/runner'
import { getGenPrefs, loadGenPrefs } from '$lib/data/ai-prefs.svelte'
import type { DocumentAttachment } from './documents'
import type { PersistKind } from './persist-consent'
import { drainChanges, renderChangesForPrompt } from './change-queue.svelte'
import { getSkills, loadSkills, renderActiveSkillListing, renderPassiveSkillsPrompt } from '$lib/data/ai-skills.svelte'
import { buildTurnSegments, segmentsToMessages, type TurnContextInput, type TurnSegment } from './turn-context'
import { buildGoalContinuation, canAutoContinue } from './goal'
import { applyCompaction, planCompaction, summarizeMessages } from './compaction'
import { runSubagentTask } from './subagent-runtime'
import { DEFAULT_SYSTEM_PROMPT } from './persona'
import { estimateMessagesTokens, estimateTokens, parseUsage } from './token-usage'
import {
    beginToolCall,
    beginTurn,
    completeGoal,
    endToolCall,
    finishTurn,
    getAiSessionId,
    getDisabledSegments,
    getGoal,
    getGoalContinuations,
    getWorkSummary,
    isGoalActive,
    markGoalContinuation,
    markStreaming,
    markToolWaiting,
    recordCompaction,
    recordRequestUsage,
    setContextSnapshot,
    setTurnPhase
} from './turn-state.svelte'

/** @desc 工具轮次的兜底默认（每份 AI 配置可用 maxToolRounds 覆盖） */
export const MAX_TOOL_ROUNDS = 48

export { DEFAULT_SYSTEM_PROMPT as SYSTEM_PROMPT }

export interface SessionEvent {
    type: 'ai' | 'reasoning' | 'tool' | 'error' | 'done' | 'goal' | 'compaction'
    text?: string
    toolName?: string
    toolArgs?: Record<string, unknown>
    resultLen?: number
    /** @desc 工具返回的完整结果文本（JSON 字符串），供聊天卡片展开查看 */
    resultText?: string
    /** @desc 本次工具调用的序号（「开始调用」与「出结果」两条事件共用） */
    seq?: number
    done?: boolean
    message?: string
    compaction?: { summarizedCount: number; tokensBefore: number; tokensAfter: number }
}

let toolCallSeq = 0
const nextToolSeq = (): number => {
    toolCallSeq += 1
    return toolCallSeq
}

export interface RunTurnOptions {
    history?: ChatMessage[]
    newUserMessage?: string
    /** @desc 本轮用户消息附带的图片（data URL） */
    images?: string[]
    /** @desc 本轮用户消息附带的文本文档 */
    documents?: DocumentAttachment[]
    /** @desc 当前状态上下文（工程 / 阶段 / 视图等），作为 system 消息注入 */
    context?: string
    onEvent?: (evt: SessionEvent) => void
    /** @desc 交互式提问（填空题 / 表格）；只有内置 AI 助手传入 */
    onAskUser?: AskUserFn
    /** @desc 绘制安全 HTML 块；只有内置 AI 助手传入 */
    onDrawHtml?: (request: DrawHtmlRequest) => { id: string; ok: boolean }
    /** @desc 持久化笔记 / 沙箱的用户同意确认；只有内置 AI 助手传入 */
    onPersistConsent?: (kind: PersistKind, detail: string) => Promise<boolean>
    requestView?: (phase: string) => void
    onCalcUpdate?: () => void
    signal?: AbortSignal
    /** @desc 回传本轮结束后的持久化消息历史（含压缩后的历史） */
    onMessages?: (messages: ChatMessage[]) => void
}

export interface RunTurnResult {
    ok: boolean
    text: string
    error?: string
}

// ChatMessage → Responses items（首条 system 作为 instructions，其余全部转为 input items）
function toResponseItems(
    messages: ChatMessage[],
    systemPrompt: string
): { instructions: string; input: ResponsesItem[] } {
    const input: ResponsesItem[] = []
    for (const m of messages) {
        if (m.role === 'system') {
            input.push({ type: 'message', role: 'system', content: [{ type: 'input_text', text: m.content || '' }] })
        } else if (m.role === 'user') {
            input.push({
                type: 'message',
                role: 'user',
                content: toResponseContentParts(m.content || '', m.images ?? [])
            })
        } else if (m.role === 'assistant') {
            input.push({
                type: 'message',
                role: 'assistant',
                content: [{ type: 'output_text', text: m.content || '' }]
            })
            for (const tc of m.tool_calls ?? []) {
                input.push({
                    type: 'function_call',
                    call_id: tc.id,
                    name: tc.function.name,
                    arguments: tc.function.arguments
                })
            }
            for (const w of m.webSearchCalls ?? []) {
                input.push({ type: 'web_search_call', id: w.id })
            }
        } else if (m.role === 'tool') {
            input.push({ type: 'function_call_output', call_id: m.tool_call_id ?? '', output: m.content ?? '' })
        }
    }
    return { instructions: systemPrompt, input }
}

function parseToolArgs(raw: string): Record<string, unknown> {
    try {
        return raw ? (JSON.parse(raw) as Record<string, unknown>) : {}
    } catch {
        return {}
    }
}

async function runToolCall(
    toolContext: ToolContext,
    name: string,
    args: Record<string, unknown>,
    signal: AbortSignal | undefined
): Promise<string> {
    const index = beginToolCall(name, args)
    let output: string
    try {
        output = await raceWithAbort(executeTool(toolContext, name, args), signal, () => ABORTED_TOOL_OUTPUT)
    } catch (e) {
        output = JSON.stringify({ ok: false, error: e instanceof Error ? e.message : '工具执行失败' })
    }
    const info = summarizeToolOutput(output)
    endToolCall(index, info.ok, info.summary)
    return output
}

type AppendMessage = (message: ChatMessage) => void

async function runResponsesRound(
    cfg: ResolvedAiConfig,
    messages: ChatMessage[],
    tools: unknown[],
    toolContext: ToolContext,
    emit: (evt: SessionEvent) => void,
    options: Pick<RunTurnOptions, 'signal' | 'onEvent'>,
    systemPrompt: string,
    appendTurn: AppendMessage
): Promise<{ text: string; reasoning: string; done: boolean; usage: unknown; finishReason?: string }> {
    const { instructions, input } = toResponseItems(messages.slice(1), systemPrompt)
    let text = ''
    let reasoning = ''
    let searchIndex = -1
    let searchSeq = -1
    const result = await responsesStream({
        apiKey: cfg.apiKey,
        model: cfg.model,
        baseUrl: cfg.baseUrl,
        headers: cfg.headers,
        sessionId: getAiSessionId(),
        instructions,
        input,
        tools,
        reasoningEffort: toReasoningEffort(cfg.thinkingLevel),
        signal: options.signal,
        maxOutputTokens: cfg.maxOutputTokens,
        onDelta: (delta) => {
            if (delta.content) {
                text += delta.content
                markStreaming()
                emit({ type: 'ai', text: delta.content })
            }
            if (delta.reasoning) {
                reasoning += delta.reasoning
                markStreaming()
                emit({ type: 'reasoning', text: delta.reasoning })
            }
        },
        onSearch: (status, query) => {
            if (status === 'searching') {
                if (searchIndex < 0) {
                    searchIndex = beginToolCall('web_search', query ? { query } : {})
                    searchSeq = nextToolSeq()
                }
                emit({ type: 'tool', toolName: 'web_search', toolArgs: query ? { query } : {}, seq: searchSeq })
            } else if (searchIndex >= 0) {
                endToolCall(searchIndex, true, '服务端检索完成')
                emit({ type: 'tool', toolName: 'web_search', seq: searchSeq, done: true })
                searchIndex = -1
                searchSeq = -1
            }
        }
    })

    const calls = result.items.filter((i): i is ResponseFunctionCallItem => i.type === 'function_call')
    const webSearchCalls = result.items.filter((i): i is ResponseWebSearchCallItem => i.type === 'web_search_call')

    if (calls.length > 0 || webSearchCalls.length > 0) {
        appendTurn({
            role: 'assistant',
            content: result.content || '',
            tool_calls: calls.length
                ? calls.map((c) => ({
                      id: c.call_id ?? c.id ?? '',
                      type: 'function' as const,
                      function: { name: c.name, arguments: c.arguments }
                  }))
                : undefined,
            webSearchCalls: webSearchCalls.map((w) => ({ id: w.id }))
        })
        for (const c of calls) {
            const callId = c.call_id ?? c.id ?? ''
            const args = parseToolArgs(c.arguments)
            const seq = nextToolSeq()
            emit({ type: 'tool', toolName: c.name, toolArgs: args, seq })
            const output = await runToolCall(toolContext, c.name, args, options.signal)
            emit({
                type: 'tool',
                toolName: c.name,
                toolArgs: args,
                resultLen: output.length,
                resultText: output,
                seq
            })
            appendTurn({ role: 'tool', tool_call_id: callId, content: output })
        }
        return { text, reasoning, done: false, usage: result.usage, finishReason: result.finishReason }
    }

    if (result.content?.trim()) {
        text = result.content
    }
    return { text, reasoning, done: true, usage: result.usage, finishReason: result.finishReason }
}

export async function runAiTurn(options: RunTurnOptions): Promise<RunTurnResult> {
    const cfg = resolveAiConfig()
    const sessionId = getAiSessionId()
    const emit = options.onEvent ?? (() => {})

    if (!cfg.apiKey.trim()) {
        emit({ type: 'error', message: '请先在 设置 → 助手设置 中填写 API Key' })
        return { ok: false, text: '', error: '未配置 API Key' }
    }

    await loadGenPrefs()
    await loadSkills()
    const systemPrompt = getGenPrefs().systemPrompt?.trim() || DEFAULT_SYSTEM_PROMPT
    const skills = getSkills()
    const changes = renderChangesForPrompt(drainChanges())

    const input: TurnContextInput = {
        systemPrompt,
        passiveSkills: renderPassiveSkillsPrompt(skills),
        skillListing: renderActiveSkillListing(skills),
        context: options.context,
        workSummary: getWorkSummary(),
        ...(isGoalActive() ? { goal: getGoal() } : {}),
        changes,
        history: Array.isArray(options.history) ? options.history : [],
        userMessage: options.newUserMessage,
        userImages: options.images,
        userDocuments: options.documents
    }

    const segments: TurnSegment[] = buildTurnSegments(input)
    setContextSnapshot(segments)

    /** @desc 每轮重新注入的系统前缀（人设 / 技能 / 状态 / 摘要 / 目标 / 变化队列） */
    const prefixSegments = segments.filter((s) => s.id !== 'history' && s.id !== 'user')
    const prefixExtras = segmentsToMessages(prefixSegments, getDisabledSegments())
    const historyEnabled = !getDisabledSegments().includes('history')
    const userEnabled = !getDisabledSegments().includes('user')
    const userSegment = segments.find((s) => s.id === 'user')

    /** @desc 持久化的旧历史（压缩后会整体替换为「摘要 + 保留段」） */
    let persistedBase: ChatMessage[] = [...(options.history ?? [])]
    /** @desc 本轮用户消息（持久化副本） */
    const userMessages: ChatMessage[] = [...(userSegment?.messages ?? [])]
    /** @desc 本轮新产生的 assistant / tool 消息（持久化副本，不含 ephemeral） */
    const turnMessages: ChatMessage[] = []
    const messages: ChatMessage[] = [
        ...prefixExtras,
        ...(historyEnabled ? persistedBase : []),
        ...(userEnabled ? userMessages : [])
    ]

    const appendTurn: AppendMessage = (message) => {
        messages.push(message)
        turnMessages.push(message)
    }
    const appendEphemeral = (message: ChatMessage): void => {
        messages.push(message)
    }

    const baseToolContext: ToolContext = {
        signal: options.signal,
        requestView: options.requestView,
        notifyCalc: options.onCalcUpdate,
        sandboxRun: runInSandbox
    }
    const toolContext: ToolContext = {
        ...baseToolContext,
        askUser: options.onAskUser
            ? async (request) => {
                  markToolWaiting(request.kind === 'table' ? '等待用户填写表格' : '等待用户回答', 'ask_user')
                  try {
                      return await options.onAskUser!(request)
                  } finally {
                      setTurnPhase('tool', { toolName: 'ask_user' })
                  }
              }
            : undefined,
        drawHtml: options.onDrawHtml,
        persistConsent: options.onPersistConsent
            ? async (kind, detail) => {
                  markToolWaiting(kind === 'note' ? '等待用户确认持久化笔记' : '等待用户确认持久化沙箱', kind)
                  try {
                      return await options.onPersistConsent!(kind, detail)
                  } finally {
                      setTurnPhase('tool', { toolName: kind })
                  }
              }
            : undefined,
        compactMemory: async () => {
            const conversation = [...persistedBase, ...userMessages, ...turnMessages]
            const plan = planCompaction(conversation)
            if (!plan) throw new Error('当前历史太短，无法压缩（至少需要 4 条较旧消息且保留段落里要有用户消息边界）')
            const outcome = await summarizeMessages(cfg, plan.older, options.signal)
            if (!outcome.ok) throw new Error(outcome.error)
            const applied = applyCompaction(conversation, plan, outcome.summary)
            persistedBase = applied.history
            userMessages.length = 0
            turnMessages.length = 0
            messages.splice(0, messages.length, ...prefixExtras, ...persistedBase)
            recordCompaction({
                summarizedCount: applied.summarizedCount,
                tokensBefore: applied.tokensBefore,
                tokensAfter: applied.tokensAfter
            })
            emit({
                type: 'compaction',
                compaction: {
                    summarizedCount: applied.summarizedCount,
                    tokensBefore: applied.tokensBefore,
                    tokensAfter: applied.tokensAfter
                }
            })
            return {
                summarizedCount: applied.summarizedCount,
                tokensBefore: applied.tokensBefore,
                tokensAfter: applied.tokensAfter
            }
        },
        runSubagent: (request, signal) =>
            runSubagentTask(request, baseToolContext, systemPrompt, signal ?? options.signal)
    }

    const tools = availableTools(toolContext)
    const useResponses = supportsResponsesWebSearch(cfg.baseUrl, cfg.model) && !hasImageAttachments(messages)
    let text = ''
    let truncated = false
    let finished = false
    const maxRounds = cfg.maxToolRounds || MAX_TOOL_ROUNDS
    let goalHitLimit = false

    /**
     * @desc 模型输出停止时，若目标仍激活就追加「继续推进」提示并让回合继续。
     *  续写提示用 ephemeral 标记：只在本回合发给模型，不回传历史。
     */
    const continueGoal = (round: number, content: string): boolean => {
        const active = isGoalActive()
        const aborted = options.signal?.aborted === true
        if (!canAutoContinue({ active, aborted, nextRound: round + 1, maxRounds })) {
            if (active && !aborted) {
                goalHitLimit = true
                completeGoal()
            }
            return false
        }
        appendTurn({ role: 'assistant', content: content.trim() ? content : '（本轮没有正文输出）' })
        const count = getGoalContinuations() + 1
        appendEphemeral({
            role: 'user',
            content: buildGoalContinuation(count, getGoal()),
            ephemeral: true
        })
        markGoalContinuation()
        emit({ type: 'goal', message: `自动继续第 ${count} 次` })
        return true
    }

    beginTurn()
    try {
        for (let round = 0; round < maxRounds; round++) {
            if (useResponses) {
                const r = await runResponsesRound(
                    cfg,
                    messages,
                    tools,
                    toolContext,
                    emit,
                    options,
                    systemPrompt,
                    appendTurn
                )
                text = r.text
                if (isOutputTruncated(r.finishReason)) truncated = true
                recordRequestUsage(parseUsage(r.usage), {
                    promptTokens: estimateMessagesTokens(messages),
                    completionTokens: estimateTokens(r.text + r.reasoning)
                })
                if (r.done) {
                    if (continueGoal(round, r.text)) continue
                    if (r.text.trim()) appendTurn({ role: 'assistant', content: r.text })
                    finished = true
                    break
                }
                continue
            }

            const promptEstimate = estimateMessagesTokens(messages)
            const result = await chatCompletionStream(cfg.apiKey, messages, {
                sessionId,
                tools,
                reasoningEffort: toReasoningEffort(cfg.thinkingLevel),
                baseUrl: cfg.baseUrl,
                model: cfg.model,
                headers: cfg.headers,
                signal: options.signal,
                maxOutputTokens: cfg.maxOutputTokens,
                direct: cfg.directRequest,
                onDelta: (delta) => {
                    if (delta.content) {
                        text += delta.content
                        markStreaming()
                        emit({ type: 'ai', text: delta.content })
                    }
                    if (delta.reasoning) {
                        markStreaming()
                        emit({ type: 'reasoning', text: delta.reasoning })
                    }
                }
            })

            if (isOutputTruncated(result.finishReason)) truncated = true
            recordRequestUsage(parseUsage(result.usage), {
                promptTokens: promptEstimate,
                completionTokens: estimateTokens(result.content + result.reasoning)
            })

            if (result.toolCalls && result.toolCalls.length > 0) {
                appendTurn({
                    role: 'assistant',
                    content: result.content || '',
                    tool_calls: result.toolCalls.map((tc) => ({
                        id: tc.id,
                        type: 'function' as const,
                        function: { name: tc.name, arguments: tc.arguments }
                    }))
                })
                for (const tc of result.toolCalls) {
                    const args = parseToolArgs(tc.arguments)
                    const seq = nextToolSeq()
                    emit({ type: 'tool', toolName: tc.name, toolArgs: args, seq })
                    const output = await runToolCall(toolContext, tc.name, args, options.signal)
                    emit({
                        type: 'tool',
                        toolName: tc.name,
                        toolArgs: args,
                        resultLen: output.length,
                        resultText: output,
                        seq
                    })
                    appendTurn({ role: 'tool', tool_call_id: tc.id, content: output })
                }
                continue
            }

            if (result.content?.trim()) {
                text = result.content
            }
            if (continueGoal(round, result.content ?? '')) continue
            if (result.content?.trim()) appendTurn({ role: 'assistant', content: result.content })
            finished = true
            break
        }

        if (goalHitLimit) {
            emit({
                type: 'error',
                message: `目标自动继续已达到轮次上限（${maxRounds}）并停止；可在设置 → AI 配置里调大「工具轮次上限」，或稍后让助手继续`
            })
        }
        if (!finished) {
            emit({
                type: 'error',
                message: `已达到轮次上限（${maxRounds}），本轮提前停止${isGoalActive() ? '（目标仍在进行，可让助手继续）' : ''}；可在设置 → AI 配置里调大「工具轮次上限」`
            })
        }
        if (truncated) {
            emit({
                type: 'error',
                message: `回复达到单次输出上限（${cfg.maxOutputTokens} token）被截断；可在设置 → AI 配置里调大「单次最大输出」`
            })
        }
        emit({ type: 'done', text })
        options.onMessages?.([...persistedBase, ...userMessages, ...turnMessages].filter((m) => !m.ephemeral))
        return { ok: true, text }
    } finally {
        finishTurn()
    }
}
