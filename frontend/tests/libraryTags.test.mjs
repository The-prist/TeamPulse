import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  addTags, applyTagDelta, distinctTags, draftTags, matchesTags, normalizeTag, queryTags,
  tagChanges, tagDelta, tagIndex, tagIntent
} from '../src/utils/libraryTags.js'
import { librarySnapshot, requireSameFiles } from '../src/utils/librarySnapshot.js'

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
