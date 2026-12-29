<script lang="ts">
    import type { CharSlot, SelectedSet } from '$lib/types/project'
    import type { Character, Weapon, Echo, EchoSetItem } from '$lib/api/types'
    import { addToast } from '$lib/data/toast.svelte'
    import {
        getCharacterList,
        getWeaponList,
        getEchoList,
        getEchoSetList,
        getCharacterIcons,
        getCharacterPortraits,
        getWeaponIcons,
        getEchoIcons,
        getEchoSetIcons,
        getElementIcons,
        getWeaponTypeIcons
    } from '$lib/api/data-cache'
    import { getRecommendedWeapons } from '$lib/api/data-cache'
    import CharacterPicker from '$lib/components/page/home/team/pickers/character-picker.svelte'
    import WeaponPicker from '$lib/components/page/home/team/pickers/weapon-picker.svelte'
    import EchoPicker from '$lib/components/page/home/team/pickers/echo-picker.svelte'
    import SetPicker from '$lib/components/page/home/team/pickers/set-picker.svelte'
    import TeamCardWide from '$lib/components/page/home/team/team-card-wide.svelte'
    import TeamCardStack from '$lib/components/page/home/team/team-card-stack.svelte'
    import { HECATE_ECHO } from '$knowledge/data/game-terms'
    import type { ComponentsProps } from '$lib/types'
    import { mergeClass } from '$lib/utils/component-style'
    import { totalPiecesOf } from '$lib/utils/set-selection'

    interface Props extends ComponentsProps {
        team: [CharSlot, CharSlot, CharSlot]
        onupdate: (team: [CharSlot, CharSlot, CharSlot]) => void
        locked?: boolean
        onreset?: () => void
    }

    let { team: _team, onupdate, locked = false, onreset, class: className, style: styleProp }: Props = $props()

    function makeSlot(): CharSlot {
        return {
            character: null,
            weapon: null,
            triggerSets: [],
            echoes: [
                { name: null, cost: 0 },
                { name: null, cost: 0 },
                { name: null, cost: 0 },
                { name: null, cost: 0 },
                { name: null, cost: 0 }
            ]
        }
    }

    let localTeam = $state<[CharSlot, CharSlot, CharSlot]>([makeSlot(), makeSlot(), makeSlot()])

    let characters: Character[] = $state([])
    let weapons: Weapon[] = $state([])
    let echoes: Echo[] = $state([])
    let echoSets: EchoSetItem[] = $state([])
    let characterIcons: Record<string, string> = $state({})
    let portraits: Record<string, string> = $state({})
    let weaponIcons: Record<string, string> = $state({})
    let echoIcons: Record<string, string> = $state({})
    let echoSetIcons: Record<string, string> = $state({})
    let elementIcons: Record<string, string> = $state({})
    let weaponTypeIcons: Record<string, string> = $state({})
    let pickerSlot = $state<number | null>(null)
    let pickerType = $state<'character' | 'weapon' | 'echo' | 'sets' | null>(null)
    let autoRecommending: Record<number, boolean> = $state({ 0: false, 1: false, 2: false })
    let autoRecommendAbort: AbortController | null = null

    let characterMap = $derived(new Map(characters.map((c) => [c.name, c])))
    let echoMap = $derived(new Map(echoes.map((e) => [e.name, e])))
    let weaponMap = $derived(new Map(weapons.map((w) => [w.name, w])))

    /** @desc 容器实测宽度：>= 1100px 用三列宽卡，否则用独立的三层堆叠卡（两套卡片各有自己的标记结构） */
    let shellEl = $state<HTMLDivElement | undefined>(undefined)
    let wide = $state(true)

    $effect(() => {
        localTeam = JSON.parse(JSON.stringify(_team)) as [CharSlot, CharSlot, CharSlot]
    })

    $effect(() => {
        const el = shellEl
        if (!el) return
        const observer = new ResizeObserver((entries) => {
            const width = entries[0]?.contentRect.width ?? 0
            if (width > 0) wide = width >= 1100
        })
        observer.observe(el)
        return () => observer.disconnect()
    })

    $effect(() => {
        Promise.allSettled([
            getCharacterList(),
            getWeaponList(),
            getEchoList(),
            getEchoSetList(),
            getCharacterIcons(),
            getWeaponIcons(),
            getEchoIcons(),
            getEchoSetIcons(),
            getElementIcons(),
            getWeaponTypeIcons(),
            getCharacterPortraits()
        ]).then((results) => {
            const [cl, wl, el, esl, ci, wi, ei, esi, eli, wti, cp] = results
            if (cl.status === 'fulfilled') characters = cl.value
            if (wl.status === 'fulfilled') weapons = wl.value
            if (el.status === 'fulfilled') echoes = el.value
            if (esl.status === 'fulfilled') echoSets = esl.value
            if (ci.status === 'fulfilled') characterIcons = ci.value
            if (wi.status === 'fulfilled') weaponIcons = wi.value
            if (ei.status === 'fulfilled') echoIcons = ei.value
            if (esi.status === 'fulfilled') echoSetIcons = esi.value
            if (eli.status === 'fulfilled') elementIcons = eli.value
            if (wti.status === 'fulfilled') weaponTypeIcons = wti.value
            if (cp.status === 'fulfilled') portraits = cp.value
        })
    })

    function openPicker(slot: number, type: 'character' | 'weapon' | 'echo' | 'sets') {
        if (locked) return
        if (type === 'weapon' && autoRecommending[slot]) {
            autoRecommendAbort?.abort()
            autoRecommendAbort = null
            autoRecommending[slot] = false
            addToast(`已阻止为 ${localTeam[slot].character} 自动推荐武器。`, 'info')
        }
        pickerSlot = slot
        pickerType = type
    }

    function closePicker() {
        pickerSlot = null
        pickerType = null
    }

    function resetSlot(idx: number) {
        const name = localTeam[idx].character
        localTeam[idx] = {
            character: null,
            weapon: null,
            triggerSets: [],
            echoes: [
                { name: null, cost: 0 },
                { name: null, cost: 0 },
                { name: null, cost: 0 },
                { name: null, cost: 0 },
                { name: null, cost: 0 }
            ]
        }
        if (name) addToast(`角色 ${name} 已重置`, 'success')
        onupdate(localTeam)
        onreset?.()
    }

    async function handleSelectCharacter(item: unknown) {
        if (pickerSlot === null) return
        const slot = pickerSlot
        const char = item as Character | null
        if (char) {
            const dupIdx = localTeam.findIndex((s, i) => i !== pickerSlot && s.character === char.name)
            if (dupIdx !== -1) {
                addToast(`已经在${dupIdx + 1}号位选择了${char.name}`, 'error')
                return
            }
        }
        localTeam[pickerSlot].character = char?.name ?? null
        if (char && localTeam[pickerSlot].weapon) {
            const wp = weaponMap.get(localTeam[pickerSlot].weapon!)
            if (wp && wp.weaponType !== char.weaponType) {
                localTeam[pickerSlot].weapon = null
                addToast('武器类型与角色不匹配，已清空武器', 'info')
            }
        }
        if (!char) {
            localTeam[pickerSlot].weapon = null
            localTeam[pickerSlot].echoes[0] = { name: null, cost: 0 }
            localTeam[pickerSlot].triggerSets = []
        }
        closePicker()
        onupdate(localTeam)

        if (char && !localTeam[slot].weapon) {
            autoRecommending[slot] = true
            const controller = new AbortController()
            autoRecommendAbort = controller
            try {
                const weapons = await getRecommendedWeapons(char.name)
                if (!controller.signal.aborted) {
                    const recommended = weapons[0]
                    if (recommended && weaponMap.get(recommended)?.weaponType === char.weaponType) {
                        localTeam[slot].weapon = recommended
                        addToast(`已自动为 ${char.name} 推荐 ${recommended}。`, 'success')
                        onupdate(localTeam)
                    }
                }
            } catch (e) {
                if (e instanceof DOMException && e.name === 'AbortError') return
            } finally {
                if (autoRecommendAbort === controller) autoRecommendAbort = null
                autoRecommending[slot] = false
            }
        }
    }

    function handleSelectWeapon(item: unknown) {
        if (pickerSlot === null) return
        localTeam[pickerSlot].weapon = (item as Weapon | null)?.name ?? null
        closePicker()
        onupdate(localTeam)
    }

    function handleSelectEcho(item: unknown) {
        if (pickerSlot === null) return
        const echo = item as Echo | null
        const slot = localTeam[pickerSlot]
        slot.echoes[0] = echo ? { name: echo.name, cost: echo.cost } : { name: null, cost: 0 }
        if (!echo) {
            slot.triggerSets = []
        } else if (getEffectiveTotal(slot.triggerSets) === 5) {
            // 该声骸可属于任何套装
            if (echo.name !== HECATE_ECHO) {
                const setNames = new Set(slot.triggerSets.map((s) => s.name))
                const echoData = echoMap.get(echo.name)
                if (echoData && !echoData.sets.some((sn) => setNames.has(sn))) {
                    slot.triggerSets = []
                    addToast('当前声骸不属于已选套装组合，已清空触发套装', 'info')
                }
            }
        }
        closePicker()
        onupdate(localTeam)
    }

    function handleConfirmSets(sets: SelectedSet[]) {
        if (pickerSlot !== null) {
            localTeam[pickerSlot].triggerSets = sets

            if (getEffectiveTotal(sets) === 5) {
                const slot = localTeam[pickerSlot]
                // 该声骸可属于任何套装
                if (slot.echoes[0].name !== HECATE_ECHO) {
                    const echoData = slot.echoes[0].name ? echoMap.get(slot.echoes[0].name) : null
                    if (echoData) {
                        const setNames = new Set(sets.map((s) => s.name))
                        if (!echoData.sets.some((sn) => setNames.has(sn))) {
                            slot.echoes[0] = { name: null, cost: 0 }
                            addToast('已选套装组合与首位声骸不匹配，已清空声骸', 'info')
                        }
                    }
                }
            }
        }
        closePicker()
        onupdate(localTeam)
    }

    function getEffectiveTotal(sets: SelectedSet[]): number {
        return totalPiecesOf(sets)
    }

    let filteredWeapons = $derived.by(() => {
        if (pickerSlot === null) return []
        const slot = localTeam[pickerSlot]
        const charData = characterMap.get(slot.character ?? '')
        if (!charData) return weapons
        return weapons.filter((w) => w.weaponType === charData.weaponType)
    })

    let charPickerOpen = $derived(pickerSlot !== null && pickerType === 'character')
    let weaponPickerOpen = $derived(pickerSlot !== null && pickerType === 'weapon')
    let echoPickerOpen = $derived(pickerSlot !== null && pickerType === 'echo')
    let setPickerOpen = $derived(pickerSlot !== null && pickerType === 'sets')

    let pinnedSetNames = $derived.by(() => {
        if (pickerSlot === null) return []
        const slot = localTeam[pickerSlot]
        const echoData = echoMap.get(slot.echoes[0].name ?? '')
        return echoData?.sets ?? []
    })

    let activeSlot = $derived(pickerSlot !== null ? localTeam[pickerSlot] : null)

    let currentCharName = $derived(pickerSlot !== null ? (localTeam[pickerSlot].character ?? undefined) : undefined)
    let currentWeaponName = $derived(pickerSlot !== null ? (localTeam[pickerSlot].weapon ?? undefined) : undefined)
    let currentEchoName = $derived(
        pickerSlot !== null ? (localTeam[pickerSlot].echoes[0].name ?? undefined) : undefined
    )
