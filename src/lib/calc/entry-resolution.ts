import type {
    DamageEntry,
    BuffInstance,
    BuffZoneValue,
    BuffCondition,
    BuffRule,
    EnemyTypeKind,
    ZoneRef
} from './calculation.types'
import type { ConfigState, EchoSlotConfig } from './config.types'
import type { CharacterInfo, WeaponInfo } from '$lib/api/types'
import type { CharSlot } from '$lib/types/project'
import { TARGET_SIDE_ZONE_IDS, ZONE_NO_REF_IDS } from './calculation.consts'
import type { FormulaProfile, TargetPanel } from '$coconut-core'
import type { AppPanel } from '$lib/calc/panel-ops'
import { ACTION_MAP, REF_SOURCE_MAP, applyZone, clonePanel, emptyPanel, recomputeTotals } from '$lib/calc/core-config'
import { EFFECT_COEFF_ACTION } from '$knowledge/core'
import { STAT_WRITES } from '$knowledge/rules/stat-writes'
import { isEffectEntry, hasEffectCoeffBase, formulaOf, isTuneFormula } from '$knowledge/rules/calculation'
import { FORMULAS, formulaAcceptsRef, CRIT_ACTION_IDS, DEFAULT_CHAR_LEVEL } from '$knowledge/core'
import { DEFAULT_CONDITION_PROFILE, type ConditionProfile } from '$knowledge/rules/conditions'
import { PROFILE_PANEL, isCoefficientProfile } from '$knowledge/core'
import { evaluateCondition } from './condition'
import { evaluateRules, resolveActiveBuffIds, ruleMet, type RuleContext, type RuleStats } from './rules'
import { EFFECT_BASE_VALUE } from '$knowledge/data/effects'
import { TUNE_COEFF_FALLBACK, TUNE_COEFF_MAP } from '$knowledge/data/tune'
import {
    SKILL_TYPE_ECHO,
    TYPE_BONUS_MAP,
    ELEMENT_BONUS_MAP,
    WEAPON_SUBSTAT_NAME_MAP,
    SUBSTAT_DECIMAL_TO_PCT
} from '$knowledge/data/game-terms'
import { SECOND_MAIN_STAT } from '$knowledge/data/stats'
import { buildEchoDescByEntry } from './skill-infer'

/**
 * @desc 解析引用转模读数：从「本条目可见面板」里取被引用角色的属性（无面板时视为 0）。
 *
 * `ZoneRef` 的语义：读到的面板值减去 `threshold` 后的部分，按 `pct`（线性）或
 * `divisor`/`multiplier`（离散取整）折算，最后按 `lower`/`upper` 截断。
 */
function resolveRefValue(ref: ZoneRef, panel: AppPanel, target: TargetPanel): number {
    const source = REF_SOURCE_MAP.get(ref.zoneId)
    if (!source) return 0
    const statValue = source.get(panel, target)
    const excess = statValue - ref.threshold
    let value: number
    if (ref.discrete) {
        if (excess <= 0) return 0
        const divisor = ref.divisor ?? 1
        const multiplier = ref.multiplier ?? 0
        /**
         * @desc 档位数取整前加一个极小的容差：小数档长会被浮点除算少一档
         * （实测 divisor 0.1、excess 0.3 → 2.9999999999999716 → floor 2，少给一档）。
         * 容差只用于吸收除法误差，不会把「真的差一点」的输入凑成一档。
         */
        const steps = Math.floor(excess / divisor + 1e-9)
        value = steps * multiplier
    } else {
        // 离散转模不写 pct（缺省 0）；这里兜一下，避免历史数据里 pct 缺失算出 NaN
        value = (excess * (ref.pct ?? 0)) / 100
    }
    if (ref.lower !== undefined) value = Math.max(ref.lower, value)
    if (ref.upper !== undefined) value = Math.min(ref.upper, value)
    return value
}

/**
 * @desc 解析某个伤害条目最终生效的伤害类型集合。
 *
 * 优先用排轴阶段写入的 `entry.damageTypes`（自定义直伤）或工坊 info 的逐行类型；
 * 两者都没有时归「其它类型伤害」，不在工具箱侧做文案推导。
 */
export function resolveDamageTypes(
    entry: DamageEntry,
    damageEntryDamageTypes: Record<string, string[]> = {},
    charInfoMap?: Record<string, CharacterInfo>,
    _echoDescByEntry?: Record<string, string>
): string[] {
    const preset = entry.damageTypes ?? []
    if (preset.length > 0) return preset
    const explicit = damageEntryDamageTypes[entry.id] ?? []
    if (explicit.length > 0) return explicit
    if (isEffectEntry(entry)) return ['效应伤害']
    if (isTuneFormula(entry.formula)) return ['处决']
    const fromInfo = damageTypesFromInfo(entry, charInfoMap?.[entry.character ?? ''])
    if (fromInfo.length > 0) return fromInfo
    return ['其它类型伤害']
}

/** @desc 从工坊 info 的逐行伤害类型中取本条目（按技能类型 + 命中名定位） */
const damageTypesFromInfo = (entry: DamageEntry, info?: CharacterInfo): string[] => {
    if (!info?.skills) return []
    const skill = info.skills.find((node) => node.type === entry.skillType)
    if (!skill?.damageTypes) return []
    const index = (skill.values ?? []).findIndex((row) => row[0] === entry.hitName)
    return index >= 0 ? (skill.damageTypes[index] ?? []) : []
}

/**
 * @desc 把装备/词条上的属性词条（元素加成 / 类型加成 / 面板作用）写入角色面板。
 *
 * 落点由 `knowledge/rules/stat-writes.ts` 的 `STAT_WRITES` 决定；系数口径（`isCoefficientProfile(formulaProfile)`）时
 * 丢弃装备双暴 —— 系数基类条目的双暴是它自己临时的一份（决议 D1）。
 */
const applyEntryStatToAccum = (
    label: string,
    value: number,
    acc: AppPanel,
    formulaProfile: FormulaProfile = PROFILE_PANEL
): void => {
    const write = STAT_WRITES[label]
    if (!write) return
    if (write.kind === 'elementBonus') {
        const el = ELEMENT_BONUS_MAP[label]
        acc.elementBonus[el] = (acc.elementBonus[el] ?? 0) + value
        return
    }
    if (write.kind === 'typeBonus') {
        const t = TYPE_BONUS_MAP[label]
        acc.typeBonus[t] = (acc.typeBonus[t] ?? 0) + value
        return
    }
    if (write.kind !== 'action') return
    if (isCoefficientProfile(formulaProfile) && CRIT_ACTION_IDS.includes(write.action)) return
    applyZone(acc, write.action, value)
}

// ── compute base stat accum from echoes + weapon ──

function accumulateEchoes(
    echoes: EchoSlotConfig[],
    weaponSubstatValue: number,
    weaponSubstatLabel: string | undefined,
    acc: AppPanel,
    formulaProfile: FormulaProfile = PROFILE_PANEL
) {
    if (weaponSubstatLabel) {
        applyEntryStatToAccum(weaponSubstatLabel, weaponSubstatValue, acc, formulaProfile)
    }
    // 先全部主词条（含 cost 派生副主词条）、再全部副词条：与 GeneralTable 的
    // `main_stats` / `sub_stats` 两组写入顺序严格一致（浮点累加顺序也一致）
    for (const echo of echoes) {
        if (echo.mainStat) {
            applyEntryStatToAccum(echo.mainStat.type, echo.mainStat.value, acc, formulaProfile)
        }
        if (echo.secondMainStat) {
            if (echo.secondMainStat.type === '攻击') applyZone(acc, 'atkFlat', echo.secondMainStat.value)
            else if (echo.secondMainStat.type === '生命') applyZone(acc, 'hpFlat', echo.secondMainStat.value)
        } else {
            const secData = SECOND_MAIN_STAT[echo.cost as keyof typeof SECOND_MAIN_STAT]
            if (secData) {
                if (secData.label === '攻击') applyZone(acc, 'atkFlat', secData.value)
                else if (secData.label === '生命') applyZone(acc, 'hpFlat', secData.value)
            }
        }
    }
    for (const echo of echoes) {
        for (const sub of echo.substats) {
            applyEntryStatToAccum(sub.type, sub.value, acc, formulaProfile)
        }
    }
}

