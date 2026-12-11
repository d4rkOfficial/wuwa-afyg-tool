import { dev } from '$app/environment'
import { handleStreamProxyRequest } from './stream.utils'

export function POST({ request }: { request: Request }): Promise<Response> {
    return handleStreamProxyRequest(request, dev)
}
