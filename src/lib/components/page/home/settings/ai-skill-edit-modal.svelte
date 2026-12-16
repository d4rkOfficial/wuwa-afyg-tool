<script lang="ts">
    /** @desc 技能编辑弹窗（新建 / 编辑）：名称、描述、正文、类型（主动 / 被动）、启停，
     *  右侧复用 ToolPicker 在正文光标处插入工具名（与提示词编辑同款）。 */
    import Icon from '@iconify/svelte'
    import type { ComponentsProps } from '$lib/types'
    import Modal from '$lib/components/layout/modal.svelte'
    import { portal } from '$lib/utils/portal'
    import Button from '$lib/components/ui/button.svelte'
    import FieldLabel from '$lib/components/ui/field-label.svelte'
    import Tabs from '$lib/components/ui/tabs.svelte'
    import ToolPicker from './tool-picker.svelte'
    import { addSkill, updateSkill, type AiSkill, type SkillMode } from '$lib/data/ai-skills.svelte'
    import { SKILL_MODE_HINTS, SKILL_MODE_LABELS } from '$lib/ai/skills'
    import { insertTextAt } from '$lib/utils/text-insert'
    import { addToast } from '$lib/data/toast.svelte'
    import { TAB_ACCENT, ACTION_BTN, ACTION_BTN_ACCENT } from './utils'

    interface Props extends ComponentsProps {
        open: boolean
        /** @desc 编辑目标（null / 省略 = 新建） */
        skill?: AiSkill | null
        onclose?: () => void
        onsaved?: (skill: AiSkill) => void
    }

    let { open, skill = null, onclose, onsaved, class: className, style: styleProp }: Props = $props()

    const MODE_OPTIONS: SkillMode[] = ['active', 'passive']

    /**
     * @desc 类型 / 启用两个控件都是 `ui/tabs` 的文字 tab，与列表行的「技能启用」共用一个 toggle 概念。
     * 两列各固定宽度 → 两段必然等分，滑动指示块无需测量即可对齐，也不会挤压技能名输入框。
     */
    const MODE_TABS = MODE_OPTIONS.map((mode) => ({
        value: mode,
        label: SKILL_MODE_LABELS[mode],
        title: SKILL_MODE_HINTS[mode]
    }))
    const ENABLED_TABS = [
        { value: 'on', label: '启用' },
        { value: 'off', label: '禁用' }
    ]

    const pickMode = (value: string) => {
        const mode = MODE_OPTIONS.find((m) => m === value)
        if (mode) draft.mode = mode
    }

    let draft = $state({ name: '', description: '', body: '', enabled: true, mode: 'active' as SkillMode })
    let bodyEl = $state<HTMLTextAreaElement | null>(null)

    const isNew = $derived(!skill)
    const isBuiltin = $derived(!!skill?.builtin)
    const titleText = $derived(isNew ? '新建技能' : `编辑技能「${skill?.name ?? ''}」`)

    $effect(() => {
        if (!open) return
        draft = skill
            ? {
                  name: skill.name,
                  description: skill.description,
                  body: skill.body,
                  enabled: skill.enabled,
                  mode: skill.mode
              }
            : { name: '', description: '', body: '', enabled: true, mode: 'active' }
    })

    /** @desc 把工具名插入正文光标处（与提示词编辑同一套 insertTextAt） */
    const insertTool = (name: string) => {
        const ta = bodyEl
        const next = insertTextAt(draft.body, name, ta?.selectionStart, ta?.selectionEnd)
        draft.body = next.text
        requestAnimationFrame(() => {
            ta?.focus()
            ta?.setSelectionRange(next.cursor, next.cursor)
        })
    }

    const handleSave = async () => {
        const name = draft.name.trim()
        if (!name) {
            addToast('请填写技能名', 'info')
            return
        }
        if (skill) {
            const ok = await updateSkill(skill.id, { ...draft, name })
            if (!ok) {
                addToast('技能名重复或为空', 'error')
                return
            }
            addToast('技能已更新', 'success')
            onsaved?.({ ...skill, ...draft, name })
        } else {
            const created = await addSkill({ ...draft, name })
            if (!created) {
                addToast('技能名重复或为空', 'error')
                return
            }
            addToast('技能已创建', 'success')
            onsaved?.(created)
        }
        onclose?.()
    }
