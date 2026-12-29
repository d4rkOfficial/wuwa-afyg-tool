<script lang="ts">
    /** @desc 安全 HTML 绘制块：iframe 沙箱 + CSP（无父页面、无网络、无存储），支持内联交互脚本 */
    import Icon from '@iconify/svelte'
    import Modal from '$lib/components/layout/modal.svelte'
    import { buildSafeHtmlDocument, clampDrawHeight } from '$lib/ai/safe-html'
    import type { ComponentsProps } from '$lib/types'
    import { mergeClass } from '$lib/utils/component-style'

    interface Props extends ComponentsProps {
        html: string
        title?: string
        height?: number
    }

    let { html, title: titleText, height = 360, class: className, style: styleProp }: Props = $props()
    const safeHeight = $derived(clampDrawHeight(height))
    const srcdoc = $derived(buildSafeHtmlDocument(html, titleText ?? ''))
    const titleId = $props.id()
    let opened = $state(false)
</script>

<div
    class={mergeClass(['overflow-hidden rounded-(--radius-lg) border bg-(--theme-card-bg)', className])}
    style="border-color: var(--theme-divider-border); {styleProp || ''}"
>
    <div
        class="flex items-center gap-1.5 border-b px-2.5 py-1.5 text-xs font-black tracking-tight text-(--theme-modal-text)/75"
        style="border-color: var(--theme-divider-border);"
    >
        <span class="inline-block size-1.5 shrink-0 rounded-full" style="background: var(--theme-accent-bg);"></span>
        <span class="truncate min-w-0 flex-1" id={titleId}>{titleText || '交互卡片'}</span>
        <button
            type="button"
            onclick={() => (opened = true)}
            title="打开卡片"
            aria-label="打开卡片"
            class="inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-(--theme-modal-text)/50 transition-colors hover:bg-(--theme-modal-text)/5 hover:text-(--theme-accent-text)"
        >
            <Icon icon="mdi:open-in-new" class="size-3.5" />
            打开
        </button>
    </div>
    <iframe
        {srcdoc}
        title={titleText || '交互演示块'}
        sandbox="allow-scripts"
        referrerpolicy="no-referrer"
        loading="lazy"
        class="block w-full border-0 bg-white"
        style="height: {safeHeight}px;"
    ></iframe>
</div>

<Modal
    open={opened}
    onclose={() => (opened = false)}
    layer="nested"
    flush
    noScroll
    class="h-[92vh] w-[calc(100vw-32px)] max-w-none"
>
    {#snippet title()}
        <span class="flex min-w-0 items-center gap-2">
            <Icon icon="mdi:open-in-new" class="size-4 shrink-0" />
            <span class="one-line text-lg font-black tracking-tight">{titleText || '交互卡片'}</span>
        </span>
    {/snippet}
    <div class="min-h-0 flex-1 px-3 pb-3">
        <iframe
            {srcdoc}
            title={titleText || '交互演示块'}
            sandbox="allow-scripts"
            referrerpolicy="no-referrer"
            class="block size-full rounded-(--radius-lg) border-0 bg-white"
        ></iframe>
    </div>
</Modal>
