import { browser } from '$app/environment'
import { dbGet, dbSet } from './db'
import { workshopFetch } from '$lib/api/client'
import { getWWVersion } from '$lib/api/client-version'
import { getShareBase } from './workshop.svelte'
import { DEFAULT_WORKSHOP_BASE } from '$lib/api/consts'
import { ZONE_MAP, ZONE_NO_REF_IDS, resolveZoneId } from '$lib/calc/calculation.consts'
import { normalizeZoneCondition } from '$lib/calc/condition'
import { normalizeRules, rulesFromLegacyCondition } from '$lib/calc/rules'
import { sanitizeLibraryRules, sanitizeRefOwner, type LibraryRefOwner } from '$lib/buff/library-condition'
import type { BuffCondition, BuffRule } from '$lib/calc/calculation.types'
import { CHAIN_MAX, REFINE_MAX } from '$lib/consts/game-terms'
import { buffFolderPath, clampBuffPathName, isLeafNameValid, sanitizeLeafName } from '$lib/buff/name'

export type BuffEntityType = 'character' | 'weapon' | 'echo' | '1set' | '2set' | '3set' | '4set' | '5set'

export type BuffLibraryScope = 'self' | 'self_except' | 'team' | 'team_only' | 'effect_only'

export { CHAIN_MAX, REFINE_MAX }

export interface BuffLibraryGateCondition {
    chains?: { charIdx: number; min: number }[]
    refinements?: { charIdx: number; min: number }[]
    chain?: number
    refinement?: number
}

const clampClauses = (value: unknown, max: number, minFloor: number): { charIdx: number; min: number }[] => {
    if (!Array.isArray(value)) return []
    const out: { charIdx: number; min: number }[] = []
    for (const item of value) {
        if (!item || typeof item !== 'object') continue
        const raw = item as Record<string, unknown>
        const charIdx = typeof raw.charIdx === 'number' && Number.isFinite(raw.charIdx) ? Math.floor(raw.charIdx) : 0
        const min = typeof raw.min === 'number' && Number.isFinite(raw.min) ? Math.floor(raw.min) : NaN
        if (!Number.isFinite(min) || min < minFloor || min > max) continue
        if (charIdx < 0 || charIdx > 2) continue
        if (out.some((x) => x.charIdx === charIdx && x.min === min)) continue
        out.push({ charIdx, min })
    }
    return out
}

function normalizeGateCondition(value: unknown): BuffLibraryGateCondition | undefined {
    if (!value || typeof value !== 'object') return undefined
    const raw = value as Record<string, unknown>
    const chains = clampClauses(raw.chains, CHAIN_MAX, 0)
    const refinements = clampClauses(raw.refinements, REFINE_MAX, 1)
    if (chains.length === 0 && typeof raw.chain === 'number' && Number.isFinite(raw.chain)) {
        const min = Math.floor(raw.chain)
        if (min >= 0 && min <= CHAIN_MAX) chains.push({ charIdx: 0, min })
    }
    if (refinements.length === 0 && typeof raw.refinement === 'number' && Number.isFinite(raw.refinement)) {
        const min = Math.floor(raw.refinement)
        if (min >= 1 && min <= REFINE_MAX) refinements.push({ charIdx: 0, min })
    }
    const out: BuffLibraryGateCondition = {
        ...(chains.length > 0 ? { chains } : {}),
        ...(refinements.length > 0 ? { refinements } : {})
    }
    return Object.keys(out).length > 0 ? out : undefined
}

function cloneZoneCondition(cond: BuffCondition): BuffCondition {
    return {
        ...(cond.elements ? { elements: [...cond.elements] } : {}),
        ...(cond.damageTypes ? { damageTypes: [...cond.damageTypes] } : {})
    }
}

