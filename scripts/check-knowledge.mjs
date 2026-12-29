// 知识层纯度闸门：`src/knowledge/**` 不依赖 UI、store、路由、网络和 Node 文件 API。
// core 只允许引用 `$coconut-core` 与同目录相对模块，保证 coconut-config 可单独打包。
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = 'src/knowledge'
const CORE_DIR = 'src/knowledge/core'
const files = []
const collect = (dir) => {
    for (const name of readdirSync(dir)) {
        const p = join(dir, name)
        if (statSync(p).isDirectory()) collect(p)
        else if (name.endsWith('.ts')) files.push(p.replace(/\\/g, '/'))
    }
}
collect(ROOT)
files.sort()

const forbidden = [
    { test: (p) => p.startsWith('$app/'), reason: '依赖 SvelteKit 运行时' },
    { test: (p) => p.startsWith('$lib/') || p === '$lib', reason: '知识层不得依赖 UI、store 或工具函数' },
    { test: (p) => p.startsWith('$src/') || p === '$src', reason: '知识层不得依赖路由层' },
    { test: (p) => p.startsWith('svelte'), reason: '知识层不得依赖 Svelte' },
    { test: (p) => p.startsWith('node:'), reason: '知识层不得依赖 Node 内置模块' },
    { test: (p) => p === 'fs' || p === 'path' || p === 'http' || p === 'https', reason: '知识层不得访问文件或网络' }
]

const specifiersOf = (source) => {
    const out = []
    const re = /(?:from|import)\s*\(?\s*'([^']+)'/g
    let m
    while ((m = re.exec(source))) out.push(m[1])
    return out
}

const violations = []
for (const file of files) {
    const source = readFileSync(file, 'utf8')
    const isCore = file.startsWith(CORE_DIR + '/')
    for (const spec of specifiersOf(source)) {
        for (const rule of forbidden) {
            if (rule.test(spec)) violations.push(`${file} → ${spec}：${rule.reason}`)
        }
        if (isCore) {
            const allowed = spec.startsWith('.') || spec === '$coconut-core' || spec.startsWith('$coconut-core/')
            if (!allowed) violations.push(`${file} → ${spec}：knowledge/core 只允许相对模块与 $coconut-core`)
        }
    }
    if (/\bMath\.random\b|\bDate\.now\b|\bnew Date\b/.test(source)) {
        violations.push(`${file}：知识层出现非确定性调用（Math.random、Date.now、new Date）`)
    }
}

if (violations.length > 0) {
    console.log('── 知识层边界违规')
    for (const line of violations) console.log('   ✗ ' + line)
    console.log(`[check-knowledge] ${violations.length} 处问题`)
    process.exit(1)
}
console.log(`[check-knowledge] OK：${files.length} 个知识文件无 UI、store、路由、网络依赖`)
