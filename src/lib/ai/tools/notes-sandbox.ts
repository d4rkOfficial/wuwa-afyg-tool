// 笔记 KV 与脚本工具：默认临时，持久化需用户同意
import { defineTool, availableTools, executeTool, type ToolContext } from './registry'
import {
    loadNotes,
    getTempNotes,
    getPersistNotes,
    getNote,
    setNote,
    deleteNote,
    clearNotes,
    type NoteScope,
    type NoteValue
} from '$lib/data/ai-notes.svelte'
import {
    loadSandboxSnippets,
    getTempSandboxSnippets,
    getPersistSandboxSnippets,
    getSandboxStats,
    getSandboxSnippetSources,
    saveSandboxSnippet,
    deleteSandboxSnippet,
    recordSandboxRun,
    type SandboxScope
} from '$lib/data/ai-sandbox.svelte'
import { hasPersistConsent, grantPersistConsent, type PersistKind } from '$lib/ai/persist-consent'
import { RUN_JS_MAX_ERROR_CHARS } from '$lib/ai/sandbox/protocol'
import { truncateText } from '$lib/ai/sandbox/format'

const str = (v: unknown): string => String(v ?? '').trim()

const readScope = (value: unknown, fallback: NoteScope | SandboxScope = 'temp'): NoteScope => {
    if (value === undefined || value === null || value === '') return fallback
    const scope = str(value)
    if (scope !== 'temp' && scope !== 'persist') throw new Error('scope 须为 temp 或 persist')
    return scope
}

const ensurePersistConsent = async (ctx: ToolContext, kind: PersistKind, detail: string): Promise<void> => {
    if (hasPersistConsent(kind)) return
    if (!ctx.persistConsent) {
        throw new Error(`当前环境不支持持久化确认：默认只能使用临时${kind === 'note' ? '笔记' : '沙箱'}`)
    }
    const ok = await ctx.persistConsent(kind, detail)
    if (!ok) throw new Error('用户拒绝持久化，本次请改用 scope="temp" 或放弃保存')
    grantPersistConsent(kind)
}

const validKey = (raw: unknown): string => {
    const key = str(raw)
    if (!key) throw new Error('key 不能为空')
    if (key.length > 120) throw new Error('key 长度不能超过 120')
    return key
}

defineTool('note', {
    description:
        '读写 Agent 笔记 KV（默认临时笔记，仅当前对话内存有效；scope="persist" 才写入持久化笔记，首次持久化会请求用户同意）。用于存储用户偏好、命名口径、长任务备忘、从资料确认的结论等。action=list 列出临时与持久化笔记（可用 scope 只列一侧）；action=get 读取一条（key，scope 省略时先查临时再查持久化）；action=set 写入（key,value,scope 默认 temp；value 可为字符串或 JSON 值）；action=delete 删除一条（key,scope 默认 temp）；action=clear 清空一侧（scope 默认 temp；持久化需同意）。**默认用临时笔记；只有用户明确要求或用户同意持久化时才用 persist。**',
    parameters: {
        type: 'object',
        properties: {
            action: {
                type: 'string',
                enum: ['list', 'get', 'set', 'delete', 'clear'],
                description: '操作类型（默认 list）'
            },
            key: { type: 'string', description: '笔记键名' },
            value: {
                type: ['string', 'number', 'boolean', 'object', 'array', 'null'],
                description: 'set 时保存的值'
            },
            scope: {
                type: 'string',
                enum: ['temp', 'persist'],
                description: '笔记范围：temp 临时（默认）/ persist 持久化（需用户同意）'
            }
        }
    },
    handler: async (args, ctx) => {
        await loadNotes()
        const action = str(args.action) || 'list'
        const scopeRaw = args.scope === undefined || args.scope === '' ? null : readScope(args.scope)
        if (action === 'list') {
            const format = (entries: Record<string, { key: string; value: NoteValue; updatedAt: number }>) =>
                Object.values(entries)
                    .sort((a, b) => a.key.localeCompare(b.key))
                    .map((e) => ({ key: e.key, value: e.value, updatedAt: e.updatedAt }))
            return {
                ...(scopeRaw === null || scopeRaw === 'temp' ? { temp: format(getTempNotes()) } : {}),
                ...(scopeRaw === null || scopeRaw === 'persist' ? { persist: format(getPersistNotes()) } : {}),
                hint: '临时笔记只对当前对话生效；持久化笔记跨对话保存'
            }
        }
        if (action === 'get') {
            const key = validKey(args.key)
            if (scopeRaw === 'persist') {
                const hit = getNote('persist', key)
                return hit ? { scope: 'persist', note: hit } : { found: false, scope: 'persist', key }
            }
            if (scopeRaw === 'temp') {
                const hit = getNote('temp', key)
                return hit ? { scope: 'temp', note: hit } : { found: false, scope: 'temp', key }
            }
            const tempHit = getNote('temp', key)
            if (tempHit) return { scope: 'temp', note: tempHit }
            const persistHit = getNote('persist', key)
            if (persistHit) return { scope: 'persist', note: persistHit }
            return { found: false, key }
        }
        if (action === 'set') {
            const key = validKey(args.key)
            if (args.value === undefined) throw new Error('缺少 value')
            const scope = (scopeRaw ?? 'temp') as NoteScope
            if (scope === 'persist') await ensurePersistConsent(ctx, 'note', `保存持久化笔记「${key}」`)
            const entry = await setNote(scope, key, args.value as NoteValue)
            return { saved: true, scope, note: entry }
        }
        if (action === 'delete') {
            const key = validKey(args.key)
            const scope = (scopeRaw ?? 'temp') as NoteScope
            if (scope === 'persist') await ensurePersistConsent(ctx, 'note', `删除持久化笔记「${key}」`)
            const removed = await deleteNote(scope, key)
            return { removed, scope, key }
        }
        if (action === 'clear') {
            const scope = (scopeRaw ?? 'temp') as NoteScope
            if (scope === 'persist') await ensurePersistConsent(ctx, 'note', '清空全部持久化笔记')
            const count = await clearNotes(scope)
            return { cleared: count, scope }
        }
        throw new Error('action 须为 list、get、set、delete 或 clear')
    }
})

