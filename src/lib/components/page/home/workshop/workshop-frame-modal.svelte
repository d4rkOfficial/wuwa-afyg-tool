<script lang="ts">
    import Icon from '@iconify/svelte'
    import { untrack } from 'svelte'
    import type { ComponentsProps } from '$lib/types'
    import Modal from '$lib/components/layout/modal.svelte'
    import { mergeClass } from '$lib/utils/component-style'
    import { getGameWorkshopUrl, getShareBase } from '$lib/data/workshop.svelte'
    import { buildExportFile, getPhaseOrder, getProjects } from '$lib/data/project.svelte'
    import type { Project } from '$lib/types/project'
    import { getDayNightScheme } from '$lib/theme/scheme'
    import {
        parseWorkshopFrameRequest,
        summarizeWorkshopProject,
        workshopProjectErrorReply,
        workshopProjectReply,
        workshopProjectsReply,
        workshopToolboxReply,
        WORKSHOP_FRAME_HELLO,
        WORKSHOP_FRAME_REQUEST_PROJECTS
    } from '$lib/data/workshop-frame.utils'

    interface Props extends ComponentsProps {
        open: boolean
        onclose: () => void
        /** 工坊内路径（如 /share/xxx），留空则打开工坊首页 */
        path?: string
        /**
         * @desc 目标工坊地址。纠错编辑走默认工坊（固定）；工程详情/下载走当前分享源。
         *  不传时按是否编辑页判定：/edit/ 路径固定默认工坊，其余跟随分享源。
         */
        base?: string
    }
    let { open, onclose, path, base, class: className, style: styleProp }: Props = $props()

    /** @desc 编辑页（图鉴纠错）固定默认工坊；工程详情/下载跟随当前分享源 */
    const frameBase = $derived(base ?? (path?.startsWith('/edit/') ? getGameWorkshopUrl() : getShareBase()))

    let workshopFrameKey = $state(0)
    let frameEl = $state<HTMLIFrameElement>()

    /** @desc 打开瞬间把工具箱当前的白天/黑夜透传给工坊（#theme=light|dark）；打开期间切主题不重载 iframe。
     *  初值在组件挂载时就取一次，避免首次打开先按默认值加载、再重载一次 */
    let frameTheme = $state<'light' | 'dark'>(getDayNightScheme())
    let prevOpen = $state(false)
    $effect(() => {
        const isOpen = open
        if (isOpen && !prevOpen) untrack(() => (frameTheme = getDayNightScheme()))
        prevOpen = isOpen
    })

    /** @desc 工坊 iframe 地址：目标工坊 base + 路径（详情页 / 编辑页）+ 白天/黑夜主题 hash */
    let workshopFrameSrc = $derived(`${frameBase}${path ?? ''}#theme=${frameTheme}`)

    /** @desc 把工程做成与「导出工程」一致的 JSON 文本，工坊上传页按同一份解析器读 */
    const projectFile = (project: Project) => ({
        name: project.name,
        fileText: JSON.stringify(buildExportFile(project, getPhaseOrder(), true))
    })

    /**
     * @desc 应答工坊上传页的 postMessage 请求（协议见 `workshop-frame.utils.ts`）：
     * 只认本弹窗 iframe 的窗口，应答发给请求自身的 origin；归档工程不进列表。
     */
    $effect(() => {
        if (!open) return
        const onMessage = (event: MessageEvent) => {
            const frame = frameEl
            if (!frame?.contentWindow || event.source !== frame.contentWindow) return
            const request = parseWorkshopFrameRequest(event.data)
            if (!request) return
            const reply = (message: unknown) => frame.contentWindow?.postMessage(message, event.origin)
            if (request.type === WORKSHOP_FRAME_HELLO) {
                reply(workshopToolboxReply())
                return
            }
            const visible = getProjects().filter((project) => !project.archived)
            if (request.type === WORKSHOP_FRAME_REQUEST_PROJECTS) {
                reply(workshopProjectsReply(visible.map(summarizeWorkshopProject)))
                return
            }
            const project = visible.find((item) => item.id === request.id)
            reply(
                project
                    ? workshopProjectReply(project.id, projectFile(project))
                    : workshopProjectErrorReply(request.id, '工具箱里没有这个工程（可能已删除或归档）')
            )
        }
        window.addEventListener('message', onMessage)
        return () => window.removeEventListener('message', onMessage)
    })
</script>

<Modal
    {open}
    {onclose}
    backdropClose
    noScroll
    hideClose
    flush
    class={mergeClass(['h-[85vh] w-[min(94vw,1100px)]', className])}
    style={styleProp}
>
    <div class="flex min-h-0 flex-1 gap-2 p-2">
        <!-- Left toolbar -->
        <div class="glass flex w-12 shrink-0 flex-col items-center gap-1 rounded-(--radius-lg) py-2" style="--i: 0">
            <button
                onclick={() => workshopFrameKey++}
                class="flex size-9 items-center justify-center rounded-(--radius-sm) text-(--theme-modal-text)/50 transition-colors hover:bg-(--theme-modal-text)/10 hover:text-(--theme-modal-text)"
                title="刷新"
                aria-label="刷新"
            >
                <Icon icon="mdi:refresh" class="size-5" />
            </button>
            <a
                href={`${frameBase}${path ?? ''}#theme=${frameTheme}`}
                target="_blank"
                rel="noreferrer"
                class="flex size-9 items-center justify-center rounded-(--radius-sm) text-(--theme-modal-text)/50 transition-colors hover:bg-(--theme-modal-text)/10 hover:text-(--theme-modal-text)"
                title="在新标签页打开"
                aria-label="在新标签页打开"
            >
                <Icon icon="mdi:open-in-new" class="size-5" />
            </a>
            <button
                onclick={onclose}
                class="flex size-9 items-center justify-center rounded-(--radius-sm) text-(--theme-modal-text)/50 transition-colors hover:bg-(--theme-modal-text)/10 hover:text-(--theme-danger-text)"
                title="关闭"
                aria-label="关闭"
            >
                <Icon icon="mdi:close" class="size-5" />
            </button>
        </div>
        <div class="bento-flat min-h-0 flex-1 overflow-hidden" style="--i: 1">
            {#key workshopFrameKey}
                <iframe bind:this={frameEl} src={workshopFrameSrc} title="椰果工坊" class="size-full border-0"></iframe>
            {/key}
        </div>
    </div>
</Modal>
