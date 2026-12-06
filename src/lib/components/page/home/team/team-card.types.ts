import type { Character, Weapon } from '$lib/api/types'
import type { CharSlot } from '$lib/types/project'

/** @desc 宽/窄两套编队卡片共享的数据与回调契约（纯展示层，选择状态仍在 team-config 内） */
export interface TeamCardBaseProps {
    slot: CharSlot
    charData?: Character
    weaponData?: Weapon
    portraits: Record<string, string>
    characterIcons: Record<string, string>
    weaponIcons: Record<string, string>
    echoIcons: Record<string, string>
    echoSetIcons: Record<string, string>
    elementIcons: Record<string, string>
    weaponTypeIcons: Record<string, string>
    locked: boolean
    autoRecommending: boolean
    onPickCharacter: (index: number) => void
    onPickWeapon: (index: number) => void
    onPickEcho: (index: number) => void
    onPickSets: (index: number) => void
    onReset: (index: number) => void
}
