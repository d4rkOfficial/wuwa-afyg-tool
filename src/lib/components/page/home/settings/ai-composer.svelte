<script lang="ts">
    /**
     * @desc 助手输入区：输入框 + 底部三个按钮（左功能按钮、右模型切换、最右发送或停止）。
     * 功能按钮的外框是上下文用量圈；点击后在输入框外上方展开三个功能按钮：上传图片或文档、管理会话、当前会话状态。
     * 功能按钮靠左布局、宽度随内容自适应，按容器宽度依次切换「图+文、文、图」；附件卡片位于输入框外正上方。
     * 粘贴纯文本等同于上传文档（txt）。
     */
    import type { Snippet } from 'svelte'
    import { slide } from 'svelte/transition'
    import Icon from '@iconify/svelte'
    import type { ComponentsProps } from '$lib/types'
    import { resolveAiConfig } from '$lib/ai/session-overrides.svelte'
    import {
        ACCEPT_ATTR,
        MAX_ATTACHMENTS,
        MAX_ATTACHMENT_BYTES,
        formatBytes,
        optimizeImageFile,
        planAttachments
    } from '$lib/ai/attachments'
    import {
        DOCUMENT_ACCEPT_ATTR,
        MAX_DOCUMENTS,
        MAX_DOCUMENT_BYTES,
        makePastedDocument,
        planDocumentAttachments,
        readDocumentFile,
        type DocumentAttachment
    } from '$lib/ai/documents'
    import { addToast } from '$lib/data/toast.svelte'
    import AiUsageRing from './ai-usage-ring.svelte'
    import AiModelPickerModal from './ai-model-picker-modal.svelte'
    import { getLastPromptTokens } from '$lib/ai/turn-state.svelte'
    import { MOTION_MS, slideParams } from '$lib/utils/motion'

    interface Props extends ComponentsProps {
        busy: boolean
        /** @desc 发送：正文（可能为空串）+ 图片 data URL 列表 + 文本文档列表 */
        onsend: (text: string, images: string[], documents: DocumentAttachment[]) => void
        onstop: () => void
        /** @desc 待作答的提问卡（ask_user / ask_table / 持久化确认）；传了就替掉输入行 */
        pending?: Snippet
        onOpenSessions?: () => void
        onOpenStatus?: () => void
    }

    let {
        busy,
        onsend,
        onstop,
        pending,
        onOpenSessions,
        onOpenStatus,
        class: className,
        style: styleProp
    }: Props = $props()

    let input = $state('')
    let draftImages = $state<string[]>([])
    let draftDocuments = $state<DocumentAttachment[]>([])
    let fileInput: HTMLInputElement | undefined = $state()
    let inputEl = $state<HTMLTextAreaElement | undefined>()
    let modelPickerOpen = $state(false)
    let functionOpen = $state(false)
    let rootEl = $state<HTMLDivElement | undefined>()
    let functionDensity = $state<'full' | 'text' | 'icon'>('full')

    const config = $derived(resolveAiConfig())
    const lastPromptTokens = $derived(getLastPromptTokens())
    const canSend = $derived(!busy && (input.trim().length > 0 || draftImages.length > 0 || draftDocuments.length > 0))

    $effect(() => {
        const el = rootEl
        if (!el) return
        const ro = new ResizeObserver((entries) => {
            const width = entries[0]?.contentRect.width ?? 0
            functionDensity = width > 420 ? 'full' : width > 310 ? 'text' : 'icon'
        })
        ro.observe(el)
        return () => ro.disconnect()
    })

    /** @desc 多行输入自适应高度：默认 1 行、随内容增高、最多显示 5 行，超出后内部滚动 */
    const resizeInput = () => {
        const el = inputEl
        if (!el) return
        el.style.height = 'auto'
        const style = getComputedStyle(el)
        const lineHeight = Number.parseFloat(style.lineHeight) || 19
        const padding = (Number.parseFloat(style.paddingTop) || 0) + (Number.parseFloat(style.paddingBottom) || 0)
        const minHeight = lineHeight + padding
        const maxHeight = lineHeight * 5 + padding
        const next = Math.min(Math.max(el.scrollHeight, minHeight), maxHeight)
        el.style.height = `${next}px`
        el.style.overflowY = el.scrollHeight > maxHeight ? 'auto' : 'hidden'
    }

    $effect(() => {
        void input
        if (!inputEl) return
        resizeInput()
    })

    const submit = () => {
        if (!canSend) return
        const text = input.trim()
        const images = draftImages
        const documents = draftDocuments
        input = ''
        draftImages = []
        draftDocuments = []
        functionOpen = false
        modelPickerOpen = false
        onsend(text, images, documents)
    }

    const openUpload = () => {
        functionOpen = false
        fileInput?.click()
    }

    const openSessions = () => {
        functionOpen = false
        onOpenSessions?.()
    }

    const openStatus = () => {
        functionOpen = false
        onOpenStatus?.()
    }

    const isImageFile = (file: File): boolean => file.type.startsWith('image/')

    const addFiles = async (files: readonly File[]) => {
        if (files.length === 0) return
        const images = files.filter(isImageFile)
        const docs = files.filter((f) => !isImageFile(f))
        if (images.length > 0) {
            const plan = planAttachments(draftImages.length, images)
            for (const reason of plan.rejections) addToast(reason, 'error')
            for (const file of plan.accepted) {
                try {
                    const url = await optimizeImageFile(file)
                    draftImages = [...draftImages, url]
                } catch (e) {
                    addToast(e instanceof Error ? e.message : '读取图片失败', 'error')
                }
            }
        }
        if (docs.length > 0) {
            const plan = planDocumentAttachments(draftDocuments.length, docs)
            for (const reason of plan.rejections) addToast(reason, 'error')
            for (const file of plan.accepted) {
                try {
                    const doc = await readDocumentFile(file)
                    draftDocuments = [...draftDocuments, doc]
                } catch (e) {
                    addToast(e instanceof Error ? e.message : '读取文档失败', 'error')
                }
            }
        }
    }

    const onFilePick = (e: Event & { currentTarget: HTMLInputElement }) => {
        const picked = Array.from(e.currentTarget.files ?? [])
        e.currentTarget.value = ''
        void addFiles(picked)
    }

    const onPaste = (e: ClipboardEvent) => {
        const clipboard = e.clipboardData
        if (!clipboard) return
        // 文件粘贴由窗口级监听统一处理，聊天区任意位置与输入框内走同一入口
        if (Array.from(clipboard.items ?? []).some((item) => item.kind === 'file')) return
        const text = clipboard.getData('text/plain')
        if (!text) return
        e.preventDefault()
        if (text.length > MAX_DOCUMENT_BYTES) {
            addToast(`粘贴文本超过单个文档上限 ${formatBytes(MAX_DOCUMENT_BYTES)}`, 'error')
            return
        }
        if (draftDocuments.length >= MAX_DOCUMENTS) {
            addToast(`最多 ${MAX_DOCUMENTS} 个文档`, 'error')
            return
        }
        draftDocuments = [...draftDocuments, makePastedDocument(text, draftDocuments.length + 1)]
    }

    const onWindowPaste = (e: ClipboardEvent) => {
        const clipboard = e.clipboardData
        if (!clipboard) return
        const target = e.target
        if (
            target instanceof Element &&
            target.closest('input, textarea, [contenteditable="true"]') &&
            !target.closest('.ai-assistant')
        )
            return
        const files = Array.from(clipboard.items ?? [])
            .filter((item) => item.kind === 'file')
            .map((item) => item.getAsFile())
            .filter((file): file is File => file !== null)
        if (files.length === 0) return
        e.preventDefault()
        void addFiles(files)
    }

    $effect(() => {
        window.addEventListener('paste', onWindowPaste)
        return () => window.removeEventListener('paste', onWindowPaste)
    })

    const removeImage = (index: number) => {
        draftImages = draftImages.filter((_, i) => i !== index)
    }
    const removeDocument = (index: number) => {
        draftDocuments = draftDocuments.filter((_, i) => i !== index)
    }