/** @desc 库内 Buff 级条件的唯一折算入口：链/阶门槛与规则列表合并为 rules */
export const libraryRulesOf = (buff: { rules?: unknown; condition?: unknown }): BuffRule[] | undefined => {
    const cond = (buff.condition && typeof buff.condition === 'object' ? buff.condition : {}) as Record<string, unknown>
    const listed = normalizeRules(buff.rules) ?? normalizeRules(cond.rules)
    const explicit = sanitizeLibraryRules(listed) ?? []
    const legacy = sanitizeLibraryRules(rulesFromLegacyCondition(normalizeGateCondition(buff.condition), 0)) ?? []
    const merged: BuffRule[] = []
    const seen = new Set<string>()
    for (const rule of [...explicit, ...legacy]) {
        const key = JSON.stringify(rule)
        if (seen.has(key)) continue
        seen.add(key)
        merged.push(rule)
    }
    return merged.length > 0 ? merged : undefined
}

export interface BuffLibraryZoneRef {
    targetZoneId: string
    pct: number
    threshold?: number
    lower?: number
    upper?: number
    discrete?: boolean
    divisor?: number
    multiplier?: number
    refOwner?: LibraryRefOwner
}

export interface BuffLibraryZone {
    zoneId: string
    value: number
    ref?: BuffLibraryZoneRef
    override?: boolean
    condition?: BuffCondition
}

export interface BuffLibraryItem {
    entityType: BuffEntityType
    entityName: string
    buffName: string
    scope?: BuffLibraryScope
    exclusive?: boolean
    rules?: BuffRule[]
    zones: BuffLibraryZone[]
}

export interface BuffLibraryBuff {
    buffName: string
    scope?: BuffLibraryScope
    exclusive?: boolean
    condition?: BuffLibraryGateCondition
    rules?: BuffRule[]
    zones: BuffLibraryZone[]
}

export interface BuffLibraryFolder {
    name: string
    sortOrder: number
}

export interface BuffLibraryEntity {
    entityType: BuffEntityType
    entityName: string
    /** @desc 固定 share：库里只存工坊同步的数据 */
    source: 'share'
    folders: BuffLibraryFolder[]
    buffs: BuffLibraryBuff[]
}

const CACHE_KEY = 'buff-library:v2'
const LEGACY_CACHE_KEY = 'buff-library'

export const ENTITY_TYPE_LABELS: Record<BuffEntityType, string> = {
    character: '角色',
    weapon: '武器',
    echo: '首位声骸',
    '1set': '套装1件',
    '2set': '套装2件',
    '3set': '套装3件',
    '4set': '套装4件',
    '5set': '套装5件'
}

export const ENTITY_TYPES: BuffEntityType[] = ['character', 'weapon', 'echo', '1set', '2set', '3set', '4set', '5set']

export type BuffCategory = 'character' | 'weapon' | 'echo' | 'set'

export const BUFF_CATEGORY_ORDER: BuffCategory[] = ['character', 'weapon', 'echo', 'set']

export const BUFF_CATEGORY_LABELS: Record<BuffCategory, string> = {
    character: '角色',
    weapon: '武器',
    echo: '首位声骸',
    set: '套装'
}

export function categoryOfType(type: BuffEntityType): BuffCategory {
    return type === 'character' || type === 'weapon' || type === 'echo' ? type : 'set'
}

export function setPiecesOf(type: BuffEntityType): number {
    const n = parseInt(type, 10)
    return Number.isFinite(n) ? n : 0
}

export const SCOPE_LABELS: Record<BuffLibraryScope, string> = {
    self: '对自己',
    self_except: '自己除外',
    team: '通用',
    team_only: '全队',
    effect_only: '效应'
}

interface BuffLibraryCache {
    /** @desc 同步来源工坊地址；与当前分享源不同则视为无效缓存 */
    base: string
    version: string
    syncedAt: number
    entities: BuffLibraryEntity[]
}

let _entities = $state<BuffLibraryEntity[]>([])
let _loaded = false
let _loading = false
let _error = $state<string | null>(null)
let _syncedAt = $state(0)
let _version = $state('')

function entityKey(entityType: BuffEntityType, entityName: string) {
    return `${entityType}/${entityName}`
}

