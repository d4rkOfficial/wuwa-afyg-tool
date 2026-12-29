/**
 * @desc **公式档位**：《鸣潮》的公式与面板规则都用档位表达，内核只认档位字符串。
 *
 * 内核不判断哪些公式属于系数基类，也不硬编码暴击初值；本文件定义当前游戏用到的档位
 * 以及引用/展示层的规则判断。
 */
import type { ActionId } from '$coconut-core'

export const PROFILE_PANEL = 'panel'
export const PROFILE_COEFFICIENT = 'coefficient'

/** @desc 双暴乘子与双暴作用 id（系数基类条目不吃装备双暴） */
export const CRIT_MULTIPLIER_ID = 'crit'
export const CRIT_ACTION_IDS: readonly ActionId[] = ['critRate', 'critDmg']

export const isCoefficientProfile = (profile: string): boolean => profile === PROFILE_COEFFICIENT

/** @desc 系数基类公式不接受双暴引用写入 */
export const profileAcceptsRef = (profile: string, actionId: ActionId): boolean =>
    !(isCoefficientProfile(profile) && CRIT_ACTION_IDS.includes(actionId))
