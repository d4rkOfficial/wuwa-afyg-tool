// 工坊域工具：工程广场/分享/下载/源切换、游戏数据（版本/实体/图片）、共享数据（Buff 集/标准词条）
import { defineTool } from './registry'
import {
    getWorkshopInstances,
    getActiveWorkshopId,
    getActiveWorkshopUrl,
    setActiveWorkshop,
    addWorkshop,
    removeWorkshop,
    resetWorkshop
} from '$lib/data/workshop.svelte'
import {
    getCharacterList,
    getWeaponList,
    getEchoList,
    getEchoSetList,
    getCharacterInfo,
    getWeaponInfo,
    getEchoInfo,
    getEchoSetInfo,
    getRecommendedWeapons
} from '$lib/api/data-cache'
import { gameFetch, workshopDataFetch } from '$lib/api/client'
import { getWWVersion, ensureVersion } from '$lib/api/client-version'
import { parseProjectFile, importProjects, getProjects } from '$lib/data/project.svelte'
import type { Project } from '$lib/types/project'
import {
    getBuffEntities,
    loadBuffLibrary,
    syncBuffLibrary,
    getBuffLibrarySyncedAt,
    getBuffLibraryError
} from '$lib/data/buff-library.svelte'
import { fetchSubstatPlansFromShare } from '$lib/data/substat-library.svelte'
import { normalizeAnyPlanSlots, planSubstatTotal } from '$lib/substat/standard'
import type { EchoSlotConfig } from '$lib/calc/config.types'

const str = (v: unknown): string => String(v ?? '').trim()

const normalizeEntity = (raw: unknown): string => {
    const v = str(raw).toLowerCase().replace(/_/g, '-')
    const map: Record<string, string> = {
        character: 'character',
        char: 'character',
        character_: 'character',
        weapon: 'weapon',
        echo: 'echo',
        'echo-set': 'echo-set',
        echoset: 'echo-set',
        set: 'echo-set',
        'character-portrait': 'character-portrait',
        portrait: 'character-portrait',
        tags: 'tags',
        tag: 'tags'
    }
    const out = map[v]
    if (!out) throw new Error(`无效实体类型：${str(raw)}（可用：character/weapon/echo/echo-set）`)
    return out
}

const normalizeImageEntity = (raw: unknown): string => {
    const v = str(raw).toLowerCase().replace(/_/g, '-')
    const map: Record<string, string> = {
        character: 'character',
        char: 'character',
        weapon: 'weapon',
        echo: 'echo',
        'echo-set': 'echo-set',
        echoset: 'echo-set',
        set: 'echo-set',
        'character-portrait': 'character-portrait',
        portrait: 'character-portrait',
        tags: 'tags',
        tag: 'tags'
    }
    const out = map[v]
    if (!out) {
        throw new Error(`无效图片实体类型：${str(raw)}（可用：character/weapon/echo/echo-set/character-portrait/tags）`)
    }
    return out
}

const fetchSharedProjects = async (params: {
    page?: number
    perPage?: number
    sort?: string
    q?: string
}): Promise<{ projects: unknown[]; total: number; page: number; perPage: number }> => {
    const page = Math.max(1, Math.floor(Number(params.page) || 1))
    const perPage = Math.max(1, Math.min(50, Math.floor(Number(params.perPage) || 12)))
    const sort = params.sort === 'heat' ? 'heat' : 'newest'
    const search = new URLSearchParams({
        page: String(page),
        perPage: String(perPage),
        sort,
        excludeAnon: '1'
    })
    if (params.q?.trim()) search.set('q', params.q.trim())
    const base = getActiveWorkshopUrl().replace(/\/+$/, '')
    const res = await fetch(`${base}/api/public/projects?${search}`)
    if (!res.ok) throw new Error(`工坊工程列表请求失败（HTTP ${res.status}）`)
    const json = (await res.json()) as { projects?: unknown[]; total?: number; page?: number; perPage?: number }
    return {
        projects: Array.isArray(json.projects) ? json.projects : [],
        total: Number(json.total) || 0,
        page: Number(json.page) || page,
        perPage: Number(json.perPage) || perPage
    }
}

