<script lang="ts">
    import Icon from '@iconify/svelte'
    import Button from '$lib/components/ui/button.svelte'
    import {
        BG_MASK_MAX,
        BG_MASK_MIN,
        PALETTE_COLUMNS,
        PALETTE_ROWS,
        bgMaskCss,
        buildThemePalette,
        getAccent,
        getActiveId,
        getBackground,
        paletteFill,
        paletteOnFill,
        resetBackground,
        setAccent,
        setActiveTheme,
        setBackgroundImage,
        setBackgroundSource,
        setBgImageEffect,
        watercolorDataUrl
    } from '$lib/theme'
    import { addToast } from '$lib/data/toast.svelte'
    import type { ComponentsProps } from '$lib/types'
    import { mergeClass } from '$lib/utils/component-style'

    interface Props extends ComponentsProps {}
    let { class: className, style: styleProp }: Props = $props()

    let mode = $derived(getActiveId() === 'light' ? ('light' as const) : ('dark' as const))
    let accent = $derived(getAccent())
    let background = $derived(getBackground(mode))
    let palette = $derived(buildThemePalette(accent.column, accent.row, mode))
    let previewImage = $derived(
        background.source === 'custom' && background.image
            ? background.image
            : background.source === 'default'
              ? watercolorDataUrl({ mode, palette })
              : ''
    )
    let fileInput: HTMLInputElement | undefined = $state()
    let urlDraft = $state('')

    const pickMode = (value: string) => {
        const next = value === 'light' ? 'light' : 'dark'
        if (next !== mode) void setActiveTheme(next)
    }

    const pickAccent = (column: (typeof PALETTE_COLUMNS)[number], row: (typeof PALETTE_ROWS)[number]) => {
        void setAccent({ column, row })
    }

    const compressImage = (file: File): Promise<string> => {
        const maxEdge = 2200
        return new Promise((resolve, reject) => {
            const reader = new FileReader()
            reader.onload = () => {
                const dataUrl = String(reader.result)
                const img = new Image()
                img.onload = () => {
                    const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth, img.naturalHeight))
                    if (scale >= 1 && dataUrl.length < 1_200_000) {
                        resolve(dataUrl)
                        return
                    }
                    const canvas = document.createElement('canvas')
                    canvas.width = Math.round(img.naturalWidth * scale)
                    canvas.height = Math.round(img.naturalHeight * scale)
                    const ctx = canvas.getContext('2d')
                    if (!ctx) {
                        resolve(dataUrl)
                        return
                    }
                    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
                    let out = canvas.toDataURL('image/webp', 0.86)
                    if (!out.startsWith('data:image/webp')) out = canvas.toDataURL('image/jpeg', 0.86)
                    resolve(out.length < dataUrl.length ? out : dataUrl)
                }
                img.onerror = () => reject(new Error('图片解码失败'))
                img.src = dataUrl
            }
            reader.onerror = () => reject(reader.error)
            reader.readAsDataURL(file)
        })
    }

    const handleFile = async (event: Event) => {
        const file = (event.target as HTMLInputElement).files?.[0]
        if (!file) return
        try {
            const image = await compressImage(file)
            await setBackgroundImage(image, mode)
            addToast('背景已更新', 'success')
        } catch {
            addToast('背景图片读取失败', 'error')
        } finally {
            if (fileInput) fileInput.value = ''
        }
    }

    const applyUrl = async () => {
        const url = urlDraft.trim()
        if (!url) return
        await setBackgroundImage(url, mode)
        urlDraft = ''
        addToast('背景已更新', 'success')
    }

    const setSource = async (source: 'default' | 'none') => {
        await setBackgroundSource(source, mode)
    }

    const restoreDefault = async () => {
        await resetBackground(mode)
        addToast('已恢复水彩背景', 'info')
    }

    const updateBlur = (value: number) => void setBgImageEffect({ blur: value }, mode)
    const updateMask = (value: number) => void setBgImageEffect({ mask: value }, mode)
</script>

<div
    class={mergeClass(['grid gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(340px,0.65fr)]', className])}
    style={styleProp}
