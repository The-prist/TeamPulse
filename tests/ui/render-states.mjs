import { chromium } from 'playwright-core'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
const b = await chromium.launch({ channel: 'msedge', headless: true })
const page = await (await b.newContext({ viewport: { width: 1100, height: 800 } })).newPage()
for (const k of ['sunset', 'night', 'rain']) {
  const preview = path.join(os.homedir(), 'Desktop', 'clouds_svg_states', `preview-${k}.html`)
  await page.goto(pathToFileURL(preview).href, { waitUntil: 'load' })
  await page.waitForTimeout(250)
  await page.screenshot({ path: `E:\\codestorge\\.run-logs\\state-${k}.png`, fullPage: true })
  console.log(`  ✓ ${k} 预览已渲染`)
}
await b.close()
