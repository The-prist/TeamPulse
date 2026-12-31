// BASE=http://127.0.0.1:18086 node tests/ui/weather-source.mjs [--live]
// Fixtures by default. The optional live run uses a clean context and only public GETs.
// Never print the automatic city, IP address, credentials or weather payload.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const base = new URL(process.env.BASE || 'http://127.0.0.1:18086')
const live = process.argv.includes('--live')
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge', headless: true })
const issues = []
const endpoint = '/api/v1/public/sky-context'
const original = {
  source: 'ip', city: '杭州市', province: '浙江省', scope: 'city', temperature: 0, cloudCover: 95,
  weatherCode: 2, precipitation: 0, observedAt: '2026-12-31 15:45:00', weatherStatus: 'current',
}

async function openPage(handler, width = 1280) {
  const page = await browser.newPage({ locale: 'zh-CN', viewport: { width, height: 780 }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(12000)
  page.on('pageerror', () => issues.push('page error'))
  page.on('request', request => {
    if (request.url().startsWith('http') && new URL(request.url()).origin !== base.origin) issues.push('cross-origin request')
    if (request.method() !== 'GET') issues.push('unexpected method')
  })
  if (handler) {
    await page.clock.install()
    await page.route('**/api/v1/**', async route => {
      const url = new URL(route.request().url())
      let data
      switch (url.pathname) {
        case endpoint:
          data = await handler(url.searchParams)
          break
        case '/api/v1/public/login-guard':
          data = { ipFailures: 0, blocked: false }
          break
        case '/api/v1/public/regions':
          data = [{ name: '浙江省', children: [{ name: '杭州市', children: [{ name: '临平区' }] }] }]
          break
        default:
          issues.push('unexpected route')
          return route.abort()
      }
      await route.fulfill({ json: { code: 0, data } })
    })
  }
  return page
}

const btn = (page, name) => page.getByRole('button', { name, exact: true })
const go = page => page.goto(new URL('/login', base).href, { waitUntil: 'domcontentloaded' })
const see = (page, text) => page.locator('.sky-card').filter({ hasText: text }).waitFor()
const response = page => page.waitForResponse(r => new URL(r.url()).pathname === endpoint)
async function choose(page, city, district) {
  await btn(page, '更换城市').click()
  await page.locator('.region-dialog .el-cascader input').fill(district)
  // More than one city has a 南山区. A strict locator must match the complete choice.
  await page.locator('.sky-regions .el-cascader__suggestion-item')
    .filter({ hasText: city }).filter({ hasText: district }).click()
  await page.locator('.region-dialog .el-button--primary').click()
}
async function reset(page) {
  await btn(page, '更换城市').click()
  await btn(page, '恢复自动定位').click()
}

async function states() {
  let count = 0
  const page = await openPage(() => {
    switch (++count) {
      case 1: return { source: 'fallback', city: '北京市', weatherCode: 3, cloudCover: 50, temperature: null }
      case 2: return { ...original, weatherStatus: 'stale', temperature: -3.4 }
      case 3: return original
      case 4: return { ...original, weatherCode: 61, temperature: 7 }
      default: return { ...original, weatherCode: 0, temperature: count, isDay: count === 5 ? 1 : 0 }
    }
  }, 320)
  await go(page)
  await see(page, '定位失败')
  assert.doesNotMatch(await page.locator('.sky-card').innerText(), /北京|阴|°C|多云/)
  assert.match(await page.locator('.dc-select[aria-label="模拟天气"] option').first().textContent(), /暂无天气/)
  await page.clock.fastForward(12000)
  assert.equal(count, 1)
  await btn(page, '重新获取天气').click()
  await see(page, '缓存')
  await see(page, '-3°C')
  await see(page, '15:45')
  await page.clock.fastForward(11000)
  await see(page, '0°C')
  await see(page, '多云')
  assert.doesNotMatch(await page.locator('.sky-card').innerText(), /缓存/)
  assert.equal(count, 3)
  await page.clock.fastForward(600000)
  await see(page, '7°C')
  assert.equal(await page.evaluate(() => window.__tpLoginSky.weather.bucket), 'rain')
  assert.equal(count, 4)
  assert.equal(await page.locator('.sky-sources a').count(), 2)
  await page.clock.fastForward(600000)
  await see(page, '5°C')
  const icon = page.locator('.weather-report svg')
  const sun = await icon.innerHTML()
  await page.clock.fastForward(600000)
  await see(page, '6°C')
  assert.notEqual(await icon.innerHTML(), sun)
  await page.close()
  console.log('PASS unknown city, stale time, zero temperature, WMO 2, retry, 10-minute refresh, rain and night icon')
}

async function overlap() {
  let release
  let requests = 0
  const pending = new Promise(done => { release = done })
  const page = await openPage(async params => {
    if (params.has('district')) {
      assert.equal(params.get('district'), '临平区')
      return { ...original, source: 'manual', temperature: 16 }
    }
    if (++requests === 1) {
      await pending
      return { ...original, city: '北京市', temperature: -1 }
    }
    return { ...original, temperature: null, weatherStatus: 'unavailable' }
  })
  await go(page)
  await see(page, '定位中')
  await choose(page, '杭州市', '临平区')
  await see(page, '全市天气')
  await see(page, '16°C')
  const done = response(page)
  release()
  await (await done).finished()
  await page.clock.fastForward(1500)
  assert.equal(await page.locator('#sky-place').textContent(), '杭州')
  await see(page, '全市天气')
  await page.reload()
  await see(page, '16°C')
  assert.equal(requests, 1)
  await reset(page)
  await see(page, '暂无天气')
  await see(page, '杭州')
  assert.equal(await page.evaluate(() => localStorage.getItem('tp_sky_region')), null)
  assert.equal(await page.locator('.submit-btn').isEnabled(), true)
  await page.clock.fastForward(11000)
  await see(page, '暂无天气')
  assert.equal(requests, 3)
  await page.clock.fastForward(60000)
  assert.equal(requests, 3)
  await page.close()
  console.log('PASS slow automatic reply, manual override, city-level fallback, reload, reset, bounded outage retry')
}

async function liveSite() {
  const page = await openPage(null, Number(process.env.SKY_WIDTH || 1280))
  await page.setViewportSize({ width: page.viewportSize().width, height: Number(process.env.SKY_HEIGHT || 780) })
  async function check(action, source, city) {
    const [r] = await Promise.all([response(page), action()])
    assert.equal(r.status(), 200)
    assert.match(r.headers()['cache-control'] || '', /no-store/)
    const { data } = await r.json()
    assert.equal(data.source, source)
    assert.equal(data.weatherStatus, 'current')
    assert(Number.isFinite(data.temperature) && Number.isInteger(data.weatherCode))
    assert(Boolean(data.city && data.observedAt))
    assert(!('ip' in data) && !('clientIp' in data))
    if (source === 'manual') {
      assert(!data.ipCity && data.city === city && data.district === '南山区')
      assert.equal(new URL(r.url()).searchParams.get('city'), city)
    }
    await page.waitForFunction(d => {
      const card = document.querySelector('.sky-card')
      const w = window.__tpLoginSky?.weather
      return w && w.source === d.source && w.city === d.city && w.code === d.weatherCode &&
        card.textContent.includes(Math.round(d.temperature) + '°C') &&
        card.textContent.includes(d.observedAt.slice(11, 16)) &&
        card.textContent.includes(d.source === 'ip' ? 'IP 估算' : '手动选择')
    }, data)
    assert.equal(await page.locator('.sky-retry').count(), 0)
    if (source === 'manual') {
      const labels = page.locator('#sky-place, .sky-meta > span, .weather-report')
      assert(await labels.evaluateAll(nodes => nodes.length === 4 &&
        nodes.every(el => el.clientWidth >= el.scrollWidth && el.clientHeight >= el.scrollHeight)))
    }
  }
  await check(() => go(page), 'ip')
  await check(() => choose(page, '鹤岗市', '南山区'), 'manual', '鹤岗市')
  await check(() => choose(page, '深圳市', '南山区'), 'manual', '深圳市')
  await check(() => page.reload(), 'manual', '深圳市')
  await check(() => reset(page), 'ip')
  await page.close()
  console.log('PASS live IP estimate, Hegang and Shenzhen same-name districts, reload, reset, time, temperature and weather code')
}

try {
  if (live) await liveSite()
  else {
    await states()
    await overlap()
  }
  assert.deepEqual(issues, [])
  console.log('PASS no unexpected methods, third-party browser requests, or page errors')
} finally {
  await browser.close()
}
