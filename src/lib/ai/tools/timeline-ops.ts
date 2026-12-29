// 排轴域工具：排轴结构（timeline）与伤害绑定 / 自定义倍率（timeline_damage）
import { tick } from 'svelte'
import { defineTool } from './registry'
import {
    getOpBlocks,
    getRefLines,
    getDamageBlocks,
    getLocked,
    getTeam,
    appendOpBlock,
    removeBlock,
    setBlockKey,
    setBlockSpecial,
    reflowTrack,
    formatTimeline,
    undo,
    redo,
    appendRefLine,
    removeLine,
    getDamageList,
    getFullSkillGroups,
    setDamageBlockSkillHits,
    setDamageBlockNonDirectEntries,
    removeDamageBySource,
    setOpBlockPos,
    setRefLinePos,
    getMaxPos,
    getCustomSkillHits,
    addCustomHit,
    removeCustomHit,
    updateCustomHit,
    getTRACKS,
    getTimelineState,
    canDelete
} from '$lib/project/timeline.store.svelte'
import { customHitRatio } from '$lib/timeline/custom-hit'
import { parseValueString } from '$lib/utils/parse-value-string'
import { DAMAGE_TYPES, ELEMENTS, PCT_UNITS } from '$knowledge/data/game-terms'
import { updateTimeline, updateResultAnalysis, getActiveProject, getProjects } from '$lib/data/project.svelte'
import { BUTTON_KEY_ORDER, NON_DIRECT_CONFIGS } from '$lib/timeline/consts'
import { resolveRefLineSeconds, type RefLineLike } from '$lib/timeline/ref-line-timing'
import { buildTimelineDigestData, renderDamageRatioList, renderTimelineDigest } from '$lib/ai/phase-digest'
import { opBlockKey, opBlocksInOrder, refLineKey, refLinesInOrder, resolveOpBlock, resolveRefLine } from '$lib/ai/refs'
import { shortKeyOf } from '$lib/ai/short-key'
import { damageHitKeys, resolveDamageHitKey } from '$lib/ai/damage-hit-key'
import { BLOCK_W, parsePositionArgs } from '$lib/ai/timeline-position'
import type { CustomHit, DamageBlock, NonDirectEntry, OpBlock, RefLine, SkillHit } from '$lib/calc/timeline.types'
import { assertPhaseEditable } from './phase-guard'

const str = (v: unknown): string => String(v ?? '').trim()

const BLOCK_KEY_ALIASES: Record<string, string> = {
    attack: 'MouseLeft',
    heavypress: 'MouseLeftHold',
    dodge: 'MouseRight',
    q: 'Q',
    e: 'E',
    r: 'R',
    f: 'F',
    t: 'T',
    space: 'SpaceBar',
    普攻: 'MouseLeft',
    重击: 'MouseLeftHold',
    闪避: 'MouseRight',
    跳跃: 'SpaceBar',
    共鸣技能: 'E',
    共鸣解放: 'R',
    声骸技能: 'Q',
    谐度破坏: 'F'
}
const VALID_BLOCK_KEYS = new Set<string>(BUTTON_KEY_ORDER as readonly string[])

function normalizeBlockKey(raw: string): string {
    const v = raw.trim()
    if (BLOCK_KEY_ALIASES[v]) return BLOCK_KEY_ALIASES[v]
    if (VALID_BLOCK_KEYS.has(v)) return v
    const upper = v.toUpperCase()
    if (VALID_BLOCK_KEYS.has(upper)) return upper
    return ''
}

const teamCharacterNames = (): string[] =>
    getTeam()
        .map((s) => s.character)
        .filter((n): n is string => typeof n === 'string' && n.length > 0)

const assertTeamCharacter = (name: string): void => {
    if (!name) throw new Error('缺少 character（角色名）')
    const names = teamCharacterNames()
    if (!names.includes(name)) throw new Error(`角色「${name}」不在当前队伍中（可用：${names.join('、') || '无'}）`)
}

