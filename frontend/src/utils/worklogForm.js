// 编辑表单把两项关联完整呈现，显式区分“用户清空”和“局部更新未提供”。
export function worklogPayload(form) {
  const payload = {
    title: form.title.trim(), content: form.content, logDate: String(form.logDate).slice(0, 10),
  }
  for (const [field, clear] of [['relatedScheduleId', 'clearRelatedSchedule'], ['relatedTeamId', 'clearRelatedTeam']]) {
    const value = String(form[field] ?? '').trim()
    if (value) {
      if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) < 1) return null
      payload[field] = Number(value)
    } else if (form.worklogId) {
      payload[clear] = true
    }
  }
  return payload
}
