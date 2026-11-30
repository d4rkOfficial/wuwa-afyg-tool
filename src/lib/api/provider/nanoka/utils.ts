// ── nanoka → 规范化契约 转换 ─────────────────────────────────────────────
// 把 nanoka 原始文件结构转换为 $lib/api/types 的规范化契约。
// 仅 nanoka 适配器使用；其它上游各自实现自己的转换。

import { ASSET_BASE } from './consts'
import { ELEMENT_MAP, WEAPON_TYPE_MAP, COST_MAP } from '$lib/consts/game-terms'
import type {
    Character,
    CharacterTag,
    Weapon,
    Echo,
    EchoSetItem,
    CharacterInfo,
    SkillEntry,
    StatNode,
    ResonanceChain,
    WeaponInfo,
    EchoInfo,
    EchoSetInfo
} from '$lib/api/types'
import type {
    NanokaCharacter,
    NanokaWeapon,
    NanokaEcho,
    NanokaSonata,
    NanokaSonataSet,
    LocalizedText,
    ZhCharacterDetail,
    ZhCharacterTag,
    ZhWeaponDetail,
    ZhEchoDetail,
    ZhSonataDetail,
    ZhDamageEntry
} from './types'

// ── 本地化 ──

/**
 * @desc 取多语言文本的目标语言值；lang 为 zh/空或该语言缺失时回退中文。
 * 语言值不做归一化（调用方原样透传），这里只做「有则取、无则中文」。
 */
export const localizedText = (text: LocalizedText | undefined, lang = 'zh'): string => {
    if (!text) return ''
    if (lang && lang !== 'zh') {
        const value = text[lang as keyof LocalizedText]
        if (value) return value
    }
    return text.zh ?? ''
}

// ── Helpers ──

export function ueToCdn(path: string): string {
    if (!path) return ''
    const stripped = path.replace('/Game/Aki/UI', '')
    const name = stripped.split('.')[0]
    return `${ASSET_BASE}${name}.webp`
}

/** @desc 从 UE 资源路径取出短标识（如 …/SP_RoleLabelI8.SP_RoleLabelI8 → SP_RoleLabelI8） */
export function iconKey(path: string): string {
    if (!path) return ''
    return (path.split('/').pop() ?? '').split('.')[0]
}

/** @desc 按名称查找列表条目：优先中文名（兼容旧调用），再按目标语言名匹配 */
export function findEntryByName<T extends LocalizedText>(
    data: Record<string, T>,
    name: string,
    lang = 'zh'
): [string, T] | null {
    for (const [key, entry] of Object.entries(data)) {
        if (entry.zh === name) return [key, entry]
    }
    if (lang && lang !== 'zh') {
        for (const [key, entry] of Object.entries(data)) {
            if ((entry as LocalizedText)[lang as keyof LocalizedText] === name) return [key, entry]
        }
    }
    return null
}

export function findSonataSetEntry(data: ZhSonataDetail, name: string): [string, ZhSonataDetail[string]] | null {
    for (const [key, entry] of Object.entries(data)) {
        if (entry.name === name) return [key, entry]
    }
    return null
}

/** @desc 按名称在 sonata 列表里定位套装 id：先中文名，再目标语言名 */
export function findSonataListEntry(data: NanokaSonata, name: string, lang = 'zh'): [string, NanokaSonataSet] | null {
    for (const [key, entry] of Object.entries(data)) {
        if (entry.name?.zh === name) return [key, entry]
    }
    if (lang && lang !== 'zh') {
        for (const [key, entry] of Object.entries(data)) {
            if (entry.name?.[lang as keyof LocalizedText] === name) return [key, entry]
        }
    }
    return null
}

export function strip(html: string): string {
    return html
        .replace(/<color=\w+>/gi, '')
        .replace(/<\/color>/gi, '')
        .replace(/<size=\d+>/gi, '')
        .replace(/<\/size>/gi, '')
        .replace(/<te href=\d+>/gi, '')
        .replace(/<\/te>/gi, '')
        .replace(/<highlight>/gi, '')
        .replace(/<\/highlight>/gi, '')
}

