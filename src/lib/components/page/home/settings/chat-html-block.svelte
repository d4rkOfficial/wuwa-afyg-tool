<script lang="ts">
    /** @desc 安全 HTML 绘制块：iframe 沙箱 + CSP（无父页面、无网络、无存储），支持内联交互脚本 */
    import { buildSafeHtmlDocument, clampDrawHeight } from '$lib/ai/safe-html'
    import type { ComponentsProps } from '$lib/types'
    import { mergeClass } from '$lib/utils/component-style'

    interface Props extends ComponentsProps {
        html: string
        title?: string
        height?: number
    }

    let { html, title, height = 360, class: className, style: styleProp }: Props = $props()
    const safeHeight = $derived(clampDrawHeight(height))
    const srcdoc = $derived(buildSafeHtmlDocument(html, title ?? ''))
    const titleId = $props.id()
</script>

<div
    class={mergeClass(['overflow-hidden rounded-(--radius-lg) border bg-(--theme-card-bg)', className])}
    style="border-color: var(--theme-divider-border); {styleProp || ''}"
>
    {#if title}
        <div
            class="flex items-center gap-1.5 border-b px-2.5 py-1.5 text-xs font-black tracking-tight text-(--theme-modal-text)/75"
            style="border-color: var(--theme-divider-border);"
        >
            <span class="inline-block size-1.5 shrink-0 rounded-full" style="background: var(--theme-accent-bg);"
            ></span>
            <span class="truncate" id={titleId}>{title}</span>
        </div>
    {/if}
    <iframe
        {srcdoc}
        title={title || '交互演示块'}
        sandbox="allow-scripts"
        referrerpolicy="no-referrer"
        loading="lazy"
        class="block w-full border-0 bg-white"
        style="height: {safeHeight}px;"
    ></iframe>
</div>
