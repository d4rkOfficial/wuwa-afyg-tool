import { browser } from '$app/environment'
import { fade, scale } from 'svelte/transition'

/** @desc 与 src/routes/layout.css 的 --motion-* 必须一致（check-motion.mjs 会断言两者相等） */
export const MOTION_MS = {
    press: 120,
    hover: 160,
    fast: 120,
    base: 180,
    modal: 220,
    slow: 260,
    tab: 320
} as const

const prefersReducedMotion = (): boolean =>
    browser && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

export const motionDuration = (ms: number): number => (prefersReducedMotion() ? 1 : ms)

export const slideParams = (ms: number) => ({ duration: motionDuration(ms) })

export function popOut(node: Element, { duration = motionDuration(130) } = {}) {
    const f = fade(node, { duration })
    const s = scale(node, { start: 0.94, duration })
    return {
        duration,
        css: (t: number, u: number) => `${f.css?.(t, u) ?? ''} ${s.css?.(t, u) ?? ''}`
    }
}

/** @desc 换页：新页面从左侧开门进入 */
export function doorIn(node: Element, { duration = motionDuration(320) } = {}) {
    return {
        duration,
        css: (t: number) => {
            const eased = 1 - (1 - t) ** 3
            if (t >= 1) return 'opacity:1; transform:none;'
            return `opacity:${(0.2 + eased * 0.8).toFixed(3)}; transform: perspective(1400px) rotateY(${(
                -86 *
                (1 - eased)
            ).toFixed(2)}deg) translateX(${(-3 * (1 - eased)).toFixed(2)}%);`
        }
    }
}

/** @desc 换页：旧页面向右侧关门退出 */
export function doorOut(node: Element, { duration = motionDuration(280) } = {}) {
    return {
        duration,
        css: (t: number) => {
            const eased = t * t
            if (t >= 1) return 'opacity:0; transform:none;'
            return `opacity:${(1 - eased * 0.8).toFixed(3)}; transform: perspective(1400px) rotateY(${(
                86 * eased
            ).toFixed(2)}deg) translateX(${(3 * eased).toFixed(2)}%);`
        }
    }
}
