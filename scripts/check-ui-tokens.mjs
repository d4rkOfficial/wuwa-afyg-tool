// UI 硬约束：不允许直角卡片与过小字号。
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, extname } from 'node:path'

const ROOT = 'src'
const EXT = new Set(['.svelte', '.ts', '.css'])
const walk = (dir) => {
    const out = []
    for (const name of readdirSync(dir)) {
        const p = join(dir, name)
        if (statSync(p).isDirectory()) out.push(...walk(p))
        else if (EXT.has(extname(p))) out.push(p.replace(/\\/g, '/'))
    }
    return out
}

const RULES = [
    { name: 'rounded-none', re: /rounded-none/g },
    { name: 'tiny text', re: /text-\[(?:9|10|11|12)px\]/g }
]

let bad = 0
for (const file of walk(ROOT)) {
    const src = readFileSync(file, 'utf8')
    for (const rule of RULES) {
        rule.re.lastIndex = 0
        if (rule.re.test(src)) {
            bad++
            console.log(`  ✗ ${file}: ${rule.name}`)
        }
    }
}
if (bad === 0) console.log('[check-ui-tokens] OK：无直角、无过小字号')
else console.log(`[check-ui-tokens] ${bad} 处违规`)
process.exit(bad === 0 ? 0 : 1)
