/**
 * @desc 工坊 iframe 的 postMessage 协议（工具箱侧，纯逻辑）。
 *
 * 工坊上传页在工具箱 iframe 里打开时先发 `coconut:hello` 确认宿主，收到 `coconut:toolbox` 后
 * 显示「从工具箱上传」：先要工程列表（`coconut:request-projects`），再按 id 要单个工程的
 * 导出文件（`coconut:request-project`）。工具箱用 `coconut:project` 回文件或失败原因。
 *
 * 应答只发给本弹窗 iframe 的 `contentWindow`，目标 origin 取请求自身的 `event.origin`。
 */

/** @desc 工坊 → 工具箱：确认宿主 / 要工程列表 / 要单个工程 */
export const WORKSHOP_FRAME_HELLO = 'coconut:hello'
export const WORKSHOP_FRAME_REQUEST_PROJECTS = 'coconut:request-projects'
export const WORKSHOP_FRAME_REQUEST_PROJECT = 'coconut:request-project'

/** @desc 工具箱 → 工坊：宿主确认 / 工程列表 / 工程文件（或失败原因） */
export const WORKSHOP_FRAME_TOOLBOX = 'coconut:toolbox'
export const WORKSHOP_FRAME_PROJECTS = 'coconut:projects'
export const WORKSHOP_FRAME_PROJECT = 'coconut:project'

export type WorkshopFrameRequest =
    | { type: typeof WORKSHOP_FRAME_HELLO }
    | { type: typeof WORKSHOP_FRAME_REQUEST_PROJECTS }
    | { type: typeof WORKSHOP_FRAME_REQUEST_PROJECT; id: string }

/** @desc 列表项：让工坊不用下载整份工程就能显示工程名与配队 */
export interface WorkshopFrameProjectSummary {
    id: string
    name: string
    createdAt: number
    /** @desc 配队角色名，按 1/2/3 号位顺序（空位已剔除） */
    team: string[]
}

/** @desc 导出文件：`fileText` 与工具箱「导出工程」得到的 JSON 文本一致 */
export interface WorkshopFrameProjectFile {
    name: string
    fileText: string
}

export interface WorkshopFrameToolboxReply {
    type: typeof WORKSHOP_FRAME_TOOLBOX
}

export interface WorkshopFrameProjectsReply {
    type: typeof WORKSHOP_FRAME_PROJECTS
    projects: WorkshopFrameProjectSummary[]
}

export interface WorkshopFrameProjectReply {
    type: typeof WORKSHOP_FRAME_PROJECT
    id: string
    /** @desc 成功时带文件，失败时只带 `error` */
    payload?: WorkshopFrameProjectFile
    error?: string
}

/** @desc 解析工坊发来的消息；非本协议或缺必要字段时返回 null */
export const parseWorkshopFrameRequest = (data: unknown): WorkshopFrameRequest | null => {
    if (typeof data !== 'object' || data === null) return null
    const type = (data as { type?: unknown }).type
    if (type === WORKSHOP_FRAME_HELLO) return { type }
    if (type === WORKSHOP_FRAME_REQUEST_PROJECTS) return { type }
    if (type !== WORKSHOP_FRAME_REQUEST_PROJECT) return null
    const id = (data as { id?: unknown }).id
    if (typeof id !== 'string' || !id) return null
    return { type, id }
}

/** @desc 工程列表项（配队只留已配置的角色名） */
export const summarizeWorkshopProject = (project: {
    id: string
    name: string
    createdAt: number
    team: ReadonlyArray<{ character: string | null }>
}): WorkshopFrameProjectSummary => ({
    id: project.id,
    name: project.name,
    createdAt: project.createdAt,
    team: project.team.flatMap((slot) => (slot.character ? [slot.character] : []))
})

export const workshopToolboxReply = (): WorkshopFrameToolboxReply => ({ type: WORKSHOP_FRAME_TOOLBOX })

export const workshopProjectsReply = (projects: WorkshopFrameProjectSummary[]): WorkshopFrameProjectsReply => ({
    type: WORKSHOP_FRAME_PROJECTS,
    projects
})

export const workshopProjectReply = (id: string, payload: WorkshopFrameProjectFile): WorkshopFrameProjectReply => ({
    type: WORKSHOP_FRAME_PROJECT,
    id,
    payload
})

export const workshopProjectErrorReply = (id: string, error: string): WorkshopFrameProjectReply => ({
    type: WORKSHOP_FRAME_PROJECT,
    id,
    error
})
