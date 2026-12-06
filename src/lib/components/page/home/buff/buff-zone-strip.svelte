<script lang="ts">
    /**
     * @desc 右侧乘区清单：竖排分组，点一下给当前 Buff 追加一个乘区条目。
     */
    import Icon from '@iconify/svelte'
    import type { ComponentsProps } from '$lib/types'
    import type { BuffZoneValue } from '$lib/calc/calculation.types'
    import { ZONE_SECTION_VIEWS } from '$lib/calc/calculation.consts'
    import { actionLabel } from '$lib/calc/display-meta'
    import { mergeClass } from '$lib/utils/component-style'

    interface Props extends ComponentsProps {
        zones: BuffZoneValue[]
        onadd: (zoneId: string) => void
    }

    let { onadd, class: className, style: styleProp }: Props = $props()
</script>

<div class={mergeClass(['flex min-w-0 flex-col gap-3', className])} style={styleProp}>
    {#each ZONE_SECTION_VIEWS as section (section.title)}
        <div class="bento-flat flex flex-col gap-1.5 p-2">
            <span class="one-line px-1 text-xs font-black text-(--theme-modal-text)/45">{section.title}</span>
            {#each section.defs as def (def.id)}
                <button
                    type="button"
                    onclick={() => onadd(String(def.id))}
                    class="flex h-10 w-full items-center gap-2 rounded-(--radius-sm) px-3 text-left text-sm font-medium transition-colors"
                    style="background: var(--theme-input-bg); color: var(--theme-card-text);"
                    title={actionLabel(def.id)}
                    aria-label={actionLabel(def.id)}
                >
                    <Icon icon="mdi:plus" class="size-4 shrink-0 text-(--theme-accent-text)" />
                    <span class="one-line flex-1">{actionLabel(def.id)}</span>
                </button>
            {/each}
        </div>
    {/each}
</div>