const fetchProjectFileText = async (code: string): Promise<string> => {
    const rawCode = str(code)
    if (!rawCode) throw new Error('缺少分享码 code（可从 workshop_projects(action="list") 获取）')
    const base = getActiveWorkshopUrl().replace(/\/+$/, '')
    const res = await fetch(`${base}/share/${encodeURIComponent(rawCode)}/download`)
    if (!res.ok) throw new Error(res.status === 404 ? '分享已失效' : `下载工程失败（HTTP ${res.status}）`)
    return await res.text()
}

const projectDetailOf = (project: Project, code: string) => ({
    code,
    id: project.id,
    name: project.name,
    team: project.team.map((slot, i) => ({
        slot: i + 1,
        character: slot.character,
        weapon: slot.weapon,
        chain: slot.chain ?? 0,
        refinement: slot.refinement ?? 1,
        triggerSets: slot.triggerSets,
        firstEcho: slot.echoes?.[0]?.name ?? null
    })),
    phases: Object.fromEntries(
        ['team', 'timeline', 'buff', 'calculation', 'config'].map((k) => [
            k,
            { locked: project.phases?.[k as keyof typeof project.phases]?.locked === true }
        ])
    ),
    buffCount: project.buffs?.length ?? 0,
    customHitCount: Object.values(project.customSkillHits ?? {}).reduce((n, list) => n + (list?.length ?? 0), 0)
})

defineTool('workshop_projects', {
    description:
        '工坊工程接口与分享源管理。action=sources 查看已配置的分享源（工坊实例）与当前激活源；action=switch_source 切换当前分享源（id 或 url）；action=add_source 添加分享源（url）；action=remove_source 移除分享源（id，至少保留 1 个）；action=reset_sources 恢复默认分享源；action=list 列出当前分享源的工坊工程广场（page/perPage≤50/sort=newest|heat/q 关键词，返回 projects 与 total）；action=detail 查看分享码对应的工程详情（code，读取并解析工程但不导入本地）；action=download 下载并导入分享码对应的工程到本地工程列表（code，不自动切换活动工程，返回导入的工程 id 与名称）。分享源只影响工程广场/分享/下载；游戏数据与 Buff 集/标准词条始终来自默认工坊。',
    parameters: {
        type: 'object',
        properties: {
            action: {
                type: 'string',
                enum: [
                    'sources',
                    'switch_source',
                    'add_source',
                    'remove_source',
                    'reset_sources',
                    'list',
                    'detail',
                    'download'
                ],
                description: '操作类型（默认 list）'
            },
            id: { type: 'string', description: '分享源实例 id（switch_source/remove_source）' },
            url: { type: 'string', description: '分享源地址（switch_source 或 add_source）' },
            code: { type: 'string', description: '分享码（detail/download）' },
            page: { type: 'number', description: '页码（默认 1）' },
            perPage: { type: 'number', description: '每页条数（1-50，默认 12）' },
            sort: { type: 'string', enum: ['newest', 'heat'], description: '排序（默认 newest）' },
            q: { type: 'string', description: '关键词（标题/作者）' }
        }
    },
    handler: async (args) => {
        const action = str(args.action) || 'list'
        if (action === 'sources') {
            return {
                activeId: getActiveWorkshopId(),
                activeUrl: getActiveWorkshopUrl(),
                sources: getWorkshopInstances().map((i) => ({
                    id: i.id,
                    url: i.url,
                    title: i.title ?? null,
                    active: i.id === getActiveWorkshopId()
                }))
            }
        }
        if (action === 'switch_source') {
            const id = str(args.id)
            const url = str(args.url).replace(/\/+$/, '')
            const list = getWorkshopInstances()
            const hit = id
                ? list.find((i) => i.id === id)
                : url
                  ? list.find((i) => i.url.replace(/\/+$/, '') === url)
                  : undefined
            if (!hit) throw new Error('未找到该分享源；用 action="sources" 查看可用列表')
            await setActiveWorkshop(hit.id)
            return { switched: true, activeId: hit.id, activeUrl: hit.url }
        }
        if (action === 'add_source') {
            const url = str(args.url)
            if (!url) throw new Error('缺少 url')
            const ok = await addWorkshop(url)
            if (!ok) throw new Error('添加失败：地址为空或已存在')
            return {
                added: true,
                sources: getWorkshopInstances().map((i) => ({ id: i.id, url: i.url, title: i.title ?? null }))
            }
        }
        if (action === 'remove_source') {
            const id = str(args.id)
            if (!id) throw new Error('缺少 id')
            if (getWorkshopInstances().length <= 1) throw new Error('至少保留 1 个分享源')
            if (!getWorkshopInstances().some((i) => i.id === id)) throw new Error(`未找到分享源：${id}`)
            await removeWorkshop(id)
            return { removed: true, activeId: getActiveWorkshopId() }
        }
        if (action === 'reset_sources') {
            await resetWorkshop()
            return {
                reset: true,
                activeId: getActiveWorkshopId(),
                sources: getWorkshopInstances().map((i) => ({ id: i.id, url: i.url }))
            }
        }
        if (action === 'list') {
            const data = await fetchSharedProjects({
                page: args.page as number | undefined,
                perPage: args.perPage as number | undefined,
                sort: args.sort as string | undefined,
                q: args.q as string | undefined
            })
            return { source: getActiveWorkshopUrl(), ...data }
        }
        if (action === 'detail') {
            const code = str(args.code)
            const text = await fetchProjectFileText(code)
            const projects = parseProjectFile(text)
            if (projects.length === 0) throw new Error('工程文件为空')
            return { source: getActiveWorkshopUrl(), ...projectDetailOf(projects[0], code) }
        }
        if (action === 'download') {
            const code = str(args.code)
            const text = await fetchProjectFileText(code)
            const parsed = parseProjectFile(text)
            const before = new Set(getProjects().map((p) => p.id))
            importProjects(parsed)
            const added = getProjects().filter((p) => !before.has(p.id))
            return {
                downloaded: true,
                code,
                importedCount: added.length,
                projects: added.map((p) => ({ id: p.id, name: p.name })),
                hint: '工程已导入本地列表；需要编辑时用 manage_projects(action="switch", id=…)，不会自动切换当前工程'
            }
        }
        throw new Error(
            'action 须为 sources、switch_source、add_source、remove_source、reset_sources、list、detail 或 download'
        )
    }
})

