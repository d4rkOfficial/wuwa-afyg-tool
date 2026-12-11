<script lang="ts">
    import CachedImage from '$lib/components/ui/cached-image.svelte'
    import Icon from '@iconify/svelte'
    import type { ComponentsProps } from '$lib/types'
    import type { Project } from '$lib/types/project'
    import { getCharacterIcons } from '$lib/api/data-cache'
    import { onMount } from 'svelte'
    import { getActiveId, setActiveTheme } from '$lib/theme'
    import WorkshopSpotlight from './workshop-spotlight.svelte'
    import { getRecentOpenAt } from '$lib/data/recent-projects.svelte'
    import { getCharElementMap } from '$lib/data/char-elements.svelte'

    interface Props extends ComponentsProps {
        projects: Project[]
        onselect: (id: string) => void
        onCodex: () => void
        /** @desc 打开内嵌工坊 iframe */
        onWorkshopFrame: () => void
        onSubstatLibrary: () => void
        onsettings: () => void
        /** @desc 新建工程 */
        oncreate: () => void
        /** @desc 从本地导入工程文件 */
        onimport: () => void
        /** @desc 从工坊下载社区工程 */
        onworkshop: () => void
    }
    let {
        projects,
        onselect,
        onCodex,
        onWorkshopFrame,
        onSubstatLibrary,
        onsettings,
        oncreate,
        onimport,
        onworkshop,
        class: className,
        style: styleProp
    }: Props = $props()

    let icons = $state<Record<string, string>>({})
    $effect(() => {
        void getCharacterIcons().then((map) => (icons = map))
    })

    const recent = $derived(
        projects
            .filter((project) => !project.archived)
            .slice()
            .sort((a, b) => (getRecentOpenAt(b.id) ?? b.createdAt) - (getRecentOpenAt(a.id) ?? a.createdAt))
            .slice(0, 4)
    )

    const charElements = $derived(getCharElementMap())

    const membersOf = (project: Project): string[] =>
        project.team.map((slot) => slot.character).filter((name): name is string => Boolean(name))

    const tools = [
        { icon: 'mdi:book-open-variant', label: '图鉴', action: onCodex },
        { icon: 'mdi:clipboard-text-outline', label: '词条集', action: onSubstatLibrary },
        { icon: 'mdi:cog-outline', label: '设置', action: onsettings }
    ]

    let themeMode = $derived(getActiveId() === 'light' ? ('light' as const) : ('dark' as const))
    const toggleTheme = () => void setActiveTheme(themeMode === 'dark' ? 'light' : 'dark')

    const REQUEST_GREETINGS = ['来拉表。', '来拉表吗？', '来拉表喵~', '来拉表啾~', '快来拉表！']
    let greeting = $state('来拉表。')
    onMount(() => {
        const hour = new Date().getHours()
        const timeGreeting =
            hour >= 6 && hour < 11
                ? '早上好，'
                : hour >= 11 && hour < 14
                  ? '中午好，'
                  : hour >= 14 && hour < 18
                    ? '下午好，'
                    : hour >= 18 && hour < 24
                      ? '晚上好，'
                      : '还没睡？'
        const requestGreeting = REQUEST_GREETINGS[hour % REQUEST_GREETINGS.length]
        greeting = `${timeGreeting}${requestGreeting}`
    })
</script>

