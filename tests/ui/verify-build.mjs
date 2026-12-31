// Run a production frontend and local verification cases through the same proxy.
// Evidence contains only controller patterns and response codes. No tokens,
// query strings, form bodies, file content or real object identifiers are saved.
import { preview } from '../../frontend/node_modules/vite/dist/node/index.js'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve, relative, basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const root = fileURLToPath(new URL('../..',import.meta.url))
const base = resolve(root,'backend/src/main/java')
const endpoints=[]
function walk(dir) {
  for (const entry of readdirSync(dir,{withFileTypes:true})) {
    const path=join(dir,entry.name)
    if (entry.isDirectory()) { walk(path); continue }
    if (!entry.name.endsWith('Controller.java')) continue
    const src=readFileSync(path,'utf8')
    const prefix=src.match(/@RequestMapping\("([^"]+)"/)?.[1]
    assert(prefix,'Missing controller mapping in '+entry.name)
    for (const match of src.matchAll(/@(Get|Post|Put|Delete|Patch)Mapping(?:\(([^\r\n)]*)\))?/g)) {
      const suffix=match[2]?.match(/"([^"]*)"/)?.[1]||''
      const method=match[1].toUpperCase()
      const pattern=(prefix+suffix).replace(/\/$/,'')
      endpoints.push({module:basename(entry.name,'Controller.java'),pattern,method,
        segments:pattern.split('/'),signature:method+' '+pattern})
    }
  }
}
walk(base)
assert.equal(new Set(endpoints.map(e=>e.signature)).size,endpoints.length)
const literals=e=>e.segments.filter(segment=>!segment.startsWith('{')).length
endpoints.sort((a,b)=>literals(b)-literals(a))
const inventory=endpoints.map(({signature,module})=>({signature,module})).sort((a,b)=>a.signature.localeCompare(b.signature))
if(process.argv.includes('--list')){
  console.log(inventory.map(e=>e.signature).join('\n'),'\n',inventory.length,'controller actions')
  process.exit(0)
}
const [distPath,outputPath,...requested]=process.argv.slice(2)
const full=requested.length===1 && requested[0]==='--full'
const fullTests=[
  'schedule-command','permissions','phone-nav','responsive-pages','audit-contrast',
  'api/business-flows','api/role-actions','api/local-model-queue','api/model-isolation','large-lists','account-forms','admin-layout','team-overview',
  'punch-identity','api/makeup-concurrency','scope-controls','comment-thread','detail-experience','folder-destination','preview-refresh','attendance-recovery',
  'workspace','assistant','classification-review','related-scope','nested-library',
  'library-tag-api','library-tag-ui',
  'graph-report','grounded-qa','shared-history','scan-search','library','lifecycle','library-login',
  'persistent-ux','login-weather','library/verify-evaluation','library/category-check','library/direct-facts',
]
const tasks=full ? fullTests.map(s=>'tests/'+(s.includes('/')?s:'ui/'+s)+'.mjs') : requested
assert(tasks?.length && outputPath && distPath, 'Usage: node tests/ui/verify-build.mjs <dist> <results> <test.mjs> [...]')
assert(/^tp_qa[a-z0-9_]+$/.test(process.env.TEST_DB_NAME),'Use a disposable tp_qa... database')
const backend=process.env.TP_TEST_BACKEND || 'http://127.0.0.1:19091'
const target=new URL(backend)
assert(target.origin===backend&&target.protocol==='http:'&&target.hostname==='127.0.0.1'&&target.port,
  'The target must be the loopback QA server')
assert(!['18991','18992','18993','18994'].includes(target.port),
  'Do not point the write tests at the demo or its model services')