// ── build final character stats (per-entry, includes buffs bound to this entry) ──

/**
 * @desc Buff 级**规则**求值的固定装置：面板（`zoneCompare`）与敌人类型是「本次伤害」级别的输入，
 * 由引擎按条目现算并缓存在这一个对象上（同一条目的多次判定复用同一份面板）。
 */
export interface RuleEvalDeps {
    team: CharSlot[]
    configState: ConfigState
    charInfoMap: Record<string, CharacterInfo>
    weaponInfoMap: Record<string, WeaponInfo>
    /** @desc 工程敌人类型（缺省 = 未知，敌人类型规则不构成否定） */
    enemyType?: EnemyTypeKind
}

/** @desc 单条目规则求值装置（面板懒算 + 缓存；`statsOf` 缺省表示调用方拿不到面板） */
interface EntryRuleDeps {
    enemyType?: EnemyTypeKind
    /** @desc 本条目显示名（面板里判定伤害名规则用；undefined = 无条目上下文，规则不构成否定） */
    damageName?: string
    /** @desc 读某槽位「无条件部分」面板；`excludeBuffId` = 正在判定的 Buff（其自身贡献不计入） */
    statsOf?: (charIdx: number, excludeBuffId?: string) => RuleStats | undefined
}

/** @desc 面板判定用的静态上下文：**不含** `statsOf`（面板不得自引用） */
interface PanelContext {
    chains: number[]
    refinements: number[]
    damageName?: string
    enemyType?: EnemyTypeKind
}

/** @desc 把角色面板压成规则可读的「无条件部分」数值（单位与面板显示一致） */
const ruleStatsOf = (stats: AppPanel): RuleStats => ({
    atk: Math.round(stats.total.atk),
    hp: Math.round(stats.total.hp),
    def: Math.round(stats.total.def),
    recharge: stats.zones.recharge,
    offTuneBuildupRate: stats.zones.offTuneBuildupRate,
    tuneBreakBoost: Math.round(stats.zones.tuneBreakBoost),
    unisonBoonLayer: stats.zones.unisonBoonLayer,
    critRate: stats.zones.critRate,
    critDmg: stats.zones.critDmg
})

/**
 * @desc 能计入「无条件部分」面板的 Buff（`zoneCompare` 读到的数值来源）。
 *
 * 判定拆成三层，关键是**哪一层不需要面板**：
 * - 作用域覆盖该角色（与生效范围同口径）；
 * - 规则里**不含 `buffActive`** —— 它要「哪些 Buff 生效」这个结论，而结论又要读面板，互相递归；
 * - 除 `zoneCompare` 外的规则（链 / 阶 / 伤害名 / 敌人类型）在该条目上成立 —— 这些规则都不读面板。
 *
 * `zoneCompare` 规则本身在此**不参与判定**：正在求值的就是它，因此「带门槛的产层源」
 * （如「每层 +1 层、至多 4 层」的 `lt 4` 自封顶）照样进面板，再由 `statsOf` 把该 Buff 自身摘掉。
 * 带属性/类型条件的乘区条目与带引用的条目仍然排除（引用要读别人的面板，可能再触发规则判定）。
 */
const panelBuffsOf = (
    charIdx: number,
    entry: DamageEntry,
    candidates: readonly BuffInstance[],
    ctx: PanelContext
): BuffInstance[] => {
    const ruleCtx: RuleContext = {
        chains: ctx.chains,
        refinements: ctx.refinements,
        activeCharIdx: charIdx,
        ...(ctx.damageName !== undefined ? { damageName: ctx.damageName } : {}),
        ...(ctx.enemyType !== undefined ? { enemyType: ctx.enemyType } : {})
    }
    const eligible = (buff: BuffInstance): boolean => {
        if (!scopeMatches(buff, charIdx, isEffectEntry(entry))) return false
        const rules = buff.rules ?? []
        if (rules.some((rule) => rule.kind === 'buffActive')) return false
        return rules.every((rule) => rule.kind === 'zoneCompare' || ruleMet(rule, ruleCtx))
    }
    return candidates
        .filter(eligible)
        .map((buff) => ({ ...buff, zones: buff.zones.filter((zone) => !zone.condition && !zone.ref) }))
}

/** @desc 由「面板可计入 Buff 列表」算出角色面板（装备 + 这些 Buff 的不带条件/引用的乘区条目） */
const panelStatsOf = (charIdx: number, plain: BuffInstance[], deps: RuleEvalDeps): AppPanel | undefined => {
    const slot = deps.team[charIdx]
    const charInfo = slot?.character ? deps.charInfoMap[slot.character] : undefined
    if (!slot || !charInfo) return undefined
    const stats = computeCharacterStats(
        charInfo,
        slot.weapon,
        deps.weaponInfoMap[slot.weapon ?? ''] ?? null,
        deps.configState.characters[charIdx]?.echoes ?? [],
        plain,
        undefined
    )
    for (const zone of overrideZonesOf(plain, undefined)) applyZone(stats, zone.zoneId, zone.value, 'override')
    recomputeTotals(stats)
    return stats
}

/**
 * @desc 面板里能否「减掉自己」：加算写入直接减掉即可；但**覆盖写入**会改三维合计、
 * 连乘写入（`combine: 'multiply'`）不可逆 —— 这两类退回整表重算。
 */
const subtractSafeOf = (zone: BuffZoneValue): boolean =>
    !zone.override && ACTION_MAP.get(zone.zoneId)?.combine !== 'multiply'

/** @desc 从面板里摘掉自己：拷贝后逐条减法写回，再重算三维面板 */
const panelStatsWithoutZones = (base: AppPanel, zones: readonly BuffZoneValue[]): RuleStats => {
    const stats = clonePanel(base)
    for (const zone of zones) applyZone(stats, zone.zoneId, -zone.value)
    recomputeTotals(stats)
    return ruleStatsOf(stats)
}

/**
 * @desc 为一条伤害条目装配规则求值装置（面板按槽位懒算并缓存）。
 *
 * 缓存分两层：**基准面板**（某槽位，含全部可计入 Buff）每槽位只算一次；带 `excludeBuffId` 的
 * 结果按「槽位 + Buff id」再缓存一层 —— 逐 Buff 摘掉自己只是拷贝后做减法，不是重算面板。
 */
const entryRuleDepsOf = (
    entry: DamageEntry,
    candidates: readonly BuffInstance[],
    deps: RuleEvalDeps | undefined,
    profile: ConditionProfile,
    matchEntry = true
): EntryRuleDeps => {
    if (!deps) return {}
    const panelCtx: PanelContext = {
        chains: profile.chains,
        refinements: profile.refinements,
        ...(matchEntry ? { damageName: entry.displayName } : {}),
        ...(deps.enemyType !== undefined ? { enemyType: deps.enemyType } : {})
    }
    const plainCache = new Map<number, BuffInstance[]>()
    const baseCache = new Map<number, AppPanel | undefined>()
    const statsCache = new Map<string, RuleStats | undefined>()

    /** @desc 某槽位的面板可计入 Buff 列表（按槽位缓存） */
    const plainOf = (charIdx: number): BuffInstance[] => {
        const cached = plainCache.get(charIdx)
        if (cached) return cached
        const plain = panelBuffsOf(charIdx, entry, candidates, panelCtx)
        plainCache.set(charIdx, plain)
        return plain
    }

    /** @desc 基准面板（含全部可计入 Buff） */
    const baseOf = (charIdx: number): AppPanel | undefined => {
        if (!baseCache.has(charIdx)) baseCache.set(charIdx, panelStatsOf(charIdx, plainOf(charIdx), deps))
        return baseCache.get(charIdx)
    }

    /**
     * @desc 摘掉某 Buff 自身后的面板数值。
     *
     * 只有「面板真的把它算进去了」才需要摘：加算条目按 `activeZonesOf` 同口径过滤后直接减法，
     * 覆盖写入（改 `totalAtk/…`）与 `specialFinal2` 连乘则退回「重算一份不含它的面板」。
     */
    const statsWithout = (charIdx: number, base: AppPanel, excludeBuffId: string): RuleStats => {
        const own = plainOf(charIdx).find((buff) => buff.id === excludeBuffId)
        const ownZones = own?.zones.filter((zone) => !zone.ref && zone.value !== 0) ?? []
        const ownAdds = ownZones.filter((zone) => !zone.override)
        const ownOverrides = ownZones.filter((zone) => zone.override)
        if (ownOverrides.length === 0 && ownAdds.length === 0) return ruleStatsOf(base)
        if (ownOverrides.length === 0 && ownAdds.every(subtractSafeOf)) {
            return panelStatsWithoutZones(base, ownAdds)
        }
        const rest = plainOf(charIdx).filter((buff) => buff.id !== excludeBuffId)
        const rebuilt = panelStatsOf(charIdx, rest, deps)
        return ruleStatsOf(rebuilt ?? base)
    }

    return {
        ...(deps.enemyType !== undefined ? { enemyType: deps.enemyType } : {}),
        ...(matchEntry ? { damageName: entry.displayName } : {}),
        statsOf: (charIdx: number, excludeBuffId?: string): RuleStats | undefined => {
            const key = `${charIdx}|${excludeBuffId ?? ''}`
            if (statsCache.has(key)) return statsCache.get(key)
            const base = baseOf(charIdx)
            const value = !base
                ? undefined
                : excludeBuffId
                  ? statsWithout(charIdx, base, excludeBuffId)
                  : ruleStatsOf(base)
            statsCache.set(key, value)
            return value
        }
    }
}

