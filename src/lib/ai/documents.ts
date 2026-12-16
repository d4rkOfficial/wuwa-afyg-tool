/**
 * @desc 对话中的文本文档附件：只收 txt / md / js / ts，按文本读入并随用户消息注入模型。
 * 粘贴的纯文本也走同一份文档结构。
 */
export const ACCEPTED_DOCUMENT_EXTENSIONS = ['.txt', '.md', '.js', '.ts'] as const
export const MAX_DOCUMENTS = 4
export const MAX_DOCUMENT_BYTES = 1024 * 1024
export const DOCUMENT_ACCEPT_ATTR =
    '.txt,.md,.js,.ts,text/plain,text/markdown,application/javascript,text/javascript,application/typescript,text/typescript'

export interface DocumentAttachment {
    name: string
    type: string
    content: string
}

export interface DocumentCandidate {
    name: string
    type: string
    size: number
}

const extensionOf = (name: string): string => {
    const dot = name.lastIndexOf('.')
    return dot >= 0 ? name.slice(dot).toLowerCase() : ''
}

export const isAcceptedDocumentName = (name: string): boolean =>
    (ACCEPTED_DOCUMENT_EXTENSIONS as readonly string[]).includes(extensionOf(name))

export const formatBytes = (bytes: number): string => {
    if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`
    return `${bytes} B`
}

/** @desc 校验单个文档：null = 通过，否则返回给用户看的原因 */
export const validateDocumentFile = (file: DocumentCandidate): string | null => {
    const label = file.name || '文档'
    if (!isAcceptedDocumentName(file.name)) {
        return `「${label}」不是支持的文档类型（只收 txt、md、js、ts）`
    }
    if (file.size === 0) return `「${label}」是空文件`
    if (file.size > MAX_DOCUMENT_BYTES) {
        return `「${label}」${formatBytes(file.size)} 超过单个文档上限 ${formatBytes(MAX_DOCUMENT_BYTES)}`
    }
    return null
}

export interface DocumentAttachmentPlan<T extends DocumentCandidate> {
    accepted: T[]
    rejections: string[]
}

export const planDocumentAttachments = <T extends DocumentCandidate>(
    existingCount: number,
    files: readonly T[]
): DocumentAttachmentPlan<T> => {
    const accepted: T[] = []
    const rejections: string[] = []
    for (const file of files) {
        if (existingCount + accepted.length >= MAX_DOCUMENTS) {
            rejections.push(`最多 ${MAX_DOCUMENTS} 个文档，「${file.name || '文档'}」未加入`)
            continue
        }
        const reason = validateDocumentFile(file)
        if (reason) rejections.push(reason)
        else accepted.push(file)
    }
    return { accepted, rejections }
}

export const readDocumentFile = async (file: File): Promise<DocumentAttachment> => {
    const reason = validateDocumentFile(file)
    if (reason) throw new Error(reason)
    const content = await file.text()
    return { name: file.name || '文档.txt', type: file.type || 'text/plain', content }
}

export const makePastedDocument = (text: string, index = 1): DocumentAttachment => ({
    name: index > 1 ? `粘贴文本-${index}.txt` : '粘贴文本.txt',
    type: 'text/plain',
    content: text
})

export const formatDocumentsForPrompt = (documents: readonly DocumentAttachment[]): string =>
    documents.map((doc) => `<document name="${doc.name}">\n${doc.content}\n</document>`).join('\n\n')
