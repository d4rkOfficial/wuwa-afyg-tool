<script lang="ts">
    /**
     * @desc 单个 Buff 的独立编辑弹窗：左侧编辑、右侧作用清单；顶栏第一行父文件夹、第二行 Buff 名。
     */
    import Icon from '@iconify/svelte'
    import type { ComponentsProps } from '$lib/types'
    import type { CharSlot } from '$lib/types/project'
    import type { BuffConf, BuffCondition, BuffRule, BuffZoneValue } from '$lib/calc/calculation.types'
    import { buffLeafName } from '$lib/buff/name'
    import Modal from '$lib/components/layout/modal.svelte'
    import BuffModalEditor, { type BuffEditorTab } from './buff-modal-editor.svelte'
    import BuffZoneStrip from './buff-zone-strip.svelte'
    import { mergeClass } from '$lib/utils/component-style'
    import { fly } from 'svelte/transition'
    import { MOTION_MS } from '$lib/utils/motion'

    interface Props extends ComponentsProps {
        open: boolean
        buff: BuffConf
        folderPath?: string[]
        team: [CharSlot, CharSlot, CharSlot]
        teamNames: string[]
        charIconMap: Record<string, string>
        isGlobal: boolean
        isDefaultGlobal: boolean
        zones: BuffZoneValue[]
        overrideZoneIds: Set<string>
        externalOverrides: Record<string, { name: string; later: boolean }[]>
        buffOptions: { id: string; label: string }[]
        globalAction: { label: string; icon: string; disabled: boolean; title: string }
        /** @desc 新建后直接进入改名 */
        focusRename?: boolean
        onclose: () => void
        onrename: (value: string) => void
        oncopy: () => void
        onrevert: () => void
        ondelete: () => void
        onglobal: () => void
        onscope: (scope: 'all' | number[]) => void
        onsaverules: (rules: BuffRule[]) => string | null
        onsetzonevalue: (index: number, value: number) => void
        onoverride: (index: number, override: boolean) => void
        onopenref: (index: number) => void
        onremovezone: (index: number) => void
        onzonecondchange: (index: number, next: BuffCondition | null) => void
        onaddzone: (zoneId: string) => void
    }

    let {
        open,
        buff,
        folderPath = [],
        team,
        teamNames,
        charIconMap,
        isGlobal,
        isDefaultGlobal,
        zones,
        overrideZoneIds,
        externalOverrides,
        buffOptions,
        globalAction,
        focusRename = false,
        onclose,
        onrename,
        oncopy,
        onrevert,
        ondelete,
        onglobal,
        onscope,
        onsaverules,
        onsetzonevalue,
        onoverride,
        onopenref,
        onremovezone,
        onzonecondchange,
        onaddzone,
        class: className,
        style: styleProp
    }: Props = $props()

    let tab = $state<BuffEditorTab>('effect')
    let expandedZoneIndex = $state<number | null>(null)
    let renameValue = $state('')
    let renameInputEl = $state<HTMLInputElement | null>(null)

    $effect(() => {
        buff.id
        renameValue = buffLeafName(buff.name)
    })

    $effect(() => {
        if (!open || !focusRename) return
        requestAnimationFrame(() => {
            renameInputEl?.focus()
            renameInputEl?.select()
        })
    })

    const commitRename = () => {
        const next = renameValue.trim()
        if (!next) {
            renameValue = buffLeafName(buff.name)
            return
        }
        onrename(next)
    }

    /** @desc 左侧编辑弹窗；右侧作用弹窗独立挂载，二者并列但不共用一个容器 */
    const leftPanelStyle = $derived(
        tab === 'effect'
            ? 'position: fixed; left: max(16px, calc(50vw - 600px)); top: max(16px, 7vh); width: min(58vw, 860px); height: min(82vh, 860px); transition: left var(--motion-base) var(--ease-out);'
            : 'position: fixed; left: calc(50vw - min(47vw, 410px)); top: max(16px, 7vh); width: min(94vw, 820px); height: min(82vh, 860px); transition: left var(--motion-base) var(--ease-out);'
    )
    const rightPanelStyle =
        'position: fixed; left: min(calc(100vw - 336px), calc(50vw + 280px)); top: max(16px, 7vh); width: 320px; height: min(82vh, 860px);'
</script>

<Modal
    {open}
    {onclose}
    flush
    noScroll
    blockPageShortcuts
    closePosition="right"
    class={className}
    style={leftPanelStyle + ' ' + (styleProp || '')}
