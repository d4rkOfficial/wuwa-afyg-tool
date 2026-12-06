<script lang="ts">
    import type { Snippet } from 'svelte'
    import type { ComponentsProps } from '$lib/types'
    import { mergeClass } from '$lib/utils/component-style'

    interface Props extends ComponentsProps {
        /** @desc 兼容旧调用点；不渲染水印 */
        watermark?: string
        active?: boolean
        onclick?: () => void
        children?: Snippet
    }

    let { active = false, onclick, children, class: className, style: styleProp }: Props = $props()
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div
    data-press={onclick ? '' : undefined}
    class={mergeClass([
        'bento relative overflow-hidden p-4 transition-colors',
        active ? 'border-(--theme-accent-bg) bg-(--theme-accent-bg)/8' : onclick ? 'cursor-pointer' : '',
        className ?? ''
    ])}
    style={styleProp}
    role={onclick ? 'button' : undefined}
    tabindex={onclick ? 0 : undefined}
    {onclick}
    onkeydown={onclick
        ? (e: KeyboardEvent) => {
              if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  onclick()
              }
          }
        : undefined}
>
    {@render children?.()}
</div>
