<script lang="ts">
    /**
     * @desc 新建文件夹：只收一个名字；重命名走文件夹设置弹窗。
     */
    import Icon from '@iconify/svelte'
    import type { ComponentsProps } from '$lib/types'
    import Modal from '$lib/components/layout/modal.svelte'
    import { mergeClass } from '$lib/utils/component-style'

    interface Props extends ComponentsProps {
        title: string
        initialName?: string
        onclose: () => void
        onconfirm: (name: string) => void
    }

    let { title: heading, initialName = '', onclose, onconfirm, class: className, style: styleProp }: Props = $props()

    let name = $state(initialName)
    let inputEl = $state<HTMLInputElement | null>(null)

    $effect(() => {
        name = initialName
        requestAnimationFrame(() => inputEl?.focus())
    })

    const trimmed = $derived(name.trim())
    const confirm = () => {
        if (trimmed) onconfirm(trimmed)
    }
</script>

<Modal open={true} {onclose} layer="deep" class={mergeClass(['w-[min(92vw,420px)]', className])} style={styleProp}>
    {#snippet title()}
        <Icon icon="mdi:folder-plus-outline" class="size-4 shrink-0" style="color: var(--theme-accent-text);" />
        <span class="one-line">{heading}</span>
    {/snippet}
    <input
        bind:this={inputEl}
        bind:value={name}
        maxlength="40"
        aria-label={heading}
        onkeydown={(event) => {
            if (event.key === 'Enter') {
                event.preventDefault()
                confirm()
            }
        }}
        class="w-full rounded-(--radius-sm) px-3 py-2 text-sm outline-none"
        style="background: var(--theme-input-bg); color: var(--theme-input-text); border: 1px solid var(--theme-input-border);"
    />
    {#snippet footer()}
        <div class="flex justify-end gap-2 pt-3">
            <button
                type="button"
                onclick={onclose}
                class="rounded-(--radius-sm) px-4 py-2 text-xs font-medium"
                style="background: var(--theme-input-bg); color: var(--theme-modal-text);"
            >
                取消
            </button>
            <button
                type="button"
                disabled={!trimmed}
                onclick={confirm}
                class="flex items-center gap-1.5 rounded-(--radius-sm) px-4 py-2 text-xs font-black disabled:opacity-35"
                style="background: var(--theme-accent-bg); color: var(--theme-accent-text-on-bg);"
            >
                <Icon icon="mdi:check" class="size-4" />
                确认
            </button>
        </div>
    {/snippet}
</Modal>
