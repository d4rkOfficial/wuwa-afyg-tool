import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import type { ResultEntry } from '$lib/calc/result.types'
import {
    applyEntryModes,
    defaultCritModeOf,
    effectiveNoCritIds,
    isCharacterExecutionOrResponse,
    isEffectDamageEntry,
    resolveEntryMode
} from '$lib/result/entry-mode'

const entryOf = (overrides: Partial<ResultEntry>): ResultEntry =>
    ({
        id: 'e',
        character: '甲',
        hitName: '伤害',
        skillType: '共鸣技能',
        displayName: '伤害',
        element: '热熔',
        ratioNum: 100,
        hits: 1,
        sourceTimelineBlockId: 'b1',
        formula: 'direct',
        baseUnit: '攻击',
        damageTypes: ['热熔伤害'],
        expectedPerHit: 100,
        totalDamage: 100,
        totalDamageRaw: 100,
        nonCritPerHit: 60,
        critPerHit: 140,
        canCrit: true,
        ...overrides
    }) as ResultEntry

test('效应伤害默认仍为期望', () => {
    const pure = entryOf({
        id: 'effect',
        character: undefined as unknown as string,
        formula: 'effect',
        skillType: '效应结算',
        baseUnit: '效应系数',
        damageTypes: ['效应伤害']
    })
    const typed = entryOf({ id: 'typed', formula: 'direct', baseUnit: '攻击', damageTypes: ['效应伤害'] })
    assert.equal(isEffectDamageEntry(pure), true)
    assert.equal(isEffectDamageEntry(typed), true)
    assert.equal(defaultCritModeOf(pure), 'expected')
    assert.equal(defaultCritModeOf(typed), 'expected')
})

test('角色处决 / 响应不再自动默认不暴击', () => {
    const response = entryOf({
        id: 'response',
        character: '甲',
        formula: 'tuneBreak',
        baseUnit: '偏谐系数',
        skillType: '偏谐响应',
        damageTypes: ['处决']
    })
    const execution = entryOf({
        id: 'exec',
        character: '甲',
        formula: 'tuneBreak',
        baseUnit: '偏谐系数',
        skillType: '谐度破坏',
        damageTypes: ['处决']
    })
    const noCharacter = entryOf({ id: 'nochar', character: '', formula: 'tuneBreak', baseUnit: '偏谐系数' })
    const direct = entryOf({ id: 'direct', formula: 'direct', baseUnit: '攻击', damageTypes: ['热熔伤害'] })
    assert.equal(isCharacterExecutionOrResponse(response), true)
    assert.equal(isCharacterExecutionOrResponse(execution), true)
    assert.equal(defaultCritModeOf(response), 'expected')
    assert.equal(defaultCritModeOf(execution), 'expected')
    assert.equal(isCharacterExecutionOrResponse(noCharacter), false)
    assert.equal(defaultCritModeOf(noCharacter), 'expected')
    assert.equal(defaultCritModeOf(direct), 'expected')
})

test('显式不暴 / 凹暴 / 未命中 / 期望覆盖生效，默认期望', () => {
    const effect = entryOf({
        id: 'eff',
        formula: 'effect',
        skillType: '效应结算',
        baseUnit: '效应系数',
        damageTypes: ['效应伤害']
    })
    const direct = entryOf({ id: 'direct' })
    const defaults = applyEntryModes([effect, direct], {})
    assert.equal(defaults[0].expectedPerHit, 100)
    assert.equal(defaults[0].totalDamage, 100)
    assert.equal(defaults[0].totalDamageRaw, 100)
    assert.equal(defaults[1].expectedPerHit, 100)
    assert.equal(defaults[1].totalDamage, 100)

    const explicitNoCrit = applyEntryModes([effect], { noCritEntryIds: ['eff'] })
    assert.equal(explicitNoCrit[0].expectedPerHit, 60)
    assert.equal(explicitNoCrit[0].totalDamage, 60)

    const overridden = applyEntryModes([effect, direct], {
        expectEntryIds: ['eff'],
        noCritEntryIds: ['eff'],
        rigCritEntryIds: ['direct']
    })
    assert.equal(overridden[0].expectedPerHit, 100)
    assert.equal(overridden[0].totalDamage, 100)
    assert.equal(overridden[1].totalDamage, 140)

    assert.equal(resolveEntryMode(effect, {}), 'expected')
    assert.equal(resolveEntryMode(effect, { noCritEntryIds: ['eff'] }), 'noCrit')
    assert.equal(resolveEntryMode(effect, { expectEntryIds: ['eff'], noCritEntryIds: ['eff'] }), 'expected')
    assert.equal(resolveEntryMode(effect, { rigCritEntryIds: ['eff'] }), 'rig')
    assert.equal(resolveEntryMode(effect, { missEntryIds: ['eff'] }), 'miss')
    assert.deepEqual(effectiveNoCritIds([effect, direct], { expectEntryIds: ['eff'], noCritEntryIds: ['direct'] }), [
        'direct'
    ])
})

test('结果页所有伤害都使用同一组期望、凹暴、不暴、未命中按钮', () => {
    const source = readFileSync('src/lib/components/page/home/result/result.svelte', 'utf8')
    assert.match(source, /\{@render entryModeButtons\(entry\)\}/)
    const snippet = source.slice(source.indexOf('{#snippet entryModeButtons'))
    assert.match(snippet, /期望/)
    assert.match(snippet, /凹暴/)
    assert.match(snippet, /不暴/)
    assert.match(snippet, /未命中/)
    assert.match(snippet, /setEntryMode\(entry\.id, 'expect'\)/)
    assert.match(snippet, /setEntryMode\(entry\.id, 'crit'\)/)
    assert.match(source, /effectiveNoCritEntryIds/)
    assert.match(source, /expectEntryIds \?\? \[\]/)
    assert.match(source, /expectEntryIds: expect/)
    assert.equal((source.match(/\{@render entryModeButtons\(entry\)\}/g) ?? []).length, 1)
    assert.equal(
        (source.match(/class="glass inline-flex shrink-0 items-center gap-1 self-start rounded-full p-1"/g) ?? [])
            .length,
        1
    )
})
