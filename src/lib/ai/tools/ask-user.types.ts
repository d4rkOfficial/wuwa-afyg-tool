/** @desc 交互式提问工具（ask_user 填空 / ask_table 表格）的契约类型 */
export interface AskFillQuestion {
    id?: string
    question: string
    description?: string
    placeholder?: string
    required?: boolean
}

export interface AskUserRequest {
    kind: 'fill'
    title?: string
    description?: string
    questions: AskFillQuestion[]
}

export interface AskUserAnswer {
    id: string
    question: string
    answer: string
    skipped: boolean
}

export interface AskUserResult {
    kind: 'fill'
    submitted: boolean
    answers: AskUserAnswer[]
}

export interface AskTableRequest {
    kind: 'table'
    title?: string
    description?: string
    columns: string[]
    rows: string[][]
}

export interface AskTableResult {
    kind: 'table'
    submitted: boolean
    columns: string[]
    rows: string[][]
}

export type AskRequest = AskUserRequest | AskTableRequest
export type AskResult = AskUserResult | AskTableResult
export type AskUserFn = (request: AskRequest) => Promise<AskResult>

export const MAX_FILL_QUESTIONS = 20
export const MAX_TABLE_ROWS = 10
export const MAX_TABLE_COLUMNS = 3