</script>

<div
    bind:this={shellEl}
    data-sf="content"
    class={mergeClass(['flex h-full min-h-0 flex-col p-4 sm:p-6', className])}
    style={styleProp}
>
    {#if wide}
        <div class="grid min-h-0 flex-1 grid-cols-3 gap-4">
            {#each localTeam as slot, i (i)}
                {@const charData = characterMap.get(slot.character ?? '')}
                <TeamCardWide
                    {slot}
                    index={i}
                    {charData}
                    weaponData={weaponMap.get(slot.weapon ?? '')}
                    {portraits}
                    {characterIcons}
                    {weaponIcons}
                    {echoIcons}
                    {echoSetIcons}
                    {elementIcons}
                    {weaponTypeIcons}
                    {locked}
                    autoRecommending={autoRecommending[i]}
                    onPickCharacter={(idx) => openPicker(idx, 'character')}
                    onPickWeapon={(idx) => openPicker(idx, 'weapon')}
                    onPickEcho={(idx) => openPicker(idx, 'echo')}
                    onPickSets={(idx) => openPicker(idx, 'sets')}
                    onReset={resetSlot}
                />
            {/each}
        </div>
    {:else}
        <div class="grid min-h-0 flex-1 grid-rows-[repeat(3,minmax(12rem,1fr))] gap-2 overflow-y-auto">
            {#each localTeam as slot, i (i)}
                {@const charData = characterMap.get(slot.character ?? '')}
                <TeamCardStack
                    {slot}
                    index={i}
                    {charData}
                    weaponData={weaponMap.get(slot.weapon ?? '')}
                    {portraits}
                    {characterIcons}
                    {weaponIcons}
                    {echoIcons}
                    {echoSetIcons}
                    {elementIcons}
                    {weaponTypeIcons}
                    {locked}
                    autoRecommending={autoRecommending[i]}
                    onPickCharacter={(idx) => openPicker(idx, 'character')}
                    onPickWeapon={(idx) => openPicker(idx, 'weapon')}
                    onPickEcho={(idx) => openPicker(idx, 'echo')}
                    onPickSets={(idx) => openPicker(idx, 'sets')}
                    onReset={resetSlot}
                />
            {/each}
        </div>
    {/if}
</div>

<CharacterPicker
    open={charPickerOpen}
    onclose={closePicker}
    onselect={handleSelectCharacter}
    {characters}
    icons={characterIcons}
    {elementIcons}
    currentName={currentCharName}
/>

<WeaponPicker
    open={weaponPickerOpen}
    onclose={closePicker}
    onselect={handleSelectWeapon}
    weapons={filteredWeapons}
    icons={weaponIcons}
    currentName={currentWeaponName}
/>

<EchoPicker
    open={echoPickerOpen}
    onclose={closePicker}
    onselect={handleSelectEcho}
    {echoes}
    icons={echoIcons}
    currentName={currentEchoName}
/>

{#if activeSlot}
    <SetPicker
        open={setPickerOpen}
        onclose={closePicker}
        onconfirm={handleConfirmSets}
        {echoSets}
        pinnedSets={pinnedSetNames}
        initialSets={activeSlot.triggerSets}
        icons={echoSetIcons}
    />
{/if}
