// Only confirmed metadata belongs here. Suggestions and evidence never join this index.
export const MAX_TAGS = 12

export function normalizeTag(raw) {
  if (/[\p{Cc}\p{Cs}\p{Zl}\p{Zp}]/u.test(raw)) throw Error('标签不能含换行或控制字符')
  const tag = raw.normalize('NFKC').trim().replace(/^#/, '').trim()
  if (!tag || [...tag].length > 24) throw Error('每个标签限 1 至 24 个字符')
  if (/[#,;、|]/.test(tag)) throw Error('标签内不能有井号、逗号、分号、顿号或竖线')
  return tag
}

// Fold one code point at a time to mirror Java equalsIgnoreCase, including final sigma.
// Multi-letter expansions (ß → SS) must not collapse distinct labels.
export function tagKey(tag) {
  return [...tag.normalize('NFKC').trim()].map(char => {
    const upper = char.toUpperCase()
    return ([...upper].length === 1 ? upper : char).toLowerCase().replace(/^i\u0307$/, 'i')
  }).join('')
}

export function distinctTags(tags) {
  const unique = new Map()
  for (const tag of tags) {
    const key = tagKey(tag)
    if (!unique.has(key)) unique.set(key, tag)
  }
  return [...unique.values()]
}

export function addTags(tags, values) {
  const result = distinctTags([...tags, ...values.map(normalizeTag)])
  if (result.length > MAX_TAGS) throw Error('每份文件最多 12 个标签，请先移除部分标签')
  return result
}

// Preview and submission share the uncommitted last token, including pasted CSV.
export function draftTags(tags, pending) {
  if (!pending.trim()) return { tags }
  try {
    const values = pending.split(/[,，]/).filter(value => value.trim())
    if (!values.length) throw Error('请输入标签名')
    const next = addTags(tags, values)
    return { tags: next, duplicate: next.length < tags.length + values.length }
  } catch (e) {
    return { tags, error: e.message }
  }
}

export function hasTag(tags, tag) {
  const key = tagKey(tag)
  return tags.some(value => tagKey(value) === key)
}
export const matchesTags = (file, tags) => tags.every(tag => hasTag(file.tags || [], tag))

export function confirmedTagMatches(files, tags) {
  return files.filter(file => file.kind !== 'folder' && matchesTags(file, tags)).map(file => ({
    ...file,
    hit: { locator: '标签', excerpt: file.tags.filter(t => hasTag(tags, t)).map(t => '#' + t).join(' ') }
  }))
}

export const staleTagError = error => [409, 40900, 403, 40300, 404, 40400].includes(error?.code)

// Space lists are ordered by recent update. Preserve the first display spelling.
export function tagIndex(files) {
  const index = new Map()
  for (const file of files) {
    if (file.kind === 'folder') continue
    for (const tag of file.tags || []) {
      const key = tagKey(tag)
      if (!index.has(key)) index.set(key, { key, tag, ids: new Set() })
      index.get(key).ids.add(file.id)
    }
  }
  return [...index.values()]
}

export const exactTagQuery = text => text.normalize('NFKC').trimStart().startsWith('#')

// Preserve spaces inside a tag. A new hash after whitespace starts another filter.
export function queryTags(term) {
  if (!exactTagQuery(term)) return []
  return distinctTags(term.normalize('NFKC').trim().split(/\s+(?=#)/u).map(normalizeTag))
}

// In free-form questions, a space may belong to a label or start the question.
// Prefer an exact saved label. Only split at explicit command or question wording,
// never at the first matching prefix. Quoted names and direct lookups are literal.
function intentLabel(raw, known, questionMark) {
  const full = raw.trim()
  if (hasTag(known, full)) return full
  const command = full.match(/\s+(?=的(?:资料|文件|文档|.*报告)|生成|并|关于)/u)
  if (command) return full.slice(0, command.index)
  const question = full.match(/\s+(?=\S*(?:什么|哪[里个些天次儿]|如何|是否|何时|多少|谁|几[点日月份]|怎样|怎么|为何|原因|[吗呢])\S*$)/u)
  if (question) return full.slice(0, question.index)
  if (questionMark) {
    const sentence = full.match(/\s+(?=[\p{Script=Han}]{3,}$)/u)
    if (sentence) return full.slice(0, sentence.index)
  }
  return full.replace(/的(?:资料|文件|文档|(?:专题|课程结课|结课|项目验收)?报告)$/u, '')
}

// Split only at paired parentheses that wrap a filter group. Parentheses in
// quoted labels are literal, and an inner pair in #A(B) belongs to the label.
function tagSections(text) {
  const parts = [], stack = []
  let start = 0
  const marks = /「\s*#[^」]*」|“\s*#[^”]*”|"\s*#[^"]*"|[()]/gu
  for (const { 0: mark, index } of text.matchAll(marks)) {
    if (mark === '(') {
      const wrapsTags = /^\s*(?:[「“"]\s*)?#/u.test(text.slice(index + 1))
      stack.push(wrapsTags)
      if (!wrapsTags) continue
    } else if (mark !== ')' || !stack.pop()) continue
    parts.push(text.slice(start, index))
    start = index + 1
  }
  if (stack.includes(true)) throw Error('请补全标签两侧的括号')
  parts.push(text.slice(start))
  return parts
}

export function tagIntent(text, known = []) {
  const normalized = text.normalize('NFKC')
  const direct = normalized.match(/^(?:请帮我|帮我|请|给我)?\s*(?:语义搜索|语义检索|查找|搜索|找一下|找)(?:文件)?[:\s]*(#.*)$/u)
  if (direct) return { tags: queryTags(direct[1]), query: normalized.slice(0, -direct[1].length).trim() }
  const tags = []
  // Match the *whole* quoted token first. Parentheses and punctuation are legal
  // inside a label and must never redirect a question to a shorter saved tag.
  const tokens = /「\s*#([^」]*)」|“\s*#([^”]*)”|"\s*#([^"]*)"|(?<![a-zA-Z0-9_])#([^#「」“”",、;。!?\n]*)/gu
  const cleaned = tagSections(normalized).map(part => part.replace(tokens,
    (match, corner, smart, straight, raw, index) => {
      const literal = corner ?? smart ?? straight
      if (literal !== undefined) {
        tags.push(normalizeTag('#' + literal))
        return ''
      }
      if (/[「“"]\s*$/u.test(part.slice(0, index))) throw Error('请补全标签两侧的引号')
      const tag = intentLabel(raw, known, part[index + match.length] === '?')
      if (!tag) throw Error('请在井号后输入完整的标签名')
      tags.push(normalizeTag(tag))
      return raw.trimStart().slice(tag.length)
    })).join('')
  if (!tags.length) return { tags, query: text }
  if (cleaned.replace(/[a-zA-Z0-9_]#/g, '').includes('#')) throw Error('多个标签请用空格分开，例如 #项目 #验收')
  const query = cleaned.replace(/[「“"]\s*[」”"]/g, '').replace(/\s+/g, ' ').trim()
    .replace(/^(总结|概括|文件摘要) ?的(?=资料|文件|文档)/u, '$1这些')
    .replace(/^生成 ?的(?=.*报告)/u, '生成')
  return { tags: distinctTags(tags), query }
}

export function currentLibraryMatch(previous, current) {
  if (!current || previous.id !== current.id || previous.revision !== current.revision) return false
  if (previous.hit?.locator !== '标签') return true
  return previous.tagVersion === current.tagVersion &&
    JSON.stringify(previous.tags || []) === JSON.stringify(current.tags || [])
}

export function tagDelta(before, after) {
  return {
    add: after.filter(tag => !hasTag(before, tag)),
    remove: before.filter(tag => !hasTag(after, tag))
  }
}

// Reapply only the user's own additions/removals, never a stale full replacement.
// Allow an over-limit draft after a merge so the user can resolve it explicitly.
export function applyTagDelta(tags, { add, remove }) {
  return distinctTags([...tags.filter(tag => !hasTag(remove, tag)), ...add])
}

// Rechecking a conflict only changes the target rows, not which tags the user
// originally saw. A deliberately cleared draft begins a fresh operation.
export function batchTagOperation(files, mode) {
  const original = new Map(files.map(file => [file.id, [...(file.tags || [])]]))
  return (file, tags) => {
    const initial = original.get(file.id)
    const delta = mode === 'remove'
      ? { add: [], remove: tags.filter(tag => hasTag(initial, tag)) }
      : { add: tags.filter(tag => !hasTag(initial, tag)), remove: [] }
    return applyTagDelta(file.tags || [], delta)
  }
}

export function tagChanges(rows) {
  const changes = []
  for (const { file, tags } of rows) {
    if (!file.editable || file.kind === 'folder') continue
    if (tags.length > MAX_TAGS) throw Error('「' + file.name + '」将超过 12 个标签，请减少标签')
    const { id, revision, tagVersion } = file
    if (JSON.stringify(tags) !== JSON.stringify(file.tags || [])) {
      if (!Number.isInteger(tagVersion)) throw Error('缺少标签版本，请重新加载文件')
      changes.push({ id, revision, tagVersion, tags })
    }
  }
  if (changes.length > 60) throw Error('每次最多编辑 60 份文件')
  return changes
}
