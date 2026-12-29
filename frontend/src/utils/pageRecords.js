// 月历与导出共享完整列表。中途换月时放弃旧结果，列表发生变化时提示重新获取。
export class IncompletePageError extends Error {
  constructor() {
    super('列表发生了变化，请刷新后重试。')
  }
}

export async function collectRecords(fetchPage, filters, current = () => true) {
  const rows = []
  const seen = new Set()
  const size = 200
  let total
  for (let page = 1; current(); page++) {
    const result = await fetchPage({ ...filters, page, size })
    if (!current()) return []
    const count = Number(result?.total)
    if (!Array.isArray(result?.records) || !Number.isSafeInteger(count) || count < 0 ||
        (total !== undefined && count !== total)) throw new IncompletePageError()
    total = count
    for (const record of result.records) {
      const id = record.scheduleId ?? record.worklogId
      if (id != null && seen.has(id)) throw new IncompletePageError()
      if (id != null) seen.add(id)
      rows.push(record)
    }
    if (rows.length === total) return rows
    if (rows.length > total || !result.records.length) throw new IncompletePageError()
  }
  return []
}

// 月视图固定为周一起始的六周，月初月末都可能有相邻月份的日期。
export function calendarRange(cursor) {
  const y = cursor.getFullYear()
  const m = cursor.getMonth()
  const offset = (new Date(y, m, 1).getDay() + 6) % 7
  const key = n => {
    const d = new Date(y, m, 1 - offset + n)
    return [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'), String(d.getDate()).padStart(2,'0')].join('-')
  }
  return { from: key(0), to: key(41) }
}
