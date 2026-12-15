/** @desc 拉表页状态 store：持有伤害条目/Buff 块/条目绑定/生效配置等全局响应式状态，提供 CRUD 与持久化快照接口 */
import type {
    BuffConf,
    BuffRule,
    BuffZoneValue,
    BuffTreeState,
    BuffTreeNode,
    CalcState,
    DamageEntry,
    DamageRatioPart,
    BuffCondition
} from '$lib/calc/calculation.types'
import type { TimelineData } from '$lib/calc/timeline.types'
import type { BuffConfigState, CalcTableState, CharSlot } from '$lib/types/project'
import { parseValueString } from '$lib/utils/parse-value-string'
import { NON_DIRECT_ELEMENT } from '$lib/timeline/consts'
import { isResponseHit, responseFormulaOf } from '$lib/timeline/response'
import { getEffectMultiplier, getEffectBurstMultiplier } from '$lib/consts/effect-data'
import { SKILL_TYPE_EFFECT } from '$lib/consts/game-terms'
import { getSkillCache, ensureSkillCache } from './timeline.store.svelte'
import { getCharElementMap, ensureCharElements } from '$lib/data/char-elements.svelte'
import { addToast } from '$lib/data/toast.svelte'
import { ZONE_MAP, ZONE_NO_REF_IDS, ZONE_NO_OVERRIDE_IDS, ZONE_REF_MAP } from '$lib/calc/calculation.consts'
import type { ZoneId } from '$lib/calc/calculation.consts'
import type { ConditionProfile } from '$lib/calc/compute'
import { isConditionEmpty, normalizeCondition, normalizeZoneCondition } from '$lib/calc/condition'
import {
    cascadeDeleteIdsOf,
    normalizeRules,
    pruneRuleDependencies,
    rulesFromLegacyCondition,
    type LegacyGateCondition
} from '$lib/calc/rules'
import { paneEffectSourcesOf, type PaneEffectSource } from '$lib/buff/pane-effects'
import { rebuildGlobalBindings } from '$lib/buff/global-bindings'
import {
    appendBuffToTree,
    BUFF_TREE_VERSION,
    cloneBuffTree,
    collectBuffIds,
    emptyBuffTree,
    findNode,
    migrateLegacyBuffTree,
    normalizeBuffFullNames,
    normalizeBuffTree,
    pathNamesOf,
    pruneEmptyFolders,
    uniqueBuffFullName
} from '$lib/buff/tree-state'
import {
    BUFF_PATH_SEP,
    buffFolderPath,
    buffLeafName,
    joinBuffPath,
    sanitizeLeafName,
    uniqueLeafName
} from '$lib/buff/name'
import { ownerIdxOfItem, rewriteOwnerInRules } from '$lib/buff/owner'
import { resolveImportTarget } from '$lib/buff/import-target'
import { libraryRefCharacterIdx } from '$lib/buff/library-condition'
import { formulaOfBaseType, isEffectEntry, isTuneFormula } from '$lib/calc/core-config'

let _entries = $state<DamageEntry[]>([])
let _buffSets = $state<BuffConf[]>([])
/** @desc 显式 Buff 文件夹树（global / nonGlobal 两个根） */
let _buffTree = $state<BuffTreeState>(emptyBuffTree())
let _damageEntryBuffSetIds = $state<Record<string, string[]>>({})
/** @desc 伤害条目显示名覆盖（不改底层 id / 绑定） */
let _damageEntryDisplayNames = $state<Record<string, string>>({})
let _showBuffModal = $state(false)
let _locked = $state(false)
/** @desc 全局生效配置：各角色共鸣链 / 武器精炼阶数（结果计算与条件过滤共用） */
let _conditionProfile: ConditionProfile = $state({ chains: [0, 0, 0], refinements: [1, 1, 1] })
/** @desc 锁定态下拦截所有写操作（加锁环节，如对比分锁） */
function assertUnlocked(): boolean {
    if (_locked) {
        addToast('本环节已锁定，请先解锁', 'info')
        return false
    }
    return true
}

/** @desc 当前计算 store 的锁定态：由宿主按**增益阶段**自身的锁定状态传入（见 `project-reload.ts`） */
export function getCalcLocked(): boolean {
    return _locked
}

/** @desc 增益阶段锁定态变化时同步到计算 store（锁定/解锁不需要整份重载） */
export function setCalcLocked(locked: boolean): void {
    _locked = locked
}
let _initTeam: [CharSlot, CharSlot, CharSlot] | null = null
let _initTimelineData: TimelineData | null = null
let _globalBuffSetIds = $state<string[]>([])
let _onupdate: ((state: CalcState) => void) | undefined = $state()

/**
 * @desc ── 拉表撤销/重做：只记录表格变化（Buff 实例与乘区条件 / 绑定 / 条目条件）──
 * 所有表格写操作统一调用 `markTableDirty()`；微任务里与基线比较后压栈，因此连续拖拽数值、
 * 批量勾选只会留下一条历史，也不会为每一帧压栈。历史栈与 GUI 的 `canUndoTable/canRedoTable`
 * 通过 `_historyVersion` 计数器保持响应式。
 */
const MAX_TABLE_HISTORY = 100
let _undoStack: CalcState[] = []
let _redoStack: CalcState[] = []
/** @desc 上次提交的表格快照（差异判定；避免无变更时压栈） */
let _historyBase: CalcState | null = null
/** @desc 历史栈版本号（供界面派生 canUndo/canRedo 的响应式依赖） */
let _historyVersion = $state(0)
let _historyDirty = false
let _historyScheduled = false
/**
 * @desc store 自身触发的回写标记：`markTableDirty()` / 撤销重做 / AI 工具改写都会用 `_onupdate` 通知宿主，
 * 宿主把新状态作为 `savedState` 再传回 `init()` —— 这属于「自证回写」，**不是**外部数据变化，
 * 因此不能刷新基线与历史。置位后由下一次 `init()` 消费并清除。
 */
let _updateInFlight = false

/** @desc 表格快照（撤销/重做只覆盖这些数据；条目由时间线派生，不纳入历史） */
const tableSnapshot = (): CalcState => getCalcState()

/** @desc 撤销基线的 JSON 指纹：只随基线变化重算，避免每次 `markTableDirty` 都整份 stringify 基线 */
let _historyBaseJson = ''

/** @desc 落撤销基线（同时缓存它的 JSON 指纹，见 `markTableDirty` 的差异判定） */
const setHistoryBase = (snap: CalcState | null): void => {
    _historyBase = snap
    _historyBaseJson = snap === null ? '' : JSON.stringify(snap)
}

/** @desc 标记表格已变更：微任务合并后压入撤销栈（与基线无差异时忽略） */
export function markTableDirty(): void {
    // 基线兜底：`markTableDirty()` 必须在写操作**之前**调用（各 mutation 均遵守），
    // 因此此刻的快照就是「变更前状态」。若基线尚未建立（例如本会话还没有任何 init 落基线），
    // 这里同步补种基线 —— 保证第一次修改也能撤销（微任务里的基线会晚于本 tick 内的同步写操作）。
    if (_historyBase === null) setHistoryBase(tableSnapshot())
    _historyDirty = true
    if (_historyScheduled) return
    _historyScheduled = true
    queueMicrotask(() => {
        _historyScheduled = false
        if (!_historyDirty) return
        _historyDirty = false
        const snap = tableSnapshot()
        if (_historyBase && _historyBaseJson === JSON.stringify(snap)) return
        if (_historyBase) {
            _undoStack = [..._undoStack, _historyBase]
            if (_undoStack.length > MAX_TABLE_HISTORY) _undoStack = _undoStack.slice(1)
            _redoStack = []
        }
        setHistoryBase(snap)
        _historyVersion++
    })
}

/** @desc 用快照覆盖当前表格状态并通知宿主持久化 */
const applyTableSnapshot = (snap: CalcState): void => {
    _buffSets = JSON.parse(JSON.stringify(snap.buffSets ?? []))
    _damageEntryBuffSetIds = JSON.parse(JSON.stringify(snap.damageEntryBuffSetIds ?? {}))
    _damageEntryDisplayNames = JSON.parse(JSON.stringify(snap.damageEntryDisplayNames ?? {}))
    _buffTree = snap.buffTree
        ? normalizeBuffTree(
              snap.buffTree,
              _buffSets,
              snap.buffSets.filter((b) => b.global).map((b) => b.id)
          )
        : emptyBuffTree()
    _globalBuffSetIds = _buffSets.filter((bs) => bs.global).map((bs) => bs.id)
    if (_onupdate) {
        _updateInFlight = true
        _onupdate(tableSnapshot())
    }
}

/** @desc 撤销上一次表格变更（只回退表格，不动排轴/词条） */
export function undoTable(): boolean {
    if (!assertUnlocked()) return false
    const prev = _undoStack[_undoStack.length - 1]
    if (!prev) {
        addToast('没有可撤销的表格操作', 'info')
        return false
    }
    _undoStack = _undoStack.slice(0, -1)
    _redoStack = [..._redoStack, tableSnapshot()]
    setHistoryBase(prev)
    applyTableSnapshot(prev)
    _historyVersion++
    return true
}

/** @desc 重做上一次被撤销的表格变更 */
export function redoTable(): boolean {
    if (!assertUnlocked()) return false
    const next = _redoStack[_redoStack.length - 1]
    if (!next) {
        addToast('没有可重做的表格操作', 'info')
        return false
    }
    _redoStack = _redoStack.slice(0, -1)
    _undoStack = [..._undoStack, tableSnapshot()]
    setHistoryBase(next)
    applyTableSnapshot(next)
    _historyVersion++
    return true
}

/** @desc 是否可撤销 / 可重做表格变更（底部工具栏按钮禁用态用；读取历史版本号以保持响应式） */
export function canUndoTable(): boolean {
    const version = _historyVersion
    void version
    return _undoStack.length > 0
}

/**
 * @desc 表格数据版本号：内容真正变化（微任务里与基线比较过）才自增。
 * 供「结果要不要重算」这类判定当廉价指纹用（比深拷贝快照比较便宜几个数量级），读取即建立响应式依赖。
 */
export function getTableVersion(): number {
    return _historyVersion
}

export function canRedoTable(): boolean {
    const version = _historyVersion
    void version
    return _redoStack.length > 0
}

/** @desc 清空表格撤销历史（切换/重载工程时调用，避免跨工程回退） */
export function resetTableHistory(): void {
    _undoStack = []
    _redoStack = []
    setHistoryBase(null)
    _historyDirty = false
    _historyVersion++
}

/** @desc 初始化/重建整个 store：写入队伍与时间线、加载保存态（过滤[配置]自动块）、重建伤害条目、同步全局 buff；返回前清理孤儿绑定 */
/**
 * @desc 上次 init 的「身份指纹」：队伍 + 时间线身份 + 锁定态（**不含** savedState 内容）。
 * 身份变化 = 换工程 / 换队伍 / 换阶段锁定态 → 表格历史必须重置；
 * 同一工程内数据自身变化（勾选回写）只刷新基线，不得清空历史。
 */
