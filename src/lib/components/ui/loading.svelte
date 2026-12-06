<script lang="ts">
    import Icon from '@iconify/svelte'
    import type { ComponentsProps } from '$lib/types'
    import { mergeClass } from '$lib/utils/component-style'

    interface Props extends ComponentsProps {
        size?: 'sm' | 'md' | 'lg'
        label?: string
        overlay?: boolean
    }

    let { size = 'md', label = '', overlay = false, class: className, style: styleProp }: Props = $props()

    const iconSize = $derived(size === 'sm' ? 'size-4' : size === 'lg' ? 'size-10' : 'size-6')
</script>

{#if overlay}
    <div
        class="absolute inset-0 z-(--z-sticky) flex items-center justify-center rounded-2xl bg-(--theme-layout-bg)/55 backdrop-blur-sm"
    >
        <span class="inline-flex items-center gap-2 text-(--theme-card-text)">
            <Icon icon="mdi:loading" class="{iconSize} animate-spin" />
            {#if label}<span class="one-line text-sm">{label}</span>{/if}
        </span>
    </div>
{:else}
    <span class={mergeClass(['inline-flex items-center gap-2 text-(--theme-card-text)', className])} style={styleProp}>
        <Icon icon="mdi:loading" class="{iconSize} animate-spin" />
        {#if label}<span class="one-line text-sm">{label}</span>{/if}
    </span>
{/if}
