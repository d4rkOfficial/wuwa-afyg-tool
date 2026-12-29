/**
 * @desc 计算门面：**工具箱只做「编译 + 结果物化」，数值全部由内核给**。
 *
 * 流程：工程状态 → `GeneralTable`（编译，角色白值 / 武器 / 声骸 / 敌人全部编译成 buff）
 * → `CoconutCore.compute`（内核算面板与数值）→ 用内核产出的面板/乘区物化 `ResultEntry`。
 *
 * 为什么物化还留在工具箱：`ResultEntry` 是界面契约（倍率拆解、溯源辅助、兼容列），
 * 属于 app 的展示需求，不进内核。物化**只搬字段**，不重算数值。
 */
import type { ActionId, CharacterPanel, DamageResult } from '$coconut-core'
import type { ComputeRequest } from '$lib/calc/request.types'
import type { DamageEntry } from '$lib/calc/calculation.types'
import type { ResultEntry } from '$lib/calc/result.types'
import { compileProject, type CompiledEntryMeta } from '$lib/calc/compile'
import { createCoconutCore } from '$lib/calc/core-config'
import { CRIT_MULTIPLIER_ID, DEFAULT_CHAR_LEVEL, FORMULAS, effectiveCritRate } from '$knowledge/core'
import { formulaOf } from '$knowledge/rules/calculation'
import { formulaCanCrit, multiplierZoneViewOf } from '$knowledge/display'
import {
    entryResultKeyOf,
    makeStubEntry,
    resolveBase,
    skillRatioFactors,
    withExtraRatioFactor
} from '$lib/calc/entry-presentation'
import type { ConfigState } from '$lib/calc/config.types'
import type { EchoSlotConfig } from '$lib/calc/config.types'
import { DEFAULT_CONDITION_PROFILE, type ConditionProfile } from '$knowledge/rules/conditions'

/** @desc 乘子数组 → `id → 数值`（物化时按乘子名取值） */
const multiplierValuesOf = (damage: DamageResult): Map<ActionId, number> =>
    new Map(damage.multipliers.map((zone) => [zone.id, zone.value] as const))

/** @desc 乘积（内核已给 `expectedRaw`，这里只为展示列 `totalMultiplier` 复算一份乘区积） */
const productOf = (damage: DamageResult): number =>
    damage.multipliers.reduce((product, zone) => product * zone.value, 1)

/**
 * @desc 单条目物化：数值字段全部取内核结果，引擎只提供公式定义（`base` 配方）与倍率因子展示。
 *
 * `resolveBase` 只用来取展示量纲（`ratioNum` / `baseUnit` / `baseAtk`）与倍率因子拆分，
 * 它的 `baseValue` 只用于展示，伤害取内核的 `baseValue`。
 */
