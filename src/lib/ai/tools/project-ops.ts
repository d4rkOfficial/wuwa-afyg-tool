// 当前工程操作：阶段感知与切换、编队、配装
import { tick } from 'svelte'
import { defineTool } from './registry'
import {
    getActiveProject,
    getProjects,
    updateTeam,
    updateConfig,
    lockPhase,
    unlockPhase,
    getPhaseOrder
} from '$lib/data/project.svelte'
import { syncPhaseLockSideEffects } from '$lib/data/project-reload'
import {
    getConfig,
    setEchoCost,
    setMainStat,
    addSubstat,
    removeSubstat,
    updateSubstatValue,
    updateEnemy,
    updateResistance
} from '$lib/project/config.store.svelte'
import { setConditionProfile } from '$lib/project/calculation.store.svelte'
import {
    getCharacterList,
    getWeaponList,
    getEchoList,
    getEchoSetList,
    getRecommendedWeapons
} from '$lib/api/data-cache'
import type { Character, Weapon } from '$lib/api/types'
import type { CharSlot, EchoSlot, PhaseKey, SelectedSet } from '$lib/types/project'
import { HECATE_ECHO } from '$knowledge/data/game-terms'
import { MAIN_STAT_POOL } from '$knowledge/data/stats'
import { defaultConfig } from '$lib/project/config.consts'
import { normalizeSetSelection, totalPiecesOf as effectiveTotal } from '$lib/utils/set-selection'
import { assertPhaseEditable } from './phase-guard'

const str = (v: unknown): string => String(v ?? '').trim()
const PHASE_LABELS: Record<PhaseKey, string> = {
    team: '编队',
    timeline: '排轴',
    buff: '增益',
    calculation: '拉表',
    config: '配置'
}
const phaseState = (project: NonNullable<ReturnType<typeof getActiveProject>>) => {
    const order = getPhaseOrder()
    const phases = Object.fromEntries(
        order.map((phase) => [phase, { label: PHASE_LABELS[phase], locked: project.phases[phase]?.locked === true }])
    ) as Record<PhaseKey, { label: string; locked: boolean }>
    const current = order.find((phase) => !project.phases[phase]?.locked) ?? null
    return {
        projectId: project.id,
        projectName: project.name,
        currentPhase: current,
        currentLabel: current ? PHASE_LABELS[current] : '结果',
        allLocked: current === null,
        phases
    }
}

defineTool('phase', {
    description:
        '感知当前工程所处阶段并切换阶段。阶段顺序：team（编队）→ timeline（排轴）→ buff（增益）→ calculation（拉表）→ config（配置）→ result（结果页）。当前阶段 = 顺序中第一个未锁定的阶段（前面都已锁定、后面都未锁定；全部锁定时为结果页）。action=status 只读取当前阶段与各阶段锁定情况；action=next 锁定当前阶段并切到下一阶段（当前为 config 时切到结果页）；action=prev 解锁上一阶段并切回上一阶段。阶段锁定会阻止后续阶段的写操作，因此写数据前先确认当前阶段。',
    parameters: {
        type: 'object',
        properties: {
            action: {
                type: 'string',
                enum: ['status', 'next', 'prev'],
                description: 'status=读取当前阶段（默认）；next=锁定当前阶段并切到下一阶段；prev=解锁上一阶段并切回'
            }
        }
    },
    handler: async (args, ctx) => {
        await tick()
        const project = getActiveProject()
        if (!project) throw new Error('当前没有活动工程')
        const action = str(args.action) || 'status'
        if (action === 'status') return phaseState(project)
        if (action === 'next') {
            const current = getPhaseOrder().find((phase) => !project.phases[phase]?.locked)
            if (!current) throw new Error('所有阶段都已锁定，已在结果页，没有下一阶段')
            await lockPhase(current)
            syncPhaseLockSideEffects(current)
            const order = getPhaseOrder()
            const idx = order.indexOf(current)
            const next = order[idx + 1] ?? null
            ctx.requestView?.(next ?? 'result')
            await tick()
            return {
                action: 'next',
                lockedNow: current,
                switchedTo: next ?? 'result',
                ...phaseState(getActiveProject() ?? project)
            }
        }
        if (action === 'prev') {
            const order = getPhaseOrder()
            const current = order.find((phase) => !project.phases[phase]?.locked) ?? null
            const target = current ? order[order.indexOf(current) - 1] : order[order.length - 1]
            if (!target) throw new Error('当前已在第一阶段（编队），没有上一阶段')
            await unlockPhase(project.id, target)
            ctx.requestView?.(target)
            await tick()
            return {
                action: 'prev',
                unlockedNow: target,
                switchedTo: target,
                ...phaseState(getActiveProject() ?? project)
            }
        }
        throw new Error('action 须为 status、next 或 prev')
    }
})

