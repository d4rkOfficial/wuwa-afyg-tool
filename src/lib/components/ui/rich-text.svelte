<script lang="ts">
    /**
     * @desc 游戏富文本渲染：把上游的 <color> / <size> / <te> / <highlight> 转成安全的 HTML，
     * 并高亮数字。样式与速查一致，供图鉴等只读页面复用。
     */
    import type { ComponentsProps } from '$lib/types'
    import { colorizeNumbers, richTextToHtml } from '$lib/utils/rich-text'
    import { mergeClass } from '$lib/utils/component-style'

    interface Props extends ComponentsProps {
        text: string
        /** @desc 是否给数字着色（默认开启） */
        numbers?: boolean
    }

    let { text, numbers = true, class: className, style: styleProp }: Props = $props()

    const html = $derived(numbers ? colorizeNumbers(richTextToHtml(text ?? '')) : richTextToHtml(text ?? ''))
</script>

<div class={mergeClass(['rich-text', className])} style={styleProp}>
    {@html html}
</div>
