<script lang="ts">
    /** @desc 速查内容主体（角色 tab + 基础属性/武器/声骸/套装/技能/共鸣链 + 右键菜单）：由速查弹窗与侧边栏速查共用，挂载即视为打开 */
    import { fade } from 'svelte/transition'
    import { getCharacterInfo, getWeaponInfo, getEchoInfo, getEchoSetInfo } from '$lib/api/data-cache'
    import {
        getCharacterIcons,
        getWeaponIcons,
        getEchoIcons,
        getEchoSetIcons,
        getTagIcons,
        getElementIcons,
        getWeaponTypeIcons
    } from '$lib/api/data-cache'
    import { richTextToHtml, colorizeNumbers } from '$lib/utils/rich-text'
    import { MOTION_MS, slideParams } from '$lib/utils/motion'
    import { getActiveId } from '$lib/data/project.svelte'
    import { attachSessionScroll, readSessionScroll, readSessionTab, writeSessionTab } from '$lib/data/view-session'
    import { ELEMENT_COLORS } from '$lib/consts/game-terms'
    import { getAccent, getActiveId as getThemeMode, tagColorOf } from '$lib/theme'
    import { hexToOklch } from '$lib/theme/tag-ink'
    import type { CharacterInfo, CharacterTag, WeaponInfo } from '$lib/api/types'
    import type { CharSlot } from '$lib/types/project'
    import Icon from '@iconify/svelte'
    import { fallbackIcon } from '$lib/utils/icons'
    import type { ComponentsProps } from '$lib/types'
    import {
        compareStatAttrs,
        dedupeStatNodes,
        formatSubstatValue,
        mergeTriggerSets,
        statNodeKey
    } from './quick-lookup.utils'

    interface Props extends ComponentsProps {
        team: [CharSlot, CharSlot, CharSlot]
        onCreateCustomHit?: (name: string) => void
        showCustomHitOption?: boolean
        /** @desc 当前阶段是否锁定（锁定时创建类菜单项禁用） */
        locked?: boolean
        tabBarPosition?: 'top' | 'bottom'
        onclose?: () => void
    }

    let {
        team,
        onCreateCustomHit,
        showCustomHitOption = true,
        locked = false,
        tabBarPosition = 'top',
        onclose,
        class: className,
        style: styleProp
    }: Props = $props()

    let charIndex = $state(0)
    let charData = $state<CharacterInfo | null>(null)
    let weaponData = $state<WeaponInfo | null>(null)
    let echoSkillData = $state<{ desc: string; values: [string, string, string][] } | null>(null)
    let setBonuses = $state<{ name: string; pieces: number[]; bonuses: Record<string, string> }[] | null>(null)
    let loading = $state(false)
    /** @desc 各类图标缓存（角色/武器/声骸/套装/属性/武器类型） */
    let charIcons = $state<Record<string, string>>({})
    let weaponIcons = $state<Record<string, string>>({})
    let echoIcons = $state<Record<string, string>>({})
    let setIcons = $state<Record<string, string>>({})
    let tagIcons = $state<Record<string, string>>({})
    let elementIcons = $state<Record<string, string>>({})
    let weaponTypeIcons = $state<Record<string, string>>({})
    /** @desc 右键菜单（复制 / 创建自定义直伤 / 跳转）状态 */
    let ctxShow = $state(false)
    /** @desc 右键时的原始鼠标位置（视口坐标） */
    let ctxRaw = $state({ x: 0, y: 0 })
    /** @desc 菜单实测尺寸（用于 clamp） */
    let ctxSize = $state({ w: 0, h: 0 })
    /** @desc 是否已完成尺寸测量（未测量前先隐藏，避免"先错位后跳正"的闪烁） */
    let ctxMeasured = $state(false)
    let ctxMenuEl = $state<HTMLElement | null>(null)
    let scrollContainer = $state<HTMLDivElement | null>(null)

    let charNames = $derived(team.map((s) => s.character).filter((c): c is string => c !== null))
    let currentSlot = $derived(team[charIndex])

    /**
     * @desc ── 视角记忆（会话级，见 `$lib/data/view-session`）──
     * 速查挂在侧栏/弹窗上，**不随工程切换重挂载**，故这里用 `$derived` 跟随活动工程；
     * 记的是**角色名**而不是下标 —— 队伍换人后下标会指到别人身上。
     */
    const sessionProjectId = $derived(getActiveId())
    /** @desc 已按哪个工程恢复过页签（换工程才恢复一次，之后用户的切换不被覆盖） */
    let appliedSessionProjectId = ''
    $effect(() => {
        const id = sessionProjectId
        if (appliedSessionProjectId === id) return
        appliedSessionProjectId = id
        const stored = readSessionTab(id, 'quick-lookup')
        const idx = stored ? charNames.indexOf(stored) : -1
        charIndex = idx >= 0 ? idx : 0
    })

    /** @desc 切角色页签：记住本次选择（切走再回来、切工程再回来都回到这个角色） */
    const selectChar = (i: number) => {
        charIndex = i
        const name = charNames[i]
        if (name) writeSessionTab(sessionProjectId, 'quick-lookup', name)
    }
    /** @desc 角色定位标签（v3 角色详情带回；老缓存里没有该字段时兜底为空） */
    let charTags = $derived(charData?.tags ?? [])
    /** @desc 标签色：由当前主题的列/行计算，不再直接使用上游色值 */
    const accent = $derived(getAccent())
    const themeMode = $derived(getThemeMode() === 'light' ? ('light' as const) : ('dark' as const))
    const tagColor = (tag: CharacterTag): string =>
        tag.color
            ? tagColorOf(tag.color, accent.column, accent.row, themeMode, (hex) => hexToOklch(hex).h)
            : 'var(--theme-accent-text)'
    /**
     * @desc 角色固有节点：`inherentSkills` / `statNodes` 已拆分；上游同一节点会成对重复，先按 name+desc 去重（见 `./quick-lookup.utils`）。
     *
     * 顺带记下本页各 `{#each}` 的 key 依据（**上游真源采样**：nanoka `ww/3.7`，全部 64 个角色）：
     *  - `charTags` → `tag.id`（上游对象键，天然唯一）；`charNames` / 右键菜单项 → 索引 / 常量自身唯一；
     *  - `setBonuses` → `name`（`mergeTriggerSets` 已用 Map 按名合并，唯一）；
     *  - `charData.skills[].name`、`skill.values[][0]`、`charData.chains[].name` → 64/64 角色均无重复，故保留值作 key；
     *  - 固有技能 / 固有属性 → **采样发现成对重复**（每个角色都有），故先 `dedupeStatNodes` 再用
     *    `statNodeKey`（name+desc）作 key。
     *  改这些 key 前请重新采样真源，别凭「看起来唯一」判断（T9 教训：重复 key 是运行时报错，不是警告）。
     */
    /** @desc 固有技能 / 固有属性已在 info 结构中拆开；两边都先按 name+desc 去重 */
    let inherentSkills = $derived(dedupeStatNodes(charData?.inherentSkills ?? []))
    let statAttrs = $derived(dedupeStatNodes(charData?.statNodes ?? []))
    let sortedStatAttrs = $derived([...statAttrs].sort(compareStatAttrs))
    /** @desc 普通技能数与技能区卡片总数（普通 + 固有），用于「跳转下一技能」按钮的末项判定 */
    let skillsLen = $derived(charData?.skills.length ?? 0)
    let skillCount = $derived(skillsLen + inherentSkills.length)

    /** @desc 第 i 张技能卡片的「下一个技能类型名」（普通技能看完后接固有技能） */
    function nextSkillTypeName(i: number): string {
        if (i + 1 < skillsLen) return charData?.skills[i + 1]?.type ?? '下一个技能'
        return inherentSkills[0]?.name ?? '固有技能'
    }

    /** @desc 挂载即预加载全部图标（失败项静默忽略） */
    $effect(() => {
        loadIcons()
    })

    /** @desc 当前槽位有角色时拉取角色详情（切角色 tab 时自动触发） */
    $effect(() => {
        if (currentSlot.character) fetchData(currentSlot)
    })

    /**
     * @desc 正文滚动位置的**恢复**：等这一屏内容真正加载完（`!loading && charData`）再写。
     *
     * 位置写在两个 effect 之后：切角色/切工程时先由上面的 `fetchData` 把 `charData` 清空、
     * `loading` 置位，这里读到的就不是上一屏的旧内容 —— 否则会把「上一屏还留着的高度」当成
     * 新内容的，恢复被夹到 0 后又被记成 0（记忆被写坏）。
     */
    let restoredScrollKey = ''
    $effect(() => {
        const el = scrollContainer
        const name = currentSlot.character ?? ''
        if (!el || loading || !charData || !name) return
        const key = `${sessionProjectId}|${name}`
        if (restoredScrollKey === key) return
        restoredScrollKey = key
        const pos = readSessionScroll(sessionProjectId, 'quick-lookup', `char:${name}`)
        el.scrollTop = pos?.top ?? 0
        el.scrollLeft = pos?.left ?? 0
    })

    /** @desc 正文滚动位置的**记录**：按角色分别记（每个角色的正文长度差别很大）；加载中不记，避免把空容器记成 0 */
    $effect(() => {
        const el = scrollContainer
        const name = currentSlot.character ?? ''
        if (!el || loading || !charData || !name) return
        return attachSessionScroll(el, sessionProjectId, 'quick-lookup', `char:${name}`, { restore: false })
    })

    /** @desc 并行加载图标映射（角色 tag 图标走 batch-icons/tags） */
    async function loadIcons() {
        const results = await Promise.allSettled([
            getCharacterIcons(),
            getWeaponIcons(),
            getEchoIcons(),
            getEchoSetIcons(),
            getTagIcons(),
            getElementIcons(),
            getWeaponTypeIcons()
        ])
        const [ci, wi, ei, si, ti, eli, wti] = results
        if (ci.status === 'fulfilled') charIcons = ci.value
        if (wi.status === 'fulfilled') weaponIcons = wi.value
        if (ei.status === 'fulfilled') echoIcons = ei.value
        if (si.status === 'fulfilled') setIcons = si.value
        if (ti.status === 'fulfilled') tagIcons = ti.value
        if (eli.status === 'fulfilled') elementIcons = eli.value
        if (wti.status === 'fulfilled') weaponTypeIcons = wti.value
    }

    /** @desc 拉取角色/武器/声骸技能/套装加成数据（并行，失败静默）；套装按名字合并多件数段 */
    async function fetchData(slot: CharSlot) {
        if (!slot.character) return
        loading = true
        charData = null
        weaponData = null
        echoSkillData = null
        setBonuses = null
        try {
            const ci = await getCharacterInfo(slot.character)
            charData = ci
            if (slot.weapon)
                getWeaponInfo(slot.weapon)
                    .then((w) => (weaponData = w))
                    .catch(() => {})
            const echoName = slot.echoes[0]?.name
            if (echoName)
                getEchoInfo(echoName)
                    .then((e) => (echoSkillData = e.skill))
                    .catch(() => {})
            if (slot.triggerSets.length > 0) {
                const setResults = await Promise.allSettled(slot.triggerSets.map((s) => getEchoSetInfo(s.name)))
                // 同名多件数合并 + 丢掉无加成的套装（纯逻辑已抽到 `./quick-lookup.utils`）
                setBonuses = mergeTriggerSets(slot.triggerSets, (i) => {
                    const r = setResults[i]
                    return r.status === 'fulfilled' ? r.value.bonuses : {}
                })
            }
        } catch {
            /* ignore */
        }
        loading = false
    }

    /** @desc 记录右键菜单位置并显示（clientX/Y = 视口坐标，配合 fixed 定位与 clamp） */
    function handleCtxMenu(e: MouseEvent) {
        e.preventDefault()
        ctxRaw = { x: e.clientX, y: e.clientY }
        ctxMeasured = false
        ctxShow = true
    }

    /**
     * @desc 右键菜单定位：先把菜单挂到 document.body（portal），避免被祖先的 transform/backdrop-filter
     * 变成"相对祖先定位"而错位；再由 $derived 按实测尺寸 clamp 到视口内（四边各留 8px）。
     * 注意：测量只写 ctxSize（不读它），clamp 在 $derived 里算——避免 effect 自依赖导致死循环卡顿。
     */
    const portal = (node: HTMLElement) => {
        document.body.appendChild(node)
        return { destroy: () => node.remove() }
    }

    $effect(() => {
        // @desc 关闭时**不复位** ctxMeasured：它只管菜单的 `visibility`，而退场过渡期间必须保持
        // visible，否则退场元素会在第一帧被擦掉（与 `ui/select.svelte` 里「pos 刻意不在 close() 清空」同因）。
        // 重新打开时 handleCtxMenu 已先置 false，故测量/定位行为与改动前完全一致。
        if (!ctxShow) return
        const el = ctxMenuEl
        if (!el) return
        const rect = el.getBoundingClientRect()
        ctxSize = { w: rect.width, h: rect.height }
        ctxMeasured = true
    })

    /** @desc 最终位置 = 原始鼠标位置按菜单实际尺寸夹进视口 */
    let ctxPos = $derived.by(() => {
        const margin = 8
        const maxX = Math.max(margin, window.innerWidth - ctxSize.w - margin)
        const maxY = Math.max(margin, window.innerHeight - ctxSize.h - margin)
        return {
            x: Math.min(Math.max(margin, ctxRaw.x), maxX),
            y: Math.min(Math.max(margin, ctxRaw.y), maxY)
        }
    })

    /** @desc 复制选中文本到剪贴板 */
    function handleCopy() {
        const s = window.getSelection()?.toString()
        if (s) navigator.clipboard.writeText(s).catch(() => {})
        ctxShow = false
    }

    /** @desc 用选中文本创建自定义直伤并关闭速查 */
    function handleCreateCustomHit() {
        const s = window.getSelection()?.toString()
        if (s && onCreateCustomHit) {
            onCreateCustomHit(s.trim())
            onclose?.()
        }
        ctxShow = false
    }

    /** @desc 右键菜单快速跳转：滚动到带 data-jump 锚点的分区标题（仅滚动速查内容容器） */
    function jumpToSection(key: string) {
        const el = scrollContainer?.querySelector<HTMLElement>(`[data-jump="${key}"]`)
        if (el && scrollContainer) {
            const top =
                el.getBoundingClientRect().top - scrollContainer.getBoundingClientRect().top + scrollContainer.scrollTop
            scrollContainer.scrollTo({ top: Math.max(0, top - 8), behavior: 'smooth' })
        }
        ctxShow = false
    }

    /** @desc 滚动容器到顶/到底 */
    function handleScrollTop() {
        scrollContainer?.scrollTo({ top: 0, behavior: 'smooth' })
        ctxShow = false
    }

    function handleScrollBottom() {
        if (scrollContainer) scrollContainer.scrollTo({ top: scrollContainer.scrollHeight, behavior: 'smooth' })
        ctxShow = false
    }

    /** @desc 平滑滚动到下一个技能卡片（仅滚动速查内容容器，避免带动外层页面） */
    function jumpToSkill(nextIdx: number) {
        const el = scrollContainer?.querySelector<HTMLElement>(`[data-skill-index="${nextIdx}"]`)
        if (el && scrollContainer) {
            const top =
                el.getBoundingClientRect().top - scrollContainer.getBoundingClientRect().top + scrollContainer.scrollTop
            scrollContainer.scrollTo({ top, behavior: 'smooth' })
        }
    }

    /** @desc 富文本渲染辅助：空串容错 / 转 HTML 并高亮数字（按描述文本 memo，避免重渲染时整页重复着色） */
    const img = (p: string) => p || ''
    const _rdCache = new Map<string, string>()
    const rd = (s: string) => {
        const cached = _rdCache.get(s)
        if (cached !== undefined) return cached
        const html = colorizeNumbers(richTextToHtml(s))
        if (_rdCache.size > 500) _rdCache.clear()
        _rdCache.set(s, html)
        return html
    }
    /** @desc 副属性数值格式化：小数（<1）转百分比（纯函数在 `./quick-lookup.utils`） */
    const fmtSubVal = formatSubstatValue
