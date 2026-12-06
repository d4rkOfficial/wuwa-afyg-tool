// 结果域工具（Phase 4）：读取当前配置下的伤害计算结果、单条目乘区溯源、数据分析
import { tick } from 'svelte'
import { defineTool } from './registry'
import { summarizeDamageByCharacter } from '$lib/ai/result-summary'
import { computeAllCore as computeAll } from '$lib/calc/compute-facade'
import {
    getAllDamageEntries,
    getCalcState,
    getConditionProfile,
    buildDamageEntriesFromTimeline
} from '$lib/project/calculation.store.svelte'
import { getConfig } from '$lib/project/config.store.svelte'
import { defaultConfig } from '$lib/project/config.consts'
import { buildDamageSegments, type DamageTraceCtx } from '$lib/calc/damage-trace'
import { aggregateDirectDamageByType } from '$lib/calc/utils'
import { ALGORITHMS_INFO } from '$lib/substat'
import type { AlgorithmId } from '$lib/substat/types'
import { runContributionAnalysis, type ContributionAnalysisRequest } from '$lib/substat/analysis'
import type { ResultEntry, CharSubstatAnalysis } from '$lib/calc/result.types'
import type { CharacterInfo, WeaponInfo } from '$lib/api/types'
import { getActiveProject, getProjects } from '$lib/data/project.svelte'
import { getCharacterInfo, getWeaponInfo } from '$lib/api/data-cache'
import { ensureEchoSkillText, getEchoSkillText } from '$lib/data/char-info.svelte'
import { getRefLines, getOpBlocks, loadCharSkills } from '$lib/project/timeline.store.svelte'

const str = (v: unknown): string => String(v ?? '').trim()