/** @desc 组装规则求值上下文（链阶来自生效配置，条目上下文来自 `zoneCtx`） */
const ruleContextOf = (
    profile: ConditionProfile,
    charIdx: number,
    zoneCtx: { damageName?: string },
    deps: EntryRuleDeps
): RuleContext => ({
    chains: profile.chains,
    refinements: profile.refinements,
    activeCharIdx: charIdx,
    ...(zoneCtx.damageName !== undefined ? { damageName: zoneCtx.damageName } : {}),
    ...(deps.enemyType !== undefined ? { enemyType: deps.enemyType } : {}),
    ...(deps.statsOf ? { statsOf: deps.statsOf } : {})
})

/**
 * @desc 判定某个 Buff 的规则是否全部满足（引擎与「隐藏条件不匹配」筛选共用同一口径）。
 * `deps` 缺省（拿不到面板/敌人类型）时相关规则「不构成否定」，只有 `buffActive` 仍需 `activeOf`。
 *
 * `buffId` = 被判定 Buff 自己的 id：`zoneCompare` 用它把本 Buff 的乘区从面板里摘掉
 * （「每层 +1、至多 N 层」这类自封顶写法依赖这一点）。
 */
export function buffRulesMet(
    rules: BuffRule[] | undefined,
    profile: ConditionProfile,
    charIndex: number,
    ctx: { damageName?: string } = {},
    deps: EntryRuleDeps = {},
    activeOf?: (buffId: string) => boolean,
    buffId?: string
): boolean {
    return evaluateRules(rules, {
        ...ruleContextOf(profile, charIndex, ctx, deps),
        ...(buffId !== undefined ? { currentBuffId: buffId } : {}),
        ...(activeOf ? { activeOf } : {})
    })
}

/** @desc 条目是否绑定该 Buff（scope 按作用域匹配） */
const scopeMatches = (buff: BuffInstance, charIndex: number, isEffect: boolean): boolean => {
    if (buff.scope === 'all') return true
    if (buff.scope.length === 0) return isEffect && charIndex < 0
    return buff.scope.includes(charIndex)
}

/**
 * @desc 返回某伤害条目实际生效的 Buff 集（按范围 + Buff 级规则过滤），溯源模块复用同一口径。
 * `matchEntry=false` 时忽略条目级的属性/类型条件（用于角色级聚合面板，与旧行为一致）。
 */
export function getBoundBuffSets(
    entry: DamageEntry,
    charIndex: number,
    buffSets: BuffInstance[],
    damageEntryBuffSetIds: Record<string, string[]>,
    damageEntryDamageTypes: Record<string, string[]>,
    profile: ConditionProfile = DEFAULT_CONDITION_PROFILE,
    charInfoMap?: Record<string, CharacterInfo>,
    echoDescByEntry?: Record<string, string>,
    matchEntry = true,
    rulesDeps?: RuleEvalDeps
): BuffInstance[] {
    return boundBuffs(
        entry,
        charIndex,
        buffSets,
        damageEntryBuffSetIds,
        damageEntryDamageTypes,
        profile,
        charInfoMap,
        echoDescByEntry,
        matchEntry,
        rulesDeps
    )
}

/** @desc 绑定到该条目的 Buff 候选（只按绑定关系取，不做作用域 / 条件过滤；再按每个角色槽位分别激活） */
const entryCandidateBuffs = (
    entry: DamageEntry,
    buffSets: BuffInstance[],
    damageEntryBuffSetIds: Record<string, string[]>
): BuffInstance[] => {
    const boundIds = damageEntryBuffSetIds[entry.id] ?? []
    if (boundIds.length === 0) return []
    // 成员判定走 Set：这条在「条目 × Buff」的重算里是最内层循环，`includes` 是线性扫描
    const bound = new Set(boundIds)
    return buffSets.filter((b) => bound.has(b.id))
}

/**
 * @desc 某角色槽位在「本条目」下真正生效的 Buff：作用域匹配 + Buff 级规则（链/阶/伤害名/面板/敌人类型/依赖）。
 *
 * `buffActive` 依赖按**最小不动点**求值（`resolveActiveBuffIds`）：从一个都未生效出发反复激活，
 * 因此「A 需要 B、B 需要 A」这类脏数据会稳定落在「都不生效」上（创建期已禁止成环）。
 * 乘区条目自身的条件不在这里过滤 —— 由 activeZonesOf / refZonesOf / overrideZonesOf 逐条判定。
 *
 * `ignoreScope=true` 用于**目标侧乘区**的聚合（见 targetSideZonesOf）：层数挂在目标身上，
 * 不区分角色槽位，但仍然区分「特效专属」（空作用域只在特效条目上生效）。
 */
const activeBoundForChar = (
    candidates: readonly BuffInstance[],
    charIdx: number,
    isEffect: boolean,
    profile: ConditionProfile,
    ctx: { damageName?: string },
    deps: EntryRuleDeps,
    ignoreScope = false
): BuffInstance[] => {
    const scopeOk = (buff: BuffInstance): boolean =>
        ignoreScope ? scopeMatchesTargetSide(buff, isEffect) : scopeMatches(buff, charIdx, isEffect)
    const active = resolveActiveBuffIds(candidates, scopeOk, ruleContextOf(profile, charIdx, ctx, deps))
    return candidates.filter((buff) => active.has(buff.id))
}

/** @desc 目标侧聚合的作用域口径：只区分「特效专属 / 其余」，不区分具体角色槽位 */
const scopeMatchesTargetSide = (buff: BuffInstance, isEffect: boolean): boolean =>
    Array.isArray(buff.scope) && buff.scope.length === 0 ? isEffect : true

/** @desc 生效 Buff（引擎内部用：逐条作用写入面板） */
function boundBuffs(
    entry: DamageEntry,
    charIndex: number,
    buffSets: BuffInstance[],
    damageEntryBuffSetIds: Record<string, string[]>,
    damageEntryDamageTypes: Record<string, string[]>,
    profile: ConditionProfile,
    charInfoMap?: Record<string, CharacterInfo>,
    echoDescByEntry?: Record<string, string>,
    matchEntry = true,
    rulesDeps?: RuleEvalDeps
): BuffInstance[] {
    const candidates = entryCandidateBuffs(entry, buffSets, damageEntryBuffSetIds)
    const deps = entryRuleDepsOf(entry, candidates, rulesDeps, profile, matchEntry)
    return activeBoundForChar(
        candidates,
        charIndex,
        isEffectEntry(entry),
        profile,
        // matchEntry=false 时没有条目上下文：伤害名规则不构成否定（角色级聚合口径）
        matchEntry ? { damageName: entry.displayName } : {},
        deps
    )
}

