import { hasTag, tagKey } from './libraryTags.js'

const clean = s => s.normalize('NFKC').trim().replace(/[?。!]+$/u, '').trim()

export function asksForEvidence(question) {
  return /^(?:请问|请|那|能否|可以)?(?:给我|给出|提供|显示|查看|说说|告诉我)?(?:你|这句话|这个回答|上条回复|刚才|这个|这条)?的?(?:依据|出处|来源|证据|原文|引用)(?:是|在|来自|有)?(?:什么|哪(?:里|儿|一?份文件|一?篇文档)|哪些)?(?:呢|吗)?$|^(?:你是怎么知道的|你怎么知道的|从哪里看到的|根据什么|有依据吗|有出处吗|有什么依据|什么依据|哪份文件里写的)$/u.test(clean(question).replace(/\s/g, ''))
}

// Distinguish a question about a real meeting from requests to draft an invitation.
// null = other intent, '' = meeting not specified. Never infer a project from a partial tag.
export function meetingSubject(question) {
  const q = clean(question).replace(/^(?:请问|请帮我|请|帮我|给我)?(?:查一下|查询|确认一下|告诉我)?\s*/, '')
  if (/^(?:写|起草|拟|翻译|设计|举例|生成|总结|查找|搜索|语义搜索|推荐)/.test(q)) return null
  const match = q.match(/^(.*?)(?:会议|例会|周会|联调会|开会|会场)(.*)$/u)
  if (!match) return null
  const rest = match[2].replace(/\s/g, '').replace(/(?:开会|举行|召开|来着|开)?[呢啊呀]?$/, '')
  const place = rest.match(/^的?(?:地点|地址|位置|场地|会址)/)
  const where = rest.slice(place?.[0].length ?? 0)
  if (!place && /^(?:是)?什么$/.test(where)) return null
  if (!(place && !where) && !/^(?:是)?(?:位于|设在|安排在|定在|改到|在)?(?:哪[里儿边]?|那[里儿]|何处|哪个会议室|哪个地方|什么(?:地方|位置|地点)?)$/.test(where)) return null
  const subject = match[1].trim().replace(/的$/, '').trim()
  return /^(?:这次|那次|本次|此次|这个|这场|我的|我们|咱们)$/.test(subject) ? '' : subject
}

export function meetingCandidates(files, subject) {
  const exact = term => {
    const tagged = files.filter(f => hasTag(f.tags || [], term))
    if (tagged.length) return tagged
    return files.filter(f => tagKey(f.name.replace(/\.[^.]+$/, '').replace(/^\d+[ ._-]+/, '')
      .replace(/(?:会议纪要|会议记录|会议通知|会议|例会|周会)$/, '')) === tagKey(term))
  }
  let group = subject ? exact(subject) : files
  if (!group.length && /项目$/.test(subject) && subject.length > 2) group = exact(subject.slice(0, -2))
  const meetings = group.filter(f => f.category === '会议纪要' || /会议|例会|周会|联调会/.test(f.name))
  return meetings.length ? meetings : group
}

// Never use a model's paraphrase as a location. Show the original sentence, including
// qualifications such as "待定" or a change of venue, with its original source.
export function locationEvidence(result) {
  const sources = [], reasons = [], lines = []
  for (const [i, source] of (result.sources || []).entries()) {
    const text = source.body.split(/\r?\n|(?<=[。！？])/u).map(x => x.trim()).filter(x =>
      /(?:会议|例会|周会|开会|会场|联调会)(?:的)?(?:地点|位置|地址|场地|定在|改到|安排在|位于|在)|(?:^|\s)(?:地点|地址|会址)[:：\s]|(?:会议室|研讨室|报告厅)(?:举行|开会|召开)/u.test(x))
    if (!text.length) continue
    sources.push(source)
    reasons.push(result.reasons?.[i] || '会议地点原文')
    lines.push(text.join(' ') + ' [' + sources.length + ']')
  }
  return { ...result, sources, reasons, text: lines.join('\n') }
}