let _lastInitIdentity = ''
/**
 * @desc 上次 init 的「数据指纹」：savedState 内容。数据指纹变化只更新基线（不重建、不清历史）。
 */
let _lastInitData = ''

/** @desc 队伍指纹：角色 + 武器（换人/换武器都属于身份变化） */
const teamFingerprint = (team: [CharSlot, CharSlot, CharSlot]): string =>
    team.map((s) => `${s.character ?? ''}|${s.weapon ?? ''}`).join(',')

/** @desc 时间线身份指纹：参考线/操作块/伤害块的数量与首末 id（内容位移不算身份变化） */
const timelineFingerprint = (timelineData: TimelineData | null): string => {
    const tl = timelineData
    if (!tl) return 'null'
    return `${tl.refLines.length}:${tl.refLines[0]?.id ?? ''}:${tl.refLines[tl.refLines.length - 1]?.id ?? ''}|${tl.opBlocks.length}:${tl.opBlocks[0]?.id ?? ''}:${tl.opBlocks[tl.opBlocks.length - 1]?.id ?? ''}|${tl.damageBlocks.length}:${tl.damageBlocks[0]?.id ?? ''}:${tl.damageBlocks[tl.damageBlocks.length - 1]?.id ?? ''}`
}

const initIdentity = (
    team: [CharSlot, CharSlot, CharSlot],
    timelineData: TimelineData | null,
    locked: boolean
): string => `${teamFingerprint(team)}|${timelineFingerprint(timelineData)}|${locked}`

export function init(
    team: [CharSlot, CharSlot, CharSlot],
    timelineData: TimelineData | null,
    savedState: CalcState | null,
    locked = false,
    onupdate?: (state: CalcState) => void
) {
    _locked = locked
    _onupdate = onupdate
    const identity = initIdentity(team, timelineData, locked)
    const dataFp = savedState ? JSON.stringify(savedState) : 'null'
    if (identity === _lastInitIdentity && dataFp === _lastInitData) {
        // 幂等短路：身份与数据都未变（如 onupdate 回写自证），仅更新回调引用，跳过全量重建
        _updateInFlight = false
        _initTeam = team
        _initTimelineData = timelineData
        return
    }
    const identityChanged = identity !== _lastInitIdentity
    /** @desc 本次 savedState 是否来自 store 自身的回写（而非外部数据变化） */
    const selfEcho = _updateInFlight
    _updateInFlight = false
    _lastInitIdentity = identity
    _lastInitData = dataFp
    _initTeam = team
    _initTimelineData = timelineData

    if (!identityChanged && selfEcho) {
        // 自身编辑的回写：store 内部已是权威状态，不做任何重载（避免覆盖进行中的编辑）
        return
    }

    const names = team.map((s) => s.character).filter(Boolean) as string[]
    const haveAllElements = names.every((n) => getCharElementMap()[n])
    _damageEntryDisplayNames = savedState?.damageEntryDisplayNames ?? {}
    _entries = buildDamageEntries(team, timelineData)
    /**
     * @desc 条目里「倍率还没拿到」的偏谐响应触发角色。
     *
     * 偏谐响应（震谐 / 骇破 / 恒谐）的倍率来自**技能表**（`getSkillCache()`），而技能表由排轴页的
     * `loadCharElements()` 异步预热 —— 进工程的首帧建设条目时缓存往往还是空的，
     * 于是倍率恒为 0。这里把这类角色挑出来，缓存补齐后重建一次条目；
     * 否则整场会话都停在 0（条目只在 init 时建一次，不会自动刷新）。
     */
    const coldResponders = [
        ...new Set(_entries.filter((e) => isTuneFormula(e.formula) && !e.ratioValue).map((e) => e.character))
    ].filter((n): n is string => !!n)
    const pending: Promise<unknown>[] = []
    if (names.length > 0 && !haveAllElements) {
        // 元素图异步就绪后重建一次条目（补齐 damageElement）；与排轴页共用共享元素图，
        // 由 data/char-elements 去重在途请求，避免重复抓取与条目二次构建竞态
        pending.push(ensureCharElements(names))
    }
    if (coldResponders.length > 0) pending.push(ensureSkillCache(coldResponders))
    if (pending.length > 0) {
        void Promise.allSettled(pending).then(() => {
            if (_initTeam && _initTimelineData) _entries = buildDamageEntries(_initTeam, _initTimelineData)
        })
    }
    if (savedState) {
        const autoIds = (savedState.buffSets ?? []).filter((bs) => bs.name.startsWith('[配置]')).map((bs) => bs.id)
        // 一次深拷贝导出子集，避免对保存态反复 JSON 序列化
        const saved = JSON.parse(JSON.stringify(savedState)) as CalcState
        _buffSets = (saved.buffSets ?? []).filter((bs) => !bs.name.startsWith('[配置]'))
        _damageEntryBuffSetIds = saved.damageEntryBuffSetIds ?? {}
        for (const [entryId, setIds] of Object.entries(_damageEntryBuffSetIds)) {
            // 去重：绑定表的重复 id 会让拉表里 `{#each … (setId)}` 直接抛 each_key_duplicate（整表白屏）
            _damageEntryBuffSetIds[entryId] = [...new Set(setIds.filter((sid) => !autoIds.includes(sid)))]
        }
        _damageEntryDisplayNames = saved.damageEntryDisplayNames ?? {}
    } else {
        _buffSets = []
        _damageEntryBuffSetIds = {}
        _damageEntryDisplayNames = {}
    }
    _globalBuffSetIds = _buffSets.filter((bs) => bs.global).map((bs) => bs.id)
    _buffSets = normalizeBuffFullNames(_buffSets)
    if (savedState?.buffTree && (savedState.buffTreeVersion ?? 0) >= BUFF_TREE_VERSION) {
        _buffTree = normalizeBuffTree(savedState.buffTree, _buffSets, _globalBuffSetIds)
    } else {
        const migrated = migrateLegacyBuffTree(_buffSets, _initTeam ?? [])
        _buffSets = migrated.buffs
        _globalBuffSetIds = _buffSets.filter((bs) => bs.global).map((bs) => bs.id)
        _buffTree = migrated.tree
    }
    rebindGlobalBuffs()
    if (identityChanged) {
        // 身份变化（换工程/换队伍/换锁定态）：清空历史，避免把上一个身份的表格状态撤销回来；
        // 随后立刻落一次基线 —— 让「第一次修改」也能被撤销
        // （markTableDirty 在没有基线时只建立基线不压栈）。
        resetTableHistory()
        setHistoryBase(tableSnapshot())
    }
    const pruned = pruneOrphanedBindings()
    if (pruned) {
        if (_onupdate) {
            _updateInFlight = true
            _onupdate(getCalcState())
        }
    }
}

/** @desc 清理绑定表中已不存在条目的孤儿映射（条目被删后残留的 buff 绑定） */
function pruneOrphanedBindings(): boolean {
    const validIds = new Set(_entries.map((e) => e.id))
    let changed = false
    const prune = (table: Record<string, string[]>): Record<string, string[]> | null => {
        const entries = Object.entries(table)
        const kept = entries.filter(([id]) => validIds.has(id))
        if (kept.length !== entries.length) {
            changed = true
            return Object.fromEntries(kept)
        }
        return null
    }
    const buff = prune(_damageEntryBuffSetIds)
    if (buff) _damageEntryBuffSetIds = buff
    return changed
}

/** @desc 从时间线数据构建全部伤害条目：遍历 damageBlocks 中的 skillHits（解析倍率成分→按基础类型分组，含固定值条目）与非直伤条目（响应/处决/效应：查技能缓存取倍率、按元素归类、效应层数映射） */
/**
 * @desc 从一份**显式的时间线 + 队伍**推导伤害条目（不读任何全局活动工程状态）。
 * 跨工程只读工具直接用它：只要传入目标工程的持久化数据即可，无需切换活动工程。
 */
