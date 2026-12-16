/**
 * @desc 聊天活动流纯逻辑：把模型/工具事件合并成可展示的活动项，
 * 并把工具调用翻译成清晰的卡片描述（除 JS 代码外不展示原始请求 JSON）。
 */
import type { ChatMessage } from '$lib/ai/client'
import type {
    AssistantActivity,
    ChatInteraction,
    ChatUserContent,
    CompactionActivity,
    HtmlActivity,
    TextActivity,
    ToolActivity
} from '$lib/ai/chat-types'
import type { AskRequest } from '$lib/ai/tools/ask-user.types'
import { clampDrawHeight } from '$lib/ai/safe-html'

const str = (v: unknown): string => String(v ?? '').trim()

let activitySeq = 0
export const nextActivityId = (prefix = 'act'): string => `${prefix}-${Date.now()}-${++activitySeq}`

export const createInteraction = (user: ChatUserContent): ChatInteraction => ({
    id: `inter-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    createdAt: Date.now(),
    user,
    assistant: { activities: [], done: false }
})

export interface ToolEventLike {
    toolName?: string
    toolArgs?: Record<string, unknown>
    resultLen?: number
    resultText?: string
    done?: boolean
    seq?: number
}

const isResultEvent = (evt: ToolEventLike): boolean => evt.resultLen !== undefined || evt.done === true

/** @desc 解析 executeTool 的统一返回 JSON：{ok, data|error} */
export const parseToolResult = (raw?: string): { ok: boolean; data?: unknown; error?: string } => {
    if (!raw) return { ok: true }
    try {
        const parsed = JSON.parse(raw) as Record<string, unknown>
        if (parsed.ok === false) return { ok: false, error: str(parsed.error) || '执行失败' }
        return { ok: true, data: parsed.data }
    } catch {
        return { ok: true, data: raw }
    }
}

const phaseLabel = (key: unknown): string => {
    const map: Record<string, string> = {
        team: '编队',
        timeline: '排轴',
        buff: '增益',
        calculation: '拉表',
        config: '配置',
        result: '结果页',
        status: '阶段状态',
        next: '下一阶段',
        prev: '上一阶段'
    }
    return (map[str(key)] ?? str(key)) || '阶段'
}

const action = (args: Record<string, unknown>): string => str(args.action)

export interface ToolCallDescription {
    icon: string
    title: string
    detail: string
    requestText: string
}

/**
 * @desc 把一次工具调用翻译成面向用户的卡片描述。
 * 普通工具的 requestText 是清晰中文说明（不显示原始 JSON）；只有 sandbox 返回 JS 代码。
 */
export const describeToolCall = (name: string, args: Record<string, unknown>): ToolCallDescription => {
    const a = action(args)
    switch (name) {
        case 'phase': {
            const label = a === 'next' ? '下一阶段' : a === 'prev' ? '上一阶段' : '阶段状态'
            const detail =
                a === 'next'
                    ? '锁定当前阶段并切换到下一阶段'
                    : a === 'prev'
                      ? '解锁上一阶段并切回'
                      : '查看当前阶段与锁定情况'
            return { icon: 'mdi:stairs', title: `阶段 · ${label}`, detail, requestText: detail }
        }
        case 'team': {
            if (a === 'catalog') {
                const t = str(args.type) || 'all'
                const q = str(args.query)
                return {
                    icon: 'mdi:account-group-outline',
                    title: '编队 · 查询可选列表',
                    detail: `查询${t === 'all' ? '角色/武器/声骸/套装' : t}${q ? `（筛选「${q}」）` : ''}`,
                    requestText: '查询编队可选的角色、武器、声骸与套装名称'
                }
            }
            if (a === 'recommended_weapons') {
                return {
                    icon: 'mdi:sword',
                    title: '编队 · 推荐武器',
                    detail: `查询「${str(args.characterName)}」的推荐武器`,
                    requestText: `查询角色「${str(args.characterName)}」的推荐武器`
                }
            }
            if (a === 'set') {
                const slot = Number(args.slot)
                const fields: string[] = []
                if (args.character !== undefined)
                    fields.push(args.character ? `角色「${str(args.character)}」` : '清空角色')
                if (args.weapon !== undefined) fields.push(args.weapon ? `武器「${str(args.weapon)}」` : '清空武器')
                if (args.chain !== undefined) fields.push(`共鸣链 ${Number(args.chain)}`)
                if (args.refinement !== undefined) fields.push(`精炼 ${Number(args.refinement)}`)
                if (args.firstEcho !== undefined)
                    fields.push(args.firstEcho ? `首位声骸「${str(args.firstEcho)}」` : '清空首位声骸')
                if (args.triggerSets !== undefined)
                    fields.push(`触发套装 ${Array.isArray(args.triggerSets) ? args.triggerSets.length : 0} 项`)
                const detail = `槽位 ${slot || '?'}：${fields.join('、') || '无修改'}`
                return { icon: 'mdi:account-group-outline', title: '编队 · 修改槽位', detail, requestText: detail }
            }
            return {
                icon: 'mdi:account-group-outline',
                title: '编队 · 读取配置',
                detail: '读取当前队伍三个槽位',
                requestText: '读取当前编队配置'
            }
        }
        case 'config': {
            const titles: Record<string, string> = {
                get: '读取配装配置',
                set_echo_cost: '设置声骸 cost',
                set_main_stat: '设置主词条',
                add_substat: '添加副词条',
                remove_substat: '移除副词条',
                update_substat: '修改副词条',
                set_enemy: '修改敌人配置',
                set_resistance: '修改元素抗性'
            }
            const parts: string[] = []
            if (args.char !== undefined) parts.push(`角色 ${str(args.char)}`)
            if (args.slot !== undefined) parts.push(`声骸 ${str(args.slot)}`)
            if (args.cost !== undefined) parts.push(`cost ${str(args.cost)}`)
            if (args.label) parts.push(`词条「${str(args.label)}」`)
            if (args.value !== undefined) parts.push(`值 ${str(args.value)}`)
            if (args.element) parts.push(`元素 ${str(args.element)}`)
            const title = titles[a] ?? '配装配置'
            const detail = parts.join(' · ') || '查看当前声骸与敌人配置'
            return { icon: 'mdi:tune-variant', title: `配装 · ${title}`, detail, requestText: `${title}：${detail}` }
        }
        case 'timeline': {
            const titles: Record<string, string> = {
                get: '读取排轴',
                add_block: '添加操作块',
                update_block: '修改操作块',
                remove_block: '删除操作块',
                move_block: '移动操作块',
                add_ref_line: '添加参考线',
                move_ref_line: '移动参考线',
                remove_ref_line: '删除参考线',
                timings: '查看时间记点',
                enable_timing: '启用时间记点',
                disable_timing: '禁用时间记点',
                set_timing: '设置记点秒数',
                undo: '撤销排轴',
                redo: '重做排轴',
                format: '格式化排轴',
                reflow: '重排轨道'
            }
            const parts: string[] = []
            if (args.track !== undefined) parts.push(`轨 ${str(args.track)}`)
            if (args.block) parts.push(`操作块 [${str(args.block)}]`)
            if (args.key) parts.push(`按键 ${str(args.key)}`)
            if (args.line) parts.push(`参考线 [${str(args.line)}]`)
            if (args.special) parts.push(`标记 ${str(args.special)}`)
            if (args.mode) parts.push(`模式 ${str(args.mode)}`)
            if (args.seconds !== undefined) parts.push(`${str(args.seconds)}s`)
            const title = titles[a] ?? '排轴'
            const detail = parts.join(' · ') || (a === 'format' || a === 'undo' || a === 'redo' ? '' : '排轴操作')
            return {
                icon: 'mdi:timeline-clock-outline',
                title: `排轴 · ${title}`,
                detail: detail || '处理当前排轴',
                requestText: `${title}${detail ? `（${detail}）` : ''}`
            }
        }
        case 'timeline_damage': {
            const titles: Record<string, string> = {
                damage_list: '读取伤害倍率表',
                bindings: '查看伤害绑定',
                char_skills: '查询角色命中',
                custom_hits: '查看自定义直伤',
                add_custom_hit: '新建自定义直伤',
                update_custom_hit: '修改自定义直伤',
                remove_custom_hit: '删除自定义直伤',
                non_direct_options: '查看非直伤选项',
                bind: '绑定伤害',
                bind_non_direct: '绑定非直伤',
                unbind: '解绑伤害',
                update_hit: '修改已绑伤害',
                clear_target: '清空目标伤害'
            }
            const parts: string[] = []
            if (args.character) parts.push(`角色「${str(args.character)}」`)
            if (args.hitName) parts.push(`命中「${str(args.hitName)}」`)
            if (args.name) parts.push(`名称「${str(args.name)}」`)
            if (args.target) parts.push(`目标 [${str(args.target)}]`)
            else if (args.block) parts.push(`目标 [${str(args.block)}]`)
            if (Array.isArray(args.hits)) parts.push(`${args.hits.length} 条命中`)
            if (Array.isArray(args.entries)) parts.push(`${args.entries.length} 条非直伤`)
            if (args.hit) parts.push(`命中键 ${str(args.hit)}`)
            const title = titles[a] ?? '伤害绑定'
            const detail = parts.join(' · ') || '查看或修改伤害绑定'
            return {
                icon: 'mdi:link-variant',
                title: `排轴伤害 · ${title}`,
                detail,
                requestText: `${title}：${detail}`
            }
        }
        case 'buff': {
            const titles: Record<string, string> = {
                list: '读取工程 Buff 清单',
                detail: '查看 Buff 配置详情',
                create: '新建 Buff 配置',
                rename: '重命名 Buff 配置',
                duplicate: '复制 Buff 配置',
                delete: '删除 Buff 配置',
                set_zone: '设置乘区数值',
                set_zone_ref: '设置乘区引用',
                remove_zone: '删除乘区',
                set_zone_condition: '设置乘区条件',
                get_zone_condition: '读取乘区条件',
                set_rules: '设置 Buff 规则',
                set_scope: '设置作用范围',
                import: '导入 Buff 集实体',
                tree: '查看 Buff 文件夹树',
                folder_create: '新建 Buff 文件夹',
                folder_rename: '重命名文件夹',
                folder_delete: '删除文件夹',
                folder_move: '移动文件夹节点',
                folder_reorder: '调整文件夹顺序'
            }
            const parts: string[] = []
            if (args.buffConf !== undefined) parts.push(`Buff 配置 ${str(args.buffConf)}`)
            if (args.name) parts.push(`「${str(args.name)}」`)
            if (args.zoneId) parts.push(`乘区 ${str(args.zoneId)}`)
            if (args.value !== undefined) parts.push(`值 ${str(args.value)}`)
            if (args.entityType) parts.push(`${str(args.entityType)}「${str(args.entityName)}」`)
            if (args.folderId) parts.push(`文件夹 ${str(args.folderId)}`)
            const title = titles[a] ?? '增益管理'
            const detail = parts.join(' · ')
            return {
                icon: 'mdi:auto-fix',
                title: `增益 · ${title}`,
                detail: detail || '管理工程 Buff 配置',
                requestText: `${title}${detail ? `：${detail}` : ''}`
            }
        }
        case 'table': {
            const titles: Record<string, string> = {
                entries: '读取伤害条目',
                rename_entry: '修改条目显示名',
                bind_buff: '绑定 Buff 到条目',
                unbind_buff: '解除条目 Buff 绑定',
                buff_sources: '查看条目 Buff 来源',
                history: '查看撤销重做状态',
                undo: '撤销表格变更',
                redo: '重做表格变更'
            }
            const parts: string[] = []
            if (args.entry !== undefined) parts.push(`条目 ${str(args.entry)}`)
            if (args.name !== undefined) parts.push(`显示名「${str(args.name)}」`)
            if (args.buffConf !== undefined) parts.push(`Buff 配置 ${str(args.buffConf)}`)
            const title = titles[a] ?? '拉表'
            const detail = parts.join(' · ') || '读取或操作当前拉表'
            return {
                icon: 'mdi:table-large',
                title: `拉表 · ${title}`,
                detail,
                requestText: `${title}${detail ? `：${detail}` : ''}`
            }
        }
        case 'result': {
            const titles: Record<string, string> = {
                summary: '读取结果摘要',
                breakdown: '查看单条乘区溯源',
                analysis: '读取数据分析'
            }
            const parts: string[] = []
            if (args.entryId) parts.push(`条目 ${str(args.entryId)}`)
            if (args.character) parts.push(`角色「${str(args.character)}」`)
            if (args.projectId) parts.push(`工程 ${str(args.projectId)}`)
            const detail = parts.join(' · ')
            const title = titles[a] ?? '结果查询'
            return {
                icon: 'mdi:chart-bar',
                title: `结果 · ${title}`,
                detail,
                requestText: `${title}${detail ? `：${detail}` : ''}`
            }
        }
        case 'note': {
            const titles: Record<string, string> = {
                list: '查看笔记',
                get: '读取笔记',
                set: '保存笔记',
                delete: '删除笔记',
                clear: '清空笔记'
            }
            const scope = str(args.scope) === 'persist' ? '持久化' : '临时'
            const detail = [args.key ? `键「${str(args.key)}」` : '', `${scope}笔记`].filter(Boolean).join(' · ')
            const title = titles[a] ?? '笔记'
            return {
                icon: 'mdi:notebook-outline',
                title: `笔记 · ${title}`,
                detail,
                requestText: `${title}（${scope}）：${detail}`
            }
        }
        case 'sandbox': {
            const titles: Record<string, string> = {
                run: '运行 JS 代码',
                save: '保存函数片段',
                get: '读取函数片段',
                list: '查看代码沙箱',
                delete: '删除函数片段',
                clear: '清空函数片段'
            }
            const title = titles[a] ?? '代码沙箱'
            if (a === 'run') {
                const code = typeof args.code === 'string' ? args.code : ''
                const firstLine = code.split('\n').find((l) => l.trim()) ?? ''
                return {
                    icon: 'mdi:code-braces',
                    title: '代码沙箱 · 运行 JS',
                    detail: firstLine.length > 60 ? `${firstLine.slice(0, 60)}…` : firstLine || '（空脚本）',
                    requestText: code
                }
            }
            const parts: string[] = []
            if (args.name) parts.push(`片段「${str(args.name)}」`)
            if (args.scope) parts.push(str(args.scope) === 'persist' ? '持久化' : '临时')
            const detail = parts.join(' · ') || '查看代码沙箱状态'
            return {
                icon: 'mdi:code-braces',
                title: `代码沙箱 · ${title}`,
                detail,
                requestText: a === 'save' && typeof args.code === 'string' ? args.code : `${title}：${detail}`
            }
        }
        case 'set_summary': {
            const summary = str(args.summary) || '（清空）'
            return {
                icon: 'mdi:note-text-outline',
                title: '更新工作摘要',
                detail: summary,
                requestText: `更新工作摘要为「${summary}」`
            }
        }
        case 'set_goal': {
            const status = str(args.status) || 'active'
            const text = str(args.text)
            if (status === 'done')
                return {
                    icon: 'mdi:flag-checkered',
                    title: '完成目标',
                    detail: '停止自动继续',
                    requestText: '将目标标记为已完成'
                }
            if (status === 'clear')
                return { icon: 'mdi:flag-remove-outline', title: '清空目标', detail: '', requestText: '清空当前目标' }
            const detail = text.length > 80 ? `${text.slice(0, 80)}…` : text
            return { icon: 'mdi:flag-outline', title: '设置目标', detail, requestText: `设置目标：${detail}` }
        }
        case 'manage_memory': {
            const titles: Record<string, string> = {
                status: '查看上下文记忆',
                compact: '压缩历史上下文',
                toggle_segment: '切换上下文分段',
                reset_segments: '恢复上下文分段'
            }
            const title = titles[a] ?? '上下文记忆'
            const detail = a === 'toggle_segment' ? `${str(args.segmentId)} → ${args.enabled ? '启用' : '禁用'}` : ''
            return {
                icon: 'mdi:memory',
                title: `记忆 · ${title}`,
                detail,
                requestText: `${title}${detail ? `：${detail}` : ''}`
            }
        }
        case 'subagent': {
            const titles: Record<string, string> = {
                run: '运行子代理',
                start: '启动子代理',
                status: '查看子代理状态',
                wait: '等待子代理完成',
                cancel: '取消子代理',
                close: '关闭子代理',
                list: '列出子代理'
            }
            const title = titles[a] ?? '子代理'
            const prompt = str(args.prompt)
            const detail = args.id
                ? `${str(args.id)}`
                : prompt
                  ? prompt.length > 60
                      ? `${prompt.slice(0, 60)}…`
                      : prompt
                  : '独立上下文任务'
            return {
                icon: 'mdi:robot-outline',
                title: `子代理 · ${title}`,
                detail,
                requestText: `${title}${prompt ? `：${prompt}` : detail ? `：${detail}` : ''}`
            }
        }
        case 'ask_user': {
            const qs = Array.isArray(args.questions) ? args.questions : []
            const first = qs[0] && typeof qs[0] === 'object' ? str((qs[0] as Record<string, unknown>).question) : ''
            const title = str(args.title) || '向用户提问'
            return {
                icon: 'mdi:comment-question-outline',
                title: '提问 · 填空题',
                detail: `${title}${qs.length ? `（${qs.length} 题）` : ''}${first ? `：${first}` : ''}`,
                requestText: `向用户提出 ${qs.length} 道填空题：${title}`
            }
        }
        case 'ask_table': {
            const columns = Array.isArray(args.columns) ? args.columns.map(str) : []
            const rows = Array.isArray(args.rows) ? args.rows.length : 0
            const title = str(args.title) || '待填表格'
            return {
                icon: 'mdi:table-edit',
                title: '提问 · 表格',
                detail: `${title}（${columns.length} 列 / ${rows} 行）`,
                requestText: `向用户给出一张待填表格「${title}」（${columns.length} 列 / ${rows} 行）`
            }
        }
        case 'workshop_projects': {
            const titles: Record<string, string> = {
                sources: '查看分享源',
                switch_source: '切换分享源',
                add_source: '添加分享源',
                remove_source: '移除分享源',
                reset_sources: '恢复默认分享源',
                list: '列出工坊工程',
                detail: '查看工坊工程详情',
                download: '下载并导入工坊工程'
            }
            const title = titles[a] ?? '工坊工程'
            const parts: string[] = []
            if (args.code) parts.push(`分享码 ${str(args.code)}`)
            if (args.url) parts.push(str(args.url))
            if (args.q) parts.push(`搜索「${str(args.q)}」`)
            if (args.page !== undefined) parts.push(`第 ${str(args.page)} 页`)
            const detail = parts.join(' · ')
            return {
                icon: 'mdi:storefront-outline',
                title: `工坊 · ${title}`,
                detail,
                requestText: `${title}${detail ? `：${detail}` : ''}`
            }
        }
        case 'workshop_game': {
            const titles: Record<string, string> = {
                version: '读取游戏数据版本',
                list: '查询图鉴列表',
                info: '查询实体详情',
                images: '获取实体图片列表',
                image: '获取实体图片'
            }
            const title = titles[a] ?? '游戏数据'
            const parts: string[] = []
            if (args.entity) parts.push(str(args.entity))
            if (args.name) parts.push(`「${str(args.name)}」`)
            if (args.query) parts.push(`筛选「${str(args.query)}」`)
            const detail = parts.join(' ')
            return {
                icon: 'mdi:database-search-outline',
                title: `工坊数据 · ${title}`,
                detail,
                requestText: `${title}${detail ? `：${detail}` : ''}`
            }
        }
        case 'workshop_data': {
            const titles: Record<string, string> = {
                buff_entities: '查看 Buff 集实体',
                buff_entity: '查看 Buff 集实体详情',
                buff_search: '搜索 Buff 集',
                substat_sets: '查看标准词条集',
                refresh: '刷新共享数据'
            }
            const title = titles[a] ?? '共享数据'
            const parts: string[] = []
            if (args.entityType) parts.push(str(args.entityType))
            if (args.entityName) parts.push(`「${str(args.entityName)}」`)
            if (args.query) parts.push(`搜索「${str(args.query)}」`)
            if (args.characterName) parts.push(`角色 ${str(args.characterName)}`)
            const detail = parts.join(' ')
            return {
                icon: 'mdi:database-import-outline',
                title: `工坊数据 · ${title}`,
                detail,
                requestText: `${title}${detail ? `：${detail}` : ''}`
            }
        }
        case 'draw': {
            const title = str(args.title) || '交互演示块'
            return {
                icon: 'mdi:presentation',
                title: '绘制 · HTML 演示块',
                detail: `「${title}」· 高度 ${clampDrawHeight(args.height)}px`,
                requestText: `在聊天区绘制安全 HTML 块「${title}」`
            }
        }
        case 'manage_projects': {
            const titles: Record<string, string> = {
                list: '列出工程',
                state: '查看工程状态',
                create: '新建工程',
                rename: '重命名工程',
                switch: '切换工程',
                clone: '克隆工程',
                archive: '归档工程',
                unarchive: '取消归档',
                delete: '删除工程',
                import: '导入工程'
            }
            const title = titles[a] ?? '工程管理'
            const parts: string[] = []
            if (args.id) parts.push(`工程 ${str(args.id)}`)
            if (args.name) parts.push(`「${str(args.name)}」`)
            if (args.newName) parts.push(`新名「${str(args.newName)}」`)
            const detail = parts.join(' · ')
            return {
                icon: 'mdi:folder-cog-outline',
                title: `工程管理 · ${title}`,
                detail,
                requestText: `${title}${detail ? `：${detail}` : ''}`
            }
        }
        case 'manage_substat': {
            const titles: Record<string, string> = {
                list: '列出词条方案',
                get: '查看词条方案',
                save: '保存词条方案',
                rename: '重命名方案',
                delete: '删除方案',
                apply: '套用词条方案',
                export: '导出当前快照',
                sync_share: '同步工坊标准词条',
                sync_kuro: '从库街区同步词条'
            }
            const title = titles[a] ?? '词条集管理'
            const parts: string[] = []
            if (args.character) parts.push(`角色「${str(args.character)}」`)
            if (args.name) parts.push(`方案「${str(args.name)}」`)
            const detail = parts.join(' · ')
            return {
                icon: 'mdi:format-list-numbered',
                title: `词条集 · ${title}`,
                detail,
                requestText: `${title}${detail ? `：${detail}` : ''}`
            }
        }
        case 'manage_settings': {
            const titles: Record<string, string> = {
                get: '读取设置',
                set: '修改设置项',
                keymap_get: '查看按键映射',
                keymap_set: '修改按键映射',
                keymap_reset: '重置按键映射',
                shortcuts_get: '查看快捷键',
                shortcuts_set: '修改快捷键',
                shortcuts_reset: '重置快捷键',
                ai_profiles: '查看 AI 配置',
                ai_profile_add: '新建 AI 配置',
                ai_profile_update: '修改 AI 配置',
                ai_profile_switch: '切换 AI 配置',
                ai_profile_delete: '删除 AI 配置',
                cache_counts: '查看缓存数量'
            }
            const title = titles[a] ?? '设置管理'
            const detail = args.key ? `键 ${str(args.key)}` : args.id ? `${str(args.id)}` : ''
            return {
                icon: 'mdi:cog-outline',
                title: `设置 · ${title}`,
                detail,
                requestText: `${title}${detail ? `：${detail}` : ''}`
            }
        }
        case 'skill': {
            const titles: Record<string, string> = {
                list: '列出技能卡',
                get: '读取技能卡',
                create: '创建技能卡',
                update: '修改技能卡',
                delete: '删除技能卡',
                use: '启用技能卡'
            }
            const title = titles[a] ?? '技能卡'
            const detail = args.name ? `「${str(args.name)}」` : ''
            return {
                icon: 'mdi:card-text-outline',
                title: `技能卡 · ${title}`,
                detail,
                requestText: `${title}${detail}`
            }
        }
        default:
            return {
                icon: 'mdi:tools',
                title: `工具 ${name}`,
                detail: '执行操作',
                requestText: '执行操作'
            }
    }
}

const fmtTokens = (n: number): string => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n))

/** @desc 把工具返回值翻译成简短结果说明（不展示原始请求） */
export const describeToolResult = (
    name: string,
    args: Record<string, unknown>,
    parsed: ReturnType<typeof parseToolResult>
): string => {
    if (!parsed.ok) return `失败：${parsed.error ?? '执行失败'}`
    const raw = parsed.data
    if (raw === undefined || raw === null) return '完成'
    if (typeof raw === 'string') return raw.length > 200 ? `${raw.slice(0, 200)}…` : raw
    const data = raw as Record<string, unknown>
    const a = action(args)
    if (name === 'phase') {
        if (a === 'next' && data.lockedNow)
            return `已锁定「${phaseLabel(data.lockedNow)}」，切到「${phaseLabel(data.switchedTo)}」`
        if (a === 'prev' && data.unlockedNow)
            return `已解锁「${phaseLabel(data.unlockedNow)}」，切回「${phaseLabel(data.switchedTo)}」`
        if (data.currentPhase) return `当前阶段：${phaseLabel(data.currentPhase)}（${data.projectName ?? '当前工程'}）`
        return `当前在「${phaseLabel(data.currentLabel ?? 'result')}」`
    }
    if (name === 'team') {
        if (a === 'get') return `已读取 ${Array.isArray(data.team) ? data.team.length : 0} 个槽位`
        if (a === 'catalog') {
            const counts = ['characters', 'weapons', 'echoes', 'echoSets']
                .map((k) =>
                    Array.isArray(data[k])
                        ? `${data[k].length} 个${k === 'echoSets' ? '套装' : k === 'characters' ? '角色' : k === 'weapons' ? '武器' : '声骸'}`
                        : ''
                )
                .filter(Boolean)
            return `可选：${counts.join('、') || '无'}`
        }
        if (a === 'recommended_weapons')
            return `${str(data.characterName)}：${Array.isArray(data.weapons) ? data.weapons.length : 0} 把推荐武器`
        if (a === 'set')
            return `已更新槽位 ${data.slot ?? '?'}（${Array.isArray(data.changed) ? data.changed.join('、') : ''}）`
    }
    if (name === 'config') {
        if (a === 'get')
            return `已读取 ${Array.isArray(data.characters) ? data.characters.length : 0} 名角色的配装与敌人配置`
        if (a === 'set_echo_cost') return `槽位 ${data.char} 声骸 ${data.slot}：cost=${data.cost}`
        if (a === 'set_main_stat')
            return data.cleared
                ? `已清空角色 ${data.char} 声骸 ${data.slot} 主词条`
                : `角色 ${data.char} 声骸 ${data.slot} 主词条：${str(data.type)} ${str(data.value)}`
        if (a === 'add_substat') return `已添加副词条「${str(data.added)}」`
        if (a === 'remove_substat') return `已移除角色 ${data.char} 声骸 ${data.slot} 第 ${data.idx} 条副词条`
        if (a === 'update_substat') return `已修改副词条数值为 ${str(data.value)}`
        if (a === 'set_enemy') return `已更新敌人配置：${Array.isArray(data.updated) ? data.updated.join('、') : ''}`
        if (a === 'set_resistance') return `已设置 ${str(data.element)} 抗性：${str(data.value)}%`
    }
    if (name === 'timeline') {
        if (a === 'get')
            return typeof data.timeline === 'string'
                ? `已读取排轴（${data.timeline.split('\n')[0].slice(0, 80)}…）`
                : '已读取排轴'
        if (a === 'add_block') return `已添加操作块 [${str(data.block)}]（轨 ${data.track} ${str(data.key)}）`
        if (a === 'remove_block') return `已删除操作块 [${str(data.block)}]`
        if (a === 'move_block') return `已移动操作块 [${str(data.block)}] 到 ${str(data.pos)}`
        if (a === 'add_ref_line') return `已添加参考线 [${str(data.line)}]`
        if (a === 'remove_ref_line') return `已删除参考线 [${str(data.line)}]`
        if (a === 'move_ref_line') return `已移动参考线 [${str(data.line)}] 到 ${str(data.pos)}`
        if (a === 'timings') return `已读取 ${Array.isArray(data.timings) ? data.timings.length : 0} 条时间记点`
        if (a === 'set_timing')
            return `参考线 [${str(data.line)}] ${data.seconds === null ? '已清空记点' : `记点 ${data.seconds}s`}`
        if (a === 'enable_timing') return `已启用参考线 [${str(data.line)}] 记点`
        if (a === 'disable_timing') return `已禁用参考线 [${str(data.line)}] 记点`
        if (a === 'undo' || a === 'redo' || a === 'format' || a === 'reflow') return '排轴已更新'
        if (a === 'update_block') return `已更新操作块 [${str(data.block)}]`
    }
    if (name === 'timeline_damage') {
        if (a === 'damage_list')
            return Array.isArray(data.ratios) ? `共 ${data.ratios.length} 组伤害倍率明细` : '已读取伤害倍率表'
        if (a === 'bindings') return `共 ${Array.isArray(data.bindings) ? data.bindings.length : 0} 个目标有绑定`
        if (a === 'char_skills')
            return `「${str(data.character)}」共 ${Array.isArray(data.hits) ? data.hits.length : 0} 个命中`
        if (a === 'custom_hits') return '已读取自定义直伤'
        if (a === 'add_custom_hit') return `已创建自定义直伤「${str((data.hit as Record<string, unknown>)?.name)}」`
        if (a === 'update_custom_hit') return `已修改自定义直伤「${str((data.hit as Record<string, unknown>)?.name)}」`
        if (a === 'remove_custom_hit') return `已删除自定义直伤「${str(data.hitName)}」`
        if (a === 'non_direct_options') return `可选 ${Array.isArray(data.options) ? data.options.length : 0} 种非直伤`
        if (a === 'bind') return `已把 ${str(data.bound)} 条直伤绑定到 [${str(data.target)}]`
        if (a === 'bind_non_direct') return `已把 ${str(data.bound)} 条非直伤绑定到 [${str(data.target)}]`
        if (a === 'unbind') return `已解绑目标 [${str(data.target)}] 的一条伤害`
        if (a === 'update_hit') return `已修改目标 [${str(data.target)}] 的伤害`
        if (a === 'clear_target') return `已清空目标 [${str(data.target)}] 的伤害绑定`
    }
    if (name === 'buff') {
        if (a === 'list') return `共 ${Array.isArray(data.items) ? data.items.length : 0} 条 Buff 配置`
        if (a === 'detail')
            return `「${str(data.name)}」：${Array.isArray(data.zones) ? data.zones.length : 0} 个乘区，绑定 ${str(data.boundEntryCount)} 条伤害`
        if (a === 'create') return `已创建 Buff「${str(data.created)}」（序号 ${data.buffConf}）`
        if (a === 'rename') return `已从「${str(data.from)}」改为「${str(data.to)}」`
        if (a === 'duplicate') return `已复制为配置 ${data.buffConf}`
        if (a === 'delete') return `已删除 Buff「${str(data.name)}」`
        if (a === 'set_zone') return `乘区 ${str(data.zoneId)} = ${str(data.value)}`
        if (a === 'set_zone_ref')
            return data.cleared ? `已清除乘区 ${str(data.zoneId)} 引用` : `已设置乘区 ${str(data.zoneId)} 引用`
        if (a === 'remove_zone') return `已删除乘区 ${str(data.removed)}`
        if (a === 'set_zone_condition')
            return data.cleared ? `已清除乘区 ${str(data.zoneId)} 条件` : `已设置乘区 ${str(data.zoneId)} 条件`
        if (a === 'set_rules')
            return data.cleared
                ? '已清除 Buff 规则'
                : `已设置 ${Array.isArray(data.rules) ? data.rules.length : 0} 条规则`
        if (a === 'set_scope')
            return `已设置作用范围：${typeof data.scope === 'string' ? data.scope : JSON.stringify(data.scope)}`
        if (a === 'import') return `已导入 ${str(data.imported)} 条 Buff`
        if (a === 'tree') return '已读取 Buff 文件夹树'
        if (a === 'folder_create') return `已创建文件夹「${str(data.name)}」`
        if (a === 'folder_delete') return '已删除文件夹'
        if (a === 'folder_move') return '已移动文件夹节点'
        if (a === 'folder_rename') return '已重命名文件夹'
        if (a === 'folder_reorder') return '已调整文件夹顺序'
    }
    if (name === 'table') {
        if (a === 'entries') return `共 ${Array.isArray(data.items) ? data.items.length : 0} 条伤害条目`
        if (a === 'rename_entry') return `已更新显示名为「${str(data.displayName)}」`
        if (a === 'bind_buff')
            return data.alreadyBound
                ? `已绑定过「${str(data.buffName)}」`
                : `已绑定「${str(data.buffName)}」到 ${str(data.entry)}`
        if (a === 'unbind_buff') return data.alreadyUnbound ? '原本未绑定' : `已解除「${str(data.buffName)}」绑定`
        if (a === 'buff_sources')
            return `${str(data.displayName)}：${Array.isArray(data.sources) ? data.sources.length : 0} 个来源，已绑 ${str(data.boundCount)} 条`
        if (a === 'history') return `可撤销：${data.canUndo ? '是' : '否'} · 可重做：${data.canRedo ? '是' : '否'}`
        if (a === 'undo') return data.undone === false ? `未撤销：${str(data.reason)}` : '已撤销表格操作'
        if (a === 'redo') return data.redone === false ? `未重做：${str(data.reason)}` : '已重做表格操作'
    }
    if (name === 'result') {
        if (a === 'summary')
            return typeof data.total === 'number'
                ? `总伤害 ${fmtTokens(Math.round(data.total))}${Array.isArray(data.entries) ? ` · ${data.entries.length} 条` : ''}`
                : '已读取结果摘要'
        if (a === 'breakdown') return `已读取「${str((data.entry as Record<string, unknown>)?.displayName)}」乘区溯源`
        if (a === 'analysis')
            return `总伤害 ${fmtTokens(Math.round(Number(data.totalDamage) || 0))} · DPS ${data.overallDps === null ? '—' : fmtTokens(Math.round(Number(data.overallDps) || 0))}`
    }
    if (name === 'note') {
        if (a === 'list')
            return `临时 ${Array.isArray(data.temp) ? data.temp.length : 0} 条 · 持久化 ${Array.isArray(data.persist) ? data.persist.length : 0} 条`
        if (a === 'get')
            return data.found === false ? '未找到该笔记' : `已读取${data.scope === 'persist' ? '持久化' : '临时'}笔记`
        if (a === 'set')
            return `已保存${data.scope === 'persist' ? '持久化' : '临时'}笔记「${str((data.note as Record<string, unknown>)?.key)}」`
        if (a === 'delete') return data.removed ? '已删除笔记' : '笔记不存在'
        if (a === 'clear') return `已清空 ${str(data.cleared)} 条${data.scope === 'persist' ? '持久化' : '临时'}笔记`
    }
    if (name === 'sandbox') {
        if (a === 'run') {
            const logs = Array.isArray(data.logs) ? data.logs.length : 0
            return `执行成功${logs ? `（${logs} 条日志）` : ''}`
        }
        if (a === 'save') return `已保存片段「${str(data.name ?? (data.snippet as Record<string, unknown>)?.name)}」`
        if (a === 'get') return data.found === false ? '未找到片段' : '已读取片段'
        if (a === 'list')
            return `临时 ${Array.isArray(data.temp) ? data.temp.length : 0} 个 · 持久化 ${Array.isArray(data.persist) ? data.persist.length : 0} 个`
        if (a === 'delete') return data.removed ? '已删除片段' : '片段不存在'
        if (a === 'clear') return `已清空 ${str(data.cleared)} 个片段`
    }
    if (name === 'set_summary') return `摘要已更新：${str(data.summary) || '（空）'}`
    if (name === 'set_goal') {
        if (data.status === 'done') return '目标已完成，停止自动继续'
        if (data.status === 'clear') return '目标已清空'
        return `目标进行中：${str(data.text)}`
    }
    if (name === 'manage_memory') {
        if (a === 'status') return `${Array.isArray(data.segments) ? data.segments.length : 0} 个上下文分段`
        if (a === 'compact')
            return `已压缩 ${str(data.summarizedCount)} 条消息：${fmtTokens(Number(data.tokensBefore) || 0)} → ${fmtTokens(Number(data.tokensAfter) || 0)} token`
        if (a === 'toggle_segment') return `分段 ${str(data.segmentId)} 已${data.enabled ? '启用' : '禁用'}`
        if (a === 'reset_segments') return '已恢复全部上下文分段'
    }
    if (name === 'subagent') {
        if (a === 'run' || a === 'wait') {
            if (Array.isArray(data.subagents)) return `${data.subagents.length} 个子代理`
            return `子代理 ${str(data.name)}：${data.status === 'done' ? '完成' : data.status === 'error' ? `失败（${str(data.error)}）` : str(data.status)}`
        }
        if (a === 'start') return `子代理已启动：${str(data.id)}`
        if (a === 'list' || a === 'status')
            return `${Array.isArray(data.subagents) ? data.subagents.length : 1} 个子代理`
        if (a === 'cancel') return `子代理 ${str(data.id)}：${str(data.status)}`
        if (a === 'close') return `已关闭子代理 ${str(data.id)}`
    }
    if (name === 'ask_user') {
        if (!data.submitted) return '用户未提交作答'
        const n = Array.isArray(data.answers) ? data.answers.length : 0
        return `用户已回答 ${n} 道填空题`
    }
    if (name === 'ask_table') {
        if (!data.submitted) return '用户未提交表格'
        return `用户已提交表格：${Array.isArray(data.rows) ? data.rows.length : 0} 行`
    }
    if (name === 'workshop_projects') {
        if (a === 'sources')
            return `${Array.isArray(data.sources) ? data.sources.length : 0} 个分享源，当前 ${str(data.activeUrl)}`
        if (a === 'switch_source') return `已切换到 ${str(data.activeUrl)}`
        if (a === 'list')
            return `共 ${str(data.total)} 个工坊工程，本页 ${Array.isArray(data.projects) ? data.projects.length : 0} 个`
        if (a === 'detail')
            return `工程「${str(data.name)}」：${Array.isArray(data.team) ? data.team.length : 0} 人队，${str(data.buffCount)} 条 Buff`
        if (a === 'download') return `已下载并导入 ${str(data.importedCount)} 个工程`
        if (a === 'add_source' || a === 'remove_source' || a === 'reset_sources') return '分享源已更新'
    }
    if (name === 'workshop_game') {
        if (a === 'version') return `游戏数据版本 ${str(data.latest)}`
        if (a === 'list') return `共 ${Array.isArray(data.items) ? data.items.length : 0} 个实体`
        if (a === 'info') return `已获取 ${str(data.entity)}「${str(data.name)}」详情`
        if (a === 'images') return `共 ${str(data.count)} 张图片`
        if (a === 'image') return `已获取 ${str(data.entity)}「${str(data.name)}」图片`
    }
    if (name === 'workshop_data') {
        if (a === 'buff_entities') return `${str(data.count)} 个 Buff 集实体`
        if (a === 'buff_entity')
            return `「${str(data.entityName)}」有 ${Array.isArray(data.buffs) ? data.buffs.length : 0} 条 Buff`
        if (a === 'buff_search') return `找到 ${str(data.count)} 条匹配`
        if (a === 'substat_sets')
            return Array.isArray(data.slots)
                ? `「${str(data.character)}」标准词条 ${str(data.substatTotal)} 词条`
                : `共 ${str(data.count)} 个角色标准词条`
        if (a === 'refresh') return '已刷新 Buff 集与标准词条集'
    }
    if (name === 'draw') return `已绘制 HTML 块「${str(data.title) || '交互演示'}」`
    if (name === 'manage_projects') {
        if (a === 'list') return `共 ${Array.isArray(data.projects) ? data.projects.length : 0} 个工程`
        if (a === 'state') return `${str(data.name)} · 当前阶段 ${str(data.currentLabel)}`
        if (a === 'create') return `已创建并切换到工程「${str(data.name)}」`
        if (a === 'switch') return `已切换到工程「${str(data.name)}」`
        if (a === 'clone') return `已克隆为「${str(data.name)}」`
        if (a === 'import') return `已导入 ${str(data.imported)} 个工程`
        return `工程操作完成`
    }
    if (name === 'manage_substat') {
        if (a === 'list')
            return Array.isArray(data.characters) ? `共 ${data.characters.length} 个角色方案` : '已读取角色方案'
        if (a === 'get') return `方案「${str(data.name)}」${str(data.cost)} cost，${str(data.substatTotal)} 词条`
        if (a === 'apply') return `已套用「${str(data.plan)}」到「${str(data.character)}」`
        if (a === 'export') return `已导出方案「${str(data.name)}」`
        if (a === 'save') return `已保存方案「${str(data.name)}」`
        if (a === 'rename') return `已重命名为「${str(data.to)}」`
        if (a === 'delete') return `已删除方案「${str(data.name)}」`
        if (a === 'sync_share') return `已同步 ${str(data.synced)} 个标准词条方案`
        if (a === 'sync_kuro') return `已从库街区同步 ${str(data.synced)} 个方案`
    }
    if (name === 'manage_settings') {
        if (a === 'get') return '已读取设置'
        if (a === 'set') return `已更新设置「${str(data.label ?? data.key)}」`
        if (a === 'ai_profiles') return `共 ${Array.isArray(data.profiles) ? data.profiles.length : 0} 个 AI 配置`
        if (a.startsWith('ai_profile_')) return 'AI 配置已更新'
        if (a.startsWith('keymap')) return '按键映射已更新'
        if (a.startsWith('shortcuts')) return '快捷键已更新'
        if (a === 'cache_counts') return `列表 ${str(data.list)} · 详情 ${str(data.info)} · 图片 ${str(data.image)}`
    }
    if (name === 'skill') {
        if (a === 'list') return `共 ${Array.isArray(data.skills) ? data.skills.length : 0} 张技能卡`
        if (a === 'use') return `已激活技能「${str(data.name)}」`
        if (a === 'create') return `已创建技能「${str((data.skill as Record<string, unknown>)?.name)}」`
        if (a === 'update') return '技能卡已更新'
        if (a === 'delete') return `已删除技能「${str(data.name)}」`
        if (a === 'get')
            return data.ok === false
                ? `失败：${str(data.error)}`
                : `已读取技能「${str((data.skill as Record<string, unknown>)?.name)}」`
    }
    return '完成'
}

export const applyAiDelta = (
    activities: readonly AssistantActivity[],
    kind: 'text' | 'reasoning',
    text: string
): AssistantActivity[] => {
    if (!text) return [...activities]
    const last = activities[activities.length - 1]
    if (last && last.kind === kind) {
        return activities.map((a, i) => (i === activities.length - 1 ? { ...last, text: last.text + text } : a))
    }
    return [...activities, { id: nextActivityId(kind), kind, text } as TextActivity]
}

export const appendNotice = (
    activities: readonly AssistantActivity[],
    text: string,
    tone: 'info' | 'warn' | 'error' = 'info'
): AssistantActivity[] => {
    const last = activities[activities.length - 1]
    if (last && last.kind === 'notice' && last.tone === tone) {
        return activities.map((a, i) => (i === activities.length - 1 ? { ...last, text: `${last.text}\n${text}` } : a))
    }
    return [...activities, { id: nextActivityId('notice'), kind: 'notice', text, tone }]
}

export const appendHtmlActivity = (
    activities: readonly AssistantActivity[],
    request: { html: string; title?: string; height?: number }
): { activities: AssistantActivity[]; id: string } => {
    const id = nextActivityId('html')
    const block: HtmlActivity = {
        id,
        kind: 'html',
        html: request.html,
        ...(request.title ? { title: request.title } : {}),
        height: clampDrawHeight(request.height)
    }
    return { activities: [...activities, block], id }
}

export const appendCompactionActivity = (
    activities: readonly AssistantActivity[],
    compaction: { summarizedCount: number; tokensBefore: number; tokensAfter: number }
): AssistantActivity[] => {
    const block: CompactionActivity = {
        id: nextActivityId('compact'),
        kind: 'compaction',
        summarizedCount: compaction.summarizedCount,
        tokensBefore: compaction.tokensBefore,
        tokensAfter: compaction.tokensAfter
    }
    return [...activities, block]
}

/** @desc 把工具开始/结果事件并入活动流；按 seq 配对 */
export const applyToolEventToActivities = (
    activities: readonly AssistantActivity[],
    evt: ToolEventLike
): AssistantActivity[] => {
    const seq = evt.seq
    if (!isResultEvent(evt)) {
        const name = evt.toolName ?? 'tool'
        const args = evt.toolArgs ?? {}
        const desc = describeToolCall(name, args)
        const card: ToolActivity = {
            id: nextActivityId('tool'),
            kind: 'tool',
            name,
            args,
            ...(seq !== undefined ? { seq } : {}),
            status: 'running',
            icon: desc.icon,
            title: desc.title,
            detail: desc.detail,
            requestText: desc.requestText
        }
        return [...activities, card]
    }
    const name = evt.toolName ?? 'tool'
    const args = evt.toolArgs ?? {}
    const index = seq === undefined ? -1 : activities.findIndex((a) => a.kind === 'tool' && a.seq === seq)
    const parsed = parseToolResult(evt.resultText)
    const responseText = describeToolResult(name, args, parsed)
    if (index < 0) {
        const desc = describeToolCall(name, args)
        const card: ToolActivity = {
            id: nextActivityId('tool'),
            kind: 'tool',
            name,
            args,
            ...(seq !== undefined ? { seq } : {}),
            status: parsed.ok ? 'done' : 'error',
            icon: desc.icon,
            title: desc.title,
            detail: desc.detail,
            requestText: desc.requestText,
            responseText
        }
        return [...activities, card]
    }
    return activities.map((a, i) =>
        i === index && a.kind === 'tool'
            ? {
                  ...a,
                  status: parsed.ok ? ('done' as const) : ('error' as const),
                  responseText
              }
            : a
    )
}

/** @desc 工具结果展开详情：sandbox 显示代码与返回值/日志；其它工具显示操作描述与结果说明 */
export const formatToolActivityDetail = (
    activity: ToolActivity
): { requestLabel: string; requestText: string; responseLabel: string; responseText: string } => {
    const isCode =
        activity.name === 'sandbox' &&
        (activity.args.action === undefined || activity.args.action === 'run' || activity.args.action === 'save')
    if (isCode) {
        return {
            requestLabel: 'JS 代码',
            requestText: activity.requestText,
            responseLabel: activity.status === 'error' ? '错误' : '执行结果',
            responseText: activity.responseText ?? (activity.status === 'running' ? '执行中…' : '')
        }
    }
    return {
        requestLabel: '操作',
        requestText: activity.requestText,
        responseLabel: activity.status === 'error' ? '错误' : activity.status === 'running' ? '状态' : '结果',
        responseText: activity.responseText ?? (activity.status === 'running' ? '执行中…' : '完成')
    }
}

export const parseAskRequest = (raw: unknown): AskRequest | null => {
    if (!raw || typeof raw !== 'object') return null
    const obj = raw as AskRequest
    if (obj.kind === 'fill' || obj.kind === 'table') return obj
    return null
}

export const buildMessagesTitle = (messages: ChatMessage[]): string => {
    const firstUser = messages.find((m) => m.role === 'user' && typeof m.content === 'string' && m.content.trim())
    return firstUser?.content?.trim().replace(/\s+/g, ' ').slice(0, 36) || '新对话'
}
