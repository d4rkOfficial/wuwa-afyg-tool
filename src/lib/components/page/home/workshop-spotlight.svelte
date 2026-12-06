<script lang="ts">
    import { onMount } from 'svelte'
    import Icon from '@iconify/svelte'
    import type { ComponentsProps } from '$lib/types'
    import { getShareState } from '$lib/data/share.svelte'
    import { getCharacterIcons } from '$lib/api/data-cache'
    import { fallbackIcon } from '$lib/utils/icons'
    import { mergeClass } from '$lib/utils/component-style'
    import { browser } from '$app/environment'

    interface Props extends ComponentsProps {
        onopen: () => void
    }

    let { onopen, class: className, style: styleProp }: Props = $props()

    let page = $state(0)
    let online = $state(true)
    let icons = $state<Record<string, string>>({})
    let share = $derived(getShareState())
    let latest = $derived(share.projects.slice(0, 9))
    let visible = $derived(latest.slice(page * 3, page * 3 + 3))
    let pageCount = $derived(Math.ceil(latest.length / 3))

    onMount(() => {
        online = navigator.onLine
        const sync = () => (online = navigator.onLine)
        window.addEventListener('online', sync)
        window.addEventListener('offline', sync)
        void getCharacterIcons().then((map) => (icons = map))
        return () => {
            window.removeEventListener('online', sync)
            window.removeEventListener('offline', sync)
        }
    })

    $effect(() => {
        if (!browser || !online || latest.length < 9) return
        const timer = setInterval(() => (page = (page + 1) % pageCount), 5200)
        return () => clearInterval(timer)
    })

    $effect(() => {
        if (page >= pageCount) page = 0
    })

    const avatar = (name: string) => icons[name] ?? '/icons/placeholder-character.svg'
</script>

<div class={mergeClass(['bento flex min-h-0 flex-col gap-4 p-5', className])} style={styleProp}>
    <div class="flex items-center justify-between gap-3">
        <span class="one-line text-xl font-semibold text-(--theme-card-text)">工坊</span>
        <Icon icon="mdi:storefront-outline" class="size-6 text-(--theme-accent-text)" />
    </div>

    <div class="relative min-h-0 flex-1">
        {#if !online}
            <div class="flex h-full items-center justify-center text-(--theme-card-text)/30">
                <Icon icon="mdi:wifi-off" class="size-20" />
            </div>
        {:else if latest.length < 9}
            <div class="flex h-full items-center justify-center text-(--theme-card-text)/20">
                <Icon icon="mdi:storefront-outline" class="size-20" />
            </div>
        {:else}
            <div class="flex h-full flex-col justify-center gap-3">
                {#each visible as project, i (project.id)}
                    <button
                        type="button"
                        onclick={onopen}
                        class="bento-flat flex animate-pop-in items-center gap-3 p-3 text-left"
                        style="--i: {i}"
                    >
                        <span class="flex shrink-0 items-center -space-x-3">
                            {#each (project.teamPreview?.names ?? []).slice(0, 3) as name (name)}
                                <img
                                    src={avatar(name)}
                                    alt={name}
                                    use:fallbackIcon={'/icons/placeholder-character.svg'}
                                    class="size-10 rounded-full border-2 border-(--theme-card-bg) object-cover"
                                />
                            {/each}
                        </span>
                        <span class="min-w-0 flex-1">
                            <span class="one-line block text-sm font-semibold text-(--theme-card-text)"
                                >{project.title}</span
                            >
                            <span class="one-line block text-xs text-(--theme-card-text)/45">{project.authorName}</span>
                        </span>
                        <Icon icon="mdi:arrow-top-right" class="size-5 shrink-0 text-(--theme-accent-text)" />
                    </button>
                {/each}
            </div>
        {/if}
    </div>

    <button
        type="button"
        onclick={onopen}
        class="flex h-11 shrink-0 items-center justify-center gap-2 rounded-full border border-(--theme-accent-bg) px-4 text-base text-(--theme-accent-text) transition-colors hover:bg-(--theme-accent-bg) hover:text-(--theme-accent-text-on-bg)"
    >
        <span class="one-line">打开工坊</span>
        <Icon icon="mdi:arrow-right" class="size-5" />
    </button>
</div>
