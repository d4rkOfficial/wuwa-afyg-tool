// 绘制工具：把安全 HTML 块画到聊天区；返回值不包含 HTML，避免污染上下文
import { defineTool } from './registry'
import { MAX_DRAW_HTML_CHARS, clampDrawHeight } from '$lib/ai/safe-html'

const str = (v: unknown): string => String(v ?? '').trim()

defineTool('draw', {
    description:
        '在聊天区绘制一个安全的交互式 HTML 块（沙箱 iframe，可含内联 CSS 与内联 JS，但不能访问父页面、网络或存储）。用于向用户演示数据、流程图、对比卡片、可点击/可拖动的交互说明、幻灯片式总结等。参数 html 为完整 HTML 片段（自包含，不引用外部资源；样式与脚本内联），title 可选，height 可选（120-720，默认 360）。工具只返回块 id 与确认，不返回 HTML 源码，因此不会污染你的上下文；不要在正文里再输出这段 HTML。每个块内容较多时可拆成多个块或做块内分页。',
    parameters: {
        type: 'object',
        properties: {
            html: { type: 'string', description: '要渲染的完整 HTML 片段（自包含，内联 CSS/JS）' },
            title: { type: 'string', description: '可选：块的标题（显示在块顶部并在无障碍标题中使用）' },
            height: { type: 'number', description: '可选：块高度（120-720 px，默认 360）' }
        },
        required: ['html']
    },
    requires: 'drawHtml',
    handler: (args, ctx) => {
        const html = str(args.html)
        if (!html) throw new Error('缺少 html')
        if (html.length > MAX_DRAW_HTML_CHARS) {
            throw new Error(`HTML 片段过长（${html.length} 字符，上限 ${MAX_DRAW_HTML_CHARS}）；请拆分或精简`)
        }
        const draw = ctx.drawHtml
        if (!draw) throw new Error('当前上下文不支持绘制 HTML 块')
        const title = str(args.title)
        const height = clampDrawHeight(args.height)
        const result = draw({ html, ...(title ? { title } : {}), height })
        if (!result.ok) throw new Error('绘制失败')
        return {
            drawn: true,
            blockId: result.id,
            title: title || null,
            height,
            note: 'HTML 块已绘制到聊天区；为保持上下文干净，此处不返回源码'
        }
    }
})
