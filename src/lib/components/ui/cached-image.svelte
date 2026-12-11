<script lang="ts">
    /**
     * @desc 远程图片：优先读 Cache Storage，命中时用 blob URL 秒开；未命中则下载一次并写缓存。
     *
     * 桌面启动器用空壳 Service Worker 接管 `/sw.js`（不注册 fetch handler），
     * `<img src>` 不会自动命中 Cache Storage，只有应用层接管才能复用缓存。
     */
    import { browser } from '$app/environment'
    import { imageBlobUrl } from '$lib/api/data-cache'
    import type { HTMLImgAttributes } from 'svelte/elements'

    interface Props extends HTMLImgAttributes {
        /** @desc 加载失败时的占位图地址（原 `use:fallbackIcon` 的替代） */
        fallback?: string
    }

    let { src = '', alt = '', fallback, ...rest }: Props = $props()
    let resolved = $state('')
    let failed = $state(false)

    $effect(() => {
        const target = src
        failed = false
        if (!target) {
            resolved = ''
            return
        }
        if (!browser || !target.startsWith('http')) {
            resolved = target
            return
        }
        let alive = true
        void imageBlobUrl(target).then((url) => {
            if (alive) resolved = url
        })
        return () => {
            alive = false
        }
    })
</script>

<img
    src={failed && fallback ? fallback : resolved || undefined}
    {alt}
    onerror={() => {
        if (fallback) failed = true
    }}
    {...rest}
/>
