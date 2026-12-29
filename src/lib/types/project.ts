import type { BuffInstance, BuffTreeState } from '$lib/calc/calculation.types'
import type { ConfigState } from '$lib/calc/config.types'
import type { TimelineData } from '$lib/calc/timeline.types'

export interface SelectedSet {
    name: string
    pieces: number
}

export interface EchoSlot {
    name: string | null
    cost: number
}

export interface CharSlot {
    character: string | null
    weapon: string | null
    triggerSets: SelectedSet[]
    echoes: [EchoSlot, EchoSlot, EchoSlot, EchoSlot, EchoSlot]
    /** @desc 该角色的共鸣链档位（0-6）；链阶真源，随工程持久化，不跨工程共享 */
    chain?: number
    /** @desc 该角色佩戴武器的精炼档位（0-5，0 表示「无专」）；链阶真源，随工程持久化 */
    refinement?: number
}

export interface PhaseState {
    locked: boolean
    data: unknown
}

export interface CustomHit {
    id: string
    name: string
    flatValue: number
    pctValue: number
    pctUnit: string
    element: string
    /** @desc 自定义倍率的伤害类型（至少 1 个，排轴时必选） */
    damageTypes: string[]
    /** @desc 段数（从多段倍率取段时写入；绑定到操作块时作为默认 ×N） */
    hits?: number
}

/** @desc 工程某一个阶段的锁定/数据状态（新结构显式字段化） */
export interface PhaseStateV2<T> {
    locked: boolean
    data: T | null
}

/** @desc 增益阶段数据：工程内的 Buff 实例与文件夹树 */
export interface BuffConfigState {
    buffSets: BuffInstance[]
    buffTree?: BuffTreeState
}

/** @desc 拉表阶段数据：条目绑定与显示名（伤害表本身由时间线派生） */
export interface CalcTableState {
    damageEntryBuffSetIds: Record<string, string[]>
    damageEntryDisplayNames?: Record<string, string>
}

/** @desc 新工程结构的五阶段容器：各阶段数据的唯一真源（`phases[phase].data` 只是视图） */
export interface EncounterState {
    teamLocked: boolean
    timeline: PhaseStateV2<TimelineData>
    buff: PhaseStateV2<BuffConfigState>
    calculation: PhaseStateV2<CalcTableState>
    config: PhaseStateV2<ConfigState>
}

// ── 新工程结构（拉表拆分为增益 + 拉表后进入当前版本）──

export const PROJECT_VERSION = 12

export interface ProjectV2 {
    version: number
    id: string
    name: string
    createdAt: number
    archived?: boolean
    team: [CharSlot, CharSlot, CharSlot]
    /** @desc 四阶段数据的显式容器 */
    encounter: EncounterState
    /** @desc 拉表页 Buff 实例列表（一切皆 buff：一个实例可含多个同名变体，各带子条件） */
    buffs: BuffInstance[]
    customSkillHits: Record<string, CustomHit[]>
    analysis?: ResultAnalysisData
    comparison?: { chains: number[]; refinements: number[] }[]
    lockedTeamKey?: string
    lockedTeamNames?: string[]
}

/**
 * 兼容层的工程类型：新结构字段（version/encounter/buffs/analysis/comparison）为**唯一真源**，
 * 仅 `phases` 与 `conditionProfile` 作为视图保留（由 project store 单向派生）；
 * 新代码请直接用 `encounter` / `buffs`。
 */
export interface Project extends ProjectV2 {
    /** @desc 视图字段：由 encounter 派生，写入时同步到 encounter */
    phases: {
        team: PhaseState
        timeline: PhaseState
        buff: PhaseState
        calculation: PhaseState
        config: PhaseState
    }
    /** @desc 视图字段：由 team 槽位的链/精炼档位派生 */
    conditionProfile?: { chains: number[]; refinements: number[] }
    /** @desc 视图字段：buffs 的别名 */
    buffSets?: BuffInstance[]
}

export type { PhaseKey } from '$knowledge/data/game-terms'

export interface ResultAnalysisData {
    /** 时间记点：seconds 为 null 表示「未填写」（名称未解析出时间，不参与分段），可手动填秒数 */
    timings: { refLineId: string; seconds: number | null }[]
    rigCritEntryIds?: string[]
    noCritEntryIds?: string[]
    missEntryIds?: string[]
    /** @desc 对默认不暴击条目的显式「期望」覆盖 */
    expectEntryIds?: string[]
}
