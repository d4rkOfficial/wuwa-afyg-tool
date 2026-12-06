<script lang="ts">
    /**
     * @desc 排轴页按键图标编辑（独立弹窗）：入口在「设置 → 交互相关 → 界面显示 → 排轴页按键图标」的「编辑」按钮。
     * 列表与「选择按键与手柄键位」弹窗放在同一个组件里：后者是前者的次级弹窗，
     * 共享 `keyPickerFor` 与图标表，不占用设置外壳的状态。
     */
    import Icon from '@iconify/svelte'
    import Modal from '$lib/components/layout/modal.svelte'
    import Button from '$lib/components/ui/button.svelte'
    import { getUiBtnIcons } from '$lib/api/data-cache'
    import { GAMEPAD_BUTTONS } from '$lib/timeline/consts'
    import {
        getKeyMapEntries,
        physicalLabel,
        resetKeyMap,
        updateKeyMapEntry,
        type KeyMapEntry
    } from '$lib/data/keymap.svelte'
    import { mergeClass } from '$lib/utils/component-style'
    import type { ComponentsProps } from '$lib/types'
    import { ACTION_BTN, ACTION_BTN_ACCENT } from './utils'

    interface Props extends ComponentsProps {
        open: boolean
        onclose: () => void
    }

    let { open, onclose, class: className, style: styleProp }: Props = $props()

    const keymapEntries = $derived(getKeyMapEntries())

    /** @desc 界面按键图标表（`blockKey` → 图标 URL），只在首次打开时拉取一次 */
    let uiBtnIconList = $state<[string, string][]>([])
    let iconsRequested = false
    $effect(() => {
        if (!open || iconsRequested) return
        iconsRequested = true
        void getUiBtnIcons().then((map) => {
            uiBtnIconList = Object.entries(map)
        })
    })

    /** @desc 正在选择图标的条目 id（null = 次级弹窗关闭） */
    let keyPickerFor = $state<string | null>(null)

    const iconOf = (blockKey: string): string | undefined => uiBtnIconList.find(([name]) => name === blockKey)?.[1]
    const gamepadIconOf = (blockKey: string): string | undefined =>
        GAMEPAD_BUTTONS.find((b) => b.id === blockKey)?.icon ?? undefined
    const entryById = (id: string): KeyMapEntry | undefined => keymapEntries.find((e) => e.id === id)

    const updateEntry = (id: string, patch: Partial<KeyMapEntry>) => {
        const entry = entryById(id)
        if (entry) void updateKeyMapEntry({ ...entry, ...patch })
    }

    const closePicker = () => {
        keyPickerFor = null
    }

    /** @desc 关闭编辑弹窗时一并收起次级弹窗，避免下次打开残留 */
    const closeAll = () => {
        closePicker()
        onclose()
    }

    /** @desc 由外部（如 AI 的 open_panel）直接关掉编辑弹窗时，也把次级弹窗收起来 */
    $effect(() => {
        if (!open) keyPickerFor = null
    })
</script>

<Modal
    {open}
    onclose={closeAll}
    layer="nested"
    noScroll
    flush
    class={mergeClass(['h-[min(82vh,660px)] w-[min(94vw,700px)]', className])}
    style={styleProp}
