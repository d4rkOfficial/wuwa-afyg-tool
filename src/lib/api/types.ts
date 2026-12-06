// ── 工坊数据契约类型 ──────────────────────────────────────────────────────
// 工具箱只认默认工坊返回的规范化结构；上游适配与原始数据格式都在工坊侧。

// ── List types ──

export interface Character {
    name: string
    star: number
    element: string
    weaponType: string
}

export interface Weapon {
    name: string
    star: number
    weaponType: string
}

export interface Echo {
    name: string
    sets: string[]
    cost: number
}

export interface EchoSetItem {
    name: string
    pieces: number[]
}

// ── INFO types ──

export interface SkillEntry {
    name: string
    type: '常态攻击' | '共鸣技能' | '共鸣解放' | '共鸣回路' | '变奏技能' | '延奏技能' | '谐度破坏'
    desc: string
    // [name, value, element, energy, tune]：energy=共鸣能量；tune=偏谐值。
    // energy/tune 为该伤害行全部 hit 的合计结果（已 /100，直接是最终数值而非 *N/多项式表达式）
    values: [name: string, value: string, element: string, energy?: string, tune?: string][]
    // 工坊计算好的逐行伤害类型（与 values 下标一致；工具箱只读）
    damageTypes: string[][]
    // 工坊保留的伤害字典（rate_lv/energy/weakness_lvl 等）
    damage?: Record<string, unknown>
}

export interface StatNode {
    name: string
    desc: string
}

export interface ResonanceChain {
    name: string
    desc: string
}

/** @desc 角色定位标签（上游 tag 字段，如「主力输出」「快速协奏」） */
export interface CharacterTag {
    /** @desc 上游标签 id（同一 id 在所有角色上语义固定，可用于稳定比较） */
    id: string
    name: string
    desc: string
    /** @desc CSS 颜色（#RRGGBB；上游给的是不带 # 的 6 位 hex，缺失时为空串） */
    color: string
    /** @desc 图标短标识（如 SP_RoleLabelI8），完整 URL 由 /api/game/batch-images?entity=tags 拼接返回；缺失时为空串 */
    icon: string
}

export interface CharacterInfo {
    rarity: 4 | 5
    element: '冷凝' | '热熔' | '导电' | '气动' | '衍射' | '湮灭'
    weaponType: '长刃' | '迅刀' | '佩枪' | '臂铠' | '音感仪'
    /** @desc 定位标签（按上游 id 升序；无标签时为空数组） */
    tags: CharacterTag[]
    lv90BaseStats: {
        hp: number
        atk: number
        def: number
        tuneBreakBoost: number
    }
    skills: SkillEntry[]
    /** @desc 固有技能（上游 node_type=3 的「固有技能」，不是数值属性）；旧缓存可能缺省 */
    inherentSkills?: StatNode[]
    /** @desc 固有属性（上游 node_type=4 的数值加成） */
    statNodes: StatNode[]
    chains: ResonanceChain[]
}

export interface WeaponInfo {
    rarity: 1 | 2 | 3 | 4 | 5
    type: '长刃' | '迅刀' | '佩枪' | '臂铠' | '音感仪'
    lv90BaseAtk: number
    substat: {
        name: string
        value: string
    }
    effect: {
        name: string
        desc: string
    }
}

export interface EchoInfo {
    cost: number
    skill: {
        desc: string
        values: [name: string, value: string, element: string][]
        // 工坊计算好的逐行伤害类型（与 values 下标一致；工具箱只读）
        damageTypes: string[][]
    }
    groups: string[]
}

export interface EchoSetInfo {
    bonuses: Record<string, string>
}
