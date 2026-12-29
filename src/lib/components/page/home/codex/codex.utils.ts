import { actionLabel, actionRefLabel, actionUnit } from '$knowledge/display'
import { DAMAGE_TYPE_SHORT } from '$knowledge/data/game-terms'
import type { BuffRule } from '$lib/calc/calculation.types'
import {
    ENTITY_TYPE_LABELS,
    SCOPE_LABELS,
    categoryOfType,
    type BuffLibraryBuff,
    type BuffLibraryEntity,
    type BuffLibraryZone,
    type BuffEntityType
} from '$lib/data/buff-library.svelte'
import { buffFolderPath, buffLeafName } from '$lib/buff/name'

export type CodexType = 'character' | 'weapon' | 'echo' | 'echo-set'

/** @desc 图鉴纠错目标：entity=实体 info 编辑页，buff=Buff 集编辑页 */
export type CodexCorrectionKind = 'entity' | 'buff'

/**
 * @desc 图鉴纠错跳转的工坊编辑页深链。edit 路由会读取 entity/name 参数并初始选中对应实体；
 *  buff 集的 echo-set 会在编辑页展开为该名字下的各件数。路径不含工坊域名，由 iframe 组件拼上默认工坊。
 */
export function codexCorrectionPath(kind: CodexCorrectionKind, type: CodexType, name: string): string {
    const page = kind === 'entity' ? '/edit/entity-infos' : '/edit/buff-sets'
    return `${page}?entity=${encodeURIComponent(type)}&name=${encodeURIComponent(name)}`
}

export interface EntityItem {
    name: string
    star?: number
    element?: string
    weaponType?: string
    cost?: number
    pieces?: number[]
    sets?: string[]
}

export interface BuffRow {
    key: string
    entityType: BuffEntityType
    entityName: string
    piece: string
    folder: string
    leaf: string
    buff: BuffLibraryBuff
}

export interface BuffGroup {
    key: string
    title: string
    order: number
    rows: BuffRow[]
}

export interface BuffOwnerLabels {
    /** @desc 实体自身的称呼：角色用角色名，武器 / 声骸 / 套装用装备者 */
    self: string
    /** @desc 本次伤害所属角色的称呼 */
    active: string
}

export const ownerLabelsOf = (entityType: BuffEntityType, entityName: string): BuffOwnerLabels => ({
    self: entityType === 'character' ? entityName || '角色名称' : '装备者',
    active: '出伤者'
})

const PIECE_LABEL: Record<string, string> = {
    '1set': '1 件套',
    '2set': '2 件套',
    '3set': '3 件套',
    '4set': '4 件套',
    '5set': '5 件套'
}

export const pieceLabel = (type: BuffEntityType): string => PIECE_LABEL[type] ?? ENTITY_TYPE_LABELS[type]

export const scopeText = (scope: BuffLibraryBuff['scope']): string => (scope ? (SCOPE_LABELS[scope] ?? scope) : '通用')

const refOwnerText = (owner: string | undefined, labels: BuffOwnerLabels): string =>
    owner === 'active' ? labels.active : labels.self

const opText: Record<string, string> = { gt: '>', ge: '≥', lt: '<', le: '≤', eq: '=' }

const valueUnit = (zoneId: string, value: number): string => (actionUnit(zoneId) === '%' ? `${value}%` : String(value))

const unitText = (zoneId: string): string => (actionUnit(zoneId) === '%' ? '%' : '点')

/** @desc Buff 级规则 → 一行可读条件 */
export const ruleText = (rule: BuffRule, labels: BuffOwnerLabels = { self: '本角色', active: '出伤者' }): string => {
    const who = (charIdx: number): string => (charIdx < 0 ? labels.active : labels.self)
    switch (rule.kind) {
        case 'chain':
            return `${who(rule.charIdx)} 共鸣链 ≥ ${rule.min}`
        case 'refinement':
            return `${who(rule.charIdx)} 武器精炼 ≥ ${rule.min} 阶`
        case 'damageNameRegex':
            return rule.pattern ? `伤害名匹配 /${rule.pattern}/` : '伤害名匹配（空）'
        case 'zoneCompare':
            return `${who(rule.charIdx)} ${actionLabel(rule.zone)} ${
                opText[rule.op] ?? rule.op
            } ${valueUnit(rule.zone, rule.value)}`
        case 'enemyType':
            return `敌人类型：${rule.types.join(' / ')}`
        case 'buffActive':
            return `依赖 ${rule.buffIds.length} 个 Buff`
        default:
            return ''
    }
}

/** @desc 伤害类型全名 → 短标签（空数组 → 空串） */
export const damageTypeText = (types: readonly string[] | undefined): string =>
    (types ?? []).map((type) => DAMAGE_TYPE_SHORT[type] ?? type).join(' / ')

/** @desc 乘区级条件（属性 / 伤害类型）→ 短标签 */
export const zoneConditionText = (zone: BuffLibraryZone): string[] => {
    const out: string[] = []
    if (zone.condition?.elements?.length) out.push(`属性：${zone.condition.elements.join(' / ')}`)
    if (zone.condition?.damageTypes?.length) {
        out.push(`伤害类型：${zone.condition.damageTypes.map((type) => DAMAGE_TYPE_SHORT[type] ?? type).join(' / ')}`)
    }
    return out
}

