import {
    MAX_FILL_QUESTIONS,
    MAX_TABLE_COLUMNS,
    MAX_TABLE_ROWS,
    type AskFillQuestion,
    type AskTableRequest,
    type AskTableResult,
    type AskUserRequest,
    type AskUserResult
} from './ask-user.types'

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')

export interface NormalizedFillRequest {
    request: AskUserRequest
    notes: string[]
}

export const normalizeAskFillRequest = (args: Record<string, unknown>): NormalizedFillRequest => {
    const notes: string[] = []
    const rawQuestions = args.questions
    if (!Array.isArray(rawQuestions) || rawQuestions.length === 0) {
        throw new Error('questions 不能为空，至少提供 1 道填空题')
    }
    if (rawQuestions.length > MAX_FILL_QUESTIONS) {
        throw new Error(`questions 数量超过上限 ${MAX_FILL_QUESTIONS}`)
    }
    const questions: AskFillQuestion[] = []
    const usedIds = new Set<string>()
    rawQuestions.forEach((raw, index) => {
        if (!raw || typeof raw !== 'object') throw new Error(`第 ${index + 1} 题不是对象`)
        const o = raw as Record<string, unknown>
        if (o.type !== undefined || o.options !== undefined) {
            throw new Error(
                'ask_user 只支持填空题：不要提供 type / options（不要问是否题或选择题；需要表格时用 ask_table）'
            )
        }
        const question = str(o.question)
        if (!question) throw new Error(`第 ${index + 1} 题缺少 question`)
        let id = str(o.id)
        if (!id) {
            id = `q${index + 1}`
            notes.push(`第 ${index + 1} 题未提供 id，已补为「${id}」`)
        }
        if (usedIds.has(id)) {
            const fixed = `${id}-${index + 1}`
            notes.push(`第 ${index + 1} 题 id「${id}」重复，已改写为「${fixed}」`)
            id = fixed
        }
        usedIds.add(id)
        questions.push({
            id,
            question,
            ...(str(o.description) ? { description: str(o.description) } : {}),
            ...(str(o.placeholder) ? { placeholder: str(o.placeholder) } : {}),
            ...(o.required === true ? { required: true } : {})
        })
    })
    return {
        notes,
        request: {
            kind: 'fill',
            ...(str(args.title) ? { title: str(args.title) } : {}),
            ...(str(args.description) ? { description: str(args.description) } : {}),
            questions
        }
    }
}

export const normalizeAskFillResult = (
    raw: unknown,
    questions: readonly AskFillQuestion[]
): { result: AskUserResult; notes: string[] } => {
    const notes: string[] = []
    if (!raw || typeof raw !== 'object') {
        return {
            result: {
                kind: 'fill',
                submitted: false,
                answers: questions.map((q) => ({ id: q.id ?? '', question: q.question, answer: '', skipped: true }))
            },
            notes: ['宿主返回了无效结果，按用户放弃处理']
        }
    }
    const obj = raw as Record<string, unknown>
    const submitted = obj.submitted === true
    const rawAnswers = Array.isArray(obj.answers) ? obj.answers : []
    const byId = new Map<string, { answer: string; skipped: boolean }>()
    for (const item of rawAnswers) {
        if (!item || typeof item !== 'object') continue
        const a = item as Record<string, unknown>
        const id = str(a.id)
        if (!id) continue
        if (!questions.some((q) => q.id === id)) {
            notes.push(`忽略了未提问过的作答 id「${id}」`)
            continue
        }
        if (byId.has(id)) {
            notes.push(`忽略了重复作答 id「${id}」`)
            continue
        }
        const answer = typeof a.answer === 'string' ? a.answer : String(a.answer ?? '')
        const skipped = a.skipped === true || (!submitted && answer.trim() === '')
        byId.set(id, { answer: skipped ? '' : answer, skipped })
    }
    const answers = questions.map((q) => {
        const id = q.id ?? ''
        const hit = byId.get(id)
        if (!hit) return { id, question: q.question, answer: '', skipped: true }
        return { id, question: q.question, answer: hit.answer, skipped: hit.skipped }
    })
    if (!submitted) notes.push('用户未提交（submitted=false）：本轮已作废，请停止当前方案并询问用户下一步')
    return { result: { kind: 'fill', submitted, answers }, notes }
}

export const summarizeFillAnswers = (answers: AskUserResult['answers']): string[] =>
    answers.map((a) => (a.skipped ? `${a.question}：未作答（已跳过）` : `${a.question}：${a.answer || '（空）'}`))

export const normalizeAskTableRequest = (args: Record<string, unknown>): AskTableRequest => {
    const rawColumns = args.columns
    if (!Array.isArray(rawColumns) || rawColumns.length === 0) {
        throw new Error('columns 不能为空，至少 1 列')
    }
    if (rawColumns.length > MAX_TABLE_COLUMNS) {
        throw new Error(`表格最多 ${MAX_TABLE_COLUMNS} 列（收到 ${rawColumns.length} 列）`)
    }
    const columns = rawColumns.map((c, i) => {
        const label = str(c)
        if (!label) throw new Error(`第 ${i + 1} 列缺少列名`)
        return label.slice(0, 80)
    })
    const rawRows = Array.isArray(args.rows) && args.rows.length > 0 ? args.rows : [columns.map(() => '')]
    if (rawRows.length > MAX_TABLE_ROWS) {
        throw new Error(`表格最多 ${MAX_TABLE_ROWS} 行（收到 ${rawRows.length} 行）`)
    }
    const rows = rawRows.map((row, ri) => {
        if (!Array.isArray(row)) throw new Error(`第 ${ri + 1} 行不是数组`)
        if (row.length > MAX_TABLE_COLUMNS) throw new Error(`第 ${ri + 1} 行超过 ${MAX_TABLE_COLUMNS} 列`)
        const cells: string[] = []
        for (let ci = 0; ci < columns.length; ci++) {
            const cell = row[ci]
            cells.push(cell === null || cell === undefined ? '' : String(cell))
        }
        return cells
    })
    return {
        kind: 'table',
        ...(str(args.title) ? { title: str(args.title) } : {}),
        ...(str(args.description) ? { description: str(args.description) } : {}),
        columns,
        rows
    }
}

export const normalizeAskTableResult = (
    raw: unknown,
    columns: readonly string[],
    fallbackRows: readonly (readonly string[])[]
): { result: AskTableResult; notes: string[] } => {
    const notes: string[] = []
    if (!raw || typeof raw !== 'object') {
        return {
            result: {
                kind: 'table',
                submitted: false,
                columns: [...columns],
                rows: fallbackRows.map((r) => [...r])
            },
            notes: ['宿主返回了无效结果，按用户放弃处理']
        }
    }
    const obj = raw as Record<string, unknown>
    const submitted = obj.submitted === true
    const source = Array.isArray(obj.rows) ? obj.rows.slice(0, MAX_TABLE_ROWS) : fallbackRows
    const rows = source.map((row) => {
        const cells = Array.isArray(row) ? row : []
        return columns.map((_, i) => (cells[i] === null || cells[i] === undefined ? '' : String(cells[i])))
    })
    if (!submitted) notes.push('用户未提交（submitted=false）：表格已作废，请询问用户下一步')
    return { result: { kind: 'table', submitted, columns: [...columns], rows }, notes }
}
