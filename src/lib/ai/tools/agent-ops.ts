// Agent 自身域工具：摘要、目标、记忆管理、子代理、提问（填空 / 表格）
import { defineTool, type SubagentRequest, type ToolContext } from './registry'
import {
    getWorkSummary,
    setWorkSummary,
    getGoal,
    isGoalActive,
    getGoalContinuations,
    setGoalState,
    completeGoal,
    resetGoal,
    getContextSegments,
    getDisabledSegments,
    toggleSegmentDisabled,
    resetDisabledSegments,
    getTurnUsage,
    getSessionUsage,
    getLastTurnSummary,
    getLastCompaction,
    hasContextSnapshot,
    getGoal as _getGoal
} from '$lib/ai/turn-state.svelte'
import { TURN_SEGMENT_LABELS, type TurnSegmentId } from '$lib/ai/turn-context'
import { formatTokens } from '$lib/ai/token-usage'
import {
    normalizeAskFillRequest,
    normalizeAskFillResult,
    normalizeAskTableRequest,
    normalizeAskTableResult,
    summarizeFillAnswers
} from './ask-user.utils'

const str = (v: unknown): string => String(v ?? '').trim()
const SEGMENT_IDS = Object.keys(TURN_SEGMENT_LABELS) as TurnSegmentId[]

defineTool('set_summary', {
    description:
        '更新「当前工作摘要」——显示在助手头部、给用户看的一句话。每轮开始或工作阶段变化时调用：用一句话概括正在做什么、进行到哪一步（建议 10~30 字）。它是给用户看的进度说明，不要写寒暄或结论；仍在做同一件事就沿用。传空串清空。',
    parameters: {
        type: 'object',
        properties: {
            summary: { type: 'string', description: '一句话工作摘要' }
        },
        required: ['summary']
    },
    handler: (args) => {
        const summary = str(args.summary)
        setWorkSummary(summary)
        return { summary, cleared: summary.length === 0 }
    }
})

defineTool('set_goal', {
    description:
        '设置或结束当前目标（goal）。设置后目标处于激活状态：当你在一次回复中停止调用工具但目标未完成时，系统会自动追加「继续推进」提示，直到你调用 status="done" 结束，因此适合多步骤任务（例如用户用文字描述整条轴并要求完成拉表）。用法：status="active"（默认）并传 text 设置/更新目标；status="done" 表示整个目标已经完成并停止自动继续；status="clear" 清空目标。**目标完成时务必调用 status="done"**，不要无限自动继续。',
    parameters: {
        type: 'object',
        properties: {
            text: { type: 'string', description: '目标正文（设置/更新目标时填写）' },
            status: {
                type: 'string',
                enum: ['active', 'done', 'clear'],
                description: 'active=设置/保持激活；done=完成并停止；clear=清空'
            }
        }
    },
    handler: (args) => {
        const status = str(args.status) || 'active'
        if (status === 'done') {
            completeGoal()
            return { status: 'done', active: false, text: getGoal() }
        }
        if (status === 'clear') {
            resetGoal()
            return { status: 'clear', active: false, text: '' }
        }
        if (status !== 'active') throw new Error('status 须为 active、done 或 clear')
        const text = str(args.text)
        if (!text) throw new Error('设置激活目标需要 text（目标正文）')
        setGoalState(text, true)
        return { status: 'active', active: true, text: getGoal(), continuations: getGoalContinuations() }
    }
})

