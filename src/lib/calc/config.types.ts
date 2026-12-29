import type { EchoStat } from '$knowledge/data/types'

export interface EchoSlotConfig {
    cost: number
    mainStat: EchoStat | null
    secondMainStat: EchoStat | null
    substats: EchoStat[]
}

export interface CharEchoConfig {
    echoes: [EchoSlotConfig, EchoSlotConfig, EchoSlotConfig, EchoSlotConfig, EchoSlotConfig]
}

export interface EnemyConfig {
    type: 'BOSS' | '精英怪' | '小怪'
    level: number
    defense: number
    /** @desc 敌人防御等级 1..6；缺省按 2（1 倍）兼容旧工程 */
    defenseLevel?: number
    defenseLocked?: boolean
    resistances: Record<string, number>
    dmgReduction: number
}

export interface ConfigState {
    characters: [CharEchoConfig, CharEchoConfig, CharEchoConfig]
    enemy: EnemyConfig
}