const materialize = (entry: DamageEntry, damage: DamageResult, meta: CompiledEntryMeta): ResultEntry => {
    const def = FORMULAS[formulaOf(entry)]
    const hits = entry.hits || 1
    const panel: CharacterPanel = {
        base: { ...damage.panel.base },
        total: { ...damage.panel.total },
        zones: { ...damage.panel.zones }
    }
    const z = (id: string): number => panel.zones[id] ?? 0
    const values = multiplierValuesOf(damage)
    const ctx = {
        panel: damage.panel,
        target: damage.target,
        element: damage.element,
        damageTypes: meta.damageTypes,
        consts: { charLevel: damage.panel.zones.charLevel || DEFAULT_CHAR_LEVEL }
    }
    const base = resolveBase(def, entry, panel, ctx)

    // ── 固定值条目：内核的乘子链为空，数值就是固定值本身 ──
    if (def.base.kind === 'fixed') {
        const stub = makeStubEntry(entry)
        stub.ratioNum = 1
        stub.baseValue = Math.round(damage.baseValue)
        stub.baseUnit = '固定'
        stub.expectedPerHit = Math.round(damage.expectedRaw)
        stub.rawPerHit = Math.round(damage.expectedRaw)
        stub.totalDamage = Math.round(damage.expectedRaw)
        stub.totalMultiplier = 1
        stub.damageTypes = meta.damageTypes
        stub.ratioFactors = skillRatioFactors(entry)
        return stub
    }

    const fromPanel = def.base.kind === 'panelStat'
    const critDmgDecimal = z('critDmg') / 100
    /**
     * @desc 「暴击 / 不暴击」两列是**界面派生**（内核只给期望伤害）。
     *
     * 不暴击 = 把暴击乘子从乘区积里摘掉；必暴 / 不暴由调用方用 buff（覆盖 `critRate`）表达。
     */
    const productNoCrit = damage.multipliers.reduce(
        (product, zone) => (zone.id === CRIT_MULTIPLIER_ID ? product : product * zone.value),
        1
    )
    const nonCritRaw = damage.baseValue * productNoCrit
    const canCrit = formulaCanCrit(def.id, damage.panel, ctx)
    const rawPerHit = Math.round(nonCritRaw)
    const nonCritPerHit = canCrit ? rawPerHit : damage.expected
    const critPerHit = canCrit ? Math.round(nonCritRaw * critDmgDecimal) : damage.expected
    const unisonZone = values.get('unison')
    const tuneStrainZone = values.get('tuneStrain')
    const tuneBreakZone = values.get('tuneBreak')
    const customMult = values.get('special') ?? 1
    const ratioFactors = withExtraRatioFactor(skillRatioFactors(entry), z('extraRatio'), hits)

    return {
        id: entry.id,
        character: entry.character ?? '',
        hitName: entry.hitName,
        skillType: entry.skillType ?? '',
        displayName: entry.displayName,
        element: damage.element,
        formula: def.id as ResultEntry['formula'],
        panel,
        ratioNum: base.reportedRatio,
        hits: entry.hits,
        sourceTimelineBlockId: entry.sourceTimelineBlockId,
        baseValue: Math.round(damage.baseValue),
        baseUnit: base.baseUnit,
        totalMultiplier: base.effectiveRatio * productOf(damage),
        baseAtk: base.baseAtkField,
        totalAtk: fromPanel ? panel.total.atk : 0,
        atkPctSum: fromPanel ? z('atkPct') : 0,
        atkFlatSum: fromPanel ? z('atkFlat') : 0,
        baseHp: fromPanel ? panel.base.hp : 0,
        totalHp: fromPanel ? panel.total.hp : 0,
        hpPctSum: fromPanel ? z('hpPct') : 0,
        hpFlatSum: fromPanel ? z('hpFlat') : 0,
        baseDef: fromPanel ? panel.base.def : 0,
        totalDef: fromPanel ? panel.total.def : 0,
        defPctSum: fromPanel ? z('defPct') : 0,
        defFlatSum: fromPanel ? z('defFlat') : 0,
        totalTuneBreakBoost: z('tuneBreakBoost'),
        // 增伤区只属于面板基类（系数基类条目不吃增伤，其词条加成不得出现在结果里）
        dmgBonus: fromPanel ? z('bonusDmg') / 100 : 0,
        deepen: values.has('deepen') ? z('deepenDmg') / 100 : 0,
        critRate: effectiveCritRate(z('critRate')) / 100,
        critDmg: critDmgDecimal,
        // 恒谐（`constantTune`）的链上没有防御区：按恒等乘子 1 上报，避免下游把「无此乘区」当成 ×0
        defMulti: values.get('defense') ?? 1,
        resMulti: values.get('resist') ?? 0,
        finalDmg: z('finalDmg') / 100,
        finalTuneStrainMulti:
            tuneStrainZone !== undefined && (damage.target.zones.tuneStrainLayer ?? 0) > 0 ? tuneStrainZone - 1 : 0,
        finalTuneBreakZone: tuneBreakZone !== undefined ? tuneBreakZone - 1 : 0,
        finalUnisonMulti: unisonZone !== undefined && z('unisonBoonLayer') > 0 ? unisonZone - 1 : 0,
        customMult,
        extraRatio: z('extraRatio'),
        // 易伤/免伤区的净值就是乘子 − 1（乘子里已封底 0）
        vulnerability: values.has('vuln') ? (values.get('vuln') ?? 1) - 1 : 0,
        rawPerHit,
        expectedPerHit: damage.expected,
        totalDamage: damage.expected,
        totalDamageRaw: damage.expectedRaw,
        // 不可暴击时「暴击 / 不暴击」两列保持与期望同值，避免下游旧勾选把该段算成 0
        nonCritPerHit,
        critPerHit,
        canCrit,
        multiplierZones: damage.multipliers.map((zone) => multiplierZoneViewOf(zone, ctx)),
        damageTypes: meta.damageTypes,
        ...(fromPanel ? { elBonus: meta.elementBonus, typeBonus: meta.typeBonus } : {}),
        ratioFactors
    }
}