const dist=resolve(distPath), output=resolve(outputPath)
assert(existsSync(join(dist,'index.html')),'Build frontend first')
let active
const proxyOptions={target:backend,changeOrigin:false, configure(proxy){
  proxy.on('proxyRes',(response,req)=>{
    if (!active) return
    const segments=req.url.split('?')[0].replace(/\/$/,'').split('/')
    const endpoint=endpoints.find(e=>e.method===req.method&&e.segments.length===segments.length&&
      e.segments.every((part,i)=>part.startsWith('{')||part===segments[i]))
    const key=endpoint?.signature||'unmatched'
    const statuses=active.hits[key]??={}
    statuses[response.statusCode]=(statuses[response.statusCode]||0)+1
  })
}}
if (full) {
  assert.ok(['1','2','3'].includes(process.env.ROUND),'Set ROUND to 1, 2 or 3')
  assert.ok(!existsSync(output)||readdirSync(output).length===0,'Use a fresh evidence directory')
  const required=['TEST_DB_PASS',...['ADMIN','HR','MANAGER','LEAD','EMP','AUDIT','DEMO']
    .flatMap(role=>[role+'_USER',role+'_PASS'])]
  for (const key of required) assert.ok(process.env[key],'Missing '+key)
  assert.equal(process.env.TP_WEATHER_TIMED!=='1',true,'Run timed weather as a separate check')
}
mkdirSync(output,{recursive:true})
writeFileSync(join(output,'controllers.json'), JSON.stringify(inventory,null,2))
const server=await preview({root,configFile:false,logLevel:'error',build:{outDir:dist},
  preview:{host:'127.0.0.1',port:0,strictPort:true,proxy:{'/api':proxyOptions,'/iot':{...proxyOptions}}}})
const origin='http://127.0.0.1:'+server.httpServer.address().port
const summary=[]
try {
  for(const file of tasks) {
    const test=resolve(file)
    assert(existsSync(test)&&test.endsWith('.mjs')&&!relative(resolve(root,'tests'),test).startsWith('..'))
    const label=basename(file,'.mjs')
    const args=label==='persistent-ux'?[join(output,'screens')]:
      label==='login-weather'?[join(output,'weather'),...(process.env.TP_WEATHER_TIMED==='1'?['--timed']:[])]:[]
    const start=Date.now()
    active={test:label,hits:{}}
    const env={...process.env, BASE:origin, TP_TEST_UI:origin, TP_EVIDENCE:output}
    if (full) Object.assign(env,{REQUIRE_MODEL:'1',TP_STRICT_CONTRAST:'1',
      UX_THEME:env.ROUND==='2'?'dark':'light',UI_ONLY:'',API_ONLY:''})
    const status=await new Promise((accept,reject)=>{
      const child=spawn(process.execPath,[test,...args],{stdio:'inherit',cwd:root,env,windowsHide:true})
      child.on('error',reject)
      child.on('exit',code=>accept(code??1))
    })
    active.status=status
    active.seconds=Math.round((Date.now()-start)/100)/10
    console.log(status===0?'SUITE PASS':'SUITE FAIL',label,active.seconds+'s',Object.keys(active.hits).length,'routes')
    summary.push(active)
    writeFileSync(join(output,'results.json'),JSON.stringify(summary,null,2))
    active=null
    if(status!==0) process.exitCode=1
  }
} finally {
  server.httpServer.closeAllConnections?.()
  await server.close()
}

if (full) {
  // Count only actual proxy responses observed during successful scripts. Missing
  // and rejection-only operations stay visible even if every assertion passed.
  const coverage=inventory.map(({signature,module})=>{
    const responses={}
    for (const test of summary) if(!test.status) {
      for (const [status,count] of Object.entries(test.hits[signature]||{}))
        responses[status]=(responses[status]||0)+count
    }
    return {signature,module,responses,success:Object.keys(responses).some(code=>code.startsWith('2'))}
  })
  writeFileSync(join(output,'coverage.json'),JSON.stringify(coverage,null,2))
  const missing=coverage.filter(r=>!r.success)
  console.log('COVERAGE',coverage.length-missing.length,'successful of',coverage.length,'controller actions')
  assert.equal(summary.length,fullTests.length)
  assert.equal(summary.filter(r=>r.status!==0).length,0,'One or more suites failed')
  assert.equal(summary.some(r=>r.hits.unmatched),false,'Unmatched API path')
  assert.deepEqual(missing.map(r=>r.signature),['POST /api/v1/public/captcha/verify'])
  assert.ok(missing[0].responses['400']>0,'Captcha input validation not covered')
}
