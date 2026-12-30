// Only reads allowlisted cgroup counters and Docker fields. Never print inspect JSON.
import {execFileSync} from 'node:child_process'
import {strict as assert} from 'node:assert'
const run=(...args)=>execFileSync('docker',args,{encoding:'utf8',windowsHide:true}).trim()
const limits={mysql:768,redis:96,backend:768,frontend:64,qwen:816,semantic:272}
const rows=[]
for (const [service,expected] of Object.entries(limits)){
 const id=run('ps','-q','--no-trunc','--filter','label=com.docker.compose.project=teampulse-graduation','--filter','label=com.docker.compose.service='+service)
 assert.match(id,/^[0-9a-f]{64}$/)
 const meta=run('inspect','--format','{{.HostConfig.CpusetCpus}} {{.HostConfig.Memory}} {{.HostConfig.MemorySwap}} {{.State.OOMKilled}} {{.RestartCount}} {{.State.Health.Status}}',id)
 assert.equal(meta,'0-3 '+expected*1048576+' '+expected*1048576+' false 0 healthy',service+' '+meta)
 const stats=run('exec',id,'cat','/sys/fs/cgroup/memory.peak','/sys/fs/cgroup/memory.events')
 const bytes=Number(stats.split('\n')[0])
 assert.ok(bytes>0 && bytes<=expected*1048576)
 assert.match(stats,/^oom_kill 0$/m)
 rows.push({service,cpus:'0-3',limitMiB:expected,peakMiB:Math.round(bytes/104857.6)/10,oomKills:0,healthy:true,restarts:0})
}
console.log(JSON.stringify({at:new Date().toISOString(),budgetMiB:rows.reduce((s,r)=>s+r.limitMiB,0),rows},null,2))
