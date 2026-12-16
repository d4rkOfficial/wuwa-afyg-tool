import { json } from '@sveltejs/kit'
import { dev } from '$app/environment'
import { buildRequestHeaders, createOpenCodeSessionId, normalizeRequestHeaders } from '$lib/ai/provider-headers'
import { assertPublicHttps } from '$lib/ai/proxy-guard'
import { parseModelIds } from '$lib/ai/model-scan'

/** @desc 扫描提供商模型列表：同源代理 GET {baseUrl}/models，支持自定义请求头，生产环境校验目标地址 */
export async function POST({ request }: { request: Request }): Promise<Response> {
    let input: { baseUrl?: unknown; apiKey?: unknown; headers?: unknown }
    try {
        input = (await request.json()) as typeof input
    } catch {
        return json({ ok: false, error: '请求体不是合法 JSON' }, { status: 400 })
    }
    const baseUrl = String(input.baseUrl ?? '')
        .trim()
        .replace(/\/+$/, '')
    const apiKey = String(input.apiKey ?? '').trim()
    const customHeaders = normalizeRequestHeaders(input.headers)
    if (!baseUrl) return json({ ok: false, error: '缺少服务地址' }, { status: 400 })
    let target: URL
    try {
        target = new URL(baseUrl)
    } catch {
        return json({ ok: false, error: '服务地址不是合法 URL' }, { status: 400 })
    }
    if (!dev) {
        const err = await assertPublicHttps(target)
        if (err) return json({ ok: false, error: err }, { status: 400 })
    }
    try {
        const upstream = await fetch(`${target.href.replace(/\/+$/, '')}/models`, {
            method: 'GET',
            headers: buildRequestHeaders(target.href, customHeaders, {
                apiKey,
                sessionId: createOpenCodeSessionId(),
                includeUserAgent: true
            }),
            redirect: 'error'
        })
        if (!upstream.ok) {
            const text = (await upstream.text()).slice(0, 300)
            return json(
                { ok: false, error: `扫描模型失败（HTTP ${upstream.status}）${text ? '：' + text : ''}` },
                { status: 502 }
            )
        }
        const payload = (await upstream.json()) as unknown
        return json({ ok: true, models: parseModelIds(payload) })
    } catch (e) {
        const message = e instanceof Error ? e.message : String(e)
        return json({ ok: false, error: `扫描模型失败：${message}` }, { status: 502 })
    }
}