/** @desc 编译侧入口：某条目在某角色槽位下真正生效的 Buff（作用域 + Buff 级规则 + 依赖闭包都算完） */
export function entryActiveBuffs(args: {
    entry: DamageEntry
    charIndex: number
    buffSets: readonly BuffInstance[]
    bindings: Readonly<Record<string, readonly string[]>>
    damageTypes: Readonly<Record<string, readonly string[]>>
    profile: ConditionProfile
}): BuffInstance[] {
    const bindings = Object.fromEntries(Object.entries(args.bindings).map(([key, ids]) => [key, [...ids]]))
    const damageTypes = Object.fromEntries(Object.entries(args.damageTypes).map(([key, ids]) => [key, [...ids]]))
    return boundBuffs(args.entry, args.charIndex, [...args.buffSets], bindings, damageTypes, args.profile)
}

/**
 * @desc 编译侧入口：某角色的**声骸词条**，按 `main_stats` / `sub_stats` 两组给出。
 *
 * - `mainStats`：各声骸主词条（含 cost 派生副主词条）
 * - `subStats`：各声骸副词条
 *
 * 武器副属性属于「基础数值」，走 `BaseStats.weapons[].substats`，不混进声骸词条。
 * 顺序与 `accumulateEchoes` 逐项一致（浮点累加顺序会体现在面板落值末位上）。
 */
export function entryStatsOf(args: { echoes: readonly EchoSlotConfig[] }): {
    mainStats: { key: string; value: string }[]
    subStats: { key: string; value: string }[]
} {
    const mainStats: { key: string; value: string }[] = []
    const subStats: { key: string; value: string }[] = []

    for (const echo of args.echoes) {
        if (echo.mainStat) mainStats.push({ key: echo.mainStat.type, value: String(echo.mainStat.value) })
        if (echo.secondMainStat) {
            mainStats.push({ key: echo.secondMainStat.type, value: String(echo.secondMainStat.value) })
        } else {
            const derived = SECOND_MAIN_STAT[echo.cost as keyof typeof SECOND_MAIN_STAT]
            if (derived) mainStats.push({ key: derived.label, value: String(derived.value) })
        }
    }
    for (const echo of args.echoes) {
        for (const sub of echo.substats) subStats.push({ key: sub.type, value: String(sub.value) })
    }

    return { mainStats, subStats }
}

/** @desc 武器副属性 → 词条（与声骸词条同构的 label 形态，归入 `BaseStats.weapons[].substats`） */
export function weaponStatsOf(weaponInfo: WeaponInfo | null): { key: string; value: string }[] {
    const substat = weaponInfo?.substat
    if (!substat) return []
    const raw = parseFloat(substat.value)
    const canonical = WEAPON_SUBSTAT_NAME_MAP[substat.name] ?? substat.name
    const value = SUBSTAT_DECIMAL_TO_PCT.has(canonical) && raw < 1 ? raw * 100 : raw
    return [{ key: canonical, value: String(value) }]
}

/** @desc 计算某个角色槽位某条目可见的完整贡献（装备 + 绑定且生效的 Buff 条目）。
 *  门槛判定（作用域 + 实例级硬性条件）由调用方先完成，此处只做乘区写入（含每条目自身的乘区条件）。
 *
 *  `formulaProfile='coefficient'` 用于**系数基类条目**（处决/响应/效应/偏谐系数直伤）：
 *  基础双暴与装备双暴都不计入（基准改 0% / 100%）—— 这类条目的双暴是它自己临时的一份，
 *  追加写入照常生效，只有引用写入被 `formulaAcceptsRef` 剔除
 *  （追加对它们有效，引用写入被 `formulaAcceptsRef` 剔除）。 */
function computeCharacterStats(
    charInfo: CharacterInfo,
    weaponName: string | null,
    weaponInfo: WeaponInfo | null,
    echoes: EchoSlotConfig[],
    boundBuffs: BuffInstance[],
    ctx?: ZoneCtx,
    formulaProfile: FormulaProfile = PROFILE_PANEL
): AppPanel {
    const panel = emptyPanel(formulaProfile)
    panel.base.atk = Math.round(charInfo.lv90BaseStats.atk + (weaponInfo?.lv90BaseAtk ?? 0))
    panel.base.hp = Math.round(charInfo.lv90BaseStats.hp)
    panel.base.def = Math.round(charInfo.lv90BaseStats.def)
    panel.zones.charLevel = DEFAULT_CHAR_LEVEL
    panel.zones.tuneBreakBoost = Math.round(charInfo.lv90BaseStats.tuneBreakBoost)

    const wSubValue = weaponInfo?.substat ? parseFloat(weaponInfo.substat.value) : 0
    const wSubName = weaponInfo?.substat?.name
    let wSubCanonicalName: string | undefined
    let wSubCanonicalValue = wSubValue
    if (wSubName) {
        wSubCanonicalName = WEAPON_SUBSTAT_NAME_MAP[wSubName] ?? wSubName
        if (SUBSTAT_DECIMAL_TO_PCT.has(wSubCanonicalName) && wSubValue < 1) {
            wSubCanonicalValue = wSubValue * 100
        }
    }
    accumulateEchoes(echoes, wSubCanonicalValue, wSubCanonicalName, panel, formulaProfile)

    // 一切皆 buff：绑定到该角色的 Buff 逐条作用于面板（作用级条件在此过滤）
    for (const z of activeZonesOf(boundBuffs, ctx)) {
        applyZone(panel, z.zoneId, z.value)
    }

    recomputeTotals(panel)
    panel.zones.tuneBreakBoost = Math.round(panel.zones.tuneBreakBoost)
    return panel
}

/** @desc 生效 Buff 的全部作用条目（引擎逐条写入面板的唯一出口） */
const collectZones = (buffs: BuffInstance[]): BuffZoneValue[] => buffs.flatMap((b) => b.zones)

/** @desc 乘区级条件求值上下文：伤害段上下文 + 链阶档位（`isEffect` / `damageName` 供 Buff 级规则使用） */
export interface ZoneCtx {
    chains: number[]
    refinements: number[]
    element?: string
    damageTypes?: string[]
    /** @desc 本条目是否效应伤害（目标侧规则的作用域口径） */
    isEffect?: boolean
    /** @desc 本条目显示名（伤害名规则用） */
    damageName?: string
}

/**
 * @desc 乘区自身条件是否满足（乘区级只允许 伤害类型/属性；Buff 级规则由 `buffRulesMet` 统一把关）。
 * 除引擎逐条写入外，**溯源**（`damage-trace` 的来源列表）也复用同一判据：条件不满足的乘区既不计入数值，
 * 也不得列为来源（否则「来源之和 = 乘区数值」这条不变式会被破坏）。
 */
export const zoneConditionMet = (zone: { condition?: BuffCondition }, ctx: ZoneCtx): boolean =>
    evaluateCondition(zone.condition, {
        ...(ctx.element !== undefined ? { element: ctx.element } : {}),
        ...(ctx.damageTypes !== undefined ? { damageTypes: ctx.damageTypes } : {})
    })

/**
 * @desc 生效 Buff 提供的直接贡献乘区（跳过引用/覆盖/零值；乘区条件不满足者逐条剔除）。
 * 同一乘区可有多条：`if (链阶硬门槛满足) { 各条目各自 add if 自身条件满足 }` —— 满足的全部相加。
 *
 * 系数基类条目的双暴是它自己临时的一份（`formulaProfile`），因此**追加写入同样合法** ——
 * 不需要任何「系数条目上双暴不生效」的 gate（决议 D2）。
 */
const activeZonesOf = (buffs: BuffInstance[], ctx?: ZoneCtx): { zoneId: string; value: number }[] =>
    collectZones(buffs).flatMap((z) =>
        !z.ref && !z.override && z.value !== 0 && (!ctx || zoneConditionMet(z, ctx))
            ? [{ zoneId: z.zoneId as string, value: z.value }]
            : []
    )

/**
 * @desc 生效 Buff 里带引用标记的乘区（转模：稍后按面板解析；乘区条件不满足者剔除）。
 * 系数口径下双暴不接受引用写入（`formulaAcceptsRef`，决议 D24）：那种面板是条目临时的一份，
 * 把别的面板搬过来对它没有意义。
 */
