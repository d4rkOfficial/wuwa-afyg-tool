import type { EchoSlotConfig } from '$lib/calc/config.types'

export function cloneEchoesWithoutAllSubstats(echoes: EchoSlotConfig[]): EchoSlotConfig[] {
    return echoes.map((echo) => ({
        ...echo,
        substats: []
    }))
}

export function cloneEchoesWithoutSubstat(
    echoes: EchoSlotConfig[],
    echoIdx: number,
    substatIdx: number
): EchoSlotConfig[] {
    return echoes.map((echo, ei) => {
        if (ei !== echoIdx) return echo
        return {
            ...echo,
            substats: echo.substats.filter((_, si) => si !== substatIdx)
        }
    })
}
