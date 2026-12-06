import { browser } from '$app/environment'
import { dbGet, dbSet } from './db'
import { workshopFetch } from '$lib/api/client'
import { getWWVersion } from '$lib/api/client-version'
import { getShareBase } from './workshop.svelte'
import { DEFAULT_WORKSHOP_BASE } from '$lib/api/consts'
import {
    cloneSlots,
    normalizeAnyPlanSlots,
    planSubstatTotal,
    STANDARD_PLAN_NAME,
    STANDARD_SUBSTAT_TOTAL
} from '$lib/substat/standard'
import type { EchoSlotConfig } from '$lib/calc/config.types'

/** @desc 一套声骸词条方案：工坊下发的标准 14 词条（只读）或用户自建方案 */
export interface SubstatPlan {
    id: string
    character: string
    name: string
    /** @desc 是否为该角色的标准 14 词条方案（工坊唯一真源） */
    standard: boolean
    /** @desc share=工坊下发；custom=本地自定义 */
    source: 'share' | 'custom'
    note?: string
    slots: EchoSlotConfig[]
}

export interface SubstatPlanInput {
    character: string
    name: string
    standard?: boolean
    slots: EchoSlotConfig[]
    note?: string
}

const PLANS_KEY = 'substat-plans'
const STANDARD_CACHE_KEY = 'substat-standard-cache'

interface StandardCacheEntry {
    plan: EchoSlotConfig[]
    source: 'workshop' | 'generated'
    /** @desc 请求来源工坊地址 */
    base: string
    version: string
    at: number
}

let _plans = $state<SubstatPlan[]>([])
let _standardCache = $state<Record<string, StandardCacheEntry>>({})
let _loaded = false
let _loading = false
let _error = $state<string | null>(null)

const newId = () => `substat-plan-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`

function normalizeStored(data: unknown): SubstatPlan[] {
    const out: SubstatPlan[] = []
    for (const item of Array.isArray(data) ? data : []) {
        if (!item || typeof item !== 'object') continue
        const raw = item as Record<string, unknown>
        const character = typeof raw.character === 'string' ? raw.character.trim() : ''
        const name = typeof raw.name === 'string' ? raw.name.trim() : ''
        if (!character || !name) continue
        // 标准方案一律以工坊为准，旧本地标准方案在载入时丢弃
        if (raw.standard === true) continue
        const slots = normalizeAnyPlanSlots(raw.slots)
        if (!slots) continue
        out.push({
            id: typeof raw.id === 'string' && raw.id ? raw.id : newId(),
            character,
            name,
            standard: false,
            source: 'custom',
            ...(typeof raw.note === 'string' && raw.note ? { note: raw.note } : {}),
            slots
        })
    }
    return out
}

export function getSubstatPlans(): SubstatPlan[] {
    return _plans
}

export function getSubstatPlansFor(character: string): SubstatPlan[] {
    return _plans.filter((p) => p.character === character)
}

export function getStoredStandardPlan(character: string): SubstatPlan | undefined {
    return _plans.find((p) => p.character === character && p.standard)
}

export function getSubstatLibraryLoading(): boolean {
    return _loading
}

export function getSubstatLibraryError(): string | null {
    return _error
}

/** @desc 当前分享源已缓存的标准词条数 */
export function getStandardCacheCount(): number {
    const base = getShareBase()
    return Object.values(_standardCache).filter((entry) => (entry.base ?? DEFAULT_WORKSHOP_BASE) === base).length
}

/** @desc 当前分享源标准词条缓存的最后写入时间 */
export function getStandardCacheLastAt(): number {
    const base = getShareBase()
    return Object.values(_standardCache)
        .filter((entry) => (entry.base ?? DEFAULT_WORKSHOP_BASE) === base)
        .reduce((max, entry) => Math.max(max, entry.at), 0)
}

/** @desc 切换分享源时清掉标准词条缓存；自定义方案保留 */
export function resetStandardCacheForShare(): void {
    _standardCache = {}
    _plans = _plans.filter((plan) => !plan.standard)
    _error = null
}

