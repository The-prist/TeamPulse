// Check recovery without bypassing the network notice, forcing a click or waiting
// for its 12-second timer. Only the fresh test employee is modified.
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fixture, client, origin, round, btn } from './flow-fixture.mjs'
import { verifySession } from './role-contract.mjs'

const { browser, newPage, admin, out, tag } = await fixture('attendance-recovery')
const anonymous = client(null)
const evidence = { round, views: [] }
const sizes = [[1366, 820, 'light'], [390, 844, 'dark'], [320, 640, 'light']]

// Test the actual pointer target and text colours, including the alert shown
// only on failure. Reading the button's enabled state missed an overlay.
async function checkTarget(button, item) {
  await button.scrollIntoViewIfNeeded()
  const geometry = await button.evaluate(el => {
    const alert = document.querySelector('.load-error')
    const banner = document.querySelector('.net-banner')
    const rect = el.getBoundingClientRect(), bar = banner.getBoundingClientRect()
    const x = rect.left + rect.width / 2, y = rect.top + rect.height / 2
    const light = css => {
      const rgb = css.match(/[\d.]+/g).slice(0, 3).map(n => Number(n) / 255)
      const [r, g, b] = rgb.map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)
      return .2126 * r + .7152 * g + .0722 * b
    }
    const fg = light(getComputedStyle(alert.querySelector('.el-alert__title')).color)
    const bg = light(getComputedStyle(alert).backgroundColor)
    return {
      hittable: el.contains(document.elementFromPoint(x, y)),
      height: rect.height,
      overlap: Math.max(0, Math.min(bar.bottom, rect.bottom) - Math.max(bar.top, rect.top)),
      textContrast: (Math.max(fg, bg) + .05) / (Math.min(fg, bg) + .05)
    }
  })
  item.positions.push(geometry)
  assert.ok(geometry.hittable && !geometry.overlap, 'The notice covers the retry action')
  assert.ok(geometry.height >= (item.width <= 670 ? 40 : 36), 'Retry target too small')
  assert.ok(geometry.textContrast >= 4.5, 'Alert text is hard to read')
}

