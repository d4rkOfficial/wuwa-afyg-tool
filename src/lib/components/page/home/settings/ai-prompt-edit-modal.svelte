<script lang="ts">
    import Icon from '@iconify/svelte'
    import type { ComponentsProps } from '$lib/types'
    import Modal from '$lib/components/layout/modal.svelte'
    import Button from '$lib/components/ui/button.svelte'
    import { getSystemPrompt, loadGenPrefs, updateGenPrefs } from '$lib/data/ai-prefs.svelte'
    import { DEFAULT_SYSTEM_PROMPT } from '$lib/ai/persona'
    import { addToast } from '$lib/data/toast.svelte'
    import ToolPicker from './tool-picker.svelte'
    import { insertTextAt } from '$lib/utils/text-insert'
    import { mergeComponentsStyle } from '$lib/utils/component-style'
    import { ACTION_BTN, ACTION_BTN_ACCENT } from './utils'

    /** @desc 人设提示词编辑弹窗（Buff 命名规则 / 黑话词典已迁为内置技能卡，在「技能」里编辑）。 */
    interface Props extends ComponentsProps {
        open: boolean
        onclose?: () => void
        onsaved?: () => void
    }

    let { open, onclose, onsaved, backgroundImage, textColor, class: className, style: styleProp }: Props = $props()

    let mergedStyle = $derived(mergeComponentsStyle({ backgroundImage, textColor, style: styleProp }))

    let draft = $state('')
    let textareaEl = $state<HTMLTextAreaElement | null>(null)

    $effect(() => {
        if (open) {
            loadGenPrefs().then(() => {
                draft = getSystemPrompt()
            })
        }
    })

    async function handleSave() {
        await updateGenPrefs({ systemPrompt: draft })
        addToast('提示词设置已保存', 'success')
        onsaved?.()
        onclose?.()
    }

    function insertTool(name: string) {
        const ta = textareaEl
        const start = ta?.selectionStart
        const end = ta?.selectionEnd
        const next = insertTextAt(draft, name, start, end)
        draft = next.text
        requestAnimationFrame(() => {
            ta?.focus()
            ta?.setSelectionRange(next.cursor, next.cursor)
        })
    }
</script>

<Modal {open} {onclose} backdropClose={false} class={className} style="width: min(96vw, 1180px); {mergedStyle}">
    {#snippet title()}
        <Icon icon="mdi:toolbox-outline" class="size-4 shrink-0" style="color: var(--theme-accent-text);" />
        <span class="font-black tracking-tight">编辑人设提示词</span>
    {/snippet}

    {#snippet footer()}
        <div class="glass flex items-center justify-between gap-2 rounded-(--radius-lg) px-3 py-2">
            <Button
                variant="icon-text"
                size="none"
                bare
                onclick={() => (draft = DEFAULT_SYSTEM_PROMPT)}
                class={ACTION_BTN}
                title="恢复为默认内容（保存后生效）"
            >
                <Icon icon="mdi:restore" class="size-4" />
                恢复默认
            </Button>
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
        <div class="bento flex min-w-0 flex-1 flex-col gap-2 p-3" style="--i: 0">
            <textarea
                bind:this={textareaEl}
                value={draft}
                oninput={(e) => (draft = (e.currentTarget as HTMLTextAreaElement).value)}
                rows="22"
                aria-label="人设提示词"
                class="theme-scrollbar w-full flex-1 resize-y rounded-(--radius-sm) bg-transparent px-1 py-1 text-sm leading-relaxed outline-none"
                style="color: var(--theme-modal-text);"></textarea>
        </div>

        <!-- 可调用工具列表（与技能编辑弹窗共用 ToolPicker） -->
        <ToolPicker onpick={insertTool} />
    </div>
</Modal>