</script>

<!-- @desc 速查内容根容器：填充父级 flex-col（非滚动），内含角色 tab 栏（顶部或底部）+ 滚动正文 -->
<div class="flex min-h-0 flex-1 flex-col gap-2 p-2 {className}" style={styleProp}>
    {#if tabBarPosition === 'top'}
        <div class="bento-flat flex shrink-0 gap-1 overflow-x-auto rounded-xl p-1">
            {#each charNames as name, i (i)}
                <button
                    type="button"
                    data-press=""
                    onclick={() => {
                        selectChar(i)
                    }}
                    class={[
                        'flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-black transition-colors',
                        i === charIndex
                            ? 'bg-(--theme-accent-bg) text-(--theme-accent-text-on-bg)'
                            : 'text-(--theme-modal-text)/50 hover:bg-(--theme-card-bg-focused)'
                    ].join(' ')}
                >
                    {#if img(charIcons[name])}<img
                            src={img(charIcons[name])}
                            alt=""
                            use:fallbackIcon={'/icons/placeholder-character.svg'}
                            class="size-5 shrink-0 rounded-full object-cover"
                        />{/if}<span class="one-line">{name}</span>
                </button>
            {/each}
        </div>
    {/if}
    <!-- @desc 滚动正文：角色详情（基础属性/武器/首位声骸/套装加成/技能/固有技能/固有属性/共鸣链）/无角色提示 -->
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
        bind:this={scrollContainer}
        class="min-h-0 flex-1 overflow-y-auto hide-scrollbar select-text"
        oncontextmenu={handleCtxMenu}
    >
        <div class="px-0.5 py-0.5">
            {#if loading}
                <div class="flex items-center justify-center py-16 text-sm text-(--theme-modal-text)/50">加载中...</div>
            {:else if charData}
                <div class="flex flex-col gap-3">
                    <!-- @desc 角色头部：头像 + 名字 + 星级 + 属性 + 武器类型 -->
                    <div class="bento flex items-center gap-3 p-4" style="--i: 0">
                        {#if img(charIcons[currentSlot.character ?? ''])}<img
                                src={img(charIcons[currentSlot.character ?? ''])}
                                alt=""
                                use:fallbackIcon={'/icons/placeholder-character.svg'}
                                class="size-14 rounded-xl object-contain"
                                style="background: var(--theme-input-bg);"
                            />{/if}
                        <div class="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                            <span class="one-line text-xl font-black tracking-tight">{currentSlot.character}</span>
                            <span class="text-sm text-(--theme-buff-yellow-text)">{'★'.repeat(charData.rarity)}</span>
                            {#if img(elementIcons[charData.element])}<img
                                    src={img(elementIcons[charData.element])}
                                    alt=""
                                    class="size-5"
                                />{:else}
                                <span
                                    class="rounded-lg px-1.5 py-0.5 text-xs"
                                    style="background: var(--theme-input-bg);">{charData.element}</span
                                >{/if}
                            {#if img(weaponTypeIcons[charData.weaponType])}<img
                                    src={img(weaponTypeIcons[charData.weaponType])}
                                    alt=""
                                    class="size-5 w-icon"
                                />{:else}
                                <span
                                    class="rounded-lg px-1.5 py-0.5 text-xs"
                                    style="background: var(--theme-input-bg);">{charData.weaponType}</span
                                >{/if}
                        </div>
                    </div>
                    <!-- @desc 角色标签区：上游定位标签（主力输出/快速协奏…）；图标是白色蒙版，用同一「墨水色」上色 -->
                    {#if charTags.length > 0}
                        <section class="bento p-4" style="--i: 1">
                            <div class="flex flex-wrap gap-2">
                                {#each charTags as tag (tag.id)}
                                    <span
                                        class="tag-chip inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-xs font-black"
                                        style="--tag-color: {tagColor(
                                            tag
                                        )}; border-color: color-mix(in srgb, var(--tag-ink) 45%, transparent); background: color-mix(in srgb, var(--tag-ink) 12%, transparent);"
                                    >
                                        {#if img(tagIcons[tag.icon])}
                                            <span
                                                class="tag-chip-icon size-3.5 shrink-0"
                                                style="-webkit-mask: url('{tagIcons[
                                                    tag.icon
                                                ]}') center / contain no-repeat; mask: url('{tagIcons[
                                                    tag.icon
                                                ]}') center / contain no-repeat;"
                                            ></span>
                                        {/if}
                                        {tag.name}
                                    </span>
                                {/each}
                            </div>
                        </section>
                    {/if}
                    <!-- @desc 基础属性区：Lv90 生命/攻击/防御/谐度破坏增幅 -->
                    <section class="bento p-4" style="--i: 2">
                        <div class="grid grid-cols-4 gap-2">
                            <div
                                class="rounded-lg border p-2.5 text-center"
                                style="border-color: var(--theme-divider-border); background: var(--theme-input-bg);"
                            >
                                <div class="text-xs text-(--theme-modal-text)/40">基础生命</div>
                                <div class="mt-0.5 text-sm font-black tabular-nums">{charData.lv90BaseStats.hp}</div>
                            </div>
                            <div
                                class="rounded-lg border p-2.5 text-center"
                                style="border-color: var(--theme-divider-border); background: var(--theme-input-bg);"
                            >
                                <div class="text-xs text-(--theme-modal-text)/40">基础攻击</div>
                                <div class="mt-0.5 text-sm font-black tabular-nums">{charData.lv90BaseStats.atk}</div>
                            </div>
                            <div
                                class="rounded-lg border p-2.5 text-center"
                                style="border-color: var(--theme-divider-border); background: var(--theme-input-bg);"
                            >
                                <div class="text-xs text-(--theme-modal-text)/40">基础防御</div>
                                <div class="mt-0.5 text-sm font-black tabular-nums">{charData.lv90BaseStats.def}</div>
                            </div>
                            <div
                                class="rounded-lg border p-2.5 text-center"
                                style="border-color: var(--theme-divider-border); background: var(--theme-input-bg);"
                            >
                                <div class="text-xs text-(--theme-modal-text)/40">谐度破坏增幅</div>
                                <div class="mt-0.5 text-sm font-black tabular-nums">
                                    {charData.lv90BaseStats.tuneBreakBoost}
                                </div>
                            </div>
                        </div>
                    </section>
                    <!-- @desc 武器区：图标/名字/星级/基础攻击/副属性 + 武器效果富文本 -->
                    {#if currentSlot.weapon}
                        <section class="bento p-4" style="--i: 3" data-jump="weapon">
                            <div class="bento-flat flex flex-col gap-2 rounded-xl p-3">
                                <div class="flex items-center gap-2">
                                    {#if img(weaponIcons[currentSlot.weapon])}<img
                                            src={img(weaponIcons[currentSlot.weapon])}
                                            alt=""
                                            use:fallbackIcon={'/icons/placeholder-weapon.svg'}
                                            class="size-8 rounded-lg object-contain"
                                            style="background: var(--theme-input-bg);"
                                        />{/if}
                                    <div>
                                        <div class="flex items-center gap-1.5 text-sm font-black tracking-tight">
                                            <span>{currentSlot.weapon}</span>{#if weaponData}<span
                                                    class="text-(--theme-buff-yellow-text) text-sm"
                                                    >{'★'.repeat(weaponData.rarity)}</span
                                                >{/if}
                                        </div>
                                        {#if weaponData}
                                            <div
                                                class="text-sm text-(--theme-modal-text)/50 mt-0.5 flex items-center gap-2 flex-wrap"
                                            >
                                                <span>基础攻击</span>
                                                <span class="text-(--theme-accent-text)">{weaponData.lv90BaseAtk}</span>
                                                <span class="text-(--theme-modal-text)/20">|</span>
                                                <span>{weaponData.substat.name}</span>
                                                <span class="text-(--theme-accent-text)"
                                                    >{fmtSubVal(weaponData.substat.value)}</span
                                                >
                                            </div>
                                        {/if}
                                    </div>
                                </div>
                                {#if weaponData}<div class="mt-1 text-sm leading-relaxed text-(--theme-modal-text)/60">
                                        {@html rd(weaponData.effect.desc)}
                                    </div>{/if}
                            </div>
                        </section>
                    {/if}
                    <!-- @desc 首位声骸区：图标/名字/Cost/套装名 + 声骸技能描述 -->
                    {#if currentSlot.echoes[0]?.name}
                        <section class="bento p-4" style="--i: 4" data-jump="echo">
                            <div class="bento-flat rounded-xl p-3">
                                <div class="flex items-center gap-2">
                                    {#if img(echoIcons[currentSlot.echoes[0].name])}<img
                                            src={img(echoIcons[currentSlot.echoes[0].name])}
                                            alt=""
                                            use:fallbackIcon={'/icons/placeholder-echo.svg'}
                                            class="size-8 rounded-lg object-contain"
                                            style="background: var(--theme-input-bg);"
                                        />{/if}
                                    <div class="text-sm font-black tracking-tight">
                                        {currentSlot.echoes[0].name}<span class="text-(--theme-modal-text)/50 ml-1"
                                            >(C{currentSlot.echoes[0].cost})</span
                                        >{#if currentSlot.triggerSets.length > 0}<span
                                                class="text-sm text-(--theme-accent-text) ml-1.5"
                                                >[{currentSlot.triggerSets[0].name}]</span
                                            >{/if}
                                    </div>
                                </div>
                                {#if echoSkillData}<div
                                        class="mt-2 text-sm leading-relaxed text-(--theme-modal-text)/60"
                                    >
                                        {@html rd(echoSkillData.desc)}
                                    </div>{/if}
                            </div>
                        </section>
                    {/if}
                    <!-- @desc 套装加成区：逐套装展示已装备件数对应的加成描述 -->
                    {#if setBonuses}
                        <section class="bento p-4" style="--i: 5">
                            <div class="flex flex-col gap-2">
                                {#each setBonuses as set (set.name)}
                                    <div class="bento-flat rounded-xl p-3">
                                        <div class="flex items-center gap-2 mb-2">
                                            {#if img(setIcons[set.name])}<img
                                                    src={img(setIcons[set.name])}
                                                    alt=""
                                                    use:fallbackIcon={'/icons/placeholder-echo-set.svg'}
                                                    class="size-6 rounded-lg object-contain"
                                                    style="background: var(--theme-input-bg);"
                                                />{/if}
                                            <span class="text-sm font-black tracking-tight">{set.name}</span>
                                            <span class="text-sm text-(--theme-modal-text)/50"
                                                >({set.pieces.join('件 + ')}件)</span
                                            >
                                        </div>
                                        <div class="space-y-0.5">
                                            {#each Object.entries(set.bonuses).filter( ([pieces]) => set.pieces.includes(Number(pieces)) ) as [pieces, desc] (pieces)}
                                                <div class="text-sm">
                                                    <span class="text-(--theme-accent-text) font-medium"
                                                        >{pieces}件套</span
                                                    ><span class="text-(--theme-modal-text)/70 ml-1"
                                                        >{@html rd(desc)}</span
                                                    >
                                                </div>
                                            {/each}
                                        </div>
                                    </div>
                                {/each}
                            </div>
                        </section>
                    {/if}
                    <!-- @desc 技能区：普通技能（含倍率数值/偏谐值/共鸣能量明细）+ 固有技能 -->
                    <section class="bento p-4" style="--i: 6" data-jump="skill">
                        <div class="flex flex-col gap-2">
                            {#each charData.skills as skill, i (skill.name)}
                                <div class="bento-flat rounded-xl" data-skill-index={i}>
                                    <div
                                        class="flex items-center gap-2 px-3 py-2.5 text-sm font-medium text-(--theme-modal-text)"
                                    >
                                        <span
                                            class="shrink-0 rounded-md bg-(--theme-input-bg) px-1.5 py-0.5 text-xs text-(--theme-modal-text)/50"
                                            >{skill.type}</span
                                        >
                                        <span class="one-line min-w-0 flex-1 text-sm font-black">{skill.name}</span>
                                        {#if i + 1 < skillCount}
                                            <button
                                                onclick={() => jumpToSkill(i + 1)}
                                                class="ml-auto inline-flex shrink-0 items-center gap-1 rounded-lg border border-(--theme-divider-border) px-2 py-0.5 text-xs text-(--theme-modal-text)/55 transition-colors hover:border-(--theme-accent-bg) hover:text-(--theme-modal-text)"
                                            >
                                                <Icon icon="mdi:arrow-down-bold" class="size-3 shrink-0" />
                                                跳转到{nextSkillTypeName(i)}
                                            </button>
                                        {/if}
                                    </div>
                                    <div class="px-3 pb-2 text-sm leading-relaxed text-(--theme-modal-text)/60">
                                        {@html rd(skill.desc)}
                                    </div>
                                    {#if skill.values.length > 0}
                                        <div class="flex flex-col gap-1 px-3 pb-3">
                                            {#each skill.values as [vname, vvalue, velement, venergy, vtune] (vname)}
                                                <div
                                                    class="rounded-lg bg-(--theme-input-bg) px-2 py-1.5 text-sm text-(--theme-modal-text)/70"
                                                >
                                                    <div class="flex items-center justify-between gap-2">
                                                        <span
                                                            class="one-line min-w-0 flex-1 text-(--theme-modal-text)/50"
                                                            >{vname}</span
                                                        >
                                                        <span
                                                            class="flex shrink-0 items-center gap-2 text-xs leading-snug"
                                                        >
                                                            <span class="tabular-nums whitespace-nowrap">{vvalue}</span>
                                                            {#if velement}
                                                                <span
                                                                    class="tabular-nums whitespace-nowrap"
                                                                    style="color: {ELEMENT_COLORS[velement] ??
                                                                        'var(--theme-modal-text)'}">{velement}</span
                                                                >
                                                            {/if}
                                                        </span>
                                                    </div>
                                                    {#if vtune != null || venergy != null}
                                                        <div class="mt-1 flex items-center justify-end gap-1.5">
                                                            {#if vtune != null}
                                                                <span
                                                                    class="rounded-md border border-(--theme-accent-bg) px-1.5 py-0.5 text-xs tabular-nums whitespace-nowrap text-(--theme-accent-text) opacity-75"
                                                                    >{vtune} 偏谐值</span
                                                                >
                                                            {/if}
                                                            {#if venergy != null}
                                                                <span
                                                                    class="rounded-md border border-(--theme-accent-bg) px-1.5 py-0.5 text-xs tabular-nums whitespace-nowrap text-(--theme-accent-text) opacity-75"
                                                                    >{venergy} 共鸣能量</span
                                                                >
                                                            {/if}
                                                        </div>
                                                    {/if}
                                                </div>
                                            {/each}
                                        </div>
                                    {/if}
                                </div>
                            {/each}
                            {#each inherentSkills as skill, j (statNodeKey(skill))}
                                <div class="bento-flat rounded-xl" data-skill-index={skillsLen + j}>
                                    <div
                                        class="flex items-center gap-2 px-3 py-2.5 text-sm font-medium text-(--theme-modal-text)"
                                    >
                                        <span
                                            class="shrink-0 rounded-md bg-(--theme-input-bg) px-1.5 py-0.5 text-xs text-(--theme-modal-text)/50"
                                            >固有技能</span
                                        >
                                        <span class="one-line min-w-0 flex-1 text-sm font-black">{skill.name}</span>
                                        {#if skillsLen + j + 1 < skillCount}
                                            <button
                                                onclick={() => jumpToSkill(skillsLen + j + 1)}
                                                class="ml-auto inline-flex shrink-0 items-center gap-1 rounded-lg border border-(--theme-divider-border) px-2 py-0.5 text-xs text-(--theme-modal-text)/55 transition-colors hover:border-(--theme-accent-bg) hover:text-(--theme-modal-text)"
                                            >
                                                <Icon icon="mdi:arrow-down-bold" class="size-3 shrink-0" />
                                                跳转到{inherentSkills[j + 1]?.name ?? '下一个技能'}
                                            </button>
                                        {/if}
                                    </div>
                                    <div class="px-3 pb-2 text-sm leading-relaxed text-(--theme-modal-text)/60">
                                        {@html rd(skill.desc)}
                                    </div>
                                </div>
                            {/each}
                        </div>
                    </section>
                    <!-- @desc 固有属性区：双列网格展示「XX提升」数值 -->
                    {#if statAttrs.length > 0}
                        <section class="bento p-4" style="--i: 7" data-jump="innate">
                            <div class="grid grid-cols-2 gap-2">
                                {#each sortedStatAttrs as attr (statNodeKey(attr))}
                                    <div class="bento-flat rounded-xl p-2.5">
                                        <div class="one-line text-xs text-(--theme-modal-text)/40">{attr.name}</div>
                                        {#if attr.desc}
                                            <div class="mt-0.5 text-sm font-black tabular-nums leading-relaxed">
                                                {@html rd(attr.desc)}
                                            </div>
                                        {/if}
                                    </div>
                                {/each}
                            </div>
                        </section>
                    {/if}
                    <!-- @desc 共鸣链区：C1~C6 描述 -->
                    {#if charData.chains.length > 0}
                        <section class="bento p-4" style="--i: 8" data-jump="chain">
                            <div class="flex flex-col gap-2">
                                {#each charData.chains as chain, i (chain.name)}
                                    <div class="bento-flat rounded-xl px-3 py-2">
                                        <div class="flex items-center gap-2 text-sm font-black tracking-tight">
                                            <span class="shrink-0 text-xs text-(--theme-modal-text)/40">C{i + 1}</span>
                                            <span class="one-line min-w-0 flex-1">{chain.name}</span>
                                        </div>
                                        <div class="mt-1 text-sm leading-relaxed text-(--theme-modal-text)/60">
                                            {@html rd(chain.desc)}
                                        </div>
                                    </div>
                                {/each}
                            </div>
                        </section>
                    {/if}
                </div>
            {:else}
                <div class="flex items-center justify-center py-16 text-sm text-(--theme-modal-text)/40">
                    选择角色查看详情
                </div>
            {/if}
        </div>
    </div>
    {#if tabBarPosition === 'bottom'}
        <div class="@container bento-flat flex shrink-0 gap-1 overflow-x-auto rounded-xl p-1">
            {#each charNames as name, i (i)}
                <button
                    type="button"
                    data-press=""
                    onclick={() => {
                        selectChar(i)
                    }}
                    class={[
                        'flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-black whitespace-nowrap transition-colors @max-[200px]:px-1.5',
                        i === charIndex
                            ? 'bg-(--theme-accent-bg) text-(--theme-accent-text-on-bg)'
                            : 'text-(--theme-modal-text)/50 hover:bg-(--theme-card-bg-focused)'
                    ].join(' ')}
                >
                    {#if img(charIcons[name])}<img
                            src={img(charIcons[name])}
                            alt=""
                            use:fallbackIcon={'/icons/placeholder-character.svg'}
                            class="inline size-5 shrink-0 rounded-full object-cover"
                        />{/if}<span class="whitespace-nowrap {img(charIcons[name]) ? 'hidden @[320px]:inline' : ''}"
                        >{name}</span
                    >
                </button>
            {/each}
        </div>
    {/if}
</div>

<!-- @desc 右键菜单：复制选中文本 / 创建自定义直伤 / 快速跳转（武器/首位声骸/技能/固有属性/共鸣链）（点击遮罩关闭） -->
{#if ctxShow}
    <!-- @desc 退场动效：挂在遮罩这一层，菜单面板的进场 `animate-pop-in` 保持原样（同节点再挂过渡会双重动画）；
         本层淡出即连菜单一起淡出（opacity 分组作用于整棵子树）。--motion-fast 档（120ms）：浮层菜单短促退场，
         与 layout/modal.svelte 的 130ms 同感；减弱动态效果由 slideParams 压到 1ms。 -->
    <!-- svelte-ignore a11y_click_events_have_key_events -->
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
        class="fixed inset-0 z-(--z-popover)"
        use:portal
        onclick={() => (ctxShow = false)}
        oncontextmenu={(e) => e.preventDefault()}
        out:fade={slideParams(MOTION_MS.fast)}
    >
        <div
            bind:this={ctxMenuEl}
            class="animate-pop-in glass absolute min-w-40 rounded-xl border p-1.5"
            style="left: {ctxPos.x}px; top: {ctxPos.y}px; visibility: {ctxMeasured
                ? 'visible'
                : 'hidden'}; background: color-mix(in srgb, var(--theme-modal-bg) 92%, transparent); border-color: var(--theme-divider-border);"
        >
            <button
                type="button"
                data-press=""
                onclick={handleCopy}
                class="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-(--theme-modal-text) transition-colors hover:bg-(--theme-card-bg-focused)"
            >
                <Icon icon="mdi:content-copy" class="size-4 shrink-0" />
                <span class="one-line">复制</span>
            </button>
            {#if showCustomHitOption}
                <button
                    type="button"
                    data-press=""
                    disabled={locked}
                    onclick={handleCreateCustomHit}
                    class="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-(--theme-buff-yellow-text) transition-colors hover:bg-(--theme-card-bg-focused) disabled:cursor-not-allowed disabled:opacity-40"
                >
                    <Icon icon="mdi:plus-circle-outline" class="size-4 shrink-0" />
                    <span class="one-line">创建自定义直伤</span>
                </button>
            {/if}
            <div class="h-1"></div>
            <!-- @desc 快速跳转：武器 / 首位声骸 / 技能 / 固有属性 / 共鸣链 -->
            {#each [{ key: 'weapon', label: '跳转到武器', icon: 'mdi:sword' }, { key: 'echo', label: '跳转到首位声骸', icon: 'mdi:circle-double' }, { key: 'skill', label: '跳转到技能', icon: 'mdi:flash-outline' }, { key: 'innate', label: '跳转到固有属性', icon: 'mdi:star-four-points-outline' }, { key: 'chain', label: '跳转到共鸣链', icon: 'mdi:link-variant' }] as item (item.key)}
                <button
                    type="button"
                    data-press=""
                    onclick={() => jumpToSection(item.key)}
                    class="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-(--theme-modal-text) transition-colors hover:bg-(--theme-card-bg-focused)"
                >
                    <Icon icon={item.icon} class="size-4 shrink-0" />
                    <span class="one-line">{item.label}</span>
                </button>
            {/each}
        </div>
    </div>
{/if}

<!-- @desc 富文本着色样式：属性标题/高亮/元素色/数字/上下标等全局样式 -->

<style>
    /* 角色标签「墨水色」：上游只给一个为深色底挑的亮色，白天近白底上直接当文字色会糊（1.25~3.47:1）。
       色相法：保留上游色相/彩度，只按昼夜挪 OKLCh 明度 —— 白天 --theme-tag-ink-l 存在 → 压到 42%；
       黑夜主题清掉该变量 → var(..., l) 落到 l 关键字 = 上游原色（观感不变）。
       不支持相对颜色语法的浏览器退回上游原色（文字偏淡，但不至于看不见）。 */
    .tag-chip {
        --tag-ink: var(--tag-color);
        color: var(--tag-ink);
    }
    .tag-chip-icon {
        background-color: var(--tag-ink);
    }
    @supports (color: oklch(from currentColor l c h)) {
        .tag-chip {
            --tag-ink: oklch(from var(--tag-color) var(--theme-tag-ink-l, l) c h);
        }
    }
    :global(.select-text) ::selection {
        background: color-mix(in srgb, var(--theme-modal-text) 25%, transparent);
    }
    :global(.rich-color-title) {
        color: var(--theme-layout-text);
        font-weight: 700;
    }
    :global(.rich-color-highlight) {
        color: var(--theme-accent-bg);
        font-weight: 600;
    }
    :global(.rich-color-ice) {
        color: var(--theme-element-冷凝);
    }
    :global(.rich-color-fire) {
        color: var(--theme-element-热熔);
    }
    :global(.rich-color-thunder) {
        color: var(--theme-element-导电);
    }
    :global(.rich-color-wind) {
        color: var(--theme-element-气动);
    }
    :global(.rich-color-light) {
        color: var(--theme-element-衍射);
    }
    :global(.rich-color-dark) {
        color: var(--theme-element-湮灭);
    }
    :global(.rich-size-xl) {
        font-size: 1.125rem;
    }
    :global(.rich-size-xs) {
        font-size: 0.875rem;
        opacity: 0.3;
    }
    :global(.rich-te) {
        color: var(--theme-accent-bg);
        border-bottom: 1px dashed var(--theme-accent-bg);
    }
    :global(.rich-highlight) {
        background: color-mix(in srgb, var(--theme-accent-bg) 25%, transparent);
        padding: 0 0.25em;
        border-radius: var(--radius-xs);
    }
    :global(.rich-num) {
        color: var(--theme-num);
    }
    :global(.hide-scrollbar) {
        scrollbar-width: none;
        -ms-overflow-style: none;
    }
    :global(.hide-scrollbar::-webkit-scrollbar) {
        display: none;
    }
</style>
