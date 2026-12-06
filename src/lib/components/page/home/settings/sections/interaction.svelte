<script lang="ts">
    /**
     * @desc 设置 → 交互相关。
     * 本 tab 无自有状态：所有开关直连各自的全局 store（`calc-view` / `toolbar-prefs` / `render-prefs` /
     * `context-menu-prefs` / `interaction-prefs`），外壳也不读它们，故 `settings-ui.svelte.ts` 不持有本 tab 的状态
     * （与 `performance` / `config` 同情形，不发明重复状态）。
     * `TOAST_POSITION_LABELS` / `TOAST_POSITION_HINTS` 只服务本 tab，随文案一并留下。
     *
     * 控件形态：7 个开关项 + 3 组互斥选项（拉表视图 / 关闭按钮位置 / 消息提示位置）都是 `ui/tabs`
     * 的文字 tab（两段短语写「该状态下的实际行为」，多段保留各自值域与文案）。
     * 分段控件的宽度 / 配色 / 布尔换算统一走 `../utils`。
     */
    import Icon from '@iconify/svelte'
    import SectionTitle from '$lib/components/ui/section-title.svelte'
    import FieldLabel from '$lib/components/ui/field-label.svelte'
    import SettingRow from '$lib/components/ui/setting-row.svelte'
    import Tabs from '$lib/components/ui/tabs.svelte'
    import Button from '$lib/components/ui/button.svelte'
    import { addToast } from '$lib/data/toast.svelte'
    import {
        getCalcViewMode,
        getShowUnmetColumns,
        normalizeCalcViewMode,
        setCalcViewMode,
        setShowUnmetColumns,
        type CalcViewMode
    } from '$lib/data/calc-view.svelte'
    import { getSimplifyToolbar, setSimplifyToolbar } from '$lib/data/toolbar-prefs.svelte'
    import { getSimplifyContextMenu, setSimplifyContextMenu } from '$lib/data/context-menu-prefs.svelte'
    import {
        DEFAULT_LOCK_WATERMARK_TEXT,
        LOCK_WATERMARK_TEXT_MAX,
        getConfirmDeletes,
        getLockWatermark,
        getLockWatermarkText,
        getModalClosePosition,
        getMultiEntryExpand,
        getSidebarActions,
        getToastPosition,
        setConfirmDeletes,
        setLockWatermark,
        setLockWatermarkText,
        setModalClosePosition,
        setMultiEntryExpand,
        setSidebarActions,
        setToastPosition,
        TOAST_POSITIONS,
        type ToastPosition
    } from '$lib/data/interaction-prefs.svelte'
    import { mergeClass } from '$lib/utils/component-style'
    import type { ComponentsProps } from '$lib/types'
    import { ROW_TABS, TAB_ACCENT, pair, segBool, segValue } from '$lib/components/page/home/settings/utils'

    interface Props extends ComponentsProps {
        /** @desc 「排轴页按键图标」的编辑按钮：打开独立的按键图标编辑弹窗 */
        onKeymapEdit?: () => void
    }
    let { onKeymapEdit, class: className, style: styleProp }: Props = $props()

    /** @desc 卡片表面（与 theme / config / cache 的卡片同规格） */
    const CARD_SURFACE = 'bento-flat flex flex-col gap-2 p-3'
    const CARD_STYLE = ''

    /** @desc Toast 位置按钮文案与说明（顺序取自 TOAST_POSITIONS） */
    const TOAST_POSITION_LABELS: Record<ToastPosition, string> = {
        'top-right': '右上角（默认）',
        none: '不弹出',
        'top-left': '左上角',
        'top-center': '正上方',
        'bottom-center': '正下方',
        'bottom-left': '左下角',
        'bottom-right': '右下角'
    }

    const TOAST_POSITION_HINTS: Record<ToastPosition, string> = {
        'top-right': '默认位置：屏幕右上角向下堆叠',
        none: '不显示任何操作反馈提示',
        'top-left': '屏幕左上角向下堆叠',
        'top-center': '屏幕正上方居中',
        'bottom-center': '屏幕正下方居中',
        'bottom-left': '屏幕左下角向上堆叠',
        'bottom-right': '屏幕右下角向上堆叠'
    }

    function switchCalcViewMode(mode: CalcViewMode) {
        setCalcViewMode(mode)
        addToast(mode === 'segmented' ? '已切换为分段平铺' : '已切换为分类平铺', 'success')
    }

    // ── 分段文字 tab（`ui/tabs`）──
    // 本 tab 的分段控件统一为「文字 tab + 单一滑动指示块」；布尔项的两个分段写**该状态下的实际行为**，
    // 而不是偷懒的「开｜关」（用户明确要求）。

    const SIMPLIFY_TOOLBAR_TABS = pair('简化', '完整')
    const SIDEBAR_ACTIONS_TABS = pair('显示', '隐藏')
    const MULTI_ENTRY_TABS = pair('多个', '单个')
    const CONFIRM_DELETES_TABS = pair('二次确认', '直接删除')
    const SIMPLIFY_CONTEXT_MENU_TABS = pair('精简', '完整')
    const LOCK_WATERMARK_TABS = pair('显示', '隐藏')
    /** @desc 不达门槛的 Buff 列：显示 / 隐藏（隐藏后只保留至少一行真正达标的列） */
    const UNMET_COLUMNS_TABS = pair('显示', '隐藏')

    /** @desc 弹窗关闭按钮位置（互斥取值，值域与 `ModalClosePosition` 一致，持久化键不变） */
    const CLOSE_POSITION_TABS = [
        { value: 'top-left', label: '左上角' },
        { value: 'top-right', label: '右上角' }
    ]

    /** @desc 拉表视图（互斥取值，值域与 `calc-view` 的 `CalcViewMode` 一致） */
    const CALC_VIEW_TABS = [
        { value: 'categorized', label: '分类平铺' },
        { value: 'segmented', label: '分段平铺' }
    ]

    /** @desc 消息提示位置：7 段，逐段 `title` 取 `TOAST_POSITION_HINTS` 的悬浮说明 */
    const TOAST_POSITION_TABS = TOAST_POSITIONS.map((p) => ({
        value: p,
        label: TOAST_POSITION_LABELS[p],
        title: TOAST_POSITION_HINTS[p]
    }))

    const pickCalcViewMode = (value: string) => {
        const mode = normalizeCalcViewMode(value)
        if (mode) switchCalcViewMode(mode)
    }

    const pickClosePosition = (value: string) => {
        if (value === 'top-left' || value === 'top-right') setModalClosePosition(value)
    }

    const pickToastPosition = (value: string) => {
        if (TOAST_POSITIONS.includes(value as ToastPosition)) setToastPosition(value as ToastPosition)
    }
