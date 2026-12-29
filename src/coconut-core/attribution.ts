export type NumericRecord = Record<string, number>

export interface ShapleyOptions<Result extends { [K in keyof Result]: number }> {
    players: number
    metrics: readonly (keyof Result & string)[]
    evaluate: (members: readonly number[]) => Result
    /** Use exact subset enumeration up to this player count (clamped to 16). */
    exactUpTo?: number
    /** Number of random permutations for the sampled mode. */
    samples?: number
    /** Deterministic seed for the sampled mode. */
    seed?: number
}

export interface ShapleyResult<Result extends { [K in keyof Result]: number }> {
    mode: 'exact' | 'sampled'
    samples: number
    values: Result[]
    standardErrors?: Result[]
}

const MAX_EXACT_PLAYERS = 16

const emptyRecord = (metrics: readonly string[]): Record<string, number> =>
    Object.fromEntries(metrics.map((metric) => [metric, 0]))

const factorial = (n: number): number => {
    let result = 1
    for (let i = 2; i <= n; i++) result *= i
    return result
}

const createRandom = (seed: number): (() => number) => {
    let state = seed >>> 0
    return () => {
        state = (state + 0x6d2b79f5) | 0
        let t = Math.imul(state ^ (state >>> 15), 1 | state)
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
}

const membersOfMask = (mask: number, players: number): number[] => {
    const members: number[] = []
    for (let i = 0; i < players; i++) if (mask & (1 << i)) members.push(i)
    return members
}

const exactShapley = <Result extends { [K in keyof Result]: number }>(
    players: number,
    metrics: readonly (keyof Result & string)[],
    evaluate: (members: readonly number[]) => Result
): ShapleyResult<Result> => {
    const count = 1 << players
    const valuesByMask: Result[] = new Array(count)
    for (let mask = 0; mask < count; mask++) {
        valuesByMask[mask] = evaluate(membersOfMask(mask, players))
    }

    const weights: number[] = new Array(players)
    const total = factorial(players)
    for (let size = 0; size < players; size++) {
        weights[size] = (factorial(size) * factorial(players - size - 1)) / total
    }

    const values: Record<string, number>[] = Array.from({ length: players }, () => emptyRecord(metrics))
    for (let mask = 0; mask < count; mask++) {
        for (let player = 0; player < players; player++) {
            const bit = 1 << player
            if (mask & bit) continue
            const withPlayer = valuesByMask[mask | bit]!
            const withoutPlayer = valuesByMask[mask]!
            const weight = weights[membersOfMask(mask, players).length]!
            for (const metric of metrics) {
                values[player]![metric] += weight * (withPlayer[metric] - withoutPlayer[metric])
            }
        }
    }

    return { mode: 'exact', samples: 0, values: values as Result[] }
}

const sampledShapley = <Result extends { [K in keyof Result]: number }>(
    players: number,
    metrics: readonly (keyof Result & string)[],
    evaluate: (members: readonly number[]) => Result,
    samples: number,
    seed: number
): ShapleyResult<Result> => {
    const random = createRandom(seed)
    const cache = new Map<string, Result>()
    const valueOf = (members: readonly number[]): Result => {
        const sorted = [...members].sort((a, b) => a - b)
        const key = sorted.join(',')
        const cached = cache.get(key)
        if (cached) return cached
        const value = evaluate(sorted)
        cache.set(key, value)
        return value
    }

    const sums: Record<string, number>[] = Array.from({ length: players }, () => emptyRecord(metrics))
    const squares: Record<string, number>[] = Array.from({ length: players }, () => emptyRecord(metrics))
    const empty = valueOf([])
    const permutation = Array.from({ length: players }, (_, i) => i)

    for (let sample = 0; sample < samples; sample++) {
        for (let i = players - 1; i > 0; i--) {
            const j = Math.floor(random() * (i + 1))
            const temp = permutation[i]!
            permutation[i] = permutation[j]!
            permutation[j] = temp
        }
        const selected: number[] = []
        let previous = empty
        for (const player of permutation) {
            selected.push(player)
            const current = valueOf(selected)
            for (const metric of metrics) {
                const delta = current[metric] - previous[metric]
                sums[player]![metric] += delta
                squares[player]![metric] += delta * delta
            }
            previous = current
        }
    }

    const values = sums.map((sum) => {
        const result = emptyRecord(metrics)
        for (const metric of metrics) result[metric] = sum[metric] / samples
        return result
    })
    const standardErrors = squares.map((sum, index) => {
        const result = emptyRecord(metrics)
        for (const metric of metrics) {
            if (samples <= 1) {
                result[metric] = 0
                continue
            }
            const mean = sums[index]![metric] / samples
            const variance = Math.max(0, (sum[metric] - samples * mean * mean) / (samples - 1))
            result[metric] = Math.sqrt(variance / samples)
        }
        return result
    })

    return { mode: 'sampled', samples, values: values as Result[], standardErrors: standardErrors as Result[] }
}

/**
 * Compute Shapley attributions for a set of players.
 *
 * The value function is evaluated on subsets of player indices. Small sets use exact
 * subset enumeration; larger sets use deterministic permutation sampling. Sampled
 * values are means of marginal contributions and sum to the full-set increment.
 */
export const shapleyValues = <Result extends { [K in keyof Result]: number }>(
    options: ShapleyOptions<Result>
): ShapleyResult<Result> => {
    const players = Math.max(0, Math.trunc(options.players))
    const exactLimit = Math.max(0, Math.min(MAX_EXACT_PLAYERS, options.exactUpTo ?? 8))
    if (players === 0) return { mode: 'exact', samples: 0, values: [] }
    if (players <= exactLimit) return exactShapley(players, options.metrics, options.evaluate)
    const samples = Math.max(1, Math.trunc(options.samples ?? 200))
    return sampledShapley(players, options.metrics, options.evaluate, samples, options.seed ?? 0)
}

export interface SingleLossOptions<Result extends { [K in keyof Result]: number }> {
    players: number
    metrics: readonly (keyof Result & string)[]
    baseline: Result
    evaluateRemoved: (player: number) => Result
}

export const singleLossValues = <Result extends { [K in keyof Result]: number }>(
    options: SingleLossOptions<Result>
): Result[] => {
    const { players, metrics, baseline, evaluateRemoved } = options
    const values: Result[] = []
    for (let player = 0; player < players; player++) {
        const removed = evaluateRemoved(player)
        const contribution = emptyRecord(metrics)
        for (const metric of metrics) contribution[metric] = baseline[metric] - removed[metric]
        values.push(contribution as Result)
    }
    return values
}

export interface PartialDerivativeOptions<Result extends { [K in keyof Result]: number }> {
    players: number
    metrics: readonly (keyof Result & string)[]
    baseline: Result
    /** Raw value of each player; the finite-difference result is scaled by it. */
    values: readonly number[]
    evaluatePerturbed: (player: number, delta: number) => Result
    epsilonOf?: (value: number) => number
}

export const defaultEpsilonOf = (value: number): number => Math.max(0.5, Math.abs(value) * 0.05)

export const partialDerivativeValues = <Result extends { [K in keyof Result]: number }>(
    options: PartialDerivativeOptions<Result>
): Result[] => {
    const { players, metrics, baseline, values, evaluatePerturbed } = options
    const epsilonOf = options.epsilonOf ?? defaultEpsilonOf
    const out: Result[] = []
    for (let player = 0; player < players; player++) {
        const value = values[player] ?? 0
        const epsilon = epsilonOf(value)
        const boosted = evaluatePerturbed(player, epsilon)
        const contribution = emptyRecord(metrics)
        for (const metric of metrics) {
            contribution[metric] = ((boosted[metric] - baseline[metric]) / epsilon) * value
        }
        out.push(contribution as Result)
    }
    return out
}
