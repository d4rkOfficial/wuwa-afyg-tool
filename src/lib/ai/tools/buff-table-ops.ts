// 增益域（buff）与拉表域（table）工具
import { tick } from 'svelte'
import { defineTool } from './registry'
import {
    getAllBuffConfs,
    getAllDamageEntries,
    createBuffSet,
    renameBuffSet,
    duplicateBuffSet,
    deleteBuffSet,
    getBuffSetIdsForEntry,
    setBuffSetIdsForEntry,
    getDamageTypesForEntry,
    setDamageEntryDisplayName,
    importBuffSets,
    getGlobalBuffSetIds,
    getPaneEffectSources,
    setBuffSetScope,
    setBuffSetRules,
    setBuffSetZoneRef,
    setBuffSetZoneOverride,
    setBuffSetZoneCondition,
    addZoneToBuffSet,
    removeZoneFromBuffSet,
    setBuffSetZoneValue,
    getBuffSetZoneCondition as getZoneCondition,
    undoTable,
    redoTable,
    canUndoTable,
    canRedoTable,
    getBuffTree,
    createBuffTreeFolder,
    deleteBuffTreeFolder,
    renameBuffTreeFolder,
    moveBuffTreeNode,
    moveBuffFolderSibling
} from '$lib/project/calculation.store.svelte'
import { getActiveProject } from '$lib/data/project.svelte'
import { getBuffEntities } from '$lib/data/buff-library.svelte'
import { buildEntityImportItems } from '$lib/buff/import-utils'
import { scopeLabel } from '$lib/ai/phase-digest'
import { buffConfsInOrder, damageEntriesInOrder, resolveBuffConf, resolveDamageEntry } from '$lib/ai/refs'
import { ZONE_MAP, ZONE_NO_REF_IDS, ZONE_REF_MAP } from '$lib/calc/calculation.consts'
import { LEGACY_ZONE_IDS, resolveZoneId } from '$knowledge/rules/legacy-zones'
import { actionLabel, actionUnit } from '$knowledge/display'
import { ELEMENTS, DAMAGE_TYPES } from '$knowledge/data/game-terms'
import { cyclePathOf, isRuleDraft, normalizeRule } from '$lib/calc/rules'
import type { BuffRule, ZoneRef } from '$lib/calc/calculation.types'
import { isEffectEntry, isTuneFormula } from '$knowledge/rules/calculation'
import { buffLeafName } from '$lib/buff/name'
import { timelinePosMap } from '$lib/ai/refs'
import { assertPhaseEditable } from './phase-guard'

const str = (v: unknown): string => String(v ?? '').trim()

const CONDITION_KEYS = ['chain', 'refinement', 'elements', 'damageTypes'] as const
const ZONE_CONDITION_KEYS = ['elements', 'damageTypes'] as const

const normalizeZoneId = (raw: string): { zoneId: string; remappedFrom?: string } => {
    const zoneId = resolveZoneId(raw)
    if (!ZONE_MAP.has(zoneId)) {
        throw new Error(
            `无效乘区：${raw}（可用：${[...ZONE_MAP.keys()].join('/')}；旧 id ${Object.keys(LEGACY_ZONE_IDS).join('/')} 会自动重映射）`
        )
    }
    return zoneId === raw ? { zoneId } : { zoneId, remappedFrom: raw }
}

const remapNote = (remappedFrom: string | undefined, zoneId: string): Record<string, unknown> =>
    remappedFrom ? { remappedFrom, remapNote: `旧乘区 id「${remappedFrom}」已重映射为当前 id「${zoneId}」` } : {}

function conditionSummary(c: Record<string, unknown> | undefined): string | undefined {
    if (!c) return undefined
    const parts: string[] = []
    for (const k of CONDITION_KEYS) {
        const v = (c as Record<string, unknown>)[k]
        if (v !== undefined && v !== null) parts.push(`${k}=${typeof v === 'object' ? JSON.stringify(v) : String(v)}`)
    }
    return parts.length > 0 ? parts.join('，') : undefined
}

const requireProject = () => {
    const project = getActiveProject()
    if (!project) throw new Error('当前没有活动工程')
    return project
}

// ── buff：工程 Buff 配置与文件夹 ──────────────────────────────────────

