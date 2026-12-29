// Use real Edge file choosers, library controls and server read-backs on a private QA account.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apiBase, btn, dims, fixture, origin, round } from './flow-fixture.mjs'

const { browser, newPage, make, admin, out } = await fixture('library-tag-ui')
const { api, session, userId } = await make(1)
const space = 'library/p' + userId
const base = apiBase + '/' + space
const plain = '甲.txt', tagged = '乙.txt'
const quote = '账户口令遗忘后可通过邮箱重新设置。'
const body = '主题：青岚项目\n' + quote
const page = await newPage(session)
const review = page.locator('.tag-review')
const guided = page.locator('.guided-upload')
const search = page.getByLabel('搜索文件',{ exact:true })
const row = name => page.locator('.file-list tbody tr').filter({ hasText:name })
const file = async name => (await api(space)).find(item => item.name === name)
const checks = []
const failures = []
const requests = []
page.on('pageerror', () => failures.push('script'))
page.on('response', r => {
  if (r.url().startsWith(apiBase) && r.status() >= 400) failures.push(r.status())
})
page.on('request', r => {
  if (r.method() === 'POST' && /\/(insights|generate|plan|chat)$/.test(r.url())) requests.push(r.postDataJSON())
})
async function choose(button, input) {
  const chooser = page.waitForEvent('filechooser')
  await button.click()
  await (await chooser).setFiles(input)
}
async function save(count) {
  const response = page.waitForResponse(r => r.url() === base + '/tags' && r.request().method() === 'PUT')
  await btn(review,'保存标签').click()
  const result = await response
  assert.equal(result.status(), 200)
  assert.equal(result.request().postDataJSON().changes.length, count)
  await review.waitFor({ state:'hidden' })
}
async function countFiles(count) {
  await page.locator('.tools').getByText('当前 ' + count + ' 份',{ exact:true }).waitFor()
  assert.equal(await page.locator('.file-list button.file').count(), count)
}
const sandbox = mkdtempSync(join(tmpdir(),'tp-tag-ui-'))
const folder = join(sandbox,'存档')
const nested = join(folder,'蓝卷')
mkdirSync(nested,{ recursive:true })
writeFileSync(join(nested,tagged), body)
try {
  await page.goto(origin + '/u/library',{ waitUntil:'networkidle' })
  assert.equal(await page.locator('html.dark').count(), round === 2 ? 1 : 0)
  await choose(btn(page,'上传文件'), { name:plain, mimeType:'text/plain', buffer:Buffer.from(body) })
  await row(plain).waitFor()
  assert.deepEqual((await file(plain)).tags, [])
  await btn(page,'带标签上传').click()
  await choose(btn(guided,'选择文件夹'), folder)
  await guided.getByText('已选 1 份',{ exact:true }).waitFor()
  assert.equal(await guided.getByRole('checkbox',{ checked:true }).count(), 0)
  await guided.getByRole('textbox',{ name:'主分类', exact:true }).fill('复核材料')
  await guided.getByLabel('标签输入').fill('星桥')
  const directoryOption = guided.getByText('使用上级文件夹名作标签',{ exact:true })
  if (round === 1) await directoryOption.click()
  else await directoryOption.tap()
  await guided.locator('.upload-row').getByText('#星桥、#蓝卷',{ exact:true }).waitFor()
  await btn(guided,'确认上传').click()
  await guided.getByText('已保存 1 份，未保存 0 份',{ exact:true }).waitFor()
  await btn(guided,'完成').click()
  await guided.waitFor({ state:'hidden' })
  const doc = await file(tagged)
  assert.deepEqual(doc.tags, ['星桥','蓝卷'])
  assert.equal(doc.category, '复核材料')
  assert.equal(doc.parent, (await file('蓝卷')).id)
  assert.equal((await file('蓝卷')).parent, (await file('存档')).id)
  assert.deepEqual(requests, [])
  checks.push('quick-upload','guided-directory','opt-in-defaults')

  await btn(page,'展开子目录文件').click()
  await btn(row(tagged),'更多操作').click()
  await page.getByRole('menuitem',{ name:'标签与摘要' }).click()
  await btn(review,'提取本地摘要').click()
  const excerpt = review.locator('.insights article').filter({ hasText:quote })
  await btn(excerpt,'定位原文').click()
  const cited = page.locator('.context .cited')
  await cited.getByText(quote,{ exact:true }).waitFor()
  assert.match(await cited.innerText(), /第2行 · v1/)
  await page.keyboard.press('Escape')
  await cited.waitFor({ state:'hidden' })
  assert.deepEqual(requests, [{ revision:1, useModel:false }])
  const insights = await api(space + '/' + doc.id + '/insights')
  assert.ok(insights.generated && !insights.modelUsed && insights.tags.length)
  const adopted = insights.tags[0]
  assert.ok(body.includes(adopted))
  await btn(review,'采用标签 ' + adopted).click()
  await btn(review,'移除标签 ' + adopted).waitFor()
  assert.deepEqual((await file(tagged)).tags, doc.tags)
  await save(1)
  assert.deepEqual((await file(tagged)).tags, [...doc.tags,adopted])
  checks.push('locate-excerpt','explicit-adoption')

  for (const name of [plain,tagged]) await row(name).locator('.el-checkbox').click()
  await btn(page,'批量标签').click()
  await review.getByLabel('标签输入').fill('待归档')
  await review.getByText('将更新 2 份',{ exact:true }).waitFor()
  await save(2)
  assert.deepEqual((await file(plain)).tags, ['待归档'])
  assert.deepEqual((await file(tagged)).tags, [...doc.tags,adopted,'待归档'])
  assert.equal((await file(tagged)).category, doc.category)
  await btn(page,'清空选择').click()
  await search.fill('#待归档 #星桥')
  await countFiles(1)
  await row(tagged).waitFor()
  await search.fill('#待归档')
  await countFiles(2)
  await btn(page,'按标签筛选').click()
  const filter = page.locator('.tag-filter')
  await filter.locator('.choices button').filter({ hasText:'#蓝卷' }).click()
  await filter.getByText('匹配 1 份',{ exact:true }).waitFor()
  await btn(filter,'应用筛选').click()
  await filter.waitFor({ state:'hidden' })
  await countFiles(1)
  await row(tagged).waitFor()
  checks.push('bulk-add','hash-intersection','tag-filter')

  await btn(page,'打开 AI 助手').click()
  const assistant = page.locator('.assistant')
  await assistant.locator('.scope-toggle:enabled').filter({ hasText:'1 份文件' }).click()
  await assistant.locator('.paths button').filter({ hasText:tagged }).waitFor()
  assert.equal(await assistant.locator('.paths button').count(), 1)
  assert.equal(await assistant.getByRole('checkbox',{ name:'使用模型', exact:true }).isChecked(), false)
  await btn(assistant,'收起助手').click()
  await btn(page,'清空标签筛选').click()
  await countFiles(2)
  await btn(page,'打开 AI 助手').click()
  await assistant.locator('.scope-toggle:enabled').filter({ hasText:'2 份文件' }).waitFor()
  const input = assistant.getByLabel('输入消息',{ exact:true })
  await input.fill('查找 #不存在的标签')
  await btn(assistant,'发送消息').click()
  await assistant.getByText(/找到 0 份文件/).waitFor()
  assert.equal(requests.length, 1)
  const question = '如何找回登录密码'
  await input.fill(question + '（#星桥 #待归档）')
  await btn(assistant,'发送消息').click()
  await assistant.locator('details summary').click()
  assert.equal(requests.length, 2)
  assert.deepEqual(requests[1], { ids:[doc.id], mode:'ask', query:question, graph:true, hybrid:true, useModel:false })
  await assistant.locator('details').getByText(/乙\.txt.*第2行.*v1/).waitFor()
  assert.equal(await assistant.locator('article:not(.me) .body').last().innerText(), quote + ' [1]')
  await btn(assistant,'收起助手').click()
  checks.push('assistant-scope','no-broadening','scoped-quote')

  await btn(page,'知识图谱').click()
  const graph = page.locator('.explorer')
  await graph.locator('.canvas canvas').waitFor()
  await graph.locator('.tag-options button').filter({ hasText:'#星桥' }).click()
  await graph.getByText('标签关联 1 份文件',{ exact:true }).waitFor()
  assert.equal(await graph.locator('aside article').count(), 0)
  assert.equal(await btn(graph,'按证据生成报告').count(), 0)
  await graph.getByRole('button',{ name:/打开原文 .*乙\.txt/ }).click()
  await graph.locator('aside article').getByText(quote,{ exact:true }).waitFor()
  assert.equal(await graph.locator('aside article').filter({ hasText:'星桥' }).count(), 0)
  await btn(graph,'按证据生成报告').waitFor()
  await btn(graph,'返回关联文件').click()
  await btn(graph,'返回标签索引').click()
  assert.deepEqual(failures, [])
  checks.push('graph-label','graph-source')
} finally {
  await browser.close()
  unlinkSync(join(nested,tagged))
  for (const directory of [nested,folder,sandbox]) rmdirSync(directory)
  for (const name of [tagged,plain,'蓝卷','存档']) {
    const item = await file(name)
    if (item) {
      await api(space + '/' + item.id,null,'DELETE')
      await api(space + '/trash/' + item.id,null,'DELETE')
    }
  }
  await admin('user/' + userId,null,'DELETE')
}
writeFileSync(join(out,'checks.json'), JSON.stringify({ round, dims, checks },null,2))
console.log('PASS library-tag-ui', checks.length, 'scenarios')
