import type { EchoContribution, CharSubstatAnalysis, SubstatContribution } from '$lib/calc/result.types'
import type { EchoSlotConfig } from '$lib/calc/config.types'
import { shapleyValues } from '$coconut-core'
import { cloneEchoesWithoutAllSubstats } from '$lib/substat/echo-utils'
import {
    aggregateSubstats,
    assembleSubstatAnalysis,
    makeEchoContribution,
    makeSubstatContribution,
    type CharacterDamageContext,
    type DamageTotals
} from './shared'

/** @desc 只保留指定下标的副词条（同一角色其余声骸原样） */
const buildSubsetEchoes = (echoes: EchoSlotConfig[], echoIdx: number, keepIndices: number[]): EchoSlotConfig[] =>
    echoes.map((echo, ei) =>
        ei !== echoIdx ? echo : { ...echo, substats: echo.substats.filter((_, si) => keepIndices.includes(si)) }
    )

/**
 * @desc 声骸副词条的 Shapley 归因：Shapley 算法由内核提供，本文件只负责声骸子集装配。
 *
 * 对单件声骸的 k 个副词条求每个词条在所有加入顺序下的平均边际贡献；k ≤ 5，
 * 内核走精确枚举，并对子集值做缓存，避免重复重算。
 */
export const analyzeCharacterSubstats = (ctx: CharacterDamageContext): CharSubstatAnalysis => {
    const echoes: EchoContribution[] = []
    const allSubstats: SubstatContribution[] = []

    ctx.echoes.forEach((echo, ei) => {
        const k = echo.substats.length
        if (k === 0) return

        const result = shapleyValues<DamageTotals>({
            players: k,
            metrics: ['norm', 'rig', 'noCrit', 'actual'],
            exactUpTo: k,
            evaluate: (keepIndices) => ctx.recompute({ echoes: buildSubsetEchoes(ctx.echoes, ei, [...keepIndices]) })
        })

        const substats = echo.substats
            .map((sub, si) =>
                makeSubstatContribution({
                    type: sub.type,
                    value: sub.value,
                    unit: sub.unit,
                    contribution: result.values[si]!,
                    baseline: ctx.baseline
                })
            )
            .sort((a, b) => b.contributionNorm - a.contributionNorm)

        echoes.push(
            makeEchoContribution({
                cost: echo.cost,
                mainStat: echo.mainStat?.type ?? '',
                substats,
                baseline: ctx.baseline
            })
        )
        allSubstats.push(...substats)
    })

    const empty = ctx.recompute({ echoes: cloneEchoesWithoutAllSubstats(ctx.echoes) })
    return assembleSubstatAnalysis({
        character: ctx.character,
        baseline: ctx.baseline,
        empty,
        echoes,
        aggregated: aggregateSubstats(allSubstats, ctx.baseline),
        standard: ctx.standard
    })
}
