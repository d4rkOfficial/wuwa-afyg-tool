// 偏谐响应（震谐 / 骇破 / 恒谐）倍率回归：进工程首帧建设伤害条目时，技能缓存（排轴页异步预热）
// 往往还是空的，倍率会算成 0 —— 而且条目只在 init 时建一次，不补一次重建就会整场会话停在 0。
//
// 这里用「冷缓存 init → 等缓存补齐 → 再读条目」复现原路径：修复前第二条断言拿到的是 0。
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { init as initTimeline } from '$lib/project/timeline.store.svelte'
import { init as initCalculation, getAllDamageEntries } from '$lib/project/calculation.store.svelte'
import type { CharSlot } from '$lib/types/project'
import type { TimelineData } from '$lib/calc/timeline.types'
import type { CharacterInfo } from '$lib/api/types'
import { getCharElementMap, setCharElements } from '$lib/data/char-elements.svelte'

/**
 * @desc 每个响应类型先用 `setCharElements` 预置元素：元素齐全时 `init` 不会走
 * 「元素图补齐后重建条目」那条路，才能复现「技能缓存冷 → 倍率 0 且永不重建」的路径。
 *
 * 上游角色详情里响应落在「共鸣回路」技能组，行名形如 `震谐响应·粒子射流伤害`。
 * 恒谐响应的真实样本是 4.0 安娜的 `恒谐响应·裁妄作蕊伤害`（362.81%），这里用琳奈承载同一行名，
 * 避免用例依赖 4.0 角色名录。
 */
const CASES = [
    {
        response: '震谐响应',
        formula: 'tuneBreak',
        responder: '莫宁',
        element: '热熔',
        hitName: '震谐响应·粒子射流伤害',
        ratio: '298.22%',
        value: 298.22
    },
    {
        response: '骇破响应',
        formula: 'tuneBreak',
        responder: '爱弥斯',
        element: '热熔',
        hitName: '骇破响应·终结伤害',
        ratio: '320.50%',
        value: 320.5
    },
    {
        response: '恒谐响应',
        // 4.0：恒谐无视防御，使用独立公式（与 tune 同源，链上无防御区）
        formula: 'constantTune',
        responder: '琳奈',
        element: '衍射',
        hitName: '恒谐响应·裁妄作蕊伤害',
        ratio: '362.81%',
        value: 362.81
    }
] as const

const timelineOf = (tag: string, response: string, responder: string): TimelineData => ({
    refLines: [],
    opBlocks: [
        { id: `${tag}-op`, trackIndex: 0, pos: 120, key: '共鸣解放', desc: '', intro: false, switchback: false }
    ],
    damageBlocks: [
        {
            id: `${tag}-db`,
            trackIndex: 3,
            sourceType: 'op',
            sourceId: `${tag}-op`,
            skillHits: [],
            nonDirectEntries: [{ name: response, category: '响应', layers: 0, responders: [responder] }]
        }
    ]
})

const characterInfoOf = (hitName: string, ratio: string, element: string): CharacterInfo =>
    ({
        rarity: 5,
        element,
        weaponType: '音感仪',
        tags: [],
        lv90BaseStats: { hp: 1, atk: 1, def: 1, tuneBreakBoost: 10 },
        skills: [
            {
                name: '质能等价',
                type: '共鸣回路',
                desc: '',
                values: [[hitName, ratio, element]],
                damageTypes: [['其它类型伤害']]
            }
        ],
        statNodes: [],
        chains: []
    }) as unknown as CharacterInfo

describe('偏谐响应倍率：技能缓存补齐后要重建条目', () => {
    for (const [index, c] of CASES.entries()) {
        it(`${c.response}：进工程首帧建设条目（缓存冷）后，缓存补齐时倍率恢复为正确值`, async () => {
            const team = [{ character: c.responder }, {}, {}] as unknown as [CharSlot, CharSlot, CharSlot]
            const timeline = timelineOf(`resp-${index}`, c.response, c.responder)
            setCharElements({ [c.responder]: c.element })
            assert.equal(getCharElementMap()[c.responder], c.element, '元素已预置，避免用例走元素补齐路径')

            const originalFetch = globalThis.fetch
            globalThis.fetch = (async (input: RequestInfo | URL) => {
                const url = String(input)
                return {
                    ok: true,
                    status: 200,
                    json: async () =>
                        url.includes('/info/character/')
                            ? { info: characterInfoOf(c.hitName, c.ratio, c.element), recommendedWeapons: [] }
                            : {}
                }
            }) as typeof globalThis.fetch

            try {
                // 与真实启动序列同序：先排轴（异步预热角色/技能），再拉表建条目
                initTimeline(timeline, () => {}, team, false)
                initCalculation(team, timeline, null, false, () => {})

                // 等首帧建设 + 缓存补齐后的那次重建
                for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 5))

                const entry = getAllDamageEntries().find((e) => e.hitName === c.response)
                assert.ok(entry, '应建设出偏谐响应条目')
                assert.equal(entry!.formula, c.formula, '恒谐走独立公式，震谐/骇破仍与处决共用 tune')
                assert.equal(entry!.character, c.responder)
                assert.equal(entry!.ratioValue, c.value, '倍率取自技能表（修复前恒为 0）')
                assert.equal(entry!.damageElement, c.element, '元素取自技能表该行')
            } finally {
                globalThis.fetch = originalFetch
            }
        })
    }
})