async function probe([width, height, theme], index) {
  const user = { username:tag + index, password:'Temp#' + crypto.randomUUID() }
  const { userId } = await anonymous('auth/register', {...user, email:user.username+'@example.invalid'})
  assert.ok(Number.isSafeInteger(userId))
  const result = { width, height, theme, tests:[], positions:[], simulated:[], errors:[], clean:false }
  evidence.views.push(result)
  let page, employee
  const pass = text => result.tests.push(text)
  try {
    const login = await anonymous('auth/login', user)
    assert.equal(login.userId, userId)
    employee = client(login.token)
    verifySession('employee', login)
    assert.ok(!login.employeeNo)
    page = await newPage({...login, role:'member', roleName:'member', permissions:[]}, theme)
    await page.setViewportSize({width,height})
    page.setDefaultTimeout(7000)
    const draft = {punchTime:'2025-10-10 09:10:05', punchType:'CHECK_IN', reason:'测试设备恢复'}
    const sent = []
    let allowRetry = false
    const failNext = new Set()
    const expected = new Set()
    page.on('pageerror', () => result.errors.push('script'))
    page.on('response', res => {
      const path = new URL(res.url()).pathname
      if (!path.startsWith('/api/v1/') || res.status() < 400) return
      if (res.status() === 503 && expected.delete(path)) return
      result.errors.push(res.status()+' '+path)
    })
    await page.route('**/api/v1/**', route => {
      const path = new URL(route.request().url()).pathname
      const isSubmit = path === '/api/v1/makeup' && route.request().method() === 'POST'
      if (isSubmit) sent.push(route.request().postDataJSON())
      if (!failNext.delete(path)) {
        // Forward exactly one deliberate retry for this fresh account.
        if (isSubmit && allowRetry && sent.length === 2) {
          allowRetry = false
          return route.continue()
        }
        if (route.request().method() !== 'GET') {
          result.errors.push('unexpected write')
          return route.abort()
        }
        return route.continue()
      }
      expected.add(path)
      result.simulated.push(path)
      return route.fulfill({status:503,headers:{'x-trace-id':'qa-connection-recovery'},
        json:{code:50300,message:'服务暂时不可用，请稍后重试。'}})
    })
    const ready = async () => {
      await page.waitForLoadState('networkidle')
      await page.waitForFunction(() => document.querySelector('.my-attendance') &&
        !document.querySelector('.my-attendance .is-loading'))
    }
    const refresh = async () => { await btn(page,'刷新').click(); await ready() }
    const profile = async () => {
      const data = await page.evaluate(() => {
        const u = JSON.parse(localStorage.getItem('tp_user'))
        return {role:u.role, dataScope:u.dataScope, permissions:u.permissions, bound:!!u.employeeNo}
      })
      verifySession('employee', data)
      return data.bound
    }
    const apply = btn(page,'申请补卡')
    const hint = page.locator('.no-emp-tip'), error = page.locator('.load-error')
    const notice = page.locator('.net-banner')
    const shot = name => page.screenshot({path:join(out,width+'-'+name+'.png')})
    await page.goto(origin+'/u/attendance', {waitUntil:'networkidle',timeout:30000})
    await ready()
    assert.ok(!await profile())
    assert.equal(await error.count(), 0)
    assert.equal(await notice.count(), 0)
    pass('restore employee permissions from a legacy session')
    await hint.waitFor()
    assert.match(await hint.innerText(), /未绑定工号/)
    assert.ok(await apply.isDisabled())
    pass('unbound state disables submit and explains how to proceed')

    await admin('user/'+userId, {employeeNo:user.username.toUpperCase()}, 'PUT')
    await refresh()
    assert.ok(await profile())
    assert.equal(await hint.count(), 0)
    assert.ok(await apply.isEnabled())
    pass('bind a number and refresh without signing out')

    await apply.click()
    const dialog = page.getByRole('dialog',{name:'申请补卡'})
    const date = dialog.getByPlaceholder('选择漏打卡的时间')
    await date.fill(draft.punchTime)
    await date.press('Enter')
    const reason = dialog.locator('textarea')
    await dialog.getByText('上班',{exact:true}).click()
    await reason.fill(draft.reason)
    failNext.add('/api/v1/makeup')
    await btn(dialog,'提交申请').click()
    await notice.waitFor()
    assert.equal(await reason.inputValue(),draft.reason)
    assert.equal(await date.inputValue(),draft.punchTime)
    assert.ok(await dialog.locator('input[value="CHECK_IN"]').isChecked())
    await shot('dialog')
    await btn(notice,'关闭网络提示').click()
    await notice.waitFor({state:'hidden'})
    assert.ok(await dialog.isVisible())
    assert.equal(await reason.inputValue(),draft.reason)
    assert.equal(await date.inputValue(),draft.punchTime)
    assert.ok(await dialog.locator('input[value="CHECK_IN"]').isChecked())
    assert.ok(await btn(dialog,'提交申请').isEnabled())
    assert.deepEqual(sent,[draft])
    assert.equal((await employee('makeup/mine')).total,0)
    pass('dismiss a submission error without losing time, type or reason')

    const submit = btn(dialog,'提交申请')
    const [response] = await Promise.all([
      page.waitForResponse(r => new URL(r.url()).pathname === '/api/v1/makeup' && r.request().method() === 'POST'),
      (async () => {
        allowRetry = true
        if (round !== 1) await submit.tap()
        else await submit.click()
      })(),
    ])
    assert.equal(response.status(),200)
    const requestId = (await response.json()).data.requestId
    assert.ok(Number.isSafeInteger(requestId))
    await dialog.waitFor({state:'hidden'})
    await ready()
    const row = page.locator('.makeup-card .el-table__body .el-table__row').filter({hasText:draft.reason})
    await row.getByText('待审批',{exact:true}).waitFor()
    assert.equal(await row.count(),1)
    const mine = await employee('makeup/mine')
    assert.equal(mine.total,1)
    const saved = mine.records[0]
    assert.equal(saved.requestId,requestId)
    assert.equal(saved.userId,userId)
    assert.equal(saved.status,'pending')
    assert.equal(saved.punchTime.replace('T',' '),draft.punchTime)
    assert.equal(saved.punchType,draft.punchType)
    assert.equal(saved.reason,draft.reason)
    pass('retry once and verify a single pending request through the UI and API')

    const remark = '测试审批已核对'
    await admin('makeup/'+requestId+'/review',{approved:false,remark})
    await refresh()
    await row.getByText('已驳回',{exact:true}).waitFor()
    assert.ok((await row.innerText()).includes(remark))
    const reviewed = await employee('makeup/mine')
    assert.equal(reviewed.total,1)
    assert.equal(reviewed.records[0].status,'rejected')
    assert.equal(reviewed.records[0].requestId,requestId)
    assert.equal(reviewed.records[0].approveRemark,remark)
    assert.deepEqual(sent,[draft,draft])
    result.submission = {attempts:sent.length, accepted:reviewed.total, unchanged:true, reviewed:true}
    pass('employee sees the review decision and remark without an extra application')

    for (const path of ['attendance/my','makeup/mine']) {
      failNext.add('/api/v1/'+path)
      await refresh()
      await error.waitFor()
      await notice.waitFor()
      assert.match(await error.innerText(), /加载失败/)
      const retry = btn(error,'重新加载')
      await checkTarget(retry,result)
      await shot(path.split('/')[0])
      if (width < 500) {
        await btn(page,'打开 AI 助手').click()
        const assistant = page.getByRole('dialog',{name:'TeamPulse 智能助手'})
        await assistant.waitFor()
        assert.ok((await assistant.boundingBox()).y >= (await notice.boundingBox()).height)
        await btn(assistant,'收起助手').click()
        await assistant.waitFor({state:'hidden'})
      }
      if (round !== 1) await retry.tap()
      else await retry.click()
      await error.waitFor({state:'hidden'})
      await notice.waitFor({state:'hidden'})
      await ready()
      assert.ok(await apply.isEnabled())
      pass('retry '+path+' directly through the page')
    }

    failNext.add('/api/v1/auth/me')
    await refresh()
    await hint.waitFor()
    assert.match(await hint.innerText(), /暂时无法核实/)
    assert.ok(await apply.isDisabled())
    pass('distinguish profile errors from an unbound employee')
    await refresh()
    assert.equal(await hint.count(), 0)
    assert.equal(await error.count(), 0)
    assert.equal(await notice.count(), 0)
    assert.ok(await apply.isEnabled() && await profile())
    assert.equal(failNext.size + expected.size, 0)
    assert.deepEqual(result.errors, [])
    assert.equal(result.simulated.length, 4)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
    pass('refresh resolves the failure without a permission error')
  } finally {
    try { await page?.close() }
    finally {
      try {
        // Close a pending application if an assertion failed after submission.
        if (employee) {
          for (const item of (await employee('makeup/mine')).records) {
            if (item.userId === userId && item.status === 'pending') {
              await admin('makeup/'+item.requestId+'/review',{approved:false,remark:'回归清理'})
            }
          }
        }
      } finally {
        await admin('user/'+userId, undefined, 'DELETE')
      }
      result.clean = true
    }
  }
}
try {
  for (const [index,size] of sizes.entries()) await probe(size,index)
  console.log('PASS',evidence.views.length,'viewports, legacy role, binding and four failure recoveries')
} finally {
  writeFileSync(join(out,'recovery.json'), JSON.stringify(evidence,null,2))
  await browser.close()
}