export function buildDamageEntriesFromTimeline(
    tl: TimelineData,
    _team: [CharSlot, CharSlot, CharSlot],
    displayNames: Record<string, string> = {}
): DamageEntry[] {
    const temp: Array<{ item: DamageEntry; pos: number; order: number }> = []
    let order = 0

    /**
     * @desc 条目 id 由「块 id + 技能/命中/基础类型」拼成。撞车有两条来源：
     *   ① 历史数据里两个伤害块共用同一个 `d<时间戳>` id（`addDamageBlock` 曾按毫秒取 id，同毫秒连建多块就重了）；
     *   ② 同一块内出现两条完全相同的命中行。
     * 撞车的后果是拉表的 `{#each … (entry.id)}` 抛 `each_key_duplicate` 整表白屏。
     * 这里给「第二次及以后」的同名 id 追加 `#2`/`#3`（首个保持原 id），保证条目 id 恒唯一。
     */
    const usedEntryIds = new Set<string>()
    const takeEntryId = (base: string): string => {
        if (!usedEntryIds.has(base)) {
            usedEntryIds.add(base)
            return base
        }
        let n = 2
        while (usedEntryIds.has(`${base}#${n}`)) n++
        const id = `${base}#${n}`
        usedEntryIds.add(id)
        return id
    }

    for (const db of tl.damageBlocks) {
        let pos = 0
        if (db.sourceType === 'op') {
            pos = tl.opBlocks.find((o) => o.id === db.sourceId)?.pos ?? 0
        } else {
            pos = tl.refLines.find((r) => r.id === db.sourceId)?.pos ?? 0
        }

        for (const hit of db.skillHits) {
            const comps = parseValueString(hit.ratio)

            // Determine contextual baseType: last part with an explicit suffix
            let contextBaseType = '攻击'
            for (let i = comps.length - 1; i >= 0; i--) {
                const c = comps[i]
                if (c.flatValue !== undefined) continue
                if (!c.implicitSuffix) {
                    contextBaseType = c.baseType
                    break
                }
            }

            const pctMap = new Map<string, number>()
            /** @desc 复合倍率成分（按基础类型分组）：结果页下拉据此拆出「每一因子的伤害」 */
            const partsByType = new Map<string, DamageRatioPart[]>()
            /** @desc 固定值成分（倍率串里不带 % 的部分，如 "200+300"） */
            const flatParts: DamageRatioPart[] = []
            let flatTotal = 0
            for (const c of comps) {
                if (c.flatValue !== undefined) {
                    flatTotal += c.flatValue
                    flatParts.push({ ratioNum: 0, flatValue: c.flatValue, baseType: '固定' })
                } else {
                    const resolvedType = c.implicitSuffix ? contextBaseType : c.baseType
                    const weighted = c.ratioNum * (c.mult ?? 1)
                    pctMap.set(resolvedType, (pctMap.get(resolvedType) ?? 0) + weighted)
                    const part: DamageRatioPart = {
                        ratioNum: c.ratioNum,
                        baseType: resolvedType,
                        ...(c.mult ? { mult: c.mult } : {})
                    }
                    partsByType.set(resolvedType, [...(partsByType.get(resolvedType) ?? []), part])
                }
            }

            const echoName =
                hit.skillType === '声骸技能'
                    ? (_team.find((s) => s.character === hit.character)?.echoes?.[0]?.name ?? null)
                    : null
            const displayName =
                hit.skillType === '声骸技能' && echoName
                    ? echoName + '·' + hit.hitName.replace('伤害', '') + '(' + hit.skillType + ')'
                    : hit.hitName.replace('伤害', '') + '(' + hit.skillType + ')'
            for (const [baseType, ratioSum] of pctMap) {
                const id = takeEntryId(`${db.id}-${hit.skillType}|${hit.hitName}#${baseType}`)
                temp.push({
                    item: {
                        id,
                        character: hit.character,
                        skillType: hit.skillType,
                        hitName: hit.hitName,
                        displayName,
                        // 偏谐系数段的基值是目标侧系数（处决 / 偏谐系数直伤），其余段是角色面板
                        formula: formulaOfBaseType(baseType),
                        ratioValue: ratioSum * (hit.hits ?? 1),
                        ratioUnit: '%',
                        damageBaseType: baseType,
                        damageElement: hit.element || getCharElementMap()[hit.character] || '',
                        sourceTimelineBlockId: db.sourceId,
                        hits: hit.hits ?? 1,
                        ...(hit.damageTypes?.length ? { damageTypes: [...hit.damageTypes] } : {}),
                        ratioParts: partsByType.get(baseType) ?? []
                    },
                    pos,
                    order: order++
                })
            }

            if (flatTotal > 0) {
                const id = takeEntryId(`${db.id}-${hit.skillType}|${hit.hitName}#固定`)
                temp.push({
                    item: {
                        id,
                        character: hit.character,
                        skillType: hit.skillType,
                        hitName: hit.hitName,
                        displayName,
                        formula: 'direct',
                        ratioValue: flatTotal * (hit.hits ?? 1),
                        ratioUnit: 'fixed',
                        damageBaseType: '固定',
                        damageElement: hit.element || getCharElementMap()[hit.character] || '',
                        sourceTimelineBlockId: db.sourceId,
                        hits: hit.hits ?? 1,
                        ...(hit.damageTypes?.length ? { damageTypes: [...hit.damageTypes] } : {}),
                        ratioParts: flatParts
                    },
                    pos,
                    order: order++
                })
            }
        }

        for (const nd of db.nonDirectEntries) {
            // 处决/响应段数（缺省 1）：与效应/直伤一致，倍率串在条目生成时乘上段数
            const ndHits = Math.max(1, nd.hits ?? 1)
            if (nd.category === '响应') {
                for (const responder of nd.responders ?? []) {
                    let ratio = 0
                    let element = ''
                    const groups = getSkillCache()[responder]
                    if (groups) {
                        for (const group of groups) {
                            const match = group.hits.find((h) => isResponseHit(h.name, nd.name))
                            if (match) {
                                const comps = parseValueString(match.ratio)
                                const total = comps.reduce((sum, c) => {
                                    if (c.flatValue !== undefined) return sum + c.flatValue
                                    return sum + c.ratioNum * (c.mult ?? 1)
                                }, 0)
                                if (ratio === 0) ratio = total
                                if (match.element && !element) element = match.element
                            }
                        }
                    }
                    if (!element) element = getCharElementMap()[responder] ?? ''
                    const id = takeEntryId(`${db.id}-nd|${nd.name}#${responder}`)
                    temp.push({
                        item: {
                            id,
                            character: responder,
                            skillType: '偏谐响应',
                            hitName: nd.name,
                            displayName: nd.name,
                            formula: responseFormulaOf(nd.name),
                            ratioValue: ratio * ndHits,
                            ratioUnit: '%',
                            damageBaseType: '偏谐系数',
                            damageElement: element,
                            sourceTimelineBlockId: db.sourceId,
                            hits: ndHits,
                            damageTypes: ['处决']
                        },
                        pos,
                        order: order++
                    })
                }
            } else if (nd.category === '处决') {
                const char = nd.responders?.[0] ?? ''
                const id = takeEntryId(`${db.id}-nd|${nd.name}`)
                temp.push({
                    item: {
                        id,
                        character: char,
                        skillType: '谐度破坏',
                        hitName: '谐度破坏',
                        displayName: '谐度破坏',
                        formula: 'tuneBreak',
                        ratioValue: 1600 * ndHits,
                        ratioUnit: '%',
                        damageBaseType: '偏谐系数',
                        damageElement: '物理',
                        sourceTimelineBlockId: db.sourceId,
                        hits: ndHits,
                        damageTypes: ['处决']
                    },
                    pos,
                    order: order++
                })
            } else if (nd.category === '效应') {
                if (nd.name === '电磁爆发') continue
                const isDianci = nd.name === '电磁效应'
                const burstLayers = isDianci
                    ? (db.nonDirectEntries.find((n) => n.name === '电磁爆发' && n.category === '效应')?.layers ?? 0)
                    : 0
                /**
                 * @desc 效应结算的层数倍率在**条目生成时**折算成倍率串：
                 * 公式只认条目倍率（与直伤 / 处决同一条路径），层数表不参与结算。
                 */
                const layerMult = getEffectMultiplier(nd.name, nd.layers)
                const burstMult = isDianci ? getEffectBurstMultiplier('电磁效应', burstLayers) : 0
                const hits = nd.hits ?? 1
                const ratioParts: DamageRatioPart[] =
                    burstMult > 0
                        ? [
                              { ratioNum: layerMult * 100, baseType: '效应系数' },
                              { ratioNum: burstMult * 100, baseType: '效应系数' }
                          ]
                        : [{ ratioNum: layerMult * 100, baseType: '效应系数' }]
                const id = takeEntryId(`${db.id}-nd|${nd.name}`)
                temp.push({
                    item: {
                        id,
                        character: undefined,
                        skillType: SKILL_TYPE_EFFECT,
                        hitName: nd.name,
                        displayName:
                            isDianci && burstLayers > 0
                                ? nd.name + nd.layers + '层+爆发' + burstLayers + '层'
                                : nd.name + nd.layers + '层',
                        formula: 'effect',
                        ratioValue: (layerMult + burstMult) * 100 * hits,
                        ratioUnit: '%',
                        damageBaseType: '效应系数',
                        damageElement: NON_DIRECT_ELEMENT[nd.name] ?? '',
                        sourceTimelineBlockId: db.sourceId,
                        hits,
                        damageTypes: ['效应伤害'],
                        ratioParts
                    },
                    pos,
                    order: order++
                })
            }
        }
    }

    temp.sort((a, b) => a.pos - b.pos || a.order - b.order)
    return temp.map((t) => (displayNames[t.item.id] ? { ...t.item, displayName: displayNames[t.item.id] } : t.item))
}

/** @desc 伤害条目入口：无时间线时返回空数组 */
function buildDamageEntries(_team: [CharSlot, CharSlot, CharSlot], _timelineData: TimelineData | null): DamageEntry[] {
    if (!_timelineData) return []

    const items = buildDamageEntriesFromTimeline(_timelineData, _team, _damageEntryDisplayNames)

    return items
}

export function getAllDamageEntries(): DamageEntry[] {
    return _entries
}

/** @desc ── BuffConf CRUD ── */

export function getAllBuffConfs(): BuffConf[] {
    return _buffSets
}

