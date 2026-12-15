<script lang="ts">
    import { getConfig, updateEnemy, updateResistance } from '$lib/project/config.store.svelte'
    import { enemyDefenseForLevel, RESISTANCE_KEYS } from '$lib/project/config.consts'
    import { getElementIcons } from '$lib/api/data-cache'
    import Icon from '@iconify/svelte'
    import { mergeClass } from '$lib/utils/component-style'

    let config = $derived(getConfig())

    // 元素图标（static/icons/element/*.webp；物理无图标 → 首字徽章占位）
    let elementIcons = $state<Record<string, string>>({})

    $effect(() => {
        getElementIcons().then((v) => (elementIcons = v))
    })

    // 旧工程可能没有 defenseLevel 字段，兜底为 2（1 倍）
    let defenseLevel = $derived(config.enemy.defenseLevel ?? 2)

    function computeDefense(lv: number, defLv = defenseLevel): number {
        return enemyDefenseForLevel(lv, defLv)
    }

    function handleTypeChange(type: 'BOSS' | '精英怪' | '小怪') {
        updateEnemy('type', type)
        updateEnemy('defense', computeDefense(config.enemy.level))
        updateEnemy('defenseLocked', false)
    }

    const LEVEL_PRESETS = [70, 80, 90, 100, 110, 120]
    /** @desc 防御等级 1..6，对应公式 max(defenseLevel - 1, 0) 倍 */
    const DEFENSE_LEVELS = [1, 2, 3, 4, 5, 6]

    function handleLevelChange(lv: number) {
        const clamped = Math.min(150, Math.max(0, lv))
        updateEnemy('level', clamped)
        if (!config.enemy.defenseLocked) {
            updateEnemy('defense', computeDefense(clamped))
        }
    }

    function handleDefenseLevelChange(defLv: number) {
        updateEnemy('defenseLevel', defLv)
        if (!config.enemy.defenseLocked) {
            updateEnemy('defense', computeDefense(config.enemy.level, defLv))
        }
    }

    function elementColor(el: string): string {
        return `var(--theme-element-${el})`
    }

    const TYPE_OPTIONS = [
        { value: 'BOSS', icon: 'mdi:skull' },
        { value: '精英怪', icon: 'mdi:sword' },
        { value: '小怪', icon: 'mdi:bug' }
    ] as const

    const STEP = 5

    // 全抗预设：一键把 7 元素抗性设为同一值；自定义为派生状态（不相等时自动高亮）
    const RESISTANCE_PRESETS = [10, 20, 40] as const

    let sortedResistanceKeys = $derived(
        [...RESISTANCE_KEYS].sort((a, b) => {
            if (a === '物理') return 1
            if (b === '物理') return -1
            return 0
        })
    )

    const activeResistPreset = $derived(
        RESISTANCE_PRESETS.find((p) => sortedResistanceKeys.every((el) => config.enemy.resistances[el] === p)) ?? null
    )

    function applyResistancePreset(p: number) {
        for (const el of RESISTANCE_KEYS) updateResistance(el, p)
    }
</script>

