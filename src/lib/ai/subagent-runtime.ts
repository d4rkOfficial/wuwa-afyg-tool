// 子代理运行时：独立消息上下文 + 受限工具循环，只返回最终结果
import { chatCompletionStream, isOutputTruncated, type ChatMessage } from './client'
import {
    availableTools,
    executeTool,
    type SubagentRequest,
    type SubagentResult,
    type ToolContext
} from './tools/registry'
import { resolveAiConfig } from './session-overrides.svelte'
import { toReasoningEffort } from './thinking'
import { createOpenCodeSessionId } from './provider-headers'
import { isGoalActive } from './turn-state.svelte'

const DENY_TOOLS = new Set(['subagent', 'ask_user', 'ask_table', 'draw', 'set_summary', 'set_goal', 'manage_memory'])

const parseArgs = (raw: string): Record<string, unknown> => {
    try {
        const value = JSON.parse(raw || '{}')
        return value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
    } catch {
        return {}
    }
}

export const runSubagentTask = async (
    request: SubagentRequest,
    parentCtx: ToolContext,
    parentSystemPrompt: string,
    signal?: AbortSignal
): Promise<SubagentResult> => {
    const cfg = resolveAiConfig()
    if (!cfg.apiKey.trim()) return { ok: false, text: '', error: '未配置 API Key' }
    const subCtx: ToolContext = {
        ...parentCtx,
        signal,
        askUser: undefined,
        drawHtml: undefined,
        persistConsent: undefined,
        compactMemory: undefined,
        runSubagent: undefined,
        requestView: undefined
    }
    const allow =
        Array.isArray(request.allowTools) && request.allowTools.length > 0
            ? new Set(request.allowTools.map((t) => String(t).trim()).filter(Boolean))
            : null
    const tools = availableTools(subCtx).filter((def) => {
        const name = def.function.name
        if (DENY_TOOLS.has(name)) return false
        return !allow || allow.has(name)
    })
    const system = [
        parentSystemPrompt.trim(),
        '',
        '【子代理】你是主代理委派的子代理，只负责完成下面的子任务并返回结果。',
        '不要向用户提问；信息不足时基于已有上下文做出最合理处理并在结果中说明假设。',
        '完成后直接给出简洁、可执行的结论与关键数据，不要复述整个工具过程。'
    ]
        .filter(Boolean)
        .join('\n')
    const userContent = request.context?.trim()
        ? `${request.prompt}\n\n【上下文】\n${request.context.trim()}`
        : request.prompt
    const messages: ChatMessage[] = [
        { role: 'system', content: system },
        { role: 'user', content: userContent }
    ]
    const maxRounds = Math.max(1, Math.min(200, Number(request.maxRounds) || cfg.maxToolRounds || 48))
    let toolCalls = 0
    const sessionId = createOpenCodeSessionId()

    for (let round = 1; ; round++) {
        if (!isGoalActive() && round > maxRounds) {
            return {
                ok: false,
                text: '',
                error: `子代理达到工具轮次上限（${maxRounds}）`,
                rounds: maxRounds,
                toolCalls
            }
        }
        if (signal?.aborted) return { ok: false, text: '', error: '子代理已取消', rounds: round - 1, toolCalls }
        let result
        try {
            result = await chatCompletionStream(cfg.apiKey, messages, {
                sessionId,
                tools,
                reasoningEffort: toReasoningEffort(cfg.thinkingLevel),
                baseUrl: cfg.baseUrl,
                model: cfg.model,
                headers: cfg.headers,
                signal,
                maxOutputTokens: cfg.maxOutputTokens,
                direct: cfg.directRequest
            })
        } catch (e) {
            return {
                ok: false,
                text: '',
                error: e instanceof Error ? e.message : '子代理请求失败',
                rounds: round - 1,
                toolCalls
            }
        }
        if (isOutputTruncated(result.finishReason)) {
            return {
                ok: false,
                text: result.content ?? '',
                error: '子代理输出达到上限被截断',
                rounds: round,
                toolCalls
            }
        }
        if (result.toolCalls && result.toolCalls.length > 0) {
            messages.push({
                role: 'assistant',
                content: result.content || '',
                tool_calls: result.toolCalls.map((tc) => ({
                    id: tc.id,
                    type: 'function' as const,
                    function: { name: tc.name, arguments: tc.arguments }
                }))
            })
            for (const tc of result.toolCalls) {
                if (signal?.aborted) return { ok: false, text: '', error: '子代理已取消', rounds: round, toolCalls }
                toolCalls += 1
                const output = await executeTool(subCtx, tc.name, parseArgs(tc.arguments))
                messages.push({ role: 'tool', tool_call_id: tc.id, content: output })
            }
            continue
        }
        return { ok: true, text: (result.content ?? '').trim(), rounds: round, toolCalls }
    }
}