export function interpolate(text: string, params: string[]): string {
    if (!text || !params.length) return text
    return text.replace(/\{(\d+)\}/g, (_, i) => params[Number(i)] ?? `{${i}}`)
}

/** @desc 单个倍率分量（"85.18%" / "42.59%*3"）与 damage 条目的匹配结果 */
interface RatioMatch {
    entry: ZhDamageEntry
    /** 本分量的命中总倍数：mult(行内 *N) × extraHits(聚合倍率/估算倍数) */
    hitFactor: number
}

/**
 * @desc 把单个倍率分量匹配到技能 damage 字典中的条目。
 * 行参数与 rate_lv 同下标（idx 即技能等级位），依次尝试：
 * 1) 精确匹配 rate_lv[idx] === round(pct*100)；
 * 2) 聚合倍率回退（如 100.00% = 4×25.00%，取倍数最小的单段值）；
 * 3) 比例估算（±15% 容差）。
 * 匹配不到返回 null。
 */
const matchRatioComponent = (part: string, damage: Record<string, ZhDamageEntry>, idx: number): RatioMatch | null => {
    const mRaw = part.match(/^([\d.]+)%(?:\*(\d+))?/)
    if (!mRaw) return null
    const pct = parseFloat(mRaw[1])
    const mult = mRaw[2] ? parseInt(mRaw[2], 10) : 1
    const target = Math.round(pct * 100)

    let matchedKey: string | null = null
    let extraHits = 1
    for (const dk of Object.keys(damage)) {
        const dv = damage[dk]
        if (dv.rate_lv && dv.rate_lv[idx] === target) {
            matchedKey = dk
            break
        }
    }
    if (!matchedKey) {
        for (const dk of Object.keys(damage)) {
            const dv = damage[dk]
            const rate = dv.rate_lv?.[idx] ?? 0
            if (rate <= 0) continue
            const k = Math.round(target / rate)
            if (k < 2 || k > 10) continue
            const diff = Math.abs(target - rate * k)
            if (diff <= 10 && (!matchedKey || k < extraHits)) {
                matchedKey = dk
                extraHits = k
            }
        }
    }
    if (!matchedKey) {
        let bestKey: string | null = null
        let bestDiff = Infinity
        for (const dk of Object.keys(damage)) {
            const dv = damage[dk]
            const rate = dv.rate_lv?.[idx] ?? 0
            if (rate <= 0) continue
            const kf = target / rate
            const k = Math.round(kf)
            if (k < 1 || k > 10) continue
            const diff = Math.abs(target - rate * k)
            if (diff < bestDiff) {
                bestDiff = diff
                bestKey = dk
            }
        }
        if (bestKey && bestDiff <= target * 0.15) {
            matchedKey = bestKey
            extraHits = target / (damage[bestKey].rate_lv?.[idx] ?? 1)
        }
    }
    if (!matchedKey) return null
    return { entry: damage[matchedKey], hitFactor: mult * extraHits }
}

/** @desc 详情节点是否产出一条技能记录（其余为固有技能/属性节点） */
export const isSkillTreeNode = (node: ZhCharacterDetail['skill_trees'][string]): boolean => {
    const nodeType = node.node_type
    const skillType = node.skill?.type ?? ''
    return (
        nodeType === 1 || nodeType === 2 || (nodeType === 3 && (skillType === '延奏技能' || skillType === '谐度破坏'))
    )
}

/** @desc 技能等级键（升序且只保留有参数行的等级），用于对齐中文数值与目标语言文案 */
export const skillLevelKeys = (skill: ZhCharacterDetail['skill_trees'][string]['skill']): string[] =>
    Object.keys(skill.level ?? {})
        .map(Number)
        .filter((k) => !isNaN(k))
        .sort((a, b) => a - b)
        .map(String)
        .filter((key) => (skill.level?.[key]?.param?.[0]?.length ?? 0) > 0)

