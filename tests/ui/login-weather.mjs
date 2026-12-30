// node tests/ui/login-weather.mjs <evidence directory>
// Edge uses throwaway persistent profiles. Weather and login-guard fixtures stay in the page.
// No credentials, session data, or requests to a real authentication endpoint are needed.
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { chromium } from 'playwright'

const base = process.env.BASE || 'http://127.0.0.1:18993'
const out = resolve(process.argv[2] || 'login-weather-results')
mkdirSync(out, { recursive: true })

const cases = [
  [1, [[1441, 877], [1920, 1080], [3440, 1440], [1366, 768], [800, 600]]],
  [1.25, [[1365, 767], [1365, 768], [1024, 768], [740, 600], [739, 600], [391, 843], [1365, 767]]],
  [1.5, [[1536, 864], [3840, 2160], [1280, 720], [768, 1024], [1024, 576], [601, 541], [552, 540]]],
  [2, [[820, 1180], [1180, 820], [1280, 800], [667, 375], [568, 320], [320, 568]]],
  [3, [[390, 844], [844, 390], [812, 375], [375, 812], [375, 320], [320, 568], [390, 844]]],
]
const weather = {
  city: '北京市', province: '北京市', district: '海淀区', ipCity: '北京市', source: 'ip',
  temperature: 8, weatherCode: 2, cloudCover: 42, precipitation: 0,
}
const regions = [
  { name: '北京市', children: [{ name: '北京市', children: [{ name: '海淀区' }] }] },
  { name: '陕西省', children: [{ name: '西安市', children: [{ name: '雁塔区' }] }] },
]
const results = []

async function intercept(page, errors) {
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => {
    if (m.type() === 'error' && m.text().includes('vue errorHandler')) errors.push('Vue exception')
  })
  await page.route('**/api/v1/**', async route => {
    const url = new URL(route.request().url())
    let data
    switch (url.pathname) {
      case '/api/v1/public/sky-context':
        data = url.searchParams.has('city')
          ? { ...weather, source: 'manual', province: '陕西省', city: '西安市', district: '雁塔区', weatherCode: 73, temperature: -2 }
          : weather
        break
      case '/api/v1/public/regions':
        if (process.env.TP_REGION_SLOW === '1') {
          if (!page.__triedRegions) {
            page.__triedRegions = true
            data = []
            break
          }
          await new Promise(resolve => setTimeout(resolve, 450))
        }
        data = regions
        break
      case '/api/v1/public/login-guard':
        data = { ipFailures: 0, blocked: false }
        break
      case '/api/v1/public/login-guard/attempt':
        data = { ipFailures: 1, blocked: false }
        break
      default:
        errors.push('Unexpected API request ' + url.pathname)
        return route.abort()
    }
    await route.fulfill({ json: { code: 0, data } })
  })
}

const settle = page => page.evaluate(() => new Promise(done =>
  requestAnimationFrame(() => requestAnimationFrame(() => done()))))
const shot = (page, name) => page.screenshot({ path: join(out, name + '.png'), scale: 'css' })
const sky = (page, kind, level, hour = 12) => page.evaluate(([k, amount, time]) => {
  const scene = window.__tpLoginSky
  scene.setHour(time)
  scene.setWeather(k)
  if (amount != null) scene.setAccum(amount)
}, [kind, level, hour])