defineTool('manage_memory', {
    description:
        '管理你自己的上下文记忆。action=status 查看当前上下文分段（名称、启用、字符数、估算 token、占比）、用量、禁用的分段、最近一次压缩记录、工作摘要与目标；action=compact 压缩历史（把较旧历史交给模型摘要成一段系统提示并替换，失败会报错且不改历史）；action=toggle_segment 临时启用/禁用一个上下文分段（segmentId 见 status 返回，enabled=false 表示后续请求不注入该段）；action=reset_segments 恢复全部临时禁用的分段。',
    parameters: {
        type: 'object',
        properties: {
            action: {
                type: 'string',
                enum: ['status', 'compact', 'toggle_segment', 'reset_segments'],
                description: '操作类型（默认 status）'
            },
            segmentId: {
                type: 'string',
                enum: SEGMENT_IDS,
                description:
                    'toggle_segment 的分段 id（persona/passiveSkills/activeSkills/context/workSummary/goal/changes/history/user）'
            },
            enabled: { type: 'boolean', description: 'toggle_segment 时 true=启用，false=禁用' }
        }
    },
    handler: async (args, ctx) => {
        const action = str(args.action) || 'status'
        if (action === 'status') {
            const segments = getContextSegments()
            const turn = getTurnUsage()
            const session = getSessionUsage()
            const last = getLastTurnSummary()
            return {
                hasSnapshot: hasContextSnapshot(),
                segments: segments.map((s) => ({
                    id: s.id,
                    label: s.label,
                    enabled: s.enabled,
                    empty: s.empty,
                    charCount: s.charCount,
                    tokens: s.tokens,
                    ratioPercent: Math.round(s.ratio * 100)
                })),
                disabled: getDisabledSegments(),
                usage: {
                    turnPromptTokens: turn.promptTokens,
                    turnCompletionTokens: turn.completionTokens,
                    sessionPromptTokens: session.promptTokens,
                    sessionCompletionTokens: session.completionTokens,
                    sessionRequests: session.requests,
                    promptText: formatTokens(turn.promptTokens)
                },
                lastCompaction: getLastCompaction(),
                summary: getWorkSummary(),
                goal: { text: getGoal(), active: isGoalActive(), continuations: getGoalContinuations() },
                lastTurn: last
                    ? { elapsedMs: last.elapsedMs, toolCalls: last.toolCalls, failedTools: last.failedTools }
                    : null
            }
        }
        if (action === 'compact') {
            if (!ctx.compactMemory) throw new Error('当前上下文不支持压缩历史')
            const result = await ctx.compactMemory()
            return { compacted: true, ...result }
        }
        if (action === 'toggle_segment') {
            const id = str(args.segmentId)
            if (!SEGMENT_IDS.includes(id as TurnSegmentId)) {
                throw new Error(`未知上下文分段：${id}（可用：${SEGMENT_IDS.join('/')}）`)
            }
            if (args.enabled === undefined) throw new Error('toggle_segment 需要 enabled（true/false）')
            const want = args.enabled === true
            const currentlyEnabled = !getDisabledSegments().includes(id as TurnSegmentId)
            if (want !== currentlyEnabled) toggleSegmentDisabled(id as TurnSegmentId)
            return { segmentId: id, enabled: want, disabled: getDisabledSegments() }
        }
        if (action === 'reset_segments') {
            resetDisabledSegments()
            return { disabled: getDisabledSegments() }
        }
        throw new Error('action 须为 status、compact、toggle_segment 或 reset_segments')
    }
})

// ── 子代理 ───────────────────────────────────────────────────────────

interface SubagentRecord {
    id: string
    name: string
    prompt: string
    status: 'running' | 'done' | 'error' | 'cancelled'
    startedAt: number
    finishedAt?: number
    rounds?: number
    toolCalls?: number
    text?: string
    error?: string
    controller: AbortController
    promise: Promise<void>
}

const SUBAGENTS = new Map<string, SubagentRecord>()
let subagentSeq = 0
const MAX_RUNNING_SUBAGENTS = 4

const recordView = (r: SubagentRecord) => ({
    id: r.id,
    name: r.name,
    prompt: r.prompt.length > 120 ? `${r.prompt.slice(0, 120)}…` : r.prompt,
    status: r.status,
    startedAt: r.startedAt,
    finishedAt: r.finishedAt ?? null,
    rounds: r.rounds ?? null,
    toolCalls: r.toolCalls ?? null,
    text: r.text,
    error: r.error
})

const makeSubagent = (ctx: ToolContext, request: SubagentRequest, name: string): SubagentRecord => {
    const run = ctx.runSubagent
    if (!run) throw new Error('当前上下文不支持子代理（缺少 runSubagent 能力）')
    const id = `sub-${++subagentSeq}`
    const controller = new AbortController()
    const record: SubagentRecord = {
        id,
        name,
        prompt: request.prompt,
        status: 'running',
        startedAt: Date.now(),
        controller,
        promise: Promise.resolve()
    }
    record.promise = (async () => {
        try {
            const result = await run(request, controller.signal)
            if (controller.signal.aborted) {
                record.status = 'cancelled'
                record.error = '已取消'
            } else if (result.ok) {
                record.status = 'done'
                record.text = result.text
                record.rounds = result.rounds
                record.toolCalls = result.toolCalls
            } else {
                record.status = 'error'
                record.error = result.error ?? '子代理执行失败'
                record.rounds = result.rounds
                record.toolCalls = result.toolCalls
            }
        } catch (e) {
            if (controller.signal.aborted) {
                record.status = 'cancelled'
                record.error = '已取消'
            } else {
                record.status = 'error'
                record.error = e instanceof Error ? e.message : String(e)
            }
        } finally {
            record.finishedAt = Date.now()
        }
    })()
    SUBAGENTS.set(id, record)
    return record
}

