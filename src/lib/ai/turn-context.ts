import type { ChatMessage } from './client'
import type { DocumentAttachment } from './documents'
import { formatDocumentsForPrompt } from './documents'
import { estimateMessagesTokens } from './token-usage'

export interface TurnContextInput {
    systemPrompt: string
    passiveSkills?: string
    skillListing?: string
    context?: string
    workSummary?: string
    goal?: string
    changes?: string
    history?: ChatMessage[]
    userMessage?: string
    userImages?: string[]
    userDocuments?: DocumentAttachment[]
}

export type TurnSegmentId =
    'persona' | 'passiveSkills' | 'activeSkills' | 'context' | 'workSummary' | 'goal' | 'changes' | 'history' | 'user'

export const TURN_SEGMENT_LABELS: Record<TurnSegmentId, string> = {
    persona: '人设',
    passiveSkills: '被动技能正文',
    activeSkills: '主动技能清单',
    context: '当前状态',
    workSummary: '工作摘要',
    goal: '目标',
    changes: '变化队列',
    history: '对话历史',
    user: '本轮用户输入'
}

export const TURN_SEGMENT_HINTS: Record<TurnSegmentId, string> = {
    persona: '系统人设提示词（设置 → 助手设置 → 提示词），临时禁用后模型将失去角色与工具约定',
    passiveSkills: '启用中的被动技能正文，每轮常驻注入',
    activeSkills: '启用中的主动技能「名称 + 一句话描述」清单，正文由 skill(action=use) 按需激活',
    context: '当前工程 / 阶段锁定状态 / 视图（以本条为准）',
    workSummary: '要求 AI 每轮先用 set_summary 更新的工作摘要',
    goal: '当前目标与自动继续状态',
    changes: '自上次对话以来的工程改动，回合开始时取出并清空队列',
    history: '上一轮回传的完整消息序列（含其中的工具调用与结果）',
    user: '本轮用户输入（含图片与文档附件）'
}

export interface TurnSegment {
    id: TurnSegmentId
    label: string
    text: string
    messages: ChatMessage[]
    tokens: number
}

const trimmed = (value?: string): string => (typeof value === 'string' ? value.trim() : '')

export const renderContextMessage = (context: string): string =>
    `【当前状态】${context.trim()}\n注意：工程、阶段锁定与视图可能在对话期间被用户切换，以本条状态为准。`

export const renderWorkSummaryMessage = (summary: string): string =>
    [
        '【当前工作摘要】这是显示在助手悬浮窗标题上、给用户看的一句话摘要。',
        '要求：每轮回复开始前先调用 set_summary 更新它，用一句话概括「正在做什么 / 进行到哪一步」。',
        '面向用户而不是给自己看的备忘：写清在做什么，不要写寒暄、过程或本次回答的结论。',
        summary
            ? `你上一轮的摘要：「${summary}」。若仍在做同一件事就沿用或精炼，转向新任务才改写。`
            : '目前还没有摘要，本轮请先写一条。'
    ].join('\n')

export const renderGoalMessage = (goal: string): string =>
    [
        `【当前目标】${goal.trim()}`,
        '目标处于激活状态：完成所有步骤前不要提前结束；确认整个目标完成后调用 set_goal(status="done")。'
    ].join('\n')

const toSegment = (id: TurnSegmentId, text: string, messages: ChatMessage[]): TurnSegment => ({
    id,
    label: TURN_SEGMENT_LABELS[id],
    text,
    messages,
    tokens: estimateMessagesTokens(messages)
})

export const buildTurnSegments = (input: TurnContextInput): TurnSegment[] => {
    const segments: TurnSegment[] = []
    const persona = input.systemPrompt ?? ''
    segments.push(toSegment('persona', persona, [{ role: 'system', content: persona }]))

    const optional = (id: TurnSegmentId, raw: string | undefined, render?: (text: string) => string): TurnSegment => {
        const body = trimmed(raw)
        const text = body ? (render ? render(body) : body) : ''
        return toSegment(id, text, text ? [{ role: 'system', content: text }] : [])
    }

    segments.push(optional('passiveSkills', input.passiveSkills))
    segments.push(optional('activeSkills', input.skillListing))
    segments.push(optional('context', input.context, renderContextMessage))

    const workSummaryText = renderWorkSummaryMessage(trimmed(input.workSummary))
    segments.push(toSegment('workSummary', workSummaryText, [{ role: 'system', content: workSummaryText }]))

    const goalText = trimmed(input.goal)
    segments.push(
        goalText
            ? toSegment('goal', renderGoalMessage(goalText), [{ role: 'system', content: renderGoalMessage(goalText) }])
            : toSegment('goal', '', [])
    )

    segments.push(optional('changes', input.changes))

    const history = Array.isArray(input.history) ? input.history : []
    segments.push(toSegment('history', history.map((m) => m.content).join('\n\n'), history))

    const userMessage = trimmed(input.userMessage)
    const userImages = input.userImages ?? []
    const userDocuments = input.userDocuments ?? []
    const docText = userDocuments.length > 0 ? formatDocumentsForPrompt(userDocuments) : ''
    const contentParts = [userMessage, docText].filter(Boolean).join('\n\n')
    const hasUserContent = Boolean(contentParts) || userImages.length > 0
    const displayExtras: string[] = []
    if (userImages.length > 0) displayExtras.push(`附 ${userImages.length} 张图片`)
    if (userDocuments.length > 0) displayExtras.push(`附文档：${userDocuments.map((d) => d.name).join('、')}`)
    const userDisplay =
        displayExtras.length > 0
            ? [userMessage, `（${displayExtras.join('；')}）`].filter(Boolean).join('\n')
            : userMessage
    segments.push(
        toSegment(
            'user',
            userDisplay,
            hasUserContent
                ? [
                      {
                          role: 'user',
                          content: contentParts,
                          ...(userImages.length > 0 ? { images: userImages } : {}),
                          ...(userDocuments.length > 0 ? { documents: userDocuments } : {})
                      }
                  ]
                : []
        )
    )

    return segments
}

export const segmentsToMessages = (
    segments: readonly TurnSegment[],
    disabled: readonly TurnSegmentId[] = []
): ChatMessage[] => segments.filter((s) => !disabled.includes(s.id)).flatMap((s) => s.messages)

export const buildTurnMessages = (input: TurnContextInput): ChatMessage[] =>
    segmentsToMessages(buildTurnSegments(input))
