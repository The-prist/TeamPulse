// Inspect rendered text on solid backgrounds. Gradients, images and disabled UI need manual review.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { origin } from './local-target.mjs'

const THEME = process.env.UX_THEME || 'dark'
assert.ok(['light','dark'].includes(THEME))

const ADMIN_PAGES = ['/dashboard', '/overview/company', '/attendance/dashboard', '/attendance/records',
  '/attendance/devices', '/attendance/rule', '/attendance/approvals', '/kanban', '/schedule',
  '/comments', '/worklogs', '/audit', '/users', '/teams']
const USER_PAGES = ['/u/home', '/u/overview/leader', '/u/schedules', '/u/attendance', '/u/kanban',
  '/u/worklogs', '/u/teams', '/u/profile', '/u/library']

const auditJs = () => {
  const parse = (c) => {
    const m = c.match(/rgba?\(([^)]+)\)/)
    if (!m) return null
    const p = m[1].split(/[,\s/]+/).map(Number)
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }
  }
  const lum = ({ r, g, b }) => {
    const f = (v) => {
      const s = v / 255
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
    }
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
  }
  // 注意：a 必须按「叠加」公式算，不能直接置 1。
  // 之前置 1 会让半透明白（如 rgba(255,255,255,.08)）被当成不透明白，
  // 于是把暗底上的标签误判成 1.86:1 —— 是审计工具本身的假阳性。
  const blend = (fg, bg) => {
    const a = fg.a + bg.a * (1 - fg.a)
    const channel = key => a ? (fg[key] * fg.a + bg[key] * bg.a * (1-fg.a)) / a : 0
    return {r:channel('r'),g:channel('g'),b:channel('b'),a}
  }
  const bgOf = (el) => {
    let node = el
    let acc = null
    while (node && node !== document.documentElement) {
      const st = getComputedStyle(node)
      // 渐变/图片背景没法用 backgroundColor 表达（例如品牌块、统计卡），
      // 继续往上找会把它的浅色父级当成背景，得出 1.02:1 这种假阳性。遇到就不判。
      if (st.backgroundImage && st.backgroundImage !== 'none') return null
      const c = parse(st.backgroundColor)
      if (c && c.a > 0) {
        acc = acc ? blend(acc, c) : c
        if (acc.a >= 0.999) return acc
      }
      node = node.parentElement
    }
    const bodyBg = parse(getComputedStyle(document.documentElement).backgroundColor)
    if (!bodyBg || bodyBg.a < 1) return null
    return acc ? blend(acc, bodyBg) : bodyBg
  }
  const ratio = (a, b) => {
    const l1 = lum(a)
    const l2 = lum(b)
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
  }

  const out = []
  let considered = 0, measured = 0
  for (const el of document.querySelectorAll('body *')) {
    if (el.closest('.is-disabled, [disabled], [aria-disabled=true], [aria-hidden=true], .prev-month, .next-month')) continue
    if (!el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})) continue
    // 只看直接含文字的元素
    const own = Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim().length > 0)
    if (!own) continue
    const rect = el.getBoundingClientRect()
    if (rect.width < 2 || rect.height < 2) continue
    const st = getComputedStyle(el)
    if (st.visibility === 'hidden' || st.display === 'none' || Number(st.opacity) < 0.15) continue

    considered++
    const fg = parse(st.color)
    if (!fg) continue
    const bg = bgOf(el)
    if (!bg) continue // 背景含渐变，无法可靠计算
    measured++
    const r = ratio(blend(fg, bg), bg)
    const fontSize = parseFloat(st.fontSize)
    const bold = Number(st.fontWeight) >= 600
    const large = fontSize >= 24 || (fontSize >= 18.66 && bold)
    const need = large ? 3 : 4.5
    if (r < need) {
      out.push({
        sel: el.tagName.toLowerCase() + (el.className && typeof el.className === 'string'
          ? '.' + el.className.trim().split(/\s+/).slice(0, 3).join('.')
          : ''),
        parent: el.parentElement?.classList[0]||el.parentElement?.tagName||'',
        color: st.color,
        bg: `rgb(${Math.round(bg.r)}, ${Math.round(bg.g)}, ${Math.round(bg.b)})`,
        ratio: Math.round(r * 100) / 100,
        need,
        size: st.fontSize,
      })
    }
  }
  return {items:out,measured,skipped:considered-measured}
}

const browser=await chromium.launch({channel:'msedge',headless:true})
const diagnostics = []
try {
  for(const [role, panel, paths] of [['ADMIN','admin',ADMIN_PAGES],['DEMO','user',USER_PAGES]]) {
    const username=process.env[role+'_USER'],password=process.env[role+'_PASS']
    assert.ok(username && password,'Provide local demo '+role+' credentials')
    const session=await fetch(origin+'/api/v1/auth/login',{method:'POST',
      headers:{'Content-Type':'application/json'},body:JSON.stringify({username,password})})
    assert.equal(session.status,200)
    const user=(await session.json()).data
    assert.equal(user.role,role==='ADMIN'?'sysadmin':'employee')
    const ctx=await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'reduce'})
    await ctx.addInitScript(([user,panel,theme])=>{
      localStorage.setItem('tp_token',user.token)
      localStorage.setItem('tp_user',JSON.stringify(user))
      localStorage.setItem('preferredPanel',panel)
      localStorage.setItem('tp_theme_manual','1')
      localStorage.setItem('tp_theme',theme)
    },[user,panel,THEME])
    const p=await ctx.newPage()
    for(const path of paths) {
      await p.goto(origin+path,{waitUntil:'networkidle'})
      assert.equal(new URL(p.url()).pathname,path)
      assert.equal(await p.evaluate(()=>document.documentElement.classList.contains('dark')),THEME==='dark')
      const result=await p.evaluate(auditJs)
      diagnostics.push({path,...result})
    }
    await ctx.close()
  }
}finally{await browser.close()}
if (process.env.TP_EVIDENCE) writeFileSync(join(process.env.TP_EVIDENCE,'contrast-'+THEME+'.json'),JSON.stringify(diagnostics,null,2))
const count=diagnostics.reduce((n,d)=>n+d.items.length,0)
console.log('INSPECT',THEME,diagnostics.length,'pages,',count,'low contrast candidates on solid backgrounds')
if (process.env.TP_STRICT_CONTRAST==='1') {
  assert.deepEqual(diagnostics.filter(d=>!d.measured).map(d=>d.path),[], 'No contrast samples on this page')
  assert.equal(count,0)
}