const waitRecord = async (record: SubagentRecord): Promise<void> => {
    await record.promise
}

defineTool('subagent', {
    description:
        '管理子代理（独立上下文的代理）：它们只看到你传入的 prompt 与 context，工具调用与中间过程不会污染你的上下文，只把最终结果返回给你。action=run 同步运行一个子代理并返回最终结果（prompt 必填，context 可选：把子代理需要知道的项目状态/资料粘贴进来，allowTools 可限制可用工具名，maxRounds 可限制工具轮次）；action=start 后台启动一个子代理并立即返回 id；action=status 查看全部或某个 id 的状态/结果；action=wait 等待指定 id（省略等全部运行中的）完成并返回结果；action=cancel 取消运行中的子代理；action=close 移除已结束的子代理记录（运行中的会先取消）；action=list 列出全部子代理。最多同时运行 4 个子代理。**适合把独立查证、批量计算、资料整理等子任务委托出去以节省上下文；子代理不会替你向用户提问，也不会修改聊天绘制块。**',
    parameters: {
        type: 'object',
        properties: {
            action: {
                type: 'string',
                enum: ['run', 'start', 'status', 'wait', 'cancel', 'close', 'list'],
                description: '操作类型（默认 run）'
            },
            prompt: { type: 'string', description: '子代理任务说明（必须自包含；子代理看不到当前对话）' },
            context: { type: 'string', description: '可选：提供给子代理的额外上下文（项目状态、资料、约束等）' },
            allowTools: {
                type: 'array',
                items: { type: 'string' },
                description: '可选：限制子代理只能使用的工具名列表；省略则继承当前大部分工具'
            },
            maxRounds: { type: 'number', description: '可选：子代理工具轮次上限' },
            name: { type: 'string', description: '可选：子代理名称' },
            id: { type: 'string', description: 'status/wait/cancel/close 的子代理 id' }
        }
    },
    requires: 'runSubagent',
    handler: async (args, ctx) => {
        const action = str(args.action) || 'run'
        if (action === 'run' || action === 'start') {
            const prompt = str(args.prompt)
            if (!prompt) throw new Error('缺少 prompt（子代理任务说明）')
            const running = [...SUBAGENTS.values()].filter((r) => r.status === 'running').length
            if (running >= MAX_RUNNING_SUBAGENTS) {
                throw new Error(`当前运行中的子代理已达上限 ${MAX_RUNNING_SUBAGENTS}，请等待或取消后再启动`)
            }
            const request: SubagentRequest = {
                prompt,
                ...(str(args.context) ? { context: str(args.context) } : {}),
                ...(Array.isArray(args.allowTools)
                    ? { allowTools: args.allowTools.map((t) => str(t)).filter(Boolean) }
                    : {}),
                ...(args.maxRounds !== undefined ? { maxRounds: Number(args.maxRounds) } : {})
            }
            const name = str(args.name) || `agent-${subagentSeq + 1}`
            const record = makeSubagent(ctx, request, name)
            if (action === 'start') return { started: true, ...recordView(record) }
            await waitRecord(record)
            if (record.status === 'error') throw new Error(record.error ?? '子代理执行失败')
            if (record.status === 'cancelled') throw new Error('子代理已取消')
            return { ...recordView(record), status: record.status }
        }
        if (action === 'list') {
            return { subagents: [...SUBAGENTS.values()].map(recordView) }
        }
        if (action === 'status') {
            const id = str(args.id)
            if (id) {
                const record = SUBAGENTS.get(id)
                if (!record) throw new Error(`未找到子代理：${id}`)
                return recordView(record)
            }
            return { subagents: [...SUBAGENTS.values()].map(recordView) }
        }
        if (action === 'wait') {
            const id = str(args.id)
            if (id) {
                const record = SUBAGENTS.get(id)
                if (!record) throw new Error(`未找到子代理：${id}`)
                await waitRecord(record)
                return recordView(record)
            }
            const running = [...SUBAGENTS.values()].filter((r) => r.status === 'running')
            await Promise.all(running.map(waitRecord))
            return { subagents: [...SUBAGENTS.values()].map(recordView) }
        }
        if (action === 'cancel') {
            const id = str(args.id)
            if (!id) throw new Error('cancel 需要 id')
            const record = SUBAGENTS.get(id)
            if (!record) throw new Error(`未找到子代理：${id}`)
            record.controller.abort()
            await record.promise
            return recordView(record)
        }
        if (action === 'close') {
            const id = str(args.id)
            if (!id) throw new Error('close 需要 id')
            const record = SUBAGENTS.get(id)
            if (!record) throw new Error(`未找到子代理：${id}`)
            if (record.status === 'running') record.controller.abort()
            await record.promise
            SUBAGENTS.delete(id)
            return { closed: true, id }
        }
        throw new Error('action 须为 run、start、status、wait、cancel、close 或 list')
    }
})

