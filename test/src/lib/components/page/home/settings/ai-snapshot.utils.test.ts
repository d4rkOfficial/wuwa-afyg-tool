// 设置页快照弹窗：检索词、关键词高亮分段与相关性排序纯逻辑
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
    buildNoteSnapshot,
    buildScriptSnapshot,
    formatSnapshotValue,
    parseSearchTerms,
    scoreSnapshotEntry,
    sortSnapshotEntries,
    splitHighlightSegments,
    type SnapshotEntry
} from '$lib/components/page/home/settings/ai-snapshot.utils'

const entry = (id: string, title: string, text: string): SnapshotEntry => ({
    id,
    title,
    text,
    updatedAt: 1
})

test('parseSearchTerms：按空白切分、去空、忽略大小写去重，保留首次写法', () => {
    assert.deepEqual(parseSearchTerms('  Alpha  beta ALPHA  '), ['Alpha', 'beta'])
    assert.deepEqual(parseSearchTerms(''), [])
    assert.deepEqual(parseSearchTerms('   '), [])
})

test('splitHighlightSegments：多处命中、多词与大小写不敏感，输入文本原样还原', () => {
    const text = 'const Foo = barFoo; return foo'
    const segments = splitHighlightSegments(text, ['foo', 'bar'])
    assert.equal(segments.map((s) => s.text).join(''), text)
    assert.deepEqual(
        segments.filter((s) => s.match).map((s) => s.text),
        ['Foo', 'barFoo', 'foo']
    )
    assert.deepEqual(splitHighlightSegments('abc', []), [{ text: 'abc', match: false }])
    assert.deepEqual(splitHighlightSegments('', ['a']), [])
})

test('scoreSnapshotEntry / sortSnapshotEntries：标题命中权重高于正文，按相关性降序且过滤不匹配项', () => {
    const entries = [
        entry('a', 'other', 'alpha only in text'),
        entry('b', 'alpha-key', 'value without term'),
        entry('c', 'alpha-alpha', 'alpha alpha'),
        entry('d', 'nothing', 'nope')
    ]
    assert.equal(scoreSnapshotEntry(entries[3], ['alpha']), 0)
    const sorted = sortSnapshotEntries(entries, ['alpha'])
    assert.deepEqual(
        sorted.map((e) => e.id),
        ['c', 'b', 'a']
    )
    assert.deepEqual(
        sortSnapshotEntries(entries, []).map((e) => e.id),
        ['a', 'b', 'c', 'd']
    )
})

test('多检索词命中更多不同词与完整短语时排序更靠前', () => {
    const entries = [
        entry('one', 'bind', 'bind buff one'),
        entry('two', 'entry', 'bind_buff bind buff'),
        entry('three', 'bind_buff', 'bind buff')
    ]
    const sorted = sortSnapshotEntries(entries, ['bind_buff', 'buff'])
    assert.equal(sorted[0].id, 'three')
})

test('formatSnapshotValue / buildNoteSnapshot / buildScriptSnapshot：KV 格式与按名称排序', () => {
    assert.equal(formatSnapshotValue('hello'), 'hello')
    assert.equal(formatSnapshotValue(42), '42')
    assert.equal(formatSnapshotValue({ a: 1 }), '{\n  "a": 1\n}')
    assert.equal(formatSnapshotValue(undefined), 'null')
    const notes = buildNoteSnapshot({
        b: { key: 'b', value: { x: 1 }, updatedAt: 2 },
        a: { key: 'a', value: 'text', updatedAt: 1 }
    })
    assert.deepEqual(
        notes.map((n) => n.id),
        ['a', 'b']
    )
    assert.equal(notes[1].text.includes('"x"'), true)
    const scripts = buildScriptSnapshot({
        z: { name: 'z', code: 'return 1', updatedAt: 1 },
        a: { name: 'a', code: 'return 2', updatedAt: 2 }
    })
    assert.deepEqual(
        scripts.map((s) => s.id),
        ['a', 'z']
    )
})
