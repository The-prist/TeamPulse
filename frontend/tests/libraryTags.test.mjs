import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  addTags, applyTagDelta, batchTagOperation, confirmedTagMatches, currentLibraryMatch, distinctTags, draftTags, matchesTags, normalizeTag, queryTags,
  tagChanges, tagDelta, tagIndex, tagIntent
} from '../src/utils/libraryTags.js'
import { generationScope, graphFileLabels, librarySnapshot, requireSameFiles } from '../src/utils/librarySnapshot.js'

test('tag validation follows multipart and full replacement limits', () => {
  assert.deepEqual(addTags(['AI'], [' #ＡＩ ', 'ai', '测试 A', '<x>', '🌏'.repeat(24)]),
    ['AI', '测试 A', '<x>', '🌏'.repeat(24)])
  assert.deepEqual(distinctTags(['ß', 'SS', 'ẞ', 'İ', 'i', 'I', 'ı', 'ς', 'Σ']), ['ß', 'SS', 'İ', 'ς'])
  for (const value of ['a,b', 'a，b', '#', 'a#b', 'a；b', 'a、b', 'a|b', 'a\n', '\tb', 'x\u2028', '\ud800', '🌏'.repeat(25)]) {
    assert.throws(() => normalizeTag(value), value)
  }
  assert.throws(() => addTags([], Array.from({ length: 13 }, (_, i) => String(i))), /12/)
})

