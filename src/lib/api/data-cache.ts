import { browser } from '$app/environment'
import { DATA_CDN_CACHE_NAME, DEV_WORKSHOP_BASE, fallbackToShareBase, resolveWorkshopAssetUrl } from './consts'
import { gameFetch } from './client'
import type { Character, Weapon, Echo, EchoSetItem, CharacterInfo, WeaponInfo, EchoInfo, EchoSetInfo } from './types'

const PREFIX = 'wuwa-afyg:v4:'
const LIST_TTL = 7 * 24 * 60 * 60 * 1000
const INFO_TTL = 7 * 24 * 60 * 60 * 1000
/** 角色/武器/声骸/套装图标：名字与 URL 基本不随版本变化，尽量长留 */
const ICON_TTL = 30 * 24 * 60 * 60 * 1000
/** tag 图标映射会随新标签增长，保持较短 TTL 以便自动补全新标签 */
const TAG_ICON_TTL = 24 * 60 * 60 * 1000

const WORKSHOP_SCOPE = 'workshop'

/** @desc 数据接口基址恒为默认工坊；保留函数是为了兼容旧调用方，不再接受外部覆盖 */
export const setApiBase = (_base: string): void => {}

export const getApiBase = (): string => ''

const memoryCache = new Map<string, unknown>()
const inFlight = new Map<string, Promise<unknown>>()

/**
 * @desc 申请持久化存储：降低浏览器在容量紧张时清理 IndexedDB / Cache Storage 的概率。
 * 结果按页面生命周期缓存，重复调用不会重复弹授权。
 */
let persistentStorageRequest: Promise<boolean> | null = null
export const ensurePersistentStorage = (): Promise<boolean> => {
    if (typeof navigator === 'undefined' || !navigator.storage?.persist) return Promise.resolve(false)
    if (!persistentStorageRequest) persistentStorageRequest = navigator.storage.persist().catch(() => false)
    return persistentStorageRequest
}

function cacheKey(cat: string, entity: string, name?: string): string {
    return `${PREFIX}${cat}:${entity}${name ? `:${name}` : ''}`
}

// ── IndexedDB 持久缓存：结构化克隆（免大 JSON 反复 stringify/parse），localStorage 仅作回退/迁移 ──
const IDB_NAME = 'wuwa-afyg-cache'
const IDB_STORE = 'kv'
let _idbPromise: Promise<IDBDatabase> | null = null

function openIDB(): Promise<IDBDatabase> {
    if (_idbPromise) return _idbPromise
    _idbPromise = new Promise((resolve, reject) => {
        if (typeof indexedDB === 'undefined') {
            reject(new Error('IndexedDB unavailable'))
            return
        }
        const req = indexedDB.open(IDB_NAME, 1)
        req.onupgradeneeded = () => req.result.createObjectStore(IDB_STORE)
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'))
    })
    _idbPromise.catch(() => {
        _idbPromise = null
    })
    return _idbPromise
}

function idbRun<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    return openIDB().then(
        (db) =>
            new Promise<T>((resolve, reject) => {
                const tx = db.transaction(IDB_STORE, mode)
                const req = fn(tx.objectStore(IDB_STORE))
                req.onsuccess = () => resolve(req.result)
                req.onerror = () => reject(req.error)
            })
    )
}

async function idbGet<T>(k: string): Promise<{ data: T; ts: number } | null> {
    try {
        return (await idbRun<{ data: T; ts: number } | undefined>('readonly', (s) => s.get(k))) ?? null
    } catch {
        return null
    }
}

async function idbSet(k: string, entry: { data: unknown; ts: number }): Promise<void> {
    await idbRun('readwrite', (s) => s.put(entry, k))
}

async function idbDelete(k: string): Promise<void> {
    try {
        await idbRun('readwrite', (s) => s.delete(k))
    } catch {}
}

async function idbKeys(): Promise<string[]> {
    try {
        return (await idbRun<IDBValidKey[]>('readonly', (s) => s.getAllKeys())).filter(
            (k): k is string => typeof k === 'string'
        )
    } catch {
        return []
    }
}

