/** @desc 把 Agent 绘制的 HTML 包装成安全 iframe 文档（沙箱 + CSP：无父页面访问、无网络请求） */
export const MAX_DRAW_HTML_CHARS = 200_000
export const DEFAULT_DRAW_HEIGHT = 360
export const MIN_DRAW_HEIGHT = 120
export const MAX_DRAW_HEIGHT = 720

export const clampDrawHeight = (height: unknown): number => {
    const n = Number(height)
    if (!Number.isFinite(n)) return DEFAULT_DRAW_HEIGHT
    return Math.round(Math.max(MIN_DRAW_HEIGHT, Math.min(MAX_DRAW_HEIGHT, n)))
}

const CSP = [
    "default-src 'none'",
    'img-src data: https:',
    "style-src 'unsafe-inline'",
    "script-src 'unsafe-inline'",
    'font-src data:',
    "connect-src 'none'",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'"
].join('; ')

export const buildSafeHtmlDocument = (html: string, title = ''): string => {
    const safeTitle = title.replace(/[<>&"]/g, '')
    return [
        '<!doctype html>',
        '<html lang="zh-CN">',
        '<head>',
        '<meta charset="utf-8" />',
        `<meta http-equiv="Content-Security-Policy" content="${CSP}" />`,
        `<title>${safeTitle}</title>`,
        '<style>',
        '*,*::before,*::after{box-sizing:border-box}',
        'html,body{margin:0;padding:0}',
        'body{font-family:system-ui,-apple-system,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;font-size:14px;line-height:1.55;color:CanvasText;background:Canvas;padding:12px;overflow-wrap:anywhere}',
        'button,input,select,textarea{font:inherit}',
        '</style>',
        '</head>',
        '<body>',
        html,
        '</body>',
        '</html>'
    ].join('\n')
}