function makeSkillValues(
    skill: ZhCharacterDetail['skill_trees'][string]['skill']
): [name: string, value: string, element: string, energy?: string, tune?: string][] {
    const result: [string, string, string, string?, string?][] = []

    for (const lvKey of skillLevelKeys(skill)) {
        const lvData = skill.level?.[lvKey]
        if (!lvData) continue
        const row = lvData.param[0]
        if (!row || row.length === 0) continue
        const idx = Math.min(row.length - 1, 9)
        const raw = row[idx]
        const fmt = lvData.format as string | null | undefined
        const value = fmt ? fmt.replace('{0}', raw) : raw

        let element = ''
        let energy: string | undefined
        let tune: string | undefined
        const damage = skill.damage
        // 空伤害字典（纯增益技能）不参与倍率匹配/元素兜底
        if (damage && Object.keys(damage).length > 0) {
            // 行首为百分比才视为伤害倍率行（耐力/冷却/治疗等纯数值行不参与匹配）；
            // 段内多 hit 以 '+' 连接各分量，逐分量匹配并按 *N 对齐后累加出能量/偏谐合计（已 /100）。
            if (/^[\d.]+%/.test(raw)) {
                let energyTotal = 0
                let tuneTotal = 0
                let matchedAny = false
                let firstElement: number | undefined
                for (const part of raw.split('+')) {
                    const m = matchRatioComponent(part.trim(), damage, idx)
                    if (!m) continue
                    matchedAny = true
                    if (firstElement === undefined) firstElement = m.entry.element
                    if (typeof m.entry.energy === 'number') energyTotal += (m.entry.energy / 100) * m.hitFactor
                    if (typeof m.entry.weakness_lvl === 'number')
                        tuneTotal += (m.entry.weakness_lvl / 100) * m.hitFactor
                }
                if (matchedAny) {
                    if (firstElement !== undefined) element = ELEMENT_MAP[firstElement] ?? ''
                    // 返回该伤害行的能量/偏谐合计结果（非多项式表达式），保留 2 位小数精度
                    const fmtTotal = (n: number): string | undefined => {
                        const rounded = Number(n.toFixed(2))
                        return rounded > 0 ? String(rounded) : undefined
                    }
                    energy = fmtTotal(energyTotal)
                    tune = fmtTotal(tuneTotal)
                } else {
                    // 兜底：仍匹配不到时取技能内首个伤害条目的元素（同技能内伤害属性一致），能量/偏谐留空
                    const first = Object.values(damage)[0]
                    if (first) element = ELEMENT_MAP[first.element] ?? ''
                }
            }
        }

        result.push([lvData.name, value, element, energy, tune])
    }
    return result
}

// ── List transforms ──

export const transformCharacterList = (data: Record<string, NanokaCharacter>, lang = 'zh'): Character[] => {
    const seen = new Set<string>()
    return Object.values(data)
        .filter((c) => {
            const name = localizedText(c, lang)
            return name && !seen.has(name) && seen.add(name)
        })
        .map((c) => ({
            name: localizedText(c, lang),
            star: c.rank,
            element: ELEMENT_MAP[c.element] ?? '',
            weaponType: WEAPON_TYPE_MAP[c.weapon] ?? ''
        }))
}

export const transformWeaponList = (data: Record<string, NanokaWeapon>, lang = 'zh'): Weapon[] =>
    Object.values(data)
        .filter((w) => localizedText(w, lang))
        .map((w) => ({
            name: localizedText(w, lang),
            star: w.rank,
            weaponType: WEAPON_TYPE_MAP[w.type] ?? ''
        }))

export const transformEchoList = (data: Record<string, NanokaEcho>, sonata: NanokaSonata, lang = 'zh'): Echo[] => {
    const seen = new Set<string>()
    return Object.values(data)
        .filter((e) => {
            const name = localizedText(e, lang)
            return name && !seen.has(name) && seen.add(name)
        })
        .map((e) => ({
            name: localizedText(e, lang),
            sets: e.group.map((gid) => localizedText(sonata[String(gid)]?.name, lang)).filter(Boolean),
            cost: COST_MAP[e.intensity] ?? 1
        }))
}