export function deriveFoldersFromBuffs(buffs: readonly BuffLibraryBuff[]): BuffLibraryFolder[] {
    const names = new Set<string>()
    for (const buff of buffs) {
        const folder = buffFolderPath(buff.buffName)[0]
        if (folder) names.add(folder)
    }
    return [...names]
        .sort((a, b) => a.localeCompare(b, 'zh-Hans-CN', { numeric: true, sensitivity: 'base' }))
        .map((name, sortOrder) => ({ name, sortOrder }))
}

export function normalizeFolderList(value: unknown): BuffLibraryFolder[] {
    if (!Array.isArray(value)) return []
    const map = new Map<string, BuffLibraryFolder>()
    for (const raw of value) {
        if (!raw || typeof raw !== 'object') continue
        const item = raw as Record<string, unknown>
        const name = sanitizeLeafName(String(item.name ?? ''))
        if (!name || !isLeafNameValid(name) || map.has(name)) continue
        const sortOrder = Number(item.sortOrder)
        map.set(name, { name, sortOrder: Number.isFinite(sortOrder) ? sortOrder : map.size })
    }
    return [...map.values()]
        .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'zh-Hans-CN'))
        .map((folder, index) => ({ ...folder, sortOrder: index }))
}

export const mergeFolders = (
    folders: readonly BuffLibraryFolder[],
    buffs: readonly BuffLibraryBuff[]
): BuffLibraryFolder[] => {
    const map = new Map<string, BuffLibraryFolder>()
    for (const folder of normalizeFolderList(folders)) map.set(folder.name, folder)
    for (const folder of deriveFoldersFromBuffs(buffs)) {
        if (!map.has(folder.name)) map.set(folder.name, { ...folder, sortOrder: map.size })
    }
    return [...map.values()]
        .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'zh-Hans-CN'))
        .map((folder, index) => ({ ...folder, sortOrder: index }))
}

function buffKey(b: BuffLibraryBuff) {
    return b.buffName.trim()
}

export function getBuffEntities() {
    return _entities
}

export function getBuffLibrary(): BuffLibraryItem[] {
    const result: BuffLibraryItem[] = []
    for (const entity of _entities) {
        for (const buff of entity.buffs) {
            result.push({
                entityType: entity.entityType,
                entityName: entity.entityName,
                buffName: buff.buffName,
                scope: buff.scope,
                exclusive: buff.exclusive,
                ...(buff.rules ? { rules: buff.rules } : {}),
                zones: buff.zones
            })
        }
    }
    return result
}

export function getBuffLibraryLoading() {
    return _loading
}

export function getBuffLibraryError() {
    return _error
}

export function getBuffLibrarySyncedAt() {
    return _syncedAt
}

export function getBuffLibraryVersion() {
    return _version
}

/** @desc 切换分享源时清掉内存态；下次同步会重新读新来源的缓存 */
export function resetBuffLibraryForShare(): void {
    _entities = []
    _loaded = false
    _loading = false
    _error = null
    _syncedAt = 0
    _version = ''
}

/** @desc 读本地缓存：v2 优先，旧键只做一次性归一化 */
export async function loadBuffLibrary() {
    if (!browser || _loaded) return
    const stored = await dbGet<BuffLibraryCache | unknown>(CACHE_KEY)
    if (stored?.data && typeof stored.data === 'object' && !Array.isArray(stored.data)) {
        const cache = stored.data as BuffLibraryCache
        // 旧缓存没有 base 字段：当时只可能是默认工坊
        if ((cache.base ?? DEFAULT_WORKSHOP_BASE) === getShareBase()) {
            _entities = Array.isArray(cache.entities) ? cache.entities : []
            _syncedAt = Number(cache.syncedAt) || 0
            _version = typeof cache.version === 'string' ? cache.version : ''
        }
    } else {
        const legacy = await dbGet<unknown>(LEGACY_CACHE_KEY)
        if (legacy?.data != null) _entities = normalizeStored(legacy.data)
    }
    _loaded = true
}

