<script lang="ts">
    /** @desc 可调用工具列表（按分组、含描述），点击即把工具名交给宿主插入光标处。
     *  提示词编辑弹窗与技能编辑弹窗共用此面板，避免两份复制逻辑。 */
    import Icon from '@iconify/svelte'
    import type { ComponentsProps } from '$lib/types'
    import { buildToolGroups } from '$lib/utils/tool-catalog'
    import { mergeClass } from '$lib/utils/component-style'

    interface Props extends ComponentsProps {
        /** @desc 点击某个工具名（宿主负责插入到光标处） */
        onpick: (name: string) => void
        /** @desc 面板最大高度（Tailwind 类，默认与应用内提示词弹窗一致） */
        maxHeightClass?: string
        /** @desc 标题文案 */
        title?: string
        /** @desc 面板宽度类（Tailwind，默认 w-80） */
        widthClass?: string
    }

    let {
        onpick,
        maxHeightClass = 'max-h-[32rem]',
        title = '可调用工具（点击插入工具名）',
        widthClass = 'w-80',
        class: className,
        style: styleProp
    }: Props = $props()

    const toolGroups = buildToolGroups()
</script>

<div
    class={mergeClass([
        'glass theme-scrollbar shrink-0 overflow-y-auto rounded-(--radius-lg) p-3',
        widthClass,
        maxHeightClass,
        className
    ])}
    style={styleProp || ''}
>
    <div class="mb-2 flex items-center gap-1.5 text-sm font-black tracking-tight text-(--theme-modal-text)/70">
        <Icon icon="mdi:toolbox-outline" class="size-4 shrink-0" style="color: var(--theme-accent-text);" />
        {title}
    </div>
    {#each toolGroups as group (group.label)}
        <div
            class="glass mb-1 mt-2 flex items-center gap-1.5 rounded-(--radius-xs) px-2 py-1 text-sm font-black tracking-[0.12em] text-(--theme-modal-text)/55"
        >
            <span>{group.label}</span>
            <span class="text-(--theme-modal-text)/30">{group.items.length}</span>
        </div>
        <div class="flex flex-col gap-0.5">
            {#each group.items as tool (tool.name)}
                <button
                    onclick={() => onpick(tool.name)}
                    title={tool.full}
                    class="rounded-(--radius-xs) px-2 py-1.5 text-left transition-colors hover:bg-(--theme-accent-bg)/15"
                >
                    <span class="one-line block font-mono text-sm text-(--theme-modal-text)/80">{tool.name}</span>
                </button>
            {/each}
        </div>
    {/each}
</div>