/** @desc 读持久缓存：IndexedDB 优先（结构化克隆，免 JSON.parse），localStorage 兜底并迁移到 IDB */
async function getLocal<T>(k: string, ttl: number): Promise<T | null> {
    if (!browser) return null
    const hit = await idbGet<T>(k)
    if (hit) {
        if (Date.now() - hit.ts > ttl) {
            void idbDelete(k)
            return null
        }
        return hit.data
    }
    try {
        const raw = localStorage.getItem(k)
        if (!raw) return null
        const entry = JSON.parse(raw)
        if (Date.now() - entry.ts > ttl) {
            localStorage.removeItem(k)
            return null
        }
        // 迁移到 IDB 后移除 localStorage 旧条目（避免后续重复 parse 与计数重复）
        idbSet(k, entry)
            .then(() => {
                try {
                    localStorage.removeItem(k)
                } catch {}
            })
            .catch(() => {})
        return entry.data as T
    } catch {
        return null
    }
}

/** @desc 写持久缓存：IDB 优先；IDB 不可用时回退 localStorage */
function setLocal(k: string, data: unknown): void {
    if (!browser) return
    const entry = { data, ts: Date.now() }
    idbSet(k, entry).catch(() => {
        try {
            localStorage.setItem(k, JSON.stringify(entry))
        } catch {}
    })
}

async function fetchJSON<T>(path: string, cacheK: string, ttl: number): Promise<T> {
    if (memoryCache.has(cacheK)) return memoryCache.get(cacheK) as T
    const cached = await getLocal<T>(cacheK, ttl)
    if (cached) {
        memoryCache.set(cacheK, cached)
        return cached
    }
    if (inFlight.has(cacheK)) return inFlight.get(cacheK) as Promise<T>

    const promise = (async () => {
        const data = await gameFetch<T>(path)
        memoryCache.set(cacheK, data)
        setLocal(cacheK, data)
        return data
    })()

    inFlight.set(cacheK, promise)
    try {
        return await promise
    } finally {
        inFlight.delete(cacheK)
    }
}

interface ListResponse<T> {
    items: T[]
}

interface InfoResponse<T> {
    info: T
    icon?: string
    portrait?: string
    recommendedWeapons?: string[]
}

interface ImagesResponse {
    images: Record<string, Record<string, string>>
}

async function fetchBatchIcons(entity: string): Promise<Record<string, string>> {
    const k = cacheKey('batch-images', entity)
    const ttl = entity === 'tags' ? TAG_ICON_TTL : ICON_TTL
    /** 把远程 URL 换成本地 blob URL；只有全部命中缓存时才落地，避免首次半成品结果被长期复用 */
    const hydratedOf = (map: Record<string, string>): Promise<Record<string, string>> => {
        const settled = hydratedMaps.get(k)
        if (settled) return Promise.resolve(settled)
        return hydrateImageMap(map).then((out) => {
            const values = Object.values(out)
            if (values.every((url) => !url.startsWith('http') || url.startsWith('blob:'))) hydratedMaps.set(k, out)
            return out
        })
    }
    if (memoryCache.has(k)) return hydratedOf(memoryCache.get(k) as Record<string, string>)
    const cached = await getLocal<Record<string, string>>(k, ttl)
    if (cached) {
        memoryCache.set(k, cached)
        return hydratedOf(cached)
    }
    if (inFlight.has(k)) return inFlight.get(k) as Promise<Record<string, string>>

    const promise = (async () => {
        const data = await gameFetch<ImagesResponse>(`/batch-images?entity=${encodeURIComponent(entity)}`)
        const map = data.images[entity] ?? {}
        memoryCache.set(k, map)
        setLocal(k, map)
        return hydratedOf(map)
    })()

    inFlight.set(k, promise)
    try {
        return await promise
    } finally {
        inFlight.delete(k)
    }
}

// ── 图片缓存：Cache Storage 存字节，应用层读成 blob URL ──

/** @desc 已解析的 blob URL：页面生命周期内复用，避免重复读缓存与反复创建 objectURL */
const objectUrls = new Map<string, string>()

/** @desc 已全部 hydrate 的映射（按缓存键），避免同一实体重复解析 */
const hydratedMaps = new Map<string, Record<string, string>>()

/** @desc 同一 URL 的并发解析去重，避免重复读缓存与重复创建 objectURL */
const objectUrlPending = new Map<string, Promise<string>>()

/** @desc 同一 URL 的并发下载去重，避免多个 <img> 同时拉同一张图 */
const imagePending = new Map<string, Promise<string>>()

