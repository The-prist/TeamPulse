import { test } from 'node:test'
import assert from 'node:assert/strict'
import { annotateModelReply, libraryClient, librarySession, LibrarySessionChanged } from '../src/utils/librarySession.js'
import { folderResolver, uploadGuidedFile, uploadPlan } from '../src/utils/libraryUpload.js'

test('model requests identify the displayed cloud model without sending a credential', () => {
  let model = 'local'
  const client = libraryClient({ post: (url,data,opts) => opts.headers }, () => {}, () => model)
  assert.deepEqual(client.post('/generate',{useModel:true}), {'X-TeamPulse-Model':'local'})
  model = 'deepseek-flash'
  assert.equal(client.post('/generate',{useModel:false}), undefined)
  assert.deepEqual(client.post('/insights',{useModel:true}), {'X-TeamPulse-Model':'deepseek-flash'})
})

test('only a completed cloud request served by the backup gets a fallback badge', () => {
  const actual = { engine:'qwen2.5', text:'OK' }
  assert.equal(annotateModelReply(actual,'deepseek-flash').fallback,true)
  assert.equal(annotateModelReply(actual,'qwen2.5'),actual)
  for (const engine of ['deepseek-flash','无匹配','原文摘录','本地规则']) {
    assert.equal(annotateModelReply({engine},'deepseek-flash').fallback,undefined)
  }
})

function fixture() {
  const auth = { userId:7, token:'synthetic-old' }
  const stored = { ...auth }
  const storage = { getToken:() => stored.token, getUser:() => ({ userId:stored.userId }) }
  const notices = [], calls = []
  const guard = librarySession(auth, storage, message => notices.push(message))
  const transport = {}
  for (const method of ['get','post','put','delete']) {
    transport[method] = (...args) => {
      calls.push({ method, args })
      return 'sent'
    }
  }
  const http = libraryClient(transport, guard)
  const switchLogin = () => Object.assign(stored, { userId:8, token:'synthetic-new' })
  return { auth, stored, storage, guard, calls, notices, http, switchLogin }
}

test('a switched account stops every unissued library request and cannot resume a retired batch', () => {
  const { auth, stored, notices, calls, http, switchLogin } = fixture()
  switchLogin()
  for (const send of [
    () => http.post('/folder', { expectedPath:[] }),
    () => http.post('/upload', new FormData()),
    () => http.put('/tags', { changes:[] }),
    () => http.post('/insights', { useModel:true }),
    () => http.post('/generate', { useModel:true }),
    () => http.get('/list'),
    () => http.delete('/file')
  ]) assert.throws(send, LibrarySessionChanged)
  assert.equal(calls.length, 0)
  assert.equal(notices.length, 1)
  assert.match(notices[0], /刷新页面/)
  assert.doesNotMatch(notices[0], /synthetic/)
  assert.equal(stored.userId, 8)
  Object.assign(stored, auth)
  assert.throws(() => http.checkSession(), LibrarySessionChanged)
})

test('the same opening session is checked at dispatch and after every asynchronous response', () => {
  for (const method of ['get','post','put','delete']) {
    const { http, calls, switchLogin } = fixture()
    const config = { silent:true, params:{parent:'folder'} }
    const args = method === 'get' || method === 'delete' ? [config] : [{ revision:1 }, config]
    assert.equal(http[method]('/team', ...args), 'sent')
    const last = calls[0].args.at(-1)
    assert.deepEqual(last.params, config.params)
    assert.equal(last.guardSession(), 'synthetic-old')
    assert.doesNotMatch(JSON.stringify(calls), /synthetic/)
    switchLogin()
    assert.throws(last.guardSession, LibrarySessionChanged)
  }
  for (const change of [
    f => { f.auth.userId++ }, f => { f.stored.userId++ },
    f => { f.auth.token = '' }, f => { f.stored.token = 'rotated' },
    f => { f.storage.getToken = () => { throw Error('unavailable') } }
  ]) {
    const f = fixture()
    change(f)
    assert.throws(f.guard, LibrarySessionChanged)
  }
})

test('a session switch during nested folder creation stops the next folder and the upload', async () => {
  const { http, switchLogin, calls } = fixture()
  const file = new File(['text'], '原文.txt')
  Object.defineProperty(file, 'webkitRelativePath', { value:'目录/子目录/原文.txt' })
  const [row] = uploadPlan([file], ['个人草稿'], false)
  const resolve = folderResolver([], [], async (parent, name, expectedPath) => {
    const response = http.post('/folder', { expectedPath }, { params:{parent,name} })
    switchLogin()
    return response
  })
  const status = await uploadGuidedFile(row, '', resolve, http.checkSession,
    (parent,body) => http.post('/upload', body, { params:{parent} }))
  assert.match(status.problem, /登录账号/)
  assert.equal(status.unknown, false)
  assert.deepEqual(calls.map(call => call.args[0]), ['/folder'])
  assert.deepEqual(row.tags, ['个人草稿'])
})
