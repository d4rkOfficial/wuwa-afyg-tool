<script lang="ts">
    /**
     * @desc 内联小徽标（chip）：可包图标 + 文本，底色/前景色由调用方决定。
     *
     * 拉表（`spread-table`）里用到的壳只有两档（实测）：
     * - `badge`：黄底小徽标（`inline-flex items-center gap-0.5 rounded-sm px-1.5 py-0.5 text-xs font-medium`）；
     * - `plain`：已绑定 Buff 名等 chip（同上但 `gap-1`）。
     *
     * 颜色两两不同（黄=全局 / 绿=新增 / 红=移除 / 强调色=不变·已绑定），故一律由调用方传入：
     * 有底色变量时走 `style`（`background` + `color`），移除态走语义类 `class="bg-(--theme-danger-bg) text-(--theme-danger-text)"`。
     */
    import type { Snippet } from 'svelte'
    import type { ComponentsProps } from '$lib/types'
    import { mergeClass } from '$lib/utils/component-style'

    interface Props extends ComponentsProps {
        /** @desc 壳档位：`badge`=图标+文本（gap-0.5，默认）/ `plain`=纯文本名（gap-1） */
        variant?: 'badge' | 'plain'
        children?: Snippet
    }

    let { variant = 'badge', class: className, style: styleProp, children }: Props = $props()

    // 写成「查表取字面量类名」而非模板拼接：Tailwind 静态扫描才能看到完整类名。
    const BASE = {
        badge: 'inline-flex items-center gap-0.5 rounded-sm px-1.5 py-0.5 text-xs font-medium',
        plain: 'inline-flex items-center gap-1 rounded-sm px-1.5 py-0.5 text-xs font-medium'
    } as const
    const chipClass = $derived(mergeClass([BASE[variant], className]))
</script>

<span class={chipClass} style={styleProp}>{@render children?.()}</span>
