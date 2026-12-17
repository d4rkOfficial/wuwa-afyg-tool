<script lang="ts">
    /**
     * @desc fast-calc 自绘下拉菜单：不使用原生 select，菜单相对视口固定定位并在打开时校正到屏幕内，
     * 支持点击外部与 Esc 关闭。样式沿用页面 CSS 变量，不使用 Tailwind。
     */
    import { tick } from 'svelte'
    import type { ComponentsProps } from '$lib/types'

    interface Option {
        value: string
        label: string
    }

    interface Props extends ComponentsProps {
        value: string
        options: readonly Option[]
        ariaLabel?: string
        placeholder?: string
        disabled?: boolean
        onchange: (value: string) => void
    }

    let {
        value,
        options,
        ariaLabel = '',
        placeholder = '',
        disabled = false,
        onchange,
        class: className,
        style: styleProp
    }: Props = $props()

    let open = $state(false)
    let triggerEl = $state<HTMLButtonElement | undefined>()
    let menuEl = $state<HTMLDivElement | undefined>()
    let menuStyle = $state('')

    const selectedLabel = $derived(options.find((option) => option.value === value)?.label ?? placeholder)

    const placeMenu = () => {
        if (!triggerEl) return
        const rect = triggerEl.getBoundingClientRect()
        const viewportWidth = window.innerWidth
        const viewportHeight = window.innerHeight
        const width = Math.min(Math.max(rect.width, 168), Math.max(120, viewportWidth - 16))
        const left = Math.max(8, Math.min(rect.left, viewportWidth - width - 8))
        let top = rect.bottom + 4
        const menuHeight = menuEl?.offsetHeight || Math.min(options.length * 36 + 10, 248)
        if (top + menuHeight > viewportHeight - 8) top = Math.max(8, rect.top - menuHeight - 4)
        menuStyle = 'left:' + left + 'px;top:' + top + 'px;width:' + width + 'px;'
    }

    const toggleMenu = async () => {
        if (disabled) return
        open = !open
        if (open) {
            await tick()
            placeMenu()
        }
    }

    const pick = (next: string) => {
        open = false
        onchange(next)
        triggerEl?.focus()
    }

    $effect(() => {
        if (!open) return
        void tick().then(placeMenu)
        const onPointerDown = (event: PointerEvent) => {
            const target = event.target
            if (!(target instanceof Node)) return
            if (triggerEl?.contains(target) || menuEl?.contains(target)) return
            open = false
        }
        const onKeydown = (event: KeyboardEvent) => {
            if (event.key !== 'Escape') return
            event.preventDefault()
            open = false
            triggerEl?.focus()
        }
        const onViewportChange = () => placeMenu()
        window.addEventListener('pointerdown', onPointerDown)
        window.addEventListener('keydown', onKeydown)
        window.addEventListener('resize', onViewportChange)
        window.addEventListener('scroll', onViewportChange, true)
        return () => {
            window.removeEventListener('pointerdown', onPointerDown)
            window.removeEventListener('keydown', onKeydown)
            window.removeEventListener('resize', onViewportChange)
            window.removeEventListener('scroll', onViewportChange, true)
        }
    })
</script>

<div class="fc-select {className || ''}" style={styleProp || ''}>
    <button
        bind:this={triggerEl}
        type="button"
        class="fc-select-trigger"
        aria-label={ariaLabel || selectedLabel || '选择'}
        aria-haspopup="listbox"
        aria-expanded={open}
        {disabled}
        onclick={toggleMenu}
    >
        <span class="fc-select-value">{selectedLabel || '未设置'}</span>
        <span class="fc-select-arrow" aria-hidden="true"></span>
    </button>
    {#if open}
        <div
            bind:this={menuEl}
            class="fc-select-menu fc-scrollbar"
            role="listbox"
            aria-label={ariaLabel || '选项'}
            style={menuStyle}
        >
            {#each options as option (option.value)}
                <button
                    type="button"
                    role="option"
                    aria-selected={option.value === value}
                    class="fc-select-option"
                    onclick={() => pick(option.value)}
                >
                    {option.label}
                </button>
            {/each}
        </div>
    {/if}
</div>
