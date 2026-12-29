// Only solid backgrounds can be measured by this browser probe.
export const auditJs = () => {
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
