// 本地路由用的通用 JSON 响应工具；游戏数据抓取统一走 $lib/api/client。

export const createJsonResponse = (data: unknown, status = 200, extraHeaders?: Record<string, string>) =>
    new Response(JSON.stringify(data), {
        status,
        headers: { 'Content-Type': 'application/json', ...extraHeaders }
    })
