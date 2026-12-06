// 排轴域工具（Phase 3）：轴摘要、增删块、按键/变奏设置、撤销重做、格式化、参考线、伤害倍率绑定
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
    buildDamageListFrom,
    getSkillCache,
    getTRACKS,
    loadCharSkills,
    loadEchoSkill,
    getTimelineState,
    canDelete
} from '$lib/project/timeline.store.svelte'
import { getCharElementMap } from '$lib/data/char-elements.svelte'
import { customHitRatio } from '$lib/timeline/custom-hit'
import { parseValueString } from '$lib/utils/parse-value-string'
import { DAMAGE_TYPES, ELEMENTS, PCT_UNITS } from '$lib/consts/game-terms'
import { updateTimeline, updateResultAnalysis, getActiveProject, getProjects } from '$lib/data/project.svelte'
import { BUTTON_KEY_ORDER, NON_DIRECT_CONFIGS } from '$lib/timeline/consts'
import { resolveRefLineSeconds, type RefLineLike } from '$lib/timeline/ref-line-timing'
import { buildTimelineDigestData, renderDamageRatioList, renderTimelineDigest } from '$lib/ai/phase-digest'
import { opBlockKey, opBlocksInOrder, refLineKey, refLinesInOrder, resolveOpBlock, resolveRefLine } from '$lib/ai/refs'
import { shortKeyOf } from '$lib/ai/short-key'
import { damageHitKeys, resolveDamageHitKey } from '$lib/ai/damage-hit-key'
import { BLOCK_W, parsePositionArgs } from '$lib/ai/timeline-position'
import type { CustomHit, DamageBlock, SkillHit, NonDirectEntry, OpBlock, RefLine } from '$lib/calc/timeline.types'

const str = (v: unknown): string => String(v ?? '').trim()

// 按键名规范化：id/中文/单字母 → 图标键（MouseLeft/SpaceBar/Q/E/R/F/T...）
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

// ── 自定义倍率（自定义直伤）的归一 / 展示 ──

const teamCharacterNames = (): string[] =>
    getTeam()
        .map((s) => s.character)
        .filter((n): n is string => typeof n === 'string' && n.length > 0)

const assertTeamCharacter = (name: string): void => {
    if (!name) throw new Error('缺少 character（角色名）')
    const names = teamCharacterNames()
    if (!names.includes(name)) {
        throw new Error(`角色「${name}」不在当前队伍中（可用：${names.join('、') || '无'}）`)
    }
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
    if (!(PCT_UNITS as readonly string[]).includes(unit)) {
        throw new Error(`pctUnit 须为 ${PCT_UNITS.join(' / ')}`)
    }
    return unit
}

