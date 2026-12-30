// Requires a disposable local-only stack, tests/ui dependencies and Edge.
import {mkdirSync,existsSync,writeFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {containerId,run} from './local-docker.mjs'
import {fileURLToPath} from 'node:url'
import {join,resolve} from 'node:path'
import assert from 'node:assert/strict'
const root=fileURLToPath(new URL('../../',import.meta.url))
const output=process.argv[2]&&resolve(process.argv[2])
assert(output&&!existsSync(output),'Choose a fresh evidence directory')
const tests=['library/verify-evaluation','library/category-check',
  'ui/grounded-qa','ui/graph-report','ui/classification-review','ui/nested-library',
  'ui/scan-search']
assert(tests.every(t=>existsSync(join(root,'tests',t+'.mjs'))),'Run from a source checkout')
const port=run('port',containerId('frontend'),'80/tcp')
assert.equal(port,'127.0.0.1:18086','Expected the graduation frontend on local port 18086')
const guard=spawnSync('docker',['exec',containerId('backend'),'sh','-ec',
 'test "$DB_NAME" = tp_qa_graduation && test -z "$LIBRARY_LLM_PROVIDER" && test -z "$DEEPSEEK_API_KEY" && test "$LIBRARY_LLM_URL" = http://127.0.0.1:18992/v1/chat/completions'],
 {windowsHide:true})
assert.equal(guard.status,0,'Start the local-only stack with models and no cloud provider')
let failed=false
for(let round=1;round<=3;round++){
 const dir=join(output,'round-'+round)
 mkdirSync(dir,{recursive:true})
 const results=[]
 const env={...process.env,ROUND:String(round),TP_TEST_UI:'http://127.0.0.1:18086',
   TP_EVIDENCE:dir,TEST_DB_NAME:'tp_qa_graduation',REQUIRE_MODEL:'1',UX_THEME:round===2?'dark':'light',SCAN_DIR:''}
 for(const test of tests){
   const start=Date.now()
   const result=spawnSync(process.execPath,['tests/'+test+'.mjs'],{cwd:root,windowsHide:true,env,stdio:'inherit',timeout:900000})
   if(result.status!==0)failed=true
   results.push({test,seconds:(Date.now()-start)/1000,status:result.status})
   console.log('RESULT',round,test,result.status)
   writeFileSync(join(dir,'results.json'),JSON.stringify(results,null,2))
 }
}
if(failed)process.exitCode=1