/** @desc 仅供测试：注入某角色的标准方案缓存（生产只从工坊请求） */
export function __seedStandardPlanForTest(character: string, slots: EchoSlotConfig[]): void {
    _standardCache = {
        ..._standardCache,
        [character]: {
            plan: cloneSlots(slots),
            source: 'generated',
            base: getShareBase(),
            version: getWWVersion(),
            at: Date.now()
        }
    }
    _plans = sortedPlans([
        ..._plans.filter((plan) => !(plan.character === character && plan.standard)),
        {
            id: `standard-${character}`,
            character,
            name: STANDARD_PLAN_NAME,
            standard: true,
            source: 'share',
            note: '工坊按角色自动生成',
            slots: cloneSlots(slots)
        }
    ])
}

export async function loadSubstatLibrary(): Promise<void> {
    if (!browser || _loaded) return
    const stored = await dbGet<unknown>(PLANS_KEY)
    if (stored?.data != null) _plans = normalizeStored(stored.data)
    const cache = await dbGet<Record<string, StandardCacheEntry>>(STANDARD_CACHE_KEY)
    if (cache?.data && typeof cache.data === 'object') {
        _standardCache = cache.data
        _plans = [..._plans.filter((p) => !p.standard), ...standardPlansFromCache()]
    }
    _loaded = true
}

function standardPlansFromCache(): SubstatPlan[] {
    const version = getWWVersion()
    const base = getShareBase()
    return Object.entries(_standardCache)
        .filter(
            ([, entry]) =>
                (entry.base ?? DEFAULT_WORKSHOP_BASE) === base && entry.version === version && entry.plan?.length === 5
        )
        .map(([character, entry]) => ({
            id: `standard-${character}`,
            character,
            name: STANDARD_PLAN_NAME,
            standard: true,
            source: 'share',
            slots: cloneSlots(entry.plan)
        }))
}

async function persist(): Promise<void> {
    if (!browser) return
    await dbSet(PLANS_KEY, JSON.parse(JSON.stringify(_plans.filter((p) => !p.standard))))
    await dbSet(STANDARD_CACHE_KEY, JSON.parse(JSON.stringify(_standardCache)))
}

function sortedPlans(plans: SubstatPlan[]): SubstatPlan[] {
    return [...plans].sort((a, b) => {
        if (a.standard !== b.standard) return a.standard ? -1 : 1
        return a.name.localeCompare(b.name, 'zh-Hans-CN')
    })
}

export function listPlansFor(character: string): SubstatPlan[] {
    return sortedPlans(getSubstatPlansFor(character))
}

/**
 * @desc 保存自定义方案。标准方案由工坊维护，传入 standard=true 一律拒绝。
 */
export async function saveSubstatPlan(input: SubstatPlanInput): Promise<string | null> {
    if (input.standard) return null
    const character = input.character.trim()
    const name = input.name.trim()
    if (!character || !name) return null
    const slots = normalizeAnyPlanSlots(input.slots)
    if (!slots) return null
    await loadSubstatLibrary()
    const target = _plans.find((p) => p.character === character && !p.standard && p.name === name)
    const next = _plans.filter((p) => !(p.character === character && !p.standard && p.name === name))
    const id = target?.id ?? newId()
    next.push({
        id,
        character,
        name,
        standard: false,
        source: 'custom',
        ...(input.note ? { note: input.note } : {}),
        slots: cloneSlots(slots)
    })
    _plans = sortedPlans(next)
    await persist()
    return id
}

export async function deleteSubstatPlan(id: string): Promise<boolean> {
    await loadSubstatLibrary()
    const target = _plans.find((p) => p.id === id)
    if (!target || target.standard) return false
    _plans = _plans.filter((p) => p.id !== id)
    await persist()
    return true
}

export async function renameSubstatPlan(id: string, name: string): Promise<boolean> {
    const trimmed = name.trim()
    if (!trimmed) return false
    await loadSubstatLibrary()
    const target = _plans.find((p) => p.id === id)
    if (!target || target.standard) return false
    _plans = _plans.map((p) => (p.id === id ? { ...p, name: trimmed } : p))
    await persist()
    return true
}

/** @desc 清掉本地缓存的该角色标准方案，下次按需向工坊重新请求 */
export async function resetStandardPlan(character: string): Promise<void> {
    await loadSubstatLibrary()
    _plans = _plans.filter((p) => !(p.character === character && p.standard))
    if (_standardCache[character]) {
        const next = { ..._standardCache }
        delete next[character]
        _standardCache = next
    }
    await persist()
}