/** @desc 乘区贡献 → 可读效果 */
export interface ZoneRefInfo {
    owner: string
    sourceLabel: string
    sourceUnit: string
    targetLabel: string
    targetUnit: string
    mode: 'linear' | 'discrete'
    pct: number
    divisor: number
    multiplier: number
    threshold?: number
    lower?: number
    upper?: number
}

/** @desc 转模（引用）的结构化信息，供图鉴面板按标签展示 */
export const zoneRefInfo = (zone: BuffLibraryZone, labels: BuffOwnerLabels): ZoneRefInfo | null => {
    const ref = zone.ref
    if (!ref) return null
    const discrete = ref.discrete === true
    return {
        owner: refOwnerText(ref.refOwner, labels),
        sourceLabel: actionRefLabel(ref.targetZoneId),
        sourceUnit: unitText(ref.targetZoneId),
        targetLabel: actionLabel(zone.zoneId),
        targetUnit: unitText(zone.zoneId),
        mode: discrete ? 'discrete' : 'linear',
        pct: ref.pct,
        divisor: ref.divisor ?? 1,
        multiplier: ref.multiplier ?? 1,
        ...(ref.threshold !== undefined && ref.threshold !== 0 ? { threshold: ref.threshold } : {}),
        ...(ref.lower !== undefined ? { lower: ref.lower } : {}),
        ...(ref.upper !== undefined ? { upper: ref.upper } : {})
    }
}

/** @desc 普通乘区数值（带单位） */
export const zoneValueText = (zone: BuffLibraryZone): string => valueUnit(zone.zoneId, zone.value)

/** @desc 乘区贡献 → 可读效果 */
export const zoneText = (
    zone: BuffLibraryZone,
    labels: BuffOwnerLabels = { self: '本角色', active: '出伤者' }
): string => {
    const label = actionLabel(zone.zoneId)
    if (zone.ref) {
        const ref = zone.ref
        const base = `转模 ${refOwnerText(ref.refOwner, labels)}的「${actionRefLabel(ref.targetZoneId)}」${
            ref.discrete
                ? `每 ${ref.divisor ?? 1}${unitText(ref.targetZoneId)} → ${ref.multiplier ?? 1}${unitText(zone.zoneId)}`
                : `${ref.pct}%`
        }`
        const clamp =
            ref.lower !== undefined || ref.upper !== undefined
                ? `（${ref.lower ?? '-∞'}${unitText(zone.zoneId)} ~ ${ref.upper ?? '+∞'}${unitText(zone.zoneId)}）`
                : ''
        const threshold =
            ref.threshold !== undefined && ref.threshold !== 0
                ? `，超过 ${ref.threshold}${unitText(ref.targetZoneId)} 的部分`
                : ''
        return `${label}：${base}${threshold}${clamp}`
    }
    return `${label} ${valueUnit(zone.zoneId, zone.value)}`
}

/** @desc 某实体的相关 Buff；套装按件数保留为独立条目 */
export const collectBuffRows = (entities: BuffLibraryEntity[], type: CodexType, name: string): BuffRow[] => {
    const rows: BuffRow[] = []
    const seen = new Set<string>()
    for (const entity of entities) {
        const match =
            type === 'echo-set'
                ? categoryOfType(entity.entityType) === 'set' && entity.entityName === name
                : entity.entityType === type && entity.entityName === name
        if (!match) continue
        for (const buff of entity.buffs) {
            const key = `${entity.entityType}|${buff.buffName}`
            if (seen.has(key)) continue
            seen.add(key)
            const path = buffFolderPath(buff.buffName)
            rows.push({
                key,
                entityType: entity.entityType,
                entityName: entity.entityName,
                piece: pieceLabel(entity.entityType),
                folder: path.join('\\') || '未分组',
                leaf: buffLeafName(buff.buffName) || buff.buffName,
                buff
            })
        }
    }
    return rows
}

const chainMinOf = (row: BuffRow): number => {
    const rule = row.buff.rules?.find((item) => item.kind === 'chain')
    return rule ? Math.max(0, rule.min) : 0
}

const refinementMinOf = (row: BuffRow): number => {
    const rule = row.buff.rules?.find((item) => item.kind === 'refinement')
    return rule ? Math.max(1, rule.min) : 1
}

const setPiecesOf = (row: BuffRow): number => {
    const match = /^(\d)set$/.exec(row.entityType)
    return match ? Number(match[1]) : 0
}

/** @desc Buff 分组：角色按链（本体 / 各链）、武器按精炼阶、套装按件数、声骸按文件夹 */
export const groupBuffRows = (rows: readonly BuffRow[], type: CodexType): BuffGroup[] => {
    const map = new Map<string, BuffGroup>()
    const push = (key: string, title: string, order: number, row: BuffRow) => {
        const group = map.get(key) ?? { key, title, order, rows: [] }
        group.rows.push(row)
        map.set(key, group)
    }
    for (const row of rows) {
        if (type === 'character') {
            const min = chainMinOf(row)
            push(`chain:${min}`, min === 0 ? '本体' : `${min} 链`, min, row)
        } else if (type === 'weapon') {
            const min = refinementMinOf(row)
            push(`refine:${min}`, `${min} 阶`, min, row)
        } else if (type === 'echo-set') {
            const pieces = setPiecesOf(row)
            push(`set:${pieces}`, pieces ? `${pieces} 件套` : row.piece, pieces, row)
        } else {
            push(`folder:${row.folder}`, row.folder, 0, row)
        }
    }
    return [...map.values()].sort((a, b) => a.order - b.order || a.title.localeCompare(b.title, 'zh-Hans-CN'))
}