</script>

<div use:portal>
    <Modal
        {open}
        {onclose}
        backdropClose={false}
        layer="nested"
        class={className}
        style="width: min(96vw, 1180px); {styleProp || ''}"
    >
        {#snippet title()}
            <Icon icon="mdi:lightning-bolt-outline" class="size-4 shrink-0" style="color: var(--theme-accent-text);" />
            <span class="one-line min-w-0 font-black tracking-tight" title={titleText}>{titleText}</span>
            {#if isBuiltin}
                <span
                    class="rounded-(--radius-xs) bg-(--theme-accent-bg)/15 px-2 py-0.5 text-sm text-(--theme-accent-text)"
                    >内置</span
                >
            {/if}
        {/snippet}

        {#snippet footer()}
            <div class="glass flex items-center justify-between gap-2 rounded-(--radius-lg) px-3 py-2">
                <div class="flex items-center gap-2">
                    <Button variant="text" size="none" bare onclick={onclose} class={ACTION_BTN}>取消</Button>
                    <Button
                        variant="icon-text"
                        size="none"
                        bare
                        onclick={handleSave}
                        backgroundImage="var(--theme-accent-bg)"
                        textColor="var(--theme-accent-text-on-bg)"
                        class={ACTION_BTN_ACCENT}
                    >
                        <Icon icon="mdi:content-save-outline" class="size-4" />
                        保存
                    </Button>
                </div>
            </div>
        {/snippet}

        <div class="flex gap-3">
            <div class="bento flex min-w-0 flex-1 flex-col gap-3 p-3" style="--i: 0">
                <div class="flex flex-wrap gap-2">
                    <label class="flex min-w-48 flex-1 flex-col gap-1">
                        <FieldLabel label="技能名" />
                        <input
                            bind:value={draft.name}
                            placeholder="技能名（唯一）"
                            class="w-full min-w-0 rounded-(--radius-sm) bg-transparent px-2.5 py-2 text-sm outline-none transition-colors placeholder:text-(--theme-modal-text)/30"
                            style="color: var(--theme-modal-text);"
                        />
                    </label>
                    <div class="flex w-36 shrink-0 flex-col gap-1">
                        <FieldLabel label="类型" />
                        <Tabs
                            items={MODE_TABS}
                            value={draft.mode}
                            onchange={pickMode}
                            compact
                            class="w-full"
                            {...TAB_ACCENT}
                        />
                    </div>
                    <div class="flex w-36 shrink-0 flex-col gap-1">
                        <FieldLabel label="状态" />
                        <Tabs
                            items={ENABLED_TABS}
                            value={draft.enabled ? 'on' : 'off'}
                            onchange={(v) => (draft.enabled = v === 'on')}
                            compact
                            class="w-full"
                            {...TAB_ACCENT}
                        />
                    </div>
                </div>

                <label class="flex flex-col gap-1">
                    <FieldLabel label={draft.mode === 'passive' ? '备注' : '一句话描述'} />
                    <input
                        bind:value={draft.description}
                        placeholder={draft.mode === 'passive' ? '备注' : '一句话描述'}
                        class="w-full rounded-(--radius-sm) bg-transparent px-2.5 py-2 text-sm outline-none transition-colors placeholder:text-(--theme-modal-text)/30"
                        style="color: var(--theme-modal-text);"
                    />
                </label>

                <label class="flex min-h-0 flex-1 flex-col gap-1">
                    <FieldLabel label="技能正文" />
                    <textarea
                        bind:this={bodyEl}
                        bind:value={draft.body}
                        rows="22"
                        aria-label="技能正文"
                        class="theme-scrollbar w-full flex-1 resize-y rounded-(--radius-sm) bg-transparent px-2.5 py-2 text-sm leading-relaxed outline-none"
                        style="color: var(--theme-modal-text);"></textarea>
                </label>
            </div>

            <!-- 工具名快速输入（与提示词编辑共用 ToolPicker） -->
            <ToolPicker onpick={insertTool} />
        </div>
    </Modal>
</div>
