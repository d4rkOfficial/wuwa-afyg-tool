// ── 数据版本 ──────────────────────────────────────────────────────────────
// 版本只由默认工坊的 /api/game/version/available 决定，工具箱不直连上游。

import { browser } from '$app/environment'
import { gameFetch } from './client'
import { readStorage, writeStorage } from '$lib/utils/safe-storage'

const VERSION_KEY = 'wuwa-afyg:ww-version'
const FALLBACK_WW_VERSION = '3.5'

let _wwVersion = browser ? (readStorage(VERSION_KEY) ?? FALLBACK_WW_VERSION) : FALLBACK_WW_VERSION
let _versionPromise: Promise<void> | null = null

export function getWWVersion(): string {
    return _wwVersion
}

export function resetVersionPromise(): void {
    _versionPromise = null
}

interface VersionResponse {
    latest?: string
    available?: string[]
}

export async function ensureVersion(): Promise<void> {
    if (!_versionPromise) {
        _versionPromise = (async () => {
            try {
                const data = await gameFetch<VersionResponse>('/version/available')
                if (typeof data.latest === 'string' && data.latest) {
                    _wwVersion = data.latest
                    if (browser) writeStorage(VERSION_KEY, data.latest)
                }
            } catch {
                // keep fallback
            }
        })()
    }
    return _versionPromise
}

/** @desc 工坊提供的历史版本（设置/诊断用） */
export async function getAvailableVersions(): Promise<string[]> {
    try {
        const data = await gameFetch<VersionResponse>('/version/available')
        return data.available ?? []
    } catch {
        return []
    }
}
