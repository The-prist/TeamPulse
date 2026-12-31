// Independent loopback showcase. Neither launch nor stop touches the regular graduation stack.
import {execFileSync} from 'node:child_process'
import {existsSync, readFileSync, writeFileSync, mkdirSync} from 'node:fs'
import {randomBytes, createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'
import {seed} from './showcase-data.mjs'

const root=fileURLToPath(new URL('./',import.meta.url))
const work=resolve(root,'.showcase')
const project='tp_accept_demo', port='127.0.0.1:18186'
const dc=['compose','--project-directory',root,'-p',project,'--env-file',resolve(work,'.env'),
  '-f',resolve(work,'app.yaml'),'-f',resolve(work,'models.yaml')]
const read=f=>readFileSync(resolve(root,f),'utf8')
const has=f=>existsSync(resolve(root,f))
const env={...process.env}
// Only this directory supplies application settings. A shell variable must not override a demo credential.
for(const k of Object.keys(env))if(/^(STAGE_|COMPOSE_|TP_SHOWCASE_)/i.test(k))delete env[k]
function docker(args) {
  return execFileSync('docker',args,{env,cwd:root,encoding:'utf8',windowsHide:true,timeout:330000,
    stdio:['ignore','pipe','pipe']}).trim()
}
const command=process.argv[2]||'start'
async function main(){
  assert(['start','stop','check'].includes(command),'支持 start、check 和 stop')
  const context=docker(['context','inspect','--format','{{.Endpoints.docker.Host}}'])
  assert([env.DOCKER_HOST,context].filter(Boolean).every(x=>/^(unix:\/\/\/|npipe:\/\/\/)/.test(x)),
    '此演示只支持本机 Docker 套接字，已停止操作')
  assert(docker(['info','--format','{{.OSType}}'])==='linux','请先启用 Docker Linux 容器')
  const existing=docker(['ps','-aq','--filter','label=com.docker.compose.project='+project])
  const volume=project+'_qa_mysql'
  const hasVolume=docker(['volume','ls','-q','--filter','name=^'+volume+'$'])===volume
  if(!has('.showcase/.env')){
    assert(!existing&&!hasVolume&&command==='start','已有独立演示数据或尚未启动。请使用与数据配套的原目录')
    mkdirSync(work,{recursive:true,mode:0o700})
    const lines=['STAGE_MYSQL_ROOT','STAGE_DB_PASSWORD','STAGE_REDIS_PASSWORD','STAGE_JWT',
      'STAGE_ADMIN_PASSWORD','TP_SHOWCASE_ID'].map(k=>k+'='+randomBytes(32).toString('hex'))
    writeFileSync(resolve(work,'.env'),lines.join('\n')+'\n',{flag:'wx',mode:0o600})
  }
  const config=Object.fromEntries(read('.showcase/.env').trim().split(/\r?\n/).map(x=>x.split('=')))
  assert(/^[0-9a-f]{64}$/.test(config.TP_SHOWCASE_ID),'请核对本机的演示配置文件')
  if(hasVolume)assert(docker(['volume','inspect',volume,'--format','{{index .Labels "tp.showcase"}}'])===config.TP_SHOWCASE_ID,
    '已有不同目录创建的演示卷。请返回对应目录，保留原有配置')
  if(existing)assert(hasVolume,'无法确认已有演示容器的数据卷')
  if(command==='stop'){
    if(existing){
      const files=has('.showcase/models.yaml')?dc:[...dc.slice(0,-1),resolve(root,'models.yaml')]
      docker([...files,'down','--timeout','20'])
    }
    console.log('备用服务已停止，演示账号和数据卷保留。')
    return
  }
  if(!hasVolume)assert(!has('.showcase/prepared.json')&&!has('.showcase/ready'),'找不到配套的演示卷，请使用全新目录或恢复原卷')
  // The verification stack already uses cores 0–3. Avoid resource contention if both are running.
  const ncpu=Number(docker(['info','--format','{{.NCPU}}']))
  assert(Number.isInteger(ncpu)&&ncpu>=4,'Docker 需要至少 4 个逻辑处理器')
  const isolated=text=>text.replaceAll("cpuset: '0-3'","cpuset: '"+(ncpu-4)+"-"+(ncpu-1)+"'")
  const compose=isolated(read('compose.yaml')).replace('name: teampulse-graduation','name: '+project)
    .replaceAll('tp_qa_graduation','tp_qa_showcase')
    .replace('127.0.0.1:18086:80',port+':80')
    .replace('qa_mysql: {}','qa_mysql:\n    labels:\n      tp.showcase: "'+config.TP_SHOWCASE_ID+'"')
  assert(compose.includes('tp.showcase:')&&compose.includes(port+':80'))
  writeFileSync(resolve(work,'app.yaml'),compose,{mode:0o600})
  writeFileSync(resolve(work,'models.yaml'),isolated(read('models.yaml')),{mode:0o600})
  const stack=JSON.parse(docker([...dc,'config','--format','json']))
  const ports=Object.values(stack.services).flatMap(s=>s.ports||[])
  assert(ports.length===1&&ports[0].host_ip==='127.0.0.1'&&String(ports[0].published)==='18186')
  assert(stack.services.mysql.environment.MYSQL_DATABASE==='tp_qa_showcase'&&stack.networks.default.internal)
  assert(stack.services.backend.environment.LIBRARY_LLM_URL.startsWith('http://127.0.0.1:18992/'))
  if(command==='start'){
    assert(has('app.jar')&&has('dist/index.html'),'请准备编译后的应用和前端')
    for(const line of read('weights.sha256').trim().split(/\r?\n/)){
      const [expected,file]=line.trim().split(/\s+/)
      assert(createHash('sha256').update(readFileSync(resolve(root,file))).digest('hex')===expected,'请核对 '+file)
    }
    for(const image of new Set(Object.values(stack.services).map(s=>s.image))){
      try{docker(['image','inspect',image,'--format','{{.Id}}'])}
      catch{throw Error('缺少镜像 '+image+'。请按说明载入离线镜像包。')}
    }
    console.log('正在启动独立演示服务，请等待数据库、应用与两个本地模型就绪。')
    docker([...dc,'up','-d','--no-build','--pull','never','--wait','--wait-timeout','270'])
  }
  assert(docker([...dc,'port','frontend','80'])===port,'演示端口不匹配')
  const states=docker([...dc,'ps','--format','{{.Health}}']).split(/\r?\n/)
  assert(states.length===6&&states.every(x=>x==='healthy'),'服务还在启动，请稍后执行 check')
  const url='http://'+port
  if(command==='start'&&!has('.showcase/ready')){
    await seed(work,url,config.STAGE_ADMIN_PASSWORD)
    writeFileSync(resolve(work,'ready'),'ok\n',{mode:0o600})
  }
  assert(has('.showcase/ready')&&has('.showcase/本机演示账号.txt'),'尚未完成初始化，请运行 start')
  assert.equal((await fetch(url+'/healthz',{redirect:'error',signal:AbortSignal.timeout(8000)})).status,200)
  console.log('演示就绪  '+url+'/u/library')
  console.log('登录资料  '+resolve(work,'本机演示账号.txt'))
  console.log('演示目录  个人空间 → 演示资料 → 星桥项目')
}
main().catch(e=>{
  // Never print compose output (it can include expanded settings), passwords or bearer tokens.
  const message=e?.code==='ENOENT'?'未找到 Docker，请先启动 Docker Desktop。':
    e?.cmd?'请确认 Docker 运行正常，18186 端口空闲，且没有其他演示实例。':e?.message
  console.error('备用演示未就绪。',String(message||'检查失败').split('\n')[0].replace(/[a-z0-9._-]{28,}/ig,'…'))
  process.exitCode=1
})