/** @desc 上游占位名：多个未实装声骸共用此名，需解析真实名称，否则会被 transformEchoList 按名称去重成一条 */
export const ECHO_PLACEHOLDER_NAMES = new Set(['敬请期待', 'Stay tuned'])

/**
 * @desc 从声骸技能文案提取真实名称：取「召唤XXX」/「幻形为XXX」中的 XXX（到标点/空白为止）。
 * 例：「使用声骸技能，召唤奇绽傀，威慑敌人…」→ 奇绽傀；「…幻形为无常凶鹭…」→ 无常凶鹭。
 */
export const extractEchoNameFromSkill = (desc: string | null | undefined): string | null => {
    if (!desc) return null
    const m = desc.match(/(?:召唤|幻形为)([^，。；、,;.！？\s]{1,12})/)
    return m ? m[1] : null
}

/**
 * @desc 占位声骸解析后仍可能撞名（同名怪物变体、提取失败回退同串），给撞名条目追加 ·id 保证唯一。
 * 只作用于占位条目，不动真实声骸。
 */
export function dedupePlaceholderNames(
    data: Record<string, NanokaEcho>,
    placeholderIds: readonly string[]
): Record<string, NanokaEcho> {
    const count = new Map<string, number>()
    for (const id of placeholderIds) {
        const name = data[id]?.zh
        if (name) count.set(name, (count.get(name) ?? 0) + 1)
    }
    const patched = { ...data }
    for (const id of placeholderIds) {
        const name = patched[id]?.zh
        if (name && (count.get(name) ?? 0) > 1) patched[id] = { ...patched[id], zh: `${name}·${id}` }
    }
    return patched
}

export const transformEchoSetList = (sonata: NanokaSonata, lang = 'zh'): EchoSetItem[] =>
    Object.values(sonata)
        .filter((s) => localizedText(s.name, lang))
        .map((s) => ({
            name: localizedText(s.name, lang),
            pieces: Object.keys(s.set)
                .map(Number)
                .sort((a, b) => a - b)
        }))
        .sort((a, b) => a.name.localeCompare(b.name))

// ── Preprocess skill entries (shared between transforms) ──

export function preprocessSkills(skills: SkillEntry[], elementName: string) {
    for (const skill of skills) {
        for (const v of skill.values) {
            const [name] = v
            if (skill.type === '共鸣技能' && name === '技能伤害') v[0] = '共鸣技能伤害'
            else if (skill.type === '变奏技能' && name === '技能伤害') v[0] = '变奏技能伤害'
            else if (skill.type === '共鸣解放' && name === '技能伤害') v[0] = '共鸣解放伤害'
            else if (skill.type === '延奏技能' && name === '技能伤害') v[0] = '延奏技能伤害'
            else if (skill.type === '常态攻击') {
                const m = name.match(/^第(\d+)段(伤害)?$/)
                if (m) v[0] = `常态攻击第${m[1]}段伤害`
            }
            if (skill.type === '延奏技能' && !v[2] && elementName && /%/.test(v[1])) v[2] = elementName
        }
        if (skill.type === '延奏技能' && elementName) {
            const hasElement = skill.values.some(([, , el]) => el)
            if (!hasElement) {
                const plain = strip(skill.desc)
                const causeIdx = plain.indexOf('造成')
                const dmgIdx = plain.indexOf('伤害', causeIdx + 1)
                if (causeIdx >= 0 && dmgIdx > causeIdx) {
                    const between = plain.slice(causeIdx + 2, dmgIdx)
                    const ratioMatch = between.match(/([\d.]+%)(?:\*(\d+))?/)
                    if (ratioMatch) {
                        const ratioPart = ratioMatch[1]
                        const after = between.slice(ratioMatch.index! + ratioMatch[0].length)
                        const unitMatch = after.match(/^(攻击|生命|防御|偏谐系数)/)
                        const unit = unitMatch ? unitMatch[1] : ''
                        const finalValue = ratioPart + (unit === '攻击' ? '' : unit)
                        const foundElement = between.match(/物理|冷凝|热熔|导电|气动|衍射|湮灭/)
                        const el = foundElement ? foundElement[0] : elementName
                        skill.values.push(['延奏技能伤害', finalValue, el, undefined, undefined])
                    }
                }
            }
        }
    }
}