const refZonesOf = (
    buffs: BuffInstance[],
    ctx?: ZoneCtx,
    formulaProfile: FormulaProfile = PROFILE_PANEL
): {
    zoneId: string
    ref: ZoneRef
    buffId: string
    zoneIndex: number
}[] =>
    buffs.flatMap((b) =>
        b.zones.flatMap((z, zoneIndex) =>
            z.ref &&
            !ZONE_NO_REF_IDS.has(z.zoneId) &&
            (!ctx || zoneConditionMet(z, ctx)) &&
            formulaAcceptsRef(formulaProfile, z.zoneId)
                ? [{ zoneId: z.zoneId as string, ref: z.ref, buffId: b.id, zoneIndex }]
                : []
        )
    )

/**
 * @desc 目标侧乘区合计（目前只有集谐·干涉层数）：挂在目标/怪物身上，**全队共用一份**。
 *
 * 与 `activeZonesOf` 的区别只有作用域：目标侧不看 buff 指向哪个角色槽位 ——
 * 一条「作用域=角色1」的集谐 buff 也照样给全队提供层数，因此不存在「某某角色的集谐干涉层数」。
 * 其余口径完全一致：Buff 级规则按 `charIdx = -1`（无角色上下文）判定、
 * 乘区级条件按本条目属性/类型判定；覆盖条目取最后一条覆盖值（同 applyZone 的覆盖语义）。
 */
export function targetSideZonesOf(
    candidates: readonly BuffInstance[],
    profile: ConditionProfile,
    zoneCtx: ZoneCtx,
    deps: EntryRuleDeps = {}
): { zoneId: string; value: number }[] {
    const sums = new Map<string, number>()
    const overrides = new Map<string, number>()
    for (const write of targetSideWritesOf(candidates, profile, zoneCtx, deps)) {
        if (write.write === 'override') overrides.set(write.applyTo, write.value)
        else sums.set(write.applyTo, (sums.get(write.applyTo) ?? 0) + write.value)
    }
    const out: { zoneId: string; value: number }[] = []
    for (const [zoneId, value] of sums) out.push({ zoneId, value: overrides.get(zoneId) ?? value })
    for (const [zoneId, value] of overrides) if (!sums.has(zoneId)) out.push({ zoneId, value })
    return out
}

/**
 * @desc 目标侧落值的逐 Buff 明细（口径与 `targetSideZonesOf` 完全一致）。
 *
 * 编译器把它压进 `activated_buffs`，计算核按作用所属侧分派 —— 目标侧落值与角色侧落值同表承载。
 */
export const targetSideWritesOf = (
    candidates: readonly BuffInstance[],
    profile: ConditionProfile,
    zoneCtx: ZoneCtx,
    deps: EntryRuleDeps = {}
): { buffId: string; applyTo: string; value: number; write: 'add' | 'override' }[] => {
    const active = resolveActiveBuffIds(
        candidates,
        (buff) => scopeMatchesTargetSide(buff, zoneCtx.isEffect ?? false),
        ruleContextOf(profile, -1, zoneCtx, deps)
    )
    const out: { buffId: string; applyTo: string; value: number; write: 'add' | 'override' }[] = []
    for (const buff of candidates) {
        if (!active.has(buff.id)) continue
        for (const z of buff.zones) {
            if (!TARGET_SIDE_ZONE_IDS.has(z.zoneId) || z.ref) continue
            if (!zoneConditionMet(z, zoneCtx)) continue
            if (z.value === 0) continue
            out.push({
                buffId: buff.id,
                applyTo: z.zoneId as string,
                value: z.value,
                write: z.override ? 'override' : 'add'
            })
        }
    }
    return out
}

/**
 * @desc 构建目标面板：敌人配置初值 + Buff 对目标侧作用的写入。
 *
 * 与角色面板同构（都按条目构建）：目标侧不看 Buff 指向哪个角色槽位 —— 一条「作用域=角色1」的
 * 集谐 buff 也照样给全队提供层数，因此不存在「某某角色的集谐干涉层数」。
 */
export const buildTargetPanel = (
    candidates: readonly BuffInstance[],
    profile: ConditionProfile,
    zoneCtx: ZoneCtx,
    enemy: ConfigState['enemy'],
    deps: EntryRuleDeps = {}
): TargetPanel => {
    const panel: TargetPanel = {
        scalars: {
            defense: enemy.defense,
            dmgReduction: enemy.dmgReduction,
            coefficient: TUNE_COEFF_MAP[enemy.type] ?? TUNE_COEFF_FALLBACK
        },
        maps: { resistance: { ...enemy.resistances } },
        text: { type: enemy.type },
        zones: {}
    }
    for (const { zoneId, value } of targetSideZonesOf(candidates, profile, zoneCtx, deps)) {
        panel.zones[zoneId] = value
    }
    return panel
}

/** @desc 取目标侧某乘区的合计值（读不到即 0） */
export const targetSideValueOf = (
    candidates: readonly BuffInstance[],
    profile: ConditionProfile,
    zoneCtx: ZoneCtx,
    zoneId: string,
    deps: EntryRuleDeps = {}
): number => targetSideZonesOf(candidates, profile, zoneCtx, deps).find((z) => z.zoneId === zoneId)?.value ?? 0

/**
 * @desc 目标侧乘区的来源 Buff（溯源用）：不做作用域过滤，其余口径与 `getBoundBuffSets` 一致。
 * 集谐层数的来源可能挂在别的角色身上，只列「本段所属角色」的 buff 会漏掉它们。
 */
export function getTargetSideSourceBuffs(
    entry: DamageEntry,
    buffSets: BuffInstance[],
    damageEntryBuffSetIds: Record<string, string[]>,
    damageEntryDamageTypes: Record<string, string[]>,
    profile: ConditionProfile = DEFAULT_CONDITION_PROFILE,
    charInfoMap?: Record<string, CharacterInfo>,
    echoDescByEntry?: Record<string, string>,
    matchEntry = true,
    rulesDeps?: RuleEvalDeps
): BuffInstance[] {
    const candidates = entryCandidateBuffs(entry, buffSets, damageEntryBuffSetIds)
    const deps = entryRuleDepsOf(entry, candidates, rulesDeps, profile, matchEntry)
    return activeBoundForChar(
        candidates,
        -1,
        isEffectEntry(entry),
        profile,
        matchEntry ? { damageName: entry.displayName } : {},
        deps,
        true
    )
}

/**
 * @desc 该 Buff 对某个伤害条目**是否还有任何贡献**（拉表用：属性/类型条件不满足的格子应判为不可勾）。
 *
 * 条件分层之后，**属性/类型条件挂在乘区条目上**（`BuffZoneValue.condition`），Buff 级规则在 `rules`。
 * 表格若只看其中一层，就会出现「条件不满足、格子却仍可勾选」的 bug。
 *
 * 口径与引擎 `activeZonesOf` / `refZonesOf` 完全一致（同一套 zoneConditionMet）：
 * 只要**存在至少一条**乘区条目「自身条件满足 且 值/引用/覆盖能生效」，就算有贡献。
 * 因此「一条不匹配 + 一条无条件」仍然算有贡献（引擎确实会把无条件那条计入），不会误判为不可用。
 *
 * 本函数只用于**界面判定**（拿不到队伍/配置面板）：`buffActive` 规则按「引用项视为存活」判定，
 * 面板 / 敌人类型 / 伤害名规则缺上下文时「不构成否定」。
 */
export const buffContributesToEntry = (
    buff: BuffInstance,
    ctx: { element?: string; damageTypes?: string[]; damageName?: string },
    profile: ConditionProfile = DEFAULT_CONDITION_PROFILE,
    charIndex = -1,
    deps: EntryRuleDeps = {}
): boolean => {
    const rulesOk = buffRulesMet(
        buff.rules,
        profile,
        charIndex,
        ctx.damageName !== undefined ? { damageName: ctx.damageName } : {},
        deps,
        () => true,
        buff.id
    )
    if (!rulesOk) return false
    const zoneCtx: ZoneCtx = {
        chains: profile.chains,
        refinements: profile.refinements,
        ...(ctx.element !== undefined ? { element: ctx.element } : {}),
        ...(ctx.damageTypes !== undefined ? { damageTypes: ctx.damageTypes } : {})
    }
    return collectZones([buff]).some((z) => {
        if (!zoneConditionMet(z, zoneCtx)) return false
        if (ZONE_NO_REF_IDS.has(z.zoneId) && z.ref) return z.value !== 0
        if (z.ref) return true
        return z.value !== 0 || !!z.override
    })
}

