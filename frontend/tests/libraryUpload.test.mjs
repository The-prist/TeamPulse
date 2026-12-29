import { test } from 'node:test'
import assert from 'node:assert/strict'
import { uploadParts, uploadPlan, uploadBody, folderResolver, uploadGuidedFile, validLibraryName } from '../src/utils/libraryUpload.js'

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
  const leaf = await first(['已存在', '新目录', '末级'])
  assert.equal(leaf.parent, 'created-2')
  assert.deepEqual(leaf.expectedPath, [...calls[1].expectedPath, { id:'created-2', name:'末级' }])
  assert.deepEqual(await first(['已存在', '新目录']), { parent:'created-1', expectedPath:calls[1].expectedPath })
  assert.deepEqual(calls[1].expectedPath, [...target, { id:'known', name:'已存在' }, { id:'created-1', name:'新目录' }])
  assert.deepEqual(calls[0].expectedPath, [...target, { id:'known', name:'已存在' }])
  await assert.rejects(first(['已存在', '冲突']), /同名/)
  assert.equal(calls.length, 2)
  const next = folderResolver([], [], create)
  assert.equal((await next(['新目录'])).parent, 'created-3')
  assert.deepEqual(calls[2].expectedPath, [])
})

test('every guided file carries its full reviewed target including cached and new directories', async () => {
  const target = [{ id:'top', name:'归档', privateField:'ignored' }]
  const parentFor = folderResolver([], target, async () => 'leaf')
  const rows = uploadPlan([selected('a.txt','会议,记录/a.txt'), selected('b.txt','会议,记录/b.txt')], ['项目'], false)
  const sent = []
  for (const row of rows) {
    const saved = await uploadGuidedFile(row, '备忘', parentFor, () => {}, async (parent, body) => {
      sent.push([parent, JSON.parse(body.get('expectedPath'))])
      return 'saved'
    })
    assert.equal(saved.id, 'saved')
  }
  const expected = ['leaf', [{ id:'top', name:'归档' }, { id:'leaf', name:'会议,记录' }]]
  assert.deepEqual(sent, [expected, expected])
  assert.equal(uploadBody(rows[0].file, [], '', []).get('expectedPath'), '[]')
  assert.equal(uploadBody(rows[0].file).has('expectedPath'), false)
})

test('path failures never count as uncertain file writes, only interrupted upload POSTs do', async () => {
  const [row] = uploadPlan([selected('a.txt','会议/a.txt')], [], false)
  const guard = () => {}
  const conflict = folderResolver([{ id:'f', kind:'txt', parent:'', name:'会议' }], [], async () => 'unused')
  let submitted = 0
  const offline = async () => { submitted++; throw Error('断线') }
  assert.deepEqual(await uploadGuidedFile(row, '', conflict, guard, offline), { problem:'已有同名文件', unknown:false })
  const badFolder = folderResolver([], [], async () => { throw Error('无法创建目录') })
  assert.equal((await uploadGuidedFile(row, '', badFolder, guard, offline)).unknown, false)
  assert.equal(submitted, 0)
  const good = folderResolver([], [], async () => 'created')
  assert.equal((await uploadGuidedFile(row, '', good, guard, offline)).unknown, true)
  assert.equal(submitted, 1)
  const moved = async () => { throw Object.assign(Error('路径已变化'), { code: 409 }) }
  assert.equal((await uploadGuidedFile(row, '', good, guard, moved)).unknown, false)
})
