<script lang="ts">
    /** @desc 设置 → AI助手 → 技能：技能卡管理（启用开关 / 新建 / 编辑 / 删除 / 导入导出 JSON）。
     *  由助手头部 ⚡ 面板迁移而来；主动/被动类型与工具名快速输入见编辑弹窗。 */
    import { onMount } from 'svelte'
    import Icon from '@iconify/svelte'
    import type { ComponentsProps } from '$lib/types'
    import EmptyState from '$lib/components/ui/empty-state.svelte'
    import Chip from '$lib/components/ui/chip.svelte'
    import Tabs from '$lib/components/ui/tabs.svelte'
    import Button from '$lib/components/ui/button.svelte'
    import SkillEditModal from './ai-skill-edit-modal.svelte'
    import {
        deleteSkill,
        getSkills,
        importSkills,
        loadSkills,
        toggleSkillEnabled,
        type AiSkill
    } from '$lib/data/ai-skills.svelte'
    import { SKILL_MODE_LABELS } from '$lib/ai/skills'
    import { addToast } from '$lib/data/toast.svelte'
    import { mergeClass } from '$lib/utils/component-style'
    import { ROW_TABS, TAB_ACCENT } from './utils'

    interface Props extends ComponentsProps {}
    let { class: className, style: styleProp }: Props = $props()

    let skills = $derived(getSkills())
    let editing = $state<AiSkill | null>(null)
    let editorOpen = $state(false)
    let importInput: HTMLInputElement | undefined = $state()

    const enabledCount = $derived(skills.filter((s) => s.enabled).length)

    /**
     * @desc 逐行启停：`ui/tabs` 的两段文字 tab（启用｜禁用），与编辑弹窗里的同类控件是**同一个概念、同一套实现**。
     * 轨道宽度取设置内统一的 `ROW_TABS`（`./utils`），与列表行同宽。
     */
    const ENABLED_TABS = [
        { value: 'on', label: '启用' },
        { value: 'off', label: '禁用' }
    ]

    /** @desc 次要动作按钮的统一规格（导出 / 导入 这一族；`bare` 档的 `ui/Button` 不带焦点层，故自带 outline） */
    const ACTION_BTN =
        'glass h-8 shrink-0 gap-1 rounded-(--radius-sm) px-2.5 text-sm text-(--theme-modal-text)/70 transition-colors hover:text-(--theme-modal-text) focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-(--theme-accent-bg)'

    onMount(() => {
        void loadSkills()
    })

    const openEditor = (skill?: AiSkill) => {
        editing = skill ?? null
        editorOpen = true
    }

    const closeEditor = () => {
        editorOpen = false
        editing = null
    }

    const handleDelete = async (skill: AiSkill) => {
        if (skill.builtin) {
            addToast('内置技能不可删除，可改为禁用', 'info')
            return
        }
        if (await deleteSkill(skill.id)) addToast('技能已删除', 'info')
    }

    const exportSkills = () => {
        const payload = JSON.stringify({ kind: 'wuwa-afyg-skills', skills }, null, 2)
        const blob = new Blob([payload], { type: 'application/json' })
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = `椰果工具箱-技能-${new Date().toISOString().slice(0, 10)}.json`
        a.click()
        URL.revokeObjectURL(url)
        addToast('技能已导出', 'success')
    }

    const handleImport = async (e: Event) => {
        const file = (e.target as HTMLInputElement).files?.[0]
        if (!file) return
        try {
            const raw = JSON.parse(await file.text()) as { skills?: AiSkill[] } | AiSkill[]
            const list = Array.isArray(raw) ? raw : Array.isArray(raw?.skills) ? raw.skills : []
            const count = await importSkills(list)
            addToast(
                count > 0 ? `已导入 ${count} 个技能` : '没有可导入的新技能（同名跳过）',
                count > 0 ? 'success' : 'info'
            )
        } catch {
            addToast('导入失败：文件不是合法的技能 JSON', 'error')
        }
        if (importInput) importInput.value = ''
    }
</script>

