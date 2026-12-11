<script lang="ts">
    /**
     * @desc 设置 → 归档管理。
     * 状态归属：
     *   - `archiveDeleteTarget`、`closeArchiveDelete`、`doArchiveDelete`
     *     落在 `settings-ui.svelte.ts`：永久删除确认弹窗必须留在外壳（`fixed` 覆盖层不能放进设置面板内容区），
     *     而「关闭二次确认时直接删除」的路径在本组件，两边共用同一份状态与同一个删除实现。
     *   - `weaponIcons` / `echoIcons` / `setIcons` 也落在 store：外壳在**挂载时**（与是否打开设置无关）
     *     就预取这三张图标表，该预取 `$effect` 留在外壳以保持预取时序；若把状态留在本组件，
     *     TabPanel 的 `{#key active}` 会让每次切回归档 tab 都重新预取一次，属行为变化。
     *   - `charIconMap` 只是全局 store `$lib/project/timeline.store.svelte` 的 $derived 视图（非自有状态），随本组件留下。
     *   - `handleArchiveDelete` 无调用方（死代码）：归档专属，保留原样。
     */
    import CachedImage from '$lib/components/ui/cached-image.svelte'
    import Icon from '@iconify/svelte'
    import SectionTitle from '$lib/components/ui/section-title.svelte'
    import Button from '$lib/components/ui/button.svelte'
    import EmptyState from '$lib/components/ui/empty-state.svelte'
    import { getCharIconMap } from '$lib/project/timeline.store.svelte'
    import { addToast, removeToast } from '$lib/data/toast.svelte'
    import {
        buildExportFile,
        deleteProject,
        getArchivedProjects,
        getPhaseOrder,
        unarchiveProject
    } from '$lib/data/project.svelte'
    import { openShareDialog, shareProject } from '$lib/data/share.svelte'
    import { getConfirmDeletes } from '$lib/data/interaction-prefs.svelte'
    import {
        doArchiveDelete,
        getArchiveEchoIcons,
        getArchiveEchoSetIcons,
        getArchiveWeaponIcons,
        setArchiveDeleteTarget
    } from '$lib/components/page/home/settings/settings-ui.svelte'
    import { mergeClass } from '$lib/utils/component-style'
    import type { ComponentsProps } from '$lib/types'
    import { ACTION_BTN, ACTION_BTN_DANGER } from '$lib/components/page/home/settings/utils'

    interface Props extends ComponentsProps {}
    let { class: className, style: styleProp }: Props = $props()

    const archivedProjects = $derived(getArchivedProjects())

    // ── 归档卡片工程信息（角色/武器/声骸/套装 图标）──
    const charIconMap = $derived(getCharIconMap())
    /** @desc 三张图标表由外壳挂载时预取（原时序不变），此处只读视图 */
    const weaponIcons = $derived(getArchiveWeaponIcons())
    const echoIcons = $derived(getArchiveEchoIcons())
    const setIcons = $derived(getArchiveEchoSetIcons())

    async function handleUnarchive(id: string) {
        const p = archivedProjects.find((pr) => pr.id === id)
        if (!p) return
        await unarchiveProject(id)
        addToast(`工程「${p.name}」已取消归档`, 'success')
    }

    function openArchiveDelete(id: string) {
        const p = archivedProjects.find((pr) => pr.id === id)
        if (!p) return
        setArchiveDeleteTarget({ id, name: p.name })
        if (!getConfirmDeletes()) void doArchiveDelete()
    }

    function handleArchiveExport(id: string) {
        const p = archivedProjects.find((pr) => pr.id === id)
        if (!p) return
        const file = buildExportFile(p, getPhaseOrder(), true)
        const blob = new Blob([JSON.stringify(file)], { type: 'application/json' })
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = `${p.name}.json`
        a.click()
        URL.revokeObjectURL(url)
        addToast(`工程「${p.name}」已导出`, 'success')
    }

    async function handleArchiveShare(id: string) {
        const p = archivedProjects.find((pr) => pr.id === id)
        if (!p) return
        const loadingToast = addToast('正在生成分享链接...', 'info', 0)
        const res = await shareProject(p)
        removeToast(loadingToast)
        if (!res.ok) {
            addToast(res.error ?? '分享失败', 'error')
            return
        }
        if (!res.snapshot) {
            addToast('工坊没有返回可用的分享链接', 'error')
            return
        }
        openShareDialog(res.snapshot)
    }

    async function handleArchiveDelete(id: string) {
        const p = archivedProjects.find((pr) => pr.id === id)
        if (!p) return
        await deleteProject(id)
        addToast(`工程「${p.name}」已永久删除`, 'info')
    }

    function formatArchiveDate(ts: number): string {
        return new Date(ts).toLocaleString()
    }