defineTool('workshop_game', {
    description:
        '读取默认工坊的游戏数据接口。action=version 获取游戏数据版本（当前版本 latest 与可用版本 available）；action=list 列出某类图鉴实体（entity：character/weapon/echo/echo-set，可带 query 按名称过滤；返回名称、属性、武器类型、星级、cost、套装等）；action=info 获取单个实体完整信息（entity + name；角色含技能、共鸣链、固有技能与推荐武器，武器含效果与副词条，声骸含技能文案，套装含效果；用于核对实体文案、Buff 条件与机制，避免臆测）；action=images 获取某类实体的图片 URL 映射（entity：character/weapon/echo/echo-set/character-portrait/tags；可用 query 过滤名称）；action=image 获取单个实体的图片 URL（entity + name；variant=portrait 可让角色取立绘，默认图标）。',
    parameters: {
        type: 'object',
        properties: {
            action: {
                type: 'string',
                enum: ['version', 'list', 'info', 'images', 'image'],
                description: '操作类型（默认 version）'
            },
            entity: { type: 'string', description: '实体类型：character/weapon/echo/echo-set/character-portrait/tags' },
            name: { type: 'string', description: '实体名称（info/image 必填）' },
            query: { type: 'string', description: 'list/images 时按名称过滤' },
            variant: { type: 'string', enum: ['icon', 'portrait'], description: '角色图片变体（默认 icon）' }
        }
    },
    handler: async (args) => {
        const action = str(args.action) || 'version'
        if (action === 'version') {
            const raw = await gameFetch<{ latest?: string; available?: string[] }>('/version/available')
            await ensureVersion()
            return {
                latest: raw.latest ?? getWWVersion(),
                available: raw.available ?? [],
                localVersion: getWWVersion()
            }
        }
        if (action === 'list') {
            const entity = normalizeEntity(args.entity)
            const query = str(args.query).toLowerCase()
            const match = (name: string) => !query || name.toLowerCase().includes(query)
            if (entity === 'character') {
                const items = await getCharacterList()
                return {
                    entity,
                    items: items
                        .filter((c) => match(c.name))
                        .map((c) => ({ name: c.name, element: c.element, weaponType: c.weaponType, star: c.star }))
                }
            }
            if (entity === 'weapon') {
                const items = await getWeaponList()
                return {
                    entity,
                    items: items
                        .filter((w) => match(w.name))
                        .map((w) => ({ name: w.name, weaponType: w.weaponType, star: w.star }))
                }
            }
            if (entity === 'echo') {
                const items = await getEchoList()
                return {
                    entity,
                    items: items.filter((e) => match(e.name)).map((e) => ({ name: e.name, cost: e.cost, sets: e.sets }))
                }
            }
            const items = await getEchoSetList()
            return {
                entity,
                items: items.filter((s) => match(s.name)).map((s) => ({ name: s.name, pieces: s.pieces }))
            }
        }
        if (action === 'info') {
            const entity = normalizeEntity(args.entity)
            const name = str(args.name)
            if (!name) throw new Error('缺少 name')
            try {
                if (entity === 'character') {
                    const info = await getCharacterInfo(name)
                    const recommended = await getRecommendedWeapons(name).catch(() => [])
                    return { entity, name, info, recommendedWeapons: recommended }
                }
                if (entity === 'weapon') return { entity, name, info: await getWeaponInfo(name) }
                if (entity === 'echo') return { entity, name, info: await getEchoInfo(name) }
                return { entity, name, info: await getEchoSetInfo(name) }
            } catch (e) {
                if (/404/.test(String(e))) throw new Error(`未找到${entity}「${name}」`)
                throw e
            }
        }
        if (action === 'images') {
            const entity = normalizeImageEntity(args.entity)
            const data = await gameFetch<{ images: Record<string, Record<string, string>> }>(
                `/batch-images?entity=${encodeURIComponent(entity)}`
            )
            const map = data.images?.[entity] ?? {}
            const query = str(args.query).toLowerCase()
            const images = Object.fromEntries(
                Object.entries(map).filter(([key]) => !query || key.toLowerCase().includes(query))
            )
            return { entity, count: Object.keys(images).length, images }
        }
        if (action === 'image') {
            const name = str(args.name)
            if (!name) throw new Error('缺少 name')
            let entity = normalizeImageEntity(args.entity)
            if (entity === 'character' && args.variant === 'portrait') entity = 'character-portrait'
            const data = await gameFetch<{ images: Record<string, Record<string, string>> }>(
                `/batch-images?entity=${encodeURIComponent(entity)}`
            )
            const url = data.images?.[entity]?.[name]
            if (!url) throw new Error(`未找到${entity}「${name}」的图片（可用 action="images" 查看名称）`)
            return { entity, name, url }
        }
        throw new Error('action 须为 version、list、info、images 或 image')
    }
})

