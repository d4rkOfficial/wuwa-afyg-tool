// 工程管理工具：工程列表、增删改查、切换、克隆、归档、导入
import { tick } from 'svelte'
import { defineTool } from './registry'
import {
    getProjects,
    getActiveProject,
    getActiveId,
    createProject,
    renameProject,
    deleteProject,
    archiveProject,
    unarchiveProject,
    cloneProject,
    setActiveProject,
    importProjects,
    parseProjectFile,
    getPhaseOrder,
    ProjectParseError
} from '$lib/data/project.svelte'
import { reloadActiveProjectStores } from '$lib/data/project-reload'
import type { PhaseKey } from '$lib/types/project'

const str = (v: unknown): string => String(v ?? '').trim()
const PHASE_LABELS: Record<PhaseKey, string> = {
    team: '编队',
    timeline: '排轴',
    buff: '增益',
    calculation: '拉表',
    config: '配置'
}

const projectSummary = (p: ReturnType<typeof getProjects>[number]) => ({
    id: p.id,
    name: p.name,
    active: p.id === getActiveId(),
    archived: !!p.archived,
    createdAt: p.createdAt,
    team: p.team.map((s) => s.character).filter((n): n is string => !!n)
})

const projectState = (p: ReturnType<typeof getProjects>[number]) => {
    const order = getPhaseOrder()
    const phases = Object.fromEntries(
        order.map((phase) => [phase, { label: PHASE_LABELS[phase], locked: p.phases[phase]?.locked === true }])
    )
    const currentPhase = order.find((phase) => !p.phases[phase]?.locked) ?? null
    return {
        ...projectSummary(p),
        currentPhase,
        currentLabel: currentPhase ? PHASE_LABELS[currentPhase] : '结果',
        phases,
        slots: p.team.map((slot, i) => ({
            slot: i + 1,
            character: slot.character,
            weapon: slot.weapon,
            chain: slot.chain ?? 0,
            refinement: slot.refinement ?? 1,
            triggerSets: slot.triggerSets,
            firstEcho: slot.echoes?.[0]?.name ?? null
        }))
    }
}

defineTool('manage_projects', {
    description:
        '管理本地工程。action=list 列出全部工程（含是否归档、当前活动、角色）；action=state 查看当前活动工程（或传 id 查看指定工程）的状态：队伍、当前阶段、各阶段锁定；action=create 新建工程并切换为活动工程（name）；action=rename 重命名（id,name）；action=switch 切换活动工程（id，会重载阶段数据；写当前工程操作前先切换到目标工程）；action=clone 克隆工程（id,newName）；action=archive 归档（id，从侧边栏隐藏）；action=unarchive 取消归档（id）；action=delete 永久删除（id）；action=import 从工程 JSON 文本导入（text，可多个工程；返回导入数量与新工程 id/名称）。',
    parameters: {
        type: 'object',
        properties: {
            action: {
                type: 'string',
                enum: [
                    'list',
                    'state',
                    'create',
                    'rename',
                    'switch',
                    'clone',
                    'archive',
                    'unarchive',
                    'delete',
                    'import'
                ],
                description: '操作类型（默认 list）'
            },
            id: { type: 'string', description: '工程 id' },
            name: { type: 'string', description: '工程名称（create/rename）' },
            newName: { type: 'string', description: '克隆的新名称（clone）' },
            text: { type: 'string', description: 'import 的工程 JSON 文本' }
        }
    },
    handler: async (args) => {
        await tick()
        const action = str(args.action) || 'list'
        if (action === 'list') {
            return { activeId: getActiveId(), projects: getProjects().map(projectSummary) }
        }
        if (action === 'state') {
            const id = str(args.id)
            const p = id ? getProjects().find((item) => item.id === id) : getActiveProject()
            if (!p) throw new Error(id ? `未找到工程：${id}` : '当前没有活动工程')
            return projectState(p)
        }
        if (action === 'create') {
            const name = str(args.name)
            if (!name) throw new Error('工程名称不能为空')
            const project = await createProject(name)
            await tick()
            reloadActiveProjectStores()
            return { created: true, id: project.id, name: project.name }
        }
        if (action === 'rename') {
            const id = str(args.id)
            const name = str(args.name)
            if (!id || !name) throw new Error('缺少工程 id 或名称')
            if (!getProjects().some((p) => p.id === id)) throw new Error(`未找到工程：${id}`)
            await renameProject(id, name)
            return { renamed: true, id, name }
        }
        if (action === 'switch') {
            const id = str(args.id)
            if (!id) throw new Error('缺少工程 id')
            if (!getProjects().some((p) => p.id === id)) throw new Error(`未找到工程：${id}`)
            await setActiveProject(id)
            await tick()
            reloadActiveProjectStores()
            const p = getActiveProject()
            return { active: id, name: p?.name ?? '' }
        }
        if (action === 'clone') {
            const id = str(args.id)
            const newName = str(args.newName)
            if (!id || !newName) throw new Error('缺少工程 id 或新名称')
            const project = await cloneProject(id, newName, getPhaseOrder())
            if (!project) throw new Error(`未找到工程：${id}`)
            return { cloned: true, id: project.id, name: project.name }
        }
        if (action === 'archive') {
            const id = str(args.id)
            if (!id) throw new Error('缺少工程 id')
            if (!getProjects().some((p) => p.id === id)) throw new Error(`未找到工程：${id}`)
            await archiveProject(id)
            return { archived: id }
        }
        if (action === 'unarchive') {
            const id = str(args.id)
            if (!id) throw new Error('缺少工程 id')
            await unarchiveProject(id)
            return { unarchived: id }
        }
        if (action === 'delete') {
            const id = str(args.id)
            if (!id) throw new Error('缺少工程 id')
            if (!getProjects().some((p) => p.id === id)) throw new Error(`未找到工程：${id}`)
            await deleteProject(id)
            await tick()
            reloadActiveProjectStores()
            return { deleted: id }
        }
        if (action === 'import') {
            const text = typeof args.text === 'string' ? args.text : ''
            if (!text.trim()) throw new Error('缺少 import 的工程 JSON 文本 text')
            let imported
            try {
                imported = parseProjectFile(text)
            } catch (e) {
                if (e instanceof ProjectParseError) throw new Error(e.message)
                throw e
            }
            const before = new Set(getProjects().map((p) => p.id))
            importProjects(imported)
            const added = getProjects().filter((p) => !before.has(p.id))
            return {
                imported: added.length,
                projects: added.map((p) => ({ id: p.id, name: p.name }))
            }
        }
        throw new Error('action 须为 list、state、create、rename、switch、clone、archive、unarchive、delete 或 import')
    }
})
