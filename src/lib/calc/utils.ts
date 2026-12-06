import type { ResultEntry } from './result.types'

export const DAMAGE_TYPE_CATEGORIES = [
    '普攻',
    '重击',
    '共鸣技能',
    '共鸣解放',
    '变奏技能',
    '延奏技能',
    '声骸技能',
    '协同',
    '效应',
    '处决',
    '其它'
] as const

export type DamageTypeCategory = (typeof DAMAGE_TYPE_CATEGORIES)[number]

export const TYPE_COLORS: Record<DamageTypeCategory, string> = {
    普攻: 'var(--theme-type-普攻)',
    重击: 'var(--theme-type-重击)',
    共鸣技能: 'var(--theme-type-共鸣技能)',
    共鸣解放: 'var(--theme-type-共鸣解放)',
    变奏技能: 'var(--theme-type-变奏技能)',
    延奏技能: 'var(--theme-type-延奏技能)',
    声骸技能: 'var(--theme-type-声骸技能)',
    协同: 'var(--theme-type-协同)',
    效应: 'var(--theme-type-效应)',
    处决: 'var(--theme-type-处决)',
    其它: 'var(--theme-type-其它)'
}

const FULL_TO_CATEGORY: Record<string, DamageTypeCategory> = {
    普攻伤害: '普攻',
    重击伤害: '重击',
    共鸣技能伤害: '共鸣技能',
    共鸣解放伤害: '共鸣解放',
    变奏技能伤害: '变奏技能',
    延奏技能伤害: '延奏技能',
    声骸技能伤害: '声骸技能',
    协同攻击伤害: '协同',
    效应伤害: '效应',
    处决: '处决'
}

export interface DirectDamageTypeSlice {
    label: string
    value: number
    pct: number
    color: string
}

export interface DirectDamageByType {
    character: string
    total: number
    slices: DirectDamageTypeSlice[]
}

/** @desc 组合类别颜色：等权混合所有构成类型颜色 */
function combinedColor(cats: DamageTypeCategory[]): string {
    if (cats.length === 0) return TYPE_COLORS['其它']
    if (cats.length === 1) return TYPE_COLORS[cats[0]]
    const parts = cats.map((category) => `${TYPE_COLORS[category]} ${(100 / cats.length).toFixed(2)}%`)
    return `color-mix(in srgb, ${parts.join(', ')})`
}

/**
 * @desc 直伤按类型占比（仅含角色来源、非纯效应的直伤）。
 * 单一类型计入自身类别；同时属于多个类型（a&b…）的伤害独立成「a&b」组合类别，不分摊进各单一类型。
 */
export function aggregateDirectDamageByType(entries: ResultEntry[]): DirectDamageByType[] {
    const result: DirectDamageByType[] = []
    const indexMap = new Map<string, number>()
    const sliceMaps: Map<string, { value: number; cats: DamageTypeCategory[] }>[] = []

    for (const e of entries) {
        // 排除：无伤害类型、纯效应条目（baseUnit === '效应系数'，无角色来源）、无角色来源直伤（无名组不生成）；
        // 「视为效应」的直伤（有角色、baseUnit 非效应系数）保留
        if (e.damageTypes.length === 0 || e.baseUnit === '效应系数' || !e.character) continue
        let idx = indexMap.get(e.character)
        if (idx === undefined) {
            idx = result.length
            indexMap.set(e.character, idx)
            result.push({ character: e.character, total: 0, slices: [] })
            sliceMaps.push(new Map())
        }
        const agg = result[idx]
        const sm = sliceMaps[idx]
        // 按类别顺序去重排序；多类型拼接「a&b」组合标签
        const cats = [...new Set(e.damageTypes.map((dt) => FULL_TO_CATEGORY[dt] ?? '其它'))].sort(
            (a, b) => DAMAGE_TYPE_CATEGORIES.indexOf(a) - DAMAGE_TYPE_CATEGORIES.indexOf(b)
        )
        const label = cats.length > 1 ? cats.join('&') : cats[0]
        const existing = sm.get(label)
        if (existing) existing.value += e.totalDamage
        else sm.set(label, { value: e.totalDamage, cats })
        agg.total += e.totalDamage
    }

    for (let i = 0; i < result.length; i++) {
        result[i].slices = [...sliceMaps[i].entries()].map(([label, { value, cats }]) => ({
            label,
            value,
            pct: result[i].total > 0 ? (value / result[i].total) * 100 : 0,
            color: cats.length > 1 ? combinedColor(cats) : TYPE_COLORS[cats[0] ?? '其它']
        }))
        result[i].slices.sort((a, b) => b.value - a.value)
    }

    return result
}