</script>

<!-- Archive management -->
<div class={mergeClass(['flex flex-col', className])} style={styleProp}>
    <section class="bento flex flex-col gap-3 p-5" style="--i: 0">
        <SectionTitle>
            <Icon icon="mdi:archive-outline" class="size-4 shrink-0" style="color: var(--theme-accent-text);" />
            归档管理
        </SectionTitle>
        {#if archivedProjects.length === 0}
            <EmptyState size="lg" class="bento-flat">
                <div class="flex flex-col items-center gap-2">
                    <Icon icon="mdi:archive-outline" class="size-8 text-(--theme-modal-text)/20" />
                    <span>暂无归档的工程</span>
                </div>
            </EmptyState>
        {:else}
            <div class="grid grid-cols-1 items-start gap-3 xl:grid-cols-2">
                {#each archivedProjects as p, index (p.id)}
                    {@const avatars = p.team.map((s) => (s.character ? charIconMap[s.character] : undefined))}
                    <div class="bento group relative overflow-hidden p-4" style="--i: {index + 1}">
                        <!-- 角色头像叠底（右下：1号大→3号小，向右递减；半透明 + 边缘淡出） -->
                        {#if avatars[2]}
                            <div
                                class="pointer-events-none absolute -bottom-3 right-36 z-0 size-16 opacity-40"
                                style="-webkit-mask-image: linear-gradient(to left, transparent, var(--theme-mask-ink) 40%), linear-gradient(to bottom, transparent, var(--theme-mask-ink) 40%); -webkit-mask-composite: source-in; mask-image: linear-gradient(to left, transparent, var(--theme-mask-ink) 40%), linear-gradient(to bottom, transparent, var(--theme-mask-ink) 40%); mask-composite: intersect;"
                            >
                                <CachedImage src={avatars[2]} alt="" class="size-full object-cover" />
                            </div>
                        {/if}
                        {#if avatars[1]}
                            <div
                                class="pointer-events-none absolute -bottom-3 right-[4.5rem] z-0 size-24 opacity-40"
                                style="-webkit-mask-image: linear-gradient(to left, transparent, var(--theme-mask-ink) 40%), linear-gradient(to bottom, transparent, var(--theme-mask-ink) 40%); -webkit-mask-composite: source-in; mask-image: linear-gradient(to left, transparent, var(--theme-mask-ink) 40%), linear-gradient(to bottom, transparent, var(--theme-mask-ink) 40%); mask-composite: intersect;"
                            >
                                <CachedImage src={avatars[1]} alt="" class="size-full object-cover" />
                            </div>
                        {/if}
                        {#if avatars[0]}
                            <div
                                class="pointer-events-none absolute -bottom-3 right-0 z-0 size-32 opacity-40"
                                style="-webkit-mask-image: linear-gradient(to bottom, transparent, var(--theme-mask-ink) 40%); mask-image: linear-gradient(to bottom, transparent, var(--theme-mask-ink) 40%);"
                            >
                                <CachedImage src={avatars[0]} alt="" class="size-full object-cover" />
                            </div>
                        {/if}

                        <div class="relative z-10 flex items-baseline gap-2">
                            <h4
                                class="one-line min-w-0 flex-1 text-base font-black leading-tight tracking-tight text-(--theme-modal-text) [text-shadow:0_0_3px_var(--theme-halo-color)]"
                            >
                                {p.name}
                            </h4>
                            <span class="shrink-0 text-sm tracking-[0.18em] text-(--theme-muted-text)"
                                >{formatArchiveDate(p.createdAt)}</span
                            >
                        </div>

                        <!-- 工程信息：三角色配装（武器 / 首位声骸 / 套装 图标）-->
                        <div class="relative z-10 mt-3 flex flex-col gap-1.5">
                            {#each p.team as slot, si (si)}
                                {#if slot.character}
                                    <div class="flex flex-wrap items-center gap-1.5 text-sm" title={slot.character}>
                                        {#if slot.weapon}
                                            <span
                                                class="glass inline-flex items-center gap-1 rounded-(--radius-xs) px-1.5 py-0.5 text-(--theme-modal-text)/65"
                                            >
                                                {#if weaponIcons[slot.weapon]}
                                                    <CachedImage
                                                        src={weaponIcons[slot.weapon]}
                                                        alt=""
                                                        class="size-3.5 object-contain"
                                                    />
                                                {/if}
                                                {slot.weapon}
                                            </span>
                                        {/if}
                                        {#if slot.echoes?.[0]?.name}
                                            <span
                                                class="glass inline-flex items-center gap-1 rounded-(--radius-xs) px-1.5 py-0.5 text-(--theme-modal-text)/65"
                                                title="首位声骸"
                                            >
                                                {#if echoIcons[slot.echoes[0].name]}
                                                    <CachedImage
                                                        src={echoIcons[slot.echoes[0].name]}
                                                        alt=""
                                                        class="size-3.5 rounded-full object-cover"
                                                    />
                                                {/if}
                                                {slot.echoes[0].name}
                                            </span>
                                        {/if}
                                        {#each slot.triggerSets as ts, ti (ti)}
                                            <span
                                                class="glass inline-flex items-center gap-1 rounded-(--radius-xs) px-1.5 py-0.5 text-(--theme-modal-text)/65"
                                            >
                                                {#if setIcons[ts.name]}
                                                    <CachedImage
                                                        src={setIcons[ts.name]}
                                                        alt=""
                                                        class="size-3.5 rounded-full object-cover"
                                                    />
                                                {/if}
                                                {ts.pieces}件
                                            </span>
                                        {/each}
                                    </div>
                                {/if}
                            {/each}
                        </div>

                        <div
                            class="glass relative z-10 mt-3 flex flex-wrap items-center gap-1.5 rounded-(--radius-sm) p-1.5"
                        >
                            <Button
                                variant="icon-text"
                                size="none"
                                bare
                                onclick={() => handleUnarchive(p.id)}
                                backgroundImage="color-mix(in srgb, var(--theme-accent-bg) 14%, transparent)"
                                textColor="var(--theme-accent-text)"
                                class={ACTION_BTN}
                            >
                                <Icon icon="mdi:archive-arrow-up-outline" class="size-4" />
                                取消归档
                            </Button>
                            <Button
                                variant="icon-text"
                                size="none"
                                bare
                                onclick={() => handleArchiveExport(p.id)}
                                class={ACTION_BTN}
                            >
                                <Icon icon="mdi:file-export" class="size-4" />
                                导出
                            </Button>
                            <Button
                                variant="icon-text"
                                size="none"
                                bare
                                onclick={() => handleArchiveShare(p.id)}
                                class={ACTION_BTN}
                            >
                                <Icon icon="mdi:share-variant" class="size-4" />
                                分享(10分钟)
                            </Button>
                            <Button
                                variant="icon-text"
                                size="none"
                                bare
                                onclick={() => openArchiveDelete(p.id)}
                                class={ACTION_BTN_DANGER}
                                title="永久删除，不可恢复"
                            >
                                <Icon icon="mdi:delete-outline" class="size-4" />
                                永久删除
                            </Button>
                        </div>
                    </div>
                {/each}
            </div>
        {/if}
    </section>
</div>
