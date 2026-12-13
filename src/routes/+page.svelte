<script lang="ts">
    import { onMount, tick } from 'svelte'
    import { registerPanel, unregisterPanel } from '$lib/ai/panels.svelte'
    import {
        getProjects,
        getActiveId,
        getActiveProject,
        createProject,
        cloneProject,
        renameProject,
        deleteProject,
        updateTeam,
        updateTimeline,
        updateCalculation,
        updateConfig,
        setActiveProject,
        getPhaseOrder,
        lockPhase,
        unlockPhase,
        importProjects,
        buildExportFile,
        parseProjectFile,
        archiveProject,
        updateConditionProfile,
        ProjectParseError
    } from '$lib/data/project.svelte'
    import {
        importFromShareUrl,
        shareProject,
        shareState,
        shareCooldownLabel,
        getReopenableShare,
        openShareDialog,
        getShareDialog,
        closeShareDialog
    } from '$lib/data/share.svelte'
    import { pushProjectSwitch, pushPhaseChange } from '$lib/ai/change-queue.svelte'
    import type { PhaseKey } from '$lib/types/project'
    import type { CharSlot } from '$lib/types/project'
    import { markProjectOpened } from '$lib/data/recent-projects.svelte'
    import type { TimelineData } from '$lib/calc/timeline.types'
    import type { CalcState } from '$lib/calc/calculation.types'
    import type { BuffConfigState, CalcTableState } from '$lib/types/project'
    import type { ConfigState } from '$lib/calc/config.types'
    import { PHASE_LABELS } from '$lib/consts/game-terms'
    import { getRecommendedWeapons } from '$lib/api/data-cache'
    import { addToast, removeToast } from '$lib/data/toast.svelte'
    import { preloadCharElements } from '$lib/data/char-elements.svelte'
    import { loadCustomHits } from '$lib/project/timeline.store.svelte'
    import {
        setProfileChangeListener,
        getCalcState,
        getAllDamageEntries,
        getGlobalBuffSetIds
    } from '$lib/project/calculation.store.svelte'
    import { getComparisonEligibility } from '$lib/result/comparison'
    import { getReloadOnResultRefresh, getReloadOnProfileChange } from '$lib/data/render-prefs.svelte'
    import { setWsHost } from '$lib/ws-remote/ws-remote.svelte'
    import { registerHashAction, runHashActions } from '$lib/utils/hash-actions.svelte'
    import { getSimplifyToolbar } from '$lib/data/toolbar-prefs.svelte'
    import { getSpreadChromeHidden } from '$lib/data/calc-view.svelte'
    import {
        getConfirmDeletes,
        getLockWatermark,
        getEffectiveLockWatermarkText
    } from '$lib/data/interaction-prefs.svelte'
    import ProjectSidebar from '$lib/components/page/home/project-sidebar.svelte'
    import ProjectCreateModal from '$lib/components/page/home/project-create-modal.svelte'
    import WorkshopModal from '$lib/components/page/home/workshop/workshop-modal.svelte'
    import SubstatLibraryModal from '$lib/components/page/home/config/substat-library-modal.svelte'
    import ShareModal from '$lib/components/page/home/share-modal.svelte'
    import CodexModal from '$lib/components/page/home/codex/codex-modal.svelte'
    import {
        getSubstatLibraryOpen,
        openSubstatLibrary,
        setSubstatLibraryOpen
    } from '$lib/data/substat-library-ui.svelte'
    import SettingsModal from '$lib/components/page/home/settings/settings-modal.svelte'
    import ConfigSyncModal from '$lib/components/page/home/settings/config-sync-modal.svelte'
    import KeymapEditorModal from '$lib/components/page/home/settings/keymap-editor-modal.svelte'
    import CharacterDetailModal from '$lib/components/page/home/config/character-detail-modal.svelte'
    import TeamConfig from '$lib/components/page/home/team/team-config.svelte'
    import Timeline from '$lib/components/page/home/timeline/timeline.svelte'
    import Calculation from '$lib/components/page/home/calculation/calculation.svelte'
    import BuffPhase from '$lib/components/page/home/buff/buff-phase.svelte'
    import Config from '$lib/components/page/home/config/config.svelte'
    import Result from '$lib/components/page/home/result/result.svelte'
    import PhaseTabs from '$lib/components/page/home/phase-tabs.svelte'
    import Modal from '$lib/components/layout/modal.svelte'
    import ConfirmDeleteModal from '$lib/components/ui/confirm-delete-modal.svelte'
    import Loading from '$lib/components/ui/loading.svelte'
    import WelcomeScreen from '$lib/components/page/home/welcome-screen.svelte'
    import Toolbar from '$lib/components/page/home/toolbar.svelte'
    import WorkshopFrameModal from '$lib/components/page/home/workshop/workshop-frame-modal.svelte'
    import { CLONE_SELECTION_DEFAULTS, SIDEBAR_MAX_EXPANDED, SIDEBAR_SHORT_EXPANDED } from './consts'
    import { doorIn, doorOut, MOTION_MS, motionDuration } from '$lib/utils/motion'
    import { fly, fade } from 'svelte/transition'
    import {
        bootstrapRouteStores,
        reloadActiveProjectStores,
        relockAllPhases,
        syncPhaseLockSideEffects
    } from './store.svelte'
    import type { PhaseSelectionMap, TeamSlots } from './types'
    import {
        cloneSelectionsUpTo,
        collectTeamCharacterNames,
        isTeamComplete,
        projectDataFingerprint,
        selectedPhaseKeys
    } from './utils'

    let showNewModal = $state(false)
    let newName = $state('')
    let showResult = $state(false)
    let resultView = $state<'overview' | 'check' | 'contribution' | 'compare'>('overview')
    let wasResultOpen = false
    $effect(() => {
        if (showResult && !wasResultOpen) resultView = 'overview'
        wasResultOpen = showResult
    })
    /** @desc 图鉴弹窗（实体 info + 相关 Buff，只读） */
    let showCodex = $state(false)
    let showSettings = $state(false)
    /** @desc 独立「配置同步」弹窗（入口在设置标题栏；也可由 AI/WS 的 open_panel 打开） */
    let showConfigSync = $state(false)
    /** @desc 独立「排轴页按键图标」编辑弹窗（入口在 交互相关 → 界面显示） */
    let showKeymapEditor = $state(false)
    let showWorkshopFrame = $state(false)
    /** @desc 工坊 iframe 弹窗的目标路径（空 = 工坊首页；如 /share/xxx = 详情页） */
    let workshopFramePath = $state('')

    // 阶段切换加载反馈：activePhase/showResult 变化时先只渲染遮罩 spinner（让它在合成层上转起来），
    // **下一帧**才挂载阶段内容 —— 否则新页面的同步初始化会和进场动画挤在同一帧，动画看起来就「卡住」。
    let phaseLoading = $state(false)
    /** @desc 阶段内容是否可挂载：切换瞬间置 false，等遮罩真的画出来后再置 true（2 帧） */
    let phaseContentReady = $state(true)
    let phaseLoadingTimer: ReturnType<typeof setTimeout> | null = null
    /** @desc 切换代次：连续切换时让上一次的 rAF / 定时器作废 */
    let phaseLoadingGen = 0
    /** @desc 首次挂载没有「旧页面 → 新页面」的切换，内容直接挂着（别为启动多插两帧空白） */
    let phaseFirstRun = true

    $effect(() => {
        activePhase
        showResult
        const gen = ++phaseLoadingGen
        const gated = !phaseFirstRun
        phaseFirstRun = false
        phaseLoading = true
        if (gated) phaseContentReady = false
        if (phaseLoadingTimer !== null) {
            clearTimeout(phaseLoadingTimer)
            phaseLoadingTimer = null
        }
        void tick().then(() => {
            requestAnimationFrame(() => {
                requestAnimationFrame(() => {
                    if (gen !== phaseLoadingGen) return
                    // 此刻遮罩 + spinner 已经画过至少一帧（动画已在合成器上跑），再做同步初始化
                    phaseContentReady = true
                    phaseLoadingTimer = setTimeout(() => {
                        phaseLoadingTimer = null
                        if (gen !== phaseLoadingGen) return
                        phaseLoading = false
                    }, 200)
                })
            })
        })
    })

    let sidebarWidth = $state(300)
    let sidebarActivityTick = $state(0)
    let sidebarIdleTimer: ReturnType<typeof setTimeout> | null = null
    const bumpSidebarActivity = () => (sidebarActivityTick += 1)

    $effect(() => {
        sidebarActivityTick
        sidebarWidth
        sidebarLookupOpen
        sidebarAiOpen
        if (sidebarIdleTimer) {
            clearTimeout(sidebarIdleTimer)
            sidebarIdleTimer = null
        }
        if (!activeProject || sidebarWidth <= 144 || sidebarLookupOpen || sidebarAiOpen) return
        sidebarIdleTimer = setTimeout(() => {
            sidebarWidth = 60
            sidebarIdleTimer = null
        }, 30_000)
        return () => {
            if (sidebarIdleTimer) {
                clearTimeout(sidebarIdleTimer)
                sidebarIdleTimer = null
            }
        }
    })
    let sidebarDragging = $state(false)
    let sidebarDividerHover = $state(false)

    $effect(() => {
        if (!sidebarDragging) return
        // rAF 节流：mousemove 只记录目标值，每帧合并一次写入（高刷屏避免每 mousemove 一次 layout）
        let pending: number | null = null
        let target = sidebarWidth
        const onMove = (e: MouseEvent) => {
            target = e.clientX <= 144 ? 60 : Math.max(200, Math.min(600, e.clientX))
            if (pending !== null) return
            pending = requestAnimationFrame(() => {
                pending = null
                sidebarWidth = target
            })
        }
        const onUp = () => {
            if (pending !== null) {
                cancelAnimationFrame(pending)
                pending = null
            }
            sidebarWidth = target
            sidebarDragging = false
        }
        window.addEventListener('mousemove', onMove)
        window.addEventListener('mouseup', onUp)
        return () => {
            window.removeEventListener('mousemove', onMove)
            window.removeEventListener('mouseup', onUp)
            if (pending !== null) {
                cancelAnimationFrame(pending)
                pending = null
            }
        }
    })

    // ── 简化底部工具栏：fixed 圆角矩形，仅水平拖动，磁吸侧栏右缘 / 屏幕右缘（拖拽状态机见 toolbar.svelte）──
    const simplifyToolbar = $derived(getSimplifyToolbar())

    let sidebarLookupOpen = $state(false)
    let sidebarAiOpen = $state(false)

    $effect(() => {
        // 无活动工程：侧边栏速查收起（顶部 toggle 按钮也依赖活动工程隐藏）
        if (!activeProject && sidebarLookupOpen) sidebarLookupOpen = false
    })

    const toggleSidebarLookup = () => {
        sidebarAiOpen = false
        sidebarLookupOpen = !sidebarLookupOpen
    }

    const toggleSidebarAi = () => {
        sidebarLookupOpen = false
        sidebarAiOpen = !sidebarAiOpen
    }

    const expandSidebar = () => {
        sidebarLookupOpen = false
        sidebarAiOpen = false
        sidebarWidth = SIDEBAR_SHORT_EXPANDED
    }

    // 速查 / AI 开/关时联动侧栏宽度：开启→自动延展到最长；关闭→若几乎最宽则自动收窄
    let prevSidebarPanelOpen = false
    $effect(() => {
        const nowOpen = sidebarLookupOpen || sidebarAiOpen
        if (nowOpen === prevSidebarPanelOpen) return
        if (nowOpen) {
            if (sidebarWidth < SIDEBAR_MAX_EXPANDED - 1) sidebarWidth = SIDEBAR_MAX_EXPANDED
        } else {
            if (sidebarWidth >= SIDEBAR_MAX_EXPANDED - 24) sidebarWidth = SIDEBAR_SHORT_EXPANDED
        }
        prevSidebarPanelOpen = nowOpen
    })
    let showCharDetail = $state(false)
    let resultRefreshKey = $state(0)
    let renameModal = $state(false)
    let renameId = $state('')
    let renameValue = $state('')

    let cloneModal = $state(false)
    let cloneId = $state('')
    let cloneName = $state('')
    let cloneSelections = $state<PhaseSelectionMap>({ ...CLONE_SELECTION_DEFAULTS })
    let cloneResult = $state(false)

    let deleteModal = $state(false)
    let deleteId = $state('')
    let deleteName = $state('')

    let importInput = $state<HTMLInputElement | undefined>()

    let activePhase = $state<PhaseKey>('team')
    let viewKey = $derived(showResult ? 'result' : activePhase)
    const comparisonEligibility = $derived.by(() => {
        const calc = getCalcState()
        return getComparisonEligibility(
            calc.buffSets,
            getGlobalBuffSetIds(),
            getAllDamageEntries(),
            calc.damageEntryBuffSetIds
        )
    })
    /** @desc 拉表页可用顶部按钮临时隐藏顶部/底部工具栏；其它阶段始终显示 */
    const spreadChromeVisible = $derived(!(activePhase === 'calculation' && !showResult && getSpreadChromeHidden()))

    // 注册本地弹窗状态供 AI 查看/开关（同步 onMount，卸载时注销）
    onMount(() => {
        // WS 远程接管宿主桥：切视图与 AI 同逻辑，视图名供状态推送
        setWsHost({
            requestView: (phase) => {
                if (phase === 'result') {
                    showResult = true
                } else {
                    activePhase = phase as PhaseKey
                    showResult = false
                }
            },
            view: () => (showResult ? 'result' : activePhase)
        })
        // 链/阶档位任何改动（弹窗/AI 工具）都写回当前工程，保证 init/重载 restore 恒为最新值
        setProfileChangeListener(() => {
            void updateConditionProfile()
        })
        const panels: Array<[string, string, () => boolean, (v: boolean) => void]> = [
            ['quick-lookup', '速查', () => sidebarLookupOpen, (v) => (sidebarLookupOpen = v)],
            ['codex', '图鉴', () => showCodex, (v) => (showCodex = v)],
            ['substat-library', '快速词条方案', () => getSubstatLibraryOpen(), (v) => setSubstatLibraryOpen(v)],
            ['settings', '设置', () => showSettings, (v) => (showSettings = v)],
            ['config-sync', '配置同步', () => showConfigSync, (v) => (showConfigSync = v)],
            ['keymap-editor', '排轴页按键图标', () => showKeymapEditor, (v) => (showKeymapEditor = v)],
            ['workshop', '工坊', () => showWorkshop, (v) => (showWorkshop = v)],
            [
                'workshop-frame',
                '工坊页',
                () => showWorkshopFrame,
                (v) => {
                    if (v) workshopFramePath = ''
                    showWorkshopFrame = v
                }
            ],
            ['character-detail', '角色详情配置', () => showCharDetail, (v) => (showCharDetail = v)],
            ['new-project', '新建工程', () => showNewModal, (v) => (showNewModal = v)],
            ['rename-project', '重命名工程', () => renameModal, (v) => (renameModal = v)],
            ['clone-project', '克隆工程', () => cloneModal, (v) => (cloneModal = v)],
            ['delete-project', '删除工程', () => deleteModal, (v) => (deleteModal = v)]
        ]
        for (const [name, label, get, set] of panels) registerPanel(name, label, get, set)
        return () => {
            for (const [name] of panels) unregisterPanel(name)
        }
    })

    onMount(async () => {
        await bootstrapRouteStores()
        // 分享导入：#import_project=<url>（一次性，执行后清 hash）
        registerHashAction({
            key: 'import_project',
            once: true,
            run: async (url) => {
                if (!url) return
                const res = await importFromShareUrl(url)
                if (res.ok && res.project) {
                    await setActiveProject(res.project.id)
                    initForActiveProject()
                    addToast(`已从工坊导入「${res.project.name}」`, 'success')
                } else {
                    addToast(res.error ?? '分享已失效', 'error')
                }
            }
        })
        await runHashActions()
    })

    let projects = $derived(getProjects())
    let activeId = $derived(getActiveId())
    let activeProject = $derived(getActiveProject())

    /** @desc 增益 + 拉表两份阶段快照合成计算 store 的运行时状态（伤害表由时间线派生） */
    let activeCalcState = $derived.by((): CalcState | null => {
        if (!activeProject) return null
        const buff = activeProject.phases.buff.data as BuffConfigState | null
        const table = activeProject.phases.calculation.data as CalcTableState | null
        return {
            buffSets: buff?.buffSets ?? [],
            ...(buff?.buffTree ? { buffTree: buff.buffTree } : {}),
            damageEntryBuffSetIds: table?.damageEntryBuffSetIds ?? {},
            ...(table?.damageEntryDisplayNames ? { damageEntryDisplayNames: table.damageEntryDisplayNames } : {})
        }
    })

    $effect(() => {
        if (activeProject) loadCustomHits(activeProject.customSkillHits ?? {})
    })

    $effect(() => {
        const names = collectTeamCharacterNames(projects)
        if (names.length > 0) {
            preloadCharElements(names)
        }
    })

    const emptySlot = (character: string, weapon: string | null = null): CharSlot => ({
        character,
        weapon,
        triggerSets: [],
        echoes: [
            { name: null, cost: 0 },
            { name: null, cost: 0 },
            { name: null, cost: 0 },
            { name: null, cost: 0 },
            { name: null, cost: 0 }
        ]
    })

    async function handleCreate(name: string, characters: [string, string, string]) {
        if (!name.trim() || characters.some((character) => !character)) return
        await createProject(name.trim())
        // 推荐武器失败不阻断创建：每个角色独立取首个推荐，失败或无推荐则留空。
        const recommended = await Promise.allSettled(characters.map((character) => getRecommendedWeapons(character)))
        const team = characters.map((character, index) => {
            const result = recommended[index]
            const weapon = result?.status === 'fulfilled' ? result.value[0] || null : null
            return emptySlot(character, weapon)
        }) as [CharSlot, CharSlot, CharSlot]
        await updateTeam(team)
        markProjectOpened(getActiveId())
        showNewModal = false
        newName = ''
        initForActiveProject()
        addToast(`工程「${name.trim()}」已创建`, 'success')
    }

    function openRename(id: string) {
        const p = projects.find((pr) => pr.id === id)
        if (!p) return
        renameId = id
        renameValue = p.name
        renameModal = true
    }

    function handleRename() {
        if (!renameValue.trim()) return
        renameProject(renameId, renameValue.trim())
        renameModal = false
        addToast('工程已重命名', 'success')
    }

    function openClone(id: string) {
        const p = projects.find((pr) => pr.id === id)
        if (!p) return
        cloneId = id
        cloneName = `${p.name} (副本)`
        cloneSelections = cloneSelectionsUpTo(getPhaseOrder(), activePhase)
        cloneResult = false
        cloneModal = true
    }

    async function handleClone() {
        if (!cloneName.trim()) return
        const selected = selectedPhaseKeys(cloneSelections)
        if (cloneResult) selected.push('result' as never)
        const p = await cloneProject(cloneId, cloneName.trim(), selected)
        if (p) {
            cloneModal = false
            const firstUnchecked = getPhaseOrder().find((ph) => !cloneSelections[ph]) ?? 'config'
            activePhase = firstUnchecked
            addToast(`已克隆为「${p.name}」`, 'success')
        }
    }

    function openDelete(id: string) {
        const p = projects.find((pr) => pr.id === id)
        if (!p) return
        if (!getConfirmDeletes()) {
            deleteId = id
            handleDelete()
            return
        }
        deleteId = id
        deleteName = p.name
        deleteModal = true
    }

    function handleDelete() {
        deleteProject(deleteId)
        deleteModal = false
        addToast('工程已删除', 'info')
    }

    function goHome() {
        setActiveProject('')
        activePhase = 'team'
    }

    /** @desc 导出工程：全阶段一次性导出（含结果页），不弹勾选框 */
    function openExport(id: string) {
        const p = projects.find((pr) => pr.id === id)
        if (!p) return
        const file = buildExportFile(p, getPhaseOrder(), true)
        const blob = new Blob([JSON.stringify(file)], { type: 'application/json' })
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = `${p.name}.json`
        a.click()
        URL.revokeObjectURL(url)
        addToast(`工程「${p.name}」已导出（全阶段）`, 'success')
    }

    function handleImport() {
        const file = importInput?.files?.[0]
        if (!file) return
        const reader = new FileReader()
        reader.onload = () => {
            try {
                const normalized = parseProjectFile(reader.result as string)
                importProjects(normalized)
                addToast(`成功导入 ${normalized.length} 个工程`, 'success')
            } catch (e) {
                addToast(e instanceof ProjectParseError ? `导入失败：${e.message}` : '导入失败：文件格式错误', 'error')
            }
        }
        reader.readAsText(file)
        if (importInput) importInput.value = ''
    }

    /** @desc 记录工程四阶段 + 队伍的变化指纹，变化时推入 AI 变化队列（供 AI 助手感知） */
    let _lastChangeFp = ''
    $effect(() => {
        const p = activeProject
        if (!p) return
        const fp = JSON.stringify([
            p.id,
            p.team,
            p.encounter.timeline.data ? JSON.stringify(p.encounter.timeline.data).length : 0,
            p.encounter.buff.data ? JSON.stringify(p.encounter.buff.data) : null,
            p.encounter.calculation.data ? JSON.stringify(p.encounter.calculation.data) : null,
            p.encounter.config.data ? JSON.stringify(p.encounter.config.data) : null
        ])
        if (fp === _lastChangeFp) return
        const first = _lastChangeFp === ''
        _lastChangeFp = fp
        // 首次建立基线时不入队（避免刚打开页面就报一堆「变化」）
        if (first) return
        pushPhaseChange('calculation', '工程数据发生变化')
    })

    function handleSelectProject(id: string) {
        markProjectOpened(id)
        setActiveProject(id)
        const next = projects.find((pr) => pr.id === id)
        if (next) pushProjectSwitch(next.name, next.id)
        initForActiveProject()
    }

    let showWorkshop = $state(false)
    /** @desc 分享弹窗状态（侧栏右键 / 归档区共用同一份快照） */
    let shareDialogRef = $derived(getShareDialog())

    async function handleShare(id: string) {
        // 冷却期内右键刚分享过的工程：直接重开弹窗，不重新上传
        const reopened = getReopenableShare(id)
        if (reopened) {
            openShareDialog(reopened)
            return
        }
        if (shareState.cooldownRemaining > 0) {
            addToast(`分享冷却中，请在 ${shareCooldownLabel()} 后重试`, 'info')
            return
        }
        const p = projects.find((pr) => pr.id === id)
        if (!p) return
        // 进度提示不自动消失：成功时让位给弹窗，失败时换成错误提示，避免两条叠在一起
        const loadingToast = addToast('正在生成分享链接...', 'info', 0)
        const res = await shareProject(p)
        removeToast(loadingToast)
        if (!res.ok) {
            addToast(res.error ?? '分享失败', 'error')
            return
        }
        if (!res.snapshot) {
            addToast('工坊没有返回可用的分享链接', 'error')
            return
        }
        openShareDialog(res.snapshot)
    }

    async function handleArchive(id: string) {
        const p = projects.find((pr) => pr.id === id)
        if (!p) return
        await archiveProject(id)
        if (id === activeId) {
            activePhase = 'team'
            initForActiveProject()
        }
        addToast(`工程「${p.name}」已归档`, 'success')
    }

    function initForActiveProject() {
        reloadActiveProjectStores()
        const p = getActiveProject()
        if (!p) {
            activePhase = 'team'
            return
        }
        const order = getPhaseOrder()
        let lastLocked = -1
        for (let i = order.length - 1; i >= 0; i--) {
            if (p.phases[order[i]]?.locked === true) {
                lastLocked = i
                break
            }
        }
        if (lastLocked < 0) {
            activePhase = 'team'
        } else if (lastLocked === order.length - 1) {
            showResult = true
        } else {
            activePhase = order[lastLocked + 1]
        }
    }

    let teamPhaseLocked = $derived(activeProject?.phases.team?.locked ?? false)

    function toggleClonePhase(phase: PhaseKey) {
        const order = getPhaseOrder()
        const idx = order.indexOf(phase)
        const next = !cloneSelections[phase]
        const updated: Record<string, boolean> = {}
        for (const p of order) {
            const pidx = order.indexOf(p)
            if (next && pidx <= idx) {
                updated[p] = true
            } else if (!next && pidx >= idx) {
                updated[p] = false
            } else {
                updated[p] = cloneSelections[p]
            }
        }
        cloneSelections = updated as Record<PhaseKey, boolean>
    }

    let phaseLocked = $derived(activeProject?.phases[activePhase]?.locked ?? false)
    /** @desc 锁定水印文案（设置-交互相关可自定义，留空回落默认「已锁定」） */
    let lockWatermarkText = $derived(getEffectiveLockWatermarkText())
    let canLock = $derived.by(() => {
        if (phaseLocked) return false
        const idx = getPhaseOrder().indexOf(activePhase)
        if (idx === 0) return activeProject ? isTeamComplete(activeProject.team) : false
        return activeProject?.phases[getPhaseOrder()[idx - 1]]?.locked === true
    })

    function handleUpdateTeam(team: TeamSlots) {
        updateTeam(team)
    }

    function handleResetTeam() {
        if (!activeProject) return
        unlockPhase(activeProject.id, 'team')
    }

    function handleLockPhase() {
        if (!activeProject) return
        lockPhase(activePhase)
        syncPhaseLockSideEffects(activePhase)
        addToast(`${PHASE_LABELS[activePhase]} 已锁定`, 'success')
    }

    function handleUnlockPhase() {
        if (!activeProject) return
        unlockPhase(activeProject.id, activePhase)
        addToast(`${PHASE_LABELS[activePhase]} 已解锁`, 'info')
    }

    function handleUnlockTab(phase: PhaseKey) {
        if (!activeProject) return
        unlockPhase(activeProject.id, phase)
        activePhase = phase
        showResult = false
        addToast(`${PHASE_LABELS[phase]} 已解锁`, 'info')
    }

    /** @desc 重载数据并重新锁定全部环节（「刷新结果」与「链/阶变动」共用） */
    async function handleReloadAllPhases() {
        initForActiveProject()
        await relockAllPhases()
        addToast('已重载数据并重新锁定全部环节', 'info')
    }

    /** @desc 链/阶档位变动回调：开启「链/阶变动重载数据」时重载全部阶段数据（不跳转视图，结果页若已打开会自动重算） */
    async function handleProfileReload() {
        if (!getReloadOnProfileChange()) return
        reloadActiveProjectStores()
        await relockAllPhases()
        addToast('链/阶变动，已重载数据并重新锁定全部环节', 'info')
    }

    function handleLockTab(phase: PhaseKey) {
        if (!activeProject) return
        const idx = getPhaseOrder().indexOf(phase)
        if (idx === 0 && !isTeamComplete(activeProject.team)) return
        if (idx > 0 && !activeProject.phases[getPhaseOrder()[idx - 1]]?.locked) return
        lockPhase(phase)
        syncPhaseLockSideEffects(phase)
        addToast(`${PHASE_LABELS[phase]} 已锁定`, 'success')
    }

    // 上次刷新时的工程数据指纹：数据未变时跳过逐阶段重挂（init 幂等短路，重挂只是重渲染+重测量）
    let _lastRefreshFp = ''

    // 刷新结果（开启重载数据时先重解锁全部环节再按原锁定状态重锁）：数据有变才逐阶段重挂载，随后刷新结果页
    async function handleRefreshResult() {
        if (getReloadOnResultRefresh()) {
            await handleReloadAllPhases()
        }
        const fp = projectDataFingerprint(getActiveProject())
        const dataUnchanged = fp === _lastRefreshFp
        _lastRefreshFp = fp
        showResult = false
        if (!dataUnchanged) {
            activePhase = 'team'
            await tick()
            activePhase = 'timeline'
            await tick()
            activePhase = 'calculation'
            await tick()
            activePhase = 'config'
            await tick()
        }
        showResult = true
        resultRefreshKey++
    }