/**
 * @desc 缓存里的响应是否可读。`no-cors` 写入的是 opaque 响应，拿不到字节，
 * 只能交给 `<img src>` 直接使用；要转 blob 必须重新以 cors 拉一次。
 */
const isReadableResponse = (res: Response): boolean => res.type !== 'opaque' && res.type !== 'opaqueredirect'

/**
 * @desc 读缓存里的图片并转成 objectURL；未缓存时返回原 URL。
 *
 * 为什么要自己读缓存：桌面启动器用空壳 SW 接管 `/sw.js`（不注册 fetch handler），
 * Workbox 的 runtimeCaching 在桌面端完全不生效，`<img src>` 不会自动命中 Cache Storage。
 * 应用层先把字节读成 objectURL，缓存才真正被复用。
 */
async function cachedObjectUrl(url: string): Promise<string> {
    if (!url.startsWith('http') || typeof caches === 'undefined') return url
    try {
        const cache = await caches.open(DATA_CDN_CACHE_NAME)
        const hit = await cache.match(url)
        if (!hit || !isReadableResponse(hit)) return url
        const blob = await hit.blob()
        if (!blob.size) return url
        const objectUrl = URL.createObjectURL(blob)
        objectUrls.set(url, objectUrl)
        return objectUrl
    } catch {
        return url
    }
}

/** @desc 只读解析（带并发去重），供批量映射替换使用 */
function objectUrlOf(url: string): Promise<string> {
    const known = objectUrls.get(url)
    if (known) return Promise.resolve(known)
    const pending = objectUrlPending.get(url)
    if (pending) return pending
    const task = cachedObjectUrl(url).finally(() => objectUrlPending.delete(url))
    objectUrlPending.set(url, task)
    return task
}

/**
 * @desc 图片地址：命中缓存返回 blob URL；未命中则下载一次、写进 Cache Storage 再返回。
 *
 * 这是「下载即缓存」的主路径——`<img>` 自己加载不会写 Cache Storage，
 * 只有走这里才能保证下次打开时零请求。
 */
export function imageBlobUrl(url: string): Promise<string> {
    if (!browser || !url || !url.startsWith('http')) return Promise.resolve(url)
    const targetUrl = resolveWorkshopAssetUrl(url)
    const known = objectUrls.get(targetUrl)
    if (known) return Promise.resolve(known)
    const pending = imagePending.get(targetUrl)
    if (pending) return pending
    const task = (async () => {
        const cached = await cachedObjectUrl(targetUrl)
        if (cached !== targetUrl) return cached
        const fetchAndCache = async (urlToFetch: string): Promise<string> => {
            const res = await fetch(urlToFetch, { mode: 'cors', credentials: 'omit' })
            if (!res.ok) return urlToFetch
            if (typeof caches !== 'undefined') {
                const cache = await caches.open(DATA_CDN_CACHE_NAME)
                await cache.put(urlToFetch, res.clone())
            }
            const blob = await res.blob()
            if (!blob.size) return urlToFetch
            const objectUrl = URL.createObjectURL(blob)
            objectUrls.set(urlToFetch, objectUrl)
            return objectUrl
        }
        try {
            return await fetchAndCache(targetUrl)
        } catch {
            if (targetUrl.startsWith(DEV_WORKSHOP_BASE)) {
                fallbackToShareBase()
                const fallbackUrl = resolveWorkshopAssetUrl(targetUrl)
                if (fallbackUrl !== targetUrl) {
                    try {
                        return await fetchAndCache(fallbackUrl)
                    } catch {
                        /* 线上也失败时保留原地址 */
                    }
                }
            }
            return url
        }
    })().finally(() => imagePending.delete(targetUrl))
    imagePending.set(targetUrl, task)
    return task
}

/** @desc 把映射表里的远程 URL 换成本地 blob URL（只读缓存，不触发下载） */
async function hydrateImageMap(map: Record<string, string>): Promise<Record<string, string>> {
    if (typeof caches === 'undefined') return map
    const urls = [
        ...new Set(
            Object.values(map)
                .filter((url) => url.startsWith('http'))
                .map(resolveWorkshopAssetUrl)
        )
    ]
    if (!urls.length) return map
    const resolved = new Map<string, string>()
    await Promise.all(urls.map(async (url) => resolved.set(url, await objectUrlOf(url))))
    return Object.fromEntries(
        Object.entries(map).map(([name, url]) => {
            const target = resolveWorkshopAssetUrl(url)
            return [name, resolved.get(target) ?? target]
        })
    )
}

