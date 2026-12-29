/**
 * @desc **引用来源**：白值、当前面板、目标侧标量与可引用作用，由当版作用表派生。
 */
import type { RefSourceDef } from '$coconut-core/actions'
import type { BuffActionDef } from '$coconut-core'
import type { CalcActionId } from './actions'
import { TARGET_FIELDS } from './panel'

/** @desc 可被当作引用来源读取的作用 */
const REF_ACTIONS: readonly CalcActionId[] = [
    'tuneBreakBoost',
    'recharge',
    'offTuneBuildupRate',
    'critRate',
    'critDmg',
    'enemyDmgReduction',
    'tuneStrainLayer',
    'unisonBoonLayer',
    'effectCoeff',
    'enemyCoeff'
]

const REF_ACTION_SET = new Set<string>(REF_ACTIONS)

/** @desc 白值 / 合计引用；`readDeps` 声明哪些引用写入会改变来源读数 */
const BASE_REF_SOURCES: readonly RefSourceDef[] = [
    { id: 'baseAtk', get: (p) => p.base.atk, writes: 'atk', readDeps: ['atkBase'] },
    { id: 'totalAtk', get: (p) => p.total.atk, writes: 'atk', readDeps: ['atkBase', 'atkFlat', 'atkPct'] },
    { id: 'baseHp', get: (p) => p.base.hp, writes: 'hp', readDeps: ['hpBase'] },
    { id: 'totalHp', get: (p) => p.total.hp, writes: 'hp', readDeps: ['hpBase', 'hpFlat', 'hpPct'] },
    { id: 'baseDef', get: (p) => p.base.def, writes: 'def', readDeps: ['defBase'] },
    { id: 'totalDef', get: (p) => p.total.def, writes: 'def', readDeps: ['defBase', 'defFlat', 'defPct'] }
]

export const refSourcesOf = (actions: readonly BuffActionDef[]): readonly RefSourceDef[] => [
    ...BASE_REF_SOURCES,
    ...actions
        .filter((action) => REF_ACTION_SET.has(String(action.id)) && action.targetField === undefined)
        .map((action): RefSourceDef => ({
            id: action.id,
            get: (p, t) => (action.side === 'target' ? (t.zones[action.id] ?? 0) : (p.zones[action.id] ?? 0)),
            readDeps: action.side === 'target' ? [] : [action.id]
        })),
    ...actions
        .filter((action) => action.targetField !== undefined)
        .map((action): RefSourceDef => {
            const field = action.targetField!
            const kind = TARGET_FIELDS.find((entry) => entry.field === field)?.kind ?? 'scalar'
            return {
                id: action.id,
                get: (_p, t) =>
                    kind === 'scalar' ? (t.scalars[field] ?? 0) : kind === 'map' ? 0 : Number(t.text[field] ?? 0) || 0,
                readDeps: []
            }
        })
]