</script>

<div class="flex h-dvh gap-0 overflow-hidden bg-transparent py-0 pr-3 pl-0 text-(--theme-layout-text)">
    <ProjectSidebar
        {projects}
        {activeId}
        width={sidebarWidth}
        dragging={sidebarDragging}
        {sidebarLookupOpen}
        {sidebarAiOpen}
        onToggleSidebarLookup={toggleSidebarLookup}
        onToggleSidebarAi={toggleSidebarAi}
        onExpandSidebar={expandSidebar}
        onactivity={bumpSidebarActivity}
        viewPhase={showResult ? 'result' : activePhase}
        viewShowResult={showResult}
        onRequestView={(phase) => {
            if (phase === 'result') {
                showResult = true
            } else {
                activePhase = phase as PhaseKey
                showResult = false
            }
        }}
        team={activeProject?.team}
        locked={phaseLocked}
        oncreate={() => {
            newName = ''
            showNewModal = true
        }}
        onimport={() => importInput?.click()}
        onhome={goHome}
        onworkshop={() => (showWorkshop = true)}
        onshare={handleShare}
        onrename={openRename}
        onclone={openClone}
        onexport={openExport}
        onarchive={handleArchive}
        ondelete={openDelete}
        onselect={handleSelectProject}
    />
    <button
        data-press="none"
        aria-label="调整侧栏宽度"
        class="my-3 w-1.5 shrink-0 cursor-col-resize rounded-full"
        style="background: {sidebarDragging
            ? 'var(--theme-accent-bg)'
            : sidebarDividerHover
              ? 'color-mix(in srgb, var(--theme-accent-bg) 45%, transparent)'
              : 'color-mix(in srgb, var(--theme-sidebar-bg) 80%, transparent)'};{sidebarDragging
            ? ' box-shadow: 0 0 10px color-mix(in srgb, var(--theme-accent-bg) 55%, transparent);'
            : sidebarDividerHover
              ? ' box-shadow: 0 0 8px color-mix(in srgb, var(--theme-accent-bg) 30%, transparent);'
              : ''}"
        onmouseenter={() => (sidebarDividerHover = true)}
        onmouseleave={() => (sidebarDividerHover = false)}
        onmousedown={(e) => {
            e.preventDefault()
            if (sidebarWidth === 60) {
                // 先以展开态渲染一帧（宽度过渡动画生效），下一帧再进入拖拽态
                sidebarWidth = 200
                requestAnimationFrame(() => {
                    sidebarDragging = true
                })
                return
            }
            sidebarDragging = true
        }}
        ondblclick={() => {
            if (sidebarWidth !== 60) sidebarWidth = 60
        }}
    ></button>
    <input type="file" accept=".json" class="hidden" bind:this={importInput} onchange={handleImport} />

    <div class="my-3 ml-3 flex min-w-0 flex-1 flex-col gap-3 overflow-hidden">
        {#if !activeProject}
            <WelcomeScreen
                {projects}
                onselect={handleSelectProject}
                onWorkshopFrame={() => {
                    workshopFramePath = ''
                    showWorkshopFrame = true
                }}
                onCodex={() => (showCodex = true)}
                onSubstatLibrary={() => openSubstatLibrary(null, 'home')}
                onsettings={() => (showSettings = true)}
                oncreate={() => {
                    newName = ''
                    showNewModal = true
                }}
                onimport={() => importInput?.click()}
                onworkshop={() => (showWorkshop = true)}
            />
        {:else if activeProject}
            {#if spreadChromeVisible}
                <div class="shrink-0" transition:fly={{ y: -16, duration: motionDuration(MOTION_MS.base) }}>
                    <PhaseTabs
                        project={activeProject}
                        active={activePhase}
                        {showResult}
                        onchange={(k) => {
                            activePhase = k
                            showResult = false
                        }}
                        resultEnabled={teamPhaseLocked}
                        onresult={() => (showResult = true)}
                        onunlock={handleUnlockTab}
                        onlock={handleLockTab}
                    />
                </div>
            {/if}

            <div class="flex-1 overflow-hidden relative">
                {#if phaseLoading}
                    <Loading overlay />
                {/if}
                {#if phaseContentReady}
                    {#key `${activeProject?.id}:${viewKey}`}
                        <div class="door-leaf absolute inset-0 overflow-hidden rounded-2xl" in:doorIn out:doorOut>
                            <div class="h-full">
                                {#if showResult}
                                    <div class="h-full">
                                        <Result
                                            team={activeProject.team}
                                            calcState={activeCalcState}
                                            configState={activeProject.phases.config.data as ConfigState | null}
                                            refreshKey={resultRefreshKey}
                                            view={resultView}
                                            onViewChange={(view) => (resultView = view)}
                                        />
                                    </div>
                                {:else if activePhase === 'team'}
                                    <div class="h-full">
                                        <TeamConfig
                                            team={activeProject.team}
                                            onupdate={handleUpdateTeam}
                                            onreset={handleResetTeam}
                                            locked={teamPhaseLocked}
                                        />
                                    </div>
                                {:else if activePhase === 'timeline'}
                                    <div class="h-full">
                                        <Timeline
                                            team={activeProject.team}
                                            locked={phaseLocked}
                                            data={activeProject.phases.timeline.data as TimelineData | null}
                                            onupdate={updateTimeline}
                                        />
                                    </div>
                                {:else if activePhase === 'buff'}
                                    <div class="h-full">
                                        <BuffPhase
                                            team={activeProject.team}
                                            locked={phaseLocked}
                                            onpersist={() => updateCalculation(getCalcState())}
                                        />
                                    </div>
                                {:else if activePhase === 'calculation'}
                                    <div class="h-full">
                                        <Calculation
                                            team={activeProject.team}
                                            timelineData={activeProject.phases.timeline.data as TimelineData | null}
                                            calcState={activeCalcState}
                                            locked={phaseLocked}
                                            onupdate={(state) => updateCalculation(state)}
                                        />
                                    </div>
                                {:else}
                                    <div class="h-full">
                                        <Config
                                            team={activeProject.team}
                                            data={activeProject.phases.config.data as ConfigState | null}
                                            locked={phaseLocked}
                                            onupdate={(state) => updateConfig(state)}
                                        />
                                    </div>
                                {/if}
                            </div>
                        </div>
                    {/key}
                {/if}
                {#if !showResult && phaseLocked && getLockWatermark()}
                    <!-- 已锁定遮罩：纯透明背景 + SVG pattern 平铺小字（文案可在 设置-交互相关-锁定水印 自定义）。
                         整层 opacity-10 封顶，文字取 currentColor（主题文本色），保证任何主题/任何变量解析下都只弱显示、不遮挡内容 -->
                    <div class="absolute inset-0 z-(--z-sticky) pointer-events-none select-none opacity-10">
                        <svg
                            class="absolute inset-0 size-full"
                            aria-hidden="true"
                            style="color: var(--theme-modal-text);"
                        >
                            <defs>
                                <pattern
                                    id="lockWatermark"
                                    patternUnits="userSpaceOnUse"
                                    width="170"
                                    height="120"
                                    patternTransform="rotate(-30)"
                                >
                                    <text
                                        x="16"
                                        y="74"
                                        fill="currentColor"
                                        font-size="26"
                                        font-weight="700"
                                        letter-spacing="4">{lockWatermarkText}</text
                                    >
                                </pattern>
                            </defs>
                            <rect width="100%" height="100%" fill="url(#lockWatermark)" />
                        </svg>
                    </div>
                {/if}
            </div>

            {#if spreadChromeVisible}
                <div class="shrink-0" transition:fade={{ duration: motionDuration(MOTION_MS.fast) }}>
                    <Toolbar
                        {simplifyToolbar}
                        {activePhase}
                        {showResult}
                        {phaseLocked}
                        {canLock}
                        team={activeProject.team}
                        {resultView}
                        comparisonEligible={comparisonEligibility.eligible}
                        onResultView={(view) => (resultView = view)}
                        onCharDetail={() => (showCharDetail = true)}
                        onrefresh={handleRefreshResult}
                        onLockToggle={() => (phaseLocked ? handleUnlockPhase() : handleLockPhase())}
                    />
                </div>
            {/if}
        {/if}
    </div>
</div>

<svelte:head><title>椰果工具箱</title></svelte:head>

<WorkshopModal
    open={showWorkshop}
    onclose={() => (showWorkshop = false)}
    ondetail={(code) => {
        workshopFramePath = `/share/${code}`
        showWorkshopFrame = true
    }}
/>

<!-- @desc 工程临时分享弹窗：两条链接 + 双二维码 + 过期倒计时，侧栏右键与归档区共用 -->
<ShareModal open={shareDialogRef.open} snapshot={shareDialogRef.snapshot} onclose={closeShareDialog} />

<!-- @desc 图鉴：实体 info + 相关 Buff（只读）；纠错深链交给工坊 iframe 在默认工坊编辑 -->
<CodexModal
    open={showCodex}
    onclose={() => (showCodex = false)}
    oncorrect={(path) => {
        workshopFramePath = path
        showCodex = false
        showWorkshopFrame = true
    }}
/>

<SubstatLibraryModal />

{#if activeProject}
    <CharacterDetailModal
        open={showCharDetail}
        team={activeProject.team}
        configState={activeProject.phases.config.data as ConfigState | null}
        calcState={activeCalcState}
        onclose={() => (showCharDetail = false)}
        onTeamUpdate={(next) => handleUpdateTeam(next)}
        onProfileReload={() => {
            void handleProfileReload()
        }}
    />
{/if}

<SettingsModal
    open={showSettings}
    onclose={() => (showSettings = false)}
    onConfigSync={() => (showConfigSync = true)}
    onKeymapEdit={() => (showKeymapEditor = true)}
/>

<ConfigSyncModal open={showConfigSync} onclose={() => (showConfigSync = false)} />

<KeymapEditorModal open={showKeymapEditor} onclose={() => (showKeymapEditor = false)} />

<WorkshopFrameModal
    open={showWorkshopFrame}
    onclose={() => (showWorkshopFrame = false)}
    path={workshopFramePath || undefined}
/>

<svelte:window
    onkeydown={(e) => {
        if (e.key === 'Escape') {
            showNewModal = false
            renameModal = false
            cloneModal = false
            deleteModal = false
        }
    }}
/>

<!-- New Project Modal -->
<ProjectCreateModal open={showNewModal} onclose={() => (showNewModal = false)} oncreate={handleCreate} />

<!-- Rename Modal -->
{#if renameModal}
    <Modal open={true} onclose={() => (renameModal = false)}>
        {#snippet title()}
            重命名工程
        {/snippet}
        <div class="space-y-4">
            <div>
                <input
                    id="rename-name"
                    bind:value={renameValue}
                    placeholder="新名称"
                    class="h-12 w-full rounded-xl border border-(--theme-card-border) bg-(--theme-input-bg) px-4 text-base outline-none transition-colors placeholder:text-(--theme-modal-text)/30 focus:border-(--theme-accent-bg)"
                    onkeydown={(e) => e.key === 'Enter' && handleRename()}
                />
            </div>
            {@render modalFooter(!renameValue.trim(), '确认', () => (renameModal = false), handleRename)}
        </div>
    </Modal>
{/if}

<!-- @desc 导出：全阶段一次性导出（含结果页），不弹勾选框 -->

<!-- Clone Modal -->
{#if cloneModal}
    <Modal open={true} onclose={() => (cloneModal = false)}>
        {#snippet title()}
            复制工程
        {/snippet}
        <div class="space-y-4">
            <div>
                <input
                    id="clone-name"
                    bind:value={cloneName}
                    placeholder="新工程名称"
                    class="h-12 w-full rounded-xl border border-(--theme-card-border) bg-(--theme-input-bg) px-4 text-base outline-none transition-colors placeholder:text-(--theme-modal-text)/30 focus:border-(--theme-accent-bg)"
                    onkeydown={(e) => e.key === 'Enter' && handleClone()}
                />
            </div>
            <div>
                {@render phaseChecklist(cloneSelections, toggleClonePhase)}
            </div>
            <label
                class="flex cursor-pointer items-center gap-2.5 rounded-sm px-3 py-2 text-sm transition-colors hover:bg-(--theme-modal-text)/5"
            >
                <input
                    type="checkbox"
                    bind:checked={cloneResult}
                    class="size-4"
                    style="accent-color: var(--theme-accent-bg)"
                />
                <span>结果页（凹暴击配置、时间记点、DPS 数据）</span>
            </label>
            {@render modalFooter(!cloneName.trim(), '复制', () => (cloneModal = false), handleClone)}
        </div>
    </Modal>
{/if}

<!-- Delete Modal -->
{#if deleteModal}
    <ConfirmDeleteModal
        open
        title="删除工程"
        confirmText={`删除${deleteName}`}
        confirmLabel="删除"
        onclose={() => (deleteModal = false)}
        onconfirm={handleDelete}
    />
{/if}

{#snippet modalFooter(disabled: boolean, confirmLabel: string, onCancel: () => void, onConfirm: () => void)}
    <div class="flex justify-end gap-2">
        <button
            onclick={onCancel}
            class="theme-glass-surface h-11 rounded-full bg-(--theme-card-bg) px-5 text-sm text-(--theme-muted-text) transition-colors hover:bg-(--theme-card-bg-hover)"
            >取消</button
        >
        <button
            {disabled}
            onclick={onConfirm}
            class="h-11 rounded-full px-5 text-sm font-medium transition-all hover:brightness-110 disabled:pointer-events-none disabled:opacity-40"
            style="background: var(--theme-accent-bg); color: var(--theme-accent-text-on-bg);">{confirmLabel}</button
        >
    </div>
{/snippet}

{#snippet phaseChecklist(selections: Record<PhaseKey, boolean>, onToggle: (phase: PhaseKey) => void)}
    <div class="space-y-1.5">
        {#each getPhaseOrder() as phase (phase)}
            <label
                class="flex cursor-pointer items-center gap-2.5 rounded-sm px-3 py-2 text-sm transition-colors hover:bg-(--theme-modal-text)/5"
            >
                <input
                    type="checkbox"
                    checked={selections[phase]}
                    onchange={() => onToggle(phase)}
                    class="size-4"
                    style="accent-color: var(--theme-accent-bg)"
                />
                <span>{PHASE_LABELS[phase]}</span>
            </label>
        {/each}
    </div>
{/snippet}
