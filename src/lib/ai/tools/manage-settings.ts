// 设置管理工具：读取/修改设置项、键位、快捷键、AI 配置与缓存
import { defineTool } from './registry'
import {
    BG_MASK_MAX,
    BG_MASK_MIN,
    PALETTE_COLUMNS,
    PALETTE_ROWS,
    getAccent,
    getActiveId,
    getBackground,
    getBackgroundImage,
    resetBackground,
    setAccent,
    setActiveTheme,
    setBackgroundImage,
    setBackgroundSource,
    setBgImageEffect,
    type AccentColumn,
    type PaletteRow,
    type ThemeMode
} from '$lib/theme'
import { getCalcViewMode, normalizeCalcViewMode, setCalcViewMode } from '$lib/data/calc-view.svelte'
import { getSimplifyToolbar, setSimplifyToolbar } from '$lib/data/toolbar-prefs.svelte'
import { getSimplifyContextMenu, setSimplifyContextMenu } from '$lib/data/context-menu-prefs.svelte'
import {
    getGpuAccel,
    getReloadOnProfileChange,
    getReloadOnResultRefresh,
    setGpuAccel,
    setReloadOnProfileChange,
    setReloadOnResultRefresh
} from '$lib/data/render-prefs.svelte'
import { clearCache, clearCacheCategory, countCacheCategory, type CacheCategory } from '$lib/api/data-cache'
import { getKeyMapEntries, resetKeyMap, updateKeyMapEntry } from '$lib/data/keymap.svelte'
import {
    getShortcutDef,
    getShortcutKey,
    getShortcuts,
    resetShortcuts,
    updateShortcut
} from '$lib/data/shortcuts.svelte'
import {
    addProfile,
    coerceContextWindow,
    coerceDirectRequest,
    coerceMaxOutputTokens,
    coerceMaxToolRounds,
    coerceModels,
    coerceProviderHeaders,
    deleteProfile,
    getActiveProfileId,
    getAiProfiles,
    setActiveProfile,
    updateProfile,
    type AiProfile
} from '$lib/ai/config.svelte'
import { getGenPrefs, updateGenPrefs } from '$lib/data/ai-prefs.svelte'
import {
    DEFAULT_LOCK_WATERMARK_TEXT,
    LOCK_WATERMARK_TEXT_MAX,
    TOAST_POSITIONS,
    getConfirmDeletes,
    getModalClosePosition,
    getMultiEntryExpand,
    getSidebarActions,
    getEffectiveLockWatermarkText,
    getLockWatermark,
    getToastPosition,
    setConfirmDeletes,
    setModalClosePosition,
    setMultiEntryExpand,
    setSidebarActions,
    setLockWatermark,
    setLockWatermarkText,
    setToastPosition,
    type ToastPosition
} from '$lib/data/interaction-prefs.svelte'
import {
    getKuroActiveRole,
    getKuroReason,
    getKuroSession,
    getKuroValid,
    setKuroRoleId
} from '$lib/kuro-app/kuro.svelte'

const str = (v: unknown): string => String(v ?? '').trim()

function resolveMode(raw: unknown): ThemeMode {
    const v = str(raw).toLowerCase()
    if (v === 'light' || v === '白天') return 'light'
    if (v === 'dark' || v === '黑夜') return 'dark'
    return getActiveId() === 'light' ? 'light' : 'dark'
}

function toBool(v: unknown, key: string): boolean {
    if (typeof v === 'boolean') return v
    if (v === 'true' || v === 1 || v === '1') return true
    if (v === 'false' || v === 0 || v === '0') return false
    throw new Error(`key ${key} 的值须为布尔（true/false）`)
}

function toNum(v: unknown, key: string): number {
    const n = Number(v)
    if (!Number.isFinite(n)) throw new Error(`key ${key} 的值须为数字`)
    return n
}

function clampNum(v: unknown, key: string, min: number, max: number): number {
    const n = toNum(v, key)
    if (n < min || n > max) throw new Error(`key ${key} 的值须在 ${min}-${max} 之间`)
    return n
}