/** @desc 构建 computeAll 的输入上下文（与结果页同源）：队伍角色/武器的 info map + 计算结果条目 */
async function buildComputeContext(projectId?: string): Promise<{
    entries: ResultEntry[]
    ctx: DamageTraceCtx
    project: NonNullable<ReturnType<typeof getActiveProject>>
    calc: ReturnType<typeof getCalcState>
    config: ReturnType<typeof getConfig>
    conditionProfile: ReturnType<typeof getConditionProfile>
    timeline: NonNullable<NonNullable<ReturnType<typeof getActiveProject>>['encounter']['timeline']['data']>
    damageEntries: ReturnType<typeof getAllDamageEntries>
}> {
    // 写工具刚改完 store 时，条目/派生状态可能还在同一微任务里待刷新；
    // 先让 Svelte 处理完待办，避免结果工具读到上一帧而得出「改动无效」。
    await tick()
    const p = projectId ? getProjects().find((item) => item.id === projectId) : getActiveProject()
    if (!p) throw new Error(projectId ? `未找到工程：${projectId}` : '当前没有活动工程')
    const calc: ReturnType<typeof getCalcState> = projectId
        ? {
              buffSets: p.encounter.buff.data?.buffSets ?? [],
              ...(p.encounter.buff.data?.buffTree ? { buffTree: p.encounter.buff.data.buffTree } : {}),
              damageEntryBuffSetIds: p.encounter.calculation.data?.damageEntryBuffSetIds ?? {},
              ...(p.encounter.calculation.data?.damageEntryDisplayNames
                  ? { damageEntryDisplayNames: p.encounter.calculation.data.damageEntryDisplayNames }
                  : {})
          }
        : getCalcState()
    const config = projectId ? (p.encounter.config.data ?? defaultConfig()) : getConfig()
    // 注意：跨工程直读持久化数据，绕过 `timeline.store` 的读盘垫片（既有工程的名字/位置可能是 `time` 形态）。
    // 已确认可接受，不做修复：该工程被激活一次即会归一化并落盘。
    const timeline = projectId
        ? (p.encounter.timeline.data ?? { opBlocks: [], refLines: [], damageBlocks: [] })
        : { opBlocks: getOpBlocks(), refLines: getRefLines(), damageBlocks: [] }

    const charNames = p.team.map((s) => s.character).filter((c): c is string => !!c)
    const weaponNames = p.team.map((s) => s.weapon).filter((w): w is string => !!w)
    const echoNames = p.team.map((s) => s.echoes?.[0]?.name).filter((n): n is string => !!n)
    const [charInfos, weaponInfos] = await Promise.all([
        Promise.all(charNames.map((n) => getCharacterInfo(n).catch(() => null))),
        Promise.all(weaponNames.map((n) => getWeaponInfo(n).catch(() => null))),
        // 声骸技能文案（伤害类型规则2）：与结果页同口径，先补齐再计算
        Promise.all(echoNames.map((n) => ensureEchoSkillText(n)))
    ])
    const charInfoMap: Record<string, CharacterInfo> = {}
    charNames.forEach((n, i) => {
        if (charInfos[i]) charInfoMap[n] = charInfos[i]!
    })
    const weaponInfoMap: Record<string, WeaponInfo> = {}
    weaponNames.forEach((n, i) => {
        if (weaponInfos[i]) weaponInfoMap[n] = weaponInfos[i]!
    })

    if (projectId) {
        // 跨工程角色可能还没加载过技能：先补齐缓存，响应类条目才能推导
        await Promise.all(p.team.map((s) => (s.character ? loadCharSkills(s.character) : Promise.resolve(null))))
    }
    const conditionProfile = projectId
        ? {
              chains: p.team.map((s) => s.chain ?? 0),
              refinements: p.team.map((s) => s.refinement ?? 1)
          }
        : getConditionProfile()
    const damageEntries = projectId
        ? buildDamageEntriesFromTimeline(timeline, p.team, calc.damageEntryDisplayNames)
        : getAllDamageEntries()
    const entries = computeAll(
        damageEntries,
        calc.buffSets,
        calc.damageEntryBuffSetIds,
        {},
        config,
        p.team,
        charInfoMap,
        weaponInfoMap,
        conditionProfile,
        getEchoSkillText()
    )
    return {
        entries,
        project: p,
        calc,
        config,
        conditionProfile,
        timeline,
        damageEntries,
        ctx: {
            buffSets: calc.buffSets,
            damageEntryBuffSetIds: calc.damageEntryBuffSetIds,
            damageEntryDamageTypes: {},
            configState: config,
            team: p.team,
            charInfoMap,
            weaponInfoMap,
            conditionProfile
        }
    }
}

/** @desc 应用凹暴/不暴/未命中模式（与结果页 applyModes 同口径） */
function applyModes(
    sourceEntries: ResultEntry[],
    analysis: NonNullable<ReturnType<typeof getActiveProject>>['analysis'] | undefined
): ResultEntry[] {
    const ra = analysis
    const rigIds = new Set(ra?.rigCritEntryIds ?? [])
    const noCritIds = new Set(ra?.noCritEntryIds ?? [])
    const missIds = new Set(ra?.missEntryIds ?? [])
    return sourceEntries.map((e) => {
        if (missIds.has(e.id)) {
            return { ...e, expectedPerHit: 0, totalDamage: 0, totalDamageRaw: 0 }
        }
        if (rigIds.has(e.id)) {
            return { ...e, expectedPerHit: e.critPerHit, totalDamage: e.critPerHit }
        }
        if (noCritIds.has(e.id)) {
            return { ...e, expectedPerHit: e.nonCritPerHit, totalDamage: e.nonCritPerHit }
        }
        return e
    })
}

