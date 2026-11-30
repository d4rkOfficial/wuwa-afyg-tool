// ── nanoka 纯转换函数单测（node:test） ─────────────────────────────────────
// 直接喂构造样本给 provider/nanoka/utils.ts 的纯函数，断言输出与
// $lib/api/types 规范化契约逐字段一致。不依赖网络。
// 通过 test/preload.mjs 解析 $lib/$app 别名。

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
    transformCharacterList,
    transformWeaponList,
    transformEchoList,
    transformEchoSetList,
    transformCharacterInfo,
    transformCharacterInfoRich,
    transformCharacterTags,
    transformWeaponInfo,
    transformEchoInfo,
    transformEchoSetInfo,
    iconKey,
    ueToCdn,
    ECHO_PLACEHOLDER_NAMES,
    extractEchoNameFromSkill,
    dedupePlaceholderNames
} from '$lib/api/provider/nanoka/utils'
import type { NanokaEcho } from '$lib/api/provider/nanoka/types'

/** @desc 构造占位声骸测试样本（与上游 4.0 数据同构：各语言字段同名占位） */
const mkEcho = (zh: string, icon: string): NanokaEcho => ({
    zh,
    en: 'Stay tuned',
    ko: 'Stay tuned',
    ja: 'Stay tuned',
    icon,
    rank: [2, 3, 4, 5],
    group: [1],
    intensity: 0
})
import {
    characterList,
    weaponList,
    echoList,
    sonata,
    characterDetail,
    weaponDetail,
    echoDetail,
    sonataDetail
} from './__fixtures__'

describe('ueToCdn', () => {
    it('strips UE prefix and extension, appends .webp to asset base', () => {
        assert.equal(
            ueToCdn('/Game/Aki/UI/UI_Avatar/T1_DianZhu.UIIcon'),
            'https://static.nanoka.cc/assets/ww/UI_Avatar/T1_DianZhu.webp'
        )
    })

    it('returns empty string for falsy path', () => {
        assert.equal(ueToCdn(''), '')
    })
})

describe('iconKey', () => {
    it('extracts the short icon identifier from a UE asset path', () => {
        assert.equal(
            iconKey('/Game/Aki/UI/UIResources/Common/Atlas/RoleLabel/SP_RoleLabelI8.SP_RoleLabelI8'),
            'SP_RoleLabelI8'
        )
        assert.equal(iconKey(''), '')
    })
})

describe('transformCharacterList', () => {
    it('maps to Character[] with element/weapon resolved via maps', () => {
        const out = transformCharacterList(characterList)
        assert.equal(out.length, 2)
        assert.deepEqual(out, [
            { name: '漂泊者', star: 5, element: '湮灭', weaponType: '长刃' },
            { name: '忌炎', star: 5, element: '导电', weaponType: '迅刀' }
        ])
    })

    it('dedupes by Chinese name and skips entries without zh', () => {
        const dup = {
            a: { icon: 'x', rank: 4, weapon: 1, element: 1, zh: '忌炎' },
            b: { icon: 'y', rank: 5, weapon: 1, element: 1, zh: '忌炎' },
            c: { icon: 'z', rank: 5, weapon: 1, element: 1, zh: '' }
        }
        const out = transformCharacterList(dup)
        assert.equal(out.length, 1)
        assert.equal(out[0].name, '忌炎')
    })
})

describe('transformWeaponList', () => {
    it('maps to Weapon[] with weapon type resolved', () => {
        assert.deepEqual(transformWeaponList(weaponList), [
            { name: '往岁锚', star: 5, weaponType: '长刃' },
            { name: '锋砺裁', star: 4, weaponType: '迅刀' }
        ])
    })
})

describe('transformEchoList', () => {
    it('maps sonata groups to set names and intensity to cost', () => {
        assert.deepEqual(transformEchoList(echoList, sonata), [
            { name: '燎照之骑', sets: ['沉日劫明'], cost: 3 },
            { name: '阿嗄', sets: ['隐世回光'], cost: 1 }
        ])
    })

    it('上游占位声骸重名时只保留一条（需 withResolvedEchoNames 解析后才能全部显示）', () => {
        const data = {
            a: mkEcho('敬请期待', 'i1'),
            b: mkEcho('敬请期待', 'i2')
        }
        assert.equal(transformEchoList(data, sonata).length, 1)
        assert.equal(transformEchoList(data, sonata, 'en').length, 1)
    })
})

