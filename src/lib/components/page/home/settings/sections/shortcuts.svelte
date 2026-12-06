<script lang="ts">
    /**
     * @desc 设置 → 快捷键位。
     * 快捷键数据来自全局 store `$lib/data/shortcuts.svelte`；待录制 id `shortcutCapture` 托管在
     * `settings-ui.svelte.ts`，因为按下新键的捕获监听（含 Esc 取消）留在外壳的 window keydown 中。
     */
    import Icon from '@iconify/svelte'
    import SectionTitle from '$lib/components/ui/section-title.svelte'
    import SettingRow from '$lib/components/ui/setting-row.svelte'
    import Button from '$lib/components/ui/button.svelte'
    import {
        SHORTCUT_GROUPS,
        getShortcutKey,
        getShortcuts,
        resetShortcuts,
        shortcutLabel
    } from '$lib/data/shortcuts.svelte'
    import { getShortcutCapture, setShortcutCapture } from '$lib/components/page/home/settings/settings-ui.svelte'
    import { mergeClass } from '$lib/utils/component-style'
    import type { ComponentsProps } from '$lib/types'
    import { ACTION_BTN } from '$lib/components/page/home/settings/utils'

    interface Props extends ComponentsProps {}
    let { class: className, style: styleProp }: Props = $props()

    const shortcutCapture = $derived(getShortcutCapture())
</script>

<div class={mergeClass(['flex flex-col', className])} style={styleProp}>
    <section class="bento flex flex-col gap-3 p-5" style="--i: 0">
        <SectionTitle>
            <Icon
                icon="mdi:keyboard-settings-outline"
                class="size-4 shrink-0"
                style="color: var(--theme-accent-text);"
            />
            界面快捷键
        </SectionTitle>
        {#each SHORTCUT_GROUPS as g, groupIndex (g.key)}
            <div style="--i: {groupIndex + 1}">
                <span
                    class="bento-flat mb-1.5 inline-flex items-center px-2.5 py-1 text-sm font-black"
                    style="color: var(--theme-card-text);">{g.label}</span
                >
                <div class="grid grid-cols-1 gap-2 xl:grid-cols-2 xl:gap-x-4">
                    {#each getShortcuts().filter((s) => s.group === g.key) as s (s.id)}
                        <SettingRow>
                            <div class="min-w-0 flex-1" title={s.desc}>
                                <span class="one-line block text-sm text-(--theme-modal-text)">{s.label}</span>
                            </div>
                            <span
                                class="shrink-0 rounded-(--radius-xs) px-2 py-1 font-mono text-sm text-(--theme-modal-text)/70"
                                style="background: var(--theme-input-bg);">{shortcutLabel(getShortcutKey(s.id))}</span
                            >
                            <Button
                                variant="text"
                                size="none"
                                bare
                                onclick={() => setShortcutCapture(shortcutCapture === s.id ? null : s.id)}
                                backgroundImage={shortcutCapture === s.id
                                    ? 'var(--theme-accent-bg)'
                                    : 'color-mix(in srgb, var(--theme-modal-text) 8%, transparent)'}
                                textColor={shortcutCapture === s.id
                                    ? 'var(--theme-accent-text-on-bg)'
                                    : 'color-mix(in srgb, var(--theme-modal-text) 70%, transparent)'}
                                class={ACTION_BTN}
                                >{shortcutCapture === s.id
                                    ? s.lockedMods?.length
                                        ? `按下新键…（${s.lockedMods.map(shortcutLabel).join('+')} 固定）`
                                        : '按下新键…'
                                    : '记录'}</Button
                            >
                        </SettingRow>
                    {/each}
                </div>
            </div>
        {/each}
        <div class="glass flex items-center justify-end rounded-(--radius-sm) p-2">
            <Button variant="icon-text" size="none" bare onclick={() => resetShortcuts()} class={ACTION_BTN}>
                <Icon icon="mdi:restore" class="size-4" />
                恢复默认
            </Button>
        </div>
    </section>
</div>
