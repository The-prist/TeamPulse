// Parse only explicit scheduling requests. Never turn an unrecognized time suffix into a title.
const days = ['今天', '明天', '后天']
const pad = n => String(n).padStart(2, '0')
const formatDate = d => [d.getFullYear(), pad(d.getMonth()+1), pad(d.getDate())].join('-')
const hint = {text: '请写明时间和日程标题，默认时长一小时。例如「明天下午三点一刻 项目复盘」或「新建日程 明天 15:15 项目复盘」。'}

function number(text) {
  if (/^\d{1,2}$/.test(text)) return Number(text)
  const digit = value => '零一二三四五六七八九'.indexOf(value.replace('两', '二').replace('〇', '零'))
  if (/^[零〇]?[零〇一二两三四五六七八九]$/.test(text)) return digit(text.at(-1))
  const tens = text.match(/^([一二三四五])?十([一二三四五六七八九])?$/)
  return tens ? (tens[1] ? digit(tens[1]) : 1) * 10 + (tens[2] ? digit(tens[2]) : 0) : NaN
}

export function scheduleCommand(input, now = new Date()) {
  const prefix = /^(?:创建|安排|新建|添加)(?:一个)?日程[：:\s]*/
  const explicit = prefix.test(input)
  const text = input.replace(prefix, '').replace(/^(?:安排|添加|新建|创建)(?:一个)?/, '').trim()
  const when = text.match(/^(今天|明天|后天|\d{4}-\d{2}-\d{2})\s*(上午|早上|清晨|凌晨|下午|晚上|中午|傍晚)?\s*(.*)$/)
  if (!when) return explicit ? hint : null
  const [, day, period, rest] = when
  let hour, minute = 0, title
  const digital = rest.match(/^(\d{1,2})[:：](\d{2})(?!\d)\s*(.*)$/)
  const spoken = rest.match(/^([0-9一二两三四五六七八九十零〇]+)(?:点|时)\s*(.*)$/)
  if (digital) {
    hour = Number(digital[1])
    minute = Number(digital[2])
    title = digital[3]
  } else if (spoken) {
    hour = number(spoken[1])
    const tail = spoken[2]
    // 十五、二十五、零五等常见口语会省略“分”。不把“三点十五开会”写成三点整。
    const part = tail.match(/^(半|一刻|三刻|整|([0-9一二两三四五六七八九十零〇]+)分(?:钟)?)/)
      || tail.match(/^(([一二三四五六]?十[一二三四五六七八九]?|[零〇][一二三四五六七八九]|[0-5]\d))(?![0-9零〇一二三四五六七八九十百年月日号])/)
    if (part) {
      minute = part[2] ? number(part[2]) : ({半:30, 一刻:15, 三刻:45, 整:0})[part[1]]
    }
    title = tail.slice(part?.[0].length || 0).trim()
    if (/^(?:差|过|多|左右|前后|[0-9一二两三四五六七八九十百零〇]+(?:刻|分|点|时)|\d{1,2}(?:\s|$))/.test(title)) return hint
  } else {
    return explicit || (period && /[时点:：]/.test(rest)) ? hint : null
  }
  if (/^(?:左右|前后|多|差|过)/.test(title)) return hint
  if (!Number.isInteger(hour) || hour > 23 || !Number.isInteger(minute) || minute > 59) return hint
  if (period) {
    if (hour > 12 || (hour === 0 && !['凌晨','早上'].includes(period))) return hint
    if (period === '中午' && hour < 11 && hour > 2) return hint
    if (period === '凌晨' && hour === 12) hour = 0
    if (['下午','晚上','傍晚'].includes(period) && hour < 12) hour += 12
    if (period === '中午' && hour < 3) hour += 12
    if (period === '晚上' && hour === 12) return hint
  }
  title = title.replace(/^(?:安排|添加|新建|创建)(?:一个)?/, '').trim()
  if (!title || /^(?:到|至|[-~～—])\s*(?:上午|下午|晚上|中午)?[0-9零一二两三四五六七八九十]/.test(title)) return hint
  const index = days.indexOf(day)
  const date = index === -1 ? new Date(day+'T12:00:00') : new Date(now)
  if (index !== -1) date.setDate(date.getDate()+index)
  if (!Number.isFinite(date.getTime()) || (index === -1 && formatDate(date) !== day)) return hint
  const at = h => formatDate(date)+'T'+pad(h)+':'+pad(minute)+':00'
  const startTime = at(hour)
  if (hour === 23) date.setDate(date.getDate()+1)
  const endTime = at((hour+1) % 24)
  const endLabel = hour === 23 ? '次日 '+endTime.slice(11,16) : endTime.slice(11,16)
  return {
    text: startTime.replace('T',' ').slice(0,16)+' – '+endLabel+'\n'+title,
    action: {label:'创建日程', path:'/schedule', payload:{title, startTime, endTime}, route:'/u/schedules'},
  }
}