// ── 编队 ───────────────────────────────────────────────────────────────

const assertSlot = (value: unknown): number => {
    const n = Number(value)
    if (!Number.isInteger(n) || n < 1 || n > 3) throw new Error('slot 须为 1-3')
    return n
}

const cloneTeam = (team: [CharSlot, CharSlot, CharSlot]): [CharSlot, CharSlot, CharSlot] =>
    JSON.parse(JSON.stringify(team)) as [CharSlot, CharSlot, CharSlot]

const emptyEcho = (): EchoSlot => ({ name: null, cost: 0 })

const teamSlotView = (slot: CharSlot, index: number) => ({
    slot: index + 1,
    character: slot.character,
    weapon: slot.weapon,
    chain: slot.chain ?? 0,
    refinement: slot.refinement ?? 1,
    triggerSets: slot.triggerSets,
    firstEcho: slot.echoes[0]?.name ?? null,
    echoes: slot.echoes
})

const weaponMatches = async (weaponName: string, char: Character): Promise<boolean> => {
    const weapons = await getWeaponList()
    const weapon = weapons.find((w) => w.name === weaponName)
    return !!weapon && weapon.weaponType === char.weaponType
}

defineTool('team', {
    description:
        '读取或修改当前编队。action=get 读取三个槽位的角色、武器、共鸣链（0-6）、武器精炼（0-5）、触发套装与首位声骸；action=catalog 查询可选角色、武器、声骸、套装的准确名称（可带 type 与 query 过滤）；action=recommended_weapons 查询角色推荐武器；action=set 修改一个槽位（slot 1-3），可同时/分别传 character（空串清空）、weapon（空串清空，须与角色武器类型匹配）、chain（0-6）、refinement（0-5）、firstEcho（空串清空）、triggerSets（[{name,pieces}] 整体覆盖，5 件套会自动附带同套 2 件，总有效件数 ≤5）。**编队不完整时先配角色与武器**；链/阶变更可随 team=set 一起写，效果等同条件配置。',
    parameters: {
        type: 'object',
        properties: {
            action: {
                type: 'string',
                enum: ['get', 'catalog', 'recommended_weapons', 'set'],
                description: '操作类型（默认 get）'
            },
            type: {
                type: 'string',
                enum: ['characters', 'weapons', 'echoes', 'echoSets', 'all'],
                description: 'catalog 时可选的实体类型（默认 all）'
            },
            query: { type: 'string', description: 'catalog 时按名称子串过滤' },
            characterName: { type: 'string', description: 'recommended_weapons 时的角色名' },
            slot: { type: 'number', description: 'set 时的槽位 1-3' },
            character: { type: ['string', 'null'], description: 'set 时的角色名；空串或 null 清空槽位' },
            weapon: { type: ['string', 'null'], description: 'set 时的武器名；空串或 null 清空' },
            chain: { type: 'number', description: 'set 时的共鸣链 0-6' },
            refinement: { type: 'number', description: 'set 时的武器精炼 0-5' },
            firstEcho: { type: ['string', 'null'], description: 'set 时的首位声骸名；空串或 null 清空' },
            triggerSets: {
                type: 'array',
                description: 'set 时的触发套装整体覆盖列表',
                items: {
                    type: 'object',
                    properties: {
                        name: { type: 'string' },
                        pieces: { type: 'number' }
                    },
                    required: ['name', 'pieces']
                }
            }
        }
    },
    handler: async (args, ctx) => {
        await tick()
        const project = getActiveProject()
        if (!project) throw new Error('当前没有活动工程')
        const action = str(args.action) || 'get'
        if (action === 'get') {
            return { projectId: project.id, projectName: project.name, team: project.team.map(teamSlotView) }
        }
        if (action === 'catalog') {
            const type = str(args.type) || 'all'
            const query = str(args.query).toLowerCase()
            const match = (name: string) => !query || name.toLowerCase().includes(query)
            const [characters, weapons, echoes, echoSets] = await Promise.all([
                type === 'all' || type === 'characters' ? getCharacterList() : Promise.resolve([]),
                type === 'all' || type === 'weapons' ? getWeaponList() : Promise.resolve([]),
                type === 'all' || type === 'echoes' ? getEchoList() : Promise.resolve([]),
                type === 'all' || type === 'echoSets' ? getEchoSetList() : Promise.resolve([])
            ])
            return {
                ...(type === 'all' || type === 'characters'
                    ? {
                          characters: characters
                              .filter((c) => match(c.name))
                              .map((c) => ({ name: c.name, element: c.element, weaponType: c.weaponType }))
                      }
                    : {}),
                ...(type === 'all' || type === 'weapons'
                    ? {
                          weapons: weapons
                              .filter((w) => match(w.name))
                              .map((w) => ({ name: w.name, weaponType: w.weaponType, star: w.star }))
                      }
                    : {}),
                ...(type === 'all' || type === 'echoes'
                    ? {
                          echoes: echoes
                              .filter((e) => match(e.name))
                              .map((e) => ({ name: e.name, cost: e.cost, sets: e.sets }))
                      }
                    : {}),
                ...(type === 'all' || type === 'echoSets'
                    ? {
                          echoSets: echoSets
                              .filter((s) => match(s.name))
                              .map((s) => ({ name: s.name, pieces: s.pieces }))
                      }
                    : {})
            }
        }
        if (action === 'recommended_weapons') {
            const characterName = str(args.characterName) || str(args.character)
            if (!characterName) throw new Error('缺少 characterName')
            let names: string[]
            try {
                names = await getRecommendedWeapons(characterName)
            } catch (e) {
                if (/404/.test(String(e))) throw new Error(`未找到角色「${characterName}」`)
                throw e
            }
            const weapons = await getWeaponList().catch(() => [] as Weapon[])
            const byName = new Map(weapons.map((w) => [w.name, w]))
            return {
                characterName,
                weapons: names.map((name, index) => ({
                    name,
                    rank: index + 1,
                    weaponType: byName.get(name)?.weaponType ?? null,
                    star: byName.get(name)?.star ?? null
                }))
            }
        }
        if (action === 'set') {
            assertPhaseEditable('team')
            const slot = assertSlot(args.slot) - 1
            const team = cloneTeam(project.team)
            let current = team[slot]
            const changed: string[] = []
            const notes: string[] = []

            if (args.character !== undefined) {
                const name = str(args.character)
                if (!name) {
                    team[slot] = {
                        character: null,
                        weapon: null,
                        triggerSets: [],
                        echoes: [emptyEcho(), emptyEcho(), emptyEcho(), emptyEcho(), emptyEcho()],
                        chain: 0,
                        refinement: 1
                    }
                    changed.push('character')
                    current = team[slot]
                } else {
                    const characters = await getCharacterList()
                    const char = characters.find((c) => c.name === name)
                    if (!char) throw new Error(`未找到角色「${name}」`)
                    if (team.some((s, i) => i !== slot && s.character === name)) {
                        throw new Error(`角色「${name}」已在其它槽位`)
                    }
                    const keepWeapon =
                        current.weapon && (await weaponMatches(current.weapon, char)) ? current.weapon : null
                    if (current.weapon && !keepWeapon)
                        notes.push(`角色变更后武器「${current.weapon}」类型不匹配，已清空`)
                    team[slot] = { ...current, character: name, weapon: keepWeapon }
                    current = team[slot]
                    changed.push('character')
                }
            }

            if (args.weapon !== undefined) {
                const name = str(args.weapon)
                if (!current.character) throw new Error(`槽位 ${slot + 1} 尚未设置角色`)
                if (!name) {
                    team[slot].weapon = null
                } else {
                    const weapons = await getWeaponList()
                    const wp = weapons.find((w) => w.name === name)
                    if (!wp) throw new Error(`未找到武器「${name}」`)
                    const characters = await getCharacterList()
                    const char = characters.find((c) => c.name === current.character)
                    if (!char) throw new Error(`未找到角色「${current.character}」`)
                    if (wp.weaponType !== char.weaponType) {
                        throw new Error(
                            `武器「${name}」类型（${wp.weaponType}）与角色「${current.character}」（${char.weaponType}）不匹配`
                        )
                    }
                    team[slot].weapon = name
                }
                current = team[slot]
                changed.push('weapon')
            }

            if (args.firstEcho !== undefined) {
                const name = str(args.firstEcho)
                if (!current.character) throw new Error(`槽位 ${slot + 1} 尚未设置角色`)
                if (!name) {
                    team[slot].echoes[0] = emptyEcho()
                    team[slot].triggerSets = []
                } else {
                    const echoes = await getEchoList()
                    const echo = echoes.find((e) => e.name === name)
                    if (!echo) throw new Error(`未找到声骸「${name}」`)
                    team[slot].echoes[0] = { name: echo.name, cost: echo.cost }
                    if (effectiveTotal(team[slot].triggerSets) === 5 && echo.name !== HECATE_ECHO) {
                        const setNames = new Set(team[slot].triggerSets.map((s) => s.name))
                        if (!echo.sets.some((sn) => setNames.has(sn))) {
                            team[slot].triggerSets = []
                            notes.push('首位声骸不属于已选 5 件套，触发套装已清空')
                        }
                    }
                }
                current = team[slot]
                changed.push('firstEcho')
            }

            if (args.triggerSets !== undefined) {
                if (!current.character) throw new Error(`槽位 ${slot + 1} 尚未设置角色`)
                const raw = Array.isArray(args.triggerSets) ? args.triggerSets : []
                const requested: SelectedSet[] = raw.map((item) => {
                    const o = (item ?? {}) as Record<string, unknown>
                    const name = str(o.name)
                    if (!name) throw new Error('存在未命名的套装')
                    return { name, pieces: Number(o.pieces) }
                })
                const sets = normalizeSetSelection(requested)
                const echoSets = await getEchoSetList()
                const setMap = new Map(echoSets.map((s) => [s.name, s]))
                for (const s of sets) {
                    const def = setMap.get(s.name)
                    if (!def) throw new Error(`未找到套装「${s.name}」`)
                    if (!def.pieces.includes(s.pieces)) throw new Error(`套装「${s.name}」不支持 ${s.pieces} 件套`)
                }
                if (effectiveTotal(sets) > 5) throw new Error('套装总有效件数不能超过 5')
                team[slot].triggerSets = sets
                if (
                    effectiveTotal(sets) === 5 &&
                    team[slot].echoes[0]?.name &&
                    team[slot].echoes[0].name !== HECATE_ECHO
                ) {
                    const echoes = await getEchoList()
                    const echo = echoes.find((e) => e.name === team[slot].echoes[0]?.name)
                    const setNames = new Set(sets.map((s) => s.name))
                    if (!echo || !echo.sets.some((sn) => setNames.has(sn))) {
                        team[slot].echoes[0] = emptyEcho()
                        notes.push('首位声骸不属于已选 5 件套，已清空首位声骸')
                    }
                }
                if (sets.some((s) => s.pieces === 5)) notes.push('5 件套已自动附带同套的 2 件套条目')
                current = team[slot]
                changed.push('triggerSets')
            }

            if (args.chain !== undefined) {
                const chain = Number(args.chain)
                if (!Number.isInteger(chain) || chain < 0 || chain > 6) throw new Error('chain 须为 0-6')
                if (project.phases.calculation?.locked) assertPhaseEditable('calculation')
                team[slot].chain = chain
                current = team[slot]
                changed.push('chain')
            }
            if (args.refinement !== undefined) {
                const refinement = Number(args.refinement)
                if (!Number.isInteger(refinement) || refinement < 0 || refinement > 5) {
                    throw new Error('refinement 须为 0-5')
                }
                if (project.phases.calculation?.locked) assertPhaseEditable('calculation')
                team[slot].refinement = refinement
                current = team[slot]
                changed.push('refinement')
            }

            if (changed.length === 0) throw new Error('没有要修改的字段')
            await updateTeam(team)
            if (changed.includes('chain') || changed.includes('refinement')) {
                setConditionProfile({
                    chains: team.map((s) => s.chain ?? 0),
                    refinements: team.map((s) => s.refinement ?? 1)
                })
                ctx.notifyCalc?.()
            }
            return { updated: true, slot: slot + 1, changed, notes, slotData: teamSlotView(current, slot) }
        }
        throw new Error('action 须为 get、catalog、recommended_weapons 或 set')
    }
})