/**
 * @desc 拉表格子「未达门槛」判定装置：为**一条伤害条目**装配一次规则求值器，之后逐 Buff 判定其 Buff 级规则。
 *
 * 与引擎同口径：候选集 = 该条目**当前已绑定**的 Buff —— 面板（`zoneCompare` 读的「无条件部分」）
 * 与生效集合（`buffActive` 依赖）都只由它们组成，等于「这一段伤害当下」的门槛状态。
 *
 * 必须「一次装配、多次判定」：一条行有几十上百列，逐格重建面板 + 生效集合会把整表拖到不可用。
 */
export function createEntryRuleMatcher(args: {
    entry: DamageEntry
    /** @desc 该条目已绑定的 Buff（引擎同口径的候选集） */
    boundBuffs: readonly BuffInstance[]
    profile: ConditionProfile
    deps: RuleEvalDeps
}): (buff: BuffInstance) => boolean {
    const { entry, profile, deps } = args
    const charIdx = deps.team.findIndex((slot) => slot.character === entry.character)
    /** @desc 条目上下文（伤害名规则用；引擎 `zoneCtx` 同口径） */
    const entryCtx = { damageName: entry.displayName }
    const ruleDeps = entryRuleDepsOf(entry, args.boundBuffs, deps, profile)
    const ctx = ruleContextOf(profile, charIdx, entryCtx, ruleDeps)
    const active = resolveActiveBuffIds(args.boundBuffs, () => true, ctx)
    const activeOf = (buffId: string): boolean => active.has(buffId)
    return (buff) => buffRulesMet(buff.rules, profile, charIdx, entryCtx, ruleDeps, activeOf, buff.id)
}

/**
 * @desc 生效 Buff 里带覆盖标记的乘区（覆盖优先于一切：在最后直接替换该乘区合计值；乘区条件不满足者剔除）。
 * 同一乘区跨 Buff 出现多个覆盖时，按 Buff 进入计算的顺序依次写入 —— 后进入者最终生效。
 */
const overrideZonesOf = (buffs: BuffInstance[], ctx?: ZoneCtx): { zoneId: string; value: number }[] =>
    collectZones(buffs).flatMap((z) =>
        z.override && !z.ref && z.value !== 0 && (!ctx || zoneConditionMet(z, ctx))
            ? [{ zoneId: z.zoneId as string, value: z.value }]
            : []
    )

/** @desc 效应系数条目的基值由效应基础值写入面板 */
const withEffectCoeffBase = (entry: DamageEntry, panel: AppPanel): void => {
    if (!hasEffectCoeffBase(entry)) return
    panel.zones[EFFECT_COEFF_ACTION] = (panel.zones[EFFECT_COEFF_ACTION] ?? 0) + EFFECT_BASE_VALUE
}

// ── 引用转模：按「本条目可见面板」解析（写入口径统一走 applyZone）──

/**
 * @desc 读取来源 `sourceId` 时，哪些「引用写入目标」作用会改变其读数。
 *
 * 依赖声明在 `REF_SOURCE_MAP` 的 `readDeps`（与来源定义同处，见 `src/knowledge/core/refs.ts`），
 * 这里只做读取；未声明的来源退化为只依赖自身同名写入。
 */
const refReadDepsOf = (sourceId: string): readonly string[] => {
    const source = REF_SOURCE_MAP.get(sourceId)
    if (!source) return []
    return source.readDeps?.map(String) ?? [sourceId]
}

/** @desc 一条待解析的引用：owner 槽位、写入目标、来源槽位与来源作用。 */
interface RefNode {
    slot: number
    buffId: string
    zoneIndex: number
    zoneId: string
    ref: ZoneRef
    sourceSlot: number
    sourceId: string
}

/**
 * @desc 强连通分量（Tarjan）。返回顺序即**依赖优先**的拓扑序：依赖（被读的一方）在前、被依赖方在后。
 *
 * `edges[v]` = 节点 v 的依赖（v 读数受其影响、必须在其之前解析的节点）。
 */
const stronglyConnectedComponents = (n: number, edges: readonly (readonly number[])[]): number[][] => {
    let index = 0
    const indices = new Array<number>(n).fill(-1)
    const low = new Array<number>(n).fill(0)
    const onStack = new Array<boolean>(n).fill(false)
    const stack: number[] = []
    const sccs: number[][] = []
    const dfs = (v: number): void => {
        indices[v] = low[v] = index++
        stack.push(v)
        onStack[v] = true
        for (const w of edges[v]) {
            if (indices[w] === -1) {
                dfs(w)
                low[v] = Math.min(low[v], low[w])
            } else if (onStack[w]) {
                low[v] = Math.min(low[v], indices[w])
            }
        }
        if (low[v] === indices[v]) {
            const scc: number[] = []
            let w: number
            do {
                w = stack.pop()!
                onStack[w] = false
                scc.push(w)
            } while (w !== v)
            sccs.push(scc)
        }
    }
    for (let v = 0; v < n; v++) if (indices[v] === -1) dfs(v)
    return sccs
}

/**
 * @desc 被引用角色槽位的**基准面板**（装备/词条 + 字面量 Buff + 覆盖），不含引用。
 * 引用一律由 `resolveEntryRefs` 按依赖序追加写入，此处只负责静态部分。
 */
function referencedBasePanel(
    refIdx: number,
    entry: DamageEntry,
    candidates: BuffInstance[],
    profile: ConditionProfile,
    ctx: ZoneCtx,
    team: CharSlot[],
    configState: ConfigState,
    charInfoMap: Record<string, CharacterInfo>,
    weaponInfoMap: Record<string, WeaponInfo>,
    deps: EntryRuleDeps
): AppPanel {
    const slot = team[refIdx]
    if (!slot?.character || !charInfoMap[slot.character]) return emptyPanel(PROFILE_PANEL)
    const bound = activeBoundForChar(candidates, refIdx, isEffectEntry(entry), profile, ctx, deps)
    const panel = computeCharacterStats(
        charInfoMap[slot.character],
        slot.weapon,
        weaponInfoMap[slot.weapon ?? ''] ?? null,
        configState.characters[refIdx]?.echoes ?? [],
        bound,
        ctx
    )
    for (const z of overrideZonesOf(bound, ctx)) applyZone(panel, z.zoneId, z.value, 'override')
    recomputeTotals(panel)
    return panel
}

/**
 * @desc 按属性依赖**拓扑排序**解析本条目可见的全部引用，返回出伤槽位最终面板与转模数值。
 *
 * 口径：**伤害是当下的，buff 也是当下的** —— 被引用角色的面板只由**绑定到本条目**的 Buff 组成。
 * 引用链按依赖顺序解析：
 * 「甲引乙、乙引丙」时甲读取的是乙**含引用**的完整面板。实现：
 *
 * 1. 收集出伤槽位 + 被引用槽位（递归闭包）的全部引用节点；
 * 2. 按 `refReadDepsOf` 建依赖边（写 `totalAtk` 影响读 `totalAtk`/`baseAtk` 的一方，跨槽位同理）；
 * 3. Tarjan 找强连通分量、按依赖序解析，每写一条 `applyZone` 后 `recomputeTotals`；
 * 4. 环（含自引用，如 `atkPct ← totalAtk`）回退到**环开始前的快照**读数，禁止自反馈；
 * 5. 出伤槽位的覆盖最后应用（覆盖恒胜出），被引用槽位覆盖仍在其基准面板里。
 */
