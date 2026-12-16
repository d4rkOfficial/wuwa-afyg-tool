import type {
    AskRequest,
    AskResult,
    AskTableRequest,
    AskTableResult,
    AskUserRequest,
    AskUserResult
} from '$lib/ai/tools/ask-user.types'

export const settleOnce = <T>(fn: (value: T) => void): ((value: T) => void) => {
    let settled = false
    return (value: T) => {
        if (settled) return
        settled = true
        fn(value)
    }
}

export const fillDraftOf = (request: AskUserRequest): Record<string, string> => {
    const draft: Record<string, string> = {}
    for (const q of request.questions) draft[q.id ?? ''] = ''
    return draft
}

export const tableDraftOf = (request: AskTableRequest): string[][] =>
    request.rows.map((row) => request.columns.map((_, ci) => row[ci] ?? ''))

export const cancelResultOf = (request: AskRequest): AskResult => {
    if (request.kind === 'table') {
        const result: AskTableResult = {
            kind: 'table',
            submitted: false,
            columns: [...request.columns],
            rows: tableDraftOf(request)
        }
        return result
    }
    const result: AskUserResult = {
        kind: 'fill',
        submitted: false,
        answers: request.questions.map((q) => ({
            id: q.id ?? '',
            question: q.question,
            answer: '',
            skipped: true
        }))
    }
    return result
}

export const buildFillResult = (
    request: AskUserRequest,
    draft: Record<string, string>,
    submitted: boolean
): AskUserResult => ({
    kind: 'fill',
    submitted,
    answers: request.questions.map((q) => {
        const id = q.id ?? ''
        const raw = draft[id] ?? ''
        const answer = raw.trim()
        return { id, question: q.question, answer, skipped: answer.length === 0 }
    })
})

export const buildTableResult = (request: AskTableRequest, draft: string[][], submitted: boolean): AskTableResult => ({
    kind: 'table',
    submitted,
    columns: [...request.columns],
    rows: draft.map((row) => request.columns.map((_, ci) => (row[ci] ?? '').trim()))
})

export const clampTableDraft = (columns: readonly string[], rows: string[][]): string[][] =>
    rows.slice(0, 10).map((row) => columns.map((_, ci) => row[ci] ?? ''))
