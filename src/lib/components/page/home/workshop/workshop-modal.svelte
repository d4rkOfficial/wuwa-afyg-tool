<script lang="ts">
    import Icon from '@iconify/svelte'
    import type { ComponentsProps } from '$lib/types'
    import Modal from '$lib/components/layout/modal.svelte'
    import Select from '$lib/components/ui/select.svelte'
    import {
        getWorkshopInstances,
        getActiveWorkshopId,
        setActiveWorkshop
    } from '$lib/data/workshop.svelte'
    import {
        getShareState,
        refreshProjects,
        downloadProject,
        setSearch,
        setSort,
        setPage,
        buildImportLink,
        SHARE_SORT_LABELS,
        type ShareProject
    } from '$lib/data/share.svelte'
    import { getCharIconMap, getCharElementMap } from '$lib/project/timeline.store.svelte'
    import { fillCharElementsFromList } from '$lib/data/char-elements.svelte'
    import { addToast } from '$lib/data/toast.svelte'
    import { mergeComponentsStyle } from '$lib/utils/component-style'

    interface Props extends ComponentsProps {
        open: boolean
        onclose?: () => void
        /** 点击列表项「详情」时回调（code → 工坊 /share/xxx 详情页） */
        ondetail?: (code: string) => void
    }

    let { open, onclose, ondetail, backgroundImage, textColor, class: className, style: styleProp }: Props = $props()

    let mergedStyle = $derived(mergeComponentsStyle({ backgroundImage, textColor, style: styleProp }))

    const share = getShareState()
    let charIconMap = $derived(getCharIconMap())
    const charElements = $derived(getCharElementMap())

    /** @desc 工坊下拉：列出全部工坊实例，标题缺失时用地址兜底（沿用项目自定义 Select，不用原生 select） */
    let workshopInstances = $derived(getWorkshopInstances())
    let activeWorkshopId = $derived(getActiveWorkshopId())
    let workshopOptions = $derived(
        workshopInstances.map((inst) => ({
            value: inst.id,
            label: inst.title?.trim() ? inst.title : inst.url.replace(/^https?:\/\//, '')
        }))
    )

    /** @desc 角色元素主题色（getCharElementMap 返回元素名，转 --theme-element-*） */
    const elementColor = (character: string | null | undefined): string => {
        const el = charElements[character ?? '']
        return el ? `var(--theme-element-${el})` : 'var(--theme-muted-text)'
    }

    let downloading = $state<string | null>(null)
    let prevOpen = $state(open)
    let keyword = $state(share.query)

    $effect(() => {
        if (open && !prevOpen) {
            refreshProjects()
        }
        prevOpen = open
    })

    /** @desc 社区工程预览里的角色多半不在当前工程编队里（元素色缓存为空），用角色名录补全后再渲染角标 */
    $effect(() => {
        const names = share.projects.flatMap((p) => p.teamPreview?.names ?? [])
        if (names.length > 0) void fillCharElementsFromList(names)
    })

    let debounceTimer: ReturnType<typeof setTimeout> | undefined
    $effect(() => {
        const value = keyword
        clearTimeout(debounceTimer)
        debounceTimer = setTimeout(() => {
            setSearch(value)
        }, 350)
        return () => clearTimeout(debounceTimer)
    })

    let totalPages = $derived(Math.max(1, Math.ceil(share.total / share.perPage)))

    /** @desc 点作者超链接 / 角色角标 → 回填搜索框并立即检索（角色名由本地检索支持） */
    const searchBy = (text: string) => {
        keyword = text
        void setSearch(text)
    }

    async function handleDownload(code: string, title: string) {
        if (downloading) return
        downloading = code
        const res = await downloadProject(code)
        downloading = null
        if (res.ok) {
            addToast(`已下载并导入「${title}」`, 'success')
        } else {
            addToast(res.error ?? '下载失败', 'error')
        }
    }

    /** @desc 选择工坊：切换分享源后回到首页并刷新列表；输入框 keyword 保持不变 */
    async function handleWorkshopChange(id: string) {
        if (id === activeWorkshopId) return
        await setActiveWorkshop(id)
        setPage(1)
        void refreshProjects()
    }

    async function handleShare(item: ShareProject) {
        const link = buildImportLink(item.code)
        try {
            await navigator.clipboard.writeText(link)
            addToast(`已复制「${item.title}」的分享链接`, 'success')
        } catch {
            addToast(`分享链接：${link}`, 'success')
        }
    }
</script>

<Modal {open} {onclose} backdropClose={false} class={className} style="width: min(96vw, 1360px); {mergedStyle}">
    {#snippet title()}
        <div class="flex min-w-0 items-center gap-2 whitespace-nowrap">
            <Icon icon="mdi:download" class="size-4 shrink-0" style="color: var(--theme-accent-text);" />
            <span class="shrink-0 font-black tracking-tight">下载工程</span>
            <span class="shrink-0 text-(--theme-modal-text)/55">从</span>
            <Select
                options={workshopOptions}
                value={activeWorkshopId}
                size="sm"
                class="w-40 shrink-0"
                onchange={(id) => void handleWorkshopChange(id)}
            />
        </div>
    {/snippet}

    <div class="bento-flat flex items-center justify-between gap-2 p-2">
        <div class="glass flex min-w-0 flex-1 items-center gap-2 rounded-(--radius-sm) px-3 py-1.5">
            <Icon icon="mdi:magnify" class="size-4 shrink-0" style="color: var(--theme-muted-text);" />
            <input
                bind:value={keyword}
                placeholder="搜索标题 / 作者 / 角色"
                aria-label="搜索工坊工程"
                class="min-w-0 flex-1 bg-transparent text-sm text-(--theme-modal-text) outline-none placeholder:text-(--theme-modal-text)/35 focus-visible:shadow-none"
            />
        </div>
        <button
            onclick={() => refreshProjects()}
            disabled={share.loading}
            class="glass flex size-9 shrink-0 items-center justify-center rounded-(--radius-sm) text-(--theme-modal-text)/70 transition-colors hover:text-(--theme-modal-text) disabled:opacity-40"
            title="刷新"
            aria-label="刷新"
        >
            <Icon icon="mdi:refresh" class="size-4" />
        </button>
        <div class="glass flex shrink-0 items-center gap-1 rounded-(--radius-sm) p-1">
            {#each SHARE_SORT_LABELS as opt (opt.value)}
                <button
                    onclick={() => setSort(opt.value)}
                    class={[
                        'rounded-(--radius-xs) px-3 py-1.5 text-sm transition-colors',
                        share.sort === opt.value
                            ? 'bg-(--theme-accent-bg) font-black text-(--theme-accent-text-on-bg)'
                            : 'text-(--theme-modal-text)/55 hover:text-(--theme-modal-text)'
                    ].join(' ')}
                >
                    {opt.label}
                </button>
            {/each}
        </div>
    </div>

    <div class="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-2 xl:gap-x-4">
        {#if share.loading}
            <div
                class="flex items-center justify-center gap-2 py-10 text-sm text-(--theme-modal-text)/40 xl:col-span-2"
            >
                <Icon icon="mdi:loading" class="size-5 animate-spin" />
                加载中…
            </div>
        {:else if share.error}
            <div class="flex flex-col items-center gap-3 py-10 text-sm text-(--theme-modal-text)/40 xl:col-span-2">
                <Icon icon="mdi:cloud-off-outline" class="size-8" />
                无法连接椰果工坊
                <button
                    onclick={() => refreshProjects()}
                    class="inline-flex shrink-0 items-center gap-1 rounded-(--radius-sm) border px-2.5 py-1 text-sm text-(--theme-modal-text)/60 transition-colors hover:text-(--theme-modal-text)"
                    style="border-color: var(--theme-divider-border);"
                >
                    重试
                </button>
            </div>
        {:else if share.projects.length === 0}
            <div class="flex flex-col items-center gap-2 py-10 text-sm text-(--theme-modal-text)/40 xl:col-span-2">
                <Icon icon="mdi:storefront-outline" class="size-8" />
                {share.query.trim() ? '没有匹配的工程' : '还没有人分享工程'}
            </div>
        {:else}
            {#each share.projects as item, index (item.id)}
                {@const names = item.teamPreview?.names?.slice(0, 3) ?? []}
                {@const avatars = names.map((n) => charIconMap[n])}
                <div
                    class="bento group relative flex min-h-[11rem] min-w-0 flex-col overflow-hidden p-4"
                    style="--i: {index}"
                >
                    <!-- 角色头像叠底（右下：1号最大≈卡片高，向左递减；固定 24px 轻微重叠便于分辨，边缘淡出） -->
                    {#if avatars[2]}
                        <div
                            class="pointer-events-none absolute -bottom-2 right-56 z-0 size-20 opacity-40"
                            style="-webkit-mask-image: linear-gradient(to left, transparent, var(--theme-mask-ink) 40%), linear-gradient(to bottom, transparent, var(--theme-mask-ink) 40%); -webkit-mask-composite: source-in; mask-image: linear-gradient(to left, transparent, var(--theme-mask-ink) 40%), linear-gradient(to bottom, transparent, var(--theme-mask-ink) 40%); mask-composite: intersect;"
                        >
                            <img src={avatars[2]} alt="" class="size-full object-cover" />
                        </div>
                    {/if}
                    {#if avatars[1]}
                        <div
                            class="pointer-events-none absolute -bottom-2 right-[8.5rem] z-0 size-28 opacity-40"
                            style="-webkit-mask-image: linear-gradient(to left, transparent, var(--theme-mask-ink) 40%), linear-gradient(to bottom, transparent, var(--theme-mask-ink) 40%); -webkit-mask-composite: source-in; mask-image: linear-gradient(to left, transparent, var(--theme-mask-ink) 40%), linear-gradient(to bottom, transparent, var(--theme-mask-ink) 40%); mask-composite: intersect;"
                        >
                            <img src={avatars[1]} alt="" class="size-full object-cover" />
                        </div>
                    {/if}
                    {#if avatars[0]}
                        <div
                            class="pointer-events-none absolute -bottom-2 right-0 z-0 size-40 opacity-40"
                            style="-webkit-mask-image: linear-gradient(to bottom, transparent, var(--theme-mask-ink) 40%); mask-image: linear-gradient(to bottom, transparent, var(--theme-mask-ink) 40%);"
                        >
                            <img src={avatars[0]} alt="" class="size-full object-cover" />
                        </div>
                    {/if}

                    <!-- 标题 + 版本号 -->
                    <div class="relative z-10 flex items-start gap-2">
                        <h4
                            class="min-w-0 flex-1 truncate text-base font-black leading-tight tracking-tight text-(--theme-modal-text) [text-shadow:0_0_3px_var(--theme-halo-color)]"
                        >
                            {item.title}
                        </h4>
                        {#if item.gameVersion}
                            <span
                                class="glass shrink-0 rounded-(--radius-xs) px-2 py-1 text-sm font-black tracking-[0.12em] text-(--theme-accent-text)"
                            >
                                {item.gameVersion}
                            </span>
                        {/if}
                    </div>

                    <!-- 队伍角色（元素色角标；头像已作叠底，这里只留名字；点按即按角色名搜索） -->
                    {#if names.length > 0}
                        <div class="relative z-10 mt-3 flex flex-wrap items-center gap-2">
                            {#each names as name (name)}
                                <button
                                    onclick={() => searchBy(name)}
                                    class="glass inline-flex items-center gap-1.5 rounded-(--radius-xs) px-2 py-1 text-sm font-black transition-colors hover:brightness-125"
                                    style="color: {elementColor(name)};"
                                    title={`搜索角色「${name}」`}
                                >
                                    {name}
                                    <Icon icon="mdi:magnify" class="size-3.5.5 shrink-0" />
                                </button>
                            {/each}
                        </div>
                    {/if}

                    <!-- 底部：下载量 + 作者（超链接，点按即按作者名搜索）+ 操作按钮 -->
                    <div class="relative z-10 mt-auto flex flex-wrap items-end justify-between gap-x-4 gap-y-2 pt-4">
                        <div class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                            <span
                                class="flex shrink-0 items-baseline gap-1.5 text-sm tracking-[0.18em] text-(--theme-modal-text)/40"
                            >
                                <span
                                    class="text-lg font-black leading-none tabular-nums text-(--theme-modal-text)"
                                    style="text-shadow: 0 0 3px var(--theme-halo-color);">{item.downloads}</span
                                >
                                下载
                            </span>
                            <button
                                onclick={() => searchBy(item.authorName)}
                                class="inline-flex min-w-0 items-center gap-1.5 text-sm font-black tracking-tight text-(--theme-accent-text) underline decoration-dotted underline-offset-4 transition-colors hover:decoration-solid"
                                title={`搜索作者「${item.authorName}」`}
                            >
                                <span class="min-w-0 truncate">{item.authorName}</span>
                                <Icon icon="mdi:magnify" class="size-3.5.5 shrink-0" />
                            </button>
                        </div>
                        <div class="glass flex shrink-0 items-center gap-1.5 rounded-(--radius-sm) p-1">
                            <button
                                onclick={() => handleShare(item)}
                                class="flex size-8 shrink-0 items-center justify-center rounded-(--radius-xs)"
                                style="background: var(--theme-accent-bg); color: var(--theme-accent-text-on-bg);"
                                title="复制分享链接"
                                aria-label="复制分享链接"
                            >
                                <Icon icon="mdi:share-variant" class="size-4" />
                            </button>
                            <button
                                onclick={() => ondetail?.(item.code)}
                                class="flex shrink-0 items-center gap-1 rounded-(--radius-xs) px-2.5 py-1.5 text-sm whitespace-nowrap text-(--theme-accent-text) transition-colors hover:brightness-110"
                                title="查看详情"
                            >
                                <Icon icon="mdi:information-outline" class="size-3.5.5" />
                                详情
                            </button>
                            <button
                                onclick={() => handleDownload(item.code, item.title)}
                                disabled={downloading !== null}
                                class="flex shrink-0 items-center gap-1 rounded-(--radius-xs) px-2.5 py-1.5 text-sm whitespace-nowrap text-(--theme-accent-text) transition-colors hover:brightness-110 disabled:opacity-40"
                            >
                                <Icon
                                    icon={downloading === item.code ? 'mdi:loading' : 'mdi:download'}
                                    class={downloading === item.code ? 'size-3.5.5 animate-spin' : 'size-3.5.5'}
                                />
                                下载
                            </button>
                        </div>
                    </div>
                </div>
            {/each}
        {/if}
    </div>

    {#snippet footer()}
        {#if share.total > 0}
            <div
                class="glass flex items-center justify-between gap-2 rounded-(--radius-lg) px-3 py-2 text-sm text-(--theme-modal-text)/50"
            >
                <span class="shrink-0"
                    >共 <span class="font-black text-(--theme-modal-text)/70">{share.total}</span> 条</span
                >
                <div class="flex items-center gap-2">
                    <button
                        onclick={() => setPage(share.page - 1)}
                        disabled={share.page <= 1}
                        class="glass flex size-8 shrink-0 items-center justify-center rounded-(--radius-xs) text-(--theme-modal-text)/60 transition-colors hover:text-(--theme-modal-text) disabled:pointer-events-none disabled:opacity-40"
                        title="上一页"
                        aria-label="上一页"
                    >
                        <Icon icon="mdi:chevron-left" class="size-4" />
                    </button>
                    <span class="shrink-0 font-black tracking-[0.16em] text-(--theme-modal-text)/50"
                        >{share.page} / {totalPages}</span
                    >
                    <button
                        onclick={() => setPage(share.page + 1)}
                        disabled={share.page >= totalPages}
                        class="glass flex size-8 shrink-0 items-center justify-center rounded-(--radius-xs) text-(--theme-modal-text)/60 transition-colors hover:text-(--theme-modal-text) disabled:pointer-events-none disabled:opacity-40"
                        title="下一页"
                        aria-label="下一页"
                    >
                        <Icon icon="mdi:chevron-right" class="size-4" />
                    </button>
                </div>
            </div>
        {/if}
    {/snippet}
</Modal>