<div class="grid gap-3">
    <section class="bento p-4" style="--i: 0">
        <div class="grid gap-3 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
            <div class="grid grid-cols-3 gap-2">
                {#each TYPE_OPTIONS as item (item.value)}
                    <button
                        type="button"
                        data-press=""
                        onclick={() => handleTypeChange(item.value)}
                        aria-label={item.value}
                        class={mergeClass([
                            'bento-flat flex aspect-square flex-col items-center justify-center gap-1.5 rounded-xl p-2 text-xs font-black transition-colors',
                            config.enemy.type === item.value
                                ? 'border-(--theme-accent-bg) bg-[color-mix(in_srgb,var(--theme-accent-bg)_12%,transparent)] text-(--theme-accent-text)'
                                : 'text-(--theme-card-text)/55 hover:border-(--theme-accent-bg) hover:text-(--theme-card-text)'
                        ])}
                    >
                        <Icon icon={item.icon} class="size-6 shrink-0" />
                        <span class="one-line w-full text-center">{item.value}</span>
                    </button>
                {/each}
            </div>

            <div class="grid gap-2">
                <div class="bento-flat flex flex-wrap items-center gap-2 rounded-xl p-2.5">
                    <span
                        class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-(--theme-input-bg) text-(--theme-accent-text)"
                    >
                        <Icon icon="mdi:speedometer" class="size-5" />
                    </span>
                    <input
                        type="number"
                        value={config.enemy.level}
                        min="0"
                        max="150"
                        aria-label="等级"
                        oninput={(e) => handleLevelChange(parseInt((e.target as HTMLInputElement).value) || 0)}
                        disabled={config.enemy.defenseLocked}
                        class="w-16 bg-transparent text-xl font-black tabular-nums text-(--theme-card-text) outline-none disabled:opacity-50"
                    />
                    <div class="ml-auto flex flex-wrap justify-end gap-1">
                        {#each LEVEL_PRESETS as lv (lv)}
                            <button
                                type="button"
                                data-press=""
                                onclick={() => handleLevelChange(lv)}
                                disabled={config.enemy.defenseLocked}
                                class={mergeClass([
                                    'h-8 min-w-9 rounded-lg border px-1.5 text-xs font-black tabular-nums transition-colors disabled:cursor-not-allowed disabled:opacity-30',
                                    config.enemy.level === lv
                                        ? 'border-(--theme-accent-bg) bg-[color-mix(in_srgb,var(--theme-accent-bg)_12%,transparent)] text-(--theme-accent-text)'
                                        : 'border-(--theme-card-border) bg-(--theme-input-bg) text-(--theme-card-text)/50 hover:border-(--theme-accent-bg) hover:text-(--theme-card-text)'
                                ])}>{lv}</button
                            >
                        {/each}
                    </div>
                </div>

                <div class="bento-flat flex items-center gap-2 rounded-xl p-2.5">
                    <span
                        class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-(--theme-input-bg) text-(--theme-accent-text)"
                    >
                        <Icon icon="mdi:shield-check-outline" class="size-5" />
                    </span>
                    <input
                        type="number"
                        value={config.enemy.defense}
                        min="0"
                        max="10000"
                        aria-label="防御"
                        oninput={(e) => {
                            updateEnemy(
                                'defense',
                                Math.min(10000, Math.max(0, parseInt((e.target as HTMLInputElement).value) || 0))
                            )
                            updateEnemy('defenseLocked', true)
                        }}
                        disabled={config.enemy.defenseLocked}
                        class="w-24 bg-transparent text-xl font-black tabular-nums text-(--theme-card-text) outline-none disabled:opacity-50"
                    />
                    <div class="ml-auto flex flex-wrap items-center justify-end gap-1">
                        {#each DEFENSE_LEVELS as dl (dl)}
                            <button
                                type="button"
                                data-press=""
                                onclick={() => handleDefenseLevelChange(dl)}
                                disabled={config.enemy.defenseLocked}
                                title="防御等级 L{dl}"
                                class={mergeClass([
                                    'h-8 min-w-9 rounded-lg border px-1.5 text-xs font-black tabular-nums transition-colors disabled:cursor-not-allowed disabled:opacity-30',
                                    defenseLevel === dl
                                        ? 'border-(--theme-accent-bg) bg-[color-mix(in_srgb,var(--theme-accent-bg)_12%,transparent)] text-(--theme-accent-text)'
                                        : 'border-(--theme-card-border) bg-(--theme-input-bg) text-(--theme-card-text)/50 hover:border-(--theme-accent-bg) hover:text-(--theme-card-text)'
                                ])}>L{dl}</button
                            >
                        {/each}
                        {#if config.enemy.defenseLocked}
                            <Icon icon="mdi:lock-outline" class="ml-0.5 size-4 shrink-0 text-(--theme-card-text)/30" />
                        {/if}
                    </div>
                </div>
            </div>
        </div>
    </section>

    <section class="bento p-4" style="--i: 1">
        <div class="mb-3 flex flex-wrap items-center gap-2">
            <span
                class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-(--theme-input-bg) text-(--theme-accent-text)"
            >
                <Icon icon="mdi:shield-alert-outline" class="size-5" />
            </span>
            <div class="ml-auto flex flex-wrap items-center gap-1 rounded-xl bg-(--theme-input-bg) p-1">
                {#each RESISTANCE_PRESETS as p (p)}
                    <button
                        type="button"
                        data-press=""
                        onclick={() => applyResistancePreset(p)}
                        aria-label="{p}% 全抗"
                        class={mergeClass([
                            'rounded-lg border px-2.5 py-1 text-xs font-black tabular-nums transition-colors',
                            activeResistPreset === p
                                ? 'border-(--theme-accent-bg) bg-[color-mix(in_srgb,var(--theme-accent-bg)_12%,transparent)] text-(--theme-accent-text)'
                                : 'border-transparent text-(--theme-card-text)/50 hover:border-(--theme-card-border) hover:text-(--theme-card-text)'
                        ])}
                    >
                        {p}%
                    </button>
                {/each}
            </div>
        </div>

        <div class="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
            {#each sortedResistanceKeys as el (el)}
                {@const val = config.enemy.resistances[el]}
                {@const color = elementColor(el)}
                <div
                    class="relative overflow-hidden rounded-xl border p-3 transition-colors"
                    style="--card-color: {color}; background: linear-gradient(135deg, color-mix(in srgb, {color} 14%, transparent) 0%, transparent 65%), radial-gradient(ellipse at 85% 8%, color-mix(in srgb, {color} 12%, transparent) 0%, transparent 55%); border-color: color-mix(in srgb, {color} 18%, transparent);"
                >
                    <div class="relative z-1 flex items-center gap-2">
                        <span
                            class="flex size-8 shrink-0 items-center justify-center rounded-lg text-xs font-black"
                            style="background: color-mix(in srgb, {color} 12%, transparent); color: {color};"
                        >
                            {#if elementIcons[el]}
                                <img src={elementIcons[el]} alt="" draggable="false" class="size-5 object-contain" />
                            {:else}
                                <span>{el.charAt(0)}</span>
                            {/if}
                        </span>
                        <span class="one-line min-w-0 flex-1 text-sm font-black" style="color: {color};">{el}</span>
                    </div>

                    <div class="relative z-1 mt-2.5 flex items-center gap-1.5">
                        <div
                            class="flex min-w-0 flex-1 items-center rounded-lg border border-(--theme-card-border) bg-(--theme-input-bg) px-2.5 py-1.5 transition-colors focus-within:border-(--card-color)"
                        >
                            <input
                                type="number"
                                value={val}
                                min="-100"
                                max="100"
                                aria-label="{el} 抗性"
                                oninput={(e) =>
                                    updateResistance(
                                        el,
                                        Math.min(
                                            100,
                                            Math.max(-100, parseInt((e.target as HTMLInputElement).value) || 0)
                                        )
                                    )}
                                class="w-full min-w-0 bg-transparent text-2xl font-black text-left tabular-nums outline-none"
                                style="color: {color};"
                            />
                            <span class="shrink-0 pl-1 text-sm text-(--theme-card-text)/30">%</span>
                        </div>
                        <div class="flex shrink-0 items-center gap-1">
                            <button
                                type="button"
                                data-press=""
                                onclick={() => updateResistance(el, Math.min(100, val + STEP))}
                                aria-label="增加抗性"
                                class="flex size-7 items-center justify-center rounded-lg border border-(--theme-card-border) bg-(--theme-input-bg) text-(--theme-card-text)/40 transition-colors hover:text-(--theme-card-text)"
                            >
                                <Icon icon="mdi:plus" class="size-4" />
                            </button>
                            <button
                                type="button"
                                data-press=""
                                onclick={() => updateResistance(el, Math.max(-100, val - STEP))}
                                aria-label="降低抗性"
                                class="flex size-7 items-center justify-center rounded-lg border border-(--theme-card-border) bg-(--theme-input-bg) text-(--theme-card-text)/40 transition-colors hover:text-(--theme-card-text)"
                            >
                                <Icon icon="mdi:minus" class="size-4" />
                            </button>
                        </div>
                    </div>
                </div>
            {/each}
        </div>
    </section>

    <section class="bento p-4" style="--i: 2">
        <div class="flex flex-wrap items-center gap-3">
            <span
                class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-(--theme-input-bg) text-(--theme-accent-text)"
            >
                <Icon icon="mdi:shield-alert-outline" class="size-5" />
            </span>
            <div class="flex items-baseline gap-1">
                <input
                    type="number"
                    value={config.enemy.dmgReduction}
                    min="0"
                    max="100"
                    aria-label="免伤率"
                    oninput={(e) =>
                        updateEnemy(
                            'dmgReduction',
                            Math.min(100, Math.max(0, parseInt((e.target as HTMLInputElement).value) || 0))
                        )}
                    class="w-24 bg-transparent text-right text-3xl font-black tabular-nums text-(--theme-card-text) outline-none"
                />
                <span class="text-lg font-black text-(--theme-card-text)/35">%</span>
            </div>
            <div class="ml-auto flex items-center gap-1.5">
                <button
                    type="button"
                    data-press=""
                    onclick={() =>
                        updateEnemy('dmgReduction', Math.min(100, Math.max(0, config.enemy.dmgReduction - STEP)))}
                    aria-label="降低免伤率"
                    class="flex size-9 items-center justify-center rounded-xl border border-(--theme-card-border) bg-(--theme-input-bg) text-(--theme-card-text)/40 transition-colors hover:text-(--theme-card-text)"
                >
                    <Icon icon="mdi:minus" class="size-4" />
                </button>
                <button
                    type="button"
                    data-press=""
                    onclick={() =>
                        updateEnemy('dmgReduction', Math.min(100, Math.max(0, config.enemy.dmgReduction + STEP)))}
                    aria-label="增加免伤率"
                    class="flex size-9 items-center justify-center rounded-xl border border-(--theme-card-border) bg-(--theme-input-bg) text-(--theme-card-text)/40 transition-colors hover:text-(--theme-card-text)"
                >
                    <Icon icon="mdi:plus" class="size-4" />
                </button>
            </div>
        </div>
    </section>
</div>
