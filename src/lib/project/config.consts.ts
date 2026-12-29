import type { EchoSlotConfig, CharEchoConfig, EnemyConfig, ConfigState } from '$lib/calc/config.types'
import { ELEMENTS } from '$knowledge/data/game-terms'
import { SECOND_MAIN_STAT } from '$knowledge/data/stats'

export const RESISTANCE_KEYS = ELEMENTS

function emptySlot(cost = 1): EchoSlotConfig {
    const sec = SECOND_MAIN_STAT[cost as keyof typeof SECOND_MAIN_STAT]
    return {
        cost,
        mainStat: null,
        secondMainStat: sec ? { type: sec.label, value: sec.value, unit: sec.unit } : null,
        substats: []
    }
}

function emptyChar(): CharEchoConfig {
    return { echoes: [emptySlot(), emptySlot(), emptySlot(), emptySlot(), emptySlot()] }
}

/** @desc 敌人防御随等级与防御等级的同源公式（工具箱敌人面板与 fast-calc 共用）
 *  防御 = (792 + 8 * 怪物等级) * max(防御等级 - 1, 0)；防御等级缺省按 2（即当前 1 倍）兼容旧工程 */
export const enemyDefenseForLevel = (level: number, defenseLevel = 2): number =>
    (792 + 8 * level) * Math.max(defenseLevel - 1, 0)

/** @desc 新工程默认敌人：BOSS / 100 级 / 2 级防御 / 全抗 20% / 免伤 0（防御按公式 = 1592） */
export const defaultEnemy = (): EnemyConfig => ({
    type: 'BOSS',
    level: 100,
    defense: enemyDefenseForLevel(100),
    defenseLevel: 2,
    defenseLocked: false,
    resistances: Object.fromEntries(RESISTANCE_KEYS.map((k) => [k, 20])),
    dmgReduction: 0
})

export function defaultConfig(): ConfigState {
    return {
        characters: [emptyChar(), emptyChar(), emptyChar()],
        enemy: defaultEnemy()
    }
}

export function totalCost(slots: EchoSlotConfig[]): number {
    return slots.reduce((s, e) => s + e.cost, 0)
}

export function canSetCost(slots: EchoSlotConfig[], index: number, newCost: number): boolean {
    const otherTotal = slots.reduce((s, e, i) => s + (i === index ? 0 : e.cost), 0)
    return otherTotal + newCost <= 12
}
