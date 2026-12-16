// AI 工具注册表：schema 定义 + 执行器；所有工具统一走能力门控
import type { ChatToolCall } from '$lib/ai/client'
import type { AskUserFn } from './ask-user.types'
import type { RunScriptFn } from '$lib/ai/sandbox/protocol'
import type { PersistKind } from '$lib/ai/persist-consent'

export interface DrawHtmlRequest {
    title?: string
    html: string
    height?: number
}

export interface SubagentRequest {
    prompt: string
    context?: string
    allowTools?: string[]
    maxRounds?: number
}

export interface SubagentResult {
    ok: boolean
    text: string
    error?: string
    rounds?: number
    toolCalls?: number
}

export type SubagentRunFn = (request: SubagentRequest, signal?: AbortSignal) => Promise<SubagentResult>

export interface MemoryCompactResult {
    summarizedCount: number
    tokensBefore: number
    tokensAfter: number
}

export interface ToolContext {
    signal?: AbortSignal
    requestView?: (view: string) => void
    notifyCalc?: () => void
    askUser?: AskUserFn
    drawHtml?: (request: DrawHtmlRequest) => { id: string; ok: boolean }
    persistConsent?: (kind: PersistKind, detail: string) => Promise<boolean>
    compactMemory?: () => Promise<MemoryCompactResult>
    runSubagent?: SubagentRunFn
    sandboxRun?: RunScriptFn
    windowRun?: RunScriptFn
    /** @desc 当前是否处于未完成的目标（goal）模式：目标进行中脚本工具调用不设次数上限 */
    goalActive?: () => boolean
}

export interface ToolDefinition {
    type: 'function'
    function: {
        name: string
        description: string
        parameters: Record<string, unknown>
    }
}

export interface ToolHandler {
    requires?: keyof ToolContext
    handler: (args: Record<string, unknown>, ctx: ToolContext) => Promise<unknown> | unknown
}

const definitions: ToolDefinition[] = []
const handlers = new Map<string, ToolHandler>()

export function defineTool(
    name: string,
    spec: {
        description: string
        parameters?: Record<string, unknown>
        requires?: keyof ToolContext
        handler: ToolHandler['handler']
    }
): void {
    const existing = definitions.find((d) => d.function.name === name)
    if (existing) {
        existing.function.description = spec.description
        existing.function.parameters = spec.parameters ?? { type: 'object', properties: {} }
    } else {
        definitions.push({
            type: 'function',
            function: {
                name,
                description: spec.description,
                parameters: spec.parameters ?? { type: 'object', properties: {} }
            }
        })
    }
    handlers.set(name, { requires: spec.requires, handler: spec.handler })
}

export function buildTools(): ToolDefinition[] {
    return definitions
}

export function availableTools(ctx: ToolContext): ToolDefinition[] {
    return definitions.filter((d) => {
        const need = handlers.get(d.function.name)?.requires
        return !need || Boolean(ctx[need])
    })
}

export function isToolAvailable(ctx: ToolContext, name: string): boolean {
    const need = handlers.get(name)?.requires
    return !need || Boolean(ctx[need])
}

export function toolRequires(name: string): keyof ToolContext | undefined {
    return handlers.get(name)?.requires
}

export async function executeTool(ctx: ToolContext, name: string, args: Record<string, unknown>): Promise<string> {
    const handler = handlers.get(name)
    if (!handler) return JSON.stringify({ ok: false, error: `未知工具：${name}` })
    if (handler.requires && !ctx[handler.requires]) {
        return JSON.stringify({
            ok: false,
            error: `当前上下文不支持工具 ${name}：缺少宿主能力 ${handler.requires}（该工具需要交互界面，远程接管通道无法调用）`
        })
    }
    try {
        const data = await handler.handler(args, ctx)
        return JSON.stringify({ ok: true, data: data ?? null })
    } catch (e) {
        return JSON.stringify({ ok: false, error: e instanceof Error ? e.message : String(e) })
    }
}

export const summarizeToolOutput = (output: string): { ok?: boolean; summary: string } => {
    try {
        const parsed = JSON.parse(output) as { ok?: boolean; error?: string; cancelled?: boolean; data?: unknown }
        const ok = typeof parsed?.ok === 'boolean' ? parsed.ok : undefined
        if (ok === false) {
            const reason = parsed.cancelled ? '用户已取消' : (parsed.error ?? '执行失败')
            return { ok: false, summary: String(reason) }
        }
        return { ok, summary: `${output.length} 字符` }
    } catch {
        return { ok: undefined, summary: `${output.length} 字符` }
    }
}

export type { ChatToolCall }
export type {
    AskFillQuestion,
    AskRequest,
    AskResult,
    AskTableRequest,
    AskTableResult,
    AskUserAnswer,
    AskUserFn,
    AskUserRequest,
    AskUserResult
} from './ask-user.types'
