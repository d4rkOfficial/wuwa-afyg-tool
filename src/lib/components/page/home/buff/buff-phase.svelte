<script lang="ts">
    /**
     * @desc 增益阶段：Windows 资源管理器式文件夹网格。
     * 顶部胶囊 tab + 面包屑 + 搜索 + 新建/导入/返回；文件夹在前、Buff 在后；单击选中文件夹、
     * 再点进入，Buff 单击开编辑弹窗；右键/长按文件夹开设置，右键 Buff 开菜单。
     *
     * 数据真源仍是 `BuffConf[] + BuffTreeState`：本文件只做视图状态与 store 调用，
     * 所有乘区/成员/门槛编辑都走既有 store API。
     */
    import { onMount, untrack } from 'svelte'
    import Icon from '@iconify/svelte'
    import type { ComponentsProps } from '$lib/types'
    import type { CharSlot } from '$lib/types/project'
    import type {
        BuffCondition,
        BuffConf,
        BuffRule,
        BuffTreeState,
        CalcState,
        ZoneRef
    } from '$lib/calc/calculation.types'
    import {
        addZoneToBuffSet,
        buffDeleteCascadeOf,
        createBuffSet,
        createBuffTreeFolder,
        deleteBuffSets,
        deleteBuffTreeFolder,
        duplicateBuffSet,
        getAllBuffConfs,
        getBuffTree,
        getCalcLocked,
        getCalcState,
        getGlobalBuffSetIds,
        moveBuffTreeNode,
        pasteBuffEntries,
        pruneEmptyBuffFolders,
        removeZoneAt,
        renameBuffSet,
        renameBuffTreeFolder,
        reorderBuffTreeChildren,
        restoreCalcSnapshot,
        setBuffSetRules,
        setBuffSetScope,
        setBuffSetsGlobal,
        setZoneConditionAt,
        setZoneOverrideAt,
        setZoneRefAt,
        setZoneValueAt,
        setCalcLocked
    } from '$lib/project/calculation.store.svelte'
    import { ZONE_REF_DEFS } from '$lib/calc/calculation.consts'
    import { cyclePathOf } from '$lib/calc/rules'
    import { collectBuffIds, findBuffPlacement, findNode, pathNamesOf } from '$lib/buff/tree-state'
    import { buffLeafName } from '$lib/buff/name'
    import { summarizeBuffCard } from '$lib/buff/card-summary'
    import {
        clearBuffClipboard,
        readBuffClipboard,
        type BuffClipboardMode,
        type BuffClipboardSnapshot,
        writeBuffClipboard
    } from '$lib/buff/clipboard'
    import {
        BUFF_DROP_ATTR,
        globalDropHintOf,
        globalDropTargetOf,
        parseBuffDropTarget,
        type BuffScopeTab
    } from '$lib/buff/drag'
    import { getCharIconMap } from '$lib/project/timeline.store.svelte'
    import { getCharacterPortraits, getWeaponIcons, getEchoIcons, getEchoSetIcons } from '$lib/api/data-cache'
    import { addToast } from '$lib/data/toast.svelte'
    import ChatContextMenu from '$lib/components/layout/context-menu.svelte'
    import BuffGrid, { type BuffGridItem } from './buff-grid.svelte'
    import BuffEditorModal from './buff-editor-modal.svelte'
    import BuffFolderSettingsModal from './buff-folder-settings-modal.svelte'
    import ConfirmDialog from '$lib/components/ui/confirm-dialog.svelte'
    import BuffImportModal from './buff-import-modal.svelte'
    import BuffFolderNameModal from './buff-folder-name-modal.svelte'
    import BuffModalRefModal from './buff-modal-ref-modal.svelte'
    import QuickLookup from '$lib/components/page/home/quick-lookup/quick-lookup.svelte'
    import { createRefModalState, pctOfFraction, simplifyPct, type RefModalState } from './buff-modal.utils'
    import { mergeClass } from '$lib/utils/component-style'

    interface Props extends ComponentsProps {
        team: [CharSlot, CharSlot, CharSlot]
        /** @desc 增益阶段自身的锁定状态（由宿主传入，不再借用排轴时间线的锁） */
        locked?: boolean
        onpersist?: () => void
    }

    let { team, locked = false, onpersist, class: className, style: styleProp }: Props = $props()

    $effect(() => {
        setCalcLocked(locked)
    })

    const TAB_LABELS: Record<'global' | 'nonGlobal', string> = {
        global: '全局',
        nonGlobal: '非全局'
    }
    const TAB_ORDER: ('global' | 'nonGlobal')[] = ['nonGlobal', 'global']
    const DEFAULT_GLOBAL_PREFIX = 'global-'

    let activeTab = $state<'global' | 'nonGlobal'>('nonGlobal')
    type ColumnIndex = 0 | 1 | 2
    /** @desc 三列文件树：左列根层，中列选中一级文件夹，右列选中二级文件夹 */
    let focusedColumn = $state<ColumnIndex>(0)
    let leftFolderId = $state<string | null>(null)
    let middleFolderId = $state<string | null>(null)
    let selectedKey = $state<string | null>(null)
    let checkedIds = $state<Set<string>>(new Set())
    let query = $state('')

    let editorId = $state<string | null>(null)
    let editorFocusRename = $state(false)
    let editorSnapshot = $state<CalcState | null>(null)
    let folderSettingsId = $state<string | null>(null)
    let folderNameRequest = $state<
        { mode: 'create'; parentId: string | null; name: string } | { mode: 'rename'; id: string; name: string } | null
    >(null)
    let showImport = $state(false)
    let showRefLookup = $state(false)

    type PendingDelete =
        | { kind: 'buff'; roots: string[]; cascade: string[] }
        | { kind: 'folder'; folderId: string; name: string; memberIds: string[]; cascade: string[] }
    let pendingDelete = $state<PendingDelete | null>(null)

    let draggingNodeIds = $state<string[]>([])
    let dropTargetKey = $state<string | null>(null)
    let dropColumn = $state<ColumnIndex | null>(null)
    let dropTab = $state<'global' | 'nonGlobal' | null>(null)
    let dropGlobalZone = $state(false)
    let dropDeleteZone = $state(false)
    let dragSourceTab = $state<BuffScopeTab | null>(null)

    let hasClipboard = $state(false)
    let clipboardMode = $state<BuffClipboardMode>('copy')
    let lastPersistTimer: ReturnType<typeof setTimeout> | null = null

    let menuOpen = $state(false)
    let menuX = $state(0)
    let menuY = $state(0)
    let menuTargetId = $state<string | null>(null)

    let refModal = $state<RefModalState>(createRefModalState('base_atk'))

    // ── 存储派生 ──

    let buffSets = $derived(getAllBuffConfs())
    let globalIds = $derived(getGlobalBuffSetIds())
    let storedTree = $derived<BuffTreeState>(getBuffTree())
    let charIconMap = $derived(getCharIconMap())
    let charPortraits = $state<Record<string, string>>({})
    let weaponIcons = $state<Record<string, string>>({})
    let echoIcons = $state<Record<string, string>>({})
    let echoSetIcons = $state<Record<string, string>>({})
    $effect(() => {
        void Promise.allSettled([getCharacterPortraits(), getWeaponIcons(), getEchoIcons(), getEchoSetIcons()]).then(
            ([portraits, weapons, echoes, sets]) => {
                if (portraits.status === 'fulfilled') charPortraits = portraits.value
                if (weapons.status === 'fulfilled') weaponIcons = weapons.value
                if (echoes.status === 'fulfilled') echoIcons = echoes.value
                if (sets.status === 'fulfilled') echoSetIcons = sets.value
            }
        )
    })
    let calcLocked = $derived(getCalcLocked())
    let teamNames = $derived(team.map((slot) => slot.character ?? '?'))
    let buffById = $derived(new Map(buffSets.map((buff) => [buff.id, buff])))

    /** @desc 文件夹 id → 从根到它的路径（最多两级） */
    const folderPathOfId = (id: string | null): { id: string; name: string }[] => {
        if (!id) return []
        const chain: { id: string; name: string }[] = []
        const seen = new Set<string>()
        let located = findNode(storedTree, id)
        while (located && located.node.kind === 'folder' && !seen.has(located.node.id)) {
            seen.add(located.node.id)
            chain.unshift({ id: located.node.id, name: located.node.name })
            const parentId = located.parentFolder?.id ?? null
            located = parentId ? findNode(storedTree, parentId) : null
        }
        return chain
    }

    let focusedFolderId = $derived(focusedColumn === 0 ? null : focusedColumn === 1 ? leftFolderId : middleFolderId)
    let focusedDepth = $derived(folderPathOfId(focusedFolderId).length)

    type FolderEntry = { id: string; name: string }
    type ColumnData = { folders: FolderEntry[]; buffs: BuffConf[] }

    const columnDataOf = (folderId: string | null): ColumnData => {
        const keyword = query.trim().toLowerCase()
        const children = folderId
            ? (() => {
                  const located = findNode(storedTree, folderId)
                  return located?.node.kind === 'folder' ? located.node.children : []
              })()
            : storedTree[activeTab]
        const folders: FolderEntry[] = []
        const buffs: BuffConf[] = []
        for (const node of children) {
            if (node.kind === 'folder') {
                if (keyword && !node.name.toLowerCase().includes(keyword)) continue
                folders.push({ id: node.id, name: node.name })
                continue
            }
            const buff = buffById.get(node.buffId)
            if (!buff) continue
            const leaf = buffLeafName(buff.name)
            if (keyword && !leaf.toLowerCase().includes(keyword) && !buff.name.toLowerCase().includes(keyword)) continue
            buffs.push(buff)
        }
        return { folders, buffs }
    }

    let leftData = $derived.by(() => columnDataOf(null))
    let middleData = $derived.by(() => (leftFolderId ? columnDataOf(leftFolderId) : { folders: [], buffs: [] }))
    let rightData = $derived.by(() => (middleFolderId ? columnDataOf(middleFolderId) : { folders: [], buffs: [] }))

    let selectedNodeId = $derived(selectedKey ? selectedKey.slice(selectedKey.indexOf(':') + 1) : null)
    let selectedFolderId = $derived(selectedKey?.startsWith('folder:') ? selectedNodeId : null)
    let selectedBuffId = $derived(selectedKey?.startsWith('buff:') ? selectedNodeId : null)

    const folderMetaOf = (
        name: string
    ): { icon: string; portrait?: string; avatar?: string; iconImage?: string; badge?: string } => {
        const directEntityIcon = weaponIcons[name] ?? echoIcons[name] ?? echoSetIcons[name]
        if (directEntityIcon) return { icon: 'mdi:shape-outline', iconImage: directEntityIcon }
        const owner = team.find((slot) => slot.character && name.startsWith(`${slot.character}-`))
        if (!owner?.character) {
            if (name.includes('件')) return { icon: 'mdi:layers-outline' }
            return { icon: 'mdi:folder-outline' }
        }
        const suffix = name.slice(owner.character.length + 1)
        const chain = /^(\d+)链$/.exec(suffix)
        const portrait = charPortraits[owner.character] ?? charIconMap[owner.character]
        const avatar = charIconMap[owner.character]
        const entityIcon = weaponIcons[suffix] ?? echoIcons[suffix] ?? echoSetIcons[suffix]
        if (entityIcon) return { icon: 'mdi:shape-outline', portrait, avatar, iconImage: entityIcon }
        if (chain) return { icon: 'mdi:account', portrait, avatar, badge: `${chain[1]}链` }
        if (suffix === '本体') return { icon: 'mdi:account', portrait, avatar }
        if (suffix.includes('武器')) return { icon: 'mdi:sword', portrait, avatar }
        if (suffix.includes('声骸')) return { icon: 'mdi:cube-outline', portrait, avatar }
        if (suffix.includes('件') || suffix.includes('套装')) return { icon: 'mdi:layers-outline', portrait, avatar }
        return { icon: 'mdi:tag-outline', portrait, avatar }
    }

    const itemsOf = (data: ColumnData, column: ColumnIndex): BuffGridItem[] => {
        const folders: BuffGridItem[] = data.folders.map((folder) => {
            const meta = folderMetaOf(folder.name)
            return {
                key: `folder:${folder.id}`,
                id: folder.id,
                kind: 'folder',
                name: folder.name,
                icon: meta.icon,
                portrait: meta.portrait,
                iconImage: meta.iconImage ?? meta.avatar,
                badge: meta.badge,
                selected:
                    (column === 0 && leftFolderId === folder.id) || (column === 1 && middleFolderId === folder.id),
                draggable: true,
                longPressable: true
            }
        })
        const buffs: BuffGridItem[] = data.buffs.map((buff) => ({
            key: `buff:${buff.id}`,
            id: buff.id,
            kind: 'buff',
            name: buffLeafName(buff.name),
            icon: 'mdi:tune-variant',
            checkable: true,
            checked: checkedIds.has(buff.id),
            selected: selectedKey === `buff:${buff.id}`,
            draggable: true,
            title: buff.name,
            effectSummary: summarizeBuffCard(buff, teamNames).effect,
            conditionSummary: summarizeBuffCard(buff, teamNames).condition
        }))
        return [...folders, ...buffs]
    }

    let leftItems = $derived(itemsOf(leftData, 0))
    let middleItems = $derived(itemsOf(middleData, 1))
    let rightItems = $derived(itemsOf(rightData, 2))
    let itemsByKey = $derived(new Map([...leftItems, ...middleItems, ...rightItems].map((item) => [item.key, item])))

    let focusedData = $derived(focusedColumn === 0 ? leftData : focusedColumn === 1 ? middleData : rightData)
    let visibleBuffIds = $derived(focusedData.buffs.map((buff) => buff.id))

    const folderNameOf = (id: string | null): string => {
        if (!id) return ''
        const located = findNode(storedTree, id)
        return located?.node.kind === 'folder' ? located.node.name : ''
    }
    let leftFolderName = $derived(folderNameOf(leftFolderId))
    let middleFolderName = $derived(folderNameOf(middleFolderId))

    let draggingKeys = $derived(
        new Set(
            draggingNodeIds.map((id) => {
                const located = findNode(storedTree, id)
                return located?.node.kind === 'folder' ? `folder:${id}` : `buff:${id}`
            })
        )
    )
    let dragActive = $derived(draggingNodeIds.length > 0)
    let deleteBarIds = $derived(
        dragActive
            ? draggingNodeIds
            : checkedIds.size > 0
              ? [...checkedIds]
              : selectedKey && selectedNodeId
                ? [selectedNodeId]
                : []
    )
    /** @desc 顶部投放区文案：空闲显示灰色引导，拖拽中按来源显示并入 / 移除全局 */
    let globalDropHint = $derived(globalDropHintOf(dragActive, dragSourceTab))
    let globalZoneText = $derived(
        dragActive && globalDropHint
            ? globalDropHint === '并入全局'
                ? '拖到此处并入全局'
                : '拖到此处移除全局'
            : '试试拖动Buff...'
    )

    // ── 持久化 ──

    const persistNow = () => {
        if (lastPersistTimer !== null) {
            clearTimeout(lastPersistTimer)
            lastPersistTimer = null
        }
        onpersist?.()
    }

    const persist = () => {
        if (lastPersistTimer !== null) clearTimeout(lastPersistTimer)
        lastPersistTimer = setTimeout(() => {
            lastPersistTimer = null
            onpersist?.()
        }, 120)
    }

    // ── 导航 / 选择 ──

    const switchTab = (tab: 'global' | 'nonGlobal') => {
        if (activeTab === tab) return
        activeTab = tab
        focusedColumn = 0
        leftFolderId = null
        middleFolderId = null
        selectedKey = null
        checkedIds = new Set()
        query = ''
        menuOpen = false
    }

    const resetColumns = () => {
        focusedColumn = 0
        leftFolderId = null
        middleFolderId = null
        selectedKey = null
        checkedIds = new Set()
    }

    const goUp = () => {
        if (middleFolderId) {
            middleFolderId = null
            focusedColumn = 1
        } else if (leftFolderId) {
            leftFolderId = null
            focusedColumn = 0
        }
        selectedKey = null
    }

    const focusColumn = (column: ColumnIndex) => {
        if (column === 1 && !leftFolderId) return
        if (column === 2 && !middleFolderId) return
        focusedColumn = column
    }

    const activateItem = (item: BuffGridItem, event: MouseEvent, column: ColumnIndex) => {
        if (event.ctrlKey || event.metaKey) {
            if (item.kind === 'buff' && item.id) {
                focusedColumn = column
                toggleCheck(item.id)
            }
            return
        }
        if (item.kind === 'folder' && item.id) {
            selectedKey = item.key
            if (column === 0) {
                leftFolderId = item.id
                middleFolderId = null
                focusedColumn = 1
            } else if (column === 1) {
                middleFolderId = item.id
                focusedColumn = 2
            }
            checkedIds = new Set()
            return
        }
        if (item.kind === 'buff' && item.id) {
            focusedColumn = column
            openEditor(item.id, false)
        }
    }

    const toggleCheck = (id: string) => {
        const next = new Set(checkedIds)
        if (next.has(id)) next.delete(id)
        else next.add(id)
        checkedIds = next
    }

    const selectAllVisible = () => {
        const ids = visibleBuffIds
        if (ids.length === 0) return
        if (ids.every((id) => checkedIds.has(id))) checkedIds = new Set()
        else checkedIds = new Set(ids)
    }

    // ── 编辑器 ──

    let editorBuff = $derived(editorId ? (buffById.get(editorId) ?? null) : null)
    let editorFolderPath = $derived(editorId ? (pathNamesOf(storedTree, editorId, buffById) ?? []).slice(0, -1) : [])
    let editorZones = $derived(editorBuff?.zones ?? [])
    let editorIsGlobal = $derived(editorBuff ? globalIds.includes(editorBuff.id) : false)
    let editorIsDefaultGlobal = $derived(editorBuff?.id.startsWith(DEFAULT_GLOBAL_PREFIX) ?? false)

    /** @desc 覆盖优先于一切：同 Buff 内某乘区存在生效覆盖时，其它条目置灰 */
    let editorOverrideZoneIds = $derived(
        new Set(editorZones.filter((zone) => zone.override && !zone.ref && zone.value !== 0).map((zone) => zone.zoneId))
    )

    /** @desc 跨 Buff 同乘区覆盖提示 */
    let editorExternalOverrides = $derived.by(() => {
        const out: Record<string, { name: string; later: boolean }[]> = {}
        if (!editorBuff) return out
        const list = buffSets
        const selfIndex = list.findIndex((buff) => buff.id === editorBuff?.id)
        for (let index = 0; index < list.length; index++) {
            const buff = list[index]
            if (buff.id === editorBuff.id) continue
            for (const zone of buff.zones ?? []) {
                if (!zone.override || zone.ref || zone.value === 0) continue
                const key = zone.zoneId
                if (!out[key]) out[key] = []
                out[key].push({ name: buffLeafName(buff.name), later: selfIndex < 0 ? true : index > selfIndex })
            }
        }
        return out
    })

    let editorBuffOptions = $derived(
        buffSets
            .filter((buff) => buff.id !== editorId && !buff.id.startsWith(DEFAULT_GLOBAL_PREFIX))
            .map((buff) => ({ id: buff.id, label: buffLeafName(buff.name) }))
    )

    const openEditor = (id: string, focusRename: boolean) => {
        const buff = buffById.get(id)
        if (!buff) return
        selectedKey = `buff:${id}`
        editorFocusRename = focusRename
        editorId = id
        menuOpen = false
    }

    const closeEditor = () => {
        editorId = null
        editorFocusRename = false
    }

    const requestCloseEditor = () => {
        if (!editorId) return
        persistNow()
        closeEditor()
    }

    const revertEditor = () => {
        if (!editorSnapshot) return
        restoreCalcSnapshot(editorSnapshot)
        persist()
        addToast('已恢复到打开时快照', 'info')
    }

    const renameEditorBuff = (value: string) => {
        if (!editorBuff) return
        renameBuffSet(editorBuff.id, value)
        persist()
    }

    const deleteEditorBuff = () => {
        if (!editorBuff) return
        requestDeleteBuffs([editorBuff.id])
    }

    const saveEditorRules = (rules: BuffRule[]): string | null => {
        if (!editorBuff) return '没有选中的 BUFF'
        if (editorIsDefaultGlobal) return '默认全局 BUFF 无法设置条件'
        const cycle = cyclePathOf(buffSets, editorBuff.id, rules)
        if (cycle) return `条件引用成环：${cycle.map((id) => buffLabelOf(id)).join(' → ')}`
        setBuffSetRules(editorBuff.id, rules)
        persist()
        return null
    }

    const changeEditorScope = (scope: 'all' | number[]) => {
        if (!editorBuff) return
        setBuffSetScope(editorBuff.id, scope)
        persist()
    }

    const addEditorZone = (zoneId: string) => {
        if (!editorBuff) return
        addZoneToBuffSet(editorBuff.id, zoneId)
        persist()
    }

    const setEditorZoneValue = (index: number, value: number) => {
        if (!editorBuff) return
        setZoneValueAt(editorBuff.id, index, value)
        persist()
    }

    const setEditorZoneOverride = (index: number, override: boolean) => {
        if (!editorBuff) return
        setZoneOverrideAt(editorBuff.id, index, override)
        persist()
    }

    const removeEditorZone = (index: number) => {
        if (!editorBuff) return
        removeZoneAt(editorBuff.id, index)
        persist()
    }

    const handleZoneConditionChange = (index: number, next: BuffCondition | null) => {
        if (!editorBuff) return
        setZoneConditionAt(editorBuff.id, index, next)
        persist()
    }

    // ── 引用配置 ──

    let refZoneId = $derived(refModal.zoneIndex >= 0 ? (editorZones[refModal.zoneIndex]?.zoneId ?? '') : '')

    const openRefModal = (zoneIndex: number) => {
        const zone = editorZones[zoneIndex]
        if (!zone) return
        refModal.zoneIndex = zoneIndex
        refModal.zoneMenuOpen = false
        if (zone.ref) {
            refModal.characterIdx = zone.ref.characterIdx
            refModal.targetZoneId = zone.ref.zoneId
            refModal.threshold = zone.ref.threshold
            refModal.lower = zone.ref.lower
            refModal.upper = zone.ref.upper
            const simplified = simplifyPct(zone.ref.pct)
            refModal.divisor = zone.ref.divisor ?? simplified.divisor
            refModal.multiplier = zone.ref.multiplier ?? simplified.multiplier
            refModal.isDiscrete = zone.ref.discrete ?? false
            refModal.hasThreshold = true
            refModal.hasLower = zone.ref.lower !== undefined
            refModal.hasUpper = zone.ref.upper !== undefined
        } else {
            refModal.characterIdx = 0
            refModal.targetZoneId = zone.zoneId
            refModal.threshold = 0
            refModal.lower = undefined
            refModal.upper = undefined
            refModal.divisor = 10
            refModal.multiplier = 0
            refModal.isDiscrete = false
            refModal.hasThreshold = true
            refModal.hasLower = false
            refModal.hasUpper = false
        }
        if (refModal.targetZoneId === zone.zoneId) {
            const fallback = ZONE_REF_DEFS.find((def) => def.id !== zone.zoneId)
            refModal.targetZoneId = String(fallback?.id ?? '')
        }
    }

    const confirmRef = () => {
        if (!editorBuff) return
        const ref: ZoneRef = {
            characterIdx: refModal.characterIdx,
            zoneId: refModal.targetZoneId as ZoneRef['zoneId'],
            threshold: refModal.hasThreshold ? refModal.threshold : 0,
            pct: pctOfFraction(refModal.divisor, refModal.multiplier),
            lower:
                refModal.hasLower && refModal.lower !== undefined && !isNaN(refModal.lower)
                    ? refModal.lower
                    : undefined,
            upper:
                refModal.hasUpper && refModal.upper !== undefined && !isNaN(refModal.upper)
                    ? refModal.upper
                    : undefined,
            discrete: refModal.isDiscrete,
            divisor: refModal.divisor,
            multiplier: refModal.multiplier
        }
        setZoneRefAt(editorBuff.id, refModal.zoneIndex, ref)
        refModal.zoneIndex = -1
        persist()
    }

    const clearRef = () => {
        if (!editorBuff) return
        setZoneRefAt(editorBuff.id, refModal.zoneIndex, null)
        refModal.zoneIndex = -1
        persist()
    }

    // ── 新建 / 文件夹 ──

    const createBuff = () => {
        const id = createBuffSet('未命名BUFF块', { tab: activeTab, folderId: focusedFolderId })
        if (!id) return
        persist()
        openEditor(id, true)
    }

    const openCreateFolder = () => {
        if (focusedDepth >= 2) {
            addToast('文件夹最多两级', 'info')
            return
        }
        folderNameRequest = { mode: 'create', parentId: focusedFolderId, name: '' }
    }

    const confirmFolderName = (name: string) => {
        const request = folderNameRequest
        if (!request) return
        if (request.mode === 'create') {
            const id = createBuffTreeFolder(name, activeTab, request.parentId)
            if (id) {
                addToast(`已新建文件夹「${name}」`, 'success')
                persist()
            }
        } else {
            renameBuffTreeFolder(request.id, name)
            persist()
        }
        folderNameRequest = null
    }

    let folderSettingsLocated = $derived(folderSettingsId ? findNode(storedTree, folderSettingsId) : null)
    let folderSettingsNode = $derived(folderSettingsLocated?.node.kind === 'folder' ? folderSettingsLocated.node : null)

    const openFolderSettings = (id: string) => {
        const located = findNode(storedTree, id)
        if (!located || located.node.kind !== 'folder') return
        folderSettingsId = id
        menuOpen = false
    }

    const renameFolder = (name: string) => {
        if (!folderSettingsId) return
        renameBuffTreeFolder(folderSettingsId, name)
        folderSettingsId = null
        persist()
    }

    const createSubfolderFromSettings = () => {
        const id = folderSettingsId
        if (!id) return
        folderSettingsId = null
        folderNameRequest = { mode: 'create', parentId: id, name: '' }
    }

    const toggleFolderGlobal = () => {
        if (!folderSettingsNode) return
        const ids = collectBuffIds([folderSettingsNode])
        if (ids.length === 0) {
            addToast('文件夹为空', 'info')
            return
        }
        const targetGlobal = folderSettingsLocated?.tab === 'nonGlobal'
        if (!setBuffSetsGlobal(ids, targetGlobal)) return
        folderSettingsId = null
        activeTab = targetGlobal ? 'global' : 'nonGlobal'
        resetColumns()
        addToast(targetGlobal ? '已并入全局' : '已移出全局', 'success')
        persist()
    }

    const requestDeleteFolder = (folderId: string) => {
        const located = findNode(storedTree, folderId)
        if (!located || located.node.kind !== 'folder') return
        if (located.tab === 'global') {
            addToast('全局文件夹受保护', 'info')
            return
        }
        const memberIds = collectBuffIds([located.node])
        if (memberIds.length === 0) {
            pendingDelete = {
                kind: 'folder',
                folderId,
                name: located.node.name,
                memberIds,
                cascade: []
            }
            return
        }
        const cascade = buffDeleteCascadeOf(memberIds)
        pendingDelete = {
            kind: 'folder',
            folderId,
            name: located.node.name,
            memberIds,
            cascade
        }
    }

    // ── 删除 ──

    const buffLabelOf = (id: string): string => {
        const buff = buffById.get(id)
        return buff ? buffLeafName(buff.name) : id
    }

    const cleanupDeleted = (removed: string[]) => {
        const removedSet = new Set(removed)
        if (editorId && removedSet.has(editorId)) closeEditor()
        if (selectedKey?.startsWith('buff:') && removedSet.has(selectedKey.slice(5))) selectedKey = null
        if (checkedIds.size > 0) {
            checkedIds = new Set([...checkedIds].filter((id) => !removedSet.has(id)))
        }
    }

    const requestDeleteBuffs = (ids: string[]) => {
        const roots = ids.filter((id) => !id.startsWith(DEFAULT_GLOBAL_PREFIX))
        if (roots.length === 0) {
            addToast('内置默认全局块不可删除', 'info')
            return
        }
        const cascade = buffDeleteCascadeOf(roots)
        pendingDelete = { kind: 'buff', roots, cascade }
    }

    const requestDeleteIds = (ids: string[]) => {
        if (ids.length === 0) return
        const folders = ids.filter((id) => findNode(storedTree, id)?.node.kind === 'folder')
        if (folders.length === 1 && folders.length === ids.length) {
            requestDeleteFolder(folders[0])
            return
        }
        const buffIds = expandFolderIds(ids)
        if (buffIds.length === 0) {
            addToast('没有可删除的 BUFF', 'info')
            return
        }
        requestDeleteBuffs(buffIds)
    }

    const confirmDelete = () => {
        const pending = pendingDelete
        pendingDelete = null
        if (!pending) return
        if (pending.kind === 'buff') {
            deleteBuffSets(pending.roots)
            cleanupDeleted(pending.cascade)
            addToast(`已删除 ${pending.cascade.length} 条 BUFF`, 'success')
        } else {
            const removed = [...pending.memberIds, ...pending.cascade]
            deleteBuffTreeFolder(pending.folderId)
            if (leftFolderId === pending.folderId) leftFolderId = null
            if (middleFolderId === pending.folderId) middleFolderId = null
            if (folderSettingsId === pending.folderId) folderSettingsId = null
            cleanupDeleted(removed)
            addToast(`已删除文件夹及 ${pending.memberIds.length} 条 BUFF`, 'info')
        }
        persist()
    }

    const requestDeleteFolderFromSettings = () => {
        const id = folderSettingsId
        if (!id) return
        folderSettingsId = null
        requestDeleteFolder(id)
    }

    let cascadeOnlyNames = $derived.by(() => {
        if (!pendingDelete) return []
        const roots = pendingDelete.kind === 'buff' ? pendingDelete.roots : pendingDelete.memberIds
        return pendingDelete.cascade.filter((id) => !roots.includes(id)).map((id) => buffLabelOf(id))
    })

    // ── 全局 ──

    const toggleGlobal = (id: string, targetGlobal: boolean) => {
        if (!setBuffSetsGlobal([id], targetGlobal)) return
        activeTab = targetGlobal ? 'global' : 'nonGlobal'
        resetColumns()
        addToast(targetGlobal ? '已并入全局' : '已移出全局', 'success')
        persist()
    }

    // ── 拖拽（指针驱动，见 buff-grid.svelte） ──

    const clearDrag = () => {
        draggingNodeIds = []
        dragSourceTab = null
        dropTargetKey = null
        dropColumn = null
        dropTab = null
        dropGlobalZone = false
        dropDeleteZone = false
    }

    const dragIdsForItem = (item: BuffGridItem): string[] => {
        if (!item.id) return []
        if (item.kind === 'buff' && checkedIds.has(item.id)) return [...checkedIds]
        return [item.id]
    }

    /** @desc 拖拽开始：记录被拖节点与来源作用域（顶部投放区据此决定并入 / 移出） */
    const startNodeDrag = (item: BuffGridItem) => {
        const ids = dragIdsForItem(item)
        if (ids.length === 0) return
        draggingNodeIds = ids
        dragSourceTab = activeTab
        dropTargetKey = null
        dropColumn = null
        dropTab = null
        dropGlobalZone = false
        dropDeleteZone = false
        menuOpen = false
    }

    /** @desc 拖拽中：把落点元素解析成高亮态（网格项 / 列 / 页签 / 顶部投放区四选一） */
    const hoverDropTarget = (element: Element | null) => {
        const target = parseBuffDropTarget(element?.getAttribute(BUFF_DROP_ATTR))
        dropTargetKey = target?.kind === 'item' ? target.key : null
        dropColumn = target?.kind === 'column' ? target.index : null
        dropTab = target?.kind === 'tab' ? target.tab : null
        dropGlobalZone = target?.kind === 'global'
        dropDeleteZone = target?.kind === 'delete'
    }

    const moveNodesTo = (ids: string[], folderId: string | null): number => {
        let moved = 0
        for (const id of ids) {
            const located = findNode(storedTree, id)
            if (!located || located.tab !== activeTab) continue
            if (moveBuffTreeNode(id, folderId)) moved++
        }
        if (moved > 0) persist()
        return moved
    }

    const dropBeforeBuff = (ids: string[], targetId: string) => {
        const target = findBuffPlacement(storedTree, targetId)
        if (!target) return
        const moving = ids.filter((id) => id !== targetId)
        if (moving.length === 0) return
        for (const id of moving) {
            const located = findNode(storedTree, id)
            if (!located || located.tab !== activeTab) continue
            if ((located.parentFolder?.id ?? null) !== target.folderId) moveBuffTreeNode(id, target.folderId)
        }
        const nextTree = getBuffTree()
        const parentKey = target.folderId ?? activeTab
        const children = target.folderId
            ? (() => {
                  const located = findNode(nextTree, target.folderId)
                  return located?.node.kind === 'folder' ? located.node.children : null
              })()
            : nextTree[activeTab]
        if (!children) return
        const movingSet = new Set(moving)
        const childIds = children.map((node) => node.id)
        const rest = childIds.filter((id) => !movingSet.has(id))
        const targetIndex = rest.indexOf(targetId)
        const present = moving.filter((id) => childIds.includes(id))
        const ordered =
            targetIndex < 0
                ? [...rest, ...present]
                : [...rest.slice(0, targetIndex), ...present, ...rest.slice(targetIndex)]
        reorderBuffTreeChildren(parentKey, ordered)
        persist()
    }

    const dropOnItem = (ids: string[], item: BuffGridItem) => {
        if (!item.id || ids.length === 0) return
        if (item.kind === 'folder') {
            const moved = moveNodesTo(ids, item.id)
            if (moved === 0) addToast('无法移动到该文件夹（层级或循环限制）', 'info')
            return
        }
        if (item.kind === 'buff') dropBeforeBuff(ids, item.id)
    }

    const dropToColumn = (ids: string[], column: ColumnIndex) => {
        const folderId = column === 0 ? null : column === 1 ? leftFolderId : middleFolderId
        if (column !== 0 && !folderId) return
        const moved = moveNodesTo(ids, folderId)
        if (moved === 0) addToast('无法移动到该位置', 'info')
    }

    /** @desc 并入 / 移出全局：只改归属与 toast，页签与三列导航保持原位 */
    const dropToGlobal = (ids: string[], targetGlobal: boolean) => {
        const buffIds = expandFolderIds(ids)
        if (buffIds.length === 0) return
        const movable = buffIds.filter((id) => !id.startsWith(DEFAULT_GLOBAL_PREFIX))
        if (movable.length === 0) {
            if (!targetGlobal) addToast('内置默认全局块不可移出全局', 'info')
            return
        }
        if (!movable.some((id) => globalIds.includes(id) !== targetGlobal)) return
        if (!setBuffSetsGlobal(movable, targetGlobal)) return
        addToast(targetGlobal ? '已并入全局' : '已移出全局', 'success')
        persist()
    }

    /** @desc 抬手：按落点执行移动；顶部投放区的方向由来源作用域决定 */
    const finishNodeDrag = (element: Element | null) => {
        const ids = draggingNodeIds
        const sourceTab = dragSourceTab ?? activeTab
        const target = parseBuffDropTarget(element?.getAttribute(BUFF_DROP_ATTR))
        clearDrag()
        if (ids.length === 0 || !target) return
        if (target.kind === 'item') {
            const item = itemsByKey.get(target.key)
            if (item) dropOnItem(ids, item)
            return
        }
        if (target.kind === 'column') {
            dropToColumn(ids, target.index)
            return
        }
        if (target.kind === 'delete') {
            requestDeleteIds(ids)
            return
        }
        dropToGlobal(ids, target.kind === 'tab' ? target.tab === 'global' : globalDropTargetOf(sourceTab))
    }

    // ── 剪贴板 ──

    const expandFolderIds = (ids: string[]): string[] => {
        const out: string[] = []
        for (const id of ids) {
            const located = findNode(storedTree, id)
            if (!located) continue
            if (located.node.kind === 'folder') out.push(...collectBuffIds([located.node]))
            else out.push(located.node.buffId)
        }
        return [...new Set(out)]
    }

    const clipboardIdsFor = (primaryId?: string | null): string[] => {
        if (primaryId && checkedIds.has(primaryId) && checkedIds.size > 0) return expandFolderIds([...checkedIds])
        if (primaryId) return expandFolderIds([primaryId])
        if (checkedIds.size > 0) return expandFolderIds([...checkedIds])
        if (selectedFolderId) return expandFolderIds([selectedFolderId])
        if (selectedBuffId) return [selectedBuffId]
        return []
    }

    const buildSnapshot = (ids: string[], mode: BuffClipboardMode): BuffClipboardSnapshot => {
        const tree = storedTree
        const entries = ids.flatMap((id) => {
            const buff = buffById.get(id)
            if (!buff) return []
            const placement = findBuffPlacement(tree, id)
            const path = pathNamesOf(tree, id, buffById) ?? []
            return [
                {
                    id,
                    conf: JSON.parse(JSON.stringify(buff)) as BuffConf,
                    folder: path.slice(0, -1),
                    tab: placement?.tab ?? activeTab
                }
            ]
        })
        return { version: 1, mode, createdAt: Date.now(), entries }
    }

    const copySelection = async (mode: BuffClipboardMode, primaryId?: string | null) => {
        const rawIds = clipboardIdsFor(primaryId)
        const ids = mode === 'cut' ? rawIds.filter((id) => !id.startsWith(DEFAULT_GLOBAL_PREFIX)) : rawIds
        if (ids.length === 0) {
            addToast('没有可操作的 BUFF', 'info')
            return
        }
        const snapshot = buildSnapshot(ids, mode)
        await writeBuffClipboard(snapshot)
        clipboardMode = mode
        hasClipboard = true
        addToast(mode === 'cut' ? `已剪切 ${ids.length} 条` : `已复制 ${ids.length} 条`, 'success')
    }

    const pasteSnapshot = async (snapshot: BuffClipboardSnapshot) => {
        if (snapshot.entries.length === 0) return
        if (snapshot.mode === 'cut') {
            for (const entry of snapshot.entries) {
                const located = findNode(storedTree, entry.id)
                if (!located) continue
                if (located.tab !== activeTab) setBuffSetsGlobal([entry.id], activeTab === 'global')
                moveBuffTreeNode(entry.id, focusedFolderId)
            }
            await clearBuffClipboard()
            hasClipboard = false
            persist()
            addToast('已移动到当前文件夹', 'success')
            return
        }
        const newIds = pasteBuffEntries(
            snapshot.entries.map((entry) => ({ sourceId: entry.id, conf: entry.conf })),
            { tab: activeTab, folderId: focusedFolderId }
        )
        if (newIds.length === 0) return
        selectedKey = `buff:${newIds[0]}`
        persist()
        addToast(`已粘贴 ${newIds.length} 条`, 'success')
    }

    const pasteClipboard = async () => {
        const snapshot = await readBuffClipboard()
        if (!snapshot) {
            addToast('剪贴板为空', 'info')
            return
        }
        await pasteSnapshot(snapshot)
    }

    // ── 右键菜单 ──

    let menuIds = $derived.by(() => {
        const id = menuTargetId
        if (!id) return []
        return checkedIds.has(id) && checkedIds.size > 1 ? [...checkedIds] : [id]
    })

    let menuIsGlobal = $derived(menuTargetId ? globalIds.includes(menuTargetId) : false)
    let menuIsDefaultGlobal = $derived(menuTargetId?.startsWith(DEFAULT_GLOBAL_PREFIX) ?? false)

    let menuItems = $derived.by(() => {
        const id = menuTargetId
        if (!id) return []
        return [
            { label: '打开', icon: 'mdi:open-in-new', action: () => openEditor(id, false) },
            { label: '复制', icon: 'mdi:content-copy', action: () => void copySelection('copy', id) },
            {
                label: '剪切',
                icon: 'mdi:content-cut',
                disabled: menuIsDefaultGlobal,
                action: () => void copySelection('cut', id)
            },
            {
                label: '重命名',
                icon: 'mdi:rename-box',
                disabled: menuIsDefaultGlobal,
                action: () => openEditor(id, true)
            },
            {
                label: menuIsGlobal ? '移出全局' : '并入全局',
                icon: menuIsGlobal ? 'mdi:minus-circle-outline' : 'mdi:crown-outline',
                disabled: menuIsDefaultGlobal,
                action: () => toggleGlobal(id, !menuIsGlobal)
            },
            {
                label: '删除',
                icon: 'mdi:delete-outline',
                disabled: menuIsGlobal || menuIsDefaultGlobal,
                action: () => requestDeleteBuffs(menuIds)
            }
        ]
    })

    const openBuffMenu = (item: BuffGridItem, event: MouseEvent, column: ColumnIndex) => {
        if (item.kind === 'folder' && item.id) {
            focusedColumn = column
            openFolderSettings(item.id)
            return
        }
        if (item.kind !== 'buff' || !item.id) return
        focusedColumn = column
        menuTargetId = item.id
        menuX = event.clientX
        menuY = event.clientY
        menuOpen = true
        if (checkedIds.size === 0) selectedKey = item.key
    }

    // ── 键盘 / 系统剪贴板 ──

    const anyModalOpen = $derived(
        !!editorId ||
            !!folderSettingsId ||
            showImport ||
            !!pendingDelete ||
            !!folderNameRequest ||
            refModal.zoneIndex >= 0 ||
            showRefLookup
    )

    const openSelected = () => {
        if (selectedFolderId) {
            const located = findNode(storedTree, selectedFolderId)
            if (!located || located.node.kind !== 'folder') return
            selectedKey = `folder:${selectedFolderId}`
            if (located.parentFolder) {
                middleFolderId = selectedFolderId
                focusedColumn = 2
            } else {
                leftFolderId = selectedFolderId
                middleFolderId = null
                focusedColumn = 1
            }
        } else if (selectedBuffId) openEditor(selectedBuffId, false)
    }

    const renameSelected = () => {
        if (selectedFolderId) openFolderSettings(selectedFolderId)
        else if (selectedBuffId) openEditor(selectedBuffId, true)
    }

    const deleteSelected = () => {
        if (checkedIds.size > 0) requestDeleteBuffs([...checkedIds])
        else if (selectedFolderId) requestDeleteFolder(selectedFolderId)
        else if (selectedBuffId) requestDeleteBuffs([selectedBuffId])
    }

    const isEditableTarget = (target: EventTarget | null): boolean => {
        const element = target as HTMLElement | null
        return !!element?.closest('input, textarea, select, [contenteditable="true"]')
    }

    const onKeydown = (event: KeyboardEvent) => {
        if (menuOpen && event.key === 'Escape') {
            event.preventDefault()
            menuOpen = false
            return
        }
        if (anyModalOpen) return
        if (isEditableTarget(event.target)) return
        const modifier = event.ctrlKey || event.metaKey
        if (modifier && !event.altKey) {
            const key = event.key.toLowerCase()
            if (key === 'a') {
                event.preventDefault()
                selectAllVisible()
                return
            }
            if (key === 'c') {
                event.preventDefault()
                void copySelection('copy')
                return
            }
            if (key === 'x') {
                event.preventDefault()
                void copySelection('cut')
                return
            }
            if (key === 'v') {
                event.preventDefault()
                void pasteClipboard()
                return
            }
        }
        if (event.key === 'Enter') {
            event.preventDefault()
            openSelected()
        } else if (event.key === 'Backspace') {
            event.preventDefault()
            goUp()
        } else if (event.key === 'Delete') {
            event.preventDefault()
            deleteSelected()
        } else if (event.key === 'F2') {
            event.preventDefault()
            renameSelected()
        } else if (event.key === 'Escape') {
            selectedKey = null
            checkedIds = new Set()
            query = ''
        }
    }

    onMount(() => {
        void readBuffClipboard().then((snapshot) => {
            if (!snapshot) return
            hasClipboard = true
            clipboardMode = snapshot.mode
        })
        window.addEventListener('keydown', onKeydown)
        return () => {
            window.removeEventListener('keydown', onKeydown)
            pruneEmptyBuffFolders()
            persistNow()
        }
    })

    // ── 失效导航 / 弹窗清理 ──

    $effect(() => {
        if (leftFolderId) {
            const located = findNode(storedTree, leftFolderId)
            if (!located || located.node.kind !== 'folder' || located.tab !== activeTab || located.parentFolder) {
                leftFolderId = null
                middleFolderId = null
            }
        }
        if (middleFolderId) {
            const located = findNode(storedTree, middleFolderId)
            if (
                !located ||
                located.node.kind !== 'folder' ||
                located.tab !== activeTab ||
                located.parentFolder?.id !== leftFolderId
            ) {
                middleFolderId = null
            }
        }
    })

    $effect(() => {
        if (editorId && !buffById.has(editorId)) closeEditor()
    })

    $effect(() => {
        if (folderSettingsId && !folderSettingsNode) folderSettingsId = null
    })

    $effect(() => {
        if (!editorId) {
            editorSnapshot = null
            return
        }
        untrack(() => {
            editorSnapshot = getCalcState()
        })
    })

    $effect(() => {
        if (checkedIds.size === 0) return
        const valid = new Set(buffSets.map((buff) => buff.id))
        const filtered = [...checkedIds].filter((id) => valid.has(id))
        if (filtered.length !== checkedIds.size) checkedIds = new Set(filtered)
    })
