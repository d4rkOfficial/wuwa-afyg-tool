<script lang="ts">
    import Icon from '@iconify/svelte'
    import type { ComponentsProps } from '$lib/types'
    import Modal from '$lib/components/layout/modal.svelte'
    import { mergeClass } from '$lib/utils/component-style'

    interface Props extends ComponentsProps {
        name: string
        isGlobal: boolean
        depth: number
        onclose: () => void
        onrename: (name: string) => void
        ontoggleglobal: () => void
        ondelete: () => void
        oncreatesubfolder: () => void
    }

    let {
        name,
        isGlobal,
        depth,
        onclose,
        onrename,
        ontoggleglobal,
        ondelete,
        oncreatesubfolder,
        class: className,
        style: styleProp
    }: Props = $props()

    let draft = $state(name)
    let inputEl = $state<HTMLInputElement | null>(null)

    $effect(() => {
        draft = name
        requestAnimationFrame(() => {
            inputEl?.focus()
            inputEl?.select()
        })
    })

    const trimmed = $derived(draft.trim())
    const submit = () => {
        if (trimmed && trimmed !== name) onrename(trimmed)
        else onclose()
    }
</script>

<Modal open={true} {onclose} layer="nested" class={mergeClass(['w-[min(92vw,440px)]', className])} style={styleProp}>
    {#snippet title()}
        <Icon icon="mdi:folder" class="size-4 shrink-0" style="color: var(--theme-accent-text);" />
        <span class="one-line">{name}</span>
    {/snippet}

    <div class="flex items-center gap-2">
        <input
            bind:this={inputEl}
            bind:value={draft}
            maxlength="40"
            class="h-11 min-w-0 flex-1 rounded-xl border px-3 text-sm outline-none"
            style="background: var(--theme-input-bg); color: var(--theme-input-text); border-color: var(--theme-input-border);"
            aria-label={name}
            onkeydown={(event) => {
                if (event.key === 'Enter') {
                    event.preventDefault()
                    submit()
                }
            }}
        />
        <button
            type="button"
            onclick={submit}
            class="flex h-11 shrink-0 items-center gap-1.5 rounded-xl px-4 text-sm font-medium"
            style="background: var(--theme-accent-bg); color: var(--theme-accent-text-on-bg);"
            title="保存名称"
            aria-label="保存名称"
        >
            <Icon icon="mdi:check" class="size-5" />
            保存
        </button>
    </div>

    <div class="mt-3 grid grid-cols-1 gap-2">
        <button
            type="button"
            onclick={ontoggleglobal}
            class="flex h-11 items-center gap-2 rounded-xl px-4 text-sm font-medium"
            style="background: var(--theme-input-bg); color: var(--theme-accent-text);"
            title={isGlobal ? '移出全局' : '并入全局'}
            aria-label={isGlobal ? '移出全局' : '并入全局'}
        >
            <Icon icon={isGlobal ? 'mdi:minus-circle-outline' : 'mdi:crown-outline'} class="size-5 shrink-0" />
            {isGlobal ? '移出全局' : '并入全局'}
        </button>
        <button
            type="button"
            onclick={oncreatesubfolder}
            disabled={depth >= 2 || isGlobal}
            class="flex h-11 items-center gap-2 rounded-xl px-4 text-sm font-medium disabled:opacity-35"
            style="background: var(--theme-input-bg); color: var(--theme-card-text);"
            title="新建子文件夹"
            aria-label="新建子文件夹"
        >
            <Icon icon="mdi:folder-plus-outline" class="size-5 shrink-0" />
            新建子文件夹
        </button>
        <button
            type="button"
            onclick={ondelete}
            disabled={isGlobal}
            class="flex h-11 items-center gap-2 rounded-xl px-4 text-sm font-medium disabled:opacity-35"
            style="background: var(--theme-danger-bg); color: var(--theme-danger-text);"
            title={isGlobal ? '全局文件夹受保护' : '删除文件夹'}
            aria-label={isGlobal ? '全局文件夹受保护' : '删除文件夹'}
        >
            <Icon icon="mdi:delete-outline" class="size-5 shrink-0" />
            {isGlobal ? '全局文件夹受保护' : '删除文件夹'}
        </button>
    </div>
</Modal>
