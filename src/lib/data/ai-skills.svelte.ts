import { browser } from '$app/environment'
import { dbGet, dbSet } from './db'
import {
    BUILTIN_SKILLS,
    activeSkillsOf,
    coerceSkillMode,
    enabledSkillBodyOf,
    enabledSkillsOf,
    mergeBuiltinSkills,
    normalizeSkill,
    passiveSkillsOf,
    renderActiveSkillListing,
    renderPassiveSkillsPrompt,
    SKILL_IDS,
    type AiSkill,
    type SkillMode
} from '$lib/ai/skills'

export { BUILTIN_SKILLS, renderActiveSkillListing, renderPassiveSkillsPrompt, SKILL_IDS }
export type { AiSkill, SkillMode }

const SKILLS_KEY = 'ai-skills'

let _skills = $state<AiSkill[]>(mergeBuiltinSkills([]))
let _loaded = false

export function getSkills(): AiSkill[] {
    return _skills
}

export function getEnabledSkills(): AiSkill[] {
    return enabledSkillsOf(_skills)
}

export function getActiveSkills(): AiSkill[] {
    return activeSkillsOf(_skills)
}

export function getPassiveSkills(): AiSkill[] {
    return passiveSkillsOf(_skills)
}

export function findSkillByName(name: string): AiSkill | undefined {
    const target = name.trim().toLowerCase()
    return _skills.find((s) => s.name.toLowerCase() === target)
}

export function getEnabledSkillBody(id: string): string {
    return enabledSkillBodyOf(_skills, id)
}

export async function loadSkills(): Promise<void> {
    if (!browser || _loaded) return
    const stored = await dbGet<AiSkill[]>(SKILLS_KEY)
    const saved = Array.isArray(stored?.data) ? stored.data.filter((s) => s && typeof s.name === 'string') : []
    _skills = mergeBuiltinSkills(saved)
    _loaded = true
}

async function persist(): Promise<void> {
    if (!browser) return
    await dbSet(SKILLS_KEY, JSON.parse(JSON.stringify(_skills)))
}

export async function addSkill(input: {
    name: string
    description: string
    body: string
    mode?: SkillMode
    enabled?: boolean
}): Promise<AiSkill | null> {
    const name = input.name.trim()
    if (!name) return null
    if (_skills.some((s) => s.name.toLowerCase() === name.toLowerCase())) return null
    const skill: AiSkill = {
        id: `skill-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name,
        description: input.description.trim(),
        body: input.body,
        enabled: input.enabled !== false,
        mode: coerceSkillMode(input.mode)
    }
    _skills = [..._skills, skill]
    await persist()
    return skill
}

export async function updateSkill(id: string, patch: Partial<Omit<AiSkill, 'id' | 'builtin'>>): Promise<boolean> {
    const target = _skills.find((s) => s.id === id)
    if (!target) return false
    const nextPatch = { ...patch }
    if (nextPatch.name !== undefined) {
        const name = nextPatch.name.trim()
        if (!name) return false
        if (_skills.some((s) => s.id !== id && s.name.toLowerCase() === name.toLowerCase())) return false
        nextPatch.name = name
    }
    if (target.builtin && nextPatch.body !== undefined && !nextPatch.body.trim()) {
        const builtin = BUILTIN_SKILLS.find((s) => s.id === id)
        if (builtin) nextPatch.body = builtin.body
    }
    _skills = _skills.map((s) =>
        s.id === id
            ? {
                  ...s,
                  ...nextPatch,
                  name: nextPatch.name ?? s.name,
                  mode: nextPatch.mode === undefined ? s.mode : coerceSkillMode(nextPatch.mode)
              }
            : s
    )
    await persist()
    return true
}

export async function deleteSkill(id: string): Promise<boolean> {
    const target = _skills.find((s) => s.id === id)
    if (!target || target.builtin) return false
    _skills = _skills.filter((s) => s.id !== id)
    await persist()
    return true
}

export async function toggleSkillEnabled(id: string): Promise<void> {
    _skills = _skills.map((s) => (s.id === id ? { ...s, enabled: !s.enabled } : s))
    await persist()
}

export async function importSkills(list: Partial<AiSkill>[]): Promise<number> {
    const fresh: AiSkill[] = []
    for (const item of list) {
        const name = String(item?.name ?? '').trim()
        if (!name) continue
        if (_skills.some((s) => s.name.toLowerCase() === name.toLowerCase())) continue
        fresh.push({
            ...normalizeSkill({ ...item, name }),
            id: `skill-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
        })
    }
    if (fresh.length === 0) return 0
    _skills = [..._skills, ...fresh]
    await persist()
    return fresh.length
}