</script>

<div class="@container shrink-0 px-2.5 pt-1 pb-2.5 {className || ''}" style={styleProp || ''} bind:this={rootEl}>
    {#if !pending}
        {#if functionOpen}
            <div transition:slide|local={slideParams(MOTION_MS.base)} class="overflow-hidden">
                <div class="flex items-center justify-start gap-1.5 pb-1.5">
                    <button
                        type="button"
                        onclick={openUpload}
                        disabled={busy}
                        aria-label="上传图片或文档"
                        title={'上传图片或文档（图片 ≤' +
                            MAX_ATTACHMENTS +
                            ' 张、单张 ≤' +
                            formatBytes(MAX_ATTACHMENT_BYTES) +
                            '；文档 ≤' +
                            MAX_DOCUMENTS +
                            ' 个、单个 ≤' +
                            formatBytes(MAX_DOCUMENT_BYTES) +
                            '，支持 txt/md/js/ts）'}
                        class="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border px-2 py-1.5 text-xs leading-none text-(--theme-modal-text)/65 transition-colors hover:bg-(--theme-modal-text)/5 hover:text-(--theme-modal-text) disabled:opacity-35"
                        style="border-color: var(--theme-divider-border);"
                    >
                        {#if functionDensity !== 'text'}
                            <Icon icon="mdi:paperclip" class="size-4 shrink-0" />
                        {/if}
                        {#if functionDensity !== 'icon'}
                            <span>上传图片/文档</span>
                        {/if}
                    </button>
                    <button
                        type="button"
                        onclick={openSessions}
                        aria-label="管理会话"
                        title="管理会话：切换、新建或删除对话"
                        class="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border px-2 py-1.5 text-xs leading-none text-(--theme-modal-text)/65 transition-colors hover:bg-(--theme-modal-text)/5 hover:text-(--theme-modal-text)"
                        style="border-color: var(--theme-divider-border);"
                    >
                        {#if functionDensity !== 'text'}
                            <Icon icon="mdi:history" class="size-4 shrink-0" />
                        {/if}
                        {#if functionDensity !== 'icon'}
                            <span>管理会话</span>
                        {/if}
                    </button>
                    <button
                        type="button"
                        onclick={openStatus}
                        aria-label="当前会话状态"
                        title="查看当前会话状态：上下文、用量、笔记与沙箱、运行情况"
                        class="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border px-2 py-1.5 text-xs leading-none text-(--theme-modal-text)/65 transition-colors hover:bg-(--theme-modal-text)/5 hover:text-(--theme-modal-text)"
                        style="border-color: var(--theme-divider-border);"
                    >
                        {#if functionDensity !== 'text'}
                            <Icon icon="mdi:layers-triple-outline" class="size-4 shrink-0" />
                        {/if}
                        {#if functionDensity !== 'icon'}
                            <span>当前会话状态</span>
                        {/if}
                    </button>
                </div>
            </div>
        {/if}
        {#if draftImages.length > 0 || draftDocuments.length > 0}
            <div class="flex flex-wrap items-start gap-2 pb-1.5">
                {#each draftImages as url, i (i)}
                    <div class="relative shrink-0">
                        <div
                            class="size-16 overflow-hidden rounded-xl border"
                            style="border-color: var(--theme-divider-border);"
                        >
                            <img src={url} alt={'附件 ' + (i + 1)} class="size-full object-cover" />
                        </div>
                        <button
                            type="button"
                            onclick={() => removeImage(i)}
                            title="移除这张图片"
                            aria-label={'移除附件 ' + (i + 1)}
                            class="absolute -top-1.5 -right-1.5 flex size-5 items-center justify-center rounded-full bg-(--theme-overlay-bg) text-(--theme-accent-text-on-bg) shadow transition-colors hover:bg-(--theme-danger-bg)"
                        >
                            <Icon icon="mdi:close" class="size-3" />
                        </button>
                    </div>
                {/each}
                {#each draftDocuments as doc, i (i)}
                    <div class="relative shrink-0">
                        <div
                            class="flex size-16 flex-col items-center justify-center gap-1 overflow-hidden rounded-xl border p-1.5 text-center"
                            style="border-color: var(--theme-divider-border); color: var(--theme-modal-text); background: color-mix(in srgb, var(--theme-modal-bg) 60%, transparent);"
                            title={doc.name + ' · ' + formatBytes(doc.content.length)}
                        >
                            <Icon icon="mdi:file-document-outline" class="size-5 shrink-0 opacity-60" />
                            <span class="max-w-full truncate text-xs leading-none opacity-70">{doc.name}</span>
                        </div>
                        <button
                            type="button"
                            onclick={() => removeDocument(i)}
                            title="移除文档"
                            aria-label={'移除文档 ' + doc.name}
                            class="absolute -top-1.5 -right-1.5 flex size-5 items-center justify-center rounded-full bg-(--theme-overlay-bg) text-(--theme-accent-text-on-bg) shadow transition-colors hover:bg-(--theme-danger-bg)"
                        >
                            <Icon icon="mdi:close" class="size-3" />
                        </button>
                    </div>
                {/each}
            </div>
        {/if}
    {/if}

    <div
        data-sf="widget"
        data-sf-flat
        class="relative rounded-xl border shadow-lg"
        style="border-color: var(--theme-divider-border);"
    >
        {#if pending}
            <div class="px-2.5 py-2">
                {@render pending()}
            </div>
        {:else}
            <div class="px-2.5 py-2">
                <textarea
                    bind:this={inputEl}
                    bind:value={input}
                    placeholder="描述你的需求。"
                    rows="1"
                    onpaste={onPaste}
                    oninput={resizeInput}
                    onkeydown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault()
                            submit()
                        }
                    }}
                    class="theme-scrollbar min-h-0 w-full resize-none overflow-y-hidden border-0 bg-transparent px-0.5 py-0.5 text-xs leading-relaxed outline-none placeholder:text-(--theme-modal-text)/30"
                    style="color: var(--theme-modal-text);"></textarea>

                <div class="mt-1 flex items-center gap-1.5">
                    <span class="relative inline-flex size-8 shrink-0 items-center justify-center">
                        <AiUsageRing
                            used={lastPromptTokens}
                            total={config.contextWindow}
                            class="pointer-events-none absolute inset-0 size-full"
                        />
                        <button
                            type="button"
                            onclick={() => (functionOpen = !functionOpen)}
                            title={functionOpen ? '收起功能按钮' : '功能按钮：上传附件、管理会话、当前会话状态'}
                            aria-label={functionOpen ? '收起功能按钮' : '打开功能按钮'}
                            aria-expanded={functionOpen}
                            class="relative flex size-8 items-center justify-center rounded-full transition-colors hover:bg-(--theme-modal-text)/5 {functionOpen
                                ? 'text-(--theme-accent-text)'
                                : 'text-(--theme-modal-text)/65 hover:text-(--theme-modal-text)'}"
                        >
                            <Icon icon={functionOpen ? 'mdi:close' : 'mdi:dots-horizontal'} class="size-4" />
                        </button>
                    </span>
                    <input
                        bind:this={fileInput}
                        type="file"
                        accept={ACCEPT_ATTR + ',' + DOCUMENT_ACCEPT_ATTR}
                        multiple
                        class="hidden"
                        onchange={onFilePick}
                    />

                    <span class="min-w-0 flex-1"></span>

                    <button
                        type="button"
                        onclick={() => (modelPickerOpen = true)}
                        title="切换模型与思考强度"
                        class="flex max-w-44 min-w-0 items-center gap-1 rounded-xl border px-2 py-1 text-xs text-(--theme-modal-text)/65 transition-colors hover:text-(--theme-modal-text)"
                        style="border-color: var(--theme-divider-border);"
                    >
                        <span class="min-w-0 truncate font-black">{config.model || config.label || '选择模型'}</span>
                        <Icon icon="mdi:chevron-down" class="size-3 shrink-0 opacity-60" />
                    </button>

                    <button
                        type="button"
                        onclick={() => (busy ? onstop() : submit())}
                        disabled={!busy && !canSend}
                        title={busy ? '停止生成' : '发送（Enter）'}
                        aria-label={busy ? '停止生成' : '发送'}
                        class="flex size-8 shrink-0 items-center justify-center rounded-xl transition-all hover:brightness-110 disabled:opacity-35"
                        style="background: var(--theme-accent-bg); color: var(--theme-accent-text-on-bg);"
                    >
                        <Icon icon={busy ? 'mdi:stop' : 'mdi:arrow-up'} class="size-4" />
                    </button>
                </div>
            </div>
        {/if}
    </div>
    <AiModelPickerModal open={modelPickerOpen} onclose={() => (modelPickerOpen = false)} />
</div>
