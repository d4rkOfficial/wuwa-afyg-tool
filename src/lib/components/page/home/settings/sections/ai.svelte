<script lang="ts">
    /**
     * @desc 设置 → AI 助手「权限 / 提示词」+「启用 / 接入配置」。
     * 外壳里 `ai` 与 `ai-conn` 两个栏目键共用同一个分支与同一个根节点（内部再按 `tab` 细分），
     * 按「一个 tab 一个组件」的口径，这两个键就是一份，故合并为本组件；`tab` 由外壳以 prop 传入
     * （理由见 `Props.tab` 的注释：避免与外壳的分支判断形成两个真相源）。
     * 三个次级弹窗（AI 配置编辑 / 提示词编辑 / 删除确认）必须留在外壳 —— 它们是 `fixed` 覆盖层，放进设置面板
     * 内容区会被毛玻璃 / 动画的包含块困住；因此它们要用的状态与共用的删除动作落在 `settings-ui.svelte.ts`，
     * 外壳与本组件读写同一份（不复制状态）：
     *   - `aiEditTarget` / `promptEditOpen` / `aiDeleteTarget`：本组件写（「编辑」/「编辑提示词」/「删除」），
     *     外壳的弹窗读并回写 null / false。
     *   - `doDeleteAiProfile`：外壳确认弹窗的 onconfirm 与本组件「关闭二次确认时直接删除」路径共用，只保留一份。
     *
     * 「启用 AI 助手」是 `ui/tabs` 的两段文字 tab（启用｜禁用）。
     * 「危险操作权限」**刻意保留**单选卡片列表：三个取值各带一句说明（用户要看着三条说明才能选），
     * 换成两行分段 tab 会把说明折叠掉，属于信息损失，不是一致性收益。
     */
    import Icon from '@iconify/svelte'
    import SectionTitle from '$lib/components/ui/section-title.svelte'
    import FieldLabel from '$lib/components/ui/field-label.svelte'
    import { addToast } from '$lib/data/toast.svelte'
    import { getGenPrefs, updateGenPrefs, type DangerMode } from '$lib/data/ai-prefs.svelte'
    import {
        createBlankAiProfile,
        getActiveProfileId,
        getAiProfiles,
        setActiveProfile,
        type AiProfile
    } from '$lib/ai/config.svelte'
    import { getConfirmDeletes } from '$lib/data/interaction-prefs.svelte'
    import {
        doDeleteAiProfile,
        setAiDeleteTarget,
        setAiEditTarget,
        setPromptEditOpen,
        type SettingsTab
    } from '$lib/components/page/home/settings/settings-ui.svelte'
    import SkillSection from '$lib/components/page/home/settings/skill-section.svelte'
    import { mergeClass } from '$lib/utils/component-style'
    import type { ComponentsProps } from '$lib/types'
    import { DANGER_MODE_OPTIONS } from '$lib/components/page/home/settings/utils'

    interface Props extends ComponentsProps {
        /**
         * @desc 当前栏目键（`ai` / `ai-conn`）。**必须由外壳传入，不能在本组件里再读 `getTab()`**：
         * 外壳已经用同一个值决定「渲染本组件」这件事（`{:else if tab === 'ai' || tab === 'ai-conn'}`），
         * 本组件若自己回读 store，就有了两个真相源 —— 只要 `settings-ui.svelte.ts` 出现过第二个模块实例
         * （dev 下 Vite 对被失效模块在导入 URL 上追加 `?t=<时间戳>`，带查询串的 URL 是独立实例，状态各自初始化），
         * 外壳与 section 就会拿到不同的 `tab`：外壳落在 AI 分支、section 读到初始值 `theme`，
         * 于是标题走 `tab === 'ai-conn' ? … : …` 的兜底分支（永远显示「权限 / 提示词」）且两个内容分支全为假
         * →「标题在、下面一片空白」。传 prop 后 section 只跟随外壳那一个值，二者不可能再分歧。
         * 这也正是抽组件前的语义：原外壳内联标记读的就是外壳自己的 `tab`。
         */
        tab: SettingsTab
    }
    let { tab, class: className, style: styleProp }: Props = $props()

    const aiProfiles = $derived(getAiProfiles())
    const aiActiveId = $derived(getActiveProfileId())

    async function setDangerMode(mode: DangerMode) {
        await updateGenPrefs({ dangerMode: mode })
        addToast(
            mode === 'ask'
                ? '已设为：危险操作每次都询问'
                : mode === 'ask_once'
                  ? '已设为：批量只询问一次'
                  : '已设为：无条件信任（请谨慎使用）',
            'success'
        )
    }

    async function handleSelectAiProfile(id: string) {
        const ok = await setActiveProfile(id)
        if (ok) {
            const label = getAiProfiles().find((p) => p.id === id)?.label ?? ''
            addToast(`已切换到「${label}」`, 'success')
        }
    }

    /**
     * @desc 新建配置：**只打开弹窗，不预先创建**（草稿 `id` 为空即「尚未创建」）。
     * 用户点保存才真正落库，取消则什么都不发生 —— 若先 `addProfile` 再开弹窗，
     * 「取消」也会留下一条空配置。
     */
    function handleAddAiProfile() {
        setAiEditTarget(createBlankAiProfile())
    }

    /** @desc 删除入口：二次确认关闭时直接删除（删除实现由 store 提供，与外壳的确认弹窗共用同一份） */
    function handleDeleteAiProfile(profile: AiProfile) {
        setAiDeleteTarget(profile)
        if (!getConfirmDeletes()) void doDeleteAiProfile()
    }