const KEY_APPLYERS: Record<string, { label: string; apply: (v: unknown) => Promise<unknown> }> = {
    theme_mode: {
        label: '明暗模式',
        apply: async (v) => {
            const mode = str(v)
            if (mode !== 'dark' && mode !== 'light') throw new Error('theme_mode 须为 dark/light')
            await setActiveTheme(mode)
            return mode
        }
    },
    theme_accent: {
        label: '主色调（列 + 行）',
        apply: async (v) => {
            const obj = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
            const columnRaw = str(obj.column ?? v) as AccentColumn
            const rowRaw = str(obj.row ?? 'material') as PaletteRow
            if (columnRaw && !PALETTE_COLUMNS.includes(columnRaw)) {
                throw new Error(`theme_accent.column 须为 ${PALETTE_COLUMNS.join('/')}`)
            }
            if (!PALETTE_ROWS.includes(rowRaw)) throw new Error(`theme_accent.row 须为 ${PALETTE_ROWS.join('/')}`)
            await setAccent({ column: columnRaw || getAccent().column, row: rowRaw })
            const now = getAccent()
            return { column: now.column, row: now.row }
        }
    },
    theme_background_image: {
        label: '背景图',
        apply: async (v) => {
            const obj = v && typeof v === 'object' ? (v as Record<string, unknown>) : null
            const url = str(obj ? obj.url : v)
            if (url && !/^(https?:\/\/|data:image\/)/i.test(url)) {
                throw new Error('主题背景图须为 http(s):// 图片地址、data:image 数据，或空字符串（恢复默认水彩）')
            }
            const mode = resolveMode(obj?.mode)
            await setBackgroundImage(url, mode)
            return { mode: mode === 'light' ? '白天' : '黑夜', source: url ? 'custom' : 'default' }
        }
    },
    theme_background_source: {
        label: '背景来源',
        apply: async (v) => {
            const source = str(v)
            if (source !== 'default' && source !== 'none') {
                throw new Error('theme_background_source 须为 default/none')
            }
            const mode = resolveMode((v as { mode?: unknown })?.mode)
            await setBackgroundSource(source, mode)
            return { mode: mode === 'light' ? '白天' : '黑夜', source }
        }
    },
    theme_bg_image_effect: {
        label: '背景图效果（模糊/遮罩）',
        apply: async (v) => {
            const obj = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
            const mode = resolveMode(obj.mode)
            const patch: { blur?: number; mask?: number } = {}
            if (obj.blur !== undefined) patch.blur = clampNum(obj.blur, 'theme_bg_image_effect.blur', 0, 32)
            if (obj.mask !== undefined) {
                patch.mask = clampNum(obj.mask, 'theme_bg_image_effect.mask', BG_MASK_MIN, BG_MASK_MAX)
            }
            if (!Object.keys(patch).length) {
                throw new Error(`须提供 blur（0-32）或 mask（${BG_MASK_MIN} 全黑 ~ 0 原图 ~ ${BG_MASK_MAX} 极白）`)
            }
            await setBgImageEffect(patch, mode)
            const now = getBackground(mode)
            return { mode: mode === 'light' ? '白天' : '黑夜', blur: now.blur, mask: now.mask }
        }
    },
    appearance_reset: {
        label: '恢复默认背景（当前昼夜）',
        apply: async (v) => {
            const mode = resolveMode(v)
            await resetBackground(mode)
            const now = getBackground(mode)
            return { mode: mode === 'light' ? '白天' : '黑夜', source: now.source, blur: now.blur, mask: now.mask }
        }
    },
    calc_view: {
        label: '拉表视图',
        apply: async (v) => {
            const mode = normalizeCalcViewMode(str(v))
            if (!mode) throw new Error('calc_view 须为 categorized（分类平铺）/segmented（分段平铺）')
            setCalcViewMode(mode)
            return mode
        }
    },
    simplify_toolbar: {
        label: '简化底部工具栏',
        apply: async (v) => {
            const b = toBool(v, 'simplify_toolbar')
            setSimplifyToolbar(b)
            return b
        }
    },
    simplify_context_menu: {
        label: '简化右键菜单',
        apply: async (v) => {
            const b = toBool(v, 'simplify_context_menu')
            setSimplifyContextMenu(b)
            return b
        }
    },
    modal_close_position: {
        label: '弹窗关闭按钮位置',
        apply: async (v) => {
            const pos = str(v)
            if (pos !== 'top-left' && pos !== 'top-right') {
                throw new Error('modal_close_position 须为 top-left 或 top-right')
            }
            setModalClosePosition(pos)
            return pos
        }
    },
    sidebar_actions: {
        label: '侧边栏显示新建/导入按钮',
        apply: async (v) => {
            const b = toBool(v, 'sidebar_actions')
            setSidebarActions(b)
            return b
        }
    },
    confirm_deletes: {
        label: '删除前二次确认',
        apply: async (v) => {
            const b = toBool(v, 'confirm_deletes')
            setConfirmDeletes(b)
            return b
        }
    },
    toast_position: {
        label: '消息提示位置',
        apply: async (v) => {
            const pos = str(v) as ToastPosition
            if (!TOAST_POSITIONS.includes(pos)) throw new Error(`toast_position 须为 ${TOAST_POSITIONS.join('/')}`)
            setToastPosition(pos)
            return pos
        }
    },
    multi_entry_expand: {
        label: '结果页允许同时展开多个伤害条目',
        apply: async (v) => {
            const b = toBool(v, 'multi_entry_expand')
            setMultiEntryExpand(b)
            return b
        }
    },
    lock_watermark: {
        label: '显示锁定水印',
        apply: async (v) => {
            const b = toBool(v, 'lock_watermark')
            setLockWatermark(b)
            return b
        }
    },
    lock_watermark_text: {
        label: '锁定水印文本',
        apply: async (v) => {
            const text = str(v).slice(0, LOCK_WATERMARK_TEXT_MAX)
            setLockWatermarkText(text)
            return getEffectiveLockWatermarkText()
        }
    },
    kuro_role: {
        label: '库街区同步使用的绑定角色 roleId',
        apply: async (v) => {
            const roleId = str(v)
            const hit = getKuroSession().roles.find((r) => r.roleId === roleId)
            if (!hit) {
                const list = getKuroSession()
                    .roles.map((r) => `${r.roleId}（${r.nickname ?? '未命名'}）`)
                    .join('、')
                throw new Error(`未找到该 roleId；当前可用：${list || '（未登录或没有绑定角色）'}`)
            }
            setKuroRoleId(roleId)
            return roleId
        }
    },
    gpu_accel: {
        label: '渲染加速（GPU）',
        apply: async (v) => {
            const b = toBool(v, 'gpu_accel')
            setGpuAccel(b)
            return b
        }
    },
    reload_on_result_refresh: {
        label: '刷新结果重载数据',
        apply: async (v) => {
            const b = toBool(v, 'reload_on_result_refresh')
            setReloadOnResultRefresh(b)
            return b
        }
    },
    reload_on_profile_change: {
        label: '链/阶变动重载数据',
        apply: async (v) => {
            const b = toBool(v, 'reload_on_profile_change')
            setReloadOnProfileChange(b)
            return b
        }
    },
    clear_cache: {
        label: '缓存清理',
        apply: async (v) => {
            const kind = str(v)
            if (kind === 'list' || kind === 'info' || kind === 'image') {
                await clearCacheCategory(kind as CacheCategory)
            } else if (kind === 'all') {
                clearCache()
            } else {
                throw new Error('clear_cache 须为 list/info/image/all')
            }
            return {
                kind,
                counts: {
                    list: await countCacheCategory('list'),
                    info: await countCacheCategory('info'),
                    image: await countCacheCategory('image')
                }
            }
        }
    },
    ai_persona_prompt: {
        label: 'AI 助手人设提示词',
        apply: async (v) => {
            const prompt = str(v)
            await updateGenPrefs({ systemPrompt: prompt })
            return prompt ? '已设置' : '已清除（恢复默认）'
        }
    }
}