<div data-sf="content" class="theme-scrollbar min-h-0 flex-1 overflow-y-auto {className}" style={styleProp}>
    <div
        class="home-grid mx-auto grid min-h-[calc(100dvh-2rem)] w-full max-w-[1440px] auto-rows-fr grid-cols-1 gap-4 p-5 lg:grid-cols-12 lg:p-8"
    >
        <section class="home-hero bento flex flex-col justify-between gap-8 p-8" style="--i: 0">
            <div class="flex flex-col gap-3">
                <div class="flex items-center justify-between gap-3">
                    <span class="flex items-center gap-2 text-sm text-(--theme-accent-text)">
                        <Icon icon="mdi:star-four-points-outline" class="size-5" />
                        <span class="one-line">椰果工具箱</span>
                    </span>
                    <button
                        type="button"
                        onclick={toggleTheme}
                        class="flex size-10 items-center justify-center rounded-full bg-(--theme-card-bg) text-(--theme-card-text)/65"
                        aria-label="切换昼夜"
                        title="切换昼夜"
                    >
                        <Icon
                            icon={themeMode === 'dark' ? 'mdi:weather-night' : 'mdi:white-balance-sunny'}
                            class="size-5"
                        />
                    </button>
                </div>
                <h1 class="text-4xl font-bold leading-tight text-(--theme-card-text) lg:text-5xl">
                    {greeting}
                </h1>
            </div>
            <div class="flex flex-wrap items-center gap-3">
                <button
                    type="button"
                    onclick={oncreate}
                    class="flex h-12 items-center gap-2 rounded-full bg-(--theme-accent-bg) px-6 text-base font-semibold text-(--theme-accent-text-on-bg) shadow-lg"
                >
                    <Icon icon="mdi:plus" class="size-5" />
                    <span class="one-line">新建工程</span>
                </button>
                <button
                    type="button"
                    onclick={onimport}
                    class="glass flex h-12 items-center gap-2 rounded-full px-5 text-base text-(--theme-card-text)"
                >
                    <Icon icon="mdi:file-import-outline" class="size-5" />
                    <span class="one-line">本地导入</span>
                </button>
                <button
                    type="button"
                    onclick={onworkshop}
                    class="glass flex h-12 items-center gap-2 rounded-full px-5 text-base text-(--theme-card-text)"
                >
                    <Icon icon="mdi:cloud-download-outline" class="size-5" />
                    <span class="one-line">工坊下载</span>
                </button>
            </div>
        </section>

        <section class="home-tools bento flex flex-col gap-3 p-6" style="--i: 1">
            <span class="flex items-center justify-end">
                <Icon icon="mdi:apps" class="size-5 text-(--theme-accent-text)" />
            </span>
            <div class="tool-grid grid flex-1 grid-cols-1 gap-3">
                {#each tools as tool, i (tool.label)}
                    <button
                        type="button"
                        onclick={tool.action}
                        class="tool-card bento-flat flex min-h-20 items-center gap-4 p-4 text-left transition-colors hover:border-(--theme-accent-bg) hover:bg-(--theme-card-bg-hover)"
                        style="--i: {i + 2}"
                    >
                        <Icon icon={tool.icon} class="tool-icon size-10 shrink-0 text-(--theme-accent-text)" />
                        <span class="tool-label one-line text-xl font-semibold text-(--theme-card-text)"
                            >{tool.label}</span
                        >
                    </button>
                {/each}
            </div>
        </section>

        <section class="home-recent bento flex min-h-[18rem] flex-col gap-5 p-6" style="--i: 5">
            <div class="flex items-center justify-between gap-4">
                <span class="one-line text-xl font-semibold text-(--theme-card-text)">最近工程</span>
            </div>
            {#if recent.length > 0}
                <div class="grid grid-cols-1 content-start gap-4 sm:grid-cols-2">
                    {#each recent as project, i (project.id)}
                        <button
                            type="button"
                            onclick={() => onselect(project.id)}
                            class="recent-project bento-flat group flex min-h-32 flex-col justify-between gap-4 p-5 text-left transition-colors hover:border-(--theme-accent-bg) hover:bg-(--theme-card-bg-hover)"
                            style="--i: {i + 6}"
                        >
                            <span class="flex min-w-0 items-center gap-3">
                                <span class="flex shrink-0 -space-x-3">
                                    {#each membersOf(project).slice(0, 3) as name (name)}
                                        {#if icons[name]}
                                            <CachedImage
                                                src={icons[name]}
                                                alt={name}
                                                fallback="/icons/placeholder-character.svg"
                                                class="size-9 rounded-full border-2 object-cover"
                                                style="border-color: {charElements[name]
                                                    ? `var(--theme-element-${charElements[name]})`
                                                    : 'var(--theme-card-border)'};"
                                            />
                                        {:else}
                                            <span
                                                class="flex size-9 items-center justify-center rounded-full border-2 bg-(--theme-input-bg) text-sm text-(--theme-card-text)"
                                                style="border-color: {charElements[name]
                                                    ? `var(--theme-element-${charElements[name]})`
                                                    : 'var(--theme-card-border)'};">{name.slice(0, 1)}</span
                                            >
                                        {/if}
                                    {/each}
                                </span>
                                <span class="one-line min-w-0 flex-1 text-lg font-semibold text-(--theme-card-text)"
                                    >{project.name}</span
                                >
                            </span>
                            <span class="flex items-center justify-between gap-3 text-sm text-(--theme-card-text)/45">
                                <span class="one-line"
                                    >{new Date(getRecentOpenAt(project.id) ?? project.createdAt).toLocaleString(
                                        'zh-CN',
                                        {
                                            month: '2-digit',
                                            day: '2-digit',
                                            hour: '2-digit',
                                            minute: '2-digit'
                                        }
                                    )}</span
                                >
                                <Icon
                                    icon="mdi:arrow-top-right"
                                    class="size-5 shrink-0 text-(--theme-accent-text) transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                                />
                            </span>
                        </button>
                    {/each}
                </div>
            {:else}
                <button
                    type="button"
                    onclick={oncreate}
                    class="bento-flat flex flex-1 flex-col items-center justify-center gap-3 p-10 text-(--theme-card-text)/55 transition-colors hover:border-(--theme-accent-bg) hover:text-(--theme-card-text)"
                >
                    <Icon icon="mdi:folder-plus-outline" class="size-10 text-(--theme-accent-text)" />
                    <span class="one-line text-base">新建第一个工程</span>
                </button>
            {/if}
        </section>

        <WorkshopSpotlight onopen={onWorkshopFrame} class="home-workshop" style="--i: 10" />
    </div>
</div>