// Measure both the CSS canvas and the physical bitmap. Looking only at .width or only
// at CSS pixels fails to detect the original high-DPI clipping regression.
async function measure(page) {
  return page.evaluate(() => {
    const el = s => document.querySelector(s)
    const box = s => el(s).getBoundingClientRect()
    const bg = el('.login-sky')
    const layer = el('.sky-accum')
    const rect = layer.getBoundingClientRect()
    const panel = box('.login-panel')
    const { width, height } = layer
    const ratio = height / rect.height
    const scene = window.__tpLoginSky
    const ctx = layer.getContext('2d')
    const last = ctx.getImageData(0, height - 1, width, 1).data
    let gaps = 0
    for (let i = 3; i < last.length; i += 4) if (last[i] < 60) gaps++
    const samples = [0, Math.floor(width * 0.5), width - 1].map(x => {
      const line = ctx.getImageData(x, 0, 1, height).data
      let y = height - 1
      while (y >= 0 && line[4 * y + 3] > 175) y--
      return Math.round((height - 1 - y) / ratio * 100) / 100
    })
    const capY = Math.floor((panel.top - 2) * ratio)
    const cap = capY > 0 && ctx.getImageData(Math.floor(width / 2), capY, 1, 1).data[3] > 110
    const visible = ['.sky-change', '.theme-btn', 'input[name=username]', 'input[name=password]',
      '.submit-btn', '.forgot', '.form-footer button'].every(s => {
      const b = box(s)
      const target = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)
      return b.left >= 0 && b.right <= innerWidth && b.bottom <= innerHeight && el(s).contains(target)
    })
    const overflow = ['body', '.login-scroll', '.login-panel', '.form-card', '.brand'].filter(s =>
      el(s).scrollWidth > el(s).clientWidth + 1)
    return {
      viewport: [innerWidth, innerHeight], dpr: window.devicePixelRatio, bitmap: [width, height],
      aligned: [bg, layer].every(c => {
        const r = c.getBoundingClientRect()
        return r.x === 0 && r.y === 0 && r.width === innerWidth && r.height === innerHeight &&
          c.width === width && c.height === height && getComputedStyle(c).pointerEvents === 'none'
      }),
      panel: [panel.top, panel.bottom], toggleBottom: box('.dc-collapse').bottom,
      fits: !overflow.length, overflow, visible, gaps, samples, cap, particles: scene.particleCount, ...scene.accum,
    }
  })
}

function check(row, size, dpr, kind) {
  const [width, height] = size
  const label = JSON.stringify(row)
  assert.deepEqual(row.viewport, size, label)
  assert(Math.abs(row.dpr - dpr) < 0.01, label)
  const scale = Math.min(dpr, 2, Math.sqrt(12e6 / (width * height)))
  assert.deepEqual(row.bitmap, [Math.round(width * scale), Math.round(height * scale)], label)
  assert(row.aligned && row.fits && row.visible, label)
  assert(row.panel[0] >= row.toggleBottom && row.panel[1] < height, label)
  assert.equal(row.kind, kind, label)
  assert.equal(row.percent, 100, label)
  assert.equal(row.gaps, 0, label)
  assert.equal(row.cap, kind === 'snow', label)
  assert(row.particles > 0, label)
  const min = Math.min(28, height * 0.07)
  const ceiling = Math.min(width * 0.3, height * 0.2)
  const expected = Math.min(ceiling, Math.max(min, height - row.panel[1]))
  for (const depth of row.samples) assert(Math.abs(depth - expected) <= 8, label)
  assert(Math.abs(row.samples[0] - row.samples[2]) < 7, label)
}

async function matrix(page, dpr, sizes) {
  const start = results.length
  for (const kind of ['rain', 'snow']) {
    await sky(page, kind, 1)
    for (const [w, h] of sizes) {
      await page.setViewportSize({ width: w, height: h })
      await settle(page)
      const row = await measure(page)
      check(row, [w, h], dpr, kind)
      results.push(row)
      if ([1365, 390, 568, 812].includes(w) && h !== 767) await shot(page, kind + '-' + w)
    }
    const counts = new Set(results.filter(r => r.dpr === dpr && r.kind === kind).map(r => r.particles))
    assert(counts.size > 1, 'Resizing must also resize the particle population')
    await sky(page, 'clear')
    await settle(page)
    assert.deepEqual(await page.evaluate(() => {
      const s = window.__tpLoginSky
      return [s.overlayPixels(), s.particleCount, s.splashCount, s.accum.value]
    }), [0, 0, 0, 0])
  }
  console.log('PASS', dpr, 'DPR;', results.length - start, 'rain/snow viewport checks + dry transitions')
}