describe('ECHO_PLACEHOLDER_NAMES', () => {
    it('覆盖上游两种占位名（3.x 敬请期待、4.0 起 Stay tuned）', () => {
        assert.ok(ECHO_PLACEHOLDER_NAMES.has('敬请期待'))
        assert.ok(ECHO_PLACEHOLDER_NAMES.has('Stay tuned'))
    })
})

describe('extractEchoNameFromSkill', () => {
    it('从「召唤XXX」提取名称', () => {
        assert.equal(extractEchoNameFromSkill('使用声骸技能，召唤奇绽傀，威慑敌人'), '奇绽傀')
    })
    it('从「幻形为XXX」提取名称', () => {
        assert.equal(extractEchoNameFromSkill('使用声骸技能，幻形为无常凶鹭，撕咬敌人'), '无常凶鹭')
    })
    it('无匹配或空文案返回 null', () => {
        assert.equal(extractEchoNameFromSkill('没有技能描述'), null)
        assert.equal(extractEchoNameFromSkill(null), null)
        assert.equal(extractEchoNameFromSkill(undefined), null)
    })
})

describe('dedupePlaceholderNames', () => {
    it('占位条目解析后仍撞名时追加 ·id，真实条目不动', () => {
        const out = dedupePlaceholderNames(
            {
                a: { ...mkEcho('爆爆飞弹犬', 'i1') },
                b: { ...mkEcho('爆爆飞弹犬', 'i2') },
                c: { ...mkEcho('深掘者', 'i3') },
                d: { ...mkEcho('铁吼', 'i4') }
            },
            ['a', 'b', 'c']
        )
        assert.equal(out.a.zh, '爆爆飞弹犬·a')
        assert.equal(out.b.zh, '爆爆飞弹犬·b')
        assert.equal(out.c.zh, '深掘者')
        assert.equal(out.d.zh, '铁吼')
    })
    it('占位条目互不撞名时不改名', () => {
        const out = dedupePlaceholderNames(
            {
                a: { ...mkEcho('深掘者', 'i1') },
                b: { ...mkEcho('铁吼', 'i2') }
            },
            ['a', 'b']
        )
        assert.equal(out.a.zh, '深掘者')
        assert.equal(out.b.zh, '铁吼')
    })
})

describe('transformEchoSetList', () => {
    it('extracts sorted piece counts per set', () => {
        const out = transformEchoSetList(sonata)
        assert.equal(out.length, 2)
        assert.deepEqual(out, [
            { name: '沉日劫明', pieces: [2, 5] },
            { name: '隐世回光', pieces: [2, 5] }
        ])
    })
})

describe('transformCharacterInfo', () => {
    it('produces normalized CharacterInfo with stripped plain text', () => {
        const out = transformCharacterInfo(characterDetail)
        assert.equal(out.rarity, 5)
        assert.equal(out.element, '导电')
        assert.equal(out.weaponType, '迅刀')
        assert.deepEqual(out.lv90BaseStats, { hp: 10000, atk: 340, def: 440, tuneBreakBoost: 10 })
        assert.deepEqual(out.statNodes, [{ name: '共鸣回路·律', desc: '层数叠加。' }])
        assert.deepEqual(out.chains, [{ name: '止戈', desc: '共鸣技能伤害30%' }])
        assert.equal(out.skills.length, 3)
        // v3：角色详情直接带回定位标签
        assert.deepEqual(
            out.tags.map((t) => t.name),
            ['主力输出', '重击伤害', '牵引', '震谐响应']
        )
    })

    it('tuneBreakBoost: 仅有 4.0 恒谐响应标签（id 40）也算谐度类响应角色', () => {
        const out = transformCharacterInfo({
            ...characterDetail,
            tag: { '40': { name: '', desc: '', icon: '', color: 'ff7777' } }
        })
        assert.equal(out.lv90BaseStats.tuneBreakBoost, 10)
    })

    it('strips rich-text tags and builds skill values incl. energy', () => {
        const out = transformCharacterInfo(characterDetail)
        const normal = out.skills.find((s) => s.name === '轻云起')
        assert.equal(normal?.desc, '连续挥砍，造成120%伤害')
        assert.deepEqual(normal?.values, [['一段', '120.00%', '导电', '0.05', undefined]])
        const outro = out.skills.find((s) => s.name === '苍云覆海')
        // 延奏技能无 level 数据：从 desc 文本推断出伤害条目（热熔元素）
        assert.deepEqual(outro?.values, [['延奏技能伤害', '200%', '热熔', undefined, undefined]])
    })

    it('sums energy/tune across multi-component (a+b) rows and returns the final total', () => {
        const out = transformCharacterInfo(characterDetail)
        const skill = out.skills.find((s) => s.name === '多段轰击')
        // 60.00%*2 → rate 6000/energy 50/weakness 1000；40.00%*3 → rate 4000/energy 30/weakness 800
        // energy = 0.5×2 + 0.3×3 = 1.9；tune = 10×2 + 8×3 = 44
        assert.deepEqual(skill?.values, [['共鸣技能伤害', '60.00%*2+40.00%*3', '导电', '1.9', '44']])
    })
})