const maskProfile = (p: AiProfile) => ({
    id: p.id,
    label: p.label,
    baseUrl: p.baseUrl,
    apiKeySet: !!p.apiKey,
    headers: p.headers,
    models: [...p.models],
    contextWindow: p.contextWindow,
    maxOutputTokens: p.maxOutputTokens,
    maxToolRounds: p.maxToolRounds,
    directRequest: p.directRequest
})

const applyProfilePatch = (args: Record<string, unknown>): Partial<AiProfile> => {
    const patch: Partial<AiProfile> = {}
    if (args.label !== undefined) patch.label = str(args.label)
    if (args.baseUrl !== undefined) patch.baseUrl = str(args.baseUrl)
    if (args.models !== undefined) patch.models = coerceModels(args.models)
    else if (args.model !== undefined) patch.models = coerceModels(args.model)
    if (args.apiKey !== undefined) patch.apiKey = str(args.apiKey)
    if (args.headers !== undefined) {
        if (Array.isArray(args.headers)) {
            const record: Record<string, string> = {}
            for (const item of args.headers) {
                if (!item || typeof item !== 'object') continue
                const row = item as { key?: unknown; value?: unknown }
                const key = str(row.key)
                if (key) record[key] = String(row.value ?? '')
            }
            patch.headers = coerceProviderHeaders(record)
        } else {
            patch.headers = coerceProviderHeaders(args.headers)
        }
    }
    if (args.contextWindow !== undefined) patch.contextWindow = coerceContextWindow(Number(args.contextWindow))
    if (args.maxOutputTokens !== undefined) patch.maxOutputTokens = coerceMaxOutputTokens(Number(args.maxOutputTokens))
    if (args.maxToolRounds !== undefined) patch.maxToolRounds = coerceMaxToolRounds(Number(args.maxToolRounds))
    if (args.directRequest !== undefined) patch.directRequest = coerceDirectRequest(args.directRequest === true)
    return patch
}

