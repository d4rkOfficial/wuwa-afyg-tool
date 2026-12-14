import { actionLabel, actionUnit } from '$lib/calc/display-meta'
import { DAMAGE_TYPE_SHORT } from '$lib/consts/game-terms'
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
    piece: string
    folder: string
    leaf: string
    buff: BuffLibraryBuff
}

const PIECE_LABEL: Record<string, string> = {
    '1set': '1 件套',
    '2set': '2 件套',
    '3set': '3 件套',
    '4set': '4 件套',
    '5set': '5 件套'
}

export const pieceLabel = (type: BuffEntityType): string => PIECE_LABEL[type] ?? ENTITY_TYPE_LABELS[type]

export const scopeText = (scope: BuffLibraryBuff['scope']): string => (scope ? (SCOPE_LABELS[scope] ?? scope) : '通用')

const ownerText = (owner: string | undefined): string => {
    if (owner === 'active') return '出伤者'
    if (owner === 'owner') return '装备者'
    return '本角色'
}

const opText: Record<string, string> = { gt: '>', ge: '≥', lt: '<', le: '≤', eq: '=' }

const valueUnit = (zoneId: string, value: number): string => (actionUnit(zoneId) === '%' ? `${value}%` : String(value))

/** @desc Buff 级规则 → 一行可读条件 */
export const ruleText = (rule: BuffRule): string => {
    switch (rule.kind) {
        case 'chain':
            return `${rule.charIdx < 0 ? '出伤者' : `${rule.charIdx + 1} 号位`} 共鸣链 ≥ ${rule.min}`
        case 'refinement':
            return `${rule.charIdx < 0 ? '出伤者' : `${rule.charIdx + 1} 号位`} 武器精炼 ≥ ${rule.min}`
        case 'damageNameRegex':
            return rule.pattern ? `伤害名匹配 /${rule.pattern}/` : '伤害名匹配（空）'
        case 'zoneCompare':
            return `${actionLabel(rule.zone)} ${opText[rule.op] ?? rule.op} ${valueUnit(rule.zone, rule.value)}`
        case 'enemyType':
            return `敌人类型：${rule.types.join(' / ')}`
        case 'buffActive':
            return `依赖 ${rule.buffIds.length} 个 Buff`
        default:
            return ''
    }
}

/** @desc 技能类型 → mdi 图标（未收录的类型回退到通用图标） */
const SKILL_TYPE_ICONS: Record<string, string> = {
    常态攻击: 'mdi:sword',
    共鸣技能: 'mdi:flash-outline',
    共鸣解放: 'mdi:lightning-bolt',
    共鸣回路: 'mdi:sync',
    变奏技能: 'mdi:swap-horizontal',
    延奏技能: 'mdi:transit-connection-variant',
    谐度破坏: 'mdi:speedometer'
}

export const skillTypeIcon = (type: string): string => SKILL_TYPE_ICONS[type] ?? 'mdi:shape-outline'

/** @desc 伤害类型（上游全名）→ mdi 图标；多类型取首个已收录项 */
const DAMAGE_TYPE_ICONS: Record<string, string> = {
    普攻伤害: 'mdi:sword',
    重击伤害: 'mdi:speedometer',
    共鸣技能伤害: 'mdi:flash-outline',
    共鸣解放伤害: 'mdi:lightning-bolt',
    声骸技能伤害: 'mdi:circle-double',
    变奏技能伤害: 'mdi:swap-horizontal',
    延奏技能伤害: 'mdi:transit-connection-variant',
    协同攻击伤害: 'mdi:account-group-outline',
    效应伤害: 'mdi:fire',
    处决: 'mdi:skull-outline',
    其它类型伤害: 'mdi:shape-outline'
}

export const damageTypeIcon = (types: readonly string[] | undefined): string =>
    (types ?? []).reduce<string | null>((icon, type) => icon ?? DAMAGE_TYPE_ICONS[type] ?? null, null) ??
    'mdi:shield-alert-outline'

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
export const zoneText = (zone: BuffLibraryZone): string => {
    const label = actionLabel(zone.zoneId)
    if (zone.ref) {
        const ref = zone.ref
        const base = `引用 ${ownerText(ref.refOwner)}的「${actionLabel(ref.targetZoneId)}」${ref.pct}%`
        const clamp =
            ref.lower !== undefined || ref.upper !== undefined ? `（${ref.lower ?? '-∞'} ~ ${ref.upper ?? '+∞'}）` : ''
        const discrete = ref.discrete ? `，离散 ÷${ref.divisor ?? 1} ×${ref.multiplier ?? 1}` : ''
        return `${label}：${base}${clamp}${discrete}`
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
                piece: pieceLabel(entity.entityType),
                folder: path.join('\\') || '未分组',
                leaf: buffLeafName(buff.buffName) || buff.buffName,
                buff
            })
        }
    }
    return rows
}

/** @desc 相关 Buff 的搜索过滤（名称 / 文件夹 / 乘区 / 条件） */
export const buffMatchesQuery = (row: BuffRow, query: string): boolean => {
    const q = query.trim()
    if (!q) return true
    const haystack = [
        row.leaf,
        row.folder,
        row.piece,
        ...row.buff.zones.map((zone) => `${actionLabel(zone.zoneId)} ${zoneText(zone)}`),
        ...(row.buff.rules ?? []).map(ruleText)
    ].join(' ')
    return haystack.includes(q)
}
