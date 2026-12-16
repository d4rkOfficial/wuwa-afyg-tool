// 技能卡管理工具：自定义技能 CRUD 与激活
import { defineTool } from './registry'
import {
    addSkill,
    deleteSkill,
    findSkillByName,
    getActiveSkills,
    getEnabledSkills,
    getSkills,
    updateSkill
} from '$lib/data/ai-skills.svelte'
import { SKILL_MODE_LABELS, type SkillMode } from '$lib/ai/skills'

const str = (v: unknown): string => String(v ?? '').trim()
const MODES: SkillMode[] = ['active', 'passive']

const readMode = (value: unknown): SkillMode | undefined => {
    if (value === undefined || value === null || value === '') return undefined
    const mode = str(value) as SkillMode
    if (!MODES.includes(mode)) throw new Error(`mode 须为 active 或 passive（收到 ${String(value)}）`)
    return mode
}

const readEnabled = (value: unknown): boolean | undefined => {
    if (value === undefined || value === null) return undefined
    if (typeof value !== 'boolean') throw new Error('enabled 须为布尔值（true/false）')
    return value
}

const skillView = (skill: ReturnType<typeof findSkillByName>) => {
    if (!skill) return null
    return {
        id: skill.id,
        name: skill.name,
        mode: skill.mode,
        modeLabel: SKILL_MODE_LABELS[skill.mode],
        description: skill.description,
        enabled: skill.enabled,
        builtin: !!skill.builtin,
        body: skill.body
    }
}

defineTool('skill', {
    description:
        '管理技能卡（内置技能只有 grill with docs、draw presentation；其他为自定义技能）。action=list 列出全部技能（名称/类型/描述/启停/是否内置）；action=get 读取一张技能完整内容（name）；action=create 新建自定义技能（name,description?,body,mode? active/passive,enabled?）；action=update 修改技能（name，可改 newName/description/body/mode/enabled；内置技能不可改名）；action=delete 删除自定义技能（name；内置不可删只能禁用）；action=use 激活主动技能并返回正文（name）。**AI 自写 skill 也用本工具创建/维护。**',
    parameters: {
        type: 'object',
        properties: {
            action: {
                type: 'string',
                enum: ['list', 'get', 'create', 'update', 'delete', 'use'],
                description: '操作类型（默认 list）'
            },
            name: { type: 'string', description: '技能名（create 的新名称 / 其它动作定位用）' },
            newName: { type: 'string', description: 'update 时改名（自定义技能）' },
            description: { type: 'string', description: '一句话描述（主动技能清单显示）' },
            body: { type: 'string', description: '技能正文（激活后注入的完整规范）' },
            mode: { type: 'string', enum: ['active', 'passive'], description: 'active=按需激活 / passive=常驻注入' },
            enabled: { type: 'boolean', description: '是否启用' }
        }
    },
    handler: async (args) => {
        const action = str(args.action) || 'list'
        if (action === 'list') {
            return {
                skills: getSkills().map((s) => ({
                    id: s.id,
                    name: s.name,
                    mode: s.mode,
                    modeLabel: SKILL_MODE_LABELS[s.mode],
                    description: s.description,
                    enabled: s.enabled,
                    builtin: !!s.builtin,
                    note: s.mode === 'passive' ? '被动：正文已常驻注入' : '主动：描述匹配时用 action=use 激活'
                })),
                enabledCount: getEnabledSkills().length,
                activeCount: getActiveSkills().length
            }
        }
        if (action === 'get') {
            const name = str(args.name)
            if (!name) throw new Error('缺少 name')
            const skill = findSkillByName(name)
            if (!skill) {
                return {
                    ok: false,
                    error: `未找到技能「${name}」`,
                    available: getSkills().map((s) => s.name)
                }
            }
            return { ok: true, skill: skillView(skill) }
        }
        if (action === 'create') {
            const name = str(args.name)
            const body = typeof args.body === 'string' ? args.body : ''
            if (!name) throw new Error('缺少 name')
            if (!body.trim()) throw new Error('缺少 body（技能正文）')
            const created = await addSkill({
                name,
                description: str(args.description),
                body,
                mode: readMode(args.mode),
                enabled: readEnabled(args.enabled)
            })
            if (!created) throw new Error(`技能名「${name}」已存在（技能名必须唯一）`)
            return { created: true, skill: skillView(created) }
        }
        if (action === 'update') {
            const name = str(args.name)
            if (!name) throw new Error('缺少 name')
            const skill = findSkillByName(name)
            if (!skill) throw new Error(`未找到技能「${name}」`)
            const newName = str(args.newName)
            if (newName && newName !== skill.name && skill.builtin) {
                throw new Error('内置技能不可改名；可以改描述 / 正文 / 类型 / 启停')
            }
            const patch: Parameters<typeof updateSkill>[1] = {}
            if (newName && newName !== skill.name) patch.name = newName
            if (args.description !== undefined) patch.description = String(args.description)
            if (args.body !== undefined) patch.body = String(args.body)
            const mode = readMode(args.mode)
            if (mode !== undefined) patch.mode = mode
            const enabled = readEnabled(args.enabled)
            if (enabled !== undefined) patch.enabled = enabled
            if (Object.keys(patch).length === 0) throw new Error('没有需要修改的字段')
            const ok = await updateSkill(skill.id, patch)
            if (!ok) throw new Error(`技能名「${String(patch.name ?? skill.name)}」已存在，或技能名为空`)
            return { updated: true, skill: skillView(findSkillByName(patch.name ?? skill.name)) }
        }
        if (action === 'delete') {
            const name = str(args.name)
            if (!name) throw new Error('缺少 name')
            const skill = findSkillByName(name)
            if (!skill) throw new Error(`未找到技能「${name}」`)
            if (skill.builtin) throw new Error('内置技能不可删除；请用 action="update" 设置 enabled=false')
            const ok = await deleteSkill(skill.id)
            if (!ok) throw new Error(`删除技能「${name}」失败`)
            return { deleted: true, name: skill.name }
        }
        if (action === 'use') {
            const name = str(args.name)
            const skill = findSkillByName(name)
            if (!skill) {
                return {
                    ok: false,
                    error: `未找到技能「${name}」`,
                    available: getEnabledSkills().map((s) => `${s.name}（${SKILL_MODE_LABELS[s.mode]}）`)
                }
            }
            if (!skill.enabled) {
                return {
                    ok: false,
                    error: `技能「${skill.name}」已被用户禁用`,
                    available: getEnabledSkills().map((s) => `${s.name}（${SKILL_MODE_LABELS[s.mode]}）`)
                }
            }
            if (skill.mode === 'passive') {
                return {
                    ok: true,
                    name: skill.name,
                    mode: skill.mode,
                    note: '该技能为被动技能，已常驻生效，无需激活；以下正文仅供核对',
                    body: skill.body
                }
            }
            return { ok: true, name: skill.name, mode: skill.mode, description: skill.description, body: skill.body }
        }
        throw new Error('action 须为 list、get、create、update、delete 或 use')
    }
})
