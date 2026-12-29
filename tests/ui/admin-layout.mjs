import { origin } from './local-target.mjs'
// Local admin layout regression. Set ADMIN_USER and ADMIN_PASS before running.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'

const response = await fetch(origin + '/api/v1/auth/login', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({username: process.env.ADMIN_USER || process.env.DEMO_USER, password: process.env.ADMIN_PASS || process.env.DEMO_PASS})
})
assert.equal(response.status, 200)
const login = (await response.json()).data
assert.equal(login.role, 'sysadmin')
const browser = await chromium.launch({channel: 'msedge', headless: true})
try {
  const pages = ['/attendance/approvals', '/comments']
  await Promise.all(pages.map(async path => {
    const page = await browser.newPage({viewport: {width: 1920, height: 948}})
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('response', r => {
      if (r.url().includes('/api/') && r.status() >= 400) errors.push(new URL(r.url()).pathname)
    })
    await page.addInitScript(user => {
      localStorage.setItem('tp_token', user.token)
      localStorage.setItem('tp_user', JSON.stringify(user))
      localStorage.setItem('preferredPanel', 'admin')
    }, login)
    for (let round = 1; round <= 3; round++) {
      await page.goto(origin + path, {waitUntil: 'networkidle'})
      const tabs = page.getByRole('tab')
      assert.equal(await tabs.count(), 2)
      for (const width of [1920, 1366, 1024, 1920]) {
        await page.setViewportSize({width, height: width === 1920 ? 948 : 768})
        for (const i of [0, 1]) {
          await tabs.nth(i).click()
          await page.waitForTimeout(550)
          assert.equal(await tabs.nth(i).getAttribute('aria-selected'), 'true')
          const measurements = await page.evaluate(async () => {
            const main = document.querySelector('.main')
            const tabs = document.querySelector('.el-tabs')
            const samples = []
            for (let n = 0; n < 5; n++) {
              await new Promise(resolve => setTimeout(resolve, 200))
              samples.push([tabs.offsetWidth, tabs.offsetHeight, main.scrollWidth - main.clientWidth])
            }
            return samples
          })
          for (const sample of measurements) {
            assert.deepEqual(sample, measurements[0], path + ' unstable layout at ' + width)
            assert.equal(sample[2], 0, path + ' viewport overflow at ' + width)
            assert.ok(sample[0] > 0 && sample[1] > 0)
            assert.ok(sample[1] < page.viewportSize().height * 2, path+' long panel '+sample[1])
          }
          assert.deepEqual(errors, [])
          console.log('PASS', round, path, width, i, measurements[0].join('/'))
        }
      }
    }
  }))
} finally {
  await browser.close()
}