const readNonNegative = (value: unknown, key: string): number | undefined => {
    if (value === undefined || value === null) return undefined
    const n = Number(value)
    if (!Number.isFinite(n) || n < 0) throw new Error(`${key} 须为非负数字`)
    return n
}
const readHits = (value: unknown): number | undefined => {
    if (value === undefined || value === null) return undefined
    const n = Number(value)
    if (!Number.isInteger(n) || n < 1 || n > 999) throw new Error('hits 须为 1-999 的整数')
    return n
}
const readPctUnit = (value: unknown): string | undefined => {
    if (value === undefined || value === null || value === '') return undefined
    const unit = str(value)
    if (!(PCT_UNITS as readonly string[]).includes(unit)) throw new Error(`pctUnit 须为 ${PCT_UNITS.join(' / ')}`)
    return unit
}
const readElement = (value: unknown): string | undefined => {
    if (value === undefined || value === null || value === '') return undefined
    const element = str(value)
    if (!(ELEMENTS as readonly string[]).includes(element)) throw new Error(`element 须为 ${ELEMENTS.join(' / ')}`)
    return element
}
const readDamageTypes = (value: unknown): string[] | undefined => {
    if (value === undefined || value === null) return undefined
    const list = (Array.isArray(value) ? value : [value]).map((v) => str(v)).filter(Boolean)
    if (list.length === 0) throw new Error('damageTypes 至少需要 1 个伤害类型')
    for (const type of list) {
        if (!(DAMAGE_TYPES as readonly string[]).includes(type)) {
            throw new Error(`damageTypes 取值须为 ${DAMAGE_TYPES.join(' / ')}`)
        }
    }
    return [...new Set(list)]
}

const customHitView = (hit: CustomHit) => ({
    id: hit.id,
    name: hit.name,
    flatValue: hit.flatValue,
    pctValue: hit.pctValue,
    pctUnit: hit.pctUnit,
    element: hit.element,
    damageTypes: hit.damageTypes,
    hits: hit.hits ?? 1,
    ratio: customHitRatio(hit)
})

const resolvePosition = (position: Record<string, unknown>): number =>
    parsePositionArgs(position, {
        maxPos: getMaxPos(),
        blockWidth: BLOCK_W,
        anchorPos: (ref) => resolveOpBlock(ref).pos
    })

interface DamageTarget {
    sourceType: 'op' | 'ref'
    sourceId: string
    key: string
    typeLabel: string
    target: OpBlock | RefLine
}

const resolveDamageTarget = (args: Record<string, unknown>): DamageTarget => {
    const isRef = str(args.targetType) === 'refLine'
    const ref = args.target ?? args.block
    if (isRef) {
        const line = resolveRefLine(ref)
        return { sourceType: 'ref', sourceId: line.id, key: refLineKey(line), typeLabel: '参考线', target: line }
    }
    const block = resolveOpBlock(ref)
    return { sourceType: 'op', sourceId: block.id, key: opBlockKey(block), typeLabel: '操作块', target: block }
}

const findDamageBlock = (sourceId: string) =>
    getDamageBlocks().find((d) => d.sourceId === sourceId && d.trackIndex === getTRACKS().length - 1)

const getTimings = (): { refLineId: string; seconds: number | null }[] => {
    const p = getActiveProject()
    return p?.analysis?.timings ? JSON.parse(JSON.stringify(p.analysis.timings)) : []
}

// ── timeline：排轴结构 ────────────────────────────────────────────────

