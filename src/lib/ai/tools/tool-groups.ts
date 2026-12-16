import type { ToolDefinition } from './registry'

/** @desc 新工具分类（六类） */
const GROUPS: { label: string; names: string[] }[] = [
    {
        label: '当前工程操作',
        names: ['phase', 'team', 'config', 'timeline', 'timeline_damage', 'buff', 'table', 'result']
    },
    { label: '笔记与代码沙箱', names: ['note', 'sandbox'] },
    {
        label: 'Agent 相关',
        names: ['set_summary', 'set_goal', 'manage_memory', 'subagent', 'ask_user', 'ask_table']
    },
    { label: '工坊', names: ['workshop_projects', 'workshop_game', 'workshop_data'] },
    { label: '绘制', names: ['draw'] },
    {
        label: '工程管理、词条集与设置',
        names: ['manage_projects', 'manage_substat', 'manage_settings', 'skill']
    }
]

export const toolSummary = (description: string): string => {
    const first = String(description ?? '')
        .split(/[。；\n]/)[0]
        .trim()
    return first.length > 46 ? `${first.slice(0, 46)}…` : first
}

export interface ToolGroup {
    label: string
    items: { name: string; desc: string; full: string }[]
}

export const groupToolDefinitions = (definitions: ToolDefinition[]): ToolGroup[] => {
    const byName = new Map(definitions.map((d) => [d.function.name, d]))
    const grouped = GROUPS.map((group) => ({
        label: group.label,
        items: group.names
            .map((name) => byName.get(name))
            .filter((d): d is ToolDefinition => !!d)
            .map((d) => ({
                name: d.function.name,
                desc: toolSummary(d.function.description),
                full: d.function.description
            }))
    })).filter((g) => g.items.length > 0)
    const known = new Set(GROUPS.flatMap((g) => g.names))
    const other = definitions
        .filter((d) => !known.has(d.function.name))
        .map((d) => ({
            name: d.function.name,
            desc: toolSummary(d.function.description),
            full: d.function.description
        }))
    if (other.length > 0) grouped.push({ label: '其它工具', items: other })
    return grouped
}