>
    <div class="flex min-h-0 flex-1 flex-col gap-3 p-4">
        <div class="flex min-w-0 flex-col gap-2 pr-12">
            {#if folderPath.length > 0}
                <div class="flex min-w-0 items-center gap-1 text-xs font-medium text-(--theme-modal-text)/45">
                    <Icon icon="mdi:folder-outline" class="size-4 shrink-0" />
                    {#each folderPath as folder, index (index)}
                        {#if index > 0}
                            <Icon icon="mdi:chevron-right" class="size-3.5 shrink-0 opacity-40" />
                        {/if}
                        <span class={index === 0 ? 'one-line' : 'one-line opacity-55'}>
                            {folder}
                        </span>
                    {/each}
                </div>
            {/if}
            <div class="flex flex-wrap items-center gap-2">
                <input
                    bind:this={renameInputEl}
                    bind:value={renameValue}
                    readonly={isDefaultGlobal}
                    maxlength="60"
                    class="h-10 min-w-40 flex-1 rounded-xl px-3 text-sm font-black outline-none"
                    style="background: var(--theme-input-bg); color: var(--theme-input-text); border: 1px solid var(--theme-input-border);"
                    aria-label={buffLeafName(buff.name)}
                    onkeydown={(event) => {
                        if (event.key === 'Enter') {
                            event.preventDefault()
                            commitRename()
                        }
                    }}
                    onblur={commitRename}
                />
                {#if isGlobal}
                    <span
                        class="flex shrink-0 items-center gap-1 rounded-(--radius-xs) px-2 py-1 text-xs font-medium"
                        style="background: var(--theme-buff-yellow-bg); color: var(--theme-buff-yellow-text);"
                        title="全局"
                        aria-label="全局"
                    >
                        <Icon icon="mdi:crown" class="size-4" />
                    </span>
                {/if}
                <button
                    type="button"
                    onclick={oncopy}
                    class="flex h-9 items-center gap-1.5 rounded-xl bg-transparent px-2 text-sm text-(--theme-modal-text)/55 transition-colors hover:bg-(--theme-card-bg-focused) hover:text-(--theme-modal-text)"
                    title="复制"
                >
                    <Icon icon="mdi:content-copy" class="size-4" />
                    <span class="one-line">复制</span>
                </button>
                <button
                    type="button"
                    onclick={onrevert}
                    class="flex h-9 items-center gap-1.5 rounded-xl bg-transparent px-2 text-sm text-(--theme-modal-text)/55 transition-colors hover:bg-(--theme-card-bg-focused) hover:text-(--theme-modal-text)"
                    title="恢复快照"
                >
                    <Icon icon="mdi:undo-variant" class="size-4" />
                    <span class="one-line">恢复</span>
                </button>
                <button
                    type="button"
                    disabled={globalAction.disabled}
                    onclick={onglobal}
                    class="flex h-9 items-center gap-1.5 rounded-xl bg-transparent px-2 text-sm text-(--theme-accent-text)/75 transition-colors hover:bg-(--theme-card-bg-focused) hover:text-(--theme-accent-text) disabled:opacity-35"
                    title={globalAction.title}
                >
                    <Icon icon={globalAction.icon} class="size-4" />
                    <span class="one-line">{globalAction.label}</span>
                </button>
                <button
                    type="button"
                    disabled={isGlobal}
                    onclick={ondelete}
                    class="flex h-9 items-center gap-1.5 rounded-xl px-2 text-sm disabled:opacity-35"
                    style="background: var(--theme-danger-bg); color: var(--theme-danger-text);"
                    title="删除"
                >
                    <Icon icon="mdi:delete-outline" class="size-4" />
                    <span class="one-line">删除</span>
                </button>
            </div>
        </div>

        <div class="bento-flat flex min-h-0 flex-1 flex-col overflow-hidden" style="--i: 1">
            <BuffModalEditor
                bind:tab
                bind:expandedZoneIndex
                renameInputEl={null}
                {buff}
                {team}
                {teamNames}
                {charIconMap}
                {isGlobal}
                {isDefaultGlobal}
                {zones}
                {overrideZoneIds}
                {externalOverrides}
                {buffOptions}
                globalAction={null}
                showHeader={false}
                {onrename}
                {oncopy}
                {ondelete}
                onContextGlobal={onglobal}
                {onscope}
                {onsaverules}
                {onsetzonevalue}
                {onoverride}
                {onopenref}
                {onremovezone}
                ontogglezonecond={(index) => {
                    expandedZoneIndex = expandedZoneIndex === index ? null : index
                }}
                {onzonecondchange}
            />
        </div>
    </div>
</Modal>

<Modal
    open={tab === 'effect'}
    onclose={() => (tab = 'members')}
    backdrop={false}
    layer="nested"
    flush
    noScroll
    hideClose
    style={rightPanelStyle}
>
    <div class="flex min-h-0 flex-1 flex-col gap-2 p-3">
        <div class="flex items-center justify-between gap-2 pr-10">
            <span class="one-line text-sm font-black text-(--theme-modal-text)">Buff 作用</span>
        </div>
        <div class="theme-scrollbar min-h-0 flex-1 overflow-y-auto">
            <BuffZoneStrip {zones} onadd={onaddzone} />
        </div>
    </div>
</Modal>
