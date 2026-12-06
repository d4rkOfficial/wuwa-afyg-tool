// 颜色常量闸门：UI 颜色必须由主题 token 计算。
// 唯一允许写颜色字面量的位置是 src/lib/theme/palette.ts。
// 扫描前去掉注释，避免把说明文字里的色值当成代码。
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, extname } from 'node:path'

const ROOT = 'src'
const ALLOW = new Set(['src/lib/theme/palette.ts'])
const SKIP = new Set()
const EXT = new Set(['.svelte', '.ts', '.css', '.html'])

const walk = (dir) => {
    const out = []
    for (const name of readdirSync(dir)) {
        const p = join(dir, name)
        if (statSync(p).isDirectory()) out.push(...walk(p))
        else if (EXT.has(extname(p))) out.push(p.replace(/\\/g, '/'))
    }
    return out
}

const stripComments = (src) =>
    src
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/<!--[\s\S]*?-->/g, '')
        .replace(/(^|[^:])\/\/.*$/gm, '$1')

const HEX = /#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/g
const FUNC = /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\s*\((?!\s*from\b)/g

let bad = 0
for (const file of walk(ROOT)) {
    if (ALLOW.has(file) || SKIP.has(file)) continue
    const lines = stripComments(readFileSync(file, 'utf8')).split('\n')
    lines.forEach((line, index) => {
        for (const re of [HEX, FUNC]) {
            re.lastIndex = 0
            if (re.test(line)) {
                bad++
                console.log(`  ✗ ${file}:${index + 1}  ${line.trim().slice(0, 120)}`)
                break
            }
        }
    })
}

if (bad === 0) console.log('[check-theme-colors] OK：UI 颜色全部来自主题 token')
else console.log(`[check-theme-colors] ${bad} 处颜色字面量`)
process.exit(bad === 0 ? 0 : 1)
