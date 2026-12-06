<script lang="ts">
    import type { Snippet } from 'svelte'
    import type { ComponentsProps } from '$lib/types'
    import { mergeClass } from '$lib/utils/component-style'

    interface Props extends ComponentsProps {
        children?: Snippet
    }

    let { class: className, style: styleProp, children }: Props = $props()
</script>

<span
    class={mergeClass(['mb-2 flex items-center gap-2 text-lg font-semibold text-(--theme-modal-text)', className])}
    style={styleProp}
>
    {@render children?.()}
</span>