function normalizeStored(data: unknown): BuffLibraryEntity[] {
    if (!Array.isArray(data)) return []
    const map = new Map<string, BuffLibraryEntity>()
    for (const raw of data) {
        if (!raw || typeof raw !== 'object') continue
        const obj = raw as Record<string, unknown>
        const et = String(obj.entityType ?? '')
        const en = String(obj.entityName ?? '').trim()
        if (!ENTITY_TYPES.includes(et as BuffEntityType) || !en) continue
        const key = entityKey(et as BuffEntityType, en)
        if (Array.isArray(obj.buffs) && typeof obj.source === 'string') {
            const buffs: BuffLibraryBuff[] = []
            for (const b of obj.buffs) {
                if (!b || typeof b !== 'object') continue
                const bb = b as Record<string, unknown>
                const name = clampBuffPathName(String(bb.buffName ?? '').trim(), 1)
                const zones = normalizeZones(bb.zones)
                if (!name) continue
                const rules = libraryRulesOf(bb)
                buffs.push({
                    buffName: name,
                    scope: (bb.scope as BuffLibraryScope) ?? undefined,
                    exclusive: !!bb.exclusive,
                    ...(rules ? { rules } : {}),
                    zones
                })
            }
            if (!buffs.length) continue
            const folders = normalizeFolderList(obj.folders)
            const existing = map.get(key)
            if (existing) {
                const seen = new Set(existing.buffs.map(buffKey))
                for (const bb of buffs) {
                    const k = buffKey(bb)
                    if (!seen.has(k)) {
                        existing.buffs.push(bb)
                        seen.add(k)
                    }
                }
                existing.folders = mergeFolders([...existing.folders, ...folders], existing.buffs)
            } else {
                map.set(key, {
                    entityType: et as BuffEntityType,
                    entityName: en,
                    source: 'share',
                    folders: mergeFolders(folders, buffs),
                    buffs
                })
            }
        } else {
            const name = clampBuffPathName(String(obj.buffName ?? '').trim(), 1)
            const zones = normalizeZones(obj.zones)
            if (!name) continue
            const rules = libraryRulesOf(obj)
            const buff = { buffName: name, ...(rules ? { rules } : {}), zones }
            const existing = map.get(key)
            if (existing) {
                const k = buffKey(buff)
                if (!existing.buffs.some((b) => buffKey(b) === k)) existing.buffs.push(buff)
                existing.folders = mergeFolders(existing.folders, existing.buffs)
            } else {
                map.set(key, {
                    entityType: et as BuffEntityType,
                    entityName: en,
                    source: 'share',
                    folders: deriveFoldersFromBuffs([buff]),
                    buffs: [buff]
                })
            }
        }
    }
    return [...map.values()]
}

const normalizeLibraryRef = (ref: unknown): BuffLibraryZoneRef | undefined => {
    if (!ref || typeof ref !== 'object') return undefined
    const raw = ref as Record<string, unknown>
    const targetZoneId = typeof raw.targetZoneId === 'string' ? raw.targetZoneId.trim() : ''
    if (!targetZoneId) return undefined
    const next = { ...(raw as unknown as BuffLibraryZoneRef), targetZoneId }
    const refOwner = sanitizeRefOwner(raw.refOwner)
    if (refOwner) next.refOwner = refOwner
    else delete next.refOwner
    return next
}

function normalizeZones(value: unknown): BuffLibraryZone[] {
    if (!Array.isArray(value)) return []
    const zones: BuffLibraryZone[] = []
    for (const z of value) {
        if (!z || typeof z !== 'object') continue
        const zo = z as Record<string, unknown>
        const zoneId = resolveZoneId(String(zo.zoneId ?? ''))
        if (!ZONE_MAP.has(zoneId)) continue
        const num = Number(zo.value)
        const ref = ZONE_NO_REF_IDS.has(zoneId) ? undefined : normalizeLibraryRef(zo.ref)
        const condition = normalizeZoneCondition(zo.condition as BuffCondition | undefined)
        zones.push({
            zoneId,
            value: Number.isNaN(num) ? 0 : num,
            ...(ref ? { ref } : {}),
            ...(zo.override ? { override: true } : {}),
            ...(condition ? { condition: condition ? cloneZoneCondition(condition) : undefined } : {})
        })
    }
    return zones
}

