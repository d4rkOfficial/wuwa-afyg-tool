import type { EntryModeSubject } from '$lib/result/entry-mode'
import { defaultCritModeOf } from '$lib/result/entry-mode'
import {
    BASE_STAT_EFFECT,
    BASE_STAT_TUNE,
    DAMAGE_TYPE_EFFECT,
    SKILL_TYPE_EFFECT,
    SKILL_TYPE_TUNE_BREAK,
    SKILL_TYPE_TUNE_RESPONSE
} from '$lib/consts/game-terms'
import { parseValueString } from '$lib/utils/parse-value-string'
import { asRecord, isRecord } from './shared'

const stringOf = (value: unknown): string => (typeof value === 'string' ? value : '')

const overrideCritBuffIds = (buffs: readonly unknown[]): Set<string> => {
    const out = new Set<string>()
    for (const raw of buffs) {
        const buff = asRecord(raw)
        if (typeof buff.id !== 'string' || !Array.isArray(buff.zones)) continue
        const hasCritRateOverride = buff.zones.some((zone): boolean => {
            const record = asRecord(zone)
            return record.zoneId === 'critRate' && record.override === true
        })
        if (hasCritRateOverride) out.add(buff.id)
    }
    return out
}

/**
 * @desc 收集旧版结果页里「效应 / 角色处决 / 响应」的伤害条目，并标记每条是否绑定了覆盖暴击率 Buff。
 *
 * 条目 ID 生成顺序与拉表条目构建器一致（含同名 ID 的 #2/#3 去重），
 * 这样迁移后的 analysis 列表可以直接与结果条目 id 对齐。仅返回按新规则默认不暴击的条目。
 */
export const legacyEntryModeTargetsOf = (input: {
    timeline: unknown
    bindings: Record<string, unknown>
    buffs: readonly unknown[]
}): Map<string, boolean> => {
    const timeline = asRecord(input.timeline)
    const blocks = Array.isArray(timeline.damageBlocks) ? timeline.damageBlocks : []
    const used = new Set<string>()
    const takeId = (base: string): string => {
        if (!used.has(base)) {
            used.add(base)
            return base
        }
        let n = 2
        while (used.has(`${base}#${n}`)) n++
        const id = `${base}#${n}`
        used.add(id)
        return id
    }
    const targets = new Map<string, EntryModeSubject>()
    const recordIfDefaultNoCrit = (subject: EntryModeSubject): void => {
        if (defaultCritModeOf(subject) === 'noCrit') targets.set(subject.id, subject)
    }

    for (const blockRaw of blocks) {
        const db = asRecord(blockRaw)
        const dbId = stringOf(db.id)
        const hits = Array.isArray(db.skillHits) ? db.skillHits : []
        for (const hitRaw of hits) {
            const hit = asRecord(hitRaw)
            const comps = parseValueString(stringOf(hit.ratio))
            let contextBaseType = '攻击'
            for (let i = comps.length - 1; i >= 0; i--) {
                const comp = comps[i]!
                if (comp.flatValue !== undefined) continue
                if (!comp.implicitSuffix) {
                    contextBaseType = comp.baseType
                    break
                }
            }
            const baseTypes: string[] = []
            let flatTotal = 0
            for (const comp of comps) {
                if (comp.flatValue !== undefined) {
                    flatTotal += comp.flatValue
                    continue
                }
                const resolvedType = comp.implicitSuffix ? contextBaseType : comp.baseType
                if (!baseTypes.includes(resolvedType)) baseTypes.push(resolvedType)
            }
            const skillType = stringOf(hit.skillType)
            const hitName = stringOf(hit.hitName)
            const damageTypes = Array.isArray(hit.damageTypes)
                ? hit.damageTypes.filter((item): item is string => typeof item === 'string')
                : undefined
            const character = stringOf(hit.character)
            for (const baseType of baseTypes) {
                const id = takeId(`${dbId}-${skillType}|${hitName}#${baseType}`)
                recordIfDefaultNoCrit({
                    id,
                    formula:
                        baseType === BASE_STAT_EFFECT ? 'effect' : baseType === BASE_STAT_TUNE ? 'tuneBreak' : 'direct',
                    baseUnit: baseType,
                    damageTypes,
                    character,
                    skillType
                })
            }
            if (flatTotal > 0) {
                const id = takeId(`${dbId}-${skillType}|${hitName}#固定`)
                recordIfDefaultNoCrit({
                    id,
                    formula: 'direct',
                    baseUnit: '固定',
                    damageTypes,
                    character,
                    skillType
                })
            }
        }
        const nonDirects = Array.isArray(db.nonDirectEntries) ? db.nonDirectEntries : []
        for (const ndRaw of nonDirects) {
            const nd = asRecord(ndRaw)
            const category = stringOf(nd.category)
            const name = stringOf(nd.name)
            const responders = Array.isArray(nd.responders) ? nd.responders : []
            if (category === '响应') {
                for (const responderRaw of responders) {
                    if (typeof responderRaw !== 'string' && typeof responderRaw !== 'number') continue
                    const responder = String(responderRaw)
                    const id = takeId(`${dbId}-nd|${name}#${responder}`)
                    recordIfDefaultNoCrit({
                        id,
                        formula: 'tuneBreak',
                        baseUnit: BASE_STAT_TUNE,
                        skillType: SKILL_TYPE_TUNE_RESPONSE,
                        damageTypes: ['处决'],
                        character: responder
                    })
                }
            } else if (category === '处决') {
                const character = responders.length > 0 ? String(responders[0] ?? '') : ''
                const id = takeId(`${dbId}-nd|${name}`)
                recordIfDefaultNoCrit({
                    id,
                    formula: 'tuneBreak',
                    baseUnit: BASE_STAT_TUNE,
                    skillType: SKILL_TYPE_TUNE_BREAK,
                    damageTypes: ['处决'],
                    character
                })
            } else if (category === '效应') {
                if (name === '电磁爆发') continue
                const id = takeId(`${dbId}-nd|${name}`)
                recordIfDefaultNoCrit({
                    id,
                    formula: 'effect',
                    baseUnit: BASE_STAT_EFFECT,
                    skillType: SKILL_TYPE_EFFECT,
                    damageTypes: [DAMAGE_TYPE_EFFECT],
                    character: ''
                })
            }
        }
    }

    const overrideBuffs = overrideCritBuffIds(input.buffs)
    const bindings = isRecord(input.bindings) ? input.bindings : {}
    const out = new Map<string, boolean>()
    for (const id of targets.keys()) {
        const bound = bindings[id]
        const hasOverride =
            Array.isArray(bound) && bound.some((buffId) => typeof buffId === 'string' && overrideBuffs.has(buffId))
        out.set(id, hasOverride)
    }
    return out
}