const treeView = (nodes: ReturnType<typeof getBuffTree>['global'], buffById: Map<string, { name: string }>) => {
    interface View {
        kind: 'folder' | 'buff'
        id: string
        name: string
        path: string
        folders?: View[]
        buffs?: Array<{ id: string; name: string; shortName: string }>
        buff?: { id: string; name: string; shortName: string }
    }
    const walk = (list: ReturnType<typeof getBuffTree>['global'], prefix: string[]): View[] =>
        list.map((node) => {
            if (node.kind === 'folder') {
                const nextPath = [...prefix, node.name]
                return {
                    kind: 'folder',
                    id: node.id,
                    name: node.name,
                    path: nextPath.join('\\'),
                    folders: walk(
                        node.children.filter((c) => c.kind === 'folder'),
                        nextPath
                    ),
                    buffs: node.children
                        .filter((c): c is Extract<typeof c, { kind: 'buff' }> => c.kind === 'buff')
                        .map((c) => {
                            const full = buffById.get(c.buffId)?.name ?? c.buffId
                            return { id: c.buffId, name: full, shortName: buffLeafName(full) }
                        })
                }
            }
            const full = buffById.get(node.buffId)?.name ?? node.buffId
            return {
                kind: 'buff',
                id: node.buffId,
                name: full,
                path: [...prefix, full].join('\\'),
                buff: { id: node.buffId, name: full, shortName: buffLeafName(full) }
            }
        })
    return walk(nodes, [])
}