defineTool('timeline', {
    description:
        '读取或编辑当前工程排轴（timeline 阶段）。排轴用**短索引**定位：每行行首方括号里的 5 位 token（如 [块 xlm8n]、[线 jidwl]）由内部 id 派生，移动/删除其它项不会改变，所有 block/line/target 参数都填它。action=get 按排轴顺序返回全部操作块、参考线与绑定关系（format=text 默认，json 返回结构化 item 含 pos）；action=add_block 在 track（1-3）追加操作块（key 可用 普攻/重击/闪避/跳跃/共鸣技能/共鸣解放/声骸技能/谐度破坏 或 Q/E/R/F/T 等字母，desc 可空）；action=update_block 改 block 的 key 或 special（none/intro/switchback 变奏入场或切回）；action=remove_block 删除操作块；action=move_block 把 block 移到 position（{pos: 排轴坐标} 或 {anchor: 块短索引, side: before/after, offset?}）；action=add_ref_line 追加参考线；action=move_ref_line 移动 line（左边界起点不可移动，结束线可移动）；action=remove_ref_line 删除参考线（左右边界锚点不可删）；action=timings 查看时间记点；action=enable_timing / disable_timing 启用或禁用参考线记点；action=set_timing 设置已启用记点秒数（mode=auto 按命名自动推导，mode=custom 用 seconds，负数/空清除为 null 未填写）；action=undo / redo 撤销或重做排轴操作；action=format 自动格式化全轴；action=reflow 重排某轨道（track）消除重叠。排轴位置 pos 只是定位坐标、不代表秒数；参考线时间优先取有效记点，否则按命名推导。',
    parameters: {
        type: 'object',
        properties: {
            action: {
                type: 'string',
                enum: [
                    'get',
                    'add_block',
                    'update_block',
                    'remove_block',
                    'move_block',
                    'add_ref_line',
                    'move_ref_line',
                    'remove_ref_line',
                    'timings',
                    'enable_timing',
                    'disable_timing',
                    'set_timing',
                    'undo',
                    'redo',
                    'format',
                    'reflow'
                ],
                description: '操作类型（默认 get）'
            },
            projectId: { type: 'string', description: 'get/timings 时跨工程只读的工程 id' },
            format: { type: 'string', enum: ['text', 'json'], description: 'get 输出格式（默认 text）' },
            track: { type: 'number', description: '轨道 1-3' },
            key: { type: 'string', description: '按键名' },
            desc: { type: 'string', description: '操作块描述' },
            block: { type: 'string', description: '操作块短索引' },
            special: { type: 'string', enum: ['none', 'intro', 'switchback'], description: '变奏标记' },
            position: { type: 'object', description: '移动位置：{pos} 或 {anchor, side, offset}' },
            line: { type: 'string', description: '参考线短索引' },
            mode: { type: 'string', enum: ['auto', 'custom'], description: 'set_timing 模式' },
            seconds: { type: 'number', description: 'set_timing custom 秒数（≥0）' }
        }
    },
    handler: async (args) => {
        await tick()
        const action = str(args.action) || 'get'
        if (action === 'get') {
            const projectId = str(args.projectId)
            const asJson = str(args.format) === 'json'
            const make = (
                data: { opBlocks: OpBlock[]; refLines: RefLine[]; damageBlocks: DamageBlock[] },
                trackLabels: string[],
                locked: boolean,
                timings?: readonly { refLineId: string; seconds: number | null }[]
            ) => {
                const input = { ...data, trackLabels, locked, timings }
                return {
                    locked,
                    ...(asJson
                        ? { items: buildTimelineDigestData(input).items }
                        : { timeline: renderTimelineDigest(input) })
                }
            }
            if (projectId) {
                const project = getProjects().find((p) => p.id === projectId)
                if (!project) throw new Error(`未找到工程：${projectId}`)
                const data = project.encounter.timeline.data ?? { opBlocks: [], refLines: [], damageBlocks: [] }
                return {
                    projectId,
                    projectName: project.name,
                    ...make(
                        data,
                        project.team.map((s, i) => s.character ?? `轨${i + 1}`),
                        project.encounter.timeline.locked,
                        project.analysis?.timings
                    )
                }
            }
            const project = getActiveProject()
            if (!project) throw new Error('当前没有活动工程')
            return make(
                { opBlocks: getOpBlocks(), refLines: getRefLines(), damageBlocks: getDamageBlocks() },
                getTeam().map((s, i) => s?.character ?? `轨${i + 1}`),
                getLocked(),
                getTimings()
            )
        }
        if (action === 'timings') {
            const projectId = str(args.projectId)
            const project = projectId ? getProjects().find((p) => p.id === projectId) : null
            if (projectId && !project) throw new Error(`未找到工程：${projectId}`)
            const timings = project ? (project.analysis?.timings ?? []) : getTimings()
            const ordered = project
                ? [...(project.encounter.timeline.data?.refLines ?? [])].sort((a, b) => a.pos - b.pos)
                : refLinesInOrder()
            const enabled = new Map(timings.map((t) => [t.refLineId, t.seconds]))
            const rows = ordered
                .filter((rl) => enabled.has(rl.id))
                .map((rl) => {
                    const seconds = enabled.get(rl.id) ?? null
                    return {
                        line: shortKeyOf(rl.id),
                        lineId: rl.id,
                        name: rl.name || '未命名',
                        seconds,
                        status: seconds === null ? '未填写（不参与分段）' : '已填写'
                    }
                })
            return { ...(project ? { projectId, projectName: project.name } : {}), timings: rows }
        }
        if (!['get', 'timings'].includes(action)) assertPhaseEditable('timeline')
        const save = async () => {
            await updateTimeline(getTimelineState())
        }
        if (action === 'add_block') {
            const track = Number(args.track)
            if (!Number.isInteger(track) || track < 1 || track > 3) throw new Error('track 须为 1-3')
            const rawKey = str(args.key)
            const key = normalizeBlockKey(rawKey)
            if (!key) {
                throw new Error(
                    `无效按键名：${rawKey}（可用：普攻/重击/闪避/跳跃/共鸣技能/共鸣解放/声骸技能/谐度破坏 或 Q/E/R/F/T 等字母）`
                )
            }
            const desc = str(args.desc)
            const id = appendOpBlock(track - 1, key, desc)
            if (!id) throw new Error('排轴已锁定或添加失败')
            await save()
            return { block: shortKeyOf(id), blockId: id, track, key, desc }
        }
        if (action === 'update_block') {
            const block = resolveOpBlock(args.block)
            let changed = false
            if (args.key !== undefined) {
                const key = str(args.key)
                if (!key) throw new Error('key 不能为空')
                setBlockKey(block.id, key)
                changed = true
            }
            if (args.special !== undefined) {
                const kind = str(args.special)
                if (!['none', 'intro', 'switchback'].includes(kind)) throw new Error(`无效标记：${kind}`)
                setBlockSpecial(block.id, kind as 'none' | 'intro' | 'switchback')
                changed = true
            }
            if (!changed) throw new Error('请提供 key 或 special')
            await save()
            return { updated: true, block: opBlockKey(block) }
        }
        if (action === 'remove_block') {
            const block = resolveOpBlock(args.block)
            removeBlock(block.id)
            await save()
            return { removed: true, block: opBlockKey(block) }
        }
        if (action === 'move_block') {
            const block = resolveOpBlock(args.block)
            const pos = resolvePosition((args.position ?? {}) as Record<string, unknown>)
            const set = setOpBlockPos(block.id, pos)
            if (set === null) throw new Error('设置位置失败（排轴已锁定或块不存在）')
            reflowTrack(block.trackIndex)
            await save()
            return { moved: true, block: opBlockKey(block), track: block.trackIndex + 1, pos: set }
        }
        if (action === 'add_ref_line') {
            const id = appendRefLine()
            if (!id) throw new Error('排轴已锁定或添加失败')
            await save()
            return { added: true, line: shortKeyOf(id), lineId: id }
        }
        if (action === 'move_ref_line') {
            const ref = resolveRefLine(args.line)
            if (ref.id === 'left') throw new Error('参考线起点是排轴左边界锚点（position 0），不可移动')
            const pos = resolvePosition((args.position ?? {}) as Record<string, unknown>)
            const set = setRefLinePos(ref.id, pos)
            if (set === null) throw new Error('目标位置与相邻参考线间距不足或超出范围')
            await save()
            return { moved: true, line: refLineKey(ref), lineId: ref.id, pos: set }
        }
        if (action === 'remove_ref_line') {
            const ref = resolveRefLine(args.line)
            if (!canDelete(ref.id)) {
                throw new Error(
                    `参考线「${ref.name || ref.id}」是排轴${ref.id === 'left' ? '起点' : '结束线'}锚点，不可删除`
                )
            }
            removeLine(ref.id)
            await save()
            return { removed: true, line: refLineKey(ref), lineId: ref.id, name: ref.name || '未命名' }
        }
        if (action === 'enable_timing') {
            const ref = resolveRefLine(args.line)
            const project = getActiveProject()
            if (!project) throw new Error('当前没有活动工程')
            const timings = getTimings()
            if (timings.some((t) => t.refLineId === ref.id))
                return { line: refLineKey(ref), alreadyEnabled: true, timings }
            const seconds = resolveRefLineSeconds(ref.id, getRefLines() as RefLineLike[], timings)
            const next = [...timings, { refLineId: ref.id, seconds }]
            await updateResultAnalysis({ ...project.analysis, timings: next })
            return { line: refLineKey(ref), name: ref.name || '未命名', enabled: true, seconds, timings: next }
        }
        if (action === 'disable_timing') {
            const ref = resolveRefLine(args.line)
            const project = getActiveProject()
            if (!project) throw new Error('当前没有活动工程')
            const timings = getTimings()
            if (!timings.some((t) => t.refLineId === ref.id))
                return { line: refLineKey(ref), alreadyDisabled: true, timings }
            const next = timings.filter((t) => t.refLineId !== ref.id)
            await updateResultAnalysis({ ...project.analysis, timings: next })
            return { line: refLineKey(ref), disabled: true, timings: next }
        }
        if (action === 'set_timing') {
            const ref = resolveRefLine(args.line)
            const mode = str(args.mode)
            const project = getActiveProject()
            if (!project) throw new Error('当前没有活动工程')
            const timings = getTimings()
            let seconds: number | null
            if (mode === 'auto') {
                seconds = resolveRefLineSeconds(ref.id, getRefLines() as RefLineLike[], timings)
            } else if (mode === 'custom') {
                const raw = args.seconds
                seconds = typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 ? raw : null
            } else {
                throw new Error('mode 须为 auto 或 custom')
            }
            const next = timings.some((t) => t.refLineId === ref.id)
                ? timings.map((t) => (t.refLineId === ref.id ? { ...t, seconds } : t))
                : [...timings, { refLineId: ref.id, seconds }]
            await updateResultAnalysis({ ...project.analysis, timings: next })
            return { line: refLineKey(ref), mode, seconds, timings: next }
        }
        if (action === 'undo') {
            undo()
            await save()
            return { undone: true }
        }
        if (action === 'redo') {
            redo()
            await save()
            return { redone: true }
        }
        if (action === 'format') {
            formatTimeline()
            await save()
            return { formatted: true }
        }
        if (action === 'reflow') {
            const track = Number(args.track)
            if (!Number.isInteger(track) || track < 1 || track > 3) throw new Error('track 须为 1-3')
            reflowTrack(track - 1)
            await save()
            return { reflowed: track }
        }
        throw new Error('未知 action')
    }
})

