import tailwindcss from '@tailwindcss/vite'
import { sveltekit } from '@sveltejs/kit/vite'
import { SvelteKitPWA } from '@vite-pwa/sveltekit'
import { defineConfig } from 'vite'

// 工坊返回的图标/立绘 CDN 源（工坊上游的图片资产域名）。
const DATA_CDN_ORIGIN = 'https://static.nanoka.cc'
const dataCdnPattern = new RegExp('^' + DATA_CDN_ORIGIN.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))

/**
 * @desc `STANDALONE=1`：打「无服务端独立静态包」（zip 分发，见 scripts/build-standalone.mjs）。
 * 编译期常量 `__OFFLINE_BUILD__` 让库街区 / AI 转发等必须服务端的能力给出明确提示；
 * 游戏数据仍直接请求默认工坊。正常构建里这些分支会被整段删掉。
 */
const offlineBuild = process.env.STANDALONE === '1'

export default defineConfig({
    define: { __OFFLINE_BUILD__: JSON.stringify(offlineBuild) },
    plugins: [
        tailwindcss(),
        sveltekit(),
        SvelteKitPWA({
            registerType: 'autoUpdate',
            devOptions: { enabled: true },
            manifest: {
                name: '椰果工具箱',
                short_name: '椰果',
                description: '鸣潮社区公益工具',
                // 与 app.html 的开屏同口径：纯黑 / 纯白，只跟主题不跟配色。
                // 注：manifest 只能存单值，装到桌面的系统开屏无法按系统深浅色二选一，故取深色档。
                theme_color: '#000000',
                background_color: '#000000',
                display: 'standalone',
                scope: '/',
                start_url: '/',
                icons: [
                    { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' },
                    { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png' },
                    { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
                ]
            },
            workbox: {
                globPatterns: ['**/*.{js,css,html,svg,png,woff2,webp}'],
                maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
                // 不要把所有导航都回退到 "/"：旧 SW 会把 /fast-calc 导航
                // 直接替换成首页缓存，导致新路由第一次进不去。
                navigateFallback: null,
                runtimeCaching: [
                    {
                        urlPattern: /\/api\/(game|buff-sets|substat-sets)(\/|$)/,
                        handler: 'NetworkFirst',
                        options: {
                            cacheName: 'api-cache',
                            expiration: { maxEntries: 200, maxAgeSeconds: 30 * 24 * 60 * 60 }
                        }
                    },
                    {
                        urlPattern: dataCdnPattern,
                        handler: 'StaleWhileRevalidate',
                        options: {
                            cacheName: 'data-cdn',
                            expiration: { maxEntries: 2000, maxAgeSeconds: 365 * 24 * 60 * 60 },
                            cacheableResponse: { statuses: [0, 200] }
                        }
                    }
                ]
            }
        })
    ]
})