defineTool('buff', {
    description:
        '读取或管理当前工程的 Buff 配置与 Buff 文件夹（buff 阶段）。action=list 列出全部工程 Buff 配置（每项含序号 no、名称、作用范围、是否全局、规则、乘区条数；可传 zoneId 只筛选含该乘区的配置）；action=detail 查看某条配置完整详情（zones 乘区列表/引用/条件、rules、绑定的伤害条目）；action=create 新建空 Buff 配置（name）；action=rename 重命名（buffConf,name）；action=duplicate 复制（buffConf,customName?）；action=delete 删除（buffConf，会清理其所有条目绑定）；action=set_zone 设置乘区数值（buffConf,zoneId,value,override?；zoneId 不存在会自动创建；override=true 表示覆盖其它 Buff 同乘区）；action=set_zone_ref 设置乘区引用转模（buffConf,zoneId,ref 对象或 null 清除；ref 含 targetZoneId/pct/characterIdx(1-3)/threshold/lower/upper/discrete/divisor/multiplier）；action=remove_zone 删除乘区；action=set_zone_condition 设置乘区级条件（condition 仅 elements/damageTypes，类内或、类间与；传 null 清除）；action=get_zone_condition 读取乘区级条件；action=set_rules 设置整块 Buff 规则（rules 数组或 null 清除；规则类型 chain/refinement/damageNameRegex/zoneCompare/enemyType/buffActive，全部 AND、同类只能一条）；action=set_scope 设置作用范围（all=通用含效应，或槽位数组 [1,3]；[1,2,3] 为全队不含效应）；action=import 从主页 Buff 集导入实体（entityType: character/weapon/echo/1set/2set/3set/4set/5set，entityName）；action=tree 查看 Buff 文件夹树（global/nonGlobal）；action=folder_create（name,tabs? tab=global/nonGlobal，parentFolderId?）/folder_rename（folderId,name）/folder_delete（folderId）/folder_move（nodeId,targetFolderId?）/folder_reorder（folderId,delta=±1）。支持的乘区 id：atkFlat、atkPct、hpFlat、hpPct、defFlat、defPct、recharge、offTuneBuildupRate、critRate、critDmg、bonusDmg、deepenDmg、dmgTakenInc、finalDmg、specialFinal1、specialFinal2、extraRatio、defDown、resDown、resPen、defPen、dmgRedPen、enemyDmgReduction、effectCoeff、tuneBreakBoost、enemyCoeff、tuneStrainLayer、unisonBoonLayer；旧 id customFinalDmg、customFinalDmgMul 自动重映射。**不理解某个 Buff 的效果或条件时，用 workshop_game(action="info") / workshop_data 查实体文案，不要臆测。**',
    parameters: {
        type: 'object',
        properties: {
            action: {
                type: 'string',
                enum: [
                    'list',
                    'detail',
                    'create',
                    'rename',
                    'duplicate',
                    'delete',
                    'set_zone',
                    'set_zone_ref',
                    'remove_zone',
                    'set_zone_condition',
                    'get_zone_condition',
                    'set_rules',
                    'set_scope',
                    'import',
                    'tree',
                    'folder_create',
                    'folder_rename',
                    'folder_delete',
                    'folder_move',
                    'folder_reorder'
                ],
                description: '操作类型（默认 list）'
            },
            buffConf: { type: ['number', 'string'], description: '工程 Buff 配置序号（从 1 开始）或 id' },
            name: { type: 'string', description: 'Buff 配置名称 / 文件夹名' },
            customName: { type: 'string', description: 'duplicate 的新名称' },
            zoneId: { type: 'string', description: '乘区 id（支持旧 id 重映射）' },
            value: { type: 'number', description: '数值' },
            override: { type: 'boolean', description: '是否覆盖其它 Buff 同乘区' },
            ref: { type: ['object', 'null'], description: '引用转模定义或 null 清除' },
            condition: { type: ['object', 'null'], description: '乘区级条件（elements/damageTypes）或 null 清除' },
            rules: { type: ['array', 'null'], description: 'Buff 级规则数组或 null 清除', items: { type: 'object' } },
            scope: { type: ['string', 'array'], description: '"all" 或槽位数组 [1-3]' },
            entityType: { type: 'string', description: 'import 的实体类型' },
            entityName: { type: 'string', description: 'import 的实体名' },
            tab: { type: 'string', enum: ['global', 'nonGlobal'], description: 'folder_create 的页签' },
            parentFolderId: { type: 'string', description: 'folder_create 的父文件夹 id' },
            folderId: { type: 'string', description: '文件夹 id' },
            nodeId: { type: 'string', description: 'folder_move 的节点 id（文件夹或 Buff）' },
            targetFolderId: { type: 'string', description: 'folder_move 的目标文件夹 id（省略=根）' },
            delta: { type: 'number', description: 'folder_reorder 的 -1 上移 / 1 下移' }
        }
    },
    handler: async (args, ctx) => {
        await tick()
        requireProject()
        const action = str(args.action) || 'list'
        const writeActions =
            action !== 'list' && action !== 'detail' && action !== 'get_zone_condition' && action !== 'tree'
        if (writeActions) assertPhaseEditable('buff')
        const finish = () => {
            ctx.notifyCalc?.()
        }
        if (action === 'list') {
            const rawZone = str(args.zoneId)
            const normalized = rawZone ? normalizeZoneId(rawZone) : null
            const zoneId = normalized?.zoneId
            const globalIds = new Set(getGlobalBuffSetIds())
            const items = buffConfsInOrder()
                .filter((bs) => !zoneId || bs.zones.some((z) => z.zoneId === zoneId))
                .map((bs, i) => {
                    const matched = zoneId ? bs.zones.filter((z) => z.zoneId === zoneId) : []
                    return {
                        no: i + 1,
                        id: bs.id,
                        name: bs.name,
                        scope: bs.scope,
                        scopeLabel: scopeLabel(bs.scope),
                        global: globalIds.has(bs.id),
                        rules: conditionSummary(bs.rules as unknown as Record<string, unknown>) ?? '',
                        zoneCount: bs.zones.length,
                        ...(zoneId
                            ? {
                                  matchedZones: matched.map((z) => ({
                                      zoneId: z.zoneId,
                                      label: actionLabel(z.zoneId),
                                      value: z.value,
                                      unit: actionUnit(z.zoneId) === '%' ? '%' : '',
                                      override: !!z.override,
                                      ref: z.ref ?? null,
                                      condition: z.condition ?? null
                                  }))
                              }
                            : {})
                    }
                })
            return {
                ...(zoneId ? { zoneId, zoneLabel: actionLabel(zoneId) } : {}),
                items,
                ...(normalized?.remappedFrom
                    ? { remapNote: `旧乘区 id「${normalized.remappedFrom}」已重映射为「${zoneId}」` }
                    : {})
            }
        }
        if (action === 'detail') {
            const set = resolveBuffConf(args.buffConf)
            const zoneEntries = set.zones.map((z, index) => ({
                index,
                zoneId: z.zoneId,
                label: actionLabel(z.zoneId),
                value: z.value,
                override: !!z.override,
                ref: z.ref ?? null,
                condition: z.condition ?? null
            }))
            const zoneCounts = new Map<string, number>()
            for (const z of zoneEntries) zoneCounts.set(z.zoneId, (zoneCounts.get(z.zoneId) ?? 0) + 1)
            const entryList = getAllDamageEntries()
            const boundEntries = entryList
                .map((entry, index) => ({ entry, index }))
                .filter(({ entry }) => (getBuffSetIdsForEntry(entry.id) ?? []).includes(set.id))
                .map(({ entry, index }) => ({
                    entryIndex: index + 1,
                    entryId: entry.id,
                    displayName: entry.displayName,
                    character: entry.character ?? null
                }))
            return {
                id: set.id,
                name: set.name,
                scope: set.scope,
                global: getGlobalBuffSetIds().includes(set.id),
                rules: set.rules ?? [],
                zones: zoneEntries,
                overrideZoneIds: [...new Set(zoneEntries.filter((z) => z.override).map((z) => z.zoneId))],
                multiEntryZoneIds: [...zoneCounts.entries()].filter(([, n]) => n > 1).map(([k]) => k),
                boundEntryCount: boundEntries.length,
                boundEntries
            }
        }
        if (action === 'tree') {
            const tree = getBuffTree()
            const buffById = new Map(getAllBuffConfs().map((b) => [b.id, b]))
            return {
                global: treeView(tree.global, buffById),
                nonGlobal: treeView(tree.nonGlobal, buffById)
            }
        }
        if (action === 'create') {
            const name = str(args.name)
            if (!name) throw new Error('名称不能为空')
            const id = createBuffSet(name)
            finish()
            return { created: name, buffConf: buffConfsInOrder().findIndex((b) => b.id === id) + 1, id }
        }
        if (action === 'rename') {
            const set = resolveBuffConf(args.buffConf)
            const name = str(args.name)
            if (!name) throw new Error('新名称不能为空')
            renameBuffSet(set.id, name)
            finish()
            return { renamed: true, from: set.name, to: name }
        }
        if (action === 'duplicate') {
            const set = resolveBuffConf(args.buffConf)
            const newId = duplicateBuffSet(set.id, str(args.customName) || undefined)
            finish()
            return {
                duplicated: set.name,
                buffConf: newId ? buffConfsInOrder().findIndex((b) => b.id === newId) + 1 : 0,
                id: newId
            }
        }
        if (action === 'delete') {
            const set = resolveBuffConf(args.buffConf)
            deleteBuffSet(set.id)
            finish()
            return { deleted: true, name: set.name }
        }
        if (action === 'set_zone') {
            const set = resolveBuffConf(args.buffConf)
            const rawZoneId = str(args.zoneId)
            if (!rawZoneId) throw new Error('zoneId 不能为空')
            const { zoneId, remappedFrom } = normalizeZoneId(rawZoneId)
            const value = Number(args.value)
            if (!Number.isFinite(value)) throw new Error('value 须为数字')
            if (!set.zones.some((z) => z.zoneId === (zoneId as never))) addZoneToBuffSet(set.id, zoneId)
            setBuffSetZoneValue(set.id, zoneId, value)
            if (args.override !== undefined) setBuffSetZoneOverride(set.id, zoneId, !!args.override)
            finish()
            return {
                buffConf: args.buffConf,
                zoneId,
                value,
                override: args.override,
                ...remapNote(remappedFrom, zoneId)
            }
        }
        if (action === 'set_zone_ref') {
            const set = resolveBuffConf(args.buffConf)
            const rawZoneId = str(args.zoneId)
            if (!rawZoneId) throw new Error('zoneId 不能为空')
            const { zoneId, remappedFrom } = normalizeZoneId(rawZoneId)
            const raw = args.ref
            if (!raw || typeof raw !== 'object') {
                setBuffSetZoneRef(set.id, zoneId, null)
                finish()
                return { cleared: true, ...remapNote(remappedFrom, zoneId) }
            }
            if (ZONE_NO_REF_IDS.has(zoneId)) {
                throw new Error(`乘区「${actionLabel(zoneId)}」只支持填固定层数，不支持引用/转模`)
            }
            const o = raw as Record<string, unknown>
            const targetZoneId = str(o.targetZoneId)
            if (!targetZoneId) throw new Error('ref.targetZoneId 不能为空')
            if (!ZONE_REF_MAP.has(targetZoneId)) throw new Error(`无效引用目标：${targetZoneId}`)
            const pct = o.pct === undefined || o.pct === null || o.pct === '' ? 0 : Number(o.pct)
            if (!Number.isFinite(pct)) throw new Error('ref.pct 须为数字（离散转模可省略，取 0）')
            const characterIdx = Number(o.characterIdx ?? 1)
            if (!Number.isInteger(characterIdx) || characterIdx < 1 || characterIdx > 3) {
                throw new Error('ref.characterIdx 须为 1-3')
            }
            const ref: ZoneRef = {
                characterIdx: characterIdx - 1,
                zoneId: targetZoneId,
                threshold: Number(o.threshold ?? 0),
                pct,
                ...(o.lower !== undefined ? { lower: Number(o.lower) } : {}),
                ...(o.upper !== undefined ? { upper: Number(o.upper) } : {}),
                ...(o.discrete !== undefined ? { discrete: !!o.discrete } : {}),
                ...(o.divisor !== undefined ? { divisor: Number(o.divisor) } : {}),
                ...(o.multiplier !== undefined ? { multiplier: Number(o.multiplier) } : {})
            }
            if (!set.zones.some((z) => z.zoneId === (zoneId as never))) addZoneToBuffSet(set.id, zoneId)
            setBuffSetZoneRef(set.id, zoneId, ref)
            finish()
            return { buffConf: args.buffConf, zoneId, ref, ...remapNote(remappedFrom, zoneId) }
        }
        if (action === 'remove_zone') {
            const set = resolveBuffConf(args.buffConf)
            const rawZoneId = str(args.zoneId)
            if (!rawZoneId) throw new Error('zoneId 不能为空')
            const { zoneId, remappedFrom } = normalizeZoneId(rawZoneId)
            if (!set.zones.some((z) => z.zoneId === (zoneId as never))) {
                throw new Error(`工程 Buff 配置无乘区：${zoneId}`)
            }
            removeZoneFromBuffSet(set.id, zoneId)
            finish()
            return { removed: zoneId, ...remapNote(remappedFrom, zoneId) }
        }
        if (action === 'get_zone_condition') {
            const set = resolveBuffConf(args.buffConf)
            const rawZoneId = str(args.zoneId)
            if (!rawZoneId) throw new Error('zoneId 不能为空')
            const { zoneId, remappedFrom } = normalizeZoneId(rawZoneId)
            if (!set.zones.some((z) => z.zoneId === (zoneId as never))) {
                throw new Error(`工程 Buff 配置无乘区：${zoneId}`)
            }
            const condition = getZoneCondition(set.id, zoneId) ?? null
            return {
                buffConf: args.buffConf,
                zoneId,
                label: actionLabel(zoneId),
                condition,
                summary: conditionSummary(condition as Record<string, unknown> | undefined),
                ...remapNote(remappedFrom, zoneId)
            }
        }
        if (action === 'set_zone_condition') {
            const set = resolveBuffConf(args.buffConf)
            const rawZoneId = str(args.zoneId)
            if (!rawZoneId) throw new Error('zoneId 不能为空')
            const { zoneId, remappedFrom } = normalizeZoneId(rawZoneId)
            if (!set.zones.some((z) => z.zoneId === (zoneId as never))) {
                throw new Error(`工程 Buff 配置无乘区：${zoneId}`)
            }
            const raw = args.condition
            if (!raw || typeof raw !== 'object') {
                setBuffSetZoneCondition(set.id, zoneId, null)
                finish()
                return { buffConf: args.buffConf, zoneId, cleared: true }
            }
            const o = raw as Record<string, unknown>
            const stripped: string[] = []
            for (const key of Object.keys(o)) {
                if (!(ZONE_CONDITION_KEYS as readonly string[]).includes(key)) stripped.push(key)
            }
            const condition: Record<string, unknown> = {}
            if (o.elements !== undefined) {
                if (!Array.isArray(o.elements)) throw new Error('condition.elements 须为属性名数组')
                const bad = o.elements.map((v) => str(v)).filter((v) => v && !ELEMENTS.includes(v as never))
                if (bad.length > 0) throw new Error(`无效伤害属性：${bad.join('/')}（可选：${ELEMENTS.join('/')}）`)
                condition.elements = o.elements.map((v) => str(v)).filter(Boolean)
            }
            if (o.damageTypes !== undefined) {
                if (!Array.isArray(o.damageTypes)) throw new Error('condition.damageTypes 须为伤害类型名数组')
                const bad = o.damageTypes.map((v) => str(v)).filter((v) => v && !DAMAGE_TYPES.includes(v as never))
                if (bad.length > 0) {
                    throw new Error(`无效伤害类型：${bad.join('/')}（可选：${DAMAGE_TYPES.join('/')}）`)
                }
                condition.damageTypes = o.damageTypes.map((v) => str(v)).filter(Boolean)
            }
            if (Object.keys(condition).length === 0) {
                throw new Error(
                    `须至少提供 elements 或 damageTypes${stripped.length > 0 ? `（${stripped.join('/')} 不能挂在乘区上，请用 set_rules 设置整块 Buff 规则）` : ''}`
                )
            }
            setBuffSetZoneCondition(set.id, zoneId, condition as never)
            finish()
            return {
                buffConf: args.buffConf,
                zoneId,
                label: actionLabel(zoneId),
                condition,
                strippedKeys: stripped,
                note: '类内「或」、类间「与」；不满足时仅该乘区不计入',
                ...remapNote(remappedFrom, zoneId)
            }
        }
        if (action === 'set_rules') {
            const set = resolveBuffConf(args.buffConf)
            const raw = args.rules
            if (raw === null || raw === undefined) {
                setBuffSetRules(set.id, null)
                finish()
                return { cleared: true }
            }
            if (!Array.isArray(raw)) throw new Error('rules 须为数组或 null')
            const rules: BuffRule[] = []
            for (const item of raw) {
                const normalized = normalizeRule(item)
                if (!normalized) throw new Error(`无法识别的规则：${JSON.stringify(item)}`)
                if (isRuleDraft(normalized)) throw new Error(`规则未填写完整：${JSON.stringify(item)}`)
                rules.push(normalized)
            }
            const cycle = cyclePathOf(getAllBuffConfs(), set.id, rules)
            if (cycle) throw new Error(`规则引用成环：${cycle.join(' → ')}`)
            setBuffSetRules(set.id, rules)
            finish()
            return { buffConf: args.buffConf, rules }
        }
        if (action === 'set_scope') {
            const set = resolveBuffConf(args.buffConf)
            if (args.scope === 'all' || str(args.scope) === 'all') {
                setBuffSetScope(set.id, 'all')
            } else if (Array.isArray(args.scope)) {
                const slots = args.scope.map((v) => Number(v))
                if (slots.length === 0 || slots.some((s) => !Number.isInteger(s) || s < 1 || s > 3)) {
                    throw new Error('scope 数组须为 1-3 的槽位列表')
                }
                setBuffSetScope(
                    set.id,
                    slots.map((s) => s - 1)
                )
            } else {
                throw new Error('scope 须为 all 或槽位数组')
            }
            finish()
            return { buffConf: args.buffConf, scope: args.scope }
        }
        if (action === 'import') {
            const entityType = str(args.entityType)
            const entityName = str(args.entityName)
            if (!entityType || !entityName) throw new Error('缺少 entityType 或 entityName')
            const entity = getBuffEntities().find((e) => e.entityType === entityType && e.entityName === entityName)
            if (!entity) throw new Error(`主页 Buff 集中未找到「${entityName}」（entityType=${entityType}）`)
            const items = buildEntityImportItems(entity, getActiveProject()?.team)
            const count = importBuffSets(items, -1, 3)
            finish()
            const ownerFound = items.some((it) => (it.ownerIdx ?? -1) >= 0)
            return {
                imported: count,
                ...(!ownerFound
                    ? { note: `当前队伍中未找到「${entityName}」，self 范围 Buff 不会生效，可先设置队伍后重新导入` }
                    : {})
            }
        }
        if (action === 'folder_create') {
            const name = str(args.name)
            if (!name || name.includes('\\')) throw new Error('文件夹名不能为空且不能含反斜杠')
            const tab = str(args.tab) === 'global' ? 'global' : 'nonGlobal'
            const id = createBuffTreeFolder(name, tab, str(args.parentFolderId) || null)
            if (!id) throw new Error('创建失败：同级重名、层级超限或当前不可编辑')
            finish()
            return { id, name }
        }
        if (action === 'folder_rename') {
            const folderId = str(args.folderId)
            const name = str(args.name)
            if (!folderId || !name || name.includes('\\')) throw new Error('参数无效')
            renameBuffTreeFolder(folderId, name)
            finish()
            return { id: folderId, name }
        }
        if (action === 'folder_delete') {
            const folderId = str(args.folderId)
            if (!folderId) throw new Error('缺少 folderId')
            if (!deleteBuffTreeFolder(folderId)) throw new Error('删除失败：文件夹不存在或属于全局树')
            finish()
            return { deleted: folderId }
        }
        if (action === 'folder_move') {
            const nodeId = str(args.nodeId)
            const target = str(args.targetFolderId) || null
            if (!nodeId) throw new Error('缺少 nodeId')
            if (!moveBuffTreeNode(nodeId, target)) throw new Error('移动失败：目标非法、层级超限或自嵌套')
            finish()
            return { moved: nodeId, targetFolderId: target }
        }
        if (action === 'folder_reorder') {
            const folderId = str(args.folderId)
            const delta = Number(args.delta) === 1 ? 1 : -1
            if (!folderId) throw new Error('缺少 folderId')
            moveBuffFolderSibling(folderId, delta)
            finish()
            return { folderId, delta }
        }
        throw new Error('未知 action')
    }
})