function resolveEntryRefs(input: {
    charIndex: number
    ownStats: AppPanel
    boundBuffs: BuffInstance[]
    entry: DamageEntry
    candidates: BuffInstance[]
    profile: ConditionProfile
    zoneCtx: ZoneCtx
    formulaProfile: FormulaProfile
    target: TargetPanel
    team: CharSlot[]
    configState: ConfigState
    charInfoMap: Record<string, CharacterInfo>
    weaponInfoMap: Record<string, WeaponInfo>
    deps: EntryRuleDeps
}): { panel: AppPanel; refValues: Map<string, number>; slotBounds: Map<number, BuffInstance[]> } {
    const {
        charIndex,
        ownStats,
        boundBuffs,
        entry,
        candidates,
        profile,
        zoneCtx,
        formulaProfile,
        target,
        team,
        configState,
        charInfoMap,
        weaponInfoMap,
        deps
    } = input

    // 1. 收集引用节点：出伤槽位 + 被引用槽位的递归闭包（`slotBounds` 兼作「已收集」去重）
    const nodes: RefNode[] = []
    const slotBounds = new Map<number, BuffInstance[]>()
    const collectSlot = (slot: number): void => {
        if (slotBounds.has(slot)) return
        const bound =
            slot === charIndex
                ? boundBuffs
                : activeBoundForChar(candidates, slot, isEffectEntry(entry), profile, zoneCtx, deps)
        slotBounds.set(slot, bound)
        const refFormulaProfile: FormulaProfile = slot === charIndex ? formulaProfile : PROFILE_PANEL
        for (const { zoneId, ref, buffId, zoneIndex } of refZonesOf(bound, zoneCtx, refFormulaProfile)) {
            const sourceSlot = ref.characterIdx < 0 ? charIndex : ref.characterIdx
            nodes.push({ slot, buffId, zoneIndex, zoneId, ref, sourceSlot, sourceId: ref.zoneId })
            if (sourceSlot !== charIndex) collectSlot(sourceSlot)
        }
    }
    collectSlot(charIndex)

    // 2. 涉及槽位的基准面板（出伤槽位用克隆的静态面板，引用写入都落在这份克隆上）
    const panels = new Map<number, AppPanel>()
    panels.set(charIndex, clonePanel(ownStats))
    for (const slot of slotBounds.keys()) {
        if (slot === charIndex) continue
        panels.set(
            slot,
            referencedBasePanel(
                slot,
                entry,
                candidates,
                profile,
                zoneCtx,
                team,
                configState,
                charInfoMap,
                weaponInfoMap,
                deps
            )
        )
    }

    // 3. 依赖边：节点 i 依赖节点 j，当且仅当 j 写进 i 的来源槽位、且 j 的写入目标会影响 i 的来源读数
    const n = nodes.length
    const edges: number[][] = nodes.map((node) => {
        const affected = refReadDepsOf(node.sourceId)
        const depsOf: number[] = []
        for (let j = 0; j < n; j++) {
            const m = nodes[j]
            if (m.slot === node.sourceSlot && affected.includes(m.zoneId)) depsOf.push(j)
        }
        return depsOf
    })

    // 4. 按依赖序解析；环（多节点或自引用）回退到环开始前的快照
    const refValues = new Map<string, number>()
    for (const scc of stronglyConnectedComponents(n, edges)) {
        const isCycle = scc.length > 1 || edges[scc[0]].includes(scc[0])
        const readPanel = isCycle
            ? new Map([...panels].map(([slot, panel]) => [slot, clonePanel(panel)] as const))
            : panels
        for (const idx of scc) {
            const node = nodes[idx]
            const resolved = resolveRefValue(node.ref, readPanel.get(node.sourceSlot)!, target)
            if (node.slot === charIndex) refValues.set(`${node.buffId}#${node.zoneIndex}`, resolved)
            if (resolved === 0) continue
            applyZone(panels.get(node.slot)!, node.zoneId, resolved)
            recomputeTotals(panels.get(node.slot)!)
        }
    }

    // 5. 出伤槽位覆盖最后应用（覆盖恒胜出）
    const panel = panels.get(charIndex)!
    for (const z of overrideZonesOf(boundBuffs, zoneCtx)) {
        applyZone(panel, z.zoneId, z.value, 'override')
    }
    return { panel, refValues, slotBounds }
}

// ── main entry point ──

/** @desc 一条 Buff 乘区对某个伤害条目的未解析落值（引用仍保留为 ZoneRef） */
export interface EntryEffectWrite {
    buffId: string
    applyTo: string
    write: 'add' | 'override'
    /** @desc 非引用时的字面量 */
    value?: number
    /** @desc 引用写入的原始描述 */
    ref?: ZoneRef
    /** @desc 原 Buff 内 zones 下标，用于查找已解析引用值 */
    zoneIndex: number
}

/** @desc 一条 Buff 乘区对某个伤害条目的已解析落值（`kind` 区分来源） */
export interface EntryZoneWrite {
    buffId: string
    applyTo: string
    value: number
    write: 'add' | 'override'
    kind: 'literal' | 'ref' | 'override'
}

/**
 * @desc 生效 Buff 对某角色面板的未解析落值：字面量与引用都保留，供编译器生成动态引用。
 *
 * 乘区条件 / 引用资格在这里过滤；引用数值由计算核在结算时解析。
 */
export const entryEffectWritesOf = (
    buffs: readonly BuffInstance[],
    ctx?: ZoneCtx,
    formulaProfile: FormulaProfile = PROFILE_PANEL
): EntryEffectWrite[] => {
    const out: EntryEffectWrite[] = []
    for (const buff of buffs) {
        buff.zones.forEach((zone, zoneIndex) => {
            const applyTo = zone.zoneId as string
            if (TARGET_SIDE_ZONE_IDS.has(applyTo)) return
            if (zone.ref) {
                if (ZONE_NO_REF_IDS.has(zone.zoneId) || !formulaAcceptsRef(formulaProfile, applyTo)) return
                if (ctx && !zoneConditionMet(zone, ctx)) return
                out.push({ buffId: buff.id, applyTo, write: 'add', ref: zone.ref, zoneIndex })
                return
            }
            if (zone.value === 0 || (ctx && !zoneConditionMet(zone, ctx))) return
            out.push({
                buffId: buff.id,
                applyTo,
                write: zone.override ? 'override' : 'add',
                value: zone.value,
                zoneIndex
            })
        })
    }
    return out
}

/** @desc 生效 Buff 对角色面板的已解析落值（含引用结果，带 Buff id 供溯源） */
export const entryZoneWritesOf = (
    buffs: readonly BuffInstance[],
    ctx?: ZoneCtx,
    formulaProfile: FormulaProfile = PROFILE_PANEL,
    refValues?: ReadonlyMap<string, number>
): EntryZoneWrite[] => {
    const out: EntryZoneWrite[] = []
    for (const write of entryEffectWritesOf(buffs, ctx, formulaProfile)) {
        if (write.ref) {
            const value = refValues?.get(`${write.buffId}#${write.zoneIndex}`)
            if (value === undefined || value === 0) continue
            out.push({ buffId: write.buffId, applyTo: write.applyTo, value, write: 'add', kind: 'ref' })
            continue
        }
        out.push({
            buffId: write.buffId,
            applyTo: write.applyTo,
            value: write.value ?? 0,
            write: write.write,
            kind: write.write === 'override' ? 'override' : 'literal'
        })
    }
    return out
}

/**
 * @desc 一条伤害条目的**全部语义解析结果**（面板 + 目标面板 + 伤害类型 + 生效 Buff + 转模数值）。
 *
 * 计算核门面与编译器（`compile.ts`）共用这一处：编译器把同样的面板压成
 * `GeneralTable` 交给计算核，两侧口径因此不会漂移。
 */
export interface EntryResolution {
    damageTypes: string[]
    profile: FormulaProfile
    zoneCtx: ZoneCtx
    /** @desc 绑定到本条目的候选 Buff（未做作用域/规则过滤） */
    candidates: BuffInstance[]
    /** @desc 对出伤角色槽位真正生效的 Buff */
    boundBuffs: BuffInstance[]
    /** @desc 本条目可见的角色面板（含装备、词条、生效 Buff、转模写入与覆盖） */
    panel: AppPanel
    /** @desc 本条目可见的目标面板 */
    target: TargetPanel
    /** @desc 角色侧落值（含引用与覆盖，带 Buff id） */
    writes: EntryZoneWrite[]
    /** @desc 目标侧落值（集谐层数等，带 Buff id） */
    targetWrites: { buffId: string; applyTo: string; value: number; write: 'add' | 'override' }[]
    /** @desc 转模乘区的实际数值：键 `${buffId}#${zoneIndex}` */
    refValues: Map<string, number>
    /** @desc 出伤槽位与被引用槽位的生效 Buff 集合 */
    slotBounds: Map<number, BuffInstance[]>
    /** @desc 条目缺少角色或角色数据（非效应条目）：引擎给占位结果 */
    stub: boolean
}

