/**
 * @desc Buff 卡片上的简要摘要：内部作用与生效条件，供增益列表卡片直接展示。
 * 只做展示，不参与计算；完整条件仍由 Buff 规则与乘区条件真源表达。
 */
import type { BuffConf, BuffZoneValue } from '$lib/calc/calculation.types'
import { describeZoneConditionBadge } from '$lib/calc/condition'
import { actionLabel, actionUnit } from '$lib/calc/display-meta'
import { describeRules } from '$lib/calc/rules'

export interface BuffCardSummary {
    effect: string
    condition: string
}

const zoneEffectText = (zone: BuffZoneValue): string => {
    const label = actionLabel(zone.zoneId)
    if (zone.ref) return label + ' 引用'
    const unit = actionUnit(zone.zoneId) === '%' ? '%' : ''
    return label + ' +' + zone.value + unit
}

const scopeText = (scope: BuffConf['scope'], teamNames: readonly string[]): string => {
    if (scope === 'all') return '通用'
    if (scope.length === 0) return '仅效应'
    if (scope.length === 3 && [0, 1, 2].every((index) => scope.includes(index))) return '全队'
    return scope.map((index) => teamNames[index] || '角色 ' + (index + 1)).join('、')
}

export const summarizeBuffCard = (buff: BuffConf, teamNames: readonly string[]): BuffCardSummary => {
    const zones = buff.zones ?? []
    const shown = zones.slice(0, 3).map(zoneEffectText)
    const effect =
        shown.length === 0 ? '无乘区效果' : shown.join('、') + (zones.length > 3 ? ' 等 ' + zones.length + ' 项' : '')
    const conditions: string[] = []
    if (buff.rules && buff.rules.length > 0) {
        conditions.push(
            describeRules(buff.rules, {
                slotName: (index) => teamNames[index] || '角色 ' + (index + 1)
            })
        )
    }
    const seen = new Set<string>()
    for (const zone of zones) {
        const badge = describeZoneConditionBadge(zone.condition)
        if (badge && !seen.has(badge)) {
            seen.add(badge)
            conditions.push(badge)
        }
    }
    return {
        effect,
        condition: scopeText(buff.scope, teamNames) + (conditions.length > 0 ? ' · ' + conditions.join('；') : '')
    }
}
