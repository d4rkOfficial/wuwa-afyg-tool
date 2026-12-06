// 一致性检查：组件里用到的 data-sf / data-sf-under 值，必须能在 layout.css 找到规则，
// 且属于静态表面角色。表面不再有用户配置，故不再校验预设 JSON 与 AI 文案。
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, extname } from 'node:path'

const walk = (dir) => {
    const out = []
    for (const name of readdirSync(dir)) {
        const p = join(dir, name)
        if (statSync(p).isDirectory()) out.push(...walk(p))
        else if (extname(p) === '.svelte') out.push(p)
    }
    return out
}

const typesSrc = readFileSync('src/lib/theme/types.ts', 'utf8')
const keys = new Set(
    (typesSrc.match(/export const SURFACE_KEYS[^=]*=\s*\[([^\]]+)\]/)?.[1] ?? '')
        .split(',')
        .map((s) => s.trim().replace(/'/g, ''))
        .filter(Boolean)
)
const css = readFileSync('src/routes/layout.css', 'utf8')

const collect = (re) => {
    const map = new Map()
    for (const file of walk('src')) {
        const src = readFileSync(file, 'utf8')
        for (const m of src.matchAll(re)) {
            const list = map.get(m[1]) ?? []
            list.push(file)
            map.set(m[1], list)
        }
    }
    return map
}

const used = collect(/data-sf="([^"{}]+)"/g)
const usedUnder = collect(/data-sf-under="([^"{}]+)"/g)

let bad = 0
const checkUsed = (map, attr) => {
    for (const [k, files] of map) {
        const inKeys = keys.has(k)
        const inCss = new RegExp(`\\[${attr}='${k}'\\]`).test(css)
        if (!inKeys || !inCss) {
            bad++
            console.log(`  ✗ ${attr}="${k}"  角色=${inKeys} css规则=${inCss}  (${files.length} 处)`)
        }
    }
}

console.log(`静态表面角色：${[...keys].join(' / ')}`)
console.log(`组件中出现的 data-sf 值：${[...used.keys()].join(' / ') || '(无)'}`)
console.log(`组件中出现的 data-sf-under 值：${[...usedUnder.keys()].join(' / ') || '(无)'}`)
checkUsed(used, 'data-sf')
checkUsed(usedUnder, 'data-sf-under')

console.log(bad === 0 ? '[check-surfaces] OK' : `[check-surfaces] ${bad} 处不一致`)
process.exit(bad === 0 ? 0 : 1)