>
    <section class="bento p-5" style="--i: 0">
        <div class="mb-4 flex items-center justify-between gap-3">
            <span class="flex size-10 items-center justify-center rounded-full bg-(--theme-card-bg)">
                <Icon icon="mdi:palette-outline" class="size-5 text-(--theme-accent-text)" />
            </span>
            <div class="flex rounded-full border border-(--theme-card-border) bg-(--theme-input-bg) p-1">
                {#each [{ value: 'dark', icon: 'mdi:weather-night', label: '深色' }, { value: 'light', icon: 'mdi:white-balance-sunny', label: '浅色' }] as item (item.value)}
                    <button
                        type="button"
                        onclick={() => pickMode(item.value)}
                        class="flex size-9 items-center justify-center rounded-full transition-colors"
                        style={mode === item.value
                            ? 'background: var(--theme-accent-bg); color: var(--theme-accent-text-on-bg);'
                            : 'color: var(--theme-card-text); opacity: 0.62;'}
                        aria-label={item.label}
                        title={item.label}
                    >
                        <Icon icon={item.icon} class="size-5" />
                    </button>
                {/each}
            </div>
        </div>

        <div class="space-y-2">
            {#each PALETTE_ROWS as row, rowIndex (row)}
                <div
                    class="grid grid-cols-8 gap-2"
                    style="--i: {rowIndex + 1}"
                    role="radiogroup"
                    aria-label="配色行 {rowIndex + 1}"
                >
                    {#each PALETTE_COLUMNS as column, columnIndex (column)}
                        {@const selected = accent.column === column && accent.row === row}
                        {@const fill = paletteFill(column, row, mode)}
                        {@const ink = paletteOnFill(column, row, mode)}
                        <button
                            type="button"
                            role="radio"
                            aria-checked={selected}
                            aria-label="{column} {row}"
                            title="{column} · {row}"
                            onclick={() => pickAccent(column, row)}
                            class={mergeClass([
                                'relative h-14 rounded-lg border transition-transform duration-200 hover:scale-[1.04] active:scale-95',
                                columnIndex === 7 ? 'ml-2' : ''
                            ])}
                            style="background: {fill}; color: {ink}; border-color: {selected
                                ? 'var(--theme-accent-text)'
                                : 'transparent'}; box-shadow: {selected
                                ? '0 0 0 2px var(--theme-accent-text), 0 10px 28px -16px var(--theme-accent-text)'
                                : 'none'};"
                        >
                            {#if selected}
                                <Icon icon="mdi:check" class="absolute right-2 top-2 size-4" />
                            {/if}
                        </button>
                    {/each}
                </div>
            {/each}
        </div>
    </section>

    <section class="bento flex flex-col gap-4 p-5" style="--i: 1">
        <div class="relative h-44 overflow-hidden rounded-xl border border-(--theme-card-border)">
            {#if previewImage}
                <div
                    class="absolute inset-0 scale-105"
                    style="background-image: url('{previewImage}'); background-position: center; background-size: cover; filter: blur({background.blur}px);"
                ></div>
                <div class="absolute inset-0" style="background: {bgMaskCss(background.mask)};"></div>
            {:else}
                <div class="absolute inset-0 bg-(--theme-layout-bg)"></div>
            {/if}
            <div class="absolute bottom-3 left-3 flex gap-2">
                <button
                    type="button"
                    class="glass flex size-10 items-center justify-center rounded-full text-(--theme-card-text)"
                    onclick={() => fileInput?.click()}
                    aria-label="选择本地图片"
                    title="选择本地图片"
                >
                    <Icon icon="mdi:image-plus" class="size-5" />
                </button>
                <button
                    type="button"
                    class="glass flex size-10 items-center justify-center rounded-full text-(--theme-card-text)"
                    onclick={restoreDefault}
                    aria-label="恢复默认水彩"
                    title="恢复默认水彩"
                >
                    <Icon icon="mdi:palette-swatch" class="size-5" />
                </button>
                <button
                    type="button"
                    class="glass flex size-10 items-center justify-center rounded-full text-(--theme-card-text)"
                    onclick={() => setSource('none')}
                    aria-label="无背景"
                    title="无背景"
                >
                    <Icon icon="mdi:image-off-outline" class="size-5" />
                </button>
            </div>
        </div>

        <input
            type="text"
            value={urlDraft}
            oninput={(e) => (urlDraft = (e.target as HTMLInputElement).value)}
            onkeydown={(e) => e.key === 'Enter' && applyUrl()}
            placeholder="粘贴图片地址"
            class="h-11 w-full rounded-xl border border-(--theme-card-border) bg-(--theme-input-bg) px-3 text-sm text-(--theme-card-text) outline-none placeholder:text-(--theme-card-text)/35"
            aria-label="背景图地址"
        />

        <div class="flex items-center gap-3">
            <Button
                variant="text"
                size="none"
                bare
                onclick={applyUrl}
                disabled={!urlDraft.trim()}
                keepDisabled
                class="h-10 flex-1 justify-center rounded-xl bg-(--theme-accent-bg) text-sm text-(--theme-accent-text-on-bg)"
            >
                <Icon icon="mdi:link-variant" class="size-4" />
                <span class="one-line">载入</span>
            </Button>
            <Button
                variant="text"
                size="none"
                bare
                onclick={() => setSource('default')}
                class="h-10 flex-1 justify-center rounded-xl border border-(--theme-card-border) text-sm text-(--theme-card-text)"
            >
                <Icon icon="mdi:palette-swatch" class="size-4" />
                <span class="one-line">默认</span>
            </Button>
        </div>

        <div class="grid gap-3">
            <label class="flex items-center gap-3 text-sm text-(--theme-card-text)">
                <Icon icon="mdi:blur" class="size-5 shrink-0 text-(--theme-accent-text)" />
                <input
                    type="range"
                    min="0"
                    max="32"
                    step="1"
                    value={background.blur}
                    oninput={(e) => updateBlur(Number((e.target as HTMLInputElement).value))}
                    class="h-2 flex-1 cursor-pointer appearance-none rounded-full bg-(--theme-card-text)/12 accent-(--theme-accent-bg)"
                    aria-label="背景模糊"
                />
                <span class="w-10 shrink-0 text-right text-sm tabular-nums">{background.blur}px</span>
            </label>
            <label class="flex items-center gap-3 text-sm text-(--theme-card-text)">
                <Icon icon="mdi:brightness-6" class="size-5 shrink-0 text-(--theme-accent-text)" />
                <input
                    type="range"
                    min={BG_MASK_MIN}
                    max={BG_MASK_MAX}
                    step="1"
                    value={background.mask}
                    oninput={(e) => updateMask(Number((e.target as HTMLInputElement).value))}
                    class="h-2 flex-1 cursor-pointer appearance-none rounded-full bg-(--theme-card-text)/12 accent-(--theme-accent-bg)"
                    aria-label="背景遮罩"
                />
                <span class="w-10 shrink-0 text-right text-sm tabular-nums">{background.mask}</span>
            </label>
        </div>

        <input type="file" accept="image/*" bind:this={fileInput} onchange={handleFile} class="hidden" />
    </section>
</div>