</script>

<div class={mergeClass(['flex flex-col gap-4', className])} style={styleProp}>
    <section class="bento flex flex-col gap-2 p-5" style="--i: 0">
        <SectionTitle>
            <Icon icon="mdi:widgets-outline" class="size-4 shrink-0" style="color: var(--theme-accent-text);" />
            界面显示
        </SectionTitle>
        <!-- 拉表视图放在「界面显示」分区里：它本来就是同一类「界面怎么显示」的开关，不是另一类设置。 -->
        <SettingRow>
            <div class="min-w-0">
                <FieldLabel label="拉表视图" />
            </div>
            <Tabs
                items={CALC_VIEW_TABS}
                value={getCalcViewMode()}
                onchange={pickCalcViewMode}
                compact
                class={ROW_TABS}
                {...TAB_ACCENT}
            />
        </SettingRow>
        <SettingRow>
            <div class="min-w-0">
                <FieldLabel label="不达门槛的 Buff 列" />
            </div>
            <Tabs
                items={UNMET_COLUMNS_TABS}
                value={segValue(getShowUnmetColumns())}
                onchange={(v) => setShowUnmetColumns(segBool(v))}
                compact
                class={ROW_TABS}
                {...TAB_ACCENT}
            />
        </SettingRow>
        <SettingRow>
            <div class="min-w-0">
                <FieldLabel label="简化底部工具栏" />
            </div>
            <Tabs
                items={SIMPLIFY_TOOLBAR_TABS}
                value={segValue(getSimplifyToolbar())}
                onchange={(v) => setSimplifyToolbar(segBool(v))}
                compact
                class={ROW_TABS}
                {...TAB_ACCENT}
            />
        </SettingRow>
        <SettingRow>
            <div class="min-w-0">
                <FieldLabel label="侧边栏显示新建 / 导入按钮" />
            </div>
            <Tabs
                items={SIDEBAR_ACTIONS_TABS}
                value={segValue(getSidebarActions())}
                onchange={(v) => setSidebarActions(segBool(v))}
                compact
                class={ROW_TABS}
                {...TAB_ACCENT}
            />
        </SettingRow>
        <SettingRow>
            <div class="min-w-0">
                <FieldLabel label="结果页展开多个条目" />
            </div>
            <Tabs
                items={MULTI_ENTRY_TABS}
                value={segValue(getMultiEntryExpand())}
                onchange={(v) => setMultiEntryExpand(segBool(v))}
                compact
                class={ROW_TABS}
                {...TAB_ACCENT}
            />
        </SettingRow>
        <SettingRow>
            <div class="min-w-0">
                <FieldLabel label="弹窗关闭按钮位置" />
            </div>
            <Tabs
                items={CLOSE_POSITION_TABS}
                value={getModalClosePosition()}
                onchange={pickClosePosition}
                compact
                class={ROW_TABS}
                {...TAB_ACCENT}
            />
        </SettingRow>
        <SettingRow>
            <div class="min-w-0">
                <FieldLabel label="排轴页按键图标" />
            </div>
            <Button
                variant="icon-text"
                size="none"
                bare
                keepDisabled
                onclick={onKeymapEdit}
                backgroundImage="color-mix(in srgb, var(--theme-accent-bg) 12%, transparent)"
                textColor="var(--theme-accent-text)"
                class="h-8 w-44 shrink-0 justify-center gap-1 text-sm transition-colors"
            >
                <Icon icon="mdi:keyboard-outline" class="size-4" />
                编辑
            </Button>
        </SettingRow>
    </section>

    <section class="bento flex flex-col gap-2 p-5" style="--i: 1">
        <SectionTitle>
            <Icon icon="mdi:trash-can-outline" class="size-4 shrink-0" style="color: var(--theme-accent-text);" />
            删除行为
        </SectionTitle>
        <SettingRow>
            <div class="min-w-0">
                <FieldLabel label="删除前二次确认" />
            </div>
            <Tabs
                items={CONFIRM_DELETES_TABS}
                value={segValue(getConfirmDeletes())}
                onchange={(v) => setConfirmDeletes(segBool(v))}
                compact
                class={ROW_TABS}
                {...TAB_ACCENT}
            />
        </SettingRow>
    </section>

    <section class="bento flex flex-col gap-2 p-5" style="--i: 2">
        <SectionTitle>
            <Icon
                icon="mdi:cursor-default-click-outline"
                class="size-4 shrink-0"
                style="color: var(--theme-accent-text);"
            />
            右键菜单
        </SectionTitle>
        <SettingRow>
            <div class="min-w-0">
                <FieldLabel label="简化右键菜单" />
            </div>
            <Tabs
                items={SIMPLIFY_CONTEXT_MENU_TABS}
                value={segValue(getSimplifyContextMenu())}
                onchange={(v) => setSimplifyContextMenu(segBool(v))}
                compact
                class={ROW_TABS}
                {...TAB_ACCENT}
            />
        </SettingRow>
    </section>

    <section class="bento flex flex-col gap-2 p-5" style="--i: 3">
        <SectionTitle>
            <Icon icon="mdi:bell-outline" class="size-4 shrink-0" style="color: var(--theme-accent-text);" />
            消息提示位置
        </SectionTitle>
        <div class={mergeClass([CARD_SURFACE, 'px-3 py-2.5'])} style={CARD_STYLE}>
            <FieldLabel label="消息提示位置" />
            <div>
                <Tabs
                    items={TOAST_POSITION_TABS}
                    value={getToastPosition()}
                    onchange={pickToastPosition}
                    compact
                    {...TAB_ACCENT}
                />
            </div>
        </div>
    </section>

    <section class="bento flex flex-col gap-2 p-5" style="--i: 4">
        <SectionTitle>
            <Icon icon="mdi:watermark" class="size-4 shrink-0" style="color: var(--theme-accent-text);" />
            锁定水印
        </SectionTitle>
        <div class={CARD_SURFACE} style={CARD_STYLE}>
            <div class="flex items-center justify-between gap-3">
                <div class="min-w-0">
                    <FieldLabel label="显示锁定水印" />
                </div>
                <Tabs
                    items={LOCK_WATERMARK_TABS}
                    value={segValue(getLockWatermark())}
                    onchange={(v) => setLockWatermark(segBool(v))}
                    compact
                    class={ROW_TABS}
                    {...TAB_ACCENT}
                />
            </div>
            <div class="glass flex items-center gap-2 rounded-(--radius-sm) p-2">
                <input
                    value={getLockWatermarkText()}
                    oninput={(e) => setLockWatermarkText(e.currentTarget.value)}
                    maxlength={LOCK_WATERMARK_TEXT_MAX}
                    placeholder={DEFAULT_LOCK_WATERMARK_TEXT}
                    class="min-w-0 flex-1 bg-transparent text-sm text-(--theme-modal-text) outline-none placeholder:text-(--theme-modal-text)/30"
                    aria-label="锁定水印文本"
                />
                <span class="shrink-0 text-sm tabular-nums text-(--theme-modal-text)/40">
                    {getLockWatermarkText().length}/{LOCK_WATERMARK_TEXT_MAX}
                </span>
            </div>
        </div>
    </section>
</div>
