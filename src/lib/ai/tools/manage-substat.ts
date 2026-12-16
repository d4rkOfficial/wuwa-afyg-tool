// 词条集管理工具：标准 14 词条 / 自定义词条方案 CRUD、套用、快照与同步
import { tick } from 'svelte'
import { defineTool } from './registry'
import {
    deleteSubstatPlan,
    ensureStandardPlan,
    fetchSubstatPlansFromShare,
    getStoredStandardPlan,
    getSubstatPlans,
    listPlansFor,
    loadSubstatLibrary,
    renameSubstatPlan,
    saveSubstatPlan,
    type SubstatPlan
} from '$lib/data/substat-library.svelte'
import { syncSubstatPlansFromKuro } from '$lib/kuro-app/kuro-sync.svelte'
import { cloneSlots, normalizeAnyPlanSlots, planSubstatTotal, STANDARD_PLAN_NAME } from '$lib/substat/standard'
import { getConfig, setEchoSlots } from '$lib/project/config.store.svelte'
import { getActiveProject, updateConfig } from '$lib/data/project.svelte'
import { SUBSTAT_OPTIONS } from '$lib/consts/stat-data'
import type { EchoSlotConfig } from '$lib/calc/config.types'
import { assertPhaseEditable } from './phase-guard'

const str = (v: unknown): string => String(v ?? '').trim()

const costString = (slots: EchoSlotConfig[]) =>
    slots
        .map((s) => s.cost)
        .sort((a, b) => b - a)
        .join('')

const slotDetails = (slots: EchoSlotConfig[]) =>
    slots.map((slot, i) => ({
        slot: i + 1,
        cost: slot.cost,
        mainStat: slot.mainStat ? `${slot.mainStat.type} ${slot.mainStat.value}${slot.mainStat.unit}` : null,
        secondMainStat: slot.secondMainStat
            ? `${slot.secondMainStat.type} ${slot.secondMainStat.value}${slot.secondMainStat.unit}`
            : null,
        substats: slot.substats.map((s) => `${s.type} ${s.value}${s.unit}`)
    }))

const planSummary = (plan: SubstatPlan) => ({
    character: plan.character,
    name: plan.name,
    standard: plan.standard,
    origin: plan.standard ? (plan.note?.includes('自动生成') ? '工坊生成' : '工坊同步') : '自定义',
    cost: costString(plan.slots),
    substatTotal: planSubstatTotal(plan.slots)
})

const standardSlotsFor = async (character: string): Promise<EchoSlotConfig[] | null> => {
    const stored = await ensureStandardPlan(character)
    return stored?.slots ?? null
}

const standardOriginOf = (character: string) => {
    const stored = getStoredStandardPlan(character)
    if (!stored) return '未同步'
    return stored.note?.includes('自动生成') ? '工坊生成' : '工坊同步'
}

const findPlan = async (
    character: string,
    name: string,
    standard: boolean
): Promise<{ plan: SubstatPlan | null; slots: EchoSlotConfig[] | null }> => {
    await loadSubstatLibrary()
    if (standard || name === STANDARD_PLAN_NAME) {
        const plan = getStoredStandardPlan(character) ?? null
        return { plan, slots: plan?.slots ?? (await standardSlotsFor(character)) }
    }
    const plan = listPlansFor(character).find((p) => p.name === name) ?? null
    return { plan, slots: plan?.slots ?? null }
}

const DEFAULT_SUBSTAT_VALUE = (type: string): number => {
    const opt = SUBSTAT_OPTIONS.find((o) => o.label === type)
    return opt ? opt.tiers[Math.floor((opt.tiers.length - 1) / 2)] : 0
}

const parseInputSlots = (raw: unknown): EchoSlotConfig[] | null => {
    if (!Array.isArray(raw) || raw.length !== 5) return null
    const slots = raw.map((item) => {
        const rec = (item ?? {}) as Record<string, unknown>
        const mainRaw = rec.mainStat
        const mainStat = typeof mainRaw === 'string' ? { type: str(mainRaw) } : (mainRaw ?? null)
        const subsRaw = Array.isArray(rec.substats) ? rec.substats : []
        const substats = subsRaw.map((sub) => {
            if (typeof sub === 'string') return { type: str(sub), value: DEFAULT_SUBSTAT_VALUE(str(sub)) }
            const s = (sub ?? {}) as Record<string, unknown>
            const type = str(s.type)
            const value = Number(s.value)
            return { type, value: Number.isFinite(value) ? value : DEFAULT_SUBSTAT_VALUE(type) }
        })
        return { cost: Number(rec.cost), mainStat, substats }
    })
    return normalizeAnyPlanSlots(slots)
}

