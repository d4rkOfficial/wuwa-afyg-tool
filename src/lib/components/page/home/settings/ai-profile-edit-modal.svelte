<script lang="ts">
    import Icon from '@iconify/svelte'
    import type { ComponentsProps } from '$lib/types'
    import Modal from '$lib/components/layout/modal.svelte'
    import Button from '$lib/components/ui/button.svelte'
    import FieldLabel from '$lib/components/ui/field-label.svelte'
    import Tabs from '$lib/components/ui/tabs.svelte'
    import {
        addProfile,
        coerceContextWindow,
        coerceMaxOutputTokens,
        coerceMaxToolRounds,
        coerceModels,
        createBlankAiProfile,
        DEFAULT_CONTEXT_WINDOW,
        DEFAULT_MAX_OUTPUT_TOKENS,
        DEFAULT_MAX_TOOL_ROUNDS,
        updateProfile,
        type AiProfile
    } from '$lib/ai/config.svelte'
    import { DEFAULT_OPENCODE_HEADERS, normalizeRequestHeaders } from '$lib/ai/provider-headers'
    import { scanProviderModels } from '$lib/ai/model-scan'
    import { addToast } from '$lib/data/toast.svelte'
    import { mergeComponentsStyle } from '$lib/utils/component-style'
    import { ROW_TABS, TAB_ACCENT, ACTION_BTN, ACTION_BTN_ACCENT } from './utils'

    interface Props extends ComponentsProps {
        open: boolean
        profile: AiProfile | null
        onclose?: () => void
        onsaved?: () => void
    }

    let {
        open,
        profile,
        onclose,
        onsaved,
        backgroundImage,
        textColor,
        class: className,
        style: styleProp
    }: Props = $props()

    let mergedStyle = $derived(mergeComponentsStyle({ backgroundImage, textColor, style: styleProp }))

    let draft = $state<AiProfile | null>(null)
    let headerRows = $state<Array<{ key: string; value: string }>>([])
    let modelInput = $state('')
    let scanning = $state(false)
    let contextWindowText = $state('')
    let maxOutputText = $state('')
    let maxToolRoundsText = $state('')

    $effect(() => {
        if (open && profile) {
            draft = { ...profile, headers: { ...profile.headers }, models: [...profile.models] }
            headerRows = Object.entries(profile.headers ?? {}).map(([key, value]) => ({ key, value }))
            modelInput = ''
            contextWindowText = profile.id === '' ? '' : String(profile.contextWindow)
            maxOutputText = profile.id === '' ? '' : String(profile.maxOutputTokens)
            maxToolRoundsText = profile.id === '' ? '' : String(profile.maxToolRounds)
        }
    })

    const REQUEST_MODE_TABS = [
        { value: 'auto', label: '自动' },
        { value: 'direct', label: '浏览器直连' }
    ]
    const requestMode = $derived(draft?.directRequest ? 'direct' : 'auto')
    const pickRequestMode = (value: string) => setDraft({ directRequest: value === 'direct' })

    const canSave = $derived(Boolean(draft && draft.label.trim() && draft.baseUrl.trim()))

    function setDraft(patch: Partial<AiProfile>) {
        if (!draft) return
        draft = { ...draft, ...patch }
    }

    function addHeaderRow() {
        headerRows = [...headerRows, { key: '', value: '' }]
    }

    function updateHeaderRow(index: number, patch: Partial<{ key: string; value: string }>) {
        headerRows = headerRows.map((row, i) => (i === index ? { ...row, ...patch } : row))
    }

    function removeHeaderRow(index: number) {
        headerRows = headerRows.filter((_, i) => i !== index)
    }

    function restoreDefaultHeaders() {
        headerRows = Object.entries(DEFAULT_OPENCODE_HEADERS).map(([key, value]) => ({ key, value }))
        addToast('已填入默认 OpenCode 请求头', 'info')
    }

    function collectHeaders(): Record<string, string> {
        const record: Record<string, string> = {}
        for (const row of headerRows) {
            const key = row.key.trim()
            if (key) record[key] = row.value
        }
        return normalizeRequestHeaders(record)
    }

    function addManualModels() {
        if (!draft) return
        const names = modelInput
            .split(/[\n,]/)
            .map((item) => item.trim())
            .filter(Boolean)
        if (names.length === 0) return
        draft = { ...draft, models: coerceModels([...draft.models, ...names]) }
        modelInput = ''
    }

    function removeModel(name: string) {
        if (!draft) return
        draft = { ...draft, models: draft.models.filter((item) => item !== name) }
    }

    async function handleScanModels() {
        if (!draft || scanning) return
        if (!draft.baseUrl.trim()) {
            addToast('请先填写服务地址', 'error')
            return
        }
        scanning = true
        try {
            const found = await scanProviderModels({
                baseUrl: draft.baseUrl,
                apiKey: draft.apiKey,
                headers: collectHeaders()
            })
            draft = { ...draft, models: coerceModels([...draft.models, ...found]) }
            addToast(
                found.length > 0 ? `扫描到 ${found.length} 个模型，已合并到模型列表` : '接口未返回可用模型',
                found.length > 0 ? 'success' : 'info'
            )
        } catch (e) {
            addToast(e instanceof Error ? e.message : '扫描模型失败', 'error')
        } finally {
            scanning = false
        }
    }

    async function handleSave() {
        if (!draft) return
        const patch: Partial<AiProfile> & { model?: string } = {
            ...draft,
            headers: collectHeaders(),
            models: coerceModels(draft.models),
            contextWindow: coerceContextWindow(Number(contextWindowText)),
            maxOutputTokens: coerceMaxOutputTokens(Number(maxOutputText)),
            maxToolRounds: coerceMaxToolRounds(Number(maxToolRoundsText))
        }
        if (!draft.id) {
            const base = createBlankAiProfile()
            await addProfile(draft.label, { ...base, ...patch })
        } else if (!(await updateProfile(draft.id, patch))) {
            addToast('保存失败：该配置已不存在，请关掉弹窗重新打开设置', 'error')
            return
        }
        addToast('提供商配置已保存', 'success')
        onsaved?.()
        onclose?.()
    }