export const createResolveMemo = (ctx: RefResolveContext) => {
    const cache = new Map<string, EntryResolution>()
    /** @desc 声骸技能文案（`buildEchoDescByEntry` 只按角色取首位声骸，故按角色缓存一次） */
    const echoDescByChar = new Map<string, string>()
    const echoDescOf = (entry: DamageEntry): Record<string, string> => {
        if (entry.skillType !== SKILL_TYPE_ECHO || !entry.character) return {}
        let desc = echoDescByChar.get(entry.character)
        if (desc === undefined) {
            desc = buildEchoDescByEntry([entry], ctx.team, ctx.echoSkillText ?? {})[entry.id] ?? ''
            echoDescByChar.set(entry.character, desc)
        }
        return desc ? { [entry.id]: desc } : {}
    }
    /** @desc 候选 Buff 与「是否读伤害名」只取决于勾选集合，按勾选集合缓存一次 */
    const preparedCache = new Map<string, { candidates: BuffInstance[]; idKey: string; nameSensitive: boolean }>()
    const preparedOf = (entry: DamageEntry) => {
        const boundKey = (ctx.damageEntryBuffSetIds[entry.id] ?? []).join(',')
        const known = preparedCache.get(boundKey)
        if (known) return known
        const candidates = entryCandidateBuffs(entry, ctx.buffSets, ctx.damageEntryBuffSetIds)
        const prepared = {
            candidates,
            idKey: candidates.map((buff) => buff.id).join(','),
            nameSensitive: candidates.some((buff) => (buff.rules ?? []).some((rule) => rule.kind === 'damageNameRegex'))
        }
        preparedCache.set(boundKey, prepared)
        return prepared
    }
    const resolve = (entry: DamageEntry): EntryResolution => {
        const { idKey, nameSensitive } = preparedOf(entry)
        const damageTypes = resolveDamageTypes(entry, ctx.damageEntryDamageTypes, ctx.charInfoMap, echoDescOf(entry))
        const key = [
            entry.character ?? '',
            formulaOf(entry),
            entry.damageElement,
            damageTypes.join('|'),
            nameSensitive ? entry.displayName : '',
            idKey
        ].join('\u0000')

        const cached = cache.get(key)
        if (cached) return { ...cached, panel: clonePanel(cached.panel) }
        const resolved = resolveEntry(entry, ctx)
        // 缓存里存**克隆**：返回出去的面板会被 `resolveEntry` 的调用方折进元素/类型加成，
        // 直接把同一个对象存进缓存，第二次命中就会带着上一条目累加过的 `bonusDmg`。
        cache.set(key, { ...resolved, panel: clonePanel(resolved.panel) })
        return resolved
    }
    return { resolve }
}

/** @desc 解析一条伤害条目（引擎与编译器共用的唯一来源） */
export function resolveEntry(entry: DamageEntry, ctx: RefResolveContext): EntryResolution {
    const charName = entry.character
    const charIndex = ctx.team.findIndex((s) => s.character === charName)
    const weaponName = charIndex >= 0 ? (ctx.team[charIndex]?.weapon ?? null) : null
    const weaponInfo = ctx.weaponInfoMap[weaponName ?? ''] ?? null
    const echoes = charIndex >= 0 ? (ctx.configState.characters[charIndex]?.echoes ?? []) : []
    const echoDescByEntry = buildEchoDescByEntry([entry], ctx.team, ctx.echoSkillText ?? {})
    const damageTypes = resolveDamageTypes(entry, ctx.damageEntryDamageTypes, ctx.charInfoMap, echoDescByEntry)
    const zoneCtx: ZoneCtx = {
        chains: ctx.conditionProfile.chains,
        refinements: ctx.conditionProfile.refinements,
        element: entry.damageElement,
        damageTypes,
        isEffect: isEffectEntry(entry),
        damageName: entry.displayName
    }
    const candidates = entryCandidateBuffs(entry, ctx.buffSets, ctx.damageEntryBuffSetIds)
    const formulaProfile: FormulaProfile = FORMULAS[formulaOf(entry)].profile
    const enemy = ctx.configState.enemy
    /** @desc Buff 级规则的固定装置（敌人类型来自工程配置；面板按条目现算） */
    const ruleDeps: RuleEvalDeps = {
        team: [...ctx.team],
        configState: ctx.configState,
        charInfoMap: ctx.charInfoMap,
        weaponInfoMap: ctx.weaponInfoMap,
        ...(enemy?.type ? { enemyType: enemy.type } : {})
    }
    const entryRuleDeps = entryRuleDepsOf(entry, candidates, ruleDeps, ctx.conditionProfile)
    const boundBuffs = activeBoundForChar(
        candidates,
        charIndex,
        isEffectEntry(entry),
        ctx.conditionProfile,
        zoneCtx,
        entryRuleDeps
    )
    const charInfo = charName ? ctx.charInfoMap[charName] : undefined

    let partialStats: AppPanel
    if (charInfo) {
        partialStats = computeCharacterStats(
            charInfo,
            weaponName,
            weaponInfo,
            echoes,
            boundBuffs,
            zoneCtx,
            formulaProfile
        )
    } else {
        partialStats = emptyPanel(formulaProfile)
        for (const z of activeZonesOf(boundBuffs, zoneCtx)) {
            applyZone(partialStats, z.zoneId, z.value)
        }
        recomputeTotals(partialStats)
    }
    withEffectCoeffBase(entry, partialStats)

    const target = buildTargetPanel(candidates, ctx.conditionProfile, zoneCtx, ctx.configState.enemy, ruleDeps)

    // 引用（转模）按属性依赖拓扑解析：出伤槽位 + 被引用槽位一份面板，引用链一次性解到底
    const { panel, refValues, slotBounds } = resolveEntryRefs({
        charIndex,
        ownStats: partialStats,
        boundBuffs,
        entry,
        candidates,
        profile: ctx.conditionProfile,
        zoneCtx,
        formulaProfile,
        target,
        team: ctx.team,
        configState: ctx.configState,
        charInfoMap: ctx.charInfoMap,
        weaponInfoMap: ctx.weaponInfoMap,
        deps: entryRuleDeps
    })

    const stub = !isEffectEntry(entry) && (!charName || !charInfo || charIndex < 0)
    return {
        damageTypes,
        profile: formulaProfile,
        zoneCtx,
        candidates,
        boundBuffs,
        panel,
        target,
        writes: entryZoneWritesOf(boundBuffs, zoneCtx, formulaProfile, refValues),
        targetWrites: targetSideWritesOf(candidates, ctx.conditionProfile, zoneCtx, ruleDeps),
        refValues,
        slotBounds,
        stub
    }
}

export interface RefResolveContext {
    buffSets: BuffInstance[]
    damageEntryBuffSetIds: Record<string, string[]>
    /** @desc 可选的显式伤害类型映射；条目自身带 damageTypes 时优先读条目 */
    damageEntryDamageTypes?: Record<string, string[]>
    configState: ConfigState
    team: CharSlot[]
    charInfoMap: Record<string, CharacterInfo>
    weaponInfoMap: Record<string, WeaponInfo>
    conditionProfile: ConditionProfile
    /** @desc 声骸技能文案索引（伤害类型推导规则2）；缺省 = 规则2 不参与 */
    echoSkillText?: Record<string, string>
}

/**
 * @desc 某条目上「引用（转模）乘区」的**实际数值**：键为 `${buffId}#${zoneIndex}`（`BuffInstance.zones` 下标）。
 *
 * 溯源只展示**结果**，不展示转模过程（不做「攻击白值 超出2000 每100→5 ≤30」这类规则文案），
 * 但结果必须与引擎逐条目结算写进乘区的数值完全相同 —— 因此这里刻意复用引擎同一条链路
 * （`entryBound` → 本条目可见面板 → `resolveRefValue`），而不是在溯源里另算一遍公式。
 */
export const resolveRefZoneValues = (entry: DamageEntry, ctx: RefResolveContext): Map<string, number> =>
    resolveEntry(entry, ctx).refValues
