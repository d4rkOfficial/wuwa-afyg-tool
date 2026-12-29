/** @desc 条件档位：各角色槽位的共鸣链与武器精炼阶数 */
export interface ConditionProfile {
    chains: number[]
    refinements: number[]
}

export const DEFAULT_CONDITION_PROFILE: ConditionProfile = { chains: [0, 0, 0], refinements: [1, 1, 1] }