<div class={mergeClass(['flex flex-col', className])} style={styleProp}>
    <section class="bento flex flex-col gap-3 p-5" style="--i: 0">
        <div class="flex items-center gap-2">
            <Icon icon="mdi:lightning-bolt-outline" class="size-4 shrink-0" style="color: var(--theme-accent-text);" />
            <span class="one-line min-w-0 flex-1 text-sm font-black tracking-tight">技能</span>
            <span class="shrink-0 text-sm tabular-nums text-(--theme-modal-text)/45">
                {enabledCount}/{skills.length}
            </span>
            <Button
                variant="icon-text"
                size="none"
                bare
                onclick={() => openEditor()}
                backgroundImage="var(--theme-accent-bg)"
                textColor="var(--theme-accent-text-on-bg)"
                class="h-8 gap-1 px-3 text-sm font-medium transition-all hover:brightness-110"
            >
                <Icon icon="mdi:plus" class="size-4" />
                新建技能
            </Button>
            <Button
                variant="icon-text"
                size="none"
                bare
                onclick={exportSkills}
                class={ACTION_BTN}
                title="导出全部技能为 JSON"
            >
                <Icon icon="mdi:download-outline" class="size-4" />
                导出
            </Button>
            <input
                type="file"
                accept=".json,application/json"
                class="hidden"
                bind:this={importInput}
                onchange={handleImport}
            />
            <Button
                variant="icon-text"
                size="none"
                bare
                onclick={() => importInput?.click()}
                class={ACTION_BTN}
                title="从 JSON 导入技能（同名跳过）"
            >
                <Icon icon="mdi:upload-outline" class="size-4" />
                导入
            </Button>
        </div>

        <div class="space-y-2">
            {#each skills as skill, index (skill.id)}
                <div class="bento-flat flex items-center gap-3 px-3 py-2.5" style="--i: {index + 1}">
                    <Tabs
                        items={ENABLED_TABS}
                        value={skill.enabled ? 'on' : 'off'}
                        onchange={(v) => {
                            if ((v === 'on') !== skill.enabled) void toggleSkillEnabled(skill.id)
                        }}
                        compact
                        class={ROW_TABS}
                        backgroundImage="var(--theme-accent-bg)"
                        textColor="var(--theme-accent-text-on-bg)"
                    />
                    <div class="min-w-0 flex-1">
                        <div class="flex items-center gap-1.5">
                            <span class="one-line text-sm font-black tracking-tight">{skill.name}</span>
                            <Chip
                                class={skill.mode === 'passive'
                                    ? 'shrink-0 bg-(--theme-accent-bg)/20 text-(--theme-accent-text)'
                                    : 'shrink-0 text-(--theme-modal-text)/50'}
                                style={skill.mode === 'active'
                                    ? 'background: color-mix(in srgb, var(--theme-modal-text) 10%, transparent);'
                                    : ''}
                            >
                                {SKILL_MODE_LABELS[skill.mode]}
                            </Chip>
                            {#if skill.builtin}
                                <span class="shrink-0 text-sm text-(--theme-modal-text)/40">内置</span>
                            {/if}
                            {#if !skill.enabled}
                                <span class="shrink-0 text-sm text-(--theme-modal-text)/40">已禁用</span>
                            {/if}
                        </div>
                        {#if skill.description}
                            <div class="one-line text-sm text-(--theme-modal-text)/40">
                                {skill.description}
                            </div>
                        {/if}
                    </div>
                    <button
                        onclick={() => openEditor(skill)}
                        class="glass shrink-0 rounded-(--radius-xs) p-1.5 text-(--theme-modal-text)/40 transition-colors hover:text-(--theme-accent-text)"
                        title="编辑（名称 / 描述 / 正文 / 类型 / 启停）"
                    >
                        <Icon icon="mdi:pencil-outline" class="size-4" />
                    </button>
                    {#if !skill.builtin}
                        <button
                            onclick={() => handleDelete(skill)}
                            class="glass shrink-0 rounded-(--radius-xs) p-1.5 text-(--theme-modal-text)/40 transition-colors hover:text-(--theme-danger-text)"
                            title="删除"
                        >
                            <Icon icon="mdi:delete-outline" class="size-4" />
                        </button>
                    {/if}
                </div>
            {/each}
            {#if skills.length === 0}
                <EmptyState size="sm">暂无技能卡</EmptyState>
            {/if}
        </div>
    </section>
</div>

{#if editorOpen}
    <SkillEditModal open skill={editing} onclose={closeEditor} onsaved={closeEditor} />
{/if}