defineTool('get_result_summary', {
    description:
        '基于当前配装/Buff/条件配置计算并返回伤害结果摘要：每个伤害条目的期望伤害（含暴击）与全队总伤害。支持 summaryOnly 只取总计、groupBy:"character" 按角色汇总（带占比）、character 只统计单个角色，减少逐条目输出。可用来回答“这套配置伤害多少”“哪个技能伤害最高”“各角色伤害占比”。',
    parameters: {
        type: 'object',
        properties: {
            projectId: { type: 'string', description: '可选：工程 id；传了则只读计算该工程，不切换活动工程' },
            summaryOnly: {
                type: 'boolean',
                description: '只返回总计（以及 groupBy=character 时的角色汇总），省略逐条目明细'
            },
            groupBy: {
                type: 'string',
                enum: ['entry', 'character'],
                description: '聚合方式：entry（默认，返回逐条目）或 character（按角色汇总）'
            },
            character: { type: 'string', description: '可选：只统计该角色（按显示名精确匹配）' }
        }
    },
    handler: async (args) => {
        const projectId = str(args.projectId)
        const { entries, project } = await buildComputeContext(projectId)
        const applied = applyModes(entries, project.analysis)
        const character = str(args.character)
        const summaryOnly = args.summaryOnly === true
        const groupBy = str(args.groupBy) === 'character' ? 'character' : 'entry'
        const { filtered, total, characters } = summarizeDamageByCharacter(applied, character)

        const entryItems = filtered.map((e) => ({
            id: e.id,
            displayName: e.displayName,
            character: e.character,
            element: e.element,
            hits: e.hits,
            totalDamage: e.totalDamage,
            perHit: e.totalDamage > 0 && e.hits > 0 ? Math.round(e.totalDamage / e.hits) : 0
        }))

        return {
            ...(projectId ? { projectId, projectName: project.name } : {}),
            total,
            entryCount: filtered.length,
            ...(character ? { character } : {}),
            ...(groupBy === 'character' ? { characters } : {}),
            ...(groupBy === 'entry' && !summaryOnly ? { entries: entryItems } : {})
        }
    }
})

defineTool('get_result_entry_breakdown', {
    description:
        '查询单条伤害结果条目及其全部乘区溯源（每段的数值与来源：基础值/白值/绿值、增伤/加深/易伤·免伤/抗性/防御/集谐/谐度/同奏/终伤/特殊/暴击等乘区，各乘区的 buff 来源与折算贡献。易伤·免伤区把对敌易伤、免伤无视、敌人免伤加算成一个乘区，净值可以为负，封底 0。集谐区只有直伤吃，谐度区只有处决/偏谐响应吃，两者是两个独立乘区）。同时给出倍率因子拆解（factors）：复合倍率（多成分/多段乘数）与额外倍率 buff 各自分摊到的倍率、占比与该因子的**单段**伤害（成分乘数与条目段数已归一到 1 段）；factor.damage × (factor.weight / factor.segmentRatio) 逐因子求和 = 条目期望。entryId 用 get_result_summary 获取。用于回答“这条伤害是怎么算出来的”“哪个 buff 贡献最大”“这条复合倍率的倍率由哪些因子组成、各占多少伤害”“为什么这条伤害偏低”。',
    parameters: {
        type: 'object',
        properties: {
            entryId: { type: 'string', description: '伤害条目 id（get_result_summary 获取）' },
            projectId: { type: 'string', description: '可选：工程 id；传了则只读该工程，不切换活动工程' }
        },
        required: ['entryId']
    },
    handler: async (args) => {
        const entryId = str(args.entryId)
        if (!entryId) throw new Error('缺少 entryId')
        const projectId = str(args.projectId)
        const { entries, ctx, project } = await buildComputeContext(projectId)
        const entry = entries.find((e) => e.id === entryId)
        if (!entry) throw new Error(`未找到伤害条目：${entryId}（先用 get_result_summary 查询当前条目 id）`)

        const ra = project.analysis
        const missIds = new Set(ra?.missEntryIds ?? [])
        const missed = missIds.has(entry.id)
        // 暴击口径同样按用户勾选判定（暴击率≥100% 时期望值等于全暴击，不能据此反推成凹暴）
        const critMode = ra?.rigCritEntryIds?.includes(entry.id)
            ? 'rig'
            : ra?.noCritEntryIds?.includes(entry.id)
              ? 'noCrit'
              : 'expected'
        const segments = buildDamageSegments(entry, ctx, missed, critMode)

        return {
            ...(projectId ? { projectId, projectName: project.name } : {}),
            entry: {
                id: entry.id,
                displayName: entry.displayName,
                character: entry.character,
                element: entry.element,
                hits: entry.hits,
                ratioNum: entry.ratioNum,
                baseUnit: entry.baseUnit,
                canCrit: entry.canCrit
            },
            perHit: {
                raw: entry.rawPerHit,
                expected: entry.expectedPerHit,
                nonCrit: entry.nonCritPerHit,
                crit: entry.critPerHit
            },
            totalDamage: entry.totalDamage,
            breakdown: {
                baseUnit: segments.baseUnit,
                baseLabel: segments.baseLabel,
                isCoeff: segments.isCoeff,
                baseWhite: segments.baseWhite,
                baseGreen: segments.baseGreen,
                totalStat: segments.totalStat,
                ratioPct: segments.ratioPct,
                extraRatioPct: segments.extraRatioPct,
                ratioIncludesExtra: segments.ratioIncludesExtra,
                hits: segments.hits,
                baseValue: segments.baseValue,
                baseParts: segments.baseParts,
                preCrit: segments.preCrit,
                crit: segments.crit,
                factors: segments.factors,
                segments: segments.segments.map((s) => ({
                    id: s.id,
                    label: s.label,
                    value: s.value,
                    detail: s.detail,
                    parts: s.parts
                }))
            }
        }
    }
})