test('explicit assistant tags keep whole names, multiple filters and ordinary C# text', () => {
  for (const [message, tags] of [
    ['查找文件 #星桥', ['星桥']], ['查找文件#星桥', ['星桥']], ['#A #B #C', ['A', 'B', 'C']],
    ['总结 #星桥 #待复核 的资料', ['星桥', '待复核']], ['总结#星桥的资料', ['星桥']],
    ['生成 #星桥 的结课报告', ['星桥']], ['请总结「#测试 A」的资料', ['测试 A']],
    ['查找文件 #测试 A', ['测试 A']], ['总结 ＃ＡＩ 的资料', ['AI']], ['C# 入门', []]
  ]) {
    const parsed = tagIntent(message)
    assert.deepEqual(parsed.tags, tags, message)
    if (tags.length) assert.doesNotMatch(parsed.query, /#/)
  }
  for (const text of ['总结 #', '查找文件 ##', '查找文件 #A#B']) assert.throws(() => tagIntent(text))
})

test('only confirmed tags can narrow a scope, including multi-word and duplicate labels', () => {
  const file = { id: 'f', tags: ['AI', '测试 A', 'ai'] }
  const files = [file, { id: 'b', name: '#AI', tags: [] }, { id: 'd', kind: 'folder', tags: ['AI'] }]
  assert.deepEqual(tagIndex(files).map(item => [item.tag, [...item.ids]]), [['AI', ['f']], ['测试 A', ['f']]])
  assert.deepEqual(files.filter(f => matchesTags(f, queryTags('＃ＡＩ #测试 A'))), [file])
  assert.equal(matchesTags(file, queryTags('#测试')), false)
  assert.deepEqual(queryTags('C#'), [])
  assert.throws(() => queryTags('#'))
})

test('free-form questions preserve tag boundaries and never fall back to a shorter saved tag', () => {
  const known = ['星桥', '联调会', '测试', '测试 A']
  for (const q of ['#星桥 #联调会 会议地点在哪里？', '会议地点在哪里？ #星桥 #联调会']) {
    assert.deepEqual(tagIntent(q, known), { tags: ['星桥', '联调会'], query: '会议地点在哪里?' })
  }
  assert.deepEqual(tagIntent('#测试 A 会议地点在哪里？', known), { tags: ['测试 A'], query: '会议地点在哪里?' })
  assert.deepEqual(tagIntent('总结 #星桥 #联调会 的资料', known), { tags: ['星桥', '联调会'], query: '总结这些资料' })
  assert.deepEqual(tagIntent('查找文件 #测试 B', known).tags, ['测试 B'])
  assert.deepEqual(tagIntent('总结 #测试 B 的资料', known).tags, ['测试 B'])
  assert.deepEqual(tagIntent('总结「#测试 的资料」', known).tags, ['测试 的资料'])
  assert.deepEqual(tagIntent('总结 #测试 的资料', ['测试 的资料']).tags, ['测试 的资料'])
})

test('pending last chip is counted before submission, validated and never silently dropped', () => {
  assert.deepEqual(draftTags(['核对'], '验收，#ＡＩ,ai'), { tags: ['核对', '验收', 'AI'], duplicate: true })
  assert.match(draftTags(['核对'], '验收,别#名').error, /井号/)
  assert.match(draftTags(Array.from({length:12}, (_, i) => String(i)), '新标签').error, /12/)
})

test('quoted labels preserve punctuation even with a shorter valid tag in scope', () => {
  const files = [{ id:'wrong', tags:['A(B'] }, { id:'right', tags:['A(B)'] }, { id:'both', tags:['A(B)', '版本? 2!'] }]
  const known = files.flatMap(f => f.tags)
  for (const q of ['总结「#A(B)」的资料', '总结“#A(B)”的资料', '总结"#A(B)"的资料']) {
    const { tags, query } = tagIntent(q, known)
    assert.deepEqual(tags, ['A(B)'])
    assert.equal(query, '总结这些资料')
    assert.deepEqual(files.filter(f => matchesTags(f, tags)).map(f=>f.id), ['right','both'])
  }
  const pair = tagIntent('总结「#A(B)」和“#版本? 2!”的资料', known)
  assert.deepEqual(files.filter(f => matchesTags(f, pair.tags)), [files[2]])
  assert.deepEqual(tagIntent('总结「#A(B) 不存在?」的资料', known).tags, ['A(B) 不存在?'])
  for (const invalid of ['总结「#A(B)', '总结「##A」', '总结“#a,b”']) assert.throws(() => tagIntent(invalid, known))
})

test('free-form parentheses wrap tag filters while quoted and direct labels stay literal', () => {
  const files = [
    { id: 'plain', tags: ['星桥', '项目'] },
    { id: 'literal', tags: ['星桥)', '项目)'] },
    { id: 'balanced', tags: ['A(B)', '星桥'] },
    { id: 'extra', tags: ['A(B))', 'A(B'] }
  ]
  const known = files.flatMap(f => f.tags)
  for (const [text, tags, ids, query = '总结这些资料'] of [
    ['总结（#星桥）的资料', ['星桥'], ['plain', 'balanced']],
    ['总结（ #星桥 ） 的资料', ['星桥'], ['plain', 'balanced']],
    ['总结（#A(B)）的资料', ['A(B)'], ['balanced']],
    ['总结 #A(B) 的资料', ['A(B)'], ['balanced']],
    ['总结 ( #A(B) #星桥 ) 的资料', ['A(B)', '星桥'], ['balanced']],
    ['（#星桥 #项目）', ['星桥', '项目'], ['plain'], ''],
    ['总结 (#星桥) (#项目) 的资料', ['星桥', '项目'], ['plain']],
    ['总结（#星桥 未知）的资料', ['星桥 未知'], []],
    ['总结「#星桥)」的资料', ['星桥)'], ['literal']],
    ['总结（「#星桥)」）的资料', ['星桥)'], ['literal']],
    ['查找文件 #星桥)', ['星桥)'], ['literal'], '查找文件']
  ]) {
    const parsed = tagIntent(text, known)
    assert.deepEqual(parsed, { tags, query }, text)
    assert.deepEqual(files.filter(f => matchesTags(f, parsed.tags)).map(f => f.id), ids, text)
  }
  assert.deepEqual(tagIntent('总结（#星桥）的资料', ['星桥)']).tags, ['星桥'])
  assert.deepEqual(tagIntent('总结（#A(B)）的资料', ['A(B', 'A(B))']).tags, ['A(B)'])
  assert.throws(() => tagIntent('总结（#A(B)的资料', known), /括号/)
})

test('historical tag matches cannot select replacement contents or newer labels', () => {
  const prior = { id:'a', revision:2, tagVersion:5, tags:['甲'], hit:{ locator:'标签', excerpt:'#甲' } }
  assert.equal(currentLibraryMatch(prior, { ...prior }), true)
  assert.equal(currentLibraryMatch(prior, undefined), false)
  for (const change of [{id:'b'}, {revision:3}, {tagVersion:6}, {tags:[]}]) {
    assert.equal(currentLibraryMatch(prior, { ...prior, ...change }), false)
  }
})

test('disjoint confirmed labels never broaden the file search or a generation request', () => {
  const red = { id:'r', tags:['红卷','AI'], revision:2, tagVersion:7 }
  const blue = { id:'b', tags:['蓝卷','AI'], revision:1, tagVersion:0 }
  const files = [red, blue, { kind:'folder', tags:['红卷','蓝卷'] }]
  const selected = confirmedTagMatches(files, ['红卷','ai'])
  assert.deepEqual(selected, [{ ...red, hit:{ locator:'标签', excerpt:'#红卷 #AI' } }])
  assert.deepEqual(confirmedTagMatches(files,['蓝卷']).map(f => f.id), ['b'])
  const empty = confirmedTagMatches(files,['红卷','蓝卷'])
  assert.deepEqual(empty, [])
  assert.throws(() => generationScope(empty), /刷新/)
  const scope = generationScope(files, ['b','r'])
  red.tagVersion++
  assert.deepEqual(scope, { ids:['b','r'], expected:[
    { id:'b', revision:1, tagVersion:0 }, { id:'r', revision:2, tagVersion:7 }
  ] })
  assert.throws(() => generationScope(files, ['b','missing']), /刷新/)
  assert.throws(() => generationScope(files, ['r','r']), /刷新/)
  for (const field of [{kind:'folder'}, {revision:0}, {tagVersion:null}, {tagVersion:-1}, {tagVersion:1.1}]) {
    assert.throws(() => generationScope([{...red,...field}]), /刷新/)
  }
})

test('rechecking keeps a batch delta scoped to its original observations until a fresh operation', () => {
  const original = [{id:'a',tags:['甲']}, {id:'b',tags:['乙']}]
  const remove = batchTagOperation(original,'remove')
  const add = batchTagOperation(original,'add')
  const latest = [{id:'a',tags:['甲','新增']}, {id:'b',tags:['甲','别人的改动']}]
  assert.deepEqual(remove(latest[0], ['甲']), ['新增'])
  assert.deepEqual(remove(latest[1], ['甲']), ['甲','别人的改动'])
  assert.deepEqual(add(latest[1], ['乙']), ['甲','别人的改动'])
  // Clearing and starting again in the same mode sees the new file-specific baseline.
  const restarted = batchTagOperation(latest,'remove')
  assert.deepEqual(restarted(latest[0], ['新增']), ['甲'])
  assert.deepEqual(restarted(latest[1], ['甲']), ['别人的改动'])
  const switched = batchTagOperation(latest,'add')
  assert.deepEqual(switched(latest[1], ['乙']), ['甲','别人的改动','乙'])
  assert.deepEqual(restarted({id:'b',tags:['甲','新增','后来添加']}, ['甲','新增']), ['新增','后来添加'])
})

test('graph labels start with file names or duplicate numbers and leave evidence paths intact', () => {
  const sources = new Map([
    ['a','示例 / 交付/需求.docx'], ['b','示例 / 交付/验收.pdf'],
    ['c','示例 / 交付/附件.md'], ['d','示例 / 测试/附件.md']
  ])
  assert.deepEqual([...graphFileLabels(sources).values()], ['需求.docx', '验收.pdf', '〔3〕附件.md', '〔4〕附件.md'])
  assert.equal(sources.get('b'), '示例 / 交付/验收.pdf')
})

test('review merges user changes with remote edits and never writes read-only or unchanged files', () => {
  const before = ['原有', '移除', '别人删掉']
  const after = ['原有', '新增', '别人删掉']
  const latest = ['原有', '移除', '别人添加']
  const tags = applyTagDelta(latest, tagDelta(before, after))
  assert.deepEqual(tags, ['原有', '别人添加', '新增'])
  const file = { id: 'f', tags: latest, revision: 2, tagVersion: 4, editable: true }
  assert.deepEqual(tagChanges([{ file, tags }, { file: { ...file, editable: false }, tags }]),
    [{ id: 'f', revision: 2, tagVersion: 4, tags }])
  assert.deepEqual(tagChanges([{ file: { ...file, tags }, tags }]), [])
  assert.throws(() => tagChanges([{ file, tags: Array(13).fill('x') }]), /12/)
  const snapshot = librarySnapshot([file], ['f'])
  assert.throws(() => requireSameFiles(snapshot, [{ ...file, tagVersion: 5 }], ['f']))
  assert.throws(() => requireSameFiles(snapshot, [{ ...file, tags: [] }], ['f']))
})
