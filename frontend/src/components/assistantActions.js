import http from '@/api/http'
import { scheduleCommand } from '@/utils/scheduleCommand'

const pad = n => String(n).padStart(2,'0')
function date(offset=0) {
  const d = new Date()
  d.setDate(d.getDate()+offset)
  return [d.getFullYear(),pad(d.getMonth()+1),pad(d.getDate())].join('-')
}
const plan = (label, text, path, payload, route, params) =>
  ({ text, action: {label, path, payload, route, params} })

const destinations = new Map([
  ['日程', ['/u/schedules']], ['团队', ['/u/teams']], ['考勤', ['/u/attendance']],
  ['日志', ['/u/worklogs']], ['工作日志', ['/u/worklogs']], ['文件空间', ['/u/library']],
  ['看板', ['/u/kanban', 'kanban:view']], ['个人信息', ['/u/profile']], ['概览', ['/u/overview/leader']],
  ['补卡审批', ['/attendance/approvals','attendance:approve']], ['考勤规则', ['/attendance/rule','attendance:rule']],
  ['用户管理', ['/users','user:view']], ['评论管理', ['/comments','comment:view']], ['审计日志', ['/audit','audit:view']],
])

// Only user input reaches this allowlist. Generated text never becomes an API request.
export async function command(input, auth, space, folder, config) {
  let q = input.replace(/^(请帮我|帮我|请|给我)/,'').trim()
  q = q.replace(/^(我)?(今天|明天|后天)(?:有|都有)(?:哪些|什么)(?:日程|安排)[？?]?$/, '$2的日程')
  const open = q.match(/^(?:打开|进入|前往|跳转到)(?:我的)?(.+?)(?:页面)?[。！!？?]?$/)
  if (open) {
    const destination = destinations.get(open[1])
    if (!destination) return {text:'没有找到这个入口。试试「打开我的日程」或「打开文件空间」。'}
    const [route, permission] = destination
    if (permission && (!auth.canUseAdminPanel && !route.startsWith('/u/') || !auth.hasPerm(permission))) {
      return {text:'当前账号没有访问该页面的权限。'}
    }
    return {text:'点击下方按钮前往「'+open[1]+'」。', route}
  }
  const scheduled = scheduleCommand(q)
  if (scheduled) return scheduled
  const get = (path, params) => http.get(path,{...config, params})
  const list = (title, items, route) => ({text: title+'\n'+(items.join('\n') || '暂无记录'), route})
  if (/^(查询|查看|看看|查一下)?(我的|我)?(今天|明天|后天|最近)?(的)?(日程|安排|待办)(有哪些|是什么|有什么)?[？?]?$/.test(q)) {
    const day = ['今天','明天','后天'].findIndex(d=>q.includes(d))
    const when = day<0 ? {} : {from:date(day),to:date(day)}
    const r = await get('/schedule',{creatorId:auth.userId,...when,size:10,order:day<0?'desc':'asc'})
    const rows = r.records.filter(x=>!q.includes('待办')||x.status==='todo')
    return list((when.from || '最近 10 条日程')+' · 我的安排',rows.map(x=>x.startTime.slice(5,16).replace('T',' ')+'  '+x.title),'/u/schedules')
  }
  if (/^(查看|查询|查一下)?(我的|我)?(本月|最近|今天)?(的)?考勤(记录|情况)?[？?]?$/.test(q)) {
    const rows = await get('/attendance/my',q.includes('今天')?{from:date(),to:date()}:q.includes('本月')?{from:date().slice(0,8)+'01',to:date()}:{})
    const status = {NORMAL:'正常',LATE:'迟到',EARLY_LEAVE:'早退',ABSENT:'缺勤',LATE_AND_EARLY:'迟到及早退'}
    return list('我的考勤 · 最近 7 条',rows.sort((a,b)=>b.workDate.localeCompare(a.workDate)).slice(0,7)
      .map(x=>x.workDate+'  '+(status[x.attendanceStatus]||x.attendanceStatus)+'  '+(x.workMinutes||0)+' 分钟'),'/u/attendance')
  }
  if (/^(查看|查询)?(我的)?(工作日志|日志|最近日志|团队|看板)$/.test(q)) {
    if (q.endsWith('团队')) return list('我加入的团队',(await get('/team/my')).map(t=>t.teamName),'/u/teams')
    if (q.endsWith('看板')) {
      if (!auth.hasPerm('kanban:view')) return {text:'当前账号没有查看看板的权限。'}
      return list('我的看板',(await get('/kanban/my')).map(t=>t.kanbanName+' · '+t.taskCount+' 项任务'),'/u/kanban')
    }
    const r = await get('/worklog',{creatorId:auth.userId,size:5})
    return list('最近的工作日志',r.records.map(x=>x.logDate+'  '+x.title),'/u/worklogs')
  }
  if (/^(查看|查询)?(待审批|补卡审批|待审批的补卡|待审批补卡)$/.test(q)) {
    if (!auth.hasPerm('attendance:approve')) return {text:'当前账号没有补卡审批权限。'}
    const r = await get('/makeup/pending',{size:5})
    return list('待审批补卡 · 共 '+r.total+' 条',r.records.map(x=>x.userName+'  '+x.punchTime.replace('T',' ')),'/attendance/approvals')
  }
  if (/^(新建|创建|建一个|添加)(一个)?文件夹/.test(q)) {
    const name = q.replace(/^(新建|创建|建一个|添加)(一个)?文件夹[：:\s]*(叫做|名为|叫)?/,'').trim().replace(/^[“「]|[”」]$/g,'')
    if (!name) return {text:'请输入文件夹名称，例如「新建文件夹 项目归档」。'}
    if (folder && (!folder.snapshot || !folder.expectedPath)) return {text:'目录已变化，请刷新文件列表并重新选择保存位置。'}
    const proposal = plan('创建文件夹','位置  '+space.name+' / '+(folder?.path||'根目录')+'\n名称  '+name,
      '/library/'+space.key+'/folder',{expectedPath:folder?.expectedPath||[]},'/u/library',{name,parent:folder?.id||''})
    if (folder) {
      proposal.action.checkIds = [folder.id]
      proposal.action.snapshot = folder.snapshot
    }
    return proposal
  }
  if (/^(新建|写一篇|记录|添加|创建|写)(工作)?日志/.test(q)) {
    const content=q.replace(/^(新建|写一篇|记录|添加|创建|写)(工作)?日志[：:\s]*/,'').trim()
    if (!content) return {text:'例如「记录日志 今天完成了文件分类和验收」。'}
    const title=content.split(/[。\n]/)[0].slice(0,36)||'每日记录'
    return plan('保存日志',date()+' · 个人日志\n'+content,'/worklog',{title,content,logDate:date()},'/u/worklogs')
  }
  if (/^(删除|清空|移除|审批|批准|驳回|修改权限|重置密码)/.test(q)) return {text:'请在对应业务页面核对目标后手动操作。助手不会执行删除、审批或权限变更。'}
  return null
}