defineTool('manage_settings', {
    description:
        '读取或修改应用设置、键位、快捷键、AI 提供商配置与缓存。action=get 读取设置状态（外观主题、交互、性能、库街区登录概要、缓存计数、AI 配置概要等）；action=set 修改设置项（key,value；可用 key 见 get 返回的 modifiableKeys 与描述：theme_mode/theme_accent/theme_background_image/theme_background_source/theme_bg_image_effect/appearance_reset/calc_view/simplify_toolbar/simplify_context_menu/modal_close_position/sidebar_actions/confirm_deletes/toast_position/multi_entry_expand/lock_watermark/lock_watermark_text/kuro_role/gpu_accel/reload_on_result_refresh/reload_on_profile_change/clear_cache(list/info/image/all)/ai_persona_prompt）；action=keymap_get 读取按键图标映射；action=keymap_set 修改单个映射（id,blockKey?,physical?；reset=true 恢复默认）；action=keymap_reset 恢复默认按键映射；action=shortcuts_get 读取界面快捷键；action=shortcuts_set 修改快捷键（id,key）；action=shortcuts_reset 恢复默认快捷键；action=ai_profiles 读取提供商配置列表（apiKey 不返回明文，每个提供商含 headers 与 models）；action=ai_profile_add 新建提供商（label 必填，可选 baseUrl、apiKey、headers 自定义请求头对象、models 模型名数组、contextWindow、maxOutputTokens、maxToolRounds、directRequest）；action=ai_profile_update 修改提供商（id + 可选字段）；action=ai_profile_switch 切换激活提供商（id）；action=ai_profile_delete 删除提供商（id，至少保留 1 个）；action=cache_counts 读取各缓存条目数。',
    parameters: {
        type: 'object',
        properties: {
            action: {
                type: 'string',
                enum: [
                    'get',
                    'set',
                    'keymap_get',
                    'keymap_set',
                    'keymap_reset',
                    'shortcuts_get',
                    'shortcuts_set',
                    'shortcuts_reset',
                    'ai_profiles',
                    'ai_profile_add',
                    'ai_profile_update',
                    'ai_profile_switch',
                    'ai_profile_delete',
                    'cache_counts'
                ],
                description: '操作类型（默认 get）'
            },
            key: { type: 'string', description: 'set 的设置项 key / shortcuts_set 的快捷键组合' },
            value: { type: ['string', 'number', 'boolean', 'object'], description: 'set 的目标值' },
            id: { type: 'string', description: 'keymap_set 的映射 id / ai_profile_* 的配置 id' },
            blockKey: { type: 'string', description: 'keymap_set 的图标 key' },
            physical: { type: 'string', description: 'keymap_set 的物理按键（小写字母或空格）' },
            reset: { type: 'boolean', description: 'keymap_set 时 true 恢复默认' },
            label: { type: 'string', description: 'AI 配置名称' },
            baseUrl: { type: 'string', description: 'AI 配置服务地址' },
            model: { type: 'string', description: '兼容字段：单个模型名（写入 models）' },
            models: { type: 'array', description: '提供商可用模型名列表（字符串数组）' },
            headers: { type: 'object', description: '自定义请求头键值对象（默认 OpenCode 会话头）' },
            apiKey: { type: 'string', description: 'AI 配置 API Key（空串=清除）' },
            contextWindow: { type: 'number', description: '上下文窗口 token 数' },
            maxOutputTokens: { type: 'number', description: '单次最大输出 token' },
            maxToolRounds: { type: 'number', description: '单回合工具轮次上限' },
            directRequest: { type: 'boolean', description: '是否浏览器直连' }
        }
    },
    handler: async (args) => {
        const action = str(args.action) || 'get'
        if (action === 'get') {
            const accentNow = getAccent()
            const backgroundNow = getBackground()
            const prefs = getGenPrefs()
            return {
                theme: {
                    mode: getActiveId(),
                    accent: {
                        column: accentNow.column,
                        row: accentNow.row,
                        columns: PALETTE_COLUMNS,
                        rows: PALETTE_ROWS
                    },
                    background: {
                        mode: getActiveId() === 'light' ? '白天' : '黑夜',
                        source: backgroundNow.source,
                        image: backgroundNow.source === 'custom' && getBackgroundImage() ? '已设置' : '未设置',
                        blur: backgroundNow.blur,
                        mask: backgroundNow.mask
                    }
                },
                interaction: {
                    calcView: getCalcViewMode(),
                    simplifyToolbar: getSimplifyToolbar(),
                    simplifyContextMenu: getSimplifyContextMenu(),
                    confirmDeletes: getConfirmDeletes(),
                    sidebarActions: getSidebarActions(),
                    modalClosePosition: getModalClosePosition(),
                    toastPosition: getToastPosition(),
                    multiEntryExpand: getMultiEntryExpand(),
                    lockWatermark: getLockWatermark(),
                    lockWatermarkText: getEffectiveLockWatermarkText(),
                    lockWatermarkTextDefault: DEFAULT_LOCK_WATERMARK_TEXT
                },
                kuro: {
                    loggedIn: getKuroSession().loggedIn,
                    account: getKuroSession().account?.userName ?? null,
                    valid: getKuroValid(),
                    reason: getKuroReason(),
                    roles: getKuroSession().roles.map((r) => ({
                        roleId: r.roleId,
                        nickname: r.nickname ?? null
                    })),
                    activeRoleId: getKuroActiveRole()?.roleId ?? null
                },
                performance: {
                    gpuAccel: getGpuAccel(),
                    reloadOnResultRefresh: getReloadOnResultRefresh(),
                    reloadOnProfileChange: getReloadOnProfileChange()
                },
                cache: {
                    counts: {
                        list: await countCacheCategory('list'),
                        info: await countCacheCategory('info'),
                        image: await countCacheCategory('image')
                    }
                },
                ai: {
                    personaPrompt: prefs.systemPrompt ? '已自定义' : '默认',
                    profileCount: getAiProfiles().length,
                    activeProfileId: getActiveProfileId()
                },
                keymap: { count: getKeyMapEntries().length },
                shortcuts: { count: getShortcuts().length },
                modifiableKeys: Object.entries(KEY_APPLYERS).map(([key, def]) => `${key}（${def.label}）`)
            }
        }
        if (action === 'set') {
            const key = str(args.key)
            const def = KEY_APPLYERS[key]
            if (!def)
                throw new Error(`未知或不允许修改的设置项「${key}」；可用：${Object.keys(KEY_APPLYERS).join('、')}`)
            const applied = await def.apply(args.value)
            return { key, label: def.label, applied }
        }
        if (action === 'keymap_get') {
            return {
                entries: getKeyMapEntries().map((e) => ({
                    id: e.id,
                    blockKey: e.blockKey,
                    physical: e.physical,
                    label: e.label
                }))
            }
        }
        if (action === 'keymap_set') {
            if (args.reset === true) {
                await resetKeyMap()
                return { reset: true, count: getKeyMapEntries().length }
            }
            const id = str(args.id)
            const existing = getKeyMapEntries().find((e) => e.id === id)
            if (!existing) throw new Error(`按键映射 ${id} 不存在，可用 keymap_get 查看 id`)
            const patch = { ...existing }
            if (args.blockKey !== undefined) {
                const bk = str(args.blockKey)
                if (!bk) throw new Error('blockKey 不能为空')
                patch.blockKey = bk
            }
            if (args.physical !== undefined) {
                const ph = str(args.physical)
                if (ph !== ' ' && !/^[a-z]$/.test(ph)) {
                    throw new Error('physical 须为单个小写字母 a-z 或空格 " "')
                }
                patch.physical = ph
            }
            await updateKeyMapEntry(patch)
            return { id, blockKey: patch.blockKey, physical: patch.physical, label: patch.label }
        }
        if (action === 'keymap_reset') {
            await resetKeyMap()
            return { reset: true, count: getKeyMapEntries().length }
        }
        if (action === 'shortcuts_get') {
            return {
                shortcuts: getShortcuts().map((s) => ({
                    id: s.id,
                    group: s.group,
                    label: s.label,
                    desc: s.desc,
                    defaultKey: s.defaultKey,
                    currentKey: getShortcutKey(s.id),
                    lockedMods: s.lockedMods ?? []
                }))
            }
        }
        if (action === 'shortcuts_set') {
            const id = str(args.id)
            const key = str(args.key)
            if (!id || !key) throw new Error('shortcuts_set 需要 id 与 key（key 为快捷键组合）')
            const def = getShortcutDef(id)
            if (!def) throw new Error(`快捷键 ${id} 不存在，可用 shortcuts_get 查看 id`)
            const conflict = await updateShortcut(id, key)
            if (conflict) throw new Error(`快捷键「${key}」与「${conflict.label}」冲突，未保存`)
            return { id, key, label: def.label }
        }
        if (action === 'shortcuts_reset') {
            await resetShortcuts()
            return { reset: true, count: getShortcuts().length }
        }
        if (action === 'ai_profiles') {
            return { activeId: getActiveProfileId(), profiles: getAiProfiles().map(maskProfile) }
        }
        if (action === 'ai_profile_add') {
            const label = str(args.label)
            if (!label) throw new Error('ai_profile_add 需要 label')
            const profile = await addProfile(label, applyProfilePatch(args))
            return { action, profile: maskProfile(profile) }
        }
        if (action === 'ai_profile_update') {
            const id = str(args.id)
            if (!id) throw new Error('ai_profile_update 需要 id')
            const ok = await updateProfile(id, applyProfilePatch(args))
            if (!ok) throw new Error(`配置 ${id} 不存在`)
            const profile = getAiProfiles().find((p) => p.id === id)
            return { action, profile: profile ? maskProfile(profile) : null }
        }
        if (action === 'ai_profile_switch') {
            const id = str(args.id)
            if (!id) throw new Error('ai_profile_switch 需要 id')
            const ok = await setActiveProfile(id)
            if (!ok) throw new Error(`配置 ${id} 不存在`)
            return { action, activeId: getActiveProfileId() }
        }
        if (action === 'ai_profile_delete') {
            const id = str(args.id)
            if (!id) throw new Error('ai_profile_delete 需要 id')
            if (!getAiProfiles().some((p) => p.id === id)) throw new Error(`配置 ${id} 不存在`)
            if (getAiProfiles().length <= 1) throw new Error('至少保留 1 个 AI 配置文件')
            await deleteProfile(id)
            return { action, deleted: id, activeId: getActiveProfileId() }
        }
        if (action === 'cache_counts') {
            return {
                list: await countCacheCategory('list'),
                info: await countCacheCategory('info'),
                image: await countCacheCategory('image')
            }
        }
        throw new Error('未知 action')
    }
})
