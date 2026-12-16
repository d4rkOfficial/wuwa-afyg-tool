// 活动工程切换后的阶段 store 重载（页面与 AI 工具共用）
import { getCharacterInfo, getEchoInfo } from '$lib/api/data-cache'
import { init as initCalculation, setConditionProfile } from '$lib/project/calculation.store.svelte'
import type { CalcState } from '$lib/calc/calculation.types'
import type { BuffConfigState, CalcTableState } from '$lib/types/project'
import { init as initConfig } from '$lib/project/config.store.svelte'
import type { ConfigState } from '$lib/calc/config.types'
import { init as initTimeline } from '$lib/project/timeline.store.svelte'
import type { TimelineData } from '$lib/calc/timeline.types'
import { conditionProfileFromTeam } from '$src/migration'
import { getActiveProject, updateCalculation } from './project.svelte'
import { getCalcState, rebindGlobalBuffs } from '$lib/project/calculation.store.svelte'
import { getConfig } from '$lib/project/config.store.svelte'
import { updateConfig } from './project.svelte'
import type { PhaseKey } from '$lib/types/project'

/** @desc 重载当前工程全部阶段数据（不改变视图状态）；切工程 / 链阶变动 / 刷新结果共用 */
export const reloadActiveProjectStores = (): void => {
    const p = getActiveProject()
    if (!p) return
    initTimeline(p.phases.timeline.data as TimelineData | null, () => {}, p.team, p.phases.timeline?.locked ?? false)
    // 增益与拉表两份快照合成计算 store 的运行时状态
    const buff = p.phases.buff.data as BuffConfigState | null
    const table = p.phases.calculation.data as CalcTableState | null
    const calcState: CalcState = {
        buffSets: buff?.buffSets ?? [],
        ...(buff?.buffTree ? { buffTree: buff.buffTree } : {}),
        damageEntryBuffSetIds: table?.damageEntryBuffSetIds ?? {},
        ...(table?.damageEntryDisplayNames ? { damageEntryDisplayNames: table.damageEntryDisplayNames } : {})
    }
    // 重建伤害条目（条目由队伍与时间线派生，条件数据随后由 setConditionProfile 注入）
    initCalculation(
        p.team,
        p.phases.timeline.data as TimelineData | null,
        calcState,
        p.phases.buff?.locked ?? false,
        (state) => updateCalculation(state)
    )
    initConfig(p.phases.config.data as ConfigState | null, p.phases.config?.locked ?? false)
    // 预热角色与声骸数据（IndexedDB 缓存）：减少排轴/拉表等阶段首次挂载的异步等待
    for (const slot of p.team) {
        if (slot.character) void getCharacterInfo(slot.character)
        if (slot.echoes?.[0]?.name) void getEchoInfo(slot.echoes[0].name)
    }
    // 恢复工程携带的链/阶配置（链阶真源是工程 team 槽位，此处同步到条件系统的读入口）
    setConditionProfile(conditionProfileFromTeam(p.team))
}

/** @desc 阶段锁定后的 store 侧收尾：时间线重绑全局 buff 并把内存态写回工程，配置把内存态写回工程 */
export const syncPhaseLockSideEffects = (phase: PhaseKey): void => {
    if (phase === 'timeline' || phase === 'buff' || phase === 'calculation') {
        if (phase === 'timeline') rebindGlobalBuffs()
        updateCalculation(getCalcState())
    }
    if (phase === 'config') {
        updateConfig(getConfig())
    }
}
