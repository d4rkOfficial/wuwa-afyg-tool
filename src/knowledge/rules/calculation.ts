/**
 * @desc **计算规则映射**：条目形状 → 公式 / 面板维度 / 档位判断。
 *
 * 这些判断由游戏规则定义，内核不读取条目形状；UI、编译器与溯源共用这一份。
 */
import type { PanelDim } from '$coconut-core'
import { FORMULAS, PROFILE_COEFFICIENT } from '../core'
import { BASE_STAT_EFFECT, BASE_STAT_TUNE, SKILL_TYPE_EFFECT } from '../data/game-terms'
import { formulaMetaOf } from '../display'

export const formulaOf = (entry: { formula: string; ratioUnit: string }): string =>
    entry.formula === 'direct' && entry.ratioUnit === 'fixed' ? 'fixed' : entry.formula

export const isTuneFormula = (id: string): boolean => id === 'tuneBreak' || id === 'constantTune'

export const isEffectEntry = (entry: { formula: string; skillType?: string }): boolean =>
    entry.formula === 'effect' && entry.skillType === SKILL_TYPE_EFFECT

export const hasEffectCoeffBase = (entry: { formula: string }): boolean => entry.formula === 'effect'

export const usesCoefficientFormula = (entry: { formula: string; ratioUnit: string }): boolean =>
    FORMULAS[formulaOf(entry)]!.profile === PROFILE_COEFFICIENT

export const formulaActionClosure = (id: string): Set<string> => {
    const out = new Set<string>()
    for (const handle of FORMULAS[id]!.chain) {
        for (const input of handle.inputs) {
            if (typeof input !== 'string') continue
            if (input.startsWith('target.')) {
                out.add(input.slice('target.'.length))
                continue
            }
            if (input.startsWith('const.')) continue
            out.add(input)
        }
    }
    for (const boost of formulaMetaOf(id)?.ratioBoosts ?? []) out.add(boost)
    const base = FORMULAS[id]!.base
    if (base.kind === 'panelStat' && base.dim !== undefined) out.add(base.dim)
    if (base.kind === 'zone') out.add(String(base.id))
    if (base.kind === 'targetStat') out.add('enemyCoeff')
    return out
}

export const PANEL_BASE_DEFAULT = '攻击'

export const formulaOfBaseType = (baseType: string): 'direct' | 'tuneBreak' | 'effect' =>
    baseType === BASE_STAT_TUNE ? 'tuneBreak' : baseType === BASE_STAT_EFFECT ? 'effect' : 'direct'

export const PANEL_BASE_TYPES: Record<string, { dim: PanelDim; unit: string }> = {
    攻击: { dim: 'atk', unit: '攻击' },
    生命: { dim: 'hp', unit: '生命' },
    防御: { dim: 'def', unit: '防御' },
    偏谐系数: { dim: 'atk', unit: '偏谐系数' }
}
