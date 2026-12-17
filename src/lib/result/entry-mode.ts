import type { ResultEntry } from '$lib/calc/result.types'
import {
    BASE_STAT_EFFECT,
    BASE_STAT_TUNE,
    DAMAGE_TYPE_EFFECT,
    SKILL_TYPE_TUNE_BREAK,
    SKILL_TYPE_TUNE_RESPONSE
} from '$lib/consts/game-terms'

/**
 * @desc 结果页伤害条目的暴击展示模式。
 *
 * 默认值由条目类型决定：效应伤害、角色造成的处决与响应伤害默认不暴击；
 * 其余条目默认期望。用户可对任意条目选择期望、凹暴、不暴、未命中。
 */
export type EntryMode = 'expected' | 'rig' | 'noCrit' | 'miss'
export type EntryCritMode = Exclude<EntryMode, 'miss'>

export interface EntryModeIds {
    rigCritEntryIds?: readonly string[]
    noCritEntryIds?: readonly string[]
    missEntryIds?: readonly string[]
    /** @desc 对默认不暴击条目的显式「期望」覆盖 */
    expectEntryIds?: readonly string[]
}

export type EntryModeSubject = Pick<ResultEntry, 'id'> & {
    formula?: string
    baseUnit?: string
    damageTypes?: readonly string[]
    character?: string | null
    skillType?: string
}

/** @desc 效应伤害：效应结算或任何标记为效应伤害的条目 */
export const isEffectDamageEntry = (entry: EntryModeSubject): boolean =>
    entry.formula === 'effect' ||
    entry.baseUnit === BASE_STAT_EFFECT ||
    (entry.damageTypes?.includes(DAMAGE_TYPE_EFFECT) ?? false)

/** @desc 角色造成的处决与响应伤害（偏谐系数条目且存在出伤角色） */
export const isCharacterExecutionOrResponse = (entry: EntryModeSubject): boolean =>
    Boolean(entry.character) &&
    (entry.formula === 'tuneBreak' ||
        entry.formula === 'constantTune' ||
        entry.skillType === SKILL_TYPE_TUNE_RESPONSE ||
        entry.skillType === SKILL_TYPE_TUNE_BREAK ||
        (entry.baseUnit?.startsWith(BASE_STAT_TUNE) ?? false) ||
        (entry.damageTypes?.includes('处决') ?? false))

/** @desc 条目未显式选择模式时的默认暴击展示模式 */
export const defaultCritModeOf = (entry: EntryModeSubject): EntryCritMode =>
    isEffectDamageEntry(entry) || isCharacterExecutionOrResponse(entry) ? 'noCrit' : 'expected'

/**
 * @desc 实际生效的「不暴」ID 集合：合并显式不暴与默认不暴条目，
 * 并让显式期望、凹暴、未命中优先覆盖默认值。
 */
export const effectiveNoCritIds = (entries: readonly EntryModeSubject[], ids: EntryModeIds): string[] => {
    const excluded = new Set([
        ...(ids.rigCritEntryIds ?? []),
        ...(ids.missEntryIds ?? []),
        ...(ids.expectEntryIds ?? [])
    ])
    const result = new Set(ids.noCritEntryIds ?? [])
    for (const entry of entries) {
        if (defaultCritModeOf(entry) === 'noCrit') result.add(entry.id)
    }
    for (const id of excluded) result.delete(id)
    return [...result]
}

/** @desc 解析单条目的最终模式（未命中 > 凹暴 > 不暴 > 期望） */
export const resolveEntryMode = (
    entry: EntryModeSubject,
    ids: EntryModeIds,
    effectiveNoCrit?: ReadonlySet<string>
): EntryMode => {
    if ((ids.missEntryIds ?? []).includes(entry.id)) return 'miss'
    if ((ids.rigCritEntryIds ?? []).includes(entry.id)) return 'rig'
    const noCrit = effectiveNoCrit ? effectiveNoCrit.has(entry.id) : effectiveNoCritIds([entry], ids).includes(entry.id)
    return noCrit ? 'noCrit' : 'expected'
}

/** @desc 把模式应用到引擎结果条目：只改展示伤害，不改凹暴/不暴理论列与原始期望 */
export const applyEntryModes = (sourceEntries: ResultEntry[], ids: EntryModeIds): ResultEntry[] => {
    const effectiveNoCrit = new Set(effectiveNoCritIds(sourceEntries, ids))
    return sourceEntries.map((entry) => {
        const mode = resolveEntryMode(entry, ids, effectiveNoCrit)
        if (mode === 'miss') {
            return { ...entry, expectedPerHit: 0, totalDamage: 0, totalDamageRaw: 0 }
        }
        if (mode === 'rig') {
            return { ...entry, expectedPerHit: entry.critPerHit, totalDamage: entry.critPerHit }
        }
        if (mode === 'noCrit') {
            return { ...entry, expectedPerHit: entry.nonCritPerHit, totalDamage: entry.nonCritPerHit }
        }
        return entry
    })
}