// ── 配装（声骸词条、敌人配置）──────────────────────────────────────────

const assertCharSlot = (value: unknown): number => {
    const n = Number(value)
    if (!Number.isInteger(n) || n < 1 || n > 3) throw new Error('char 须为 1-3')
    return n
}
const assertEchoSlot = (value: unknown): number => {
    const n = Number(value)
    if (!Number.isInteger(n) || n < 1 || n > 5) throw new Error('slot 须为 1-5')
    return n
}

defineTool('config', {
    description:
        '读取或修改当前工程配装配置（config 阶段）。action=get 读取每个角色 5 个声骸的 cost、主词条、副词条与敌人配置；action=set_echo_cost 设置某角色（char 1-3）某个声骸位（slot 1-5）的 cost（3/4/5；改 cost 会重置该声骸主词条）；action=set_main_stat 设置主词条 label（不传 value 用满级默认值，空串清空；可选 label 与 cost 有关）；action=add_substat 追加副词条 label（可选 value，默认中档值）；action=remove_substat 按 idx（0 起）移除副词条；action=update_substat 修改副词条 idx 的数值；action=set_enemy 修改敌人配置（level 等级、defense 防御、dmgReduction 减伤百分比、type 为 BOSS/精英怪/小怪，可同时给多项）；action=set_resistance 修改某元素抗性（element 与 value 百分比数值）。**角色优先使用标准 14 词条**，可用 manage_substat(action="apply", character=…, name="标准14词条") 套用；怪物一般沿用默认不改。',
    parameters: {
        type: 'object',
        properties: {
            action: {
                type: 'string',
                enum: [
                    'get',
                    'set_echo_cost',
                    'set_main_stat',
                    'add_substat',
                    'remove_substat',
                    'update_substat',
                    'set_enemy',
                    'set_resistance'
                ],
                description: '操作类型（默认 get）'
            },
            projectId: { type: 'string', description: 'get 时可跨工程只读的工程 id（不切换当前工程）' },
            char: { type: 'number', description: '角色槽位 1-3' },
            slot: { type: 'number', description: '声骸位 1-5' },
            cost: { type: 'number', description: '声骸 cost：3/4/5' },
            label: { type: 'string', description: '主词条或副词条名称' },
            value: { type: 'number', description: '数值（主词条/副词条数值或抗性百分比）' },
            idx: { type: 'number', description: '副词条下标（从 0 开始）' },
            key: {
                type: 'string',
                enum: ['level', 'defense', 'dmgReduction', 'type'],
                description: 'set_enemy 的单字段写法（也支持 enemy 对象）'
            },
            enemy: {
                type: 'object',
                description: 'set_enemy 的批量写法，可含 level/defense/dmgReduction/type',
                properties: {
                    level: { type: 'number' },
                    defense: { type: 'number' },
                    dmgReduction: { type: 'number' },
                    type: { type: 'string', enum: ['BOSS', '精英怪', '小怪'] }
                }
            },
            element: { type: 'string', description: 'set_resistance 的元素名：物理/冷凝/热熔/导电/气动/衍射/湮灭' }
        }
    },
    handler: async (args, ctx) => {
        await tick()
        const action = str(args.action) || 'get'
        if (action === 'get') {
            const projectId = str(args.projectId)
            const p = projectId ? getProjects().find((item) => item.id === projectId) : getActiveProject()
            if (!p) throw new Error(projectId ? `未找到工程：${projectId}` : '当前没有活动工程')
            const cfg = projectId ? (p.encounter.config.data ?? defaultConfig()) : getConfig()
            return {
                ...(projectId ? { projectId, projectName: p.name } : { projectId: p.id, projectName: p.name }),
                characters: cfg.characters.map((c, i) => ({
                    slot: i + 1,
                    character: p.team[i]?.character ?? null,
                    echoes: c.echoes.map((e, si) => ({
                        slot: si + 1,
                        cost: e.cost,
                        mainStat: e.mainStat ? { type: e.mainStat.type, value: e.mainStat.value } : null,
                        substats: e.substats.map((s) => ({ type: s.type, value: s.value }))
                    }))
                })),
                enemy: cfg.enemy
            }
        }
        const project = getActiveProject()
        if (!project) throw new Error('当前没有活动工程')
        assertPhaseEditable('config')
        const finish = async (result: Record<string, unknown>) => {
            await updateConfig(getConfig())
            ctx.notifyCalc?.()
            return result
        }
        if (action === 'set_echo_cost') {
            const char = assertCharSlot(args.char)
            const slot = assertEchoSlot(args.slot)
            const cost = Number(args.cost)
            if (![3, 4, 5].includes(cost)) throw new Error('cost 须为 3/4/5')
            setEchoCost(char - 1, slot - 1, cost)
            return finish({ char, slot, cost })
        }
        if (action === 'set_main_stat') {
            const char = assertCharSlot(args.char)
            const slot = assertEchoSlot(args.slot)
            const echo = getConfig().characters[char - 1].echoes[slot - 1]
            const label = str(args.label)
            if (!label) {
                setMainStat(char - 1, slot - 1, null)
                return finish({ cleared: true, char, slot })
            }
            const options = MAIN_STAT_POOL[echo.cost] ?? []
            const opt = options.find((o) => o.label === label)
            if (!opt) {
                throw new Error(
                    `cost ${echo.cost} 声骸不支持主词条「${label}」（可选：${options.map((o) => o.label).join('、') || '请先设置 cost'}）`
                )
            }
            const value = args.value !== undefined ? Number(args.value) : opt.maxValue
            if (!Number.isFinite(value)) throw new Error('value 须为数字')
            setMainStat(char - 1, slot - 1, { type: opt.label, value, unit: opt.unit })
            return finish({ type: opt.label, value, unit: opt.unit, char, slot })
        }
        if (action === 'add_substat') {
            const char = assertCharSlot(args.char)
            const slot = assertEchoSlot(args.slot)
            const label = str(args.label)
            if (!label) throw new Error('缺少词条名称 label')
            const before = getConfig().characters[char - 1].echoes[slot - 1].substats.length
            addSubstat(char - 1, slot - 1, label)
            const after = getConfig().characters[char - 1].echoes[slot - 1].substats.length
            if (after <= before) throw new Error('副词条已达上限或已存在该词条')
            if (args.value !== undefined) {
                const value = Number(args.value)
                if (!Number.isFinite(value)) throw new Error('value 须为数字')
                updateSubstatValue(char - 1, slot - 1, after - 1, value)
                return finish({ added: label, value, idx: after - 1 })
            }
            return finish({ added: label, idx: after - 1 })
        }
        if (action === 'remove_substat') {
            const char = assertCharSlot(args.char)
            const slot = assertEchoSlot(args.slot)
            const idx = Number(args.idx)
            if (!Number.isInteger(idx) || idx < 0) throw new Error('idx 须为非负整数')
            const len = getConfig().characters[char - 1].echoes[slot - 1].substats.length
            if (idx >= len) throw new Error(`idx 超出范围（当前共 ${len} 条副词条）`)
            removeSubstat(char - 1, slot - 1, idx)
            return finish({ removed: true, char, slot, idx })
        }
        if (action === 'update_substat') {
            const char = assertCharSlot(args.char)
            const slot = assertEchoSlot(args.slot)
            const idx = Number(args.idx)
            const value = Number(args.value)
            if (!Number.isInteger(idx) || idx < 0) throw new Error('idx 须为非负整数')
            if (!Number.isFinite(value)) throw new Error('value 须为数字')
            const len = getConfig().characters[char - 1].echoes[slot - 1].substats.length
            if (idx >= len) throw new Error(`idx 超出范围（当前共 ${len} 条副词条）`)
            updateSubstatValue(char - 1, slot - 1, idx, value)
            return finish({ updated: true, char, slot, idx, value })
        }
        if (action === 'set_enemy') {
            const patch: Record<string, unknown> = {}
            if (args.enemy && typeof args.enemy === 'object') Object.assign(patch, args.enemy)
            if (args.key !== undefined) patch[str(args.key)] = args.value
            const keys = Object.keys(patch)
            if (keys.length === 0) throw new Error('请提供 enemy 对象或 key+value')
            for (const k of keys) {
                const v = patch[k]
                if (k === 'type') {
                    const type = str(v)
                    if (!['BOSS', '精英怪', '小怪'].includes(type)) throw new Error('type 须为 BOSS/精英怪/小怪')
                    updateEnemy('type', type as never)
                } else if (k === 'level' || k === 'defense' || k === 'dmgReduction') {
                    const n = Number(v)
                    if (!Number.isFinite(n)) throw new Error(`${k} 须为数字`)
                    updateEnemy(k, n as never)
                } else {
                    throw new Error(`不支持的敌人配置项：${k}`)
                }
            }
            return finish({ updated: keys, enemy: getConfig().enemy })
        }
        if (action === 'set_resistance') {
            const element = str(args.element)
            const value = Number(args.value)
            if (!element) throw new Error('缺少元素名 element')
            if (!Number.isFinite(value)) throw new Error('value 须为数字')
            updateResistance(element, value)
            return finish({ element, value })
        }
        throw new Error('未知 action')
    }
})