const readElement = (value: unknown): string | undefined => {
    if (value === undefined || value === null || value === '') return undefined
    const element = str(value)
    if (!(ELEMENTS as readonly string[]).includes(element)) {
        throw new Error(`element 须为 ${ELEMENTS.join(' / ')}`)
    }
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

// 解析位置参数：{pos: 排轴坐标} 绝对位置，或 {anchor: 块短索引, side?: before/after, offset?: 坐标偏移} 相对块。
// 排轴统一用 pos 定位（像素坐标，与摘要里的 pos 同一坐标系、与秒数无关）；`{time: 秒}` 不受支持。
const resolvePosition = (position: Record<string, unknown>): number =>
    parsePositionArgs(position, {
        maxPos: getMaxPos(),
        blockWidth: BLOCK_W,
        anchorPos: (ref) => resolveOpBlock(ref).pos
    })

/** @desc 伤害绑定的目标：操作块或参考线（两者都有独立短索引） */
interface DamageTarget {
    sourceType: 'op' | 'ref'
    sourceId: string
    /** @desc 目标的稳定短索引（返回值与报错都用它，不用位置序号） */
    key: string
    typeLabel: string
    target: OpBlock | RefLine
}

const resolveDamageTarget = (args: Record<string, unknown>): DamageTarget => {
    const typeLabel = str(args.targetType) === 'refLine' ? '参考线' : '操作块'
    const ref = args.block ?? args.target
    if (typeLabel === '参考线') {
        const line = resolveRefLine(ref)
        return { sourceType: 'ref', sourceId: line.id, key: refLineKey(line), typeLabel, target: line }
    }
    const block = resolveOpBlock(ref)
    return { sourceType: 'op', sourceId: block.id, key: opBlockKey(block), typeLabel, target: block }
}

/** @desc 找到目标（操作块 / 参考线）上「伤害绑定轨」的伤害块 */
const findDamageBlock = (sourceId: string) =>
    getDamageBlocks().find((d) => d.sourceId === sourceId && d.trackIndex === getTRACKS().length - 1)

defineTool('get_timeline_summary', {
    description:
        '获取排轴：**按排轴顺序**列出所有操作块、参考线与已绑定的伤害。每行行首方括号里是 5 位**短索引**（如 `[块 xlm8n]`、`[线 jidwl]`），它是内部 id 的派生投影，**移动 / 删除都不会改变**，所有排轴写工具的 block / line 参数就填它；其后是轨道与角色、操作内容，其下缩进列出该块绑定的伤害命中（只给命中名，**不含倍率**——倍率用 get_timeline_damage_list 按需查）。参考线行尾可能带 `[边界·起点·不可移动]`（左边界锚点）或 `[边界·结束线·可左右移动]`（时间轴右边界）：两者都不可删除，起点不可移动；行首短索引的写法与普通参考线完全一致。排轴位置只是定位坐标，不代表秒数；参考线时间优先取数据分析配置的有效记点，没有有效记点时按“时间记点自动配置”规则从名称推导，并标为自动推导。**可跨工程只读**：传 projectId 读任意工程的持久化排轴且不切换当前工程（结构与绑定名；倍率明细用 get_timeline_damage_list 同样传 projectId 查）；省略则读活动工程。',
    parameters: {
        type: 'object',
        properties: {
            projectId: {
                type: 'string',
                description: '可选：读取指定工程（用 list_projects 获取），不切换当前工程；省略 = 当前活动工程'
            },
            format: {
                type: 'string',
                enum: ['text', 'json'],
                description:
                    '输出格式：text（默认，便于阅读）或 json（结构化 items，每项另带 shortKey 短索引与内部 id）'
            }
        }
    },
    handler: async (args) => {
        const projectId = str(args.projectId)
        const asJson = str(args.format) === 'json'
        const build = (
            data: { opBlocks: OpBlock[]; refLines: RefLine[]; damageBlocks: DamageBlock[] },
            trackLabels: string[],
            locked: boolean,
            timings?: readonly { refLineId: string; seconds: number | null }[]
        ) => {
            const input = {
                opBlocks: data.opBlocks,
                refLines: data.refLines,
                damageBlocks: data.damageBlocks,
                trackLabels,
                locked,
                timings
            }
            return {
                locked,
                ...(asJson
                    ? { items: buildTimelineDigestData(input).items }
                    : { timeline: renderTimelineDigest(input) })
            }
        }
        if (projectId) {
            // 跨工程**只读**：直接读持久化工程数据，不切活动工程，也不动全局排轴 store
            const project = getProjects().find((p) => p.id === projectId)
            if (!project) throw new Error(`未找到工程：${projectId}`)
            // 注意：跨工程读取直读持久化数据，**绕过** `timeline.store` 的读盘垫片（既有工程把名字存在
            // `time`、位置存成数字秒）。从未被激活过的工程里 `pos` / `name` 可能缺失 ——
            // 已确认可接受，不做修复：激活一次即会被归一化并落盘。
            const data = project.encounter.timeline.data ?? { opBlocks: [], refLines: [], damageBlocks: [] }
            return {
                projectId,
                projectName: project.name,
                ...build(
                    data,
                    project.team.map((s, i) => s.character ?? `轨${i + 1}`),
                    project.encounter.timeline.locked,
                    project.analysis?.timings
                )
            }
        }
        // 用户可能刚切工程：先等挂起的 store 重载完成，避免读到空排轴
        await tick()
        const team = getTeam()
        return build(
            { opBlocks: getOpBlocks(), refLines: getRefLines(), damageBlocks: getDamageBlocks() },
            team.map((s, i) => s?.character ?? `轨${i + 1}`),
            getLocked(),
            getTimings()
        )
    }
})

defineTool('get_timeline_damage_list', {
    description:
        '**按需**查询排轴里每个已绑定伤害的**倍率明细**（命中名、倍率、属性、系数类型；含效应/处决/响应的折算结果），按排轴顺序排列，每行一条（行首编号仅用于本清单，不能用于定位）。只想看排轴结构（哪些块、绑了什么）请用 get_timeline_summary —— 那里不含倍率，避免无谓的 token 开销。**可跨工程只读**：传 projectId 读任意工程且不切换当前工程。',
    parameters: {
        type: 'object',
        properties: {
            projectId: { type: 'string', description: '可选：工程 id；传了则只读该工程，不切换活动工程' },
            format: {
                type: 'string',
                enum: ['text', 'json'],
                description: '输出格式：text（默认）或 json（结构化 items，每项一处已绑定倍率）'
            }
        }
    },
    handler: async (args) => {
        const projectId = str(args.projectId)
        const asJson = str(args.format) === 'json'
        const wrap = (rows: ReturnType<typeof getDamageList>) =>
            asJson
                ? {
                      items: [...rows]
                          .sort((a, b) => a.pos - b.pos)
                          .map((r, i) => ({
                              no: i + 1,
                              character: r.character,
                              name: r.name,
                              value: r.value,
                              element: r.element,
                              baseType: r.baseType,
                              pos: r.pos
                          }))
                  }
                : { ratios: renderDamageRatioList(rows) }
        if (projectId) {
            const project = getProjects().find((p) => p.id === projectId)
            if (!project) throw new Error(`未找到工程：${projectId}`)
            // 跨工程可能包含活动工程没加载过的角色：先补齐技能缓存，响应倍率才解析得出来
            await Promise.all(
                project.team.map((s) => (s.character ? loadCharSkills(s.character) : Promise.resolve(null)))
            )
            // 同上：跨工程直读持久化数据，绕过读盘垫片；见 get_timeline_summary 里的说明。
            const timeline = project.encounter.timeline.data ?? { opBlocks: [], refLines: [], damageBlocks: [] }
            const rows = buildDamageListFrom({
                damageBlocks: timeline.damageBlocks,
                opBlocks: timeline.opBlocks,
                refLines: timeline.refLines,
                team: project.team,
                blockWidths: {},
                skillCache: getSkillCache(),
                elementOf: (name) => getCharElementMap()[name] ?? '',
                trackCount: getTRACKS().length
            })
            return { projectId, projectName: project.name, ...wrap(rows) }
        }
        return wrap(getDamageList())
    }
})

defineTool('add_op_block', {
    description:
        '在当前排轴指定轨道（1-3）追加一个操作块。新块排在现有操作块和普通参考线之后，空间不足时自动右移结束线。key 支持：普攻/重击/闪避/跳跃/共鸣技能/共鸣解放/声骸技能/谐度破坏，或 Q/E/R/F/T 等字母。desc 为描述文本（如“变奏入场”）。返回新块的**短索引**（后续操作用它定位，永不改变）。',
    parameters: {
        type: 'object',
        properties: {
            track: { type: 'number', description: '轨道 1-3' },
            key: {
                type: 'string',
                description: '按键名（普攻/重击/闪避/跳跃/共鸣技能/共鸣解放/声骸技能/谐度破坏 或 字母）'
            },
            desc: { type: 'string', description: '描述（可空）' }
        },
        required: ['track', 'key']
    },
    handler: async (args) => {
        const track = Number(args.track)
        const rawKey = str(args.key)
        if (!Number.isInteger(track) || track < 1 || track > 3) throw new Error('track 须为 1-3')
        const key = normalizeBlockKey(rawKey)
        if (!key)
            throw new Error(
                `无效按键名：${rawKey}（可用：普攻/重击/闪避/跳跃/共鸣技能/共鸣解放/声骸技能/谐度破坏 或 Q/E/R/F/T 等字母）`
            )
        const desc = str(args.desc)
        const id = appendOpBlock(track - 1, key, desc)
        if (!id) throw new Error('排轴已锁定或添加失败')
        await updateTimeline(getTimelineState())
        return { block: shortKeyOf(id), blockId: id, track, key, desc }
    }
})

defineTool('get_char_skills', {
    description:
        '获取指定角色可绑定的伤害命中列表（技能类型、命中名、倍率、元素），含：角色技能、装备声骸技能、用户自定义直伤（技能类型分别为声骸技能/自定义）。用于把伤害倍率绑定到操作块。**可跨工程只读**：传 projectId 时，声骸技能与自定义倍率按该工程队伍/数据读取，不切换活动工程。',
    parameters: {
        type: 'object',
        properties: {
            character: { type: 'string', description: '角色名' },
            projectId: { type: 'string', description: '可选：工程 id；传了则只读该工程，不切换活动工程' }
        },
        required: ['character']
    },
    handler: async (args) => {
        const character = str(args.character)
        if (!character) throw new Error('缺少角色名')
        const projectId = str(args.projectId)
        if (projectId) {
            const project = getProjects().find((p) => p.id === projectId)
            if (!project) throw new Error(`未找到工程：${projectId}`)
            const groups = [...(await loadCharSkills(character))]
            const echoName = project.team.find((s) => s.character === character)?.echoes?.[0]?.name
            if (echoName) {
                const cached = await loadEchoSkill(echoName)
                if (cached?.values?.length) {
                    groups.push({
                        type: '声骸技能',
                        hits: cached.values.map(([n, v, e]) => ({ name: n, ratio: v, element: e }))
                    })
                }
            }
            const hits = groups.flatMap((g) =>
                g.hits.map((h) => ({ skillType: g.type, hitName: h.name, ratio: h.ratio, element: h.element }))
            )
            for (const ch of project.customSkillHits?.[character] ?? []) {
                // 与活动工程 getFullSkillGroups 的口径一致：ratio 不含 `*段数`，段数由 bind 时的 hits 表达
                hits.push({
                    skillType: '自定义',
                    hitName: ch.name,
                    ratio: customHitRatio({ ...ch, hits: 1 }),
                    element: ch.element
                })
            }
            if (hits.length === 0) throw new Error(`工程「${project.name}」的角色「${character}」没有技能数据`)
            return { projectId, projectName: project.name, hits }
        }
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
        return hits
    }
})

defineTool('list_custom_hits', {
    description:
        '列出自定义倍率（自定义直伤）：按角色返回名称、固定值、百分比、单位、属性、段数与渲染后的倍率串。character 省略时列出当前队伍全部角色。创建 / 修改后用 get_char_skills 也能看到它们并绑定到操作块。',
    parameters: {
        type: 'object',
        properties: {
            character: { type: 'string', description: '可选：只列该角色的自定义倍率' },
            projectId: { type: 'string', description: '可选：工程 id；传了则只读该工程，不切换活动工程' }
        }
    },
    handler: (args) => {
        const wanted = str(args.character)
        const projectId = str(args.projectId)
        if (projectId) {
            const project = getProjects().find((p) => p.id === projectId)
            if (!project) throw new Error(`未找到工程：${projectId}`)
            const teamNames = project.team
                .map((s) => s.character)
                .filter((n): n is string => typeof n === 'string' && n.length > 0)
            if (wanted && !teamNames.includes(wanted)) {
                throw new Error(
                    `角色「${wanted}」不在工程「${project.name}」的队伍中（可用：${teamNames.join('、') || '无'}）`
                )
            }
            const names = wanted ? [wanted] : teamNames
            const all = project.customSkillHits ?? {}
            return {
                projectId,
                projectName: project.name,
                characters: names.map((character) => ({
                    character,
                    hits: (all[character] ?? []).map(customHitView)
                })),
                hint: '自定义倍率的增删改仍作用于当前活动工程；要写该工程请先 set_active_project'
            }
        }
        if (wanted) assertTeamCharacter(wanted)
        const names = wanted ? [wanted] : teamCharacterNames()
        const all = getCustomSkillHits()
        return {
            characters: names.map((character) => ({
                character,
                hits: (all[character] ?? []).map(customHitView)
            })),
            hint: '用 add_custom_hit 新建、update_custom_hit 修改、remove_custom_hit 删除；绑定到操作块时把 name 作为 hitName'
        }
    }
})

defineTool('add_custom_hit', {
    description:
        '为当前队伍中的角色创建一条**自定义倍率**（自定义直伤）。固定值与百分比至少填一个（>0）；pctUnit 为 攻击% / 生命% / 防御% / 偏谐系数 / 效应系数；element 为 物理/冷凝/热熔/导电/气动/衍射/湮灭。创建后可用 get_char_skills 看到它，再用 bind_damage_to_block 绑定到操作块。',
    parameters: {
        type: 'object',
        properties: {
            character: { type: 'string', description: '角色名（须在当前队伍中）' },
            name: { type: 'string', description: '倍率名（同角色内唯一，例如「自定义重击」）' },
            flatValue: { type: 'number', description: '固定值（默认 0；与 pctValue 至少一个 >0）' },
            pctValue: { type: 'number', description: '百分比数值（默认 0；与 flatValue 至少一个 >0）' },
            pctUnit: {
                type: 'string',
                enum: [...PCT_UNITS],
                description: '百分比单位（默认 攻击%）'
            },
            element: {
                type: 'string',
                enum: ['物理', '冷凝', '热熔', '导电', '气动', '衍射', '湮灭'],
                description: '伤害属性（默认 物理）'
            },
            hits: { type: 'number', description: '段数（默认 1，整数 1-999）' },
            damageTypes: {
                type: 'array',
                items: { type: 'string' },
                description: '伤害类型（至少 1 个；取值同 DAMAGE_TYPES）'
            }
        },
        required: ['character', 'name', 'damageTypes']
    },
    handler: (args) => {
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
})

defineTool('update_custom_hit', {
    description:
        '修改一条自定义倍率（按角色 + 当前倍率名定位）。可改 newName（改名，仍须同角色内唯一）、flatValue、pctValue、pctUnit、element、hits；未提供的字段保持原值。修改后至少仍保留一个 >0 的固定值 / 百分比。',
    dangerous: true,
    parameters: {
        type: 'object',
        properties: {
            character: { type: 'string', description: '角色名（须在当前队伍中）' },
            hitName: { type: 'string', description: '要修改的自定义倍率当前名称' },
            newName: { type: 'string', description: '可选：改成的新名称' },
            flatValue: { type: 'number', description: '新的固定值' },
            pctValue: { type: 'number', description: '新的百分比数值' },
            pctUnit: {
                type: 'string',
                enum: [...PCT_UNITS],
                description: '新的百分比单位'
            },
            element: {
                type: 'string',
                enum: ['物理', '冷凝', '热熔', '导电', '气动', '衍射', '湮灭'],
                description: '新的伤害属性'
            },
            hits: { type: 'number', description: '新的段数（整数 1-999）' },
            damageTypes: {
                type: 'array',
                items: { type: 'string' },
                description: '新的伤害类型（至少 1 个）'
            }
        },
        required: ['character', 'hitName']
    },
    handler: (args) => {
        const character = str(args.character)
        assertTeamCharacter(character)
        const hitName = str(args.hitName)
        if (!hitName) throw new Error('缺少 hitName')
        const list = getCustomSkillHits()[character] ?? []
        const source = list.find((h) => h.name === hitName)
        if (!source) {
            throw new Error(`角色「${character}」没有自定义倍率「${hitName}」（可先用 list_custom_hits 查看）`)
        }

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
})

defineTool('remove_custom_hit', {
    description:
        '删除一条自定义倍率（按角色 + 倍率名定位）。已经绑定到操作块的同名命中不会自动解除绑定，删除前请确认该倍率的绑定与用途均已处理。',
    dangerous: true,
    parameters: {
        type: 'object',
        properties: {
            character: { type: 'string', description: '角色名（须在当前队伍中）' },
            hitName: { type: 'string', description: '要删除的自定义倍率名' }
        },
        required: ['character', 'hitName']
    },
    handler: (args) => {
        const character = str(args.character)
        assertTeamCharacter(character)
        const hitName = str(args.hitName)
        if (!hitName) throw new Error('缺少 hitName')
        const list = getCustomSkillHits()[character] ?? []
        const source = list.find((h) => h.name === hitName)
        if (!source) {
            throw new Error(`角色「${character}」没有自定义倍率「${hitName}」（可先用 list_custom_hits 查看）`)
        }
        removeCustomHit(character, source.id)
        return { removed: true, character, hitName }
    }
})

defineTool('bind_damage_to_block', {
    description:
        '把伤害倍率绑定到指定**操作块或参考线**（targetType 选择）：hits 为 [{character, hitName, hits?}]，hitName 用 get_char_skills 查询到的命中名（含角色技能、声骸技能、自定义直伤）；hits 为该命中次数（默认 1）。整体覆盖该目标原有的直伤命中；可一次绑定多条。参考线编号与操作块编号各自从 1 开始，见 get_timeline_summary。',
    parameters: {
        type: 'object',
        properties: {
            targetType: {
                type: 'string',
                enum: ['block', 'refLine'],
                description: '目标类型：block=操作块（默认）/ refLine=参考线'
            },
            block: {
                type: 'string',
                description: '目标**短索引**（5 位 token，targetType=block 时取操作块、refLine 时取参考线）'
            },
            hits: {
                type: 'array',
                description: '要绑定到该操作块的伤害条目列表',
                items: {
                    type: 'object',
                    properties: {
                        character: { type: 'string', description: '伤害来源角色名' },
                        hitName: { type: 'string', description: '倍率名（用 get_skill_options 查询）' },
                        hits: { type: 'number', description: '段数（默认 1）' }
                    },
                    required: ['character', 'hitName']
                }
            }
        },
        required: ['block', 'hits']
    },
    handler: async (args) => {
        const target = resolveDamageTarget(args)
        const raw = Array.isArray(args.hits) ? args.hits : []
        if (raw.length === 0) throw new Error('缺少命中列表')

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
                throw new Error(`角色「${character}」无命中「${hitName}」（可用：${names.slice(0, 20).join('、')}）`)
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
        await updateTimeline(getTimelineState())
        return {
            bound: skillHits.length,
            targetType: target.sourceType === 'ref' ? 'refLine' : 'block',
            target: target.key
        }
    }
})

defineTool('get_damage_bindings', {
    description:
        '列出当前排轴上每个**操作块 / 参考线**绑定的伤害：targetType、目标短索引、目标内部 id、伤害块 id、直伤命中（每条的 hitKey、角色、技能类型、命中名、倍率、属性、段数）与非直伤条目。用于定位要解绑/修改的具体一条命中；hitKey 由命中身份派生，其它命中增删、或改倍率/属性/段数之后都**不变**。',
    parameters: { type: 'object', properties: {} },
    handler: () => {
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
                        : ops.find((b) => b.id === d.sourceId)?.desc || ops.find((b) => b.id === d.sourceId)?.key || ''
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
        return {
            bindings,
            hint: '解绑单条直伤用 unbind_damage_hit；清空某个目标的全部伤害用 remove_damage_from_target'
        }
    }
})

defineTool('unbind_damage_hit', {
    description:
        '从指定操作块 / 参考线解绑**一条**直伤命中（保留该目标上的其它伤害）。先用 get_damage_bindings 查该条命中的 hitKey。',
    dangerous: true,
    parameters: {
        type: 'object',
        properties: {
            targetType: { type: 'string', enum: ['block', 'refLine'], description: '目标类型（默认 block）' },
            block: { type: 'string', description: '目标短索引（操作块或参考线，取值见 get_timeline_summary）' },
            hit: { type: 'string', description: '该条命中的 hitKey（见 get_damage_bindings）' }
        },
        required: ['block', 'hit']
    },
    handler: async (args) => {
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
        await updateTimeline(getTimelineState())
        return {
            unbound: true,
            targetType: target.sourceType === 'ref' ? 'refLine' : 'block',
            target: target.key,
            hit: damageHitKeys(dmg.skillHits)[index],
            removed
        }
    }
})

defineTool('update_damage_hit', {
    description:
        '修改某个操作块/参考线上**已有的一条直伤命中**的倍率、属性或段数（用 get_damage_bindings 查 hitKey）。倍率的基础类型必须保持不变（只改数值/段数），否则会改变底层条目 id 并让 Buff 绑定失效 —— 这种情况会明确拒绝；改名请用 rename_damage_entry。hitKey 不含倍率/属性/段数，所以改完仍可用同一个 hitKey 再次操作。',
    dangerous: true,
    parameters: {
        type: 'object',
        properties: {
            targetType: { type: 'string', enum: ['block', 'refLine'], description: '目标类型（默认 block）' },
            block: { type: 'string', description: '目标短索引（操作块或参考线，取值见 get_timeline_summary）' },
            hit: { type: 'string', description: '该条命中的 hitKey（见 get_damage_bindings）' },
            ratio: {
                type: 'string',
                description: '新的倍率串（如 "120%" / "80%攻击+20%生命"）；基础类型须与该命中的基础类型一致'
            },
            element: {
                type: 'string',
                enum: ['物理', '冷凝', '热熔', '导电', '气动', '衍射', '湮灭'],
                description: '新的伤害属性'
            },
            hits: { type: 'number', description: '新的段数（整数 1-999）' }
        },
        required: ['block', 'hit']
    },
    handler: async (args) => {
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
            throw new Error('新倍率的基础类型/固定值结构发生变化，会改变条目 id 并让 Buff 绑定失效；请先解绑后重新绑定')
        }
        const next: SkillHit = {
            ...source,
            ratio,
            element: readElement(args.element) ?? source.element
        }
        const hits = readHits(args.hits)
        if (hits !== undefined) next.hits = hits
        setDamageBlockSkillHits(
            target.sourceId,
            dmg.skillHits.map((h, i) => (i === index ? next : h)),
            target.sourceType
        )
        await updateTimeline(getTimelineState())
        return {
            updated: true,
            targetType: target.sourceType === 'ref' ? 'refLine' : 'block',
            target: target.key,
            hit: damageHitKeys(dmg.skillHits.map((h, i) => (i === index ? next : h)))[index],
            hitData: next
        }
    }
})

defineTool('remove_damage_from_target', {
    description:
        '清空指定操作块 / 参考线上的**全部伤害绑定**（直伤 + 非直伤），但保留操作块 / 参考线本身。等价于「删除该目标的伤害条目」。',
    dangerous: true,
    parameters: {
        type: 'object',
        properties: {
            targetType: { type: 'string', enum: ['block', 'refLine'], description: '目标类型（默认 block）' },
            block: { type: 'string', description: '目标短索引（操作块或参考线，取值见 get_timeline_summary）' }
        },
        required: ['block']
    },
    handler: async (args) => {
        const target = resolveDamageTarget(args)
        removeDamageBySource(target.sourceId, 'all')
        await updateTimeline(getTimelineState())
        return { removed: true, targetType: target.sourceType === 'ref' ? 'refLine' : 'block', target: target.key }
    }
})

defineTool('remove_op_block', {
    description: '删除指定操作块（按**短索引**）。其它块的短索引不受影响（由内部 id 派生，永不改变），无需重读摘要。',
    dangerous: true,
    parameters: {
        type: 'object',
        properties: {
            block: { type: 'string', description: '操作块短索引（见 get_timeline_summary 的「[块 xxxx]」）' }
        },
        required: ['block']
    },
    handler: async (args) => {
        const block = resolveOpBlock(args.block)
        removeBlock(block.id)
        await updateTimeline(getTimelineState())
        return { removed: true, key: block.key }
    }
})

defineTool('set_block_key', {
    description:
        '修改指定操作块的按键（按**短索引**）。key 可用：普攻/重击/闪避/跳跃/共鸣技能/共鸣解放/声骸技能/谐度破坏 或字母。',
    parameters: {
        type: 'object',
        properties: {
            block: { type: 'string', description: '操作块短索引' },
            key: { type: 'string', description: '新按键名' }
        },
        required: ['block', 'key']
    },
    handler: async (args) => {
        const block = resolveOpBlock(args.block)
        const key = str(args.key)
        if (!key) throw new Error('缺少 key')
        setBlockKey(block.id, key)
        await updateTimeline(getTimelineState())
        return { updated: true, key }
    }
})

defineTool('set_block_special', {
    description: '设置指定操作块的变奏标记（按**短索引**）：intro=变奏入场、switchback=切回、none=取消。',
    parameters: {
        type: 'object',
        properties: {
            block: { type: 'string', description: '操作块短索引' },
            kind: {
                type: 'string',
                enum: ['none', 'intro', 'switchback'],
                description: '特殊标记：none=无，intro=变奏（入场），switchback=切回'
            }
        },
        required: ['block', 'kind']
    },
    handler: async (args) => {
        const block = resolveOpBlock(args.block)
        const kind = str(args.kind) as 'none' | 'intro' | 'switchback'
        if (!['none', 'intro', 'switchback'].includes(kind)) throw new Error(`无效标记：${kind}`)
        setBlockSpecial(block.id, kind)
        await updateTimeline(getTimelineState())
        return { block: args.block, kind }
    }
})

defineTool('undo_timeline', {
    description: '撤销上一次排轴操作。',
    parameters: { type: 'object', properties: {} },
    handler: async () => {
        undo()
        await updateTimeline(getTimelineState())
        return { undone: true }
    }
})

defineTool('redo_timeline', {
    description: '重做上一次撤销的排轴操作。',
    parameters: { type: 'object', properties: {} },
    handler: async () => {
        redo()
        await updateTimeline(getTimelineState())
        return { redone: true }
    }
})

defineTool('format_timeline', {
    description: '自动格式化排轴：各操作块右边界对齐下一个块（可跨角色）的左边界，参考线跟随其左右块。',
    dangerous: true,
    parameters: { type: 'object', properties: {} },
    handler: async () => {
        formatTimeline()
        await updateTimeline(getTimelineState())
        return { formatted: true }
    }
})

defineTool('reflow_track', {
    description: '重新排布指定轨道（1-3）的操作块，消除重叠。',
    parameters: {
        type: 'object',
        properties: { track: { type: 'number', description: '要重排的轨道（1-3）' } },
        required: ['track']
    },
    handler: async (args) => {
        const track = Number(args.track)
        if (!Number.isInteger(track) || track < 1 || track > 3) throw new Error('track 须为 1-3')
        reflowTrack(track - 1)
        await updateTimeline(getTimelineState())
        return { reflowed: track }
    }
})

defineTool('move_op_block', {
    description:
        '把已有操作块移动到指定位置（按**短索引**）：position 为 {pos: 排轴坐标}（取值见 get_timeline_summary 的 format=json 输出 items[].pos，0 至当前结束线）或 {anchor: 块短索引, side: before/after（默认 after）, offset?: 坐标偏移}（相对某块）。排轴位置只是定位坐标，与秒数无关。移动后自动消除同轨道重叠。',
    parameters: {
        type: 'object',
        properties: {
            block: { type: 'string', description: '要移动的操作块短索引' },
            position: {
                type: 'object',
                description:
                    '把操作块移动到哪个位置：{pos: 排轴坐标}（绝对位置，0 至当前结束线）或 {anchor: 块短索引, side, offset}（相对某块）',
                properties: {
                    pos: { type: 'number', description: '排轴坐标（与摘要里的 pos 同坐标系，0 至当前结束线）' },
                    anchor: { type: 'number', description: '目标操作块短索引（相对它移动）' },
                    side: { type: 'string', enum: ['before', 'after'] },
                    offset: { type: 'number', description: '相对偏移（坐标，默认 0）' }
                }
            }
        },
        required: ['block', 'position']
    },
    handler: async (args) => {
        const block = resolveOpBlock(args.block)
        const raw = (args.position ?? {}) as Record<string, unknown>
        const pos = resolvePosition(raw)
        const set = setOpBlockPos(block.id, pos)
        if (set === null) throw new Error('设置位置失败（排轴已锁定或块不存在）')
        reflowTrack(block.trackIndex)
        await updateTimeline(getTimelineState())
        return { moved: true, track: block.trackIndex + 1, pos: set }
    }
})

defineTool('move_ref_line', {
    description:
        '把已有参考线移动到指定位置（按**短索引**）：position 为 {pos: 排轴坐标}（取值见 get_timeline_summary 的 format=json 输出 items[].pos，0 至当前结束线）或 {anchor: 块短索引, side: before/after, offset?: 坐标偏移}（相对某块）。排轴位置只是定位坐标，与秒数无关。**结束线（right）可以左右移动**，它就是时间轴右边界、右移无上限；左边界起点（left）不可移动；与相邻参考线保持最小间距，过近会报错。',
    parameters: {
        type: 'object',
        properties: {
            line: { type: 'string', description: '参考线短索引（见 get_timeline_summary 的「[线 xxxx]」）' },
            position: {
                type: 'object',
                description:
                    '把参考线移动到哪个位置：{pos: 排轴坐标}（绝对位置，0 至当前结束线）或 {anchor: 块短索引, side, offset}（相对某块）',
                properties: {
                    pos: { type: 'number', description: '排轴坐标（与摘要里的 pos 同坐标系，0 至当前结束线）' },
                    anchor: { type: 'number', description: '目标操作块短索引（相对它移动）' },
                    side: { type: 'string', enum: ['before', 'after'] },
                    offset: { type: 'number', description: '相对偏移（坐标，默认 0）' }
                }
            }
        },
        required: ['line', 'position']
    },
    handler: async (args) => {
        const ref = resolveRefLine(args.line)
        if (ref.id === 'left') {
            throw new Error('参考线「起点」是排轴左边界锚点（position 0），不可移动')
        }
        const raw = (args.position ?? {}) as Record<string, unknown>
        const pos = resolvePosition(raw)
        const set = setRefLinePos(ref.id, pos)
        if (set === null) throw new Error('目标位置与相邻参考线间距不足或超出范围')
        await updateTimeline(getTimelineState())
        return { moved: true, line: refLineKey(ref), lineId: ref.id, pos: set }
    }
})

defineTool('add_ref_line', {
    description:
        '在现有操作块和普通参考线之后追加参考线，用于标记时间节点（如启动轴/循环轴）。新线会与相邻参考线保持最小间距，空间不足时自动右移结束线。返回新参考线的**短索引**（后续操作用它定位，永不改变）。',
    parameters: { type: 'object', properties: {} },
    handler: async () => {
        const id = appendRefLine()
        if (!id) throw new Error('排轴已锁定或添加失败')
        await updateTimeline(getTimelineState())
        return { added: true, line: shortKeyOf(id), lineId: id }
    }
})

defineTool('remove_ref_line', {
    description:
        '删除指定参考线（按**短索引**）。左/右边界锚点（起点与结束线）不可删除，会明确报错。其它参考线的短索引不受影响（由内部 id 派生，永不改变），无需重读摘要。',
    dangerous: true,
    parameters: {
        type: 'object',
        properties: { line: { type: 'string', description: '参考线短索引' } },
        required: ['line']
    },
    handler: async (args) => {
        const ref = resolveRefLine(args.line)
        if (!canDelete(ref.id)) {
            throw new Error(
                `参考线「${ref.name || ref.id}」是排轴${ref.id === 'left' ? '起点' : '结束线'}锚点，不可删除`
            )
        }
        removeLine(ref.id)
        await updateTimeline(getTimelineState())
        return { removed: true, line: refLineKey(ref), lineId: ref.id, name: ref.name || '未命名' }
    }
})

defineTool('get_non_direct_options', {
    description:
        '获取可绑定到操作块的非直伤选项：谐度破坏（处决，可带触发角色）、震谐响应/骇破响应/恒谐响应（偏谐响应，必须带触发角色）、各类效应（层数 1-上限、元素），以及电磁爆发（须先绑电磁效应）。',
    parameters: { type: 'object', properties: {} },
    handler: () => {
        const options = NON_DIRECT_CONFIGS.map((c) => ({
            name: c.name,
            category: c.category,
            maxLayers: c.max,
            element: 'element' in c ? c.element : ''
        }))
        return {
            options: [...options, { name: '电磁爆发', category: '效应', maxLayers: 19, element: '导电' }]
        }
    }
})

defineTool('bind_non_direct_to_block', {
    description:
        '把非直伤绑定到指定**操作块或参考线**（可覆盖原有绑定）：entries 为 [{name, layers?, responders?}]，名称用 get_non_direct_options 获取。谐度破坏/震谐响应/骇破响应/恒谐响应 可带 responders（触发角色名数组，响应必须有）；效应必须带 layers（1-上限）。',
    parameters: {
        type: 'object',
        properties: {
            targetType: {
                type: 'string',
                enum: ['block', 'refLine'],
                description: '目标类型：block=操作块（默认）/ refLine=参考线'
            },
            block: { type: 'string', description: '目标短索引（操作块或参考线，取值见 get_timeline_summary）' },
            entries: {
                type: 'array',
                description: '非直伤条目列表（整体覆盖该块）：处决/响应/效应',
                items: {
                    type: 'object',
                    properties: {
                        name: { type: 'string', description: '条目名（用 get_non_direct_options 查询）' },
                        layers: { type: 'number', description: '层数（效应类用，默认 1）' },
                        responders: { type: 'array', items: { type: 'string' }, description: '响应者角色名列表' }
                    },
                    required: ['name']
                }
            }
        },
        required: ['block', 'entries']
    },
    handler: async (args) => {
        const target = resolveDamageTarget(args)
        const raw = Array.isArray(args.entries) ? args.entries : []
        if (raw.length === 0) throw new Error('缺少非直伤条目')
        const configMap = new Map<string, (typeof NON_DIRECT_CONFIGS)[number]>(
            NON_DIRECT_CONFIGS.map((c) => [c.name, c])
        )
        const entries: NonDirectEntry[] = []
        for (const item of raw) {
            const o = (item ?? {}) as Record<string, unknown>
            const name = str(o.name)
            if (name === '电磁爆发') {
                const layers = Number(o.layers)
                if (!Number.isInteger(layers) || layers < 1 || layers > 19) throw new Error('电磁爆发 层数须为 1-19')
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
                if (!Number.isInteger(layers) || layers < 1 || layers > cfg.max)
                    throw new Error(`${name} 层数须为 1-${cfg.max}`)
                entries.push({ name, category: '效应', layers })
            }
        }
        setDamageBlockNonDirectEntries(target.sourceId, entries, target.sourceType)
        await updateTimeline(getTimelineState())
        return {
            bound: entries.length,
            targetType: target.sourceType === 'ref' ? 'refLine' : 'block',
            target: target.key
        }
    }
})

// ── 时间参考线记点（结果分析用，timings 持久在 project.analysis）──

/** @desc 取当前工程的 timings（analysis.timings，缺省为空数组） */
const getTimings = (): { refLineId: string; seconds: number | null }[] => {
    const p = getActiveProject()
    return p?.analysis?.timings ? JSON.parse(JSON.stringify(p.analysis.timings)) : []
}

defineTool('get_ref_line_timings', {
    description:
        '查询时间参考线记点状态：哪些参考线已启用为时间记点、各自的秒数（null=未填写/未解析，不参与 DPS 分段）。秒数来源：自动推导（从参考线命名解析）或自定义覆盖。结果按参考线在时间轴上的位置排序，并给出**短索引**与内部 id。**可跨工程只读**：传 projectId 读任意工程且不切换当前工程。',
    parameters: {
        type: 'object',
        properties: {
            projectId: { type: 'string', description: '可选：工程 id；传了则只读该工程，不切换活动工程' }
        }
    },
    handler: (args) => {
        const projectId = str(args.projectId)
        const project = projectId ? getProjects().find((p) => p.id === projectId) : null
        if (projectId && !project) throw new Error(`未找到工程：${projectId}`)
        const timings = project ? (project.analysis?.timings ?? []) : getTimings()
        // 跨工程直读持久化数据，绕过读盘垫片（同 get_timeline_summary 的说明）；这里只用 id 派生短索引，
        // 不依赖 pos 是否存在。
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
        return {
            ...(projectId ? { projectId, projectName: project!.name } : {}),
            timings: rows,
            totalEnabled: rows.length,
            validCount: rows.filter((r) => r.seconds !== null).length,
            hint: 'seconds=null 表示「未填写」（名称无时间片段）；用 enable_ref_line_timing 启用、disable_ref_line_timing 禁用、set_ref_line_timing_seconds 设自定义秒数；参数里的 line 就是这里的短索引。'
        }
    }
})

defineTool('enable_ref_line_timing', {
    description:
        '启用某条参考线作为时间记点（按**短索引**）。启用时秒数自动推导：按参考线命名解析时间片段（如 "1m30s"→90、"起手"→null 未解析）；结束线（最后一条）默认 120s。若该参考线已启用则幂等返回当前状态。',
    parameters: {
        type: 'object',
        properties: {
            line: { type: 'string', description: '参考线短索引（见 get_timeline_summary 的「[线 xxxx]」）' }
        },
        required: ['line']
    },
    handler: async (args) => {
        const ref = resolveRefLine(args.line)
        const id = ref.id
        const refLines = getRefLines()
        const project = getActiveProject()
        if (!project) throw new Error('当前没有活动工程')
        const timings = getTimings()
        if (timings.some((t) => t.refLineId === id)) {
            return { line: refLineKey(ref), alreadyEnabled: true, timings }
        }
        const seconds = resolveRefLineSeconds(id, refLines as RefLineLike[], timings)
        const next = [...timings, { refLineId: id, seconds }]
        await updateResultAnalysis({
            ...project.analysis,
            timings: next
        })
        return {
            line: refLineKey(ref),
            name: ref.name || '未命名',
            enabled: true,
            seconds,
            status: seconds === null ? '未填写（名称无时间片段，需手动设秒数）' : '自动推导',
            timings: next
        }
    }
})

defineTool('disable_ref_line_timing', {
    description:
        '禁用某条参考线的时间记点（按**短索引**，从 timings 移除，并从 DPS 分段中排除）。若该参考线未启用则幂等返回。',
    parameters: {
        type: 'object',
        properties: { line: { type: 'string', description: '参考线短索引' } },
        required: ['line']
    },
    handler: async (args) => {
        const ref = resolveRefLine(args.line)
        const id = ref.id
        const project = getActiveProject()
        if (!project) throw new Error('当前没有活动工程')
        const timings = getTimings()
        if (!timings.some((t) => t.refLineId === id)) {
            return { line: refLineKey(ref), alreadyDisabled: true, timings }
        }
        const next = timings.filter((t) => t.refLineId !== id)
        await updateResultAnalysis({
            ...project.analysis,
            timings: next
        })
        return { line: refLineKey(ref), disabled: true, timings: next }
    }
})

defineTool('set_ref_line_timing_seconds', {
    description:
        '设置已启用记点的秒数（按**短索引**）。mode=auto：按参考线命名自动推导（清空自定义覆盖，回到自动解析值；命名无时间片段则秒数为 null「未填写」）；mode=custom：手动填秒数（须 ≥ 0，负数/空串视为清除→null「未填写」）。若该参考线尚未启用，会先自动启用再设秒数。',
    parameters: {
        type: 'object',
        properties: {
            line: { type: 'string', description: '参考线短索引' },
            mode: {
                type: 'string',
                enum: ['auto', 'custom'],
                description: 'auto=自动推导（从命名解析），custom=自定义秒数'
            },
            seconds: { type: 'number', description: '秒数（mode=custom 时必填，≥0；留空/负数→清除为 null 未填写）' }
        },
        required: ['line', 'mode']
    },
    handler: async (args) => {
        const ref = resolveRefLine(args.line)
        const id = ref.id
        const mode = str(args.mode)
        const refLines = getRefLines()
        const project = getActiveProject()
        if (!project) throw new Error('当前没有活动工程')
        const timings = getTimings()

        let seconds: number | null
        if (mode === 'auto') {
            seconds = resolveRefLineSeconds(id, refLines as RefLineLike[], timings)
        } else if (mode === 'custom') {
            const raw = args.seconds
            if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0) {
                seconds = null
            } else {
                seconds = raw
            }
        } else {
            throw new Error('mode 须为 auto/custom')
        }

        // 若未启用 → 先加入；已启用 → 覆盖秒数
        const next = timings.some((t) => t.refLineId === id)
            ? timings.map((t) => (t.refLineId === id ? { ...t, seconds } : t))
            : [...timings, { refLineId: id, seconds }]
        await updateResultAnalysis({
            ...project.analysis,
            timings: next
        })
        return {
            line: refLineKey(ref),
            mode,
            seconds,
            status: seconds === null ? '未填写（不参与分段）' : '已填写',
            timings: next
        }
    }
})
