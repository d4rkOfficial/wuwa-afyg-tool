/** @desc 旧作用 id → 现作用 id 别名表（历史工程、工坊 Buff 集、分享数据里的旧 id 在归一化时重映射） */
export const LEGACY_ZONE_IDS: Record<string, string> = {
    customFinalDmg: 'specialFinal1',
    customFinalDmgMul: 'specialFinal2'
}

/** @desc 把历史作用 id 归一化为当前 id（已是当前 id 或无法识别的 id 原样返回） */
export const resolveZoneId = (id: string): string => LEGACY_ZONE_IDS[id] ?? id