// ── timeline_damage：伤害绑定与自定义倍率 ─────────────────────────────

defineTool('timeline_damage', {
    description:
        '读取或修改排轴上的伤害绑定与非直伤（timeline 阶段）。action=damage_list 列出每个已绑定伤害的倍率明细（按排轴顺序，行首编号仅用于阅读）；action=bindings 列出每个操作块/参考线绑定的直伤 hitKey 与非直伤条目（定位解绑/修改用）；action=char_skills 查询某角色可用命中名（character 必填；含角色技能、声骸技能、自定义直伤）；action=custom_hits 列出自定义倍率；action=add_custom_hit 新建自定义直伤（character, name, flatValue/pctValue 至少一个 >0, pctUnit, element, hits, damageTypes 至少 1 个）；action=update_custom_hit 按 character+hitName 修改（可改 newName/flatValue/pctValue/pctUnit/element/hits/damageTypes）；action=remove_custom_hit 删除；action=non_direct_options 获取可绑定的非直伤名称（谐度破坏/震谐响应/骇破响应/恒谐响应/各类效应/电磁爆发）；action=bind 把直伤命中列表 hits:[{character, hitName, hits?}] 整体绑定到 target（操作块或参考线短索引，targetType=block 默认/refLine）；action=bind_non_direct 把非直伤 entries:[{name, layers?, responders?}] 整体绑定到 target；action=unbind 解绑一条直伤（target, hit=hitKey）；action=update_hit 修改一条直伤的倍率/属性/段数（基础类型不可变，否则会改变条目 id）；action=clear_target 清空目标全部伤害绑定。**拉表前先把每条伤害绑定好，并将所有链所有阶的 buff 都绑定，不要因为当前条件不满足就不绑。**',
    parameters: {
        type: 'object',
        properties: {
            action: {
                type: 'string',
                enum: [
                    'damage_list',
                    'bindings',
                    'char_skills',
                    'custom_hits',
                    'add_custom_hit',
                    'update_custom_hit',
                    'remove_custom_hit',
                    'non_direct_options',
                    'bind',
                    'bind_non_direct',
                    'unbind',
                    'update_hit',
                    'clear_target'
                ],
                description: '操作类型（默认 damage_list）'
            },
            targetType: { type: 'string', enum: ['block', 'refLine'], description: '目标类型（默认 block）' },
            target: { type: 'string', description: '目标短索引（操作块或参考线）' },
            block: { type: 'string', description: 'target 的兼容别名' },
            character: { type: 'string', description: '角色名' },
            hitName: { type: 'string', description: '命中名 / 自定义倍率当前名称' },
            newName: { type: 'string', description: '自定义倍率新名称' },
            name: { type: 'string', description: '自定义倍率名 / 非直伤名' },
            flatValue: { type: 'number', description: '固定值' },
            pctValue: { type: 'number', description: '百分比数值' },
            pctUnit: { type: 'string', enum: [...PCT_UNITS], description: '百分比单位' },
            element: {
                type: 'string',
                enum: ['物理', '冷凝', '热熔', '导电', '气动', '衍射', '湮灭'],
                description: '伤害属性'
            },
            hits: {
                description: 'bind 时为直伤命中列表 [{character, hitName, hits?}]；update_hit 时为段数整数',
                type: ['array', 'number']
            },
            damageTypes: {
                type: 'array',
                items: { type: 'string' },
                description: '自定义倍率的伤害类型（至少 1 个）'
            },
            hit: { type: 'string', description: 'unbind/update_hit 的 hitKey（见 bindings）' },
            ratio: { type: 'string', description: 'update_hit 的新倍率串' },
            entries: {
                type: 'array',
                description: 'bind_non_direct 的非直伤条目列表',
                items: {
                    type: 'object',
                    properties: {
                        name: { type: 'string' },
                        layers: { type: 'number' },
                        responders: { type: 'array', items: { type: 'string' } }
                    },
                    required: ['name']
                }
            }
        }
    },
    handler: async (args) => {
        await tick()
        const action = str(args.action) || 'damage_list'
        const readOnly = ['damage_list', 'bindings', 'char_skills', 'custom_hits', 'non_direct_options'].includes(
            action
        )
        if (!readOnly) assertPhaseEditable('timeline')
        const save = async () => {
            await updateTimeline(getTimelineState())
        }
        if (action === 'damage_list') {
            return { ratios: renderDamageRatioList(getDamageList()) }
        }
        if (action === 'bindings') {
            const ops = opBlocksInOrder()
            const refs = refLinesInOrder()
            const lastTrack = getTRACKS().length - 1
            const bindings = getDamageBlocks()
                .filter((d) => d.trackIndex === lastTrack && (d.skillHits.length > 0 || d.nonDirectEntries.length > 0))
                .map((d) => {
                    const targetType = d.sourceType === 'ref' ? 'refLine' : 'block'
                    const key = shortKeyOf(d.sourceId)
                    const label =
                        d.sourceType === 'ref'
                            ? refs.find((r) => r.id === d.sourceId)?.name || '未命名参考线'
                            : ops.find((b) => b.id === d.sourceId)?.desc ||
                              ops.find((b) => b.id === d.sourceId)?.key ||
                              ''
                    const hitKeys = damageHitKeys(d.skillHits)
                    return {
                        targetType,
                        target: key,
                        targetId: d.sourceId,
                        label,
                        damageBlockId: d.id,
                        skillHits: d.skillHits.map((h, i) => ({
                            hitKey: hitKeys[i],
                            character: h.character,
                            skillType: h.skillType,
                            hitName: h.hitName,
                            ratio: h.ratio,
                            element: h.element,
                            hits: h.hits ?? 1
                        })),
                        nonDirectEntries: d.nonDirectEntries
                    }
                })
            return { bindings }
        }
        if (action === 'char_skills') {
            const character = str(args.character)
            if (!character) throw new Error('缺少 character')
            const groups = await getFullSkillGroups(character)
            const hits: Array<{ skillType: string; hitName: string; ratio: string; element: string }> = []
            for (const g of groups) {
                for (const h of g.hits) {
                    if (g.type === '自定义') {
                        const ch = getCustomSkillHits()[character]?.find((c) => c.id === h.name)
                        if (ch) hits.push({ skillType: g.type, hitName: ch.name, ratio: h.ratio, element: h.element })
                    } else {
                        hits.push({ skillType: g.type, hitName: h.name, ratio: h.ratio, element: h.element })
                    }
                }
            }
            if (hits.length === 0) throw new Error(`未找到角色「${character}」的技能数据`)
            return { character, hits }
        }
        if (action === 'custom_hits') {
            const wanted = str(args.character)
            if (wanted) assertTeamCharacter(wanted)
            const names = wanted ? [wanted] : teamCharacterNames()
            const all = getCustomSkillHits()
            return {
                characters: names.map((character) => ({
                    character,
                    hits: (all[character] ?? []).map(customHitView)
                }))
            }
        }
        if (action === 'add_custom_hit') {
            const character = str(args.character)
            assertTeamCharacter(character)
            const name = str(args.name)
            if (!name) throw new Error('缺少 name（自定义倍率名）')
            const existing = getCustomSkillHits()[character] ?? []
            if (existing.some((h) => h.name === name)) {
                throw new Error(`角色「${character}」已有同名自定义倍率「${name}」；改名或用 update_custom_hit`)
            }
            const flatValue = readNonNegative(args.flatValue, 'flatValue') ?? 0
            const pctValue = readNonNegative(args.pctValue, 'pctValue') ?? 0
            if (flatValue <= 0 && pctValue <= 0) throw new Error('flatValue 与 pctValue 至少一个须 >0')
            const hits = readHits(args.hits) ?? 1
            const hit: CustomHit = {
                id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                name,
                flatValue,
                pctValue,
                pctUnit: readPctUnit(args.pctUnit) ?? '攻击%',
                element: readElement(args.element) ?? '物理',
                damageTypes: readDamageTypes(args.damageTypes) ?? ['其它类型伤害'],
                hits
            }
            addCustomHit(character, hit)
            return { added: true, character, hit: customHitView(hit) }
        }
        if (action === 'update_custom_hit') {
            const character = str(args.character)
            assertTeamCharacter(character)
            const hitName = str(args.hitName)
            if (!hitName) throw new Error('缺少 hitName')
            const list = getCustomSkillHits()[character] ?? []
            const source = list.find((h) => h.name === hitName)
            if (!source) throw new Error(`角色「${character}」没有自定义倍率「${hitName}」`)
            const patch: Partial<Omit<CustomHit, 'id'>> = {}
            const newName = str(args.newName)
            if (newName && newName !== source.name) {
                if (list.some((h) => h.id !== source.id && h.name === newName)) {
                    throw new Error(`角色「${character}」已有同名自定义倍率「${newName}」`)
                }
                patch.name = newName
            }
            const flatValue = readNonNegative(args.flatValue, 'flatValue')
            if (flatValue !== undefined) patch.flatValue = flatValue
            const pctValue = readNonNegative(args.pctValue, 'pctValue')
            if (pctValue !== undefined) patch.pctValue = pctValue
            const pctUnit = readPctUnit(args.pctUnit)
            if (pctUnit !== undefined) patch.pctUnit = pctUnit
            const element = readElement(args.element)
            if (element !== undefined) patch.element = element
            const hits = readHits(args.hits)
            if (hits !== undefined) patch.hits = hits
            const damageTypes = readDamageTypes(args.damageTypes)
            if (damageTypes !== undefined) patch.damageTypes = damageTypes
            if (Object.keys(patch).length === 0) throw new Error('没有需要修改的字段')
            const finalFlat = patch.flatValue ?? source.flatValue
            const finalPct = patch.pctValue ?? source.pctValue
            if (finalFlat <= 0 && finalPct <= 0) throw new Error('修改后 flatValue 与 pctValue 至少一个须 >0')
            const updated = updateCustomHit(character, source.id, patch)
            if (!updated) throw new Error('修改失败：自定义倍率已不存在')
            return { updated: true, character, hit: customHitView(updated) }
        }
        if (action === 'remove_custom_hit') {
            const character = str(args.character)
            assertTeamCharacter(character)
            const hitName = str(args.hitName)
            if (!hitName) throw new Error('缺少 hitName')
            const list = getCustomSkillHits()[character] ?? []
            const source = list.find((h) => h.name === hitName)
            if (!source) throw new Error(`角色「${character}」没有自定义倍率「${hitName}」`)
            removeCustomHit(character, source.id)
            return { removed: true, character, hitName }
        }
        if (action === 'non_direct_options') {
            const options = NON_DIRECT_CONFIGS.map((c) => ({
                name: c.name,
                category: c.category,
                maxLayers: c.max,
                element: 'element' in c ? c.element : ''
            }))
            return { options: [...options, { name: '电磁爆发', category: '效应', maxLayers: 19, element: '导电' }] }
        }
        if (action === 'bind') {
            const target = resolveDamageTarget(args)
            const raw = Array.isArray(args.hits) ? args.hits : []
            if (raw.length === 0) throw new Error('缺少命中列表 hits')
            const skillHits: SkillHit[] = []
            for (const item of raw) {
                const o = (item ?? {}) as Record<string, unknown>
                const character = str(o.character)
                const hitName = str(o.hitName)
                if (!character || !hitName) throw new Error('character 与 hitName 不能为空')
                const groups = await getFullSkillGroups(character)
                let found: { skillType: string; ratio: string; element: string } | null = null
                for (const g of groups) {
                    let h: { name: string; ratio: string; element: string } | null = null
                    if (g.type === '自定义') {
                        const ch = getCustomSkillHits()[character]?.find((c) => c.name === hitName)
                        if (ch) h = g.hits.find((x) => x.name === ch.id) ?? null
                    } else {
                        h = g.hits.find((x) => x.name === hitName) ?? null
                    }
                    if (h) {
                        found = { skillType: g.type, ratio: h.ratio, element: h.element }
                        break
                    }
                }
                if (!found) {
                    const names = groups.flatMap((g) =>
                        g.type === '自定义'
                            ? g.hits.map(
                                  (h) => getCustomSkillHits()[character]?.find((c) => c.id === h.name)?.name ?? h.name
                              )
                            : g.hits.map((h) => h.name)
                    )
                    throw new Error(
                        `角色「${character}」无命中「${hitName}」（可用：${names.slice(0, 20).join('、')}）`
                    )
                }
                const entry: SkillHit = {
                    character,
                    skillType: found.skillType,
                    hitName,
                    ratio: found.ratio,
                    element: found.element
                }
                const count = Number(o.hits)
                if (Number.isInteger(count) && count > 1) entry.hits = count
                skillHits.push(entry)
            }
            setDamageBlockSkillHits(target.sourceId, skillHits, target.sourceType)
            await save()
            return {
                bound: skillHits.length,
                targetType: target.sourceType === 'ref' ? 'refLine' : 'block',
                target: target.key
            }
        }
        if (action === 'bind_non_direct') {
            const target = resolveDamageTarget(args)
            const raw = Array.isArray(args.entries) ? args.entries : []
            if (raw.length === 0) throw new Error('缺少非直伤条目 entries')
            const configMap = new Map<string, (typeof NON_DIRECT_CONFIGS)[number]>(
                NON_DIRECT_CONFIGS.map((c) => [c.name, c])
            )
            const entries: NonDirectEntry[] = []
            for (const item of raw) {
                const o = (item ?? {}) as Record<string, unknown>
                const name = str(o.name)
                if (name === '电磁爆发') {
                    const layers = Number(o.layers)
                    if (!Number.isInteger(layers) || layers < 1 || layers > 19)
                        throw new Error('电磁爆发 层数须为 1-19')
                    entries.push({ name, category: '效应', layers })
                    continue
                }
                const cfg = configMap.get(name)
                if (!cfg) {
                    const names = [...NON_DIRECT_CONFIGS.map((c) => c.name), '电磁爆发']
                    throw new Error(`未知非直伤：${name}（可用：${names.join('、')}）`)
                }
                const responders = Array.isArray(o.responders) ? o.responders.map((r) => str(r)).filter(Boolean) : []
                if (cfg.category === '处决') {
                    entries.push({
                        name,
                        category: '处决',
                        layers: 0,
                        responders: responders.length ? responders : undefined
                    })
                } else if (cfg.category === '响应') {
                    if (responders.length === 0) throw new Error(`${name} 需要 responders（触发角色名）`)
                    entries.push({ name, category: '响应', layers: 0, responders })
                } else {
                    const layers = Number(o.layers)
                    if (!Number.isInteger(layers) || layers < 1 || layers > cfg.max) {
                        throw new Error(`${name} 层数须为 1-${cfg.max}`)
                    }
                    entries.push({ name, category: '效应', layers })
                }
            }
            setDamageBlockNonDirectEntries(target.sourceId, entries, target.sourceType)
            await save()
            return {
                bound: entries.length,
                targetType: target.sourceType === 'ref' ? 'refLine' : 'block',
                target: target.key
            }
        }
        if (action === 'unbind') {
            const target = resolveDamageTarget(args)
            const dmg = findDamageBlock(target.sourceId)
            if (!dmg) throw new Error('该目标没有绑定任何伤害')
            const index = resolveDamageHitKey(dmg.skillHits, args.hit)
            const removed = dmg.skillHits[index]
            setDamageBlockSkillHits(
                target.sourceId,
                dmg.skillHits.filter((_, i) => i !== index),
                target.sourceType
            )
            await save()
            return {
                unbound: true,
                targetType: target.sourceType === 'ref' ? 'refLine' : 'block',
                target: target.key,
                removed
            }
        }
        if (action === 'update_hit') {
            const target = resolveDamageTarget(args)
            const dmg = findDamageBlock(target.sourceId)
            if (!dmg) throw new Error('该目标没有绑定任何伤害')
            const index = resolveDamageHitKey(dmg.skillHits, args.hit)
            const source = dmg.skillHits[index]
            const ratio = args.ratio === undefined ? source.ratio : str(args.ratio)
            if (!ratio) throw new Error('ratio 不能为空')
            const shape = (text: string): string =>
                parseValueString(text)
                    .map(
                        (c) =>
                            `${c.baseType}|${c.implicitSuffix ? 'implicit' : 'explicit'}|${c.flatValue !== undefined ? 'fixed' : 'pct'}`
                    )
                    .sort()
                    .join(',')
            if (shape(source.ratio) !== shape(ratio)) {
                throw new Error(
                    '新倍率的基础类型/固定值结构发生变化，会改变条目 id 并让 Buff 绑定失效；请先解绑后重新绑定'
                )
            }
            const next: SkillHit = {
                ...source,
                ratio,
                element: readElement(args.element) ?? source.element
            }
            const hits = readHits(args.hits)
            if (hits !== undefined) next.hits = hits
            const nextHits = dmg.skillHits.map((h, i) => (i === index ? next : h))
            setDamageBlockSkillHits(target.sourceId, nextHits, target.sourceType)
            await save()
            return {
                updated: true,
                targetType: target.sourceType === 'ref' ? 'refLine' : 'block',
                target: target.key,
                hit: damageHitKeys(nextHits)[index],
                hitData: next
            }
        }
        if (action === 'clear_target') {
            const target = resolveDamageTarget(args)
            removeDamageBySource(target.sourceId, 'all')
            await save()
            return { removed: true, targetType: target.sourceType === 'ref' ? 'refLine' : 'block', target: target.key }
        }
        throw new Error('未知 action')
    }
})
