<script lang="ts">
    import type { ComponentsProps } from '$lib/types'
    import { mergeClass } from '$lib/utils/component-style'

    interface Props extends ComponentsProps {
        variant?: 'line' | 'card' | 'table'
        count?: number
    }

    let { variant = 'card', count = 3, class: className, style: styleProp }: Props = $props()
</script>

<div class={mergeClass(['grid gap-3', className])} style={styleProp} aria-hidden="true">
    {#each Array.from({ length: count }) as _, i (i)}
        {#if variant === 'line'}
            <div class="h-4 w-full animate-pulse rounded-full bg-(--theme-card-text)/10"></div>
        {:else if variant === 'table'}
            <div class="h-12 w-full animate-pulse rounded-xl bg-(--theme-card-text)/8"></div>
        {:else}
            <div class="h-32 w-full animate-pulse rounded-2xl bg-(--theme-card-text)/8"></div>
        {/if}
    {/each}
</div>
