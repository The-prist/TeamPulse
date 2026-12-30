import test from 'node:test'
import assert from 'node:assert/strict'
import { meetingSubject, meetingCandidates, asksForEvidence, locationEvidence } from '../src/utils/assistantEvidence.js'

test('recognizes place questions, including the original typo, without intercepting writing', () => {
  for (const q of ['会议地点是那里','会议地点在哪里？','这次会议在哪儿开？','开会地点','请问会议地址是什么']) assert.equal(meetingSubject(q),'')
  for (const q of ['星桥会议地点在哪里？','星桥的会议在哪举行','星桥例会在什么地方']) assert.equal(meetingSubject(q),'星桥')
  for (const q of ['写一句项目会议开场白','帮我写一封会议地点变更通知','会议是什么','总结会议地点','查找文件','会议几点开始']) assert.equal(meetingSubject(q),null)
})

test('does not guess a project, widen an empty scope or match a tag prefix', () => {
  const source = {name:'联调.md',tags:['星桥'],category:'会议纪要'}
  const next = {...source,tags:['星桥二期']}
  const files = [source,next,{name:'说明.txt',tags:['星桥']}]
  assert.deepEqual(meetingCandidates(files,''),[source,next])
  assert.deepEqual(meetingCandidates(files,'星桥'),[source])
  assert.deepEqual(meetingCandidates(files,'海棠'),[])
  assert.deepEqual(meetingCandidates([next],'星桥'),[])
  assert.deepEqual(meetingCandidates([],''),[])
})

test('a request for proof refers to the preceding reply, not a new model query', () => {
  for(const q of ['依据是什么','你的依据是什么？','来源呢','有依据吗','出处在哪里','请给出原文']) assert(asksForEvidence(q),q)
  for(const q of ['搜索依据','如何添加引用','写一段引文','来源不明的文件怎么处理']) assert(!asksForEvidence(q))
})

test('quotes only source sentences with matching reference numbers, never a model guess', () => {
  const row={body:'会议地点位于西楼三层，周二开始。请准时。',locator:'第2行'}
  const v=locationEvidence({text:'没有依据的猜测',sources:[{body:'会议准备材料。'},row],reasons:['a','b']})
  assert.deepEqual(v.sources,[row])
  assert.deepEqual(v.reasons,['b'])
  assert.equal(v.text,'会议地点位于西楼三层，周二开始。 [1]')
  assert.equal(locationEvidence({text:'星桥大厦',sources:[{body:'讨论会议要求'}]}).text,'')
})