// ── table：拉表 ────────────────────────────────────────────────────────

const entryKind = (entry: ReturnType<typeof damageEntriesInOrder>[number]): '效应' | '处决' | '直伤' => {
    if (isEffectEntry(entry)) return '效应'
    if (isTuneFormula(entry.formula)) return '处决'
    return '直伤'
}

const tableEntriesView = () => {
    const positions = timelinePosMap()
    const nameById = new Map(getAllBuffConfs().map((b) => [b.id, b.name]))
    const entries = damageEntriesInOrder()
    return entries
        .map((entry, order) => ({
            entry,
            order,
            pos: positions.get(entry.sourceTimelineBlockId)
        }))
        .sort((a, b) => (a.pos ?? Number.POSITIVE_INFINITY) - (b.pos ?? Number.POSITIVE_INFINITY) || a.order - b.order)
        .map(({ entry }, i) => ({
            no: i + 1,
            id: entry.id,
            character: entry.character ?? '',
            displayName: entry.displayName,
            hitName: entry.hitName,
            ratioValue: entry.ratioValue,
            ratioUnit: entry.ratioUnit,
            damageElement: entry.damageElement,
            damageBaseType: entry.damageBaseType,
            damageTypes: [...getDamageTypesForEntry(entry.id)],
            kind: entryKind(entry),
            buffs: (getBuffSetIdsForEntry(entry.id) ?? []).map((id) => nameById.get(id) ?? id),
            pos: positions.get(entry.sourceTimelineBlockId) ?? null
        }))
}