/** @desc 释放全部 objectURL（清缓存时调用，避免泄漏与继续展示旧图） */
function releaseImageObjectUrls(): void {
    for (const url of objectUrls.values()) URL.revokeObjectURL(url)
    objectUrls.clear()
    objectUrlPending.clear()
    imagePending.clear()
    hydratedMaps.clear()
}

// ── Static icon maps ──

const ELEMENT_ICONS: Record<string, string> = {
    物理: '/icons/element/物理.webp',
    冷凝: '/icons/element/冷凝.webp',
    热熔: '/icons/element/热熔.webp',
    导电: '/icons/element/导电.webp',
    气动: '/icons/element/气动.webp',
    衍射: '/icons/element/衍射.webp',
    湮灭: '/icons/element/湮灭.webp'
}

const WEAPON_TYPE_ICONS: Record<string, string> = {
    长刃: '/icons/weapon-type/长刃.webp',
    迅刀: '/icons/weapon-type/迅刀.webp',
    佩枪: '/icons/weapon-type/佩枪.webp',
    臂铠: '/icons/weapon-type/臂铠.webp',
    音感仪: '/icons/weapon-type/音感仪.webp'
}

const UI_BTN_ICONS: Record<string, string> = {
    MouseLeft: '/icons/btn/MouseLeft.webp',
    MouseLeftHold: '/icons/btn/MouseLeftHold.webp',
    MouseRight: '/icons/btn/MouseRight.webp',
    MouseMiddle: '/icons/btn/MouseMiddle.webp',
    SpaceBar: '/icons/btn/SpaceBar.webp',
    Q: '/icons/btn/Q.webp',
    W: '/icons/btn/W.webp',
    E: '/icons/btn/E.webp',
    R: '/icons/btn/R.webp',
    T: '/icons/btn/T.webp',
    Y: '/icons/btn/Y.webp',
    U: '/icons/btn/U.webp',
    I: '/icons/btn/I.webp',
    O: '/icons/btn/O.webp',
    P: '/icons/btn/P.webp',
    A: '/icons/btn/A.webp',
    S: '/icons/btn/S.webp',
    D: '/icons/btn/D.webp',
    F: '/icons/btn/F.webp',
    G: '/icons/btn/G.webp',
    H: '/icons/btn/H.webp',
    J: '/icons/btn/J.webp',
    K: '/icons/btn/K.webp',
    L: '/icons/btn/L.webp',
    Z: '/icons/btn/Z.webp',
    X: '/icons/btn/X.webp',
    C: '/icons/btn/C.webp',
    V: '/icons/btn/V.webp',
    B: '/icons/btn/B.webp',
    N: '/icons/btn/N.webp',
    M: '/icons/btn/M.webp',
    '0': '/icons/btn/0.webp',
    '1': '/icons/btn/1.webp',
    '2': '/icons/btn/2.webp',
    '3': '/icons/btn/3.webp',
    '4': '/icons/btn/4.webp',
    '5': '/icons/btn/5.webp',
    '6': '/icons/btn/6.webp',
    '7': '/icons/btn/7.webp',
    '8': '/icons/btn/8.webp',
    '9': '/icons/btn/9.webp',
    Esc: '/icons/btn/Esc.webp',
    Tab: '/icons/btn/Tab.webp',
    CapsLock: '/icons/btn/CapsLock.webp',
    LeftShift: '/icons/btn/LeftShift.webp',
    RightShift: '/icons/btn/RightShift.webp',
    LeftCtrl: '/icons/btn/LeftCtrl.webp',
    RightCtrl: '/icons/btn/RightCtrl.webp',
    LeftAlt: '/icons/btn/LeftAlt.webp',
    RightAlt: '/icons/btn/RightAlt.webp',
    Enter: '/icons/btn/Enter.webp',
    Backspace: '/icons/btn/Backspace.webp',
    Delete: '/icons/btn/Delete.webp',
    Up: '/icons/btn/Up.webp',
    Down: '/icons/btn/Down.webp',
    Left: '/icons/btn/Left.webp',
    Right: '/icons/btn/Right.webp'
}

// ── Lists ──

export function getCharacterList(): Promise<Character[]> {
    return fetchJSON<ListResponse<Character>>('/list/character', cacheKey('list', 'character'), LIST_TTL).then(
        (data) => data.items
    )
}