async function verifyControls(page) {
  await page.setViewportSize({ width: 1365, height: 768 })
  const btn = name => page.getByRole('button', { name, exact: true })
  await page.evaluate(() => window.__tpLoginSky.backToNow())
  // Pointer input must leave the open preview reachable by keyboard even on
  // engines that do not focus a clicked button automatically.
  const escapePreview = async () => {
    await page.keyboard.press('Escape')
    const toggle = btn('展开天空预览')
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false')
    assert.ok(await toggle.evaluate(el => document.activeElement === el))
  }
  await btn('展开天空预览').click()
  await escapePreview()
  await btn('展开天空预览').click()
  await btn('触发动效').click()
  await escapePreview()
  await btn('展开天空预览').press('Enter')
  const weatherMenu = page.getByLabel('模拟天气')
  const intensityMenu = page.getByLabel('模拟降水强度')
  await weatherMenu.selectOption('rain')
  await intensityMenu.selectOption('3')
  await page.getByLabel('按小时预览天空').press('Home')
  await settle(page)
  assert.equal(await page.evaluate(() => window.__tpLoginSky.hour), 0)
  assert.match(await page.locator('.weather-report').innerText(), /预览/)
  await page.evaluate(() => window.__tpLoginSky.setAccum(0.46))
  const partial = await measure(page)
  assert(partial.samples.every(y => y > 45 && y < 95))
  await weatherMenu.selectOption('thunder')
  await settle(page)
  const storm = await measure(page)
  assert.equal(storm.kind, 'rain')
  assert(storm.value >= partial.value && storm.value < 0.6)
  await page.setViewportSize({ width: 901, height: 571 })
  await settle(page)
  const resized = await measure(page)
  assert(resized.value >= storm.value && resized.value < 0.63 && resized.samples[0] < storm.samples[0])
  await weatherMenu.selectOption('snow')
  await settle(page)
  const snow = await measure(page)
  assert(snow.value < 0.08 && snow.kind === 'snow')
  await btn('恢复实时').click()
  await settle(page)
  assert.equal(await weatherMenu.inputValue(), 'auto')
  assert(await intensityMenu.isDisabled())
  assert.equal(await page.evaluate(() => window.__tpLoginSky.overlayPixels()), 0)
  await escapePreview()

  // Same tab, same viewport. A dark form must not change the time of day.
  await page.setViewportSize({ width: 1365, height: 768 })
  await sky(page, 'auto', 0, 10)
  await settle(page)
  // The form follows local time until a manual choice. Setting the preview
  // clock and emulating an OS theme do not force the form to be light.
  const hour = await page.evaluate(() => window.__tpLoginSky.hour)
  if (await page.locator('html.dark').count()) await btn('切换到浅色模式').click()
  assert.equal(await page.locator('html.dark').count(), 0)
  assert.equal(await page.evaluate(() => window.__tpLoginSky.hour), hour)
  await shot(page, 'day')
  await btn('切换到深色模式').click()
  assert.equal(await page.evaluate(() => window.__tpLoginSky.hour), hour)
  assert(await page.locator('html.dark').count())
  await sky(page, 'snow', 1, 23)
  await settle(page)
  await shot(page, 'night-snow')
  await btn('切换到浅色模式').click()
  assert.equal(await page.locator('html.dark').count(), 0)
  assert.equal(await page.evaluate(() => window.__tpLoginSky.hour), 23)

  // User form feedback changes the card's height without a viewport resize.
  const initial = await measure(page)
  await btn('登录').click()
  await page.locator('.notices .notice').waitFor()
  await settle(page)
  const warning = await measure(page)
  assert(warning.panel[0] < initial.panel[0] && warning.cap)
  assert(warning.samples[0] < initial.samples[0])
  assert.equal(await page.locator('input[name=username]').evaluate(e => document.activeElement === e), true)
  await btn('忘记密码？').click()
  await btn('返回登录').click()
  await page.locator('.el-overlay:visible').waitFor({ state: 'hidden' })
  console.log('PASS Keyboard preview/reset, partial accumulation, rain→thunder→snow, theme, validation and help')
}