/** @desc 新建空 Buff 块（随机 id，默认「通用」作用域），返回新块 id */
export function createBuffSet(
    name: string,
    placement?: { tab: 'global' | 'nonGlobal'; folderId?: string | null }
): string | undefined {
    if (!assertUnlocked()) return undefined
    const tab = placement?.tab ?? 'nonGlobal'
    const folderId = placement?.folderId ?? null
    const tree = getBuffTree()
    const targetChildren =
        folderId !== null
            ? (() => {
                  const found = findNode(tree, folderId)
                  return found?.node.kind === 'folder' ? found.node.children : tree[tab]
              })()
            : tree[tab]
    const buffById = new Map(_buffSets.map((buff) => [buff.id, buff]))
    const siblingNames = new Set(
        targetChildren.map((node) =>
            node.kind === 'folder' ? node.name : buffLeafName(buffById.get(node.buffId)?.name ?? '')
        )
    )
    const folderPath = folderId !== null ? (pathNamesOf(tree, folderId, buffById) ?? []) : []
    const finalLeaf = uniqueLeafName(sanitizeLeafName(name) || '未命名BUFF块', siblingNames)
    const finalName = joinBuffPath(...folderPath, finalLeaf)
    const buffSet: BuffConf = {
        id: `buffSet-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: finalName,
        zones: [],
        scope: 'all',
        ...(tab === 'global' ? { global: true } : {})
    }
    markTableDirty()
    _buffSets = [..._buffSets, buffSet]
    if (tab === 'global') _globalBuffSetIds = [..._globalBuffSetIds, buffSet.id]
    targetChildren.push({ kind: 'buff', id: buffSet.id, buffId: buffSet.id })
    _buffTree = normalizeBuffTree(
        tree,
        _buffSets,
        _buffSets.filter((b) => b.global).map((b) => b.id)
    )
    return buffSet.id
}

/** @desc 导入接口类型：外部（工坊 share / AI）传入的 Buff 结构，scope 用导入源语义（self/self_except/team/team_only/effect_only） */
export interface ImportBuffZone {
    zoneId: string
    value: number
    override?: boolean
    /** @desc 乘区级生效条件（伤害类型 / 伤害属性；链阶只能挂在整条 Buff 上） */
    condition?: BuffCondition
    ref?: {
        targetZoneId: string
        pct: number
        threshold?: number
        lower?: number
        upper?: number
        discrete?: boolean
        divisor?: number
        multiplier?: number
        /** @desc 引用归属：本角色（`self`/`owner`）/ 出伤者（`active` → `characterIdx = -1`） */
        refOwner?: 'self' | 'owner' | 'active'
    }
}

export interface ImportBuffInput {
    /** @desc 来源全名（保留工坊文件夹，供人工导入项直接使用） */
    name: string
    /** @desc 已解析好的工程全名；存在时 store 不二次解析，避免条件文件夹重复叠加 */
    targetName?: string
    /** @desc 来源作用域（Buff 库语义）；`team`=通用（三名角色+效应）、`team_only`=全队（仅三名角色） */
    scope?: 'self' | 'self_except' | 'team' | 'team_only' | 'effect_only'
    ownerIdx?: number
    /** @desc 实例级链/阶条件（工坊 share / AI 生成按这个字段产出）：导入时换算为 `rules` */
    condition?: LegacyGateCondition
    /** @desc 新版 Buff 级规则；存在时优先于 `condition` */
    rules?: BuffRule[]
    zones: ImportBuffZone[]
}

/**
 * @desc share / Buff 库的 scope 语义 → 工程 `BuffConf.scope`（`'all' | number[]`）：由导入方传入 ownerIdx
 * （该实体归属的角色槽位，无则 -1），`self_except` / `team_only` 需要队伍总槽位数。
 *
 * 四态对齐（全项目统一叫法）：`team` = **通用**（三名角色 + 效应，`'all'`）、
 * `team_only` = **全队**（只有三名角色，`[0..n-1]`）、`effect_only` = 仅效应（`[]`）、
 * 其余是角色子集。注意「全队」与「通用」**不是一个东西**：效应伤害只有通用才吃。
 *
 * **`effect_only` 必须映射成空数组**（工具侧「效应专属」就是 `scope: []`，见 `classifyBuffScope`）：
 * 若与 `team` 一起落到 `'all'`，症状是「工坊 / 本地 Buff 库里明明是效应专属，导入工程后变成全队共享」
 * —— 而且不只是显示：`scope: 'all'` 会让这条 buff 对**所有**角色的条目都生效。AI 生成的
 * `effect_only` buff（`ai/generate/sanitize.ts` 会把效应专属标成它）走的也是本函数，同样受此影响。
 */
export function mapImportedScope(
    scope: ImportBuffInput['scope'],
    ownerIdx: number,
    teamSize: number
): 'all' | number[] {
    switch (scope) {
        case 'self':
            return ownerIdx >= 0 ? [ownerIdx] : []
        case 'self_except': {
            if (ownerIdx < 0) return 'all'
            const idxs: number[] = []
            for (let i = 0; i < teamSize; i++) if (i !== ownerIdx) idxs.push(i)
            return idxs.length ? idxs : []
        }
        case 'team_only': {
            const idxs = Array.from({ length: teamSize }, (_, i) => i)
            return idxs.length ? idxs : []
        }
        case 'effect_only':
            return []
        case 'team':
        default:
            return 'all'
    }
}

/** @desc 单批导入的同名策略：跳过 / 覆盖 / 自动补 #；自动补 # 用于无冲突弹窗的普通导入 */
export interface ImportDecisions {
    /** @desc 同名（内容不同）时：'skip' 跳过 / 'overwrite' 覆盖已有；缺省 'skip' */
    sameName?: 'skip' | 'overwrite'
    /** @desc 逐条同名决议（导入批次下标 → 跳过/覆盖）；该下标优先于 sameName */
    sameNamePerIndex?: Record<number, 'skip' | 'overwrite'>
    /** @desc 同名时保留已有条目，把导入项短名补 # 后追加 */
    autoRename?: boolean
}

export interface ImportReport {
    /** @desc 实际写入（新增 + 覆盖）的条数 */
    added: number
    /** @desc 被覆盖的已有 buff 条数 */
    overwritten: number
    /** @desc 因同名冲突被跳过的条数 */
    skipped: number
    /** @desc 归属槽位重指过的条数（链/阶从 0 号位纠正到真实主人） */
    reowned: number
}

/**
 * @desc 批量导入 Buff。
 *
 * **归属重指**：导入项自带 `ownerIdx`（由 `buff-import-utils` 按当前编队判定）。工坊与 AI 产物里的
 * 链/阶条件 charIdx 一律是 0，这里统一重写成真实归属，否则「谁的链 buff 都进 1 号位」。
 * 该实体不在编队里（owner < 0）时丢弃链/阶条件，避免显示成某个角色的门槛。
 *
 * 冲突决议由调用方（导入弹窗）给出，见 `ImportDecisions`。
 */
export function importBuffSetsWithDecisions(
    items: ImportBuffInput[],
    decisions: ImportDecisions = {},
    ownerIdx = -1,
    teamSize = 3
): ImportReport {
    const report: ImportReport = { added: 0, overwritten: 0, skipped: 0, reowned: 0 }
    if (!assertUnlocked()) return report

    const toRemove = new Set<string>()
    const fresh: BuffConf[] = []

    for (let itemIndex = 0; itemIndex < items.length; itemIndex++) {
        const item = items[itemIndex]
        const rawName = (item.targetName ?? item.name).trim()
        if (!rawName) continue
        const owner = ownerIdxOfItem(item, ownerIdx)
        // 逐条决议优先于批量决议（冲突弹窗里可以单独改某一条）
        const overwrite = (decisions.sameNamePerIndex?.[itemIndex] ?? decisions.sameName) === 'overwrite'

        const zones: BuffZoneValue[] = []
        for (const z of item.zones ?? []) {
            const zoneId = z.zoneId as BuffZoneValue['zoneId']
            if (!ZONE_MAP.has(zoneId)) continue
            const zone: BuffZoneValue = { zoneId, value: z.value }
            if (z.ref && ZONE_REF_MAP.has(z.ref.targetZoneId as never) && !ZONE_NO_REF_IDS.has(zoneId)) {
                zone.ref = {
                    // 引用归属：出伤者 → -1（引擎按本条目所属角色解算）；本角色 → 实体归属槽位
                    characterIdx: libraryRefCharacterIdx(z.ref.refOwner, owner),
                    zoneId: z.ref.targetZoneId as never,
                    threshold: z.ref.threshold ?? 0,
                    pct: z.ref.pct,
                    lower: z.ref.lower,
                    upper: z.ref.upper,
                    discrete: z.ref.discrete,
                    divisor: z.ref.divisor,
                    multiplier: z.ref.multiplier
                }
            }
            if (z.override) zone.override = true
            // 乘区级生效条件（伤害类型 / 伤害属性）随条目一起导入；链/阶由实例级统一把关
            const zoneCondition = normalizeZoneCondition(z.condition)
            if (zoneCondition) zone.condition = zoneCondition
            zones.push(zone)
        }

        // ① 旧链/阶条件升级为规则，并重指到真实归属（工坊/生成产物是 0 号位）
        const baseRules = normalizeRules(item.rules) ?? rulesFromLegacyCondition(item.condition, owner)
        const reowned = rewriteOwnerInRules(baseRules, owner)
        if (JSON.stringify(reowned) !== JSON.stringify(baseRules ?? undefined)) {
            if ((baseRules ?? []).some((rule) => rule.kind === 'chain' || rule.kind === 'refinement')) {
                report.reowned++
            }
        }

        // ② 全名：已解析项直接用 targetName；手工/AI 项现场按真实归属解析
        const target = item.targetName
            ? { fullName: rawName, rules: reowned }
            : resolveImportTarget(rawName, item.condition, owner, _initTeam ?? [], undefined, reowned)
        const name = target.fullName
        const rules = target.rules
        const mappedScope = mapImportedScope(item.scope, owner, teamSize)

        // ③ 同名冲突：同名 + 同作用域才算同一条（同实体多主人时允许同名、各自绑定）
        const sameName = _buffSets.filter(
            (s) => s.name === name && JSON.stringify(s.scope) === JSON.stringify(mappedScope)
        )
        if (sameName.length > 0) {
            if (decisions.autoRename) {
                // 保留已有条目，交给 appendImportedBuffsToTree 给导入项补 #
            } else if (!overwrite) {
                report.skipped += sameName.length
                continue
            } else {
                for (const s of sameName) toRemove.add(s.id)
                report.overwritten += sameName.length
            }
        }

        fresh.push({
            id: `buffSet-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name,
            zones,
            scope: mappedScope,
            ...(rules?.length ? { rules } : {})
        })
    }

    if (toRemove.size > 0) {
        _buffSets = _buffSets.filter((s) => !toRemove.has(s.id))
    }
    if (fresh.length > 0) {
        // 按条目名自然排序：数字段按数值（1层 < 2层 < 10层 < 11层），其余按 unicode 码点
        fresh.sort((a, b) => compareNatural(a.name, b.name))
        markTableDirty()
        _buffSets = [..._buffSets, ...fresh]
        appendImportedBuffsToTree(fresh.map((buff) => buff.id))
    } else if (toRemove.size > 0) {
        markTableDirty()
    }
    report.added = fresh.length
    return report
}

/** @desc 批量导入 Buff 块（无冲突决议的简单入口，保持既有调用方行为）：返回成功条数 */
export function importBuffSets(items: ImportBuffInput[], ownerIdx = -1, teamSize = 3) {
    return importBuffSetsWithDecisions(items, {}, ownerIdx, teamSize).added
}

/** @desc 自然排序：数字段按数值比较（1层 < 2层 < 10层 < 11层），其余按 unicode 码点比较 */
export function compareNatural(a: string, b: string): number {
    let i = 0
    let j = 0
    while (i < a.length && j < b.length) {
        const ad = /\d/.test(a[i])
        const bd = /\d/.test(b[j])
        if (ad && bd) {
            let x = i
            let y = j
            while (x < a.length && /\d/.test(a[x])) x++
            while (y < b.length && /\d/.test(b[y])) y++
            const na = BigInt(a.slice(i, x))
            const nb = BigInt(b.slice(j, y))
            if (na !== nb) return na < nb ? -1 : 1
            i = x
            j = y
        } else {
            if (a[i] !== b[j]) return a[i] < b[j] ? -1 : 1
            i++
            j++
        }
    }
    return a.length - b.length
}

/** @desc 复制 Buff 块（插入到原块之后，返回新 id；复制品自动解除全局） */
export function duplicateBuffSet(
    id: string,
    customName?: string,
    placement?: { tab: 'global' | 'nonGlobal'; folderId: string | null; index: number }
): string | undefined {
    if (!assertUnlocked()) return
    const source = _buffSets.find((s) => s.id === id)
    if (!source) return
    const newId = `buffSet-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
    const sourceTree = getBuffTree()
    const buffById = new Map(_buffSets.map((buff) => [buff.id, buff]))
    const folderPath = placement
        ? placement.folderId !== null
            ? (pathNamesOf(sourceTree, placement.folderId, buffById) ?? [])
            : []
        : buffFolderPath(source.name)
    /** @desc 目标同级名字（文件夹 + Buff 短名）：复制名撞车时继续补 `#` */
    const siblingNames = new Set<string>()
    let targetChildren: BuffTreeNode[] | null = null
    if (placement) {
        if (placement.folderId !== null) {
            const located = findNode(sourceTree, placement.folderId)
            targetChildren = located?.node.kind === 'folder' ? located.node.children : null
        } else {
            targetChildren = sourceTree[placement.tab]
        }
    }
    if (targetChildren) {
        for (const node of targetChildren) {
            siblingNames.add(node.kind === 'folder' ? node.name : buffLeafName(buffById.get(node.buffId)?.name ?? ''))
        }
    } else {
        const folderKey = folderPath.join(BUFF_PATH_SEP)
        for (const buff of _buffSets) {
            if (buff.id === id) continue
            if (buffFolderPath(buff.name).join(BUFF_PATH_SEP) === folderKey) siblingNames.add(buffLeafName(buff.name))
        }
    }
    const requested = customName ? sanitizeLeafName(customName) : ''
    const leaf = uniqueLeafName(requested || `${buffLeafName(source.name)} 复制`, siblingNames)
    const buffSet: BuffConf = {
        ...source,
        id: newId,
        name: joinBuffPath(...folderPath, leaf),
        global: false
    }
    const idx = _buffSets.findIndex((s) => s.id === id)
    const next = [..._buffSets]
    next.splice(idx + 1, 0, buffSet)
    markTableDirty()
    _buffSets = next
    if (placement) {
        const tree = getBuffTree()
        const located = placement.folderId !== null ? findNode(tree, placement.folderId) : null
        const children =
            located?.node.kind === 'folder'
                ? located.node.children
                : placement.folderId === null
                  ? tree[placement.tab]
                  : null
        if (children) {
            const insertAt = Math.min(placement.index + 1, children.length)
            children.splice(insertAt, 0, { kind: 'buff', id: newId, buffId: newId })
            _buffTree = normalizeBuffTree(
                tree,
                _buffSets,
                _buffSets.filter((b) => b.global).map((b) => b.id)
            )
        }
    }
    return newId
}