const toSandboxOutput = (result: {
    ok: boolean
    value?: unknown
    logs: string[]
    truncated?: boolean
    error?: string
}): { value: unknown; logs: string[]; truncated?: boolean } => {
    if (!result.ok) {
        const logText = result.logs.length > 0 ? `\n--- 脚本日志 ---\n${result.logs.join('\n')}` : ''
        throw new Error(truncateText(`${result.error ?? '脚本执行失败'}${logText}`, RUN_JS_MAX_ERROR_CHARS).text)
    }
    return {
        value: result.value,
        logs: result.logs,
        ...(result.truncated ? { truncated: true } : {})
    }
}

const injectableNames = (ctx: ToolContext): string[] =>
    availableTools(ctx)
        .map((d) => d.function.name)
        .filter((name) => name !== 'script')

defineTool('script', {
    description:
        '在当前 JS 脚本运行环境（隔离 Worker）里运行脚本、保存复用函数（默认临时；scope="persist" 保存的片段会持久化，首次需用户同意）。脚本跨调用保留 globalThis，可定义函数并复用；脚本里所有可用工具都注入为全局函数（也可用 tools.xxx），用 await 调用并直接拿 data（失败 throw），可写顶层 await 与 return 返回结果；console.log 日志会一并回传；运行环境没有 DOM、网络、存储和密钥。action=run 执行 code（可用之前 save 的片段；上限 20000 字符输出 / 120 秒超时 / 50 次工具调用，目标（goal）进行中时不限工具调用次数）；action=save 保存可复用片段（name,code,scope 默认 temp）；action=get 读取片段（name,scope 可省略）；action=list 查看临时/持久化片段和运行状态；action=delete 删除片段（name,scope）；action=clear 清空片段（scope 默认 temp，持久化需同意）。**做批量计算、批量绑定 buff、批量配置时优先写 JS 代码在脚本里处理，而不是逐条调用工具。**',
    parameters: {
        type: 'object',
        properties: {
            action: {
                type: 'string',
                enum: ['run', 'save', 'get', 'list', 'delete', 'clear'],
                description: '操作类型（默认 run）'
            },
            code: { type: 'string', description: 'run 时执行的 JS 脚本 / save 时的函数片段源码' },
            name: { type: 'string', description: 'save/get/delete 的片段名' },
            scope: {
                type: 'string',
                enum: ['temp', 'persist'],
                description: '片段范围：temp 临时（默认）/ persist 持久化（需用户同意）'
            }
        }
    },
    handler: async (args, ctx) => {
        await loadSandboxSnippets()
        const action = str(args.action) || 'run'
        const scopeRaw = args.scope === undefined || args.scope === '' ? null : readScope(args.scope)
        if (action === 'run') {
            const source = str(args.code)
            if (!source) throw new Error('缺少 code')
            const startedAt = Date.now()
            const sandboxRun = ctx.sandboxRun
            const windowRun = ctx.windowRun
            try {
                let result
                if (sandboxRun) {
                    result = await sandboxRun({
                        source,
                        toolNames: injectableNames(ctx),
                        invoke: (name, toolArgs) => executeTool(ctx, name, toolArgs),
                        prelude: getSandboxSnippetSources(),
                        unlimitedToolCalls: ctx.goalActive?.() === true
                    })
                } else if (windowRun) {
                    result = await windowRun({ source })
                } else {
                    throw new Error('当前上下文不支持脚本执行')
                }
                recordSandboxRun(result.ok, Date.now() - startedAt)
                return toSandboxOutput(result)
            } catch (e) {
                recordSandboxRun(false, Date.now() - startedAt)
                throw e
            }
        }
        if (action === 'save') {
            const name = str(args.name)
            const code = typeof args.code === 'string' ? args.code : ''
            if (!name) throw new Error('缺少 name')
            if (name.length > 80) throw new Error('name 长度不能超过 80')
            if (!code.trim()) throw new Error('缺少 code（函数片段源码）')
            const scope = (scopeRaw ?? 'temp') as SandboxScope
            if (scope === 'persist') await ensurePersistConsent(ctx, 'sandbox', `保存持久化脚本片段「${name}」`)
            const snippet = await saveSandboxSnippet(scope, name, code)
            return { saved: true, scope, snippet: { ...snippet, code: undefined, chars: snippet.code.length } }
        }
        if (action === 'get') {
            const name = str(args.name)
            if (!name) throw new Error('缺少 name')
            const lookup = (entries: Record<string, { name: string; code: string; updatedAt: number }>) =>
                entries[name]
                    ? { name: entries[name].name, code: entries[name].code, updatedAt: entries[name].updatedAt }
                    : null
            if (scopeRaw === 'persist') {
                const hit = lookup(getPersistSandboxSnippets())
                return hit ? { scope: 'persist', snippet: hit } : { found: false, scope: 'persist', name }
            }
            if (scopeRaw === 'temp') {
                const hit = lookup(getTempSandboxSnippets())
                return hit ? { scope: 'temp', snippet: hit } : { found: false, scope: 'temp', name }
            }
            const tempHit = lookup(getTempSandboxSnippets())
            if (tempHit) return { scope: 'temp', snippet: tempHit }
            const persistHit = lookup(getPersistSandboxSnippets())
            return persistHit ? { scope: 'persist', snippet: persistHit } : { found: false, name }
        }
        if (action === 'list') {
            const view = (entries: Record<string, { name: string; code: string; updatedAt: number }>) =>
                Object.values(entries)
                    .sort((a, b) => a.name.localeCompare(b.name))
                    .map((s) => ({ name: s.name, chars: s.code.length, updatedAt: s.updatedAt }))
            return {
                ...(scopeRaw === null || scopeRaw === 'temp' ? { temp: view(getTempSandboxSnippets()) } : {}),
                ...(scopeRaw === null || scopeRaw === 'persist' ? { persist: view(getPersistSandboxSnippets()) } : {}),
                stats: getSandboxStats()
            }
        }
        if (action === 'delete') {
            const name = str(args.name)
            if (!name) throw new Error('缺少 name')
            const scope = (scopeRaw ?? 'temp') as SandboxScope
            if (scope === 'persist') await ensurePersistConsent(ctx, 'sandbox', `删除持久化脚本片段「${name}」`)
            const removed = await deleteSandboxSnippet(scope, name)
            return { removed, scope, name }
        }
        if (action === 'clear') {
            const scope = (scopeRaw ?? 'temp') as SandboxScope
            if (scope === 'persist') await ensurePersistConsent(ctx, 'sandbox', '清空全部持久化脚本片段')
            const entries =
                scope === 'persist' ? Object.keys(getPersistSandboxSnippets()) : Object.keys(getTempSandboxSnippets())
            for (const name of entries) await deleteSandboxSnippet(scope, name)
            return { cleared: entries.length, scope }
        }
        throw new Error('action 须为 run、save、get、list、delete 或 clear')
    }
})