async function verifyMobile(page) {
  const btn = name => page.getByRole('button', { name, exact: true })
  await page.evaluate(() => window.__tpLoginSky.backToNow())
  await page.setViewportSize({ width: 320, height: 568 })
  await btn('展开天空预览').tap()
  await page.getByLabel('模拟天气').selectOption('snow')
  await page.getByLabel('模拟降水强度').selectOption('2')
  await page.locator('input[name=username]').tap()
  assert(await btn('展开天空预览').isVisible())
  await btn('展开天空预览').tap()
  await btn('恢复实时').tap()
  await btn('收起天空预览').tap()
  await btn('更换城市').tap()
  const region = page.locator('.region-dialog .el-cascader input')
  if (process.env.TP_REGION_SLOW === '1') {
    await page.getByRole('button', { name:'重新加载', exact:true }).waitFor()
    assert.equal(await region.count(), 0)
    assert(await page.locator('.region-dialog').getByRole('button', {name:'确定', exact:true}).isDisabled())
    await btn('重新加载').tap()
    await page.getByText('正在加载地区列表…', {exact:true}).waitFor()
    assert.equal(await region.count(), 0)
  }
  await region.fill('雁塔区')
  const choice = page.locator('.sky-regions .el-cascader__suggestion-item').filter({ hasText: '雁塔区' }).first()
  await choice.waitFor()
  const popup = await page.locator('.sky-regions:visible').boundingBox()
  assert(popup.x >= -1 && popup.x + popup.width <= 321, JSON.stringify(popup))
  await choice.tap()
  await page.locator('.region-dialog .el-button--primary').tap()
  await page.waitForFunction(() => window.__tpLoginSky.weather.district === '雁塔区')
  assert.equal(await page.evaluate(() => window.__tpLoginSky.weather.bucket), 'snow')
  await page.reload()
  await page.waitForFunction(() => window.__tpLoginSky?.weather.district === '雁塔区')
  await btn('更换城市').tap()
  await btn('恢复自动定位').tap()
  await page.waitForFunction(() => window.__tpLoginSky.weather.district === '海淀区')
  await page.locator('.el-overlay:visible').waitFor({ state: 'hidden' })
  await page.setViewportSize({ width: 320, height: 245 })
  await sky(page, 'snow', 1)
  await settle(page)
  await page.locator('.submit-btn').scrollIntoViewIfNeeded()
  await settle(page)
  const tiny = await measure(page)
  assert(tiny.fits && tiny.gaps === 0 && tiny.panel[0] < 50 && !tiny.cap)
  await page.locator('.submit-btn').tap({ trial: true })
  await page.locator('.forgot').tap({ trial: true })
  console.log('PASS Touch, 320px city search, persisted location, reset, scrollable 245px window')
}


// A window can move between displays while its CSS rectangle stays exactly the same.
async function verifyDisplayChange(page) {
  const session = await page.context().newCDPSession(page)
  const { width, height } = page.viewportSize()
  try {
    for (const kind of ['snow', 'rain']) {
      await sky(page, kind, 1)
      for (const dpr of [1.25, 2, 1, 1.5]) {
        await session.send('Emulation.setDeviceMetricsOverride', {
          width, height, deviceScaleFactor: dpr, mobile: false,
        })
        await page.waitForFunction(expected => {
          const c = document.querySelector('.sky-accum')
          return devicePixelRatio === expected && c.width === Math.round(innerWidth * expected)
        }, dpr, { timeout: 2500 })
        await settle(page)
        check(await measure(page), [width, height], dpr, kind)
      }
    }
    console.log('PASS 8 display scale changes without a viewport resize')
  } finally {
    await session.detach()
  }
}

async function verifyWeatherFailure(page) {
  await page.setViewportSize({ width: 390, height: 730 })
  await page.route('**/public/sky-context**', route =>
    route.fulfill({ status: 503, json: { code: 503, message: '天气暂不可用' } }), { times: 1 })
  await page.reload()
  const retry = page.getByRole('button', { name: '重新获取天气' })
  await retry.waitFor()
  assert.equal(await page.locator('.net-banner, .el-message--error').count(), 0)
  await page.locator('.submit-btn').click({ trial: true })
  await retry.click()
  await page.waitForFunction(() => window.__tpLoginSky?.weather.district === '海淀区')
  assert.match(await page.locator('.weather-report').innerText(), /8°C/)
  console.log('PASS Weather outage and retry stay local to the card')
}

async function verifyMotion(page) {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await sky(page, 'rain', 0.5, 15)
  await settle(page)
  assert(await page.locator('.dc-actions button').first().isDisabled())
  assert((await measure(page)).gaps === 0)
  await sky(page, 'clear')
  assert.equal(await page.evaluate(() => window.__tpLoginSky.overlayPixels()), 0)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await settle(page)
  await sky(page, 'rain', 0)
  await page.waitForFunction(() => window.__tpLoginSky.accum.value > 0.003)
  assert(await page.locator('.dc-actions button').first().isEnabled())
  console.log('PASS Motion preferences change in place, static redraw and natural accumulation')
}