/** @desc 剪贴板粘贴项：快照里的 Buff 与它原本的 id（用于规则内 `buffActive` 引用重映射） */
export interface PasteBuffEntry {
    sourceId: string
    conf: BuffConf
}

/** @desc 把 `buffActive` 里引用的旧 id 换成新 id；不在本次粘贴集合里的引用直接丢弃 */
const remapPastedRules = (
    rules: BuffRule[] | undefined,
    idMap: ReadonlyMap<string, string>
): BuffRule[] | undefined => {
    if (!rules?.length) return undefined
    const mapped: BuffRule[] = []
    for (const rule of rules) {
        if (rule.kind !== 'buffActive') {
            mapped.push(rule)
            continue
        }
        const buffIds = [...new Set(rule.buffIds.map((id) => idMap.get(id)).filter((id): id is string => !!id))]
        if (buffIds.length > 0) mapped.push({ ...rule, buffIds })
    }
    return normalizeRules(mapped)
}

/**
 * @desc 粘贴 Buff 快照（复制-粘贴共用）：**全部换新 id**，规则内引用按旧→新重映射，
 * 未随快照带过来的引用剔除；落点由 `target` 指定（当前文件夹或当前 tab 根）。
 *
 * 与导入 API 的区别：这里保留原 Buff 的乘区/规则/作用域，不做实体归属解析，也不走同名覆盖。
 * 返回新建 Buff 的 id（顺序与入参一致，失败项不出现）。
 */
export function pasteBuffEntries(
    entries: readonly PasteBuffEntry[],
    target: { tab: 'global' | 'nonGlobal'; folderId: string | null }
): string[] {
    if (!assertUnlocked()) return []
    if (entries.length === 0) return []
    const tree = getBuffTree()
    const targetLocated = target.folderId ? findNode(tree, target.folderId) : null
    const targetChildren = target.folderId
        ? targetLocated?.node.kind === 'folder'
            ? targetLocated.node.children
            : null
        : tree[target.tab]
    if (!targetChildren) return []
    if (targetLocated && targetLocated.tab !== target.tab) return []

    const buffById = new Map(_buffSets.map((buff) => [buff.id, buff]))
    const folderPath = target.folderId !== null ? (pathNamesOf(tree, target.folderId, buffById) ?? []) : []

    const idMap = new Map<string, string>()
    const seenSourceIds = new Set<string>()
    for (const entry of entries) {
        if (!entry.sourceId || seenSourceIds.has(entry.sourceId)) continue
        seenSourceIds.add(entry.sourceId)
        idMap.set(entry.sourceId, `buffSet-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`)
    }

    const teamSize = _initTeam?.length ?? 3
    const fresh: { conf: BuffConf; desiredLeaf: string }[] = []
    for (const entry of entries) {
        const nextId = idMap.get(entry.sourceId)
        if (!nextId) continue
        const conf = JSON.parse(JSON.stringify(entry.conf)) as BuffConf
        const desiredLeaf = buffLeafName(entry.conf.name) || '未命名BUFF块'
        conf.id = nextId
        conf.name = ''
        conf.global = target.tab === 'global'
        if (conf.scope !== 'all') {
            conf.scope = conf.scope.filter((idx) => Number.isInteger(idx) && idx >= 0 && idx < teamSize)
        }
        const rules = remapPastedRules(conf.rules, idMap)
        if (rules?.length) conf.rules = rules
        else conf.rules = undefined
        fresh.push({ conf, desiredLeaf })
    }
    if (fresh.length === 0) return []

    const used = new Set(
        targetChildren.map((node) =>
            node.kind === 'folder' ? node.name : buffLeafName(buffById.get(node.buffId)?.name ?? '')
        )
    )
    const added: string[] = []
    for (const item of fresh) {
        const conf = item.conf
        const leaf = uniqueLeafName(item.desiredLeaf, used)
        used.add(leaf)
        conf.name = joinBuffPath(...folderPath, leaf)
        targetChildren.push({ kind: 'buff', id: conf.id, buffId: conf.id })
        added.push(conf.id)
    }

    markTableDirty()
    _buffSets = [..._buffSets, ...fresh.map((item) => item.conf)]
    if (target.tab === 'global') {
        _globalBuffSetIds = [..._globalBuffSetIds, ...added]
    }
    _buffTree = normalizeBuffTree(tree, _buffSets, _globalBuffSetIds)
    syncBuffNamesFromTree(_buffTree)
    return added
}

/** @desc 设置 Buff 作用域（全局 buff 不允许改） */
export function setBuffSetScope(setId: string, scope: 'all' | number[]) {
    if (!assertUnlocked()) return
    if (_globalBuffSetIds.includes(setId)) return
    markTableDirty()
    _buffSets = _buffSets.map((s) => (s.id === setId ? { ...s, scope } : s))
}

/**
 * @desc 设置 Buff 级规则（全部 AND；空数组 = 无条件，字段一并清除）。
 *
 * `_buffSets` 里只保留合法规则（`normalizeRules`）。`buffActive` 的成环校验在界面层完成
 * （`cyclePathOf` 用于创建/编辑时给 toast）；这里只做结构归一化，保证任何写入路径都不会留下脏规则。
 */
export function setBuffSetRules(setId: string, rules: BuffRule[] | null) {
    if (!assertUnlocked()) return
    const normalized = normalizeRules(rules ?? undefined)
    markTableDirty()
    _buffSets = _buffSets.map((s) =>
        s.id === setId ? { ...s, ...(normalized ? { rules: normalized } : { rules: undefined }) } : s
    )
}

/** @desc 把某角色的槽位从规则里换掉（链/阶/面板规则的角色归属整体重指） */
export function rewriteBuffRuleOwner(setId: string, charIdx: number) {
    if (!assertUnlocked()) return
    const buff = _buffSets.find((s) => s.id === setId)
    if (!buff) return
    setBuffSetRules(setId, rewriteOwnerInRules(buff.rules, charIdx) ?? null)
}

/** @desc 对某个 Buff 的乘区条目列表做不可变变换 */
const withZones = (buff: BuffConf, transform: (zones: BuffZoneValue[]) => BuffZoneValue[]): BuffConf => ({
    ...buff,
    zones: transform(buff.zones ?? [])
})

/**
 * @desc 按**下标**修改某个乘区条目（同一乘区可被添加多次，各自独立配置数值/引用/条件）。
 * 右栏「添加乘区」后每个条目就是一个独立实例，因此界面按位置而非 zoneId 定位。
 */
export function updateZoneAt(setId: string, zoneIndex: number, updater: (zone: BuffZoneValue) => BuffZoneValue): void {
    if (!assertUnlocked()) return
    markTableDirty()
    _buffSets = _buffSets.map((s) =>
        s.id === setId ? withZones(s, (zones) => zones.map((z, i) => (i === zoneIndex ? updater(z) : z))) : s
    )
}

/** @desc 按下标移除某个乘区条目 */
export function removeZoneAt(setId: string, zoneIndex: number): void {
    if (!assertUnlocked()) return
    markTableDirty()
    _buffSets = _buffSets.map((s) =>
        s.id === setId ? withZones(s, (zones) => zones.filter((_, i) => i !== zoneIndex)) : s
    )
}

/** @desc 按下标设置某乘区条目的数值 */
export function setZoneValueAt(setId: string, zoneIndex: number, value: number): void {
    updateZoneAt(setId, zoneIndex, (z) => ({ ...z, value }))
}

/** @desc 按下标设置某乘区条目的生效条件（链/阶会被强制剥离，属整块硬性条件） */
export function setZoneConditionAt(setId: string, zoneIndex: number, condition: BuffCondition | null): void {
    const normalized = condition ? normalizeCondition(condition) : null
    const isEmpty = !normalized || isConditionEmpty(normalized)
    updateZoneAt(setId, zoneIndex, (z) => ({
        ...z,
        ...(isEmpty ? { condition: undefined } : { condition: normalized })
    }))
}

/** @desc 按下标切换某乘区条目的「追加/覆盖」标记（extraRatio 恒为追加；覆盖时清除引用） */
export function setZoneOverrideAt(setId: string, zoneIndex: number, override: boolean): void {
    if (!assertUnlocked()) return
    const zoneId = _buffSets.find((s) => s.id === setId)?.zones?.[zoneIndex]?.zoneId
    if (!zoneId) return
    const nextOverride = ZONE_NO_OVERRIDE_IDS.has(zoneId) ? false : override
    markTableDirty()
    _buffSets = _buffSets.map((s) => {
        if (s.id !== setId) return s
        return withZones(s, (list) =>
            list.map((z, i) => {
                if (i === zoneIndex) {
                    return { ...z, override: nextOverride || undefined, ref: nextOverride ? undefined : z.ref }
                }
                // 同一 Buff 内每个乘区只允许一个覆盖条目：开启覆盖时清掉同乘区其它条目的覆盖
                if (nextOverride && z.zoneId === zoneId && z.override) return { ...z, override: undefined }
                return z
            })
        )
    })
}

/** @desc 按下标设置某乘区条目的引用转模配置（有引用时清除覆盖标记） */
export function setZoneRefAt(
    setId: string,
    zoneIndex: number,
    ref: import('$lib/calc/calculation.types').ZoneRef | null
): void {
    updateZoneAt(setId, zoneIndex, (z) => ({ ...z, ref: ref ?? undefined, override: ref ? undefined : z.override }))
}

/** @desc ── 乘区级生效条件（条件挂在具体乘区条目上）── */

/** @desc 读取某乘区条目的生效条件（同一乘区可有多条，取第一条命中的） */
export function getBuffSetZoneCondition(setId: string, zoneId: string): BuffCondition | undefined {
    const bs = _buffSets.find((s) => s.id === setId)
    if (!bs) return undefined
    return bs.zones.find((z) => z.zoneId === (zoneId as ZoneId))?.condition
}