// ── 提问 ───────────────────────────────────────────────────────────────

defineTool('ask_user', {
    description:
        '向用户提出一组**填空题**（只支持填空题，不要问是否题，也不要出单选题/多选题；需要多行结构化填写时改用 ask_table）。参数 questions:[{id?, question, description?, placeholder?, required?}]，最多 20 题；用户逐题填写后一次性返回 answers:[{id, question, answer, skipped}] 与 submitted；用户放弃时 submitted=false。适合询问只有用户才知道的事实、偏好、名称、数值口径等；能自己查到的先用工具查。',
    parameters: {
        type: 'object',
        properties: {
            title: { type: 'string', description: '整组问题标题' },
            description: { type: 'string', description: '为什么问这些（可选）' },
            questions: {
                type: 'array',
                minItems: 1,
                maxItems: 20,
                items: {
                    type: 'object',
                    properties: {
                        id: { type: 'string', description: '稳定 id（可省略，自动补 q1/q2…）' },
                        question: { type: 'string', description: '填空题问题正文' },
                        description: { type: 'string', description: '补充说明（可选）' },
                        placeholder: { type: 'string', description: '输入框占位提示（可选）' },
                        required: { type: 'boolean', description: '是否必答（默认 false）' }
                    },
                    required: ['question']
                }
            }
        },
        required: ['questions']
    },
    requires: 'askUser',
    handler: async (args, ctx) => {
        const askUser = ctx.askUser
        if (!askUser) throw new Error('当前上下文不支持交互式提问')
        const { request, notes: requestNotes } = normalizeAskFillRequest(args)
        const raw = await askUser(request)
        const { result, notes: resultNotes } = normalizeAskFillResult(raw, request.questions)
        return {
            kind: 'fill',
            submitted: result.submitted,
            answers: result.answers,
            answerSummary: summarizeFillAnswers(result.answers),
            notes: [...requestNotes, ...resultNotes]
        }
    }
})

defineTool('ask_table', {
    description:
        '向用户丢出一张**待填表格**（最多 10 行、3 列），适合一次性收集结构化信息或让用户补齐/修正已知表格。参数 columns 为列名数组（1-3 列），rows 为初始行（1-10 行，每行最多 3 个单元格字符串；可预填已知内容，留空让用户补全）。用户提交后返回 columns 与填写后的 rows（submitted=false 表示用户放弃）。不要用它问是否题；普通少量填空题用 ask_user。',
    parameters: {
        type: 'object',
        properties: {
            title: { type: 'string', description: '表格标题' },
            description: { type: 'string', description: '填写说明（可选）' },
            columns: {
                type: 'array',
                minItems: 1,
                maxItems: 3,
                items: { type: 'string' },
                description: '列名（1-3 列）'
            },
            rows: {
                type: 'array',
                minItems: 1,
                maxItems: 10,
                description: '初始行（1-10 行，每行最多 3 个单元格）',
                items: { type: 'array', items: { type: 'string' } }
            }
        },
        required: ['columns']
    },
    requires: 'askUser',
    handler: async (args, ctx) => {
        const askUser = ctx.askUser
        if (!askUser) throw new Error('当前上下文不支持交互式提问')
        const request = normalizeAskTableRequest(args)
        const raw = await askUser(request)
        const { result, notes } = normalizeAskTableResult(raw, request.columns, request.rows)
        return {
            kind: 'table',
            submitted: result.submitted,
            columns: result.columns,
            rows: result.rows,
            notes
        }
    }
})