defineTool('get_data_analysis', {
    description:
        '查询结果页「数据分析」弹窗的全部分析结果：全队总伤害与 DPS、队伍伤害占比（各角色）、各角色直伤类型占比（普攻/重击/共技/共解等）、三种词条贡献算法（single-loss 单减损 / shapley 夏普利 / partial-derivative 偏导）的副词条贡献明细，每个角色还带**表级14词分**（standardSubstatPctNorm：把该角色换成「标准 14 词条」方案后的同样分数，可与总分对照），以及**每一条 Buff 对角色直伤的贡献**（按「单独移除该 Buff 后损失多少伤害」衡量：逐条损失 + 每条的逐乘区损失 + 移除全部 Buff 的总损失；逐条损失不可相加）。用于回答“队伍 DPS 多少”“各角色伤害占比”“该优先升什么词条”“我这套词条比标准 14 词好吗”“哪条 Buff 贡献最大”“三算法结论是否一致”。',
    parameters: {
        type: 'object',
        properties: {
            projectId: { type: 'string', description: '可选：工程 id；传了则只读分析该工程，不切换活动工程' }
        }
    },
    handler: async (args) => {
        const projectId = str(args.projectId)
        const { entries, project, ctx, calc, config, conditionProfile, timeline, damageEntries } =
            await buildComputeContext(projectId)
        const applied = applyModes(entries, project.analysis)
        const total = applied.reduce((s, e) => s + e.totalDamage, 0)

        // 队伍伤害占比（各角色）
        const charMap = new Map<string, { total: number; count: number }>()
        for (const e of applied) {
            const cur = charMap.get(e.character) ?? { total: 0, count: 0 }
            cur.total += e.totalDamage
            cur.count++
            charMap.set(e.character, cur)
        }
        const charSummaries = [...charMap.entries()].map(([character, d]) => ({
            character,
            totalDamage: d.total,
            entryCount: d.count,
            share: total > 0 ? d.total / total : 0
        }))

        // 角色直伤类型占比
        const directDamageByType = aggregateDirectDamageByType(applied).map((agg) => ({
            character: agg.character,
            total: agg.total,
            slices: agg.slices.map((sl) => ({
                label: sl.label,
                value: sl.value,
                share: agg.total > 0 ? sl.value / agg.total : 0
            }))
        }))

        // 时间记点 → 总时长 → DPS（与数据分析弹窗同口径：末个有效记点的秒数为总时长）
        const timings = project.analysis?.timings ?? []
        const refLines = timeline.refLines
        const validTimings = [...timings]
            .filter((t) => refLines.some((r) => r.id === t.refLineId) && t.seconds !== null)
            .sort((a, b) => {
                const ap = refLines.find((r) => r.id === a.refLineId)?.pos ?? 0
                const bp = refLines.find((r) => r.id === b.refLineId)?.pos ?? 0
                return ap - bp
            })
        const totalDur = validTimings.length > 0 ? validTimings[validTimings.length - 1]!.seconds! : 0
        const overallDps = totalDur > 0 ? total / totalDur : null

        // DPS 分段（各时间区间伤害）
        const opBlocks = timeline.opBlocks
        const blockPosMap = new Map<string, number>()
        for (const b of opBlocks) blockPosMap.set(b.id, b.pos)
        const dpsSegments: Array<{
            startSeconds: number
            endSeconds: number
            totalDamage: number
            charDamages: Record<string, number>
            otherDamage: number
        }> = []
        if (validTimings.length > 0) {
            let prevRefPos = 0
            let prevSeconds = 0
            for (const t of validTimings) {
                const rl = refLines.find((r) => r.id === t.refLineId)
                if (!rl) continue
                const span = t.seconds! - prevSeconds
                if (span <= 0) {
                    prevRefPos = rl.pos
                    prevSeconds = t.seconds!
                    continue
                }
                const segEntries = applied.filter((e) => {
                    const p = blockPosMap.get(e.sourceTimelineBlockId)
                    return p !== undefined && p >= prevRefPos && p < rl.pos
                })
                const segTotal = segEntries.reduce((s, e) => s + e.totalDamage, 0)
                const charDmg: Record<string, number> = {}
                let otherDmg = 0
                for (const e of segEntries) {
                    if (project.team.some((s) => s.character === e.character)) {
                        charDmg[e.character] = (charDmg[e.character] ?? 0) + e.totalDamage
                    } else {
                        otherDmg += e.totalDamage
                    }
                }
                dpsSegments.push({
                    startSeconds: prevSeconds,
                    endSeconds: t.seconds!,
                    totalDamage: segTotal,
                    charDamages: charDmg,
                    otherDamage: otherDmg
                })
                prevRefPos = rl.pos
                prevSeconds = t.seconds!
            }
        }

        // 副词条（三算法）+ Buff 贡献：一次准备、逐算法复用同一份基线（主线程同步计算，无 Worker）
        const rigIds = project.analysis?.rigCritEntryIds ?? []
        const noCritIds = project.analysis?.noCritEntryIds ?? []
        const missIds = project.analysis?.missEntryIds ?? []
        const analysisReq: ContributionAnalysisRequest = {
            damageEntries,
            buffSets: calc.buffSets,
            damageEntryBuffSetIds: calc.damageEntryBuffSetIds,
            damageEntryDamageTypes: {},
            configState: config,
            team: project.team,
            charInfoMap: ctx.charInfoMap,
            weaponInfoMap: ctx.weaponInfoMap,
            rigCritEntryIds: rigIds,
            noCritEntryIds: noCritIds,
            missEntryIds: missIds,
            conditionProfile,
            echoSkillText: getEchoSkillText()
        }
        const algorithmIds = ALGORITHMS_INFO.map((info) => info.id as AlgorithmId)
        const contribution = runContributionAnalysis(analysisReq, algorithmIds)
        const allAlgoResults: Record<string, CharSubstatAnalysis[]> = contribution.substat

        return {
            ...(projectId ? { projectId, projectName: project.name } : {}),
            totalDamage: total,
            totalDurationSeconds: totalDur,
            overallDps,
            charSummaries,
            directDamageByType,
            dpsSegments,
            timingsCount: validTimings.length,
            algorithms: ALGORITHMS_INFO.map((info) => ({
                id: info.id,
                name: info.name,
                description: info.description,
                results: allAlgoResults[info.id]
            })),
            /** @desc Buff 贡献（移除损失口径）：逐条损失不可相加，buffTotal 是「移除全部生效 Buff」的总损失 */
            buffContribution: contribution.buff
        }
    }
})