/**
 * @desc 设置某乘区的生效条件（伤害类型 / 伤害属性）。
 * 链条件与阶条件是整个 Buff 的硬性条件，这里会被强制剥离（不允许挂到乘区上）。
 */
export function setBuffSetZoneCondition(setId: string, zoneId: string, condition: BuffCondition | null): void {
    if (!assertUnlocked()) return
    const normalized = condition ? normalizeCondition(condition) : null
    const isEmpty = !normalized || isConditionEmpty(normalized)
    markTableDirty()
    _buffSets = _buffSets.map((s) => {
        if (s.id !== setId) return s
        return withZones(s, (zones) =>
            zones.map((z) =>
                z.zoneId === (zoneId as ZoneId)
                    ? { ...z, ...(isEmpty ? { condition: undefined } : { condition: normalized }) }
                    : z
            )
        )
    })
}

/** @desc 设置某乘区的引用（存在引用时清除 override 标记） */
export function setBuffSetZoneRef(
    setId: string,
    zoneId: string,
    ref: import('$lib/calc/calculation.types').ZoneRef | null
) {
    if (!assertUnlocked()) return
    markTableDirty()
    _buffSets = _buffSets.map((s) => {
        if (s.id !== setId) return s
        return withZones(s, (zones) =>
            zones.map((z) =>
                z.zoneId === zoneId ? { ...z, ref: ref ?? undefined, override: ref ? undefined : z.override } : z
            )
        )
    })
}

/**
 * @desc 按乘区 id 切换「追加/覆盖」标记（extraRatio 恒为追加；覆盖时清除引用）。
 * 覆盖唯一：同一 Buff 内每个乘区只保留一个覆盖条目 —— 开启时落在该乘区的第一条，其余条目取消覆盖。
 */
export function setBuffSetZoneOverride(setId: string, zoneId: string, override: boolean) {
    if (!assertUnlocked()) return
    const nextOverride = ZONE_NO_OVERRIDE_IDS.has(zoneId) ? false : override
    markTableDirty()
    let assigned = false
    _buffSets = _buffSets.map((s) => {
        if (s.id !== setId) return s
        return withZones(s, (zones) =>
            zones.map((z) => {
                if (z.zoneId !== (zoneId as ZoneId)) return z
                if (!nextOverride) return { ...z, override: undefined }
                if (assigned) return { ...z, override: undefined }
                assigned = true
                return { ...z, override: true, ref: undefined }
            })
        )
    })
}

/** @desc 并入/移出全局：并入时清理该 buff 在全部条目上的绑定并加入全局列表，随后重建全局绑定 */
export function setBuffSetGlobal(id: string, global: boolean): boolean {
    if (!assertUnlocked()) return false
    const bs = _buffSets.find((s) => s.id === id)
    if (!bs) return false
    const buffById = new Map(_buffSets.map((buff) => [buff.id, buff]))
    const movedTree =
        bs.global === global
            ? _buffTree
            : moveBuffNodesToTabPath(_buffTree, [id], global ? 'global' : 'nonGlobal', buffById)
    markTableDirty()
    _buffSets = _buffSets.map((s) => (s.id === id ? { ...s, global } : s))
    _globalBuffSetIds = global
        ? [..._globalBuffSetIds.filter((sid) => sid !== id), id]
        : _globalBuffSetIds.filter((sid) => sid !== id)
    _buffTree = normalizeBuffTree(movedTree, _buffSets, _globalBuffSetIds)
    syncBuffNamesFromTree(_buffTree)

    if (global) {
        const next: Record<string, string[]> = {}
        for (const [entryId, setIds] of Object.entries(_damageEntryBuffSetIds)) {
            const filtered = setIds.filter((sid) => sid !== id)
            if (filtered.length > 0) next[entryId] = filtered
        }
        _damageEntryBuffSetIds = next
    }

    rebindGlobalBuffs()
    if (_onupdate) {
        _updateInFlight = true
        _onupdate(getCalcState())
    }
    return true
}

/** @desc 删除前预览：删除这些 Buff 会**级联**带走哪些依赖方（含传入项自身；不含受保护的全局 Buff） */
export function buffDeleteCascadeOf(ids: readonly string[]): string[] {
    const deletable = _buffSets.filter((b) => !_globalBuffSetIds.includes(b.id))
    const roots = ids.filter((id) => !_globalBuffSetIds.includes(id))
    const cascade = cascadeDeleteIdsOf(deletable, roots)
    return cascade.filter((id) => deletable.some((b) => b.id === id))
}

/** @desc 删除 Buff 块（全局 buff 不可删），级联删除依赖它的 Buff 并清理所有条目上的绑定 */
export function deleteBuffSet(id: string) {
    deleteBuffSets([id])
}

/**
 * @desc 批量删除 Buff 块（跳过全局 buff），同时清理所有条目上的绑定。
 *
 * **级联语义**：某个 Buff 的 `buffActive` 规则引用了被删项时，它自己也就永远无法生效 ——
 * 因此级联删除这些依赖方（`all` 规则引用任一被删即删；`any` 规则引用全部被删才删）。
 * 界面上由调用方先用 `buffDeleteCascadeOf` 列出将级联删除的项并二次确认。
 * 存活的 Buff 上，被删项的引用会被从 `buffActive` 里剪掉（`any` 规则因此继续按存活项判定）。
 */
export function deleteBuffSets(ids: string[]) {
    if (!assertUnlocked()) return
    const roots = ids.filter((id) => !_globalBuffSetIds.includes(id))
    if (roots.length === 0) return
    const cascade = buffDeleteCascadeOf(roots)
    const removed = new Set(cascade)
    if (removed.size === 0) return
    markTableDirty()
    _buffSets = _buffSets.flatMap((s) => {
        if (removed.has(s.id)) return []
        const pruned = pruneRuleDependencies(s.rules, cascade)
        if (pruned === s.rules) return [s]
        return [{ ...s, ...(pruned ? { rules: pruned } : { rules: undefined }) }]
    })
    const next: Record<string, string[]> = {}
    for (const [entryId, setIds] of Object.entries(_damageEntryBuffSetIds)) {
        const filtered = setIds.filter((sid) => !removed.has(sid))
        if (filtered.length > 0) next[entryId] = filtered
    }
    _damageEntryBuffSetIds = next
    removeBuffNodesFromTree([...removed])
}

/** @desc 批量并入/移出全局（跳过 global- 内置块），并入时清理条目绑定并重建全局自动绑定 */
export function setBuffSetsGlobal(ids: string[], global: boolean): boolean {
    if (!assertUnlocked()) return false
    const targets = ids.filter((id) => !id.startsWith('global-') && _buffSets.some((s) => s.id === id))
    if (targets.length === 0) return false
    const idSet = new Set(targets)
    const buffById = new Map(_buffSets.map((buff) => [buff.id, buff]))
    const treeMoving = targets.filter((id) => {
        const buff = _buffSets.find((s) => s.id === id)
        return buff ? buff.global !== global : false
    })
    const movedTree =
        treeMoving.length > 0
            ? moveBuffNodesToTabPath(_buffTree, treeMoving, global ? 'global' : 'nonGlobal', buffById)
            : _buffTree
    _buffSets = _buffSets.map((s) => (idSet.has(s.id) ? { ...s, global } : s))
    _globalBuffSetIds = global
        ? [..._globalBuffSetIds.filter((sid) => !idSet.has(sid)), ...targets]
        : _globalBuffSetIds.filter((sid) => !idSet.has(sid))
    _buffTree = normalizeBuffTree(movedTree, _buffSets, _globalBuffSetIds)
    syncBuffNamesFromTree(_buffTree)
    if (global) {
        const next: Record<string, string[]> = {}
        for (const [entryId, setIds] of Object.entries(_damageEntryBuffSetIds)) {
            const filtered = setIds.filter((sid) => !idSet.has(sid))
            if (filtered.length > 0) next[entryId] = filtered
        }
        _damageEntryBuffSetIds = next
    }
    rebindGlobalBuffs()
    if (_onupdate) {
        _updateInFlight = true
        _onupdate(getCalcState())
    }
    return true
}

/** @desc 重命名 Buff 块（输入短名；按当前父文件夹路径拼全名） */
export function renameBuffSet(id: string, name: string) {
    if (!assertUnlocked()) return
    if (name.includes('\\')) return
    const leaf = sanitizeLeafName(name)
    if (!leaf) return
    const tree = getBuffTree()
    const located = findNode(tree, id)
    const buffById = new Map(_buffSets.map((buff) => [buff.id, buff]))
    const folderPath = located?.parentFolder != null ? (pathNamesOf(tree, located.parentFolder.id, buffById) ?? []) : []
    const full = joinBuffPath(...folderPath, leaf)
    markTableDirty()
    _buffSets = _buffSets.map((s) => (s.id === id ? { ...s, name: full } : s))
}

/** @desc 给 Buff 块新增一个乘区条目（默认值 0；同一乘区可添加多次） */
export function addZoneToBuffSet(setId: string, zoneId: string) {
    if (!assertUnlocked()) return
    markTableDirty()
    _buffSets = _buffSets.map((s) =>
        s.id === setId
            ? withZones(s, (zones) => [...zones, { zoneId: zoneId as ZoneId, value: 0 } as BuffZoneValue])
            : s
    )
}

/** @desc 从 Buff 块移除某乘区的全部条目 */
export function removeZoneFromBuffSet(setId: string, zoneId: string) {
    if (!assertUnlocked()) return
    markTableDirty()
    _buffSets = _buffSets.map((s) =>
        s.id === setId ? withZones(s, (zones) => zones.filter((z) => z.zoneId !== (zoneId as ZoneId))) : s
    )
}

/** @desc 设置某乘区条目的数值（按 zoneId 命中第一条；$state 深代理原地修改，避免整数组替换） */
export function setBuffSetZoneValue(setId: string, zoneId: string, value: number) {
    if (!assertUnlocked()) return
    const bs = _buffSets.find((s) => s.id === setId)
    if (!bs) return
    const zone = bs.zones.find((z) => z.zoneId === (zoneId as ZoneId))
    if (!zone) return
    markTableDirty()
    zone.value = value
}

/** @desc ── 跨角色引用：本条目可勾选的「影响源」Buff ── */

export type { PaneEffectSource } from '$lib/buff/pane-effects'

/**
 * @desc 某条目的「影响源」Buff：这些 Buff 的作用域指向**被本条目引用的角色**，且会改写被引用的那个面板乘区。
 *
 * 口径与引擎一致（伤害是当下的）：本条目引用的角色面板只由**绑定到本条目**的 Buff 组成，
 * 所以把这些 Buff 勾到本条目上就会参与该角色在这一段的面板计算 —— 因此它们要作为本条目的可勾选项
 * 出现在拉表里（平铺的该角色组、下拉的该条目 BUFF 区），而不是塞进引用配置弹窗。
 *
 * @returns buffId → { 被引用角色槽位, 被改写的面板乘区键 }
 */