>
    {#snippet title()}
        <Icon icon="mdi:keyboard-outline" class="size-4.5" style="color: var(--theme-accent-text);" />
        <span>排轴页按键图标</span>
        <span class="shrink-0 text-sm font-normal text-(--theme-modal-text)/40">
            {keymapEntries.length} 个操作
        </span>
    {/snippet}

    <div class="theme-scrollbar min-h-0 flex-1 overflow-y-auto px-4 py-3">
        <div class="flex flex-col gap-2">
            {#each keymapEntries as entry, index (entry.id)}
                <div class="bento-flat flex items-center gap-3 px-3 py-2.5" style="--i: {index}">
                    <span class="flex size-10 shrink-0 items-center justify-center">
                        {#if iconOf(entry.blockKey)}
                            <img
                                src={iconOf(entry.blockKey)}
                                alt={entry.blockKey}
                                draggable="false"
                                class="size-8 object-contain"
                            />
                        {:else}
                            {@const gIcon = gamepadIconOf(entry.blockKey)}
                            {#if gIcon}
                                <img src={gIcon} alt={entry.blockKey} draggable="false" class="size-7 object-contain" />
                            {:else}
                                <span class="text-sm font-bold text-(--theme-modal-text)/60">{entry.blockKey}</span>
                            {/if}
                        {/if}
                    </span>
                    <input
                        value={entry.label}
                        onchange={(e) => updateEntry(entry.id, { label: (e.target as HTMLInputElement).value })}
                        aria-label={entry.blockKey}
                        class="min-w-0 flex-1 bg-transparent text-sm text-(--theme-modal-text) outline-none focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-(--theme-accent-bg)"
                    />
                    <span
                        class="shrink-0 rounded-(--radius-xs) px-2 py-1 font-mono text-sm text-(--theme-modal-text)/60"
                        style="background: var(--theme-input-bg);"
                        title="快捷键"
                    >
                        {physicalLabel(entry.physical)}
                    </span>
                    <Button
                        variant="text"
                        size="none"
                        bare
                        keepDisabled
                        onclick={() => (keyPickerFor = entry.id)}
                        backgroundImage="var(--theme-accent-bg)"
                        textColor="var(--theme-accent-text-on-bg)"
                        class={ACTION_BTN_ACCENT}
                    >
                        选择图标
                    </Button>
                </div>
            {/each}
        </div>
    </div>

    {#snippet footer()}
        <div class="glass flex items-center justify-between gap-2 rounded-(--radius-lg) px-3 py-2">
            <Button variant="icon-text" size="none" bare onclick={() => resetKeyMap()} class={ACTION_BTN}>
                <Icon icon="mdi:restore" class="size-4" />
                恢复默认
            </Button>
            <Button variant="text" size="none" bare keepDisabled onclick={closeAll} class={ACTION_BTN}>完成</Button>
        </div>
    {/snippet}
</Modal>

<!-- 次级弹窗：选择按键与手柄键位（必须与编辑弹窗同级，不能放进它内部） -->
<Modal open={keyPickerFor !== null} onclose={closePicker} layer="deep" class="w-[min(92vw,32rem)]">
    {#snippet title()}
        <span>选择按键与手柄键位</span>
    {/snippet}
    {#if keyPickerFor}
        <div class="bento-flat flex flex-col gap-2 p-3">
            <div class="flex items-center gap-2 text-sm font-medium text-(--theme-modal-text)/60">
                <Icon icon="mdi:keyboard-outline" class="size-4" />
                键盘
            </div>
            <div class="flex flex-wrap gap-1.5">
                {#each uiBtnIconList as [name, url] (name)}
                    <button
                        onclick={() => {
                            updateEntry(keyPickerFor!, { blockKey: name })
                            closePicker()
                        }}
                        class="glass flex size-11 items-center justify-center rounded-(--radius-sm) transition-colors {entryById(
                            keyPickerFor
                        )?.blockKey === name
                            ? 'border-(--theme-accent-bg)'
                            : 'hover:bg-(--theme-modal-text)/10'}"
                        title={name}
                    >
                        <img src={url} alt={name} draggable="false" class="size-6 object-contain pointer-events-none" />
                    </button>
                {/each}
            </div>
        </div>
        <div class="bento-flat mt-2 flex flex-col gap-2 p-3">
            <div class="flex items-center gap-2 text-sm font-medium text-(--theme-modal-text)/60">
                <Icon icon="mdi:gamepad-variant-outline" class="size-4" />
                手柄图标
            </div>
            <div class="flex flex-wrap gap-1.5">
                {#each GAMEPAD_BUTTONS as btn (btn.id)}
                    <button
                        onclick={() => {
                            updateEntry(keyPickerFor!, { blockKey: btn.id })
                            closePicker()
                        }}
                        class="glass flex h-11 min-w-11 items-center justify-center gap-1.5 rounded-(--radius-sm) px-2 transition-colors {entryById(
                            keyPickerFor
                        )?.blockKey === btn.id
                            ? 'border-(--theme-accent-bg)'
                            : 'hover:bg-(--theme-modal-text)/10'}"
                        title={btn.label}
                    >
                        {#if btn.icon}
                            <img
                                src={btn.icon}
                                alt={btn.label}
                                draggable="false"
                                class="size-5 object-contain pointer-events-none"
                            />
                        {:else}
                            <span class="text-sm font-bold text-(--theme-modal-text)/80">{btn.label}</span>
                        {/if}
                    </button>
                {/each}
            </div>
        </div>
    {/if}
</Modal>
