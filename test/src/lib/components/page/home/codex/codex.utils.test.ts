// ── 图鉴纠错深链单测 ─────────────────────────────────────────────────────
// 覆盖：实体 / Buff 两条纠错路径的页面归属、entity/name 参数编码。不依赖网络。

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { codexCorrectionPath } from '$lib/components/page/home/codex/codex.utils'

const parse = (path: string) => new URL(path, 'https://example.com')

describe('codexCorrectionPath', () => {
    it('实体纠错跳实体 info 编辑页，带类型与名字', () => {
        const url = parse(codexCorrectionPath('entity', 'character', '今汐'))
        assert.equal(url.pathname, '/edit/entity-infos')
        assert.equal(url.searchParams.get('entity'), 'character')
        assert.equal(url.searchParams.get('name'), '今汐')
    })

    it('Buff 纠错跳 Buff 集编辑页', () => {
        const url = parse(codexCorrectionPath('buff', 'weapon', '千古洄流'))
        assert.equal(url.pathname, '/edit/buff-sets')
        assert.equal(url.searchParams.get('entity'), 'weapon')
        assert.equal(url.searchParams.get('name'), '千古洄流')
    })

    it('echo-set 类型原样透传，编辑页负责展开各件数', () => {
        const url = parse(codexCorrectionPath('buff', 'echo-set', '轻云出月'))
        assert.equal(url.pathname, '/edit/buff-sets')
        assert.equal(url.searchParams.get('entity'), 'echo-set')
        assert.equal(url.searchParams.get('name'), '轻云出月')
    })

    it('名字里的 & 与 ? 会被安全编码，不破坏 query 结构', () => {
        const url = parse(codexCorrectionPath('entity', 'echo', 'A&B?C'))
        assert.equal(url.searchParams.get('entity'), 'echo')
        assert.equal(url.searchParams.get('name'), 'A&B?C')
        assert.equal(url.searchParams.size, 2)
    })
})
