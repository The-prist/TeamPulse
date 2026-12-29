import { test } from 'node:test'
import assert from 'node:assert/strict'
import { uploadParts, uploadPlan, uploadBody, folderResolver, validLibraryName } from '../src/utils/libraryUpload.js'

function selected(name, path, content = '示例材料') {
  const file = new File([content], name)
  if (path) Object.defineProperty(file, 'webkitRelativePath', { value: path })
  return file
}

test('quick and guided uploads share the file part and send no implicit fields', async () => {
  const file = selected('例.txt', '资料/表格/例.txt')
  const basic = uploadBody(file, [], ' ')
  assert.deepEqual([...basic.keys()], ['file'])
  assert.equal(basic.get('file').name, '例.txt')
  assert.equal(await basic.get('file').text(), '示例材料')
  const tagged = uploadBody(file, ['测试 A', 'AI', '<x>'], ' 示例主分类 ')
  assert.deepEqual(tagged.getAll('tag'), ['测试 A', 'AI', '<x>'])
  assert.deepEqual(tagged.getAll('category'), ['示例主分类'])
  assert.equal(tagged.has('useModel'), false)
})

test('directory tags require an explicit choice and use only the direct parent', () => {
  const chosen = [selected('记录.md', '资料/测试 A/记录.md'), selected('计划.txt', '资料/研发/计划.txt')]
  assert.deepEqual(uploadPlan(chosen, ['共同'], false).map(row => row.tags), [['共同'], ['共同']])
  assert.deepEqual(uploadPlan(chosen, ['共同', '测试 A'], true).map(row => row.tags),
    [['共同', '测试 A'], ['共同', '测试 A', '研发']])
  const full = Array.from({ length: 12 }, (_, i) => '标签' + i)
  assert.equal(uploadPlan(chosen, full, true)[0].tagProblem, true)
  assert.match(uploadPlan(chosen, full, true)[0].problem, /12/)
  assert.equal(uploadPlan([selected('a.md', 'a,b/a.md')], [], true)[0].tagProblem, true)
  assert.equal(uploadPlan([selected('a.md')], [], true)[0].tagProblem, true)
})

test('invalid inputs are reported before directory creation; valid siblings can still upload', () => {
  const rows = uploadPlan([
    selected('空.txt', '', ''), selected('不支持.exe'), selected('记录.txt', '../记录.txt'),
    selected('bad.txt', 'C:/private/bad.txt'), { name:'大文件.md', size:8388609 }, selected('正常.txt')
  ], [], false)
  assert.match(rows[0].problem, /为空/)
  assert.match(rows[1].problem, /格式/)
  for (const row of rows.slice(2, 4)) assert.match(row.problem, /路径/)
  assert.match(rows[4].problem, /8 MB/)
  assert.equal(rows[5].problem, undefined)
  assert.deepEqual(uploadParts({ name:'边界.pdf', size:8388608 }), [])
  assert.equal(validLibraryName('测试项目', 60), true)
  for (const value of ['文件/项目', '...', 'x'.repeat(61)]) assert.equal(validLibraryName(value, 60), false)
})

test('the selected destination chain and created subfolders stay isolated per submission', async () => {
  const calls = []
  const target = [{ id:'target', name:'目标' }]
  const create = async (parent, name, expectedPath) => {
    calls.push({ parent, name, expectedPath })
    return 'created-' + calls.length
  }
  const first = folderResolver([
    { id:'known', name:'已存在', parent:'target', kind:'folder' },
    { id:'file', name:'冲突', parent:'known', kind:'pdf' }
  ], target, create)
  assert.equal(await first(['已存在', '新目录', '末级']), 'created-2')
  assert.equal(await first(['已存在', '新目录']), 'created-1')
  assert.deepEqual(calls[1].expectedPath, [...target, { id:'known', name:'已存在' }, { id:'created-1', name:'新目录' }])
  assert.deepEqual(calls[0].expectedPath, [...target, { id:'known', name:'已存在' }])
  await assert.rejects(first(['已存在', '冲突']), /同名/)
  assert.equal(calls.length, 2)
  const next = folderResolver([], [], create)
  assert.equal(await next(['新目录']), 'created-3')
  assert.deepEqual(calls[2].expectedPath, [])
})