</script>

<Modal {open} {onclose} backdropClose={false} class={className} style="width: min(94vw, 680px); {mergedStyle}">
    {#snippet title()}
        <Icon icon="mdi:view-grid-outline" class="size-4 shrink-0" style="color: var(--theme-accent-text);" />
        <span class="font-black tracking-tight">编辑提供商配置</span>
    {/snippet}

    {#snippet footer()}
        <div class="glass flex items-center justify-end gap-2 rounded-(--radius-lg) px-3 py-2">
            <Button variant="text" size="none" bare onclick={onclose} class={ACTION_BTN}>取消</Button>
            <Button
                variant="icon-text"
                size="none"
                bare
                keepDisabled
                onclick={handleSave}
                disabled={!canSave}
                backgroundImage="var(--theme-accent-bg)"
                textColor="var(--theme-accent-text-on-bg)"
                class={ACTION_BTN_ACCENT}
            >
                <Icon icon="mdi:content-save-outline" class="size-4" />
                保存
            </Button>
        </div>
    {/snippet}

    {#if draft}
        <div class="flex flex-col gap-2">
            <div class="bento flex flex-col gap-2 p-3" style="--i: 0">
                <div class="bento-flat p-3">
                    <label class="block">
                        <FieldLabel label="提供商名称" class="mb-1" />
                        <input
                            type="text"
                            value={draft.label}
                            oninput={(e) => setDraft({ label: (e.currentTarget as HTMLInputElement).value })}
                            placeholder="如 OpenCode Go"
                            class="w-full rounded-(--radius-sm) bg-transparent px-2.5 py-2 text-sm outline-none placeholder:text-(--theme-modal-text)/30"
                            style="color: var(--theme-modal-text);"
                        />
                    </label>
                </div>
                <div class="bento-flat p-3">
                    <FieldLabel label="服务地址" class="mb-1" />
                    <input
                        type="url"
                        value={draft.baseUrl}
                        oninput={(e) => setDraft({ baseUrl: (e.currentTarget as HTMLInputElement).value })}
                        placeholder="https://api.example.com/v1"
                        class="h-10 w-full rounded-xl border border-(--theme-divider-border) bg-(--theme-input-bg) px-3 text-sm outline-none placeholder:text-(--theme-modal-text)/30"
                        style="color: var(--theme-modal-text);"
                    />
                </div>
                <div class="bento-flat p-3">
                    <label class="block">
                        <FieldLabel label="API Key" class="mb-1" />
                        <input
                            type="password"
                            value={draft.apiKey}
                            oninput={(e) => setDraft({ apiKey: (e.currentTarget as HTMLInputElement).value })}
                            placeholder="sk-..."
                            class="w-full rounded-(--radius-sm) bg-transparent px-2.5 py-2 text-sm outline-none placeholder:text-(--theme-modal-text)/30"
                            style="color: var(--theme-modal-text);"
                        />
                    </label>
                </div>

                <div class="bento-flat flex flex-col gap-2 p-3">
                    <div class="flex items-center justify-between gap-3">
                        <FieldLabel
                            label="自定义请求头"
                            hint="值为空时自动生成会话编号；默认 OpenCode 头为 x-opencode-session"
                        />
                        <div class="flex shrink-0 items-center gap-1.5">
                            <button
                                type="button"
                                onclick={restoreDefaultHeaders}
                                class="glass rounded-(--radius-sm) px-2 py-1 text-xs text-(--theme-modal-text)/60 transition-colors hover:text-(--theme-modal-text)"
                            >
                                默认 OpenCode 头
                            </button>
                            <button
                                type="button"
                                onclick={addHeaderRow}
                                class="glass flex items-center gap-1 rounded-(--radius-sm) px-2 py-1 text-xs text-(--theme-modal-text)/60 transition-colors hover:text-(--theme-modal-text)"
                            >
                                <Icon icon="mdi:plus" class="size-3" />
                                添加
                            </button>
                        </div>
                    </div>
                    {#if headerRows.length === 0}
                        <div class="text-xs text-(--theme-modal-text)/40">暂无自定义请求头</div>
                    {:else}
                        <div class="flex flex-col gap-1.5">
                            {#each headerRows as row, i (i)}
                                <div class="flex items-center gap-1.5">
                                    <input
                                        type="text"
                                        value={row.key}
                                        oninput={(e) =>
                                            updateHeaderRow(i, { key: (e.currentTarget as HTMLInputElement).value })}
                                        placeholder="请求头名，如 x-opencode-session"
                                        aria-label={`第 ${i + 1} 个请求头名称`}
                                        class="min-w-0 flex-1 rounded-(--radius-sm) border px-2 py-1 text-xs outline-none placeholder:text-(--theme-modal-text)/30"
                                        style="border-color: var(--theme-divider-border); color: var(--theme-modal-text);"
                                    />
                                    <input
                                        type="text"
                                        value={row.value}
                                        oninput={(e) =>
                                            updateHeaderRow(i, { value: (e.currentTarget as HTMLInputElement).value })}
                                        placeholder={row.key.trim().toLowerCase() === 'x-opencode-session'
                                            ? '留空自动生成'
                                            : '值'}
                                        aria-label={`第 ${i + 1} 个请求头值`}
                                        class="min-w-0 flex-1 rounded-(--radius-sm) border px-2 py-1 text-xs outline-none placeholder:text-(--theme-modal-text)/30"
                                        style="border-color: var(--theme-divider-border); color: var(--theme-modal-text);"
                                    />
                                    <button
                                        type="button"
                                        onclick={() => removeHeaderRow(i)}
                                        title="移除请求头"
                                        aria-label={`移除第 ${i + 1} 个请求头`}
                                        class="flex size-7 shrink-0 items-center justify-center rounded-(--radius-sm) text-(--theme-modal-text)/40 transition-colors hover:text-(--theme-danger-text)"
                                    >
                                        <Icon icon="mdi:close" class="size-3.5" />
                                    </button>
                                </div>
                            {/each}
                        </div>
                    {/if}
                </div>

                <div class="bento-flat flex flex-col gap-2 p-3">
                    <div class="flex items-center justify-between gap-3">
                        <FieldLabel label="模型列表" hint="从 /models 扫描或手动添加，聊天框按提供商折叠选择模型" />
                        <button
                            type="button"
                            onclick={handleScanModels}
                            disabled={scanning || !draft.baseUrl.trim()}
                            class="glass flex shrink-0 items-center gap-1 rounded-(--radius-sm) px-2.5 py-1 text-xs text-(--theme-modal-text)/70 transition-colors hover:text-(--theme-modal-text) disabled:opacity-40"
                        >
                            <Icon
                                icon={scanning ? 'mdi:loading' : 'mdi:refresh'}
                                class="size-3.5 {scanning ? 'animate-spin' : ''}"
                            />
                            {scanning ? '扫描中…' : '扫描模型列表'}
                        </button>
                    </div>
                    {#if draft.models.length === 0}
                        <div class="text-xs text-(--theme-modal-text)/40">尚未添加模型</div>
                    {:else}
                        <div class="theme-scrollbar flex max-h-24 flex-wrap gap-1.5 overflow-y-auto">
                            {#each draft.models as model (model)}
                                <span
                                    class="inline-flex max-w-full items-center gap-1 rounded-lg border px-2 py-0.5 text-xs"
                                    style="border-color: var(--theme-divider-border); color: var(--theme-modal-text);"
                                >
                                    <span class="max-w-52 truncate" title={model}>{model}</span>
                                    <button
                                        type="button"
                                        onclick={() => removeModel(model)}
                                        title="移除模型"
                                        aria-label={`移除模型 ${model}`}
                                        class="shrink-0 text-(--theme-modal-text)/35 transition-colors hover:text-(--theme-danger-text)"
                                    >
                                        <Icon icon="mdi:close" class="size-3" />
                                    </button>
                                </span>
                            {/each}
                        </div>
                    {/if}
                    <div class="flex items-center gap-1.5">
                        <input
                            type="text"
                            bind:value={modelInput}
                            onkeydown={(e) => {
                                if (e.key === 'Enter') {
                                    e.preventDefault()
                                    addManualModels()
                                }
                            }}
                            placeholder="手动添加模型，多个用逗号分隔"
                            class="min-w-0 flex-1 rounded-(--radius-sm) border px-2 py-1 text-xs outline-none placeholder:text-(--theme-modal-text)/30"
                            style="border-color: var(--theme-divider-border); color: var(--theme-modal-text);"
                        />
                        <button
                            type="button"
                            onclick={addManualModels}
                            class="glass shrink-0 rounded-(--radius-sm) px-2 py-1 text-xs text-(--theme-modal-text)/65 transition-colors hover:text-(--theme-modal-text)"
                        >
                            添加模型
                        </button>
                    </div>
                </div>

                <div class="bento-flat p-3">
                    <label class="block">
                        <FieldLabel label="上下文窗口（token）" class="mb-1" />
                        <input
                            type="text"
                            inputmode="numeric"
                            bind:value={contextWindowText}
                            placeholder={String(DEFAULT_CONTEXT_WINDOW)}
                            class="w-full rounded-(--radius-sm) bg-transparent px-2.5 py-2 text-sm outline-none placeholder:text-(--theme-modal-text)/30"
                            style="color: var(--theme-modal-text);"
                        />
                    </label>
                </div>
                <div class="bento-flat p-3">
                    <label class="block">
                        <FieldLabel label="单次最大输出（token）" class="mb-1" />
                        <input
                            type="text"
                            inputmode="numeric"
                            bind:value={maxOutputText}
                            placeholder={String(DEFAULT_MAX_OUTPUT_TOKENS)}
                            class="w-full rounded-(--radius-sm) bg-transparent px-2.5 py-2 text-sm outline-none placeholder:text-(--theme-modal-text)/30"
                            style="color: var(--theme-modal-text);"
                        />
                    </label>
                </div>
                <div class="bento-flat p-3">
                    <label class="block">
                        <FieldLabel label="工具轮次上限" class="mb-1" />
                        <input
                            type="text"
                            inputmode="numeric"
                            bind:value={maxToolRoundsText}
                            placeholder={String(DEFAULT_MAX_TOOL_ROUNDS)}
                            class="w-full rounded-(--radius-sm) bg-transparent px-2.5 py-2 text-sm outline-none placeholder:text-(--theme-modal-text)/30"
                            style="color: var(--theme-modal-text);"
                        />
                    </label>
                </div>
                <div class="bento-flat flex items-center justify-between gap-3 p-3">
                    <FieldLabel label="请求方式" />
                    <Tabs
                        items={REQUEST_MODE_TABS}
                        value={requestMode}
                        onchange={pickRequestMode}
                        compact
                        class={ROW_TABS}
                        {...TAB_ACCENT}
                    />
                </div>
            </div>
        </div>
    {/if}
</Modal>
