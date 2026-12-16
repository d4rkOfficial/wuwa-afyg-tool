import { marked } from 'marked'

const MD_CACHE_MAX = 200
const mdCache = new Map<string, string>()

/** @desc 渲染 AI 正文 Markdown（链接新窗口打开；带缓存防流式重复解析） */
export const renderMarkdown = (text: string): string => {
    const cached = mdCache.get(text)
    if (cached !== undefined) return cached
    let html: string
    try {
        const renderer = new marked.Renderer()
        const link = renderer.link.bind(renderer)
        renderer.link = (linkArg) => link(linkArg).replace('<a ', '<a target="_blank" rel="noreferrer" ')
        html = marked.parse(text, { breaks: true, renderer }) as string
    } catch {
        html = text
    }
    if (mdCache.size >= MD_CACHE_MAX) {
        const oldest = mdCache.keys().next().value
        if (oldest !== undefined) mdCache.delete(oldest)
    }
    mdCache.set(text, html)
    return html
}