/** @desc 门面复用的内核实例（注册表在模块加载时建一次） */
const core = createCoconutCore()

/** @desc 编译 + 内核结算，返回表与按条目分组的结算结果 */
export const computeWithCore = (request: ComputeRequest) => {
    const { table, meta } = compileProject(request)
    const result = core.compute(table)
    return { table, meta, result }
}

/**
 * @desc 内容完全一致的条目只算一次：只把每组的第一条送进编译与内核，其余按索引复用同一条结果。
 *
 * 拉表里同一条伤害被绑定到多个时间轴块是常态（`id` 不同、内容相同），它们必然算出同一个数。
 */
const dedupeEntries = (request: ComputeRequest) => {
    const seen = new Map<string, number>()
    const entries: DamageEntry[] = []
    const ownerOf: number[] = []
    for (const entry of request.entries) {
        const key = entryResultKeyOf(entry, request.bindings, request.damageTypes)
        const known = seen.get(key)
        if (known === undefined) {
            seen.set(key, entries.length)
            ownerOf.push(entries.length)
            entries.push(entry)
        } else {
            ownerOf.push(known)
        }
    }
    return { entries, ownerOf }
}

/** @desc 工程状态 → `ResultEntry[]`（与全量入口同形状） */
export const computeAllViaCore = (request: ComputeRequest): ResultEntry[] => {
    const { entries, ownerOf } = dedupeEntries(request)
    const { meta, result } = computeWithCore({ ...request, entries })
    return request.entries.map((entry, entryIndex) => {
        const owner = ownerOf[entryIndex]!
        if (meta[owner]!.stub) return makeStubEntry(entry)
        return materialize(entry, result.damages[owner]!, meta[owner]!)
    })
}

/** @desc 与全量入口 `computeAllCore` 同位置参数的入口 */
export const computeAllCore = (
    entries: ComputeRequest['entries'],
    buffs: ComputeRequest['buffs'],
    bindings: ComputeRequest['bindings'],
    damageTypes: ComputeRequest['damageTypes'],
    config: ComputeRequest['config'],
    team: ComputeRequest['team'],
    charInfo: ComputeRequest['charInfo'],
    weaponInfo: ComputeRequest['weaponInfo'],
    profile?: ComputeRequest['profile'],
    echoSkillText?: ComputeRequest['echoSkillText']
): ResultEntry[] =>
    computeAllViaCore({
        entries,
        buffs,
        bindings,
        damageTypes,
        config,
        team,
        charInfo,
        weaponInfo,
        profile,
        echoSkillText
    })

/** @desc 与旧单条结算同参数的入口：只替换目标角色槽位的声骸，其余输入沿用 */
export const computeOneEntryCore = (
    entry: DamageEntry,
    charIndex: number,
    echoes: EchoSlotConfig[],
    buffs: ComputeRequest['buffs'],
    bindings: ComputeRequest['bindings'],
    damageTypes: ComputeRequest['damageTypes'],
    config: ConfigState,
    team: ComputeRequest['team'],
    charInfo: ComputeRequest['charInfo'],
    weaponInfo: ComputeRequest['weaponInfo'],
    profile: ConditionProfile = DEFAULT_CONDITION_PROFILE,
    echoSkillText: Record<string, string> = {}
): ResultEntry => {
    const characters = config.characters.map((slot, index) =>
        index === charIndex ? { ...slot, echoes: echoes as ConfigState['characters'][number]['echoes'] } : slot
    ) as ConfigState['characters']
    const [result] = computeAllViaCore({
        entries: [entry],
        buffs,
        bindings,
        damageTypes,
        config: { ...config, characters },
        team,
        charInfo,
        weaponInfo,
        profile,
        echoSkillText
    })
    return result!
}
