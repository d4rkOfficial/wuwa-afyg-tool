export interface RefLine {
    id: string
    name: string
    pos: number
}

export interface OpBlock {
    id: string
    trackIndex: number
    pos: number
    key: string
    desc: string
    intro: boolean
    switchback: boolean
}

export interface SkillHit {
    hitName: string
    skillType: string
    ratio: string
    element: string
    character: string
    hits?: number
    /** @desc 该倍率的伤害类型（排轴阶段由工坊 info 或自定义直伤写入） */
    damageTypes?: string[]
}

export interface SkillPickerGroup {
    type: string
    hits: { name: string; ratio: string; element: string; damageTypes?: string[] }[]
}

export interface NonDirectEntry {
    name: string
    category: '处决' | '响应' | '效应'
    layers: number
    hits?: number
    responders?: string[]
}

export interface DamageBlock {
    id: string
    trackIndex: number
    sourceType: 'op' | 'ref'
    sourceId: string
    skillHits: SkillHit[]
    nonDirectEntries: NonDirectEntry[]
}

export interface CustomHitPart {
    kind: 'flat' | 'pct'
    value: number
    /** @desc 百分比成分的单位（攻击% / 生命% / 防御% / …）；固定值忽略 */
    unit?: string
}

export interface CustomHit {
    id: string
    name: string
    flatValue: number
    pctValue: number
    pctUnit: string
    /** @desc 复合倍率成分；存在时优先于 flatValue/pctValue */
    parts?: CustomHitPart[]
    element: string
    /** @desc 自定义倍率的伤害类型（至少 1 个，排轴时必选） */
    damageTypes: string[]
    /** @desc 段数（从多段倍率取段时写入；绑定到操作块时作为默认 ×N） */
    hits?: number
}

export interface TimelineData {
    refLines: RefLine[]
    opBlocks: OpBlock[]
    damageBlocks: DamageBlock[]
}
