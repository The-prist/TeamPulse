import assert from 'node:assert/strict'
import { scheduleCommand } from '../../frontend/src/utils/scheduleCommand.js'

const now = new Date('2028-02-28T20:16:02')
const valid = [
  ['明天下午三点十五分安排一个项目核对会','15:15'],
  ['明天下午三点十五项目核对会','15:15'],
  ['明天上午十点二十五项目核对会','10:25'],
  ['明天早上七点零五项目核对会','07:05'],
  ['明天上午十点一刻 项目核对会','10:15'],
  ['明天上午十点三刻 项目核对会','10:45'],
  ['明天早上九点安排一个项目核对会','09:00'],
  ['明天中午十二点半项目核对会','12:30'],
  ['明天下午两点零五分项目核对会','14:05'],
  ['明天凌晨零点二十三分 项目核对会','00:23'],
  ['明天晚上九点59分项目核对会','21:59'],
  ['明天早上八点整项目核对会','08:00'],
  ['明天23:55 项目核对会','23:55'],
  ['新建日程 2028-02-29 01:09 项目核对会','01:09'],
]
for(const [input, time] of valid) {
  const result=scheduleCommand(input,now)
  assert.equal(result?.action?.path,'/schedule',input)
  const {title,startTime,endTime}=result.action.payload
  assert.equal(title,'项目核对会',input)
  assert.equal(startTime,'2028-02-29T'+time+':00')
  assert.equal(new Date(endTime)-new Date(startTime),3600000)
  if (time==='23:55') assert.equal(endTime,'2028-03-01T00:55:00')
}
const invalid=[
  '明天13:20左右 开会','明天三点六十核对会','明天下午三点十五前后开会',
  '明天三点六十分 项目核对会','明天八点二刻 项目核对会','明天三点左右 项目核对会',
  '新建日程 2027-02-29 03:04 核对会','明天三点半','明天24:10 核对会','明天上午三点半到四点 核对',
  '明天晚上十二点 核对','明天中午八点 核对','明天下午三点安排一个','新建日程 明天 14:90 核对',
]
for (const input of invalid) {
  const result=scheduleCommand(input,now)
  assert.ok(result?.text && !result.action,input)
}
const passthrough=['今天的安排','明天有什么日程','查看我的考勤','新建文件夹 2027','总结文件','今天的天气']
for (const input of passthrough) assert.equal(scheduleCommand(input,now),null,input)
console.log('PASS schedule parser',valid.length,'plans',invalid.length,'clarifications',passthrough.length,'other intents')
