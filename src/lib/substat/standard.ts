import type { EchoSlotConfig } from '$lib/calc/config.types'
import { MAIN_STAT_POOL, SECOND_MAIN_STAT, SUBSTAT_OPTIONS } from '$lib/consts/stat-data'

/** @desc 标准词条集：5 个声骸合计 14 条副词条；方案由工坊生成，工具箱只做归一化与应用 */
export const STANDARD_SUBSTAT_TOTAL = 14

/** @desc 标准词条集方案名（工坊同步的唯一一种方案，也是本地不可删除的方案） */
export const STANDARD_PLAN_NAME = '标准14词条'

/** @desc 标准方案的默认 cost 排列（槽位 1=4cost，2/3=3cost，4/5=1cost）；
 *  仅用于新建方案的初始值——编辑与校验都**不强制**该组合，只要求合计 ≤12 */
export const STANDARD_COST_LAYOUT = [4, 3, 3, 1, 1] as const

/** @desc 方案副词条总数（标准方案恒为 14） */
export function planSubstatTotal(slots: EchoSlotConfig[]): number {
    return slots.reduce((sum, slot) => sum + slot.substats.length, 0)
}

/** @desc 把数值吸附到最近的合法档位（脏数据 / 手写 JSON 容错；UI 只能从档位里选） */
function snapToTiers(tiers: number[], value: number): number {
    const fallback = tiers[Math.floor((tiers.length - 1) / 2)] ?? 0
    if (!Number.isFinite(value)) return fallback
    return tiers.reduce((best, t) => (Math.abs(t - value) < Math.abs(best - value) ? t : best), tiers[0] ?? 0)
}

/** @desc 副词条：type 必须在白名单内，数值吸附到合法档位、单位按词条类型固定（不接受自由数值） */
function normalizeSubstat(value: unknown): { type: string; value: number; unit: string } | null {
    if (!value || typeof value !== 'object') return null
    const raw = value as Record<string, unknown>
    const type = typeof raw.type === 'string' ? raw.type : ''
    const opt = SUBSTAT_OPTIONS.find((o) => o.label === type)
    if (!opt) return null
    return { type, value: snapToTiers(opt.tiers, Number(raw.value)), unit: opt.unit }
}

/** @desc 主词条：type 必须属于该 cost 的池子，数值固定取满级上限（不接受自定义数值） */
function normalizeMainStat(value: unknown, cost: number): { type: string; value: number; unit: string } | null {
    if (!value || typeof value !== 'object') return null
    const raw = value as Record<string, unknown>
    const type = typeof raw.type === 'string' ? raw.type : ''
    const opt = (MAIN_STAT_POOL[cost] ?? []).find((o) => o.label === type)
    if (!opt) return null
    return { type: opt.label, value: opt.maxValue, unit: opt.unit }
}

/** @desc 副主词条：完全由槽位 cost 自动推导（4→攻击150 / 3→攻击100 / 1→生命2280） */
function normalizeSecondMainStat(cost: number): { type: string; value: number; unit: string } | null {
    const sec = SECOND_MAIN_STAT[cost as keyof typeof SECOND_MAIN_STAT]
    return sec ? { type: sec.label, value: sec.value, unit: sec.unit } : null
}

function normalizeSlot(value: unknown): EchoSlotConfig | null {
    if (!value || typeof value !== 'object') return null
    const raw = value as Record<string, unknown>
    const cost = Number(raw.cost)
    if (![1, 3, 4].includes(cost)) return null
    const substats: { type: string; value: number; unit: string }[] = []
    for (const item of Array.isArray(raw.substats) ? raw.substats : []) {
        const stat = normalizeSubstat(item)
        if (!stat || substats.length >= 5) continue
        if (substats.some((s) => s.type === stat.type)) continue
        substats.push(stat)
    }
    return {
        cost,
        mainStat: normalizeMainStat(raw.mainStat, cost),
        secondMainStat: normalizeSecondMainStat(cost),
        substats
    }
}

/**
 * @desc 宽松归一化：任意 5 槽位方案（cost 组合不限，只要合计 ≤12），每槽副词条 ≤5 且类型在白名单内；
 * 主词条数值固定为满级、副主词条按 cost 自动推导、副词条数值吸附到合法档位；不满足返回 null。
 * 入参兼容两种写法：直接的槽位数组，或带 slots 字段的对象（存储/接口层的原始结构）。
 */
export function normalizeAnyPlanSlots(value: unknown): EchoSlotConfig[] | null {
    const raw = Array.isArray(value) ? value : ((value ?? {}) as { slots?: unknown }).slots
    if (!Array.isArray(raw) || raw.length !== 5) return null
    const slots: EchoSlotConfig[] = []
    for (const item of raw) {
        const slot = normalizeSlot(item)
        if (!slot) return null
        slots.push(slot)
    }
    if (slots.reduce((sum, s) => sum + s.cost, 0) > 12) return null
    return slots
}

/**
 * @desc 归一化「标准14词条」方案（工坊同步 / 本地存储 / 导入的 JSON）：
 * 在宽松归一化基础上额外要求副词条合计恰为 14 条（**cost 组合不限**，只要合计 ≤12）；不满足返回 null（脏数据丢弃）。
 */
export function normalizePlanSlots(value: unknown): EchoSlotConfig[] | null {
    const slots = normalizeAnyPlanSlots(value)
    if (!slots) return null
    if (planSubstatTotal(slots) !== STANDARD_SUBSTAT_TOTAL) return null
    return slots
}

/** @desc 深拷贝方案（写入工程前隔离引用，避免本地库与工程互相串改） */ export function cloneSlots(
    slots: EchoSlotConfig[]
): EchoSlotConfig[] {
    return slots.map((slot) => ({
        cost: slot.cost,
        mainStat: slot.mainStat ? { ...slot.mainStat } : null,
        secondMainStat: slot.secondMainStat ? { ...slot.secondMainStat } : null,
        substats: slot.substats.map((s) => ({ ...s }))
    }))
}

const statKey = (stat: { type: string; value: number; unit: string } | null | undefined) =>
    stat ? `${stat.type}|${stat.value}|${stat.unit}` : ''

/** @desc 空白方案骨架：标准 cost 布局（43311）+ 自动第二主词条，主词条与副词条都留空 */
export function buildBlankSlots(): EchoSlotConfig[] {
    return STANDARD_COST_LAYOUT.map((cost) => {
        const second = SECOND_MAIN_STAT[cost as keyof typeof SECOND_MAIN_STAT]
        return {
            cost,
            mainStat: null,
            secondMainStat: second ? { type: second.label, value: second.value, unit: second.unit } : null,
            substats: []
        }
    })
}

const slotKey = (slot: EchoSlotConfig) =>
    [
        slot.cost,
        statKey(slot.mainStat),
        statKey(slot.secondMainStat),
        // 副词条按内容排序比较：顺序不同但词条相同的两套方案视为同一套
        slot.substats
            .map((s) => `${s.type}|${s.value}|${s.unit}`)
            .sort()
            .join(',')
    ].join('::')

/** @desc 两套方案是否完全相同（用于判断「已是当前方案」） */
export function samePlanSlots(a: EchoSlotConfig[], b: EchoSlotConfig[]): boolean {
    if (a.length !== b.length || a.length === 0) return false
    return a.every((slot, i) => slotKey(slot) === slotKey(b[i]))
}