export function getWeaponList(): Promise<Weapon[]> {
    return fetchJSON<ListResponse<Weapon>>('/list/weapon', cacheKey('list', 'weapon'), LIST_TTL).then(
        (data) => data.items
    )
}

export function getEchoList(): Promise<Echo[]> {
    return fetchJSON<ListResponse<Echo>>('/list/echo', cacheKey('list', 'echo'), LIST_TTL).then((data) => data.items)
}

export function getEchoSetList(): Promise<EchoSetItem[]> {
    return fetchJSON<ListResponse<EchoSetItem>>('/list/echo-set', cacheKey('list', 'echo-set'), LIST_TTL).then(
        (data) => data.items
    )
}

// ── Icons ──

export function getCharacterIcons(): Promise<Record<string, string>> {
    return fetchBatchIcons('character')
}

export function getWeaponIcons(): Promise<Record<string, string>> {
    return fetchBatchIcons('weapon')
}

export function getEchoIcons(): Promise<Record<string, string>> {
    return fetchBatchIcons('echo')
}

export function getEchoSetIcons(): Promise<Record<string, string>> {
    return fetchBatchIcons('echo-set')
}

/** @desc 角色立绘：名称 → 图片 URL */
export function getCharacterPortraits(): Promise<Record<string, string>> {
    return fetchBatchIcons('character-portrait')
}

/** @desc 角色 tag 图标：短标识（SP_RoleLabelI8）→ 完整 URL */
export function getTagIcons(): Promise<Record<string, string>> {
    return fetchBatchIcons('tags')
}

export function getElementIcons(): Promise<Record<string, string>> {
    return Promise.resolve(ELEMENT_ICONS)
}

export function getWeaponTypeIcons(): Promise<Record<string, string>> {
    return Promise.resolve(WEAPON_TYPE_ICONS)
}

export function getUiBtnIcons(): Promise<Record<string, string>> {
    return Promise.resolve(UI_BTN_ICONS)
}

// ── Info ──

interface CharacterPayload {
    info: CharacterInfo
    recommendedWeapons: string[]
}

function getCharacterPayload(name: string): Promise<CharacterPayload> {
    return fetchJSON<InfoResponse<CharacterInfo>>(
        `/info/character/${encodeURIComponent(name)}`,
        cacheKey('info', 'character', name),
        INFO_TTL
    ).then((data) => ({ info: data.info, recommendedWeapons: data.recommendedWeapons ?? [] }))
}

export function getCharacterInfo(name: string): Promise<CharacterInfo> {
    return getCharacterPayload(name).then((data) => data.info)
}

export function getWeaponInfo(name: string): Promise<WeaponInfo> {
    return fetchJSON<InfoResponse<WeaponInfo>>(
        `/info/weapon/${encodeURIComponent(name)}`,
        cacheKey('info', 'weapon', name),
        INFO_TTL
    ).then((data) => data.info)
}

export function getEchoInfo(name: string): Promise<EchoInfo> {
    return fetchJSON<InfoResponse<EchoInfo>>(
        `/info/echo/${encodeURIComponent(name)}`,
        cacheKey('info', 'echo', name),
        INFO_TTL
    ).then((data) => data.info)
}

export function getEchoSetInfo(name: string): Promise<EchoSetInfo> {
    return fetchJSON<InfoResponse<EchoSetInfo>>(
        `/info/echo-set/${encodeURIComponent(name)}`,
        cacheKey('info', 'echo-set', name),
        INFO_TTL
    ).then((data) => data.info)
}

/** @desc 角色推荐武器名列表（官方推荐顺序，首项通常为最佳选择） */
export function getRecommendedWeapons(characterName: string): Promise<string[]> {
    return getCharacterPayload(characterName).then((data) => data.recommendedWeapons)
}

// ── Cache management ──

export function clearCache(category?: string, entity?: string): void {
    if (!browser) return
    const prefix = category ? cacheKey(category, entity ?? '') : PREFIX
    for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i)
        if (k?.startsWith(prefix)) localStorage.removeItem(k)
    }
    for (const k of memoryCache.keys()) {
        if (k.startsWith(prefix)) memoryCache.delete(k)
    }
    // 图片字节以 objectURL 形式挂在内存里，清缓存时必须一起释放，否则会继续展示旧图
    releaseImageObjectUrls()
    // 同步清内存/localStorage 后异步清 IDB（调用方无需等待，稍后收敛）
    void idbKeys().then((keys) => {
        for (const k of keys) {
            if (k.startsWith(prefix)) void idbDelete(k)
        }
    })
}