defineTool('table', {
    description:
        '读取或修改当前工程拉表（calculation 阶段）。action=entries 获取伤害条目（按时间轴顺序，每项含序号 no、id、角色、显示名、倍率、属性、伤害类型、已绑 Buff 名）；action=rename_entry 修改伤害条目显示名（entry,name，空串恢复默认）；action=bind_buff 把一条工程 Buff 配置绑定到伤害条目（entry,buffConf 都填序号）；action=unbind_buff 解除绑定（entry,buffConf）；action=buff_sources 查看该条目受哪些跨角色 Buff 影响以及是否已绑定（entry）；action=history 查看撤销/重做状态；action=undo / action=redo 撤销或重做表格变更（只回退表格，不动排轴与词条）。**批量绑定建议在 script 里写代码循环调用本工具**；所有链所有阶的 Buff 都要绑定，不要因为条件不满足就不绑。',
    parameters: {
        type: 'object',
        properties: {
            action: {
                type: 'string',
                enum: [
                    'entries',
                    'rename_entry',
                    'bind_buff',
                    'unbind_buff',
                    'buff_sources',
                    'history',
                    'undo',
                    'redo'
                ],
                description: '操作类型（默认 entries）'
            },
            entry: { type: ['number', 'string'], description: '伤害条目序号（1 起）或 id' },
            name: { type: 'string', description: 'rename_entry 的新显示名（空串恢复默认）' },
            buffConf: { type: ['number', 'string'], description: '工程 Buff 配置序号（1 起）或 id' }
        }
    },
    handler: async (args, ctx) => {
        await tick()
        requireProject()
        const action = str(args.action) || 'entries'
        const write = ['rename_entry', 'bind_buff', 'unbind_buff', 'undo', 'redo'].includes(action)
        if (write) assertPhaseEditable('calculation')
        const finish = () => ctx.notifyCalc?.()
        if (action === 'entries') return { items: tableEntriesView() }
        if (action === 'rename_entry') {
            const entry = resolveDamageEntry(args.entry)
            const name = str(args.name)
            const ok = setDamageEntryDisplayName(entry.id, name)
            if (!ok) throw new Error('拉表阶段已锁定，请先解锁')
            finish()
            return { entry: args.entry, entryId: entry.id, displayName: name || entry.displayName }
        }
        if (action === 'bind_buff') {
            const entry = resolveDamageEntry(args.entry)
            const set = resolveBuffConf(args.buffConf)
            const ids = getBuffSetIdsForEntry(entry.id) ?? []
            if (ids.includes(set.id)) {
                return { alreadyBound: true, entry: args.entry, buffConf: args.buffConf, buffName: set.name }
            }
            setBuffSetIdsForEntry(entry.id, [...ids, set.id])
            finish()
            return { bound: true, entry: entry.displayName, buffConf: args.buffConf, buffName: set.name }
        }
        if (action === 'unbind_buff') {
            const entry = resolveDamageEntry(args.entry)
            const set = resolveBuffConf(args.buffConf)
            const ids = getBuffSetIdsForEntry(entry.id) ?? []
            if (!ids.includes(set.id)) {
                return { alreadyUnbound: true, entry: args.entry, buffConf: args.buffConf }
            }
            setBuffSetIdsForEntry(
                entry.id,
                ids.filter((id) => id !== set.id)
            )
            finish()
            return { unbound: true, entry: entry.displayName, buffConf: args.buffConf, buffName: set.name }
        }
        if (action === 'buff_sources') {
            const entry = resolveDamageEntry(args.entry)
            const sources = getPaneEffectSources(entry.id)
            const boundIds = new Set(getBuffSetIdsForEntry(entry.id) ?? [])
            const buffConfs = buffConfsInOrder()
            return {
                entry: args.entry,
                displayName: entry.displayName,
                character: entry.character ?? null,
                boundCount: boundIds.size,
                sources: Object.entries(sources).map(([buffId, src]) => {
                    const index = buffConfs.findIndex((b) => b.id === buffId)
                    const buff = index >= 0 ? buffConfs[index] : undefined
                    return {
                        buffConf: index >= 0 ? index + 1 : null,
                        name: buff?.name ?? null,
                        scope: buff?.scope ?? null,
                        refCharacterSlot: src.charIdx + 1,
                        refCharacter: getActiveProject()?.team[src.charIdx]?.character ?? null,
                        rewrittenPanelZones: src.zoneIds,
                        bound: boundIds.has(buffId)
                    }
                })
            }
        }
        if (action === 'history') {
            return { canUndo: canUndoTable(), canRedo: canRedoTable() }
        }
        if (action === 'undo') {
            const canUndo = canUndoTable()
            const done = undoTable()
            if (!done) {
                return {
                    undone: false,
                    reason: canUndo ? '当前环节已锁定，表格不可修改' : '没有可撤销的表格操作',
                    canUndo: canUndoTable(),
                    canRedo: canRedoTable()
                }
            }
            finish()
            return { undone: true, canUndo: canUndoTable(), canRedo: canRedoTable() }
        }
        if (action === 'redo') {
            const canRedo = canRedoTable()
            const done = redoTable()
            if (!done) {
                return {
                    redone: false,
                    reason: canRedo ? '当前环节已锁定，表格不可修改' : '没有可重做的表格操作',
                    canUndo: canUndoTable(),
                    canRedo: canRedoTable()
                }
            }
            finish()
            return { redone: true, canUndo: canUndoTable(), canRedo: canRedoTable() }
        }
        throw new Error('未知 action')
    }
})