export function getPaneEffectSources(entryId: string): Record<string, PaneEffectSource> {
    const entry = _entries.find((e) => e.id === entryId)
    if (!entry) return {}
    const team = _initTeam
    const charIdx = entry.character && team ? team.findIndex((s) => s.character === entry.character) : -1
    return paneEffectSourcesOf(charIdx, isEffectEntry(entry), _damageEntryBuffSetIds[entryId] ?? [], _buffSets)
}

/** @desc ── Entry-BuffConf 绑定 ── */

export function getBuffSetIdsForEntry(entryId: string): string[] {
    return _damageEntryBuffSetIds[entryId] ?? []
}

/** @desc 覆写条目绑定的 Buff 集合（框选/行列头批量用）。**写入即去重**：重复 id 会让拉表的 `{#each … (setId)}` 崩掉 */
export function setBuffSetIdsForEntry(entryId: string, setIds: string[]): boolean {
    if (!assertUnlocked()) return false
    markTableDirty()
    _damageEntryBuffSetIds = { ..._damageEntryBuffSetIds, [entryId]: [...new Set(setIds)] }
    notifySelfUpdate()
    return true
}

/** @desc 批量覆写多个条目绑定的 Buff 集合（框选批量用；单次变更单次通知） */
export function setBuffSetIdsForEntries(map: Record<string, string[]>): boolean {
    if (!assertUnlocked()) return false
    if (Object.keys(map).length === 0) return false
    const next = { ..._damageEntryBuffSetIds }
    for (const [entryId, setIds] of Object.entries(map)) {
        next[entryId] = [...new Set(setIds)]
    }
    markTableDirty()
    _damageEntryBuffSetIds = next
    notifySelfUpdate()
    return true
}

/** @desc 切换条目↔Buff 的单条绑定 */
export function toggleBuffSetForEntry(entryId: string, setId: string) {
    if (!assertUnlocked()) return
    markTableDirty()
    const current = _damageEntryBuffSetIds[entryId] ?? []
    if (current.includes(setId)) {
        _damageEntryBuffSetIds = { ..._damageEntryBuffSetIds, [entryId]: current.filter((id) => id !== setId) }
    } else {
        _damageEntryBuffSetIds = { ..._damageEntryBuffSetIds, [entryId]: [...current, setId] }
    }
    notifySelfUpdate()
}

/** @desc ── 条目伤害类型（只读：排轴阶段已确定）── */

export function getDamageTypesForEntry(entryId: string): string[] {
    return _entries.find((entry) => entry.id === entryId)?.damageTypes ?? []
}

/**
 * @desc 设置伤害条目的**显示名**（只影响 displayName，不改底层命中 id / Buff 绑定）。
 * 空串表示恢复默认显示名。
 */
export function setDamageEntryDisplayName(entryId: string, name: string): boolean {
    if (!assertUnlocked()) return false
    markTableDirty()
    const trimmed = name.trim()
    const next = { ..._damageEntryDisplayNames }
    if (trimmed) next[entryId] = trimmed
    else delete next[entryId]
    _damageEntryDisplayNames = next
    return true
}

/** @desc ── Buff 弹窗开关 ── */

export function getShowBuffModal(): boolean {
    return _showBuffModal
}
export function setShowBuffModal(v: boolean) {
    _showBuffModal = v
}

/** @desc ── 生效配置（链/阶）── */

export function getConditionProfile(): ConditionProfile {
    return _conditionProfile
}

/** @desc 链/阶档位变更回调（由 +page 注入写回工程，覆盖弹窗/AI 工具等全部改动路径，保证 restore 恒为最新） */
let _profileChangeListener: (() => void) | undefined = $state()

export function setProfileChangeListener(fn: (() => void) | undefined) {
    _profileChangeListener = fn
}

/** @desc 从工程文件恢复链/阶配置（导入/加载工程时调用） */
export function setConditionProfile(profile: ConditionProfile | undefined) {
    if (profile && Array.isArray(profile.chains) && Array.isArray(profile.refinements)) {
        _conditionProfile = { chains: profile.chains, refinements: profile.refinements }
    }
}

/** @desc 设置某角色槽位的共鸣链档位 */
export function setConditionProfileChains(idx: number, value: number) {
    _conditionProfile = {
        ..._conditionProfile,
        chains: _conditionProfile.chains.map((c, j) => (j === idx ? value : c))
    }
    _profileChangeListener?.()
}

/** @desc 设置某角色槽位的武器精炼档位 */
export function setConditionProfileRefinements(idx: number, value: number) {
    _conditionProfile = {
        ..._conditionProfile,
        refinements: _conditionProfile.refinements.map((r, j) => (j === idx ? value : r))
    }
    _profileChangeListener?.()
}

/** @desc 按拖拽结果重排非全局 Buff 块（全局固定在最前） */
export function reorderNonGlobalBuffSets(orderedIds: string[]) {
    if (!assertUnlocked()) return
    const global = _buffSets.filter((bs) => _globalBuffSetIds.includes(bs.id))
    const nonGlobalMap = new Map(_buffSets.filter((bs) => !_globalBuffSetIds.includes(bs.id)).map((bs) => [bs.id, bs]))
    const reordered = orderedIds.map((id) => nonGlobalMap.get(id)).filter(Boolean) as BuffConf[]
    const remaining = _buffSets.filter((bs) => !_globalBuffSetIds.includes(bs.id) && !orderedIds.includes(bs.id))
    markTableDirty()
    _buffSets = [...global, ...reordered, ...remaining]
}

/** @desc ── 持久化 ── */

export function getCalcElementMap() {
    return getCharElementMap()
}

export function getGlobalBuffSetIds(): string[] {
    return _globalBuffSetIds
}

// ── 显式 Buff 文件夹树 ──

/** @desc 读显式树（按当前 Buff/global 状态归一化） */
export function getBuffTree(): BuffTreeState {
    return normalizeBuffTree(_buffTree, _buffSets, _globalBuffSetIds)
}

/** @desc 读某个 tab 的根节点列表 */
export function getBuffTreeRoot(tab: 'global' | 'nonGlobal'): BuffTreeNode[] {
    return getBuffTree()[tab]
}

/**
 * @desc 清理空文件夹（**只在 Buff 弹窗关闭 / 保存时调用**）：全局与非全局两棵树都清，根节点受保护。
 *
 * 时机是刻意选的：新建 Buff 的文件夹选择器会临时建出空文件夹，即时清理会把用户刚建的文件夹删掉
 * （见 requirements.md A1）；放到关闭/保存时清理，用户看不到「自己刚建就被删」。
 * 返回被清掉的文件夹数量（0 = 无变化，不写状态）。
 */
export function pruneEmptyBuffFolders(): number {
    const { tree, removedIds } = pruneEmptyFolders(normalizeBuffTree(_buffTree, _buffSets, _globalBuffSetIds))
    if (removedIds.length === 0) return 0
    commitBuffTree(tree)
    return removedIds.length
}

/** @desc 树是文件夹/排序真源：把每个 Buff 的全名同步成「树路径 + 短名」 */
const syncBuffNamesFromTree = (tree: BuffTreeState): void => {
    const buffById = new Map(_buffSets.map((buff) => [buff.id, buff]))
    const names = new Map<string, string>()
    const walk = (nodes: readonly BuffTreeNode[], folderPath: string[]): void => {
        for (const node of nodes) {
            if (node.kind === 'folder') {
                walk(node.children, [...folderPath, node.name])
                continue
            }
            const buff = buffById.get(node.buffId)
            if (!buff) continue
            names.set(buff.id, joinBuffPath(...folderPath, buffLeafName(buff.name)))
        }
    }
    walk(tree.global, [])
    walk(tree.nonGlobal, [])
    if (names.size === 0) return
    _buffSets = _buffSets.map((buff) => {
        const name = names.get(buff.id)
        return name && name !== buff.name ? { ...buff, name } : buff
    })
}

const commitBuffTree = (next: BuffTreeState): void => {
    markTableDirty()
    // 改名/移动文件夹时先把后代全名改到新路径，再按名字归一化，避免被旧名字拉回旧文件夹
    syncBuffNamesFromTree(next)
    _buffTree = normalizeBuffTree(next, _buffSets, _globalBuffSetIds)
    syncBuffNamesFromTree(_buffTree)
    if (_onupdate) {
        _updateInFlight = true
        _onupdate(getCalcState())
    }
}

/** @desc 从树里移除若干 Buff 节点（删除 Buff 后同步；不单独 mark） */
const removeBuffNodesFromTree = (ids: readonly string[]): void => {
    if (ids.length === 0) return
    const idSet = new Set(ids)
    const filter = (nodes: readonly BuffTreeNode[]): BuffTreeNode[] =>
        nodes
            .filter((node) => node.kind !== 'buff' || !idSet.has(node.buffId))
            .map((node) => (node.kind === 'folder' ? { ...node, children: filter(node.children) } : node))
    _buffTree = normalizeBuffTree(
        { global: filter(_buffTree.global), nonGlobal: filter(_buffTree.nonGlobal) },
        _buffSets,
        _globalBuffSetIds
    )
}

const makeTreeFolderId = (): string => `folder-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`

/** @desc 导入 Buff：按全名路径纯追加；同文件夹撞名 Buff 末尾补 `#` */
const appendImportedBuffsToTree = (ids: readonly string[]): void => {
    if (ids.length === 0) return
    const buffById = new Map(_buffSets.map((buff) => [buff.id, buff]))
    let tree = getBuffTree()
    for (const id of ids) {
        const buff = buffById.get(id)
        if (!buff) continue
        const desired = uniqueBuffFullName(tree, buff, buffById)
        if (desired !== buff.name) {
            const renamed = { ...buff, name: desired }
            buffById.set(id, renamed)
            _buffSets = _buffSets.map((item) => (item.id === id ? renamed : item))
        }
        tree = appendBuffToTree(tree, buffById.get(id)!, _initTeam ?? [], buffById)
    }
    _buffTree = normalizeBuffTree(tree, _buffSets, _globalBuffSetIds)
}

/** @desc 根目录或某文件夹的直接子节点 */
const childrenOfContainer = (
    tree: BuffTreeState,
    containerId: string | null,
    tab: 'global' | 'nonGlobal'
): BuffTreeNode[] | null => {
    if (containerId === null) return tree[tab]
    const located = findNode(tree, containerId)
    return located?.node.kind === 'folder' ? located.node.children : null
}

const folderDepthOf = (tree: BuffTreeState, folderId: string | null): number | null => {
    if (folderId === null) return 0
    const walk = (nodes: readonly BuffTreeNode[], depth: number): number | null => {
        for (const node of nodes) {
            if (node.kind !== 'folder') continue
            if (node.id === folderId) return depth
            const found = walk(node.children, depth + 1)
            if (found !== null) return found
        }
        return null
    }
    return walk([...tree.global, ...tree.nonGlobal], 1)
}

