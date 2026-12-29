// Menus and quick navigation use the same permission-filtered entries.
export const personal = [
  { links: [
    ['/u/home','首页','House',null,'最近使用 快捷操作'],
    ['/u/library','文件空间','FolderOpened',null,'文件夹 上传 共享 搜索 版本 回收站 知识图谱 问答 归类 摘要 报告'],
    ['/u/overview/leader','我的概览','DataAnalysis',null,'统计 进度'],
  ] },
  { title:'我的工作', links: [
    ['/u/schedules','我的日程','Calendar',null,'日历 安排'],
    ['/u/kanban','我的看板','Grid','kanban:view','任务 分工 进度'],
    ['/u/worklogs','我的日志','Document',null,'记录 总结'],
    ['/u/attendance','我的考勤','Clock',null,'补卡 迟到 打卡'],
  ] },
  { title:'协作与账号', links: [
    ['/u/teams','我的团队','UserFilled',null,'成员 协作'],
    ['/u/profile','个人信息','User',null,'账号 密码 头像'],
  ] },
]

export const management = [
  { links: [
    ['/dashboard','仪表盘','Odometer'],
    ['/overview/company','公司概览','DataAnalysis','dashboard:company','统计 进度'],
  ] },
  { title:'考勤', links: [
    ['/attendance/dashboard','考勤看板','Monitor','attendance:view','统计'],
    ['/attendance/records','打卡记录','Clock','attendance:view','考勤明细'],
    ['/attendance/devices','打卡设备','Cpu','device:view','设备管理'],
    ['/attendance/rule','考勤规则','Setting','attendance:rule','迟到 早退 宽限 工作日'],
    ['/attendance/approvals','补卡审批','Checked','attendance:approve','待处理 申请'],
  ] },
  { title:'协作', links: [
    ['/schedule','日程管理','Calendar','schedule:view','日历'],
    ['/kanban','看板管理','Grid','kanban:view','任务'],
    ['/worklogs','日志管理','Document','worklog:view'],
    ['/comments','评论管理','ChatDotRound','comment:view','敏感词'],
  ] },
  { title:'组织与系统', links: [
    ['/users','用户管理','User','user:view','角色 权限 工号'],
    ['/teams','团队管理','UserFilled','team:view','成员'],
    ['/audit','审计日志','DocumentChecked','audit:view','请求编号 traceId 操作记录'],
  ] },
]

export const guidance = {
  '/u/home':'从最近使用的文件继续工作。要整理一整个文件夹，打开文件空间，上传文件夹后再选择分析范围。',
  '/u/library':'先选个人或团队空间，再打开文件夹。勾选文件可缩小分析范围，打开 AI 助手后可以先核对清单。',
  '/u/attendance':'先按日期核对上下班打卡时间。记录有遗漏时，可在补卡申请中填写实际时间和原因，提交后在本页查看审批结果。',
  '/u/overview/leader':'概览只汇总你有权查看的业务数据。需要核对原始记录时，打开对应的日程、日志或看板。',
  '/u/teams':'打开团队查看成员。准备共享资料时，在文件空间选择对应团队，确认成员范围后再上传。',
  '/u/profile':'先核对账号、部门和工号。工号用于匹配考勤记录，信息不一致请联系管理员。',
  '/u/worklogs':'打开日志可查看记录详情。需要同时查看参考文件时，可从文件空间将已有资料关联到该日志。',
  '/u/schedules':'用日历找日期，或切换至列表查找日程。打开具体日程查看时间和相关资料。',
  '/u/kanban':'先打开团队看板，再按任务所在的列表查看进度。进入任务可查看具体安排。',
  '/dashboard':'从概览进入对应管理模块。需要使用个人文件或 AI 资料分析时，切换面板进入用户工作台。',
  '/attendance/approvals':'先查看待处理申请，核对工号、时间和补卡原因。审批完成后切换到“已处理”查看结果。',
  '/attendance/records':'先选日期和人员，再核对当天的打卡明细。切换到列表可逐条查看记录。',
  '/attendance/rule':'先确认上下班时间和工作日，再设置宽限分钟数。保存会影响之后的新打卡。',
  '/attendance/devices':'核对设备标识、位置和状态。排查打卡缺失时，先确认员工使用的是哪台设备。',
  '/attendance/dashboard':'先核对统计周期。要查某一天的具体人员和时间，请打开打卡记录。',
  '/audit':'先按时间、操作人和结果筛选。知道错误提示里的请求编号时，可直接输入完整编号定位这次操作。',
  '/users':'修改角色会改变可访问的页面和操作。工号用于匹配打卡记录，保存前请与本人确认。',
  '/teams':'先核对团队与负责人，再管理成员。团队成员可读取该团队文件空间中的在用资料。',
  '/comments':'先按条件找到评论，再核对原文与所属内容，确认后再处理。',
  '/overview/company':'按当前账号可见的数据范围汇总。统计值和个人工作台可能不同。',
  '/schedule':'按日期或列表查找日程。进入详情前先核对日程名称和时间。',
  '/kanban':'按团队找到看板，进入后按列表查看任务及完成进度。',
  '/worklogs':'先按日期和人员缩小范围，打开日志查看具体内容。',
}