interface StandardResponse {
    substatSets?: Array<{
        character_name?: string
        plan?: unknown
        source?: 'workshop' | 'generated'
        updated_at?: string | null
    }>
}

const toStandardPlan = (character: string, slots: EchoSlotConfig[], source: 'workshop' | 'generated'): SubstatPlan => ({
    id: `standard-${character}`,
    character,
    name: STANDARD_PLAN_NAME,
    standard: true,
    source: 'share',
    slots,
    ...(source === 'generated' ? { note: '工坊按角色自动生成' } : {})
})

/**
 * @desc 按角色取标准词条：缓存命中直接用；否则请求工坊（工坊无数据库行时返回自动生成方案）。
 * 失败返回 null，不本地生成。
 */
export async function ensureStandardPlan(character: string): Promise<SubstatPlan | null> {
    await loadSubstatLibrary()
    const cached = _standardCache[character]
    if (cached && (cached.base ?? DEFAULT_WORKSHOP_BASE) === getShareBase() && cached.version === getWWVersion()) {
        const plan = _plans.find((p) => p.character === character && p.standard)
        return plan ?? toStandardPlan(character, cloneSlots(cached.plan), cached.source)
    }
    _loading = true
    _error = null
    try {
        const json = await workshopFetch<StandardResponse>(
            `/api/substat-sets?character_name=${encodeURIComponent(character)}`
        )
        const row = json.substatSets?.[0]
        const slots = row ? normalizeAnyPlanSlots(row.plan) : null
        if (!row || !slots || planSubstatTotal(slots) !== STANDARD_SUBSTAT_TOTAL) {
            _error = '工坊未返回有效的标准词条'
            return _plans.find((p) => p.character === character && p.standard) ?? null
        }
        const source = row.source === 'generated' ? 'generated' : 'workshop'
        const plan = toStandardPlan(character, slots, source)
        _standardCache = {
            ..._standardCache,
            [character]: {
                plan: cloneSlots(slots),
                source,
                base: getShareBase(),
                version: getWWVersion(),
                at: Date.now()
            }
        }
        _plans = sortedPlans([..._plans.filter((p) => !(p.character === character && p.standard)), plan])
        await persist()
        return plan
    } catch (e) {
        _error = e instanceof Error ? e.message : '连接失败'
        return _plans.find((p) => p.character === character && p.standard) ?? null
    } finally {
        _loading = false
    }
}

export interface FetchSubstatPlansResult {
    ok: boolean
    added: number
    error?: string
}

/**
 * @desc 拉取工坊已入库的标准词条（批量只返回数据库行）。没有入库的角色由
 * ensureStandardPlan 按需请求生成。
 */
export async function fetchSubstatPlansFromShare(): Promise<FetchSubstatPlansResult> {
    if (_loading) return { ok: false, added: 0 }
    _loading = true
    _error = null
    try {
        await loadSubstatLibrary()
        const json = await workshopFetch<StandardResponse>('/api/substat-sets')
        const rows = json.substatSets ?? []
        const incoming = new Map<string, EchoSlotConfig[]>()
        for (const row of rows) {
            const character = (row.character_name ?? '').trim()
            if (!character) continue
            const slots = normalizeAnyPlanSlots(row.plan)
            if (!slots || planSubstatTotal(slots) !== STANDARD_SUBSTAT_TOTAL) continue
            incoming.set(character, slots)
        }
        const nextCache = { ..._standardCache }
        const version = getWWVersion()
        for (const [character, slots] of incoming) {
            nextCache[character] = {
                plan: cloneSlots(slots),
                source: 'workshop',
                base: getShareBase(),
                version,
                at: Date.now()
            }
        }
        _standardCache = nextCache
        const standard = standardPlansFromCache()
        _plans = sortedPlans([..._plans.filter((p) => !p.standard), ...standard])
        await persist()
        return { ok: true, added: incoming.size }
    } catch (e) {
        _error = e instanceof Error ? e.message : '连接失败'
        return { ok: false, added: 0, error: _error }
    } finally {
        _loading = false
    }
}
