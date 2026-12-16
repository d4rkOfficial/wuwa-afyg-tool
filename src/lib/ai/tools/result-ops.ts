// 结果域工具：读取计算结果、单条目乘区溯源、数据分析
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
import { buildDamageSegments } from '$lib/calc/damage-trace'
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

async function buildComputeContext(projectId?: string) {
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
    const timeline = projectId
        ? (p.encounter.timeline.data ?? { opBlocks: [], refLines: [], damageBlocks: [] })
        : { opBlocks: getOpBlocks(), refLines: getRefLines(), damageBlocks: [] }

    const charNames = p.team.map((s) => s.character).filter((c): c is string => !!c)
    const weaponNames = p.team.map((s) => s.weapon).filter((w): w is string => !!w)
    const echoNames = p.team.map((s) => s.echoes?.[0]?.name).filter((n): n is string => !!n)
    const [charInfos, weaponInfos] = await Promise.all([
        Promise.all(charNames.map((n) => getCharacterInfo(n).catch(() => null))),
        Promise.all(weaponNames.map((n) => getWeaponInfo(n).catch(() => null))),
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
        await Promise.all(p.team.map((s) => (s.character ? loadCharSkills(s.character) : Promise.resolve(null))))
    }
    const conditionProfile = projectId
        ? { chains: p.team.map((s) => s.chain ?? 0), refinements: p.team.map((s) => s.refinement ?? 1) }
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

function applyModes(
    sourceEntries: ResultEntry[],
    analysis: NonNullable<ReturnType<typeof getActiveProject>>['analysis'] | undefined
): ResultEntry[] {
    const ra = analysis
    const rigIds = new Set(ra?.rigCritEntryIds ?? [])
    const noCritIds = new Set(ra?.noCritEntryIds ?? [])
    const missIds = new Set(ra?.missEntryIds ?? [])
    return sourceEntries.map((e) => {
        if (missIds.has(e.id)) return { ...e, expectedPerHit: 0, totalDamage: 0, totalDamageRaw: 0 }
        if (rigIds.has(e.id)) return { ...e, expectedPerHit: e.critPerHit, totalDamage: e.critPerHit }
        if (noCritIds.has(e.id)) return { ...e, expectedPerHit: e.nonCritPerHit, totalDamage: e.nonCritPerHit }
        return e
    })
}

defineTool('result', {
    description:
        '读取当前或指定工程的计算结果。action=summary 返回伤害结果摘要：每项含 id、显示名、角色、属性、段数、总伤害、单段伤害，以及全队总伤害；可用 summaryOnly=true 只取总计、groupBy="character" 按角色汇总、character 只统计某角色；action=breakdown 查询单条伤害的完整乘区溯源（entryId 来自 summary，返回每段伤害与各乘区数值/来源/贡献、倍率因子拆解）；action=analysis 返回数据分析：总伤害/DPS、各角色占比、直伤类型占比、分段 DPS、三种副词条贡献算法与标准 14 词分、各 Buff 对角色直伤的移除损失贡献。projectId 可选，传了只读该工程且不切换当前工程。**完成拉表后让用户验收结果前先读 summary/analysis 核对。**',
    parameters: {
        type: 'object',
        properties: {
            action: {
                type: 'string',
                enum: ['summary', 'breakdown', 'analysis'],
                description: '操作类型（默认 summary）'
            },
            projectId: { type: 'string', description: '可选：跨工程只读的工程 id（不切换当前工程）' },
            summaryOnly: { type: 'boolean', description: 'summary 时只返回总计' },
            groupBy: { type: 'string', enum: ['entry', 'character'], description: 'summary 聚合方式（默认 entry）' },
            character: { type: 'string', description: 'summary 时只统计该角色（按显示名精确匹配）' },
            entryId: { type: 'string', description: 'breakdown 的伤害条目 id' }
        }
    },
    handler: async (args) => {
        const action = str(args.action) || 'summary'
        const projectId = str(args.projectId)
        if (action === 'summary') {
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
        if (action === 'breakdown') {
            const entryId = str(args.entryId)
            if (!entryId) throw new Error('缺少 entryId')
            const { entries, ctx, project } = await buildComputeContext(projectId)
            const entry = entries.find((e) => e.id === entryId)
            if (!entry) throw new Error(`未找到伤害条目：${entryId}（先用 result(action="summary") 查询）`)
            const ra = project.analysis
            const missed = new Set(ra?.missEntryIds ?? []).has(entry.id)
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
        if (action === 'analysis') {
            const { entries, project, ctx, calc, config, conditionProfile, timeline, damageEntries } =
                await buildComputeContext(projectId)
            const applied = applyModes(entries, project.analysis)
            const total = applied.reduce((s, e) => s + e.totalDamage, 0)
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
            const directDamageByType = aggregateDirectDamageByType(applied).map((agg) => ({
                character: agg.character,
                total: agg.total,
                slices: agg.slices.map((sl) => ({
                    label: sl.label,
                    value: sl.value,
                    share: agg.total > 0 ? sl.value / agg.total : 0
                }))
            }))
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
                buffContribution: contribution.buff
            }
        }
        throw new Error('action 须为 summary、breakdown 或 analysis')
    }
})