describe('transformCharacterTags', () => {
    it('normalizes real tag objects (color gets #, icon becomes the short identifier)', () => {
        const out = transformCharacterTags(characterDetail.tag)
        assert.deepEqual(out, [
            {
                id: '2',
                name: '主力输出',
                desc: '拥有较强的输出能力',
                color: '#ff8441',
                icon: 'SP_RoleLabelA2'
            },
            {
                id: '5',
                name: '重击伤害',
                desc: '重击伤害较高',
                color: '#ffde73',
                icon: 'SP_RoleLabelB2'
            },
            {
                id: '8',
                name: '牵引',
                desc: '可以将一定范围内的目标牵引至特定位置',
                color: '#77adff',
                icon: 'SP_RoleLabelC1'
            },
            {
                id: '33',
                name: '震谐响应',
                desc: '可以对目标造成震谐伤害',
                color: '#ff7777',
                icon: 'SP_RoleLabelI2'
            }
        ])
    })

    it('sorts by numeric id, drops unnamed tags and tolerates missing color/icon', () => {
        const out = transformCharacterTags({
            10: { name: '凝滞', desc: ' 减速 ', icon: '', color: '' },
            3: { name: '快速协奏', desc: '', icon: '/Game/Aki/UI/x.webp', color: 'ff4040' },
            7: { name: '   ', desc: '无名', icon: '', color: 'ffffff' }
        })
        assert.deepEqual(
            out.map((t) => t.id),
            ['3', '10']
        )
        assert.equal(out[0].name, '快速协奏')
        assert.equal(out[0].desc, '')
        assert.equal(out[0].color, '#ff4040')
        assert.equal(out[1].name, '凝滞')
        assert.equal(out[1].desc, '减速')
        assert.equal(out[1].color, '')
        assert.equal(out[1].icon, '')
    })

    it('returns an empty array when the upstream has no tag field', () => {
        assert.deepEqual(transformCharacterTags(undefined), [])
    })
})

describe('transformCharacterInfoRich', () => {
    it('keeps rich desc and matches base stats', () => {
        const out = transformCharacterInfoRich(characterDetail)
        assert.deepEqual(out.lv90BaseStats, { hp: 10000, atk: 340, def: 440, tuneBreakBoost: 10 })
        assert.deepEqual(out.statNodes, [{ name: '共鸣回路·律', desc: '层数叠加。' }])
        assert.deepEqual(out.chains, [{ name: '止戈', desc: '共鸣技能伤害30%' }])
    })

    it('keeps rich-text tags in skills desc (regression: 普通技能高亮不应丢失)', () => {
        const out = transformCharacterInfoRich(characterDetail)
        const normal = out.skills.find((s) => s.name === '轻云起')
        assert.equal(normal?.desc, '<color=Highlight>连续挥砍</color>，造成120%伤害')
    })
})

describe('transformWeaponInfo', () => {
    it('maps stats to lv90 atk and formats percent substat', () => {
        const out = transformWeaponInfo(weaponDetail)
        assert.equal(out.rarity, 5)
        assert.equal(out.type, '长刃')
        assert.equal(out.lv90BaseAtk, 1000)
        assert.deepEqual(out.substat, { name: '暴击', value: '0.24%' })
        assert.deepEqual(out.effect, { name: '定海神针', desc: '攻击提升15' })
    })
})

describe('transformEchoInfo', () => {
    it('interpolates skill desc, derives damage values and groups', () => {
        const out = transformEchoInfo(echoDetail, 1)
        assert.equal(out.cost, 3)
        assert.equal(out.skill.desc, '召唤坐骑冲撞，造成250%伤害')
        assert.deepEqual(out.skill.values, [['伤害1', '250.00%', '热熔']])
        assert.deepEqual(out.groups, ['沉日劫明'])
    })
})

describe('transformEchoSetInfo', () => {
    it('interpolates set bonuses by pieces', () => {
        assert.deepEqual(transformEchoSetInfo(sonataDetail, '11'), {
            bonuses: { 2: '气动伤害提升10%', 5: '湮灭伤害提升10%' }
        })
    })

    it('returns null for unknown set id', () => {
        assert.equal(transformEchoSetInfo(sonataDetail, '999'), null)
    })
})
