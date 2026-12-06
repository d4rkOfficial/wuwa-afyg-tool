<script lang="ts">
    import type { ComponentsProps } from '$lib/types'
    import { mergeClass } from '$lib/utils/component-style'

    interface Props extends ComponentsProps {
        label: string
        /** @desc 兼容旧调用点；不渲染说明文字 */
        hint?: string
    }

    let { label, class: className, style: styleProp }: Props = $props()
</script>

<span class={mergeClass(['block text-sm font-medium text-(--theme-modal-text)', className])} style={styleProp}
    >{label}</span
>
