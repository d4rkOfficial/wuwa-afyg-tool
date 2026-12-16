import type { DocumentAttachment } from './documents'

export interface ChatUserContent {
    text: string
    images?: string[]
    documents?: DocumentAttachment[]
}

export interface TextActivity {
    id: string
    kind: 'text' | 'reasoning' | 'notice'
    text: string
    tone?: 'info' | 'warn' | 'error'
}

export interface ToolActivity {
    id: string
    kind: 'tool'
    name: string
    args: Record<string, unknown>
    seq?: number
    status: 'running' | 'done' | 'error'
    icon: string
    title: string
    detail: string
    /** @desc 展开后显示的操作描述（普通工具是清晰人话；sandbox 是 JS 代码） */
    requestText: string
    /** @desc 结果说明 / 错误 / 返回值 */
    responseText?: string
    expanded?: boolean
}

export interface HtmlActivity {
    id: string
    kind: 'html'
    title?: string
    html: string
    height: number
}

export interface CompactionActivity {
    id: string
    kind: 'compaction'
    summarizedCount: number
    tokensBefore: number
    tokensAfter: number
}

export type AssistantActivity = TextActivity | ToolActivity | HtmlActivity | CompactionActivity

export interface ChatAssistantContent {
    activities: AssistantActivity[]
    done: boolean
}

export interface ChatInteraction {
    id: string
    createdAt: number
    user: ChatUserContent
    assistant: ChatAssistantContent
    /** @desc 整体收起（用户消息保留一行，助手步骤折叠） */
    collapsed?: boolean
}

export const INTERACTION_PAGE_SIZE = 12
export const INTERACTION_ACTIVITY_LIMIT = 120
