<script lang="ts">
    import { fade } from 'svelte/transition'
    import { getToasts, removeToast } from '$lib/data/toast.svelte'
    import { getToastPosition } from '$lib/data/interaction-prefs.svelte'
    import Icon from '@iconify/svelte'
    import type { ComponentsProps } from '$lib/types'
    import { mergeComponentsStyle } from '$lib/utils/component-style'
    import { MOTION_MS, slideParams } from '$lib/utils/motion'

    interface Props extends ComponentsProps {}

    let { backgroundImage, textColor, class: className, style: styleProp }: Props = $props()

    let mergedStyle = $derived(mergeComponentsStyle({ backgroundImage, textColor, style: styleProp }))

    let toasts = $derived(getToasts())
    let position = $derived(getToastPosition())

    let typeStyles: Record<string, string> = {
        info: 'text-(--theme-accent-text)',
        success: 'text-(--theme-buff-green-text)',
        error: 'text-(--theme-danger-text)'
    }

    let typeBgStyles: Record<string, string> = {
        info: 'bg-(--theme-accent-bg)/8',
        success: 'bg-(--theme-success-bg)',
        error: 'bg-(--theme-danger-bg)'
    }

    /** @desc 容器定位（设置 → 交互相关里可选）：左右角/正上下，none 时不渲染 */
    const POSITION_CLASS: Record<string, string> = {
        'top-right': 'top-4 right-4 items-end',
        'top-left': 'top-4 left-4 items-start',
        'top-center': 'top-4 left-1/2 -translate-x-1/2 items-center',
        'bottom-right': 'bottom-4 right-4 items-end',
        'bottom-left': 'bottom-4 left-4 items-start',
        'bottom-center': 'bottom-4 left-1/2 -translate-x-1/2 items-center'
    }

    let positionClass = $derived(POSITION_CLASS[position] ?? POSITION_CLASS['top-right'])
    /** @desc 从下方弹出的位置用上滑动画，其余用下滑 */
    let fromBottom = $derived(position.startsWith('bottom'))
</script>

{#if position !== 'none' && toasts.length > 0}
    <div
        class={['pointer-events-none fixed z-(--z-modal) flex flex-col gap-2', positionClass, className || ''].join(
            ' '
        )}
        style={styleProp}
    >
        {#each toasts as toast (toast.id)}
            <div
                class={[
                    'bento pointer-events-auto flex min-w-72 max-w-md items-center gap-3 px-5 py-4 text-sm',
                    typeStyles[toast.type] || typeStyles.info,
                    typeBgStyles[toast.type] || '',
                    fromBottom ? 'animate-slide-up' : 'animate-slide-down'
                ].join(' ')}
                style={mergedStyle}
                role="alert"
                out:fade={slideParams(MOTION_MS.fast)}
            >
                {#if toast.type === 'success'}
                    <Icon icon="mdi:check-circle" class="shrink-0 size-5" />
                {:else if toast.type === 'error'}
                    <Icon icon="mdi:alert-circle" class="shrink-0 size-5" />
                {:else}
                    <Icon icon="mdi:information" class="shrink-0 size-5" />
                {/if}
                <span class="flex-1">{toast.message}</span>
                <button
                    onclick={() => removeToast(toast.id)}
                    class="shrink-0 rounded-sm p-0.5 opacity-50 transition-opacity hover:opacity-100"
                    aria-label="Dismiss"
                >
                    <Icon icon="mdi:close" class="size-4" />
                </button>
            </div>
        {/each}
    </div>
{/if}