</script>

<div class={mergeClass(['flex h-full min-h-0 flex-col gap-3 p-3', className])} style={styleProp}>
    <div class="bento flex shrink-0 flex-wrap items-center gap-2 px-3 py-2" style="--i: 0">
        <div
            class="flex shrink-0 overflow-hidden transition-[max-width,opacity] duration-(--motion-base) ease-(--ease-out) motion-reduce:transition-none {dragActive
                ? 'pointer-events-none max-w-0 opacity-0'
                : 'max-w-64 opacity-100'}"
            aria-hidden={dragActive}
        >
            <div
                class="glass flex shrink-0 items-center gap-1 rounded-(--radius-lg) p-1"
                role="tablist"
                aria-label="作用域"
            >
                {#each TAB_ORDER as tab (tab)}
                    {@const on = activeTab === tab}
                    <button
                        type="button"
                        role="tab"
                        aria-selected={on}
                        onclick={() => switchTab(tab)}
                        class={mergeClass([
                            'flex items-center gap-1.5 rounded-(--radius-sm) px-3 py-1.5 text-sm font-black transition-colors',
                            dropTab === tab ? 'drop-target' : '',
                            on ? 'text-(--theme-accent-text)' : 'text-(--theme-muted-text)'
                        ])}
                        style={on ? 'background: color-mix(in srgb, var(--theme-accent-bg) 16%, transparent);' : ''}
                        data-buff-drop={`tab:${tab}`}
                    >
                        <Icon
                            icon={tab === 'global' ? 'mdi:crown-outline' : 'mdi:folder-account-outline'}
                            class="size-4"
                        />
                        <span class="one-line">{TAB_LABELS[tab]}</span>
                    </button>
                {/each}
            </div>
        </div>

        <div
            class="flex min-h-11 min-w-0 flex-1 items-stretch gap-1 rounded-(--radius-sm) border border-dashed p-1"
            style="border-color: var(--theme-divider-border);"
        >
            <div
                class={mergeClass([
                    'flex min-w-0 flex-1 items-center gap-1.5 rounded-(--radius-xs) px-2 transition-colors',
                    dropGlobalZone ? 'drop-target' : ''
                ])}
                data-buff-drop="global"
                aria-label={globalZoneText}
                aria-live="polite"
            >
                <Icon
                    icon="mdi:crown-outline"
                    class="size-4 shrink-0 transition-colors duration-(--motion-base) ease-(--ease-out) {dragActive
                        ? 'text-(--theme-accent-text)'
                        : 'text-(--theme-modal-text)/35'}"
                />
                <span
                    class="one-line text-sm transition-colors duration-(--motion-base) ease-(--ease-out) {dragActive
                        ? 'font-black text-(--theme-card-text)'
                        : 'font-medium text-(--theme-modal-text)/45'}"
                >
                    {globalZoneText}
                </span>
            </div>
            <span aria-hidden="true" class="my-1.5 w-px shrink-0 self-stretch bg-(--theme-divider-border)"></span>
            <div
                data-buff-drop="delete"
                class={mergeClass([
                    'relative flex shrink-0 overflow-hidden rounded-(--radius-xs) transition-[width] duration-(--motion-base) ease-(--ease-out) motion-reduce:transition-none',
                    dragActive ? 'w-36' : 'w-20',
                    dropDeleteZone ? 'drop-target' : ''
                ])}
            >
                <button
                    type="button"
                    disabled={deleteBarIds.length === 0 && !dragActive}
                    onclick={() => requestDeleteIds(deleteBarIds)}
                    class="relative flex h-full w-full items-center justify-center overflow-hidden text-sm font-medium disabled:opacity-35"
                    style="color: var(--theme-danger-text);"
                    title={dragActive ? '拖到此处删除' : '删除所选 BUFF（需二次确认）'}
                    aria-label={dragActive ? '拖到此处删除' : '删除所选 BUFF'}
                >
                    <span
                        class="pointer-events-none absolute inset-0 flex items-center justify-center gap-1 transition-opacity duration-(--motion-base) ease-(--ease-out) motion-reduce:transition-none {dragActive
                            ? 'opacity-0'
                            : 'opacity-100'}"
                        aria-hidden={dragActive}
                    >
                        <Icon icon="mdi:trash-can-outline" class="size-4" />
                        <span class="one-line">删除</span>
                    </span>
                    <span
                        class="pointer-events-none absolute inset-0 flex items-center justify-center gap-1 transition-opacity duration-(--motion-base) ease-(--ease-out) motion-reduce:transition-none {dragActive
                            ? 'opacity-100'
                            : 'opacity-0'}"
                        aria-hidden={!dragActive}
                    >
                        <Icon icon="mdi:trash-can-outline" class="size-4" />
                        <span class="one-line">拖到此处删除</span>
                    </span>
                </button>
            </div>
        </div>

        <div class="flex shrink-0 items-center gap-1.5">
            <button
                type="button"
                onclick={createBuff}
                class="flex h-9 items-center gap-1.5 rounded-(--radius-sm) px-3 text-sm font-medium"
                style="background: var(--theme-accent-bg); color: var(--theme-accent-text-on-bg);"
                title="新建 BUFF"
                aria-label="新建 BUFF"
            >
                <Icon icon="mdi:playlist-plus" class="size-4" />
                <span class="one-line">新建</span>
            </button>
            <button
                type="button"
                disabled={focusedDepth >= 2}
                onclick={openCreateFolder}
                class="flex h-9 items-center gap-1.5 rounded-(--radius-sm) px-3 text-sm disabled:opacity-35"
                style="background: var(--theme-input-bg); color: var(--theme-card-text);"
                title="新建文件夹"
                aria-label="新建文件夹"
            >
                <Icon icon="mdi:folder-plus-outline" class="size-4" />
                <span class="one-line">文件夹</span>
            </button>
            <button
                type="button"
                onclick={() => (showImport = true)}
                class="flex h-9 items-center gap-1.5 rounded-(--radius-sm) px-3 text-sm"
                style="background: var(--theme-input-bg); color: var(--theme-card-text);"
                title="导入 Buff 集"
                aria-label="导入 Buff 集"
            >
                <Icon icon="mdi:import" class="size-4" />
                <span class="one-line">导入</span>
            </button>
            {#if hasClipboard}
                <button
                    type="button"
                    onclick={() => void pasteClipboard()}
                    class="flex h-9 items-center gap-1.5 rounded-(--radius-sm) px-3 text-sm"
                    style="background: var(--theme-input-bg); color: var(--theme-accent-text);"
                    title="粘贴"
                    aria-label="粘贴"
                >
                    <Icon icon={clipboardMode === 'cut' ? 'mdi:content-cut' : 'mdi:content-paste'} class="size-4" />
                    <span class="one-line">粘贴</span>
                </button>
            {/if}
        </div>
    </div>

    {#if buffSets.length === 0}
        <div class="flex min-h-0 flex-1 items-center justify-center p-6">
            <button
                type="button"
                onclick={() => (showImport = true)}
                class="bento flex w-full max-w-md flex-col items-center justify-center gap-4 p-10"
                style="--i: 1"
                title="一键导入 Buff"
                aria-label="一键导入 Buff"
            >
                <span
                    class="flex size-16 items-center justify-center rounded-(--radius-lg)"
                    style="background: color-mix(in srgb, var(--theme-accent-bg) 14%, transparent); color: var(--theme-accent-text);"
                >
                    <Icon icon="mdi:import" class="size-8" />
                </span>
                <span class="text-lg font-black tracking-tight">一键导入 Buff</span>
            </button>
        </div>
    {:else}
        {#snippet treeColumn(index: ColumnIndex, items: BuffGridItem[], icon: string, name: string, emptyIcon: string)}
            <div
                class={mergeClass([
                    'bento flex min-h-0 flex-col overflow-hidden rounded-(--radius-lg)',
                    dropColumn === index ? 'drop-target' : ''
                ])}
                style="--i: {index + 1}"
                role="group"
                aria-label={name || '空列'}
                data-buff-drop={`column:${index}`}
            >
                <div
                    class="glass m-2 flex items-center gap-2 rounded-(--radius-sm) px-3 py-2"
                    onclick={() => focusColumn(index)}
                >
                    <Icon {icon} class="size-4 shrink-0" style="color: var(--theme-accent-text);" />
                    {#if name}
                        <span class="one-line min-w-0 flex-1 text-sm font-black">{name}</span>
                    {/if}
                </div>
                <div class="theme-scrollbar min-h-0 flex-1 overflow-y-auto px-2 pb-2">
                    {#if items.length > 0}
                        <BuffGrid
                            {items}
                            mode="manager"
                            layout="list"
                            {dropTargetKey}
                            {draggingKeys}
                            onactivate={(item, event) => activateItem(item, event, index)}
                            oncontextmenu={(item, event) => openBuffMenu(item, event, index)}
                            ontogglecheck={(item) => {
                                if (item.id) toggleCheck(item.id)
                            }}
                            onlongpress={(item) => {
                                if (item.kind === 'folder' && item.id) openFolderSettings(item.id)
                            }}
                            onstartdrag={startNodeDrag}
                            ondragmove={hoverDropTarget}
                            ondragdrop={finishNodeDrag}
                            ondragcancel={clearDrag}
                        />
                    {:else}
                        <div class="flex h-full items-center justify-center py-10" onclick={() => focusColumn(index)}>
                            <Icon icon={emptyIcon} class="size-8" style="color: var(--theme-muted-text);" />
                        </div>
                    {/if}
                </div>
            </div>
        {/snippet}

        <div class="grid min-h-0 flex-1 grid-cols-3 gap-3">
            {@render treeColumn(0, leftItems, 'mdi:home-outline', TAB_LABELS[activeTab], 'mdi:inbox-outline')}
            {@render treeColumn(1, middleItems, 'mdi:folder-open-outline', leftFolderName, 'mdi:folder-open-outline')}
            {@render treeColumn(2, rightItems, 'mdi:folder-open-outline', middleFolderName, 'mdi:folder-open-outline')}
        </div>
    {/if}
</div>

{#if editorBuff}
    <BuffEditorModal
        open={true}
        buff={editorBuff}
        folderPath={editorFolderPath}
        {team}
        {teamNames}
        {charIconMap}
        isGlobal={editorIsGlobal}
        isDefaultGlobal={editorIsDefaultGlobal}
        zones={editorZones}
        overrideZoneIds={editorOverrideZoneIds}
        externalOverrides={editorExternalOverrides}
        buffOptions={editorBuffOptions}
        focusRename={editorFocusRename}
        onclose={requestCloseEditor}
        onrename={renameEditorBuff}
        onrevert={revertEditor}
        ondelete={deleteEditorBuff}
        onscope={changeEditorScope}
        onsaverules={saveEditorRules}
        onsetzonevalue={setEditorZoneValue}
        onoverride={setEditorZoneOverride}
        onopenref={openRefModal}
        onremovezone={removeEditorZone}
        onzonecondchange={handleZoneConditionChange}
        onaddzone={addEditorZone}
    />
{/if}

{#if folderSettingsNode && folderSettingsLocated}
    <BuffFolderSettingsModal
        name={folderSettingsNode.name}
        isGlobal={folderSettingsLocated.tab === 'global'}
        depth={folderPathOfId(folderSettingsNode.id).length}
        onclose={() => (folderSettingsId = null)}
        onrename={renameFolder}
        ontoggleglobal={toggleFolderGlobal}
        ondelete={requestDeleteFolderFromSettings}
        oncreatesubfolder={createSubfolderFromSettings}
    />
{/if}

{#if pendingDelete}
    <ConfirmDialog
        open={true}
        title={pendingDelete.kind === 'folder' ? '删除文件夹' : '删除 BUFF'}
        icon={pendingDelete.kind === 'folder' ? 'mdi:folder-remove-outline' : 'mdi:delete-outline'}
        danger
        confirmLabel="删除"
        onclose={() => (pendingDelete = null)}
        onconfirm={confirmDelete}
    >
        {#if pendingDelete.kind === 'folder'}
            <p class="one-line text-sm font-black" style="color: var(--theme-modal-text);">
                {pendingDelete.name}
            </p>
            <p class="one-line mt-1 text-xs" style="color: var(--theme-muted-text);">
                {pendingDelete.memberIds.length} 条 Buff
                {#if cascadeOnlyNames.length > 0}· 级联 {cascadeOnlyNames.length} 条{/if}
            </p>
        {:else}
            <p class="one-line text-xs" style="color: var(--theme-muted-text);">
                {pendingDelete.roots.length} 条
                {#if cascadeOnlyNames.length > 0}· 级联 {cascadeOnlyNames.length} 条{/if}
            </p>
        {/if}
        {#if cascadeOnlyNames.length > 0}
            <div class="mt-2 max-h-32 overflow-y-auto">
                {#each cascadeOnlyNames as name, index (index)}
                    <div class="one-line text-xs" style="color: var(--theme-muted-text);">· {name}</div>
                {/each}
            </div>
        {/if}
    </ConfirmDialog>
{/if}

{#if folderNameRequest}
    <BuffFolderNameModal
        title={folderNameRequest.mode === 'create' ? '新建文件夹' : '重命名文件夹'}
        initialName={folderNameRequest.name}
        onclose={() => (folderNameRequest = null)}
        onconfirm={confirmFolderName}
    />
{/if}

<BuffModalRefModal
    bind:ui={refModal}
    open={refModal.zoneIndex >= 0}
    zoneId={refZoneId}
    {team}
    {charIconMap}
    onclose={() => (refModal.zoneIndex = -1)}
    onconfirm={confirmRef}
    onclear={clearRef}
    onlookup={() => (showRefLookup = true)}
/>

<ChatContextMenu x={menuX} y={menuY} items={menuItems} open={menuOpen} onclose={() => (menuOpen = false)} />

<BuffImportModal
    open={showImport}
    {team}
    autoSelectAll={buffSets.length === 0}
    onclose={() => (showImport = false)}
    onimported={() => {
        activeTab = 'nonGlobal'
        resetColumns()
        persist()
    }}
/>

<QuickLookup
    locked={calcLocked}
    open={showRefLookup}
    {team}
    showCustomHitOption={false}
    onclose={() => (showRefLookup = false)}
/>
