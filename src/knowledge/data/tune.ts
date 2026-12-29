export { getEffectMultiplier, getEffectBurstMultiplier, hasEffectDamage } from './effects'

export function getTuneDamage(
    _weaponType: string,
    _echoCost: number
): { multiplier: number; damage: number; hitCount: number }[] {
    return []
}

export const EFFECT_BASE_DAMAGE: Record<string, number[]> = {} as const

/** @desc 偏谐系数（处决 / 偏谐系数直伤）的基值系数：按敌人类型取表，三档都写全精度 */
const SMALL_ENEMY_COEFF = 716.186

export const TUNE_COEFF_MAP: Record<string, number> = {
    BOSS: 10027.001,
    精英怪: 2148.675,
    小怪: SMALL_ENEMY_COEFF
}

export const TUNE_COEFF_FALLBACK = SMALL_ENEMY_COEFF
