<script lang="ts">
    import { page } from '$app/stores'
    import { goto } from '$app/navigation'
    import Icon from '@iconify/svelte'
</script>

<div class="flex h-dvh items-center justify-center bg-(--theme-layout-bg) p-6 text-(--theme-layout-text)">
    <div class="bento flex max-w-lg flex-col items-center gap-6 p-10 text-center">
        <span class="text-6xl font-bold text-(--theme-accent-text)" style="--i: 0">{$page.status}</span>
        <p class="one-line text-base text-(--theme-layout-text)/60">
            {$page.error?.message ?? '页面不存在或发生错误'}
        </p>
        <button
            onclick={() => goto('/')}
            class="flex h-12 items-center gap-2 rounded-full bg-(--theme-accent-bg) px-6 text-base font-medium text-(--theme-accent-text-on-bg)"
        >
            <Icon icon="mdi:arrow-left" class="size-5" />
            <span class="one-line">返回首页</span>
        </button>
    </div>
</div>
