<script lang="ts">
    import type { Snippet } from 'svelte'
    import type { ComponentsProps } from '$lib/types'
    import { mergeClass } from '$lib/utils/component-style'

    interface Props extends ComponentsProps {
        children?: Snippet
    }

    let { class: className, style: styleProp, children }: Props = $props()
</script>

<div class={mergeClass(['bento-flat flex flex-col items-stretch gap-2 px-4 py-3', className])} style={styleProp}>
    {@render children?.()}
</div>
