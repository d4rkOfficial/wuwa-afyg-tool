import type { EchoStat } from '$knowledge/data/types'
import { ROLLABLE_TYPES, SUBSTAT_ROLL_POOLS, type SubstatRollPool } from '$knowledge/data/substat-roll'

const rollTier = (pool: SubstatRollPool): number => {
    const r = Math.random() * 100
    for (let i = 0; i < pool.cumulative.length; i++) {
        if (r < pool.cumulative[i]) return pool.tierPools[i].value
    }
    return pool.tierPools[pool.tierPools.length - 1].value
}

const shuffle = <T>(arr: readonly T[]): T[] => {
    const a = [...arr]
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1))
        ;[a[i], a[j]] = [a[j], a[i]]
    }
    return a
}

const containsAllTargets = (substats: readonly EchoStat[], targets: readonly string[]): boolean => {
    const present = new Set(substats.map((stat) => stat.type))
    return targets.every((target) => present.has(target))
}

export const simulateEnhancement = (targetTypes: string[]): { substats: EchoStat[]; attempts: number } => {
    let attempts = 0
    while (true) {
        attempts++
        const picked = shuffle(ROLLABLE_TYPES).slice(0, 5)
        const substats: EchoStat[] = picked.map((type) => {
            const pool = SUBSTAT_ROLL_POOLS[type]
            return { type, value: rollTier(pool), unit: pool.unit }
        })
        if (containsAllTargets(substats, targetTypes)) return { substats, attempts }
    }
}