</script>

<!-- AI 助手设置（权限 / 提示词 与 接入配置 分页） -->
<div class={mergeClass([className])} style={styleProp}>
    <SectionTitle>
        <Icon
            icon={tab === 'ai-conn' ? 'mdi:connection' : 'mdi:shield-account-outline'}
            class="size-5 shrink-0"
            style="color: var(--theme-accent-text);"
        />
        {tab === 'ai-conn' ? '接入配置' : '权限 / 提示词'}
    </SectionTitle>
    <div class="flex flex-col gap-2">
        <div class="grid grid-cols-1 gap-2 xl:grid-cols-2 xl:gap-x-4">
            {#if tab === 'ai'}
                <!-- 危险操作权限（独立设置，立即保存） -->
                <div class="bento-flat px-4 py-3">
                    <FieldLabel label="危险操作权限" hint="AI 删除工程、清空数据等操作前的确认方式" />
                    <div class="mt-2 flex flex-col gap-1">
                        {#each DANGER_MODE_OPTIONS as opt (opt.value)}
                            {@const active = getGenPrefs().dangerMode === opt.value}
                            <button
                                onclick={() => setDangerMode(opt.value)}
                                class={[
                                    'flex items-center gap-2 rounded-xl border px-2.5 py-1.5 text-left transition-colors',
                                    active ? 'border-(--theme-accent-bg)' : 'hover:bg-(--theme-modal-text)/5'
                                ].join(' ')}
                                style={active
                                    ? 'background: color-mix(in srgb, var(--theme-accent-bg) 12%, transparent);'
                                    : 'border-color: var(--theme-divider-border);'}
                            >
                                <Icon
                                    icon={active ? 'mdi:radiobox-marked' : 'mdi:radiobox-blank'}
                                    class={active
                                        ? 'size-3.5 shrink-0 text-(--theme-accent-text)'
                                        : 'size-3.5 shrink-0 text-(--theme-modal-text)/30'}
                                />
                                <span class="min-w-0 flex-1 one-line text-sm text-(--theme-modal-text)"
                                    >{opt.label}</span
                                >
                            </button>
                        {/each}
                    </div>
                </div>
            {/if}
            {#if tab === 'ai-conn'}
                <!-- AI 配置文件：大宽卡，信息层级从「名称 → 模型 → 地址」展开 -->
                <div class="bento flex flex-col gap-3 p-4 xl:col-span-2" style="--i: 0">
                    <div class="flex items-center justify-between gap-3">
                        <span class="flex items-center gap-2 text-base font-black tracking-tight">
                            <Icon icon="mdi:connection" class="size-5" style="color: var(--theme-accent-text);" />
                            AI 配置文件
                        </span>
                        <button
                            onclick={handleAddAiProfile}
                            class="flex items-center gap-1.5 rounded-(--radius-sm) px-3 py-1.5 text-sm font-medium transition-all hover:brightness-110"
                            style="background: var(--theme-accent-bg); color: var(--theme-accent-text-on-bg);"
                        >
                            <Icon icon="mdi:plus" class="size-4" />
                            新建
                        </button>
                    </div>
                    <div class="grid grid-cols-1 gap-3">
                        {#each aiProfiles as p, index (p.id)}
                            {@const isActive = p.id === aiActiveId}
                            <div
                                class="bento-flat flex flex-wrap items-center gap-4 p-4"
                                style="--i: {index + 1}; border-color: {isActive
                                    ? 'var(--theme-accent-bg)'
                                    : 'var(--theme-card-border)'};"
                            >
                                <button
                                    onclick={() => handleSelectAiProfile(p.id)}
                                    class="flex min-w-0 flex-1 items-center gap-3 text-left"
                                    title="切换到该配置"
                                >
                                    <span
                                        class="flex size-10 shrink-0 items-center justify-center rounded-(--radius-sm)"
                                        style="background: var(--theme-input-bg); color: {isActive
                                            ? 'var(--theme-accent-text)'
                                            : 'var(--theme-modal-text)/35'};"
                                    >
                                        <Icon
                                            icon={isActive ? 'mdi:radiobox-marked' : 'mdi:radiobox-blank'}
                                            class="size-5"
                                        />
                                    </span>
                                    <span class="min-w-0 flex-1">
                                        <span class="flex flex-wrap items-center gap-2">
                                            <span class="break-words text-base font-black tracking-tight"
                                                >{p.label}</span
                                            >
                                            {#if isActive}
                                                <span
                                                    class="rounded-(--radius-xs) bg-(--theme-accent-bg)/20 px-2 py-0.5 text-sm text-(--theme-accent-text)"
                                                    >当前</span
                                                >
                                            {/if}
                                        </span>
                                        <span class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
                                            <span class="break-all text-(--theme-modal-text)/70">{p.model}</span>
                                            <span class="text-(--theme-modal-text)/25">·</span>
                                            <span class="break-all text-(--theme-modal-text)/40">{p.baseUrl}</span>
                                        </span>
                                    </span>
                                </button>
                                <div class="flex shrink-0 items-center gap-1.5">
                                    <button
                                        onclick={() => setAiEditTarget(p)}
                                        class="glass flex size-9 items-center justify-center rounded-(--radius-sm)"
                                        style="color: var(--theme-modal-text)/50;"
                                        title="编辑此配置"
                                        aria-label="编辑此配置"
                                    >
                                        <Icon icon="mdi:pencil-outline" class="size-4" />
                                    </button>
                                    <button
                                        onclick={() => handleDeleteAiProfile(p)}
                                        class="glass flex size-9 items-center justify-center rounded-(--radius-sm)"
                                        style="color: var(--theme-danger-text);"
                                        title="删除此配置"
                                        aria-label="删除此配置"
                                    >
                                        <Icon icon="mdi:trash-can-outline" class="size-4" />
                                    </button>
                                </div>
                            </div>
                        {/each}
                    </div>
                </div>
            {/if}
            {#if tab === 'ai'}
                <!-- 提示词设置 -->
                <div class="bento-flat px-4 py-3">
                    <FieldLabel
                        label="提示词设置"
                        hint="人设提示词与模型配置分开保存；Buff 命名规则与黑话词典是内置技能"
                    />
                    <div class="mt-2 flex flex-col gap-1">
                        <div class="flex items-center gap-2 rounded-xl bg-(--theme-input-bg) px-3 py-2">
                            <div class="min-w-0 flex-1">
                                <FieldLabel label="人设提示词" hint="AI 助手的角色与行为规则" />
                            </div>
                            <button
                                onclick={() => setPromptEditOpen(true)}
                                class="inline-flex shrink-0 items-center gap-1 rounded-xl px-2.5 py-1 text-xs font-medium transition-all hover:brightness-110"
                                style="background: var(--theme-accent-bg); color: var(--theme-accent-text-on-bg);"
                            >
                                <Icon icon="mdi:pencil-outline" class="size-3" />
                                编辑
                            </button>
                        </div>
                    </div>
                </div>
            {/if}
        </div>

        <!-- 技能卡管理（主动 / 被动）：从助手头部 ⚡ 面板迁移至此 -->
        {#if tab === 'ai'}
            <div class="bento-flat mt-2 px-4 py-3">
                <SkillSection />
            </div>
        {/if}
    </div>
</div>
