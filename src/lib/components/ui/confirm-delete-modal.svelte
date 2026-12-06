<script lang="ts">
    import Icon from '@iconify/svelte'
    import type { ComponentsProps } from '$lib/types'
    import Modal from '$lib/components/layout/modal.svelte'
    import Button from './button.svelte'
    import { addToast } from '$lib/data/toast.svelte'
    import { mergeComponentsStyle } from '$lib/utils/component-style'

    interface Props extends ComponentsProps {
        open: boolean
        title: string
        confirmText: string
        confirmLabel?: string
        hintSuffix?: string
        onclose?: () => void
        onconfirm?: () => void
    }

    let {
        open,
        title,
        confirmText,
        confirmLabel = '确认删除',
        hintSuffix = '以确认删除：',
        onclose,
        onconfirm,
        backgroundImage,
        textColor,
        class: className,
        style: styleProp
    }: Props = $props()

    let mergedStyle = $derived(mergeComponentsStyle({ backgroundImage, textColor, style: styleProp }))

    let input = $state('')

    $effect(() => {
        if (open) input = ''
    })

    function submit() {
        if (input.trim() !== confirmText) return
        onconfirm?.()
    }
</script>

<Modal {open} {onclose} backdropClose={false} class={className} style="width: min(92vw, 420px); {mergedStyle}">
    {#snippet title()}
        <div class="flex items-center gap-2 text-(--theme-danger-text)">
            <Icon icon="mdi:alert-circle" class="size-4 shrink-0" />
            {title}
        </div>
    {/snippet}

    <div class="space-y-3">
        <p class="text-xs text-(--theme-modal-text)/50">
            请输入
            <button
                onclick={async () => {
                    await navigator.clipboard.writeText(confirmText).catch(() => {})
                    addToast(`已复制「${confirmText}」`, 'success')
                }}
                class="inline-flex items-center gap-0.5 font-medium text-(--theme-accent-text) transition-colors hover:brightness-125"
                title="点击复制"
            >
                {confirmText}
                <Icon icon="mdi:content-copy" class="size-3" />
            </button>
            {hintSuffix}
        </p>
        <input
            bind:value={input}
            onkeydown={(e) => e.key === 'Enter' && submit()}
            placeholder={confirmText}
            class="w-full rounded-sm border px-3 py-2 text-sm outline-none transition-colors focus:border-(--theme-accent-bg)/50"
            style="border-color: var(--theme-divider-border); background: var(--theme-input-bg); color: var(--theme-modal-text);"
        />
    </div>

    <div
        class="mt-4 flex items-center justify-end gap-2 border-t pt-3"
        style="border-color: var(--theme-divider-border);"
    >
        <Button
            variant="text"
            compact
            bare
            onclick={onclose}
            backgroundImage="var(--theme-input-bg)"
            class="text-(--theme-modal-text)/60 transition-colors hover:bg-(--theme-modal-text)/10">取消</Button
        >
        <button
            onclick={submit}
            disabled={input.trim() !== confirmText}
            class="inline-flex h-7 items-center gap-1 rounded-sm border border-(--theme-danger-border) px-3 text-xs font-medium text-(--theme-danger-text) transition-all hover:bg-(--theme-danger-bg) disabled:pointer-events-none disabled:opacity-40"
        >
            <Icon icon="mdi:delete-outline" class="size-3.5" />
            {confirmLabel}
        </button>
    </div>
</Modal>