// ── Info transforms ──
// 详情按目标语言直接计算；语言目录不存在时适配器已回退中文详情。

export function transformCharacterInfo(data: ZhCharacterDetail): CharacterInfo {
    return transformCharacterInfoCommon(data, false)
}

export function transformCharacterInfoRich(data: ZhCharacterDetail): CharacterInfo {
    return transformCharacterInfoCommon(data, true)
}

function transformCharacterInfoCommon(data: ZhCharacterDetail, rich: boolean): CharacterInfo {
    let baseStats: { hp: number; atk: number; def: number; tuneBreakBoost: number } = {
        hp: 0,
        atk: 0,
        def: 0,
        tuneBreakBoost: 0
    }
    for (const ascStr of Object.keys(data.stats)) {
        const asc = Number(ascStr)
        const levelMap = data.stats[ascStr]
        for (const lvStr of Object.keys(levelMap)) {
            const lv = Number(lvStr)
            if (lv === 90 && asc === 6) {
                baseStats = {
                    hp: levelMap[lvStr].life,
                    atk: levelMap[lvStr].atk,
                    def: levelMap[lvStr].def,
                    tuneBreakBoost: 0
                }
            }
        }
    }

    const skills: SkillEntry[] = []
    const statNodes: StatNode[] = []
    const elementName = (ELEMENT_MAP[data.element] ?? '') as '冷凝' | '热熔' | '导电' | '气动' | '衍射' | '湮灭'
    // 谐度类响应标签用 id 判定：文案随语言变化，id 不随语言改变
    const hasTune = Object.keys(data.tag ?? {}).some((id) => TUNE_RESPONSE_TAG_IDS.has(id))
    baseStats.tuneBreakBoost = hasTune ? 10 : 0

    for (const node of Object.values(data.skill_trees)) {
        const s = node.skill
        const st = s.type ?? ''

        if (isSkillTreeNode(node)) {
            skills.push({
                name: s.name ?? '',
                type: st as SkillEntry['type'],
                desc: rich ? interpolate(s.desc ?? '', s.param ?? []) : strip(interpolate(s.desc ?? '', s.param ?? [])),
                values: makeSkillValues(s),
                damage: s.damage
            })
        } else {
            const sd = s.desc ?? ''
            statNodes.push({
                name: s.name ?? '',
                desc: sd ? (rich ? interpolate(sd, s.param ?? []) : strip(interpolate(sd, s.param ?? []))) : ''
            })
        }
    }

    preprocessSkills(skills, elementName)

    const chains: ResonanceChain[] = Object.entries(data.chains ?? {}).map(([, c]) => ({
        name: c.name,
        desc: rich ? interpolate(c.desc, c.param ?? []) : strip(interpolate(c.desc, c.param ?? []))
    }))

    return {
        rarity: data.rarity as 4 | 5,
        element: elementName,
        weaponType: (WEAPON_TYPE_MAP[data.weapon] ?? '') as '长刃' | '迅刀' | '佩枪' | '臂铠' | '音感仪',
        tags: transformCharacterTags(data.tag),
        lv90BaseStats: baseStats,
        skills,
        statNodes,
        chains
    }
}

/** @desc 谐度类响应标签 id：33 震谐响应 / 36 集谐响应 / 38 骇破响应 / 40 恒谐响应（4.0，上游名称为空，按 id 判定） */
const TUNE_RESPONSE_TAG_IDS = new Set(['33', '36', '38', '40'])