defineTool('manage_substat', {
    description:
        '管理词条集（声骸词条方案）。action=list 列出方案（传 character 列出该角色全部方案：标准 14 词条与自定义；不传则列出各角色概述）；action=get 查看某角色方案完整 5 槽位明细（character,name?；省略 name 或 standard=true 取标准 14 词条）；action=save 新建或覆盖一条**自定义**方案（character,name,slots：5 个槽位，cost 为 1/3/4 且合计 ≤12，每槽副词条 ≤5 不重复；主词条可写字符串或 {type}，副词条可写字符串或 {type,value}）；action=rename 重命名自定义方案（character,name,newName）；action=delete 删除自定义方案（character,name）；action=apply 把方案套用到当前编队中的该角色（character,name?，不传 name 套用标准 14 词条；config 阶段写操作）；action=export 把当前编队中该角色正在使用的 5 个声骸与副词条快照为自定义方案（character,name?,overwrite?）；action=sync_share 拉取工坊标准 14 词条集；action=sync_kuro 从库街区同步绑定账号当前装配的声骸为自定义方案。标准 14 词条由工坊维护，不能改名/删除/覆盖。',
    parameters: {
        type: 'object',
        properties: {
            action: {
                type: 'string',
                enum: ['list', 'get', 'save', 'rename', 'delete', 'apply', 'export', 'sync_share', 'sync_kuro'],
                description: '操作类型（默认 list）'
            },
            character: { type: 'string', description: '角色名' },
            name: { type: 'string', description: '方案名' },
            newName: { type: 'string', description: 'rename 的新方案名' },
            standard: { type: 'boolean', description: 'get 时是否取标准 14 词条' },
            overwrite: { type: 'boolean', description: 'export 时同名是否覆盖' },
            slots: {
                type: 'array',
                description: 'save 时的 5 个声骸槽位',
                items: {
                    type: 'object',
                    properties: {
                        cost: { type: 'number', description: 'cost：1/3/4' },
                        mainStat: { description: '主词条名称或 {type}' },
                        substats: {
                            type: 'array',
                            description: '该声骸的副词条（字符串或 {type,value}）',
                            items: { type: ['string', 'object'] }
                        }
                    },
                    required: ['cost']
                }
            }
        }
    },
    handler: async (args, ctx) => {
        await tick()
        const action = str(args.action) || 'list'
        if (action === 'list') {
            await loadSubstatLibrary()
            const character = str(args.character)
            if (character) {
                const standard = await standardSlotsFor(character)
                const customs = listPlansFor(character).filter((p) => !p.standard)
                return {
                    character,
                    standardOrigin: standardOriginOf(character),
                    standardSlots: standard ? slotDetails(standard) : null,
                    plans: customs.map(planSummary)
                }
            }
            const counts = new Map<string, { standard: boolean; custom: number }>()
            const plansByCharacter = new Map<string, SubstatPlan[]>()
            for (const plan of getSubstatPlans()) {
                const entry = counts.get(plan.character) ?? { standard: false, custom: 0 }
                if (plan.standard) entry.standard = true
                else entry.custom += 1
                counts.set(plan.character, entry)
                const list = plansByCharacter.get(plan.character) ?? []
                list.push(plan)
                plansByCharacter.set(plan.character, list)
            }
            const team =
                getActiveProject()
                    ?.team.map((s) => s.character)
                    .filter(Boolean) ?? []
            const characters = [...counts.entries()].map(([name, c]) => ({
                character: name,
                ...c,
                standardOrigin: c.standard ? standardOriginOf(name) : null,
                planCount: c.custom,
                plans: (plansByCharacter.get(name) ?? [])
                    .filter((p) => !p.standard)
                    .map((p) => ({ name: p.name, cost: costString(p.slots), substatTotal: planSubstatTotal(p.slots) }))
            }))
            return { characterCount: characters.length, characters, team }
        }
        if (action === 'get') {
            const character = str(args.character)
            if (!character) throw new Error('缺少 character')
            const name = str(args.name)
            const standard = args.standard === true || !name
            const { plan, slots } = await findPlan(character, name, standard)
            if (!slots) {
                throw new Error(
                    standard ? `未找到「${character}」的标准 14 词条（角色数据可能未加载）` : `未找到方案「${name}」`
                )
            }
            return {
                character,
                name: plan?.name ?? STANDARD_PLAN_NAME,
                standard: plan ? plan.standard : true,
                origin: plan ? (plan.source === 'share' ? '工坊同步' : '本地修改') : standardOriginOf(character),
                cost: costString(slots),
                substatTotal: planSubstatTotal(slots),
                slots: slotDetails(slots)
            }
        }
        if (action === 'save') {
            const character = str(args.character)
            if (!character) throw new Error('缺少 character')
            const name = str(args.name)
            if (!name) throw new Error('自定义方案需要 name')
            if (name === STANDARD_PLAN_NAME) throw new Error('标准 14 词条由工坊维护，不能用本工具写入')
            const slots = parseInputSlots(args.slots)
            if (!slots) {
                throw new Error('方案结构非法：需要 5 个槽位、cost 取值 1/3/4、cost 合计 ≤12、每槽副词条 ≤5 且不重复')
            }
            const id = await saveSubstatPlan({ character, name, standard: false, slots })
            if (!id) throw new Error('保存失败：方案结构非法')
            return { character, name, standard: false, cost: costString(slots), substatTotal: planSubstatTotal(slots) }
        }
        if (action === 'rename') {
            await loadSubstatLibrary()
            const character = str(args.character)
            const name = str(args.name)
            const newName = str(args.newName)
            if (!character || !name || !newName) throw new Error('需要 character、name、newName')
            const plan = listPlansFor(character).find((p) => p.name === name)
            if (!plan) throw new Error(`未找到方案「${name}」`)
            if (plan.standard) throw new Error('标准 14 词条不能重命名')
            const ok = await renameSubstatPlan(plan.id, newName)
            if (!ok) throw new Error('重命名失败')
            return { character, from: name, to: newName }
        }
        if (action === 'delete') {
            await loadSubstatLibrary()
            const character = str(args.character)
            const name = str(args.name)
            if (!character || !name) throw new Error('需要 character、name')
            const plan = listPlansFor(character).find((p) => p.name === name)
            if (!plan) throw new Error(`未找到方案「${name}」`)
            if (plan.standard) throw new Error('标准 14 词条由工坊维护，不能删除')
            const ok = await deleteSubstatPlan(plan.id)
            if (!ok) throw new Error('删除失败')
            return { character, name, deleted: true }
        }
        if (action === 'apply') {
            const character = str(args.character)
            if (!character) throw new Error('缺少 character')
            const project = getActiveProject()
            if (!project) throw new Error('当前没有活动工程')
            assertPhaseEditable('config')
            const name = str(args.name)
            const standard = args.standard === true || !name
            const { plan, slots } = await findPlan(character, name, standard)
            if (!slots) throw new Error(standard ? `未找到「${character}」的标准 14 词条` : `未找到方案「${name}」`)
            const idx = project.team.findIndex((s) => s.character === character)
            if (idx < 0) throw new Error(`「${character}」不在当前编队中，无法套用词条方案`)
            if (!setEchoSlots(idx, cloneSlots(slots))) throw new Error('套用失败：声骸结构非法或 cost 合计超过 12')
            await updateConfig(getConfig())
            ctx.notifyCalc?.()
            return {
                character,
                slot: idx + 1,
                plan: plan?.name ?? STANDARD_PLAN_NAME,
                cost: costString(slots),
                substatTotal: planSubstatTotal(slots)
            }
        }
        if (action === 'export') {
            const character = str(args.character)
            if (!character) throw new Error('缺少 character')
            await loadSubstatLibrary()
            const project = getActiveProject()
            if (!project) throw new Error('当前没有活动工程')
            const idx = project.team.findIndex((s) => s.character === character)
            if (idx < 0) throw new Error(`「${character}」不在当前编队中，无法导出快照`)
            const slots = cloneSlots(getConfig().characters[idx].echoes)
            const explicitName = str(args.name)
            const baseName = explicitName || `快照 ${new Date().toLocaleString('zh-CN', { hour12: false })}`
            let name = baseName
            const exists = (candidate: string) => listPlansFor(character).some((p) => p.name === candidate)
            const hadBaseName = exists(baseName)
            if (hadBaseName) {
                if (explicitName && args.overwrite !== true) {
                    throw new Error(`方案「${name}」已存在；换一个名字，或显式传 overwrite=true 覆盖`)
                }
                if (!explicitName) {
                    for (let i = 2; exists(name); i++) name = `${baseName} (${i})`
                }
            }
            const id = await saveSubstatPlan({ character, name, standard: false, slots })
            if (!id) throw new Error('导出失败：当前声骸结构非法')
            return {
                character,
                name,
                overwritten: Boolean(explicitName) && hadBaseName,
                cost: costString(slots),
                substatTotal: planSubstatTotal(slots),
                slots: slotDetails(slots)
            }
        }
        if (action === 'sync_share') {
            const result = await fetchSubstatPlansFromShare()
            if (!result.ok) throw new Error(`同步失败：${result.error ?? '工坊不可达'}`)
            return { synced: result.added }
        }
        if (action === 'sync_kuro') {
            const result = await syncSubstatPlansFromKuro()
            if (!result.ok) throw new Error(result.error ?? '库街区同步失败')
            return {
                synced: result.synced,
                role: result.roleName ?? null,
                planName: result.uid ?? null,
                skipped: result.skipped,
                unmatchedNames: result.unmatchedNames
            }
        }
        throw new Error('action 须为 list、get、save、rename、delete、apply、export、sync_share 或 sync_kuro')
    }
})