/** @desc 新建文件夹（同级唯一；文件夹最多两级） */
export function createBuffTreeFolder(
    name: string,
    tab: 'global' | 'nonGlobal',
    parentId: string | null = null
): string | undefined {
    if (!assertUnlocked()) return
    const tree = getBuffTree()
    const parentDepth = folderDepthOf(tree, parentId)
    if (parentDepth === null || parentDepth >= 2) return
    const children = childrenOfContainer(tree, parentId, tab)
    if (!children) return
    if (name.includes('\\')) return
    const folderName = name.trim().slice(0, 40)
    if (!folderName) return
    if (children.some((node) => node.kind === 'folder' && node.name === folderName)) return
    const id = makeTreeFolderId()
    children.push({ kind: 'folder', id, name: folderName, children: [] })
    commitBuffTree(tree)
    return id
}

/** @desc 重命名文件夹（同级唯一） */
export function renameBuffTreeFolder(id: string, name: string): void {
    if (!assertUnlocked()) return
    const nextName = name.trim().slice(0, 40)
    if (!nextName || nextName.includes('\\')) return
    const tree = getBuffTree()
    const located = findNode(tree, id)
    if (!located || located.node.kind !== 'folder') return
    const siblings = located.parent ?? []
    if (siblings.some((node) => node.id !== id && node.kind === 'folder' && node.name === nextName)) return
    located.node.name = nextName
    commitBuffTree(tree)
}

/** @desc 删除非全局文件夹（递归删除文件夹与其中 Buff；全局树保护，不可删） */
export function deleteBuffTreeFolder(id: string): boolean {
    if (!assertUnlocked()) return false
    const tree = getBuffTree()
    const located = findNode(tree, id)
    if (!located || located.node.kind !== 'folder') return false
    if (located.tab === 'global') return false
    const buffIds = collectBuffIds([located.node])
    if (located.parent) {
        const index = located.parent.indexOf(located.node)
        if (index >= 0) located.parent.splice(index, 1)
    }
    if (buffIds.length > 0) deleteBuffSets(buffIds)
    commitBuffTree(tree)
    return true
}

/** @desc 移动文件夹 / Buff 到某个容器；保持同一 tab，检查深度与自嵌套 */
export function moveBuffTreeNode(id: string, targetFolderId: string | null): boolean {
    if (!assertUnlocked()) return false
    const tree = getBuffTree()
    const located = findNode(tree, id)
    if (!located) return false
    const targetChildren = childrenOfContainer(tree, targetFolderId, located.tab)
    if (!targetChildren) return false
    if (located.node.kind === 'folder') {
        if (targetFolderId === id) return false
        const targetDepth = folderDepthOf(tree, targetFolderId)
        if (targetDepth === null || targetDepth >= 2) return false
        // 把带子文件夹的一级塞进另一级会产生三级文件夹
        if (targetFolderId && located.node.children.some((child) => child.kind === 'folder')) return false
        // 不能把文件夹塞进自己的后代
        const contains = (nodes: readonly BuffTreeNode[], target: string): boolean =>
            nodes.some((node) => node.kind === 'folder' && (node.id === target || contains(node.children, target)))
        if (targetFolderId && contains(located.node.children, targetFolderId)) return false
    }
    const source = located.parent
    if (!source) return false
    const index = source.indexOf(located.node)
    if (index >= 0) source.splice(index, 1)
    targetChildren.push(located.node)
    commitBuffTree(tree)
    return true
}

/** @desc 文件夹在同级上移/下移（全局树也允许） */
export function moveBuffFolderSibling(id: string, delta: -1 | 1): void {
    if (!assertUnlocked()) return
    const tree = getBuffTree()
    const located = findNode(tree, id)
    if (!located || located.node.kind !== 'folder' || !located.parent) return
    const index = located.parent.indexOf(located.node)
    const target = index + delta
    if (index < 0 || target < 0 || target >= located.parent.length) return
    const [node] = located.parent.splice(index, 1)
    located.parent.splice(target, 0, node)
    commitBuffTree(tree)
}

/** @desc 重排某容器的直接子节点（parentKey=global/nonGlobal/文件夹 id） */
export function reorderBuffTreeChildren(parentKey: string, orderedIds: readonly string[]): void {
    if (!assertUnlocked()) return
    const tree = getBuffTree()
    const isRoot = parentKey === 'global' || parentKey === 'nonGlobal'
    const children = isRoot
        ? tree[parentKey as 'global' | 'nonGlobal']
        : childrenOfContainer(tree, parentKey, 'nonGlobal')
    if (!children) return
    const byId = new Map(children.map((node) => [node.id, node] as const))
    const reordered = orderedIds.map((id) => byId.get(id)).filter((node): node is BuffTreeNode => !!node)
    const remaining = children.filter((node) => !orderedIds.includes(node.id))
    children.splice(0, children.length, ...reordered, ...remaining)
    commitBuffTree(tree)
}

/** @desc 切换 global 前按全名路径把 Buff 搬到目标 tab（源文件夹保留） */
const moveBuffNodesToTabPath = (
    tree: BuffTreeState,
    buffIds: readonly string[],
    toTab: 'global' | 'nonGlobal',
    buffById: ReadonlyMap<string, BuffConf>
): BuffTreeState => {
    const next = cloneBuffTree(tree)
    for (const buffId of buffIds) {
        const path = pathNamesOf(next, buffId, buffById)
        const located = findNode(next, buffId)
        if (!path || !located || located.node.kind !== 'buff') continue
        const source = located.parent
        if (source) {
            const index = source.indexOf(located.node)
            if (index >= 0) source.splice(index, 1)
        }
        let container = next[toTab]
        for (const folderName of path.slice(0, -1)) {
            let folder = container.find(
                (node): node is Extract<BuffTreeNode, { kind: 'folder' }> =>
                    node.kind === 'folder' && node.name === folderName
            )
            if (!folder) {
                folder = { kind: 'folder', id: makeTreeFolderId(), name: folderName, children: [] }
                container.push(folder)
            }
            container = folder.children
        }
        container.push({ kind: 'buff', id: located.node.buffId, buffId: located.node.buffId })
    }
    return next
}

/** @desc 增益阶段快照：只含 Buff 实例与文件夹树 */
export function getBuffConfigState(): BuffConfigState {
    const normalizedTree = normalizeBuffTree(_buffTree, _buffSets, _globalBuffSetIds)
    return JSON.parse(
        JSON.stringify({
            buffSets: _buffSets,
            buffTree: normalizedTree
        })
    )
}

/** @desc 拉表阶段快照：条目绑定与显示名 */
export function getCalcTableState(): CalcTableState {
    return JSON.parse(
        JSON.stringify({
            damageEntryBuffSetIds: _damageEntryBuffSetIds,
            damageEntryDisplayNames: _damageEntryDisplayNames
        })
    )
}

/** @desc 导出当前计算态深拷贝快照（供计算与旧接口使用） */
export function getCalcState(): CalcState {
    const normalizedTree = normalizeBuffTree(_buffTree, _buffSets, _globalBuffSetIds)
    return JSON.parse(
        JSON.stringify({
            buffSets: _buffSets,
            damageEntryBuffSetIds: _damageEntryBuffSetIds,
            damageEntryDisplayNames: _damageEntryDisplayNames,
            buffTree: normalizedTree,
            buffTreeVersion: BUFF_TREE_VERSION
        })
    )
}

/**
 * @desc 通知宿主持久化当前计算态（写操作**自身**触发时用）。
 *
 * `_updateInFlight` 是「这次回写是我自己造成的」的声明：宿主把状态作为 savedState 传回
 * `init()` 时按自证回写处理（见 `init()` 开头的分支），跳过全量重载。
 * 少了这一步，一次勾选就会重建条目 / 列序 / 整表结构，拉表点击会明显发涩。
 */
function notifySelfUpdate(): void {
    if (!_onupdate) return
    _updateInFlight = true
    _onupdate(getCalcState())
}

/** @desc 通知宿主持久化当前计算态（AI 工具修改后调用） */
export function notifyCalcUpdate() {
    markTableDirty()
    notifySelfUpdate()
}

/**
 * @desc 用给定快照**回滚**整份表格（Buff 配置弹窗「不保存」丢弃本次会话改动用）。
 *
 * 复用 `applyTableSnapshot`（含宿主回写），因此工程文件也会回到快照状态；
 * 回滚本身也压一次撤销栈，用户仍可 Ctrl+Z 把丢弃的改动拿回来。
 */
export function restoreCalcSnapshot(snapshot: CalcState): void {
    if (!assertUnlocked()) return
    applyTableSnapshot(snapshot)
    markTableDirty()
}

/** @desc 伤害条目被复制/拆分后，按旧 id→新 id 映射重绑 buff 与伤害类型（key 前缀匹配） */
export function remapDuplicatedDamageBuffs(damageMap: Record<string, string>) {
    const pairs = Object.entries(damageMap).filter(([, newId]) => Boolean(newId))
    if (pairs.length === 0) return

    const remapTable = <T>(table: Record<string, T>): Record<string, T> => {
        const next: Record<string, T> = { ...table }
        for (const [oldId, newId] of pairs) {
            for (const [key, value] of Object.entries(table)) {
                if (!key.startsWith(oldId + '-')) continue
                next[newId + key.slice(oldId.length)] = value
            }
        }
        return next
    }

    markTableDirty()
    _damageEntryBuffSetIds = remapTable(_damageEntryBuffSetIds)
    rebindGlobalBuffs()
    if (_onupdate) {
        _updateInFlight = true
        _onupdate(getCalcState())
    }
}

/** @desc 重建全局 buff 绑定：把每个标记为 global 的 buff 按作用域挂到适用条目上。
 *  工程不自动创建「默认全局 buff」（既有数据里的 global-{角色名} / global-all 空块由 migration 清除），
 *  全局 buff 完全由用户按需并入。
 *
 *  「适用条目」不止作用域命中的条目：跨角色引用（转模）会读「本条目可见的被引用角色面板」，
 *  全局自作用域 Buff 还必须挂到**引用了该角色的条目**上，否则队友引用他的面板时会少算
 *  （见 `global-bindings.rebuildGlobalBindings` 的说明）。 */
export function rebindGlobalBuffs() {
    if (_globalBuffSetIds.length === 0) return
    _damageEntryBuffSetIds = rebuildGlobalBindings({
        entries: _entries.map((entry) => ({
            id: entry.id,
            character: entry.character ?? null,
            isEffect: isEffectEntry(entry)
        })),
        team: _initTeam ?? [],
        buffs: _buffSets,
        globalIds: _globalBuffSetIds,
        bindings: _damageEntryBuffSetIds
    })
}
