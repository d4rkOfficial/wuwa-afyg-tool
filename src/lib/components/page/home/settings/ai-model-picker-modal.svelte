<script lang="ts">
    /**
     * @desc 聊天框模型与思考强度弹窗：上半部分选择思考强度（不思考、低、中、高），
     * 下半部分按提供商折叠展示模型列表，默认展开第一个提供商。
     */
    import Icon from '@iconify/svelte'
    import type { ComponentsProps } from '$lib/types'
    import Modal from '$lib/components/layout/modal.svelte'
    import { portal } from '$lib/utils/portal'
    import { mergeClass } from '$lib/utils/component-style'
    import { getAiProfiles } from '$lib/ai/config.svelte'
    import { resolveAiConfig, setSessionModel, setSessionThinkingLevel } from '$lib/ai/session-overrides.svelte'
    import { THINKING_LABELS, THINKING_LEVELS } from '$lib/ai/thinking'

    interface Props extends ComponentsProps {
        open: boolean
        onclose: () => void
    }

    let { open, onclose, class: className, style: styleProp }: Props = $props()

    const config = $derived(resolveAiConfig())
    const profiles = $derived(getAiProfiles())
    let expanded = $state<Record<string, boolean>>({})
    let prevOpen = $state(false)

    $effect(() => {
        if (open && !prevOpen) {
            const list = getAiProfiles()
            expanded = list.length > 0 ? { [list[0].id]: true } : {}
        }
        prevOpen = open
    })

    const toggleProvider = (id: string) => {
        expanded = { ...expanded, [id]: !expanded[id] }
    }

    const pickModel = (profileId: string, model: string) => {
        setSessionModel(profileId, model)
        onclose()
    }
</script>

{#if open}
    <div use:portal>
        <Modal
            {open}
            {onclose}
            backdropClose
            noScroll
            class={mergeClass(['w-[min(94vw,36rem)]', className])}
            style={styleProp}
        >
            {#snippet title()}
                <div class="flex min-w-0 items-center gap-2">
                    <Icon icon="mdi:robot-outline" class="size-5 shrink-0" style="color: var(--theme-accent-text);" />
                    <span>模型与思考强度</span>
                </div>
            {/snippet}

            <div class="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-1">
                <div class="bento-flat flex flex-col gap-2 p-3">
                    <div class="text-sm font-black tracking-tight">思考强度</div>
                    <div class="grid grid-cols-4 gap-1.5">
                        {#each THINKING_LEVELS as level (level)}
                            {@const active = config.thinkingLevel === level}
                            <button
                                type="button"
                                onclick={() => setSessionThinkingLevel(level)}
                                aria-pressed={active}
                                class="rounded-(--radius-sm) border px-2 py-2 text-xs transition-colors {active
                                    ? 'font-black text-(--theme-accent-text-on-bg)'
                                    : 'text-(--theme-modal-text)/55 hover:text-(--theme-modal-text)'}"
                                style="border-color: {active
                                    ? 'var(--theme-accent-bg)'
                                    : 'var(--theme-divider-border)'}; background: {active
                                    ? 'var(--theme-accent-bg)'
                                    : 'transparent'};"
                            >
                                {THINKING_LABELS[level]}
                            </button>
                        {/each}
                    </div>
                </div>

                <div class="flex flex-col gap-2">
                    <div class="text-sm font-black tracking-tight">模型选择</div>
                    {#if profiles.length === 0}
                        <div class="bento-flat px-3 py-4 text-center text-xs text-(--theme-modal-text)/45">
                            暂无提供商配置，请到设置 → 配置文件添加
                        </div>
                    {:else}
                        <div class="flex flex-col gap-1.5">
                            {#each profiles as profile (profile.id)}
                                {@const isExpanded = !!expanded[profile.id]}
                                {@const isCurrentProvider = config.profileId === profile.id}
                                <div
                                    class="bento-flat overflow-hidden rounded-xl border"
                                    style="border-color: {isCurrentProvider
                                        ? 'var(--theme-accent-bg)'
                                        : 'var(--theme-divider-border)'};"
                                >
                                    <button
                                        type="button"
                                        onclick={() => toggleProvider(profile.id)}
                                        aria-expanded={isExpanded}
                                        class="flex w-full items-center gap-2 px-3 py-2 text-left transition-colors hover:bg-(--theme-modal-text)/5"
                                    >
                                        <Icon
                                            icon={isExpanded ? 'mdi:chevron-down' : 'mdi:chevron-right'}
                                            class="size-4 shrink-0 text-(--theme-modal-text)/45"
                                        />
                                        <span class="min-w-0 flex-1 truncate text-sm font-black">{profile.label}</span>
                                        <span class="shrink-0 text-xs text-(--theme-modal-text)/40">
                                            {profile.models.length} 个模型
                                        </span>
                                        {#if isCurrentProvider}
                                            <span
                                                class="shrink-0 rounded-(--radius-xs) bg-(--theme-accent-bg)/20 px-1.5 py-0.5 text-xs font-bold text-(--theme-accent-text)"
                                            >
                                                当前
                                            </span>
                                        {/if}
                                    </button>
                                    {#if isExpanded}
                                        <div
                                            class="flex flex-col gap-1 border-t p-1.5"
                                            style="border-color: var(--theme-divider-border);"
                                        >
                                            {#if profile.models.length === 0}
                                                <div class="px-2 py-1.5 text-xs text-(--theme-modal-text)/40">
                                                    未配置模型，请到设置 → 配置文件扫描模型列表或手动添加
                                                </div>
                                            {:else}
                                                {#each profile.models as model (model)}
                                                    {@const selected = isCurrentProvider && config.model === model}
                                                    <button
                                                        type="button"
                                                        onclick={() => pickModel(profile.id, model)}
                                                        aria-pressed={selected}
                                                        class="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-(--theme-modal-text)/5"
                                                    >
                                                        <Icon
                                                            icon={selected
                                                                ? 'mdi:radiobox-marked'
                                                                : 'mdi:radiobox-blank'}
                                                            class="size-3.5 shrink-0 {selected
                                                                ? 'text-(--theme-accent-text)'
                                                                : 'text-(--theme-modal-text)/25'}"
                                                        />
                                                        <span
                                                            class="min-w-0 flex-1 truncate text-xs {selected
                                                                ? 'font-black text-(--theme-accent-text)'
                                                                : 'text-(--theme-modal-text)/70'}"
                                                            title={model}
                                                        >
                                                            {model}
                                                        </span>
                                                    </button>
                                                {/each}
                                            {/if}
                                        </div>
                                    {/if}
                                </div>
                            {/each}
                        </div>
                    {/if}
                </div>
            </div>
        </Modal>
    </div>
{/if}