async function persist() {
    if (!browser) return
    await dbSet(CACHE_KEY, {
        base: getShareBase(),
        version: _version,
        syncedAt: _syncedAt,
        entities: JSON.parse(JSON.stringify(_entities))
    })
}

export interface SyncBuffLibraryResult {
    ok: boolean
    added: number
    error?: string
}

interface ShareBuffResponse {
    buffSets?: Array<{
        entity_type?: string
        entity_name?: string
        buff_name?: string
        scope?: BuffLibraryScope
        exclusive?: boolean
        condition?: BuffLibraryGateCondition
        rules?: unknown
        buff_set?: BuffLibraryZone[]
    }>
    folders?: Array<{ entity_type?: string; entity_name?: string; name?: string; sort_order?: number }>
}

/**
 * @desc 强制同步工坊 Buff 集：成功时整体替换本地缓存，失败保留旧缓存。
 * 工具箱没有本地编辑入口，所以不需要 source 区分或合并策略。
 */
export async function syncBuffLibrary(): Promise<SyncBuffLibraryResult> {
    if (_loading) return { ok: false, added: 0 }
    _loading = true
    _error = null
    try {
        await loadBuffLibrary()
        const base = getShareBase()
        const json = await workshopFetch<ShareBuffResponse>('/api/buff-sets')
        const foldersByKey = new Map<string, BuffLibraryFolder[]>()
        for (const raw of json.folders ?? []) {
            const et = raw.entity_type as BuffEntityType
            const en = (raw.entity_name ?? '').trim()
            const name = sanitizeLeafName(raw.name ?? '')
            if (!ENTITY_TYPES.includes(et) || !en || !name) continue
            const key = entityKey(et, en)
            const list = foldersByKey.get(key) ?? []
            list.push({ name, sortOrder: Number(raw.sort_order) || list.length })
            foldersByKey.set(key, list)
        }
        const rows: BuffLibraryItem[] = (json.buffSets ?? [])
            .map((r) => {
                const rules = libraryRulesOf({ rules: r.rules, condition: r.condition })
                return {
                    entityType: (r.entity_type ?? '') as BuffEntityType,
                    entityName: (r.entity_name ?? '').trim(),
                    buffName: clampBuffPathName((r.buff_name ?? '').trim(), 1),
                    scope: r.scope,
                    exclusive: !!r.exclusive,
                    ...(rules ? { rules } : {}),
                    zones: normalizeZones(r.buff_set)
                }
            })
            .filter((row) => ENTITY_TYPES.includes(row.entityType) && !!row.entityName && !!row.buffName)
        if (base !== getShareBase()) return { ok: false, added: 0, error: '分享源已切换' }
        _entities = groupRows(rows, foldersByKey)
        _version = getWWVersion()
        _syncedAt = Date.now()
        await persist()
        return { ok: true, added: rows.length }
    } catch (e) {
        _error = e instanceof Error ? e.message : '连接失败'
        return { ok: false, added: 0, error: _error }
    } finally {
        _loading = false
    }
}

function groupRows(
    rows: BuffLibraryItem[],
    foldersByKey: ReadonlyMap<string, BuffLibraryFolder[]>
): BuffLibraryEntity[] {
    const byKey = new Map<string, BuffLibraryBuff[]>()
    const order: string[] = []
    for (const row of rows) {
        const key = entityKey(row.entityType, row.entityName)
        const zones = normalizeZones(row.zones)
        if (!zones.length) continue
        if (!byKey.has(key)) {
            byKey.set(key, [])
            order.push(key)
        }
        byKey.get(key)!.push({
            buffName: row.buffName.trim(),
            scope: row.scope,
            exclusive: row.exclusive,
            ...(row.rules ? { rules: row.rules } : {}),
            zones
        })
    }
    const out: BuffLibraryEntity[] = []
    for (const key of order) {
        const buffs = byKey.get(key)!
        const [entityType, entityName] = key.split('/') as [BuffEntityType, string]
        out.push({
            entityType,
            entityName,
            source: 'share',
            folders: mergeFolders(foldersByKey.get(key) ?? [], buffs),
            buffs
        })
    }
    return out
}