const slotSummary = (slots: EchoSlotConfig[]) =>
    slots.map((slot, i) => ({
        slot: i + 1,
        cost: slot.cost,
        mainStat: slot.mainStat ? `${slot.mainStat.type} ${slot.mainStat.value}${slot.mainStat.unit}` : null,
        substats: slot.substats.map((s) => `${s.type} ${s.value}${s.unit}`)
    }))

defineTool('workshop_data', {
    description:
        '读取默认工坊的共享数据（Buff 集与标准词条集），与分享源切换无关。action=buff_entities 列出本地已同步的 Buff 集实体（entityType 为 character、weapon、echo、1set、2set、3set、4set、5set，含 entityName、buffCount、source，可用 entityType 或 query 过滤；用于给 buff(action="import") 选择实体）；action=buff_entity 查看某个实体在 Buff 集中的全部 Buff 定义（entityType,entityName；含每个 Buff 的名称、作用域、乘区与规则）；action=buff_search 在 Buff 集中按关键词搜索 Buff、实体；action=substat_sets 读取工坊标准 14 词条集（可选 characterName 查询单个角色；不传则返回已入库的全部角色概要）；action=refresh 立即从默认工坊同步 Buff 集与标准词条集并返回数量。',
    parameters: {
        type: 'object',
        properties: {
            action: {
                type: 'string',
                enum: ['buff_entities', 'buff_entity', 'buff_search', 'substat_sets', 'refresh'],
                description: '操作类型（默认 buff_entities）'
            },
            entityType: { type: 'string', description: 'Buff 实体类型' },
            entityName: { type: 'string', description: '实体名称（buff_entity 必填）' },
            query: { type: 'string', description: '搜索/过滤关键词' },
            characterName: { type: 'string', description: 'substat_sets 时可选的单角色名' }
        }
    },
    handler: async (args) => {
        const action = str(args.action) || 'buff_entities'
        if (action === 'buff_entities') {
            await loadBuffLibrary()
            const entityType = str(args.entityType)
            const query = str(args.query).toLowerCase()
            const entities = getBuffEntities()
                .filter((e) => !entityType || e.entityType === entityType)
                .filter((e) => !query || e.entityName.toLowerCase().includes(query))
                .map((e) => ({
                    entityType: e.entityType,
                    entityName: e.entityName,
                    buffCount: e.buffs.length,
                    source: e.source ?? 'share'
                }))
            return {
                count: entities.length,
                entities,
                syncedAt: getBuffLibrarySyncedAt(),
                lastError: getBuffLibraryError()
            }
        }
        if (action === 'buff_entity') {
            await loadBuffLibrary()
            const entityType = str(args.entityType)
            const entityName = str(args.entityName)
            if (!entityType || !entityName) throw new Error('缺少 entityType 或 entityName')
            const hit = getBuffEntities().find((e) => e.entityType === entityType && e.entityName === entityName)
            if (!hit) throw new Error(`Buff 集中未找到实体「${entityName}」（entityType=${entityType}）`)
            return {
                entityType: hit.entityType,
                entityName: hit.entityName,
                source: hit.source ?? 'share',
                buffs: hit.buffs.map((b) => ({
                    buffName: b.buffName,
                    scope: b.scope ?? null,
                    exclusive: !!b.exclusive,
                    rules: b.rules ?? [],
                    zones: b.zones
                }))
            }
        }
        if (action === 'buff_search') {
            await loadBuffLibrary()
            const query = str(args.query).toLowerCase()
            if (!query) throw new Error('缺少 query')
            const matches: Array<{
                entityType: string
                entityName: string
                buffName: string
                zones: string[]
                scope: string | null
            }> = []
            for (const e of getBuffEntities()) {
                for (const b of e.buffs) {
                    if (
                        b.buffName.toLowerCase().includes(query) ||
                        e.entityName.toLowerCase().includes(query) ||
                        e.entityType.toLowerCase().includes(query)
                    ) {
                        matches.push({
                            entityType: e.entityType,
                            entityName: e.entityName,
                            buffName: b.buffName,
                            zones: b.zones.map((z) => z.zoneId),
                            scope: b.scope ?? null
                        })
                    }
                }
            }
            return { query, count: matches.length, matches: matches.slice(0, 120) }
        }
        if (action === 'substat_sets') {
            const characterName = str(args.characterName)
            const path = characterName
                ? `/api/substat-sets?character_name=${encodeURIComponent(characterName)}`
                : '/api/substat-sets'
            const json = await workshopDataFetch<{
                substatSets?: Array<{ character_name?: string; plan?: unknown }>
            }>(path)
            const rows = json.substatSets ?? []
            if (characterName) {
                const row = rows.find((r) => (r.character_name ?? '').trim() === characterName) ?? rows[0]
                if (!row) throw new Error(`工坊没有「${characterName}」的标准词条数据`)
                const slots = normalizeAnyPlanSlots(row.plan)
                if (!slots) throw new Error('标准词条数据格式非法')
                return {
                    character: row.character_name ?? characterName,
                    substatTotal: planSubstatTotal(slots),
                    slots: slotSummary(slots)
                }
            }
            return {
                count: rows.length,
                characters: rows.map((r) => r.character_name ?? '').filter(Boolean)
            }
        }
        if (action === 'refresh') {
            const buff = await syncBuffLibrary()
            const substat = await fetchSubstatPlansFromShare()
            return {
                buff: { ok: buff.ok, added: buff.added, error: buff.error ?? null },
                substat: { ok: substat.ok, added: substat.added, error: substat.error ?? null }
            }
        }
        throw new Error('action 须为 buff_entities、buff_entity、buff_search、substat_sets 或 refresh')
    }
})