/**
 * @desc 角色定位标签归一化：按 id 升序（JS 对整数型 key 本就按升序枚举，这里显式排序以防手写 JSON 乱序）、
 * 域名去空白、color 补上 CSS 需要的 `#`、icon 转成可直接渲染的 CDN URL；无名标签丢弃。
 */
export function transformCharacterTags(raw: Record<string, ZhCharacterTag> | undefined): CharacterTag[] {
    return Object.entries(raw ?? {})
        .filter(([, t]) => (t?.name ?? '').trim() !== '')
        .map(([id, t]) => ({
            id,
            name: t.name.trim(),
            desc: (t.desc ?? '').trim(),
            color: /^[0-9a-f]{6}$/i.test(t.color ?? '') ? `#${t.color}` : '',
            // 只存短标识（SP_RoleLabelI8），完整图标 URL 由 /api/v1/icon/tags 拼接返回
            icon: iconKey(t.icon ?? '')
        }))
        .sort((a, b) => Number(a.id) - Number(b.id))
}

export function transformWeaponInfo(data: ZhWeaponDetail): WeaponInfo {
    const arr = data.stats?.['6']?.['90'] ?? data.stats?.['5']?.['90'] ?? data.stats?.['6']?.['80']
    const atkStat = arr?.[0] ?? { value: 0 }
    const subStat = arr?.[1] ?? { name: '', value: 0, is_percent: false }

    const subValue = subStat.is_percent ? `${(subStat.value / 100).toFixed(2)}%` : String(subStat.value)

    let desc = data.effect ?? ''
    if (data.param) {
        desc = desc.replace(/\{(\d+)\}/g, (_, idx) => {
            const p = data.param[Number(idx)]
            if (!p) return `{${idx}}`
            return p.join('/')
        })
    }

    return {
        rarity: data.rarity as 1 | 2 | 3 | 4 | 5,
        type: (WEAPON_TYPE_MAP[data.type] ?? '长刃') as '长刃' | '迅刀' | '佩枪' | '臂铠' | '音感仪',
        lv90BaseAtk: atkStat.value,
        substat: {
            name: subStat.name ?? '',
            value: subValue
        },
        effect: {
            name: data.effect_name ?? '',
            desc
        }
    }
}

function makeEchoSkillValues(skill: ZhEchoDetail['skill']): [name: string, value: string, element: string][] {
    if (!skill.damage) return []
    const result: [string, string, string][] = []
    let i = 0
    for (const [, dmg] of Object.entries(skill.damage)) {
        const lastIdx = dmg.rate_lv ? dmg.rate_lv.length - 1 : 0
        const rateVal = dmg.rate_lv?.[lastIdx] ?? 0
        const pct = `${(rateVal / 100).toFixed(2)}%`
        const suffix = dmg.related_property === '攻击' ? '' : dmg.related_property
        const value = suffix ? pct + suffix : pct
        const element = ELEMENT_MAP[dmg.element] ?? ''
        i++
        result.push([`伤害${i}`, value, element])
    }
    return result
}

export function transformEchoInfo(data: ZhEchoDetail, intensity?: number): EchoInfo {
    let desc = data.skill?.desc ?? ''
    const params = data.skill?.param ?? []
    if (params.length > 0) {
        const lastRow = params[params.length - 1]
        desc = desc.replace(/\{(\d+)\}/g, (_, i) => lastRow[Number(i)] ?? `{${i}}`)
    }
    return {
        cost: intensity !== undefined ? (COST_MAP[intensity] ?? 1) : (COST_MAP[data.intensity] ?? 1),
        skill: {
            desc,
            values: makeEchoSkillValues(data.skill)
        },
        groups: Object.values(data.group ?? {}).map((g) => g.name)
    }
}

export function transformEchoSetInfo(data: ZhSonataDetail, setId: string): EchoSetInfo | null {
    const entry = data[setId]
    if (!entry) return null
    const bonuses: Record<string, string> = {}
    for (const [pieces, info] of Object.entries(entry.set)) {
        bonuses[pieces] = interpolate(info.desc, info.param ?? [])
    }
    return { bonuses }
}
