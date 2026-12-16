/**
 * @desc 设置页快照弹窗的纯逻辑：检索词解析、关键词高亮分段与按相关性排序。
 * 快照内容在打开弹窗时固定，不订阅 Agent 实时写入的笔记与脚本 store。
 */

export type SnapshotScope = 'persist' | 'temp'

export interface SnapshotEntry {
    id: string
    title: string
    text: string
    updatedAt: number
}

export interface SnapshotData {
    persist: SnapshotEntry[]
    temp: SnapshotEntry[]
}

export const SNAPSHOT_SEARCH_DEBOUNCE_MS = 180

export const SNAPSHOT_SCOPES: ReadonlyArray<{ value: SnapshotScope; label: string }> = [
    { value: 'persist', label: '持久化' },
    { value: 'temp', label: '临时' }
]

export const formatSnapshotValue = (value: unknown): string => {
    if (typeof value === 'string') return value
    if (value === undefined) return 'null'
    try {
        return JSON.stringify(value, null, 2) ?? String(value)
    } catch {
        return String(value)
    }
}

export const parseSearchTerms = (query: string): string[] => {
    const seen = new Set<string>()
    const terms: string[] = []
    for (const raw of String(query ?? '').split(/\s+/)) {
        const term = raw.trim()
        if (!term) continue
        const lower = term.toLowerCase()
        if (seen.has(lower)) continue
        seen.add(lower)
        terms.push(term)
    }
    return terms
}

const lowerTerms = (terms: readonly string[]): string[] => {
    const seen = new Set<string>()
    const result: string[] = []
    for (const raw of terms) {
        const term = String(raw ?? '')
            .trim()
            .toLowerCase()
        if (!term || seen.has(term)) continue
        seen.add(term)
        result.push(term)
    }
    return result
}

const countOccurrences = (text: string, needle: string): number => {
    if (!needle) return 0
    let count = 0
    let from = 0
    for (;;) {
        const index = text.indexOf(needle, from)
        if (index < 0) return count
        count += 1
        from = index + needle.length
    }
}

export interface HighlightSegment {
    text: string
    match: boolean
}

export const splitHighlightSegments = (text: string, terms: readonly string[]): HighlightSegment[] => {
    const needles = lowerTerms(terms)
    if (!text) return []
    if (needles.length === 0) return [{ text, match: false }]
    const lower = text.toLowerCase()
    const segments: HighlightSegment[] = []
    const push = (value: string, match: boolean) => {
        if (!value) return
        const last = segments[segments.length - 1]
        if (last && last.match === match) {
            last.text += value
            return
        }
        segments.push({ text: value, match })
    }
    let cursor = 0
    while (cursor < text.length) {
        let bestIndex = -1
        let bestLength = 0
        for (const needle of needles) {
            const index = lower.indexOf(needle, cursor)
            if (index < 0) continue
            if (bestIndex < 0 || index < bestIndex || (index === bestIndex && needle.length > bestLength)) {
                bestIndex = index
                bestLength = needle.length
            }
        }
        if (bestIndex < 0) {
            push(text.slice(cursor), false)
            break
        }
        if (bestIndex > cursor) push(text.slice(cursor, bestIndex), false)
        push(text.slice(bestIndex, bestIndex + bestLength), true)
        cursor = bestIndex + bestLength
    }
    return segments
}

export const scoreSnapshotEntry = (entry: SnapshotEntry, terms: readonly string[]): number => {
    const needles = lowerTerms(terms)
    if (needles.length === 0) return 0
    const title = entry.title.toLowerCase()
    const text = entry.text.toLowerCase()
    let score = 0
    for (const term of needles) {
        const titleHits = countOccurrences(title, term)
        const textHits = countOccurrences(text, term)
        if (titleHits === 0 && textHits === 0) continue
        score += titleHits * 8 + textHits + 4
    }
    const phrase = needles.join(' ')
    if (needles.length > 1) {
        if (title.includes(phrase)) score += 20
        else if (text.includes(phrase)) score += 8
    }
    return score
}

export const sortSnapshotEntries = (entries: readonly SnapshotEntry[], terms: readonly string[]): SnapshotEntry[] => {
    if (lowerTerms(terms).length === 0) return [...entries]
    return entries
        .map((entry, index) => ({ entry, index, score: scoreSnapshotEntry(entry, terms) }))
        .filter((item) => item.score > 0)
        .sort((a, b) => b.score - a.score || a.index - b.index)
        .map((item) => item.entry)
}

export const buildNoteSnapshot = (
    notes: Record<string, { key: string; value: unknown; updatedAt: number }>
): SnapshotEntry[] =>
    Object.values(notes)
        .sort((a, b) => a.key.localeCompare(b.key))
        .map((note) => ({
            id: note.key,
            title: note.key,
            text: formatSnapshotValue(note.value),
            updatedAt: Number(note.updatedAt) || 0
        }))

export const buildScriptSnapshot = (
    snippets: Record<string, { name: string; code: string; updatedAt: number }>
): SnapshotEntry[] =>
    Object.values(snippets)
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((snippet) => ({
            id: snippet.name,
            title: snippet.name,
            text: snippet.code,
            updatedAt: Number(snippet.updatedAt) || 0
        }))