// Exercise the real progress clock, including live resizes, without setting accumulation
// or controlling the system clock. The server fixture is dry until the preview is opened.
async function timed(kind) {
  const ctx = await chromium.launchPersistentContext('', {
    channel: 'msedge', headless: true, locale: 'zh-CN', viewport: { width: 1024, height: 640 },
    deviceScaleFactor: kind === 'rain' ? 1.25 : 2, reducedMotion: 'no-preference',
  })
  const page = ctx.pages()[0] || await ctx.newPage()
  const errors = []
  const report = []
  try {
    await intercept(page, errors)
    await page.goto(base + '/login')
    await page.waitForFunction(() => window.__tpLoginSky?.weather.district === '海淀区')
    await page.locator('.dc-collapse').click()
    await page.getByLabel('模拟天气').selectOption(kind)
    await page.getByLabel('模拟降水强度').selectOption('3')
    const [start, initial] = await page.evaluate(() => [performance.now(), window.__tpLoginSky.accum.value])
    assert(initial < 0.04)
    await page.locator('.dc-collapse').click()
    let prior = 0
    for (const [progress, width, height] of [
      [0.10, 390, 844], [0.30, 812, 375], [0.50, 1193, 741], [0.75, 740, 548], [1, 1365, 768],
    ]) {
      await page.waitForFunction(target => window.__tpLoginSky.accum.value >= target,
        progress, { timeout: 40000, polling: 250 })
      const before = await measure(page)
      await page.setViewportSize({ width, height })
      await settle(page)
      const after = await measure(page)
      const seconds = Math.round(await page.evaluate(t => performance.now() - t, start)) / 1000
      assert(after.aligned && after.fits && after.visible && !after.gaps, JSON.stringify(after))
      assert(after.kind === kind && after.value >= before.value && after.value > prior)
      assert(Math.abs(after.value - initial - seconds / 90) < 0.035, JSON.stringify({ seconds, after }))
      prior = after.value
      report.push({ seconds, before, after })
      console.log('PASS', kind, seconds + 's', after.percent + '%', width + '×' + height)
      if (progress === 0.5 || progress === 1) await shot(page, kind + '-' + progress * 100 + 'pct')
    }
    assert.equal(prior, 1)
    await page.locator('.dc-collapse').click()
    await page.getByRole('button', { name: '恢复实时' }).click()
    await settle(page)
    assert.equal(await page.evaluate(() => window.__tpLoginSky.overlayPixels()), 0)
    assert.deepEqual(errors, [])
    writeFileSync(join(out, kind + '-progress.json'), JSON.stringify(report, null, 2))
  } finally {
    await ctx.close()
  }
}

if (process.argv.includes('--timed')) {
  const runs = await Promise.allSettled([timed('rain'), timed('snow')])
  for (const run of runs) if (run.status === 'rejected') throw run.reason
  console.log('PASS natural accumulation and clearing, both precipitation types')
} else {
  await runMatrix()
}

async function runMatrix() {
  for (const [dpr, sizes] of cases) {
    const [width, height] = sizes[0]
    const ctx = await chromium.launchPersistentContext('', {
      channel: 'msedge', headless: true, locale: 'zh-CN', colorScheme: 'light',
      reducedMotion: dpr === 2 ? 'reduce' : 'no-preference', hasTouch: dpr >= 2,
      viewport: { width, height }, deviceScaleFactor: dpr,
    })
    const page = ctx.pages()[0] || await ctx.newPage()
    const errors = []
    page.setDefaultTimeout(15000)
    try {
      await intercept(page, errors)
      await page.goto(base + '/login')
      await page.waitForFunction(() => window.__tpLoginSky?.weather.district === '海淀区')
      assert.equal(await page.locator('.login-panel').count(), 1)
      assert.equal(await page.locator('.dc-collapse').getAttribute('aria-expanded'), 'false')
      assert(await page.locator('.login-sky').isVisible())
      assert(await page.getByRole('button', { name: '登录', exact: true }).isVisible())
      await matrix(page, dpr, sizes)
      if (dpr === 1) await verifyWeatherFailure(page)
      if (dpr === 1.25) await verifyControls(page)
      if (dpr === 1.5) {
        await verifyMotion(page)
        await verifyDisplayChange(page)
      }
      if (dpr === 3) await verifyMobile(page)
      assert.deepEqual(errors, [])
    } catch (error) {
      await shot(page, 'failure-' + dpr).catch(() => {})
      throw error
    } finally {
      await ctx.close()
    }
  }

  writeFileSync(join(out, 'weather.json'), JSON.stringify(results, null, 2))
  console.log('PASS', results.length, 'viewport checks, 5 device scales, no uncaught errors')
}