export type CacheCategory = 'list' | 'info' | 'image'

/** @desc 缓存条目描述（设置面板「逐条清理」用） */
export interface CacheEntry {
    /** 完整缓存键，删除时原样回传 */
    key: string
    category: CacheCategory
    /** 数据来源：固定 workshop */
    provider: string
    /** 实体名：列表/图像为 character·weapon·echo…，详情为 character·weapon… */
    entity: string
    /** 详情类缓存的条目名（列表/图像类为 null） */
    name: string | null
}

const CATEGORY_OF_PREFIX: Record<string, CacheCategory> = {
    list: 'list',
    info: 'info',
    'batch-images': 'image'
}

/** @desc 解析缓存键 `wuwa-afyg:v4:cat:entity[:name]`，非本命名空间返回 null */
const parseCacheKey = (key: string): Omit<CacheEntry, 'key'> | null => {
    if (!key.startsWith(PREFIX)) return null
    const rest = key.slice(PREFIX.length)
    const [cat, entity = '', ...tail] = rest.split(':')
    const category = CATEGORY_OF_PREFIX[cat]
    if (!category) return null
    return { category, provider: WORKSHOP_SCOPE, entity, name: tail.length ? tail.join(':') : null }
}

/** @desc 汇总全部缓存键（IDB 持久层 + localStorage 回退层，去重） */
const collectCacheKeys = async (): Promise<string[]> => {
    if (!browser) return []
    const keys = new Set(await idbKeys())
    for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i)
        if (k) keys.add(k)
    }
    return [...keys]
}

/** @desc 枚举缓存条目（可按分类过滤），供设置面板按类型/条目精确清理 */
export async function listCacheEntries(kind?: CacheCategory): Promise<CacheEntry[]> {
    const keys = await collectCacheKeys()
    const entries: CacheEntry[] = []
    for (const key of keys) {
        const parsed = parseCacheKey(key)
        if (parsed && (!kind || parsed.category === kind)) entries.push({ key, ...parsed })
    }
    return entries.sort((a, b) => a.entity.localeCompare(b.entity) || (a.name ?? '').localeCompare(b.name ?? ''))
}

/** @desc 图像类条目额外清掉其映射到的浏览器图像缓存条目，并返回被清掉的 URL 以便释放 objectURL */
const purgeEntryImages = async (key: string): Promise<string[]> => {
    if (typeof caches === 'undefined') return []
    const map = memoryCache.get(key) ?? (await getLocal<Record<string, string>>(key, ICON_TTL))
    if (!map) return []
    const urls = Object.values(map)
    try {
        const cache = await caches.open(DATA_CDN_CACHE_NAME)
        await Promise.all(urls.map((url) => cache.delete(url)))
    } catch {}
    return urls
}

/** @desc 删除单条缓存（内存 + localStorage + IDB 三层同步，图像类附带清图，下次访问重新拉取） */
export async function deleteCacheEntry(key: string): Promise<void> {
    if (!browser) return
    if (parseCacheKey(key)?.category === 'image') {
        const urls = await purgeEntryImages(key)
        for (const url of urls) {
            const objectUrl = objectUrls.get(url)
            if (!objectUrl) continue
            URL.revokeObjectURL(objectUrl)
            objectUrls.delete(url)
        }
        hydratedMaps.delete(key)
    }
    memoryCache.delete(key)
    inFlight.delete(key)
    try {
        localStorage.removeItem(key)
    } catch {}
    await idbDelete(key)
}

/** @desc 分类清理接口数据缓存（仅限 wuwa-afyg:v4: 命名空间，不影响用户工程/预设） */
export async function clearCacheCategory(kind: CacheCategory): Promise<void> {
    const entries = await listCacheEntries(kind)
    await Promise.all(entries.map((e) => deleteCacheEntry(e.key)))
    // 图像类额外清空 Service Worker 图像缓存桶
    if (kind === 'image' && typeof caches !== 'undefined') {
        await caches.delete(DATA_CDN_CACHE_NAME).catch(() => {})
    }
}

/** @desc 统计某类缓存的条目数 */
export async function countCacheCategory(kind: CacheCategory): Promise<number> {
    return (await listCacheEntries(kind)).length
}
