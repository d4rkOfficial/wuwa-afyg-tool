<script lang="ts">
    /**
     * @desc 排轴页快速输入悬浮条：快速模式开启时浮在时间轴底部（工具栏正上方）。
     *
     * 只做展示与转发：按键、参考线、切人模式全部调用 `timeline.store` 的既有动作，
     * 键盘输入与悬浮条因此共用同一套写入路径。输入成功后通过 `onreveal` 让宿主把新块滚进视野。
     */
    import Icon from '@iconify/svelte'
    import type { ComponentsProps } from '$lib/types'
    import type { KeyMapEntry } from '$lib/data/keymap.svelte'
    import { mergeClass } from '$lib/utils/component-style'
    import { GAMEPAD_BUTTONS } from '$lib/timeline/consts'
    import { getSimplifyToolbar } from '$lib/data/toolbar-prefs.svelte'
    import {
        cycleQuickSpecial,
        getQuickEntries,
        getQuickMode,
        getQuickSpecial,
        getUiBtnIcons,
        quickAddRefLine,
        quickInputByEntry,
        quickOpenLastBind
    } from '$lib/project/timeline.store.svelte'

    interface Props extends ComponentsProps {
        /** @desc 快速输入产生新块后，让宿主把该块滚动到可视区 */
        onreveal?: (blockId: string) => void
    }

    let { onreveal, class: className, style: styleProp }: Props = $props()

    /** @desc 界面按键图标（`blockKey` → 图标 URL）；手柄图标表是静态常量 */
    let uiBtnIconMap = $derived(new Map(getUiBtnIcons()))
    const gamepadIconMap = new Map(GAMEPAD_BUTTONS.filter((b) => b.icon).map((b) => [b.id, b.icon as string]))
    let entries = $derived(getQuickEntries())
    let special = $derived(getQuickSpecial())
    /** @desc 简化工具栏是 fixed 浮层、不占布局高度，快速条要再抬高一层避让 */
    let simplifyToolbar = $derived(getSimplifyToolbar())

    /** @desc 快速条固定顺序与功能文案（与 keymap 条目 id 对齐） */
    const QUICK_BUTTONS: { id: string; label: string }[] = [
        { id: 'space', label: '跳跃' },
        { id: 'attack', label: '普攻' },
        { id: 'e', label: '技能' },
        { id: 'f', label: '处决' },
        { id: 'q', label: '声骸' },
        { id: 'r', label: '大招' },
        { id: 'dodge', label: '闪避' },
        { id: 't', label: '工具' },
        { id: 'heavypress', label: '重击' }
    ]

    let quickButtons = $derived(
        QUICK_BUTTONS.flatMap((item) => {
            const entry = entries.find((e) => e.id === item.id)
            return entry ? [{ entry, label: item.label }] : []
        })
    )

    const iconOf = (entry: KeyMapEntry): string | undefined =>
        uiBtnIconMap.get(entry.blockKey) ?? gamepadIconMap.get(entry.blockKey)

    const specialLabel = $derived(special === 'intro' ? '变奏入场' : special === 'switchback' ? '切回角色' : '常规切人')

    const onKeyEntry = (entry: KeyMapEntry) => {
        const id = quickInputByEntry(entry.id)
        if (id) onreveal?.(id)
    }

    const onAddRefLine = () => {
        quickAddRefLine(true)
    }

    const onCycleSpecial = (e: MouseEvent) => {
        cycleQuickSpecial(e.shiftKey ? -1 : 1)
    }

    const onBindDamage = () => {
        void quickOpenLastBind()
    }
</script>

{#if getQuickMode()}
    <div
        class={mergeClass([
            'glass @container absolute inset-x-2 z-(--z-sticky) flex items-center gap-2 rounded-(--radius-lg) px-2.5 py-2 animate-bento-in',
            className || ''
        ])}
        style="bottom: {simplifyToolbar
            ? '5.5rem'
            : '0.5rem'}; background: color-mix(in srgb, var(--theme-modal-bg) 82%, transparent); border-color: var(--theme-card-border); color: var(--theme-card-text); box-shadow: 0 26px 70px -36px color-mix(in srgb, var(--theme-accent-bg) 42%, transparent);{styleProp
            ? ` ${styleProp}`
            : ''}"
    >
        <div class="theme-scrollbar flex min-w-0 flex-1 items-center gap-2 overflow-x-auto overflow-y-hidden py-1">
            {#each quickButtons as { entry, label }, i (entry.id)}
                <button
                    type="button"
                    class="bento flex h-11 shrink-0 items-center gap-1.5 px-2.5 text-xs"
                    style="--i: {i};"
                    title={label}
                    aria-label={label}
                    onclick={() => onKeyEntry(entry)}
                >
                    {#if iconOf(entry)}
                        <img
                            src={iconOf(entry)}
                            alt={label}
                            draggable="false"
                            decoding="async"
                            class="size-7 shrink-0 object-contain"
                        />
                    {:else}
                        <Icon icon="mdi:keyboard-outline" class="size-5 shrink-0" />
                    {/if}
                    <span class="hidden one-line font-black @[980px]:inline">{label}</span>
                </button>
            {/each}
        </div>

        <div class="flex shrink-0 items-center gap-2">
            <button
                type="button"
                class="bento flex h-11 shrink-0 items-center gap-1.5 px-2.5 text-xs"
                style="--i: {quickButtons.length};"
                title="绑定伤害（对最近操作块打开伤害配置）"
                aria-label="绑定伤害"
                onclick={onBindDamage}
            >
                <Icon icon="mdi:sword-cross" class="size-5 shrink-0 text-(--theme-accent-text)" />
                <span class="hidden one-line font-black @[980px]:inline">绑定伤害</span>
            </button>
            <button
                type="button"
                class="bento flex h-11 shrink-0 items-center gap-1.5 px-2.5 text-xs"
                style="--i: {quickButtons.length + 1};"
                title="添加参考线"
                aria-label="添加参考线"
                onclick={onAddRefLine}
            >
                <Icon icon="mdi:plus" class="size-5 shrink-0 text-(--theme-accent-text)" />
                <span class="hidden one-line @[980px]:inline">参考线</span>
            </button>

            <button
                type="button"
                class="bento flex h-11 shrink-0 items-center gap-1.5 px-2.5 text-xs"
                style="--i: {quickButtons.length + 2};{special !== 'none'
                    ? ' border-color: var(--theme-accent-bg); color: var(--theme-accent-text);'
                    : ''}"
                title="切换切人模式（Shift 反向）"
                aria-label={specialLabel}
                onclick={onCycleSpecial}
            >
                <Icon icon="mdi:swap-horizontal" class="size-5 shrink-0" />
                <span class="hidden one-line font-black @[980px]:inline">{specialLabel}</span>
            </button>
        </div>
    </div>
{/if}
