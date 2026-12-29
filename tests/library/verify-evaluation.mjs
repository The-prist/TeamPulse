// Fixed artificial dataset. Results measure repeatability, not human grading.
import '../ui/local-target.mjs'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {resolve} from 'node:path'
import {writeFileSync, existsSync} from 'node:fs'
import {fileURLToPath} from 'node:url'

assert(process.env.TP_EVIDENCE,'Run via tests/ui/verify-build.mjs')
const result=resolve(process.env.TP_EVIDENCE,'acceptance.json')
const page=resolve(process.env.TP_EVIDENCE,'review.html')
assert(!existsSync(result),'Use a new evidence directory')
const run=(entry,args,capture=false)=>execFileSync(process.execPath,[fileURLToPath(new URL(entry,import.meta.url)),...args],{
  stdio:capture?['ignore','pipe','inherit']:'inherit',encoding:'utf8',windowsHide:true,
})
run('./acceptance.mjs',[result])
const [scores]=JSON.parse(run('./score.mjs',[result],true))
assert(scores.rule.n>0&&scores.modelOnly.n===scores.rule.n)
assert(scores.off.citations>0&&scores.on.citations>0)
writeFileSync(resolve(process.env.TP_EVIDENCE,'scores.json'),JSON.stringify(scores,null,2))
run('./review.mjs',[result,page])
run('../ui/review-offline.mjs',[result,page])
console.log('PASS paired graph evaluation, citation verification, local blind review workflow')
