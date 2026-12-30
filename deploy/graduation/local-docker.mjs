import {execFileSync} from 'node:child_process'
import {join} from 'node:path'
import assert from 'node:assert/strict'

// Windows System32 bash starts WSL, whose Docker context may differ from the host.
const bash=process.platform==='win32'?join(process.env.ProgramFiles,'Git','bin','bash.exe'):'bash'
process.env.DOCKER_HOST=execFileSync(bash,['local-docker.sh'],{
  cwd:new URL('.',import.meta.url),windowsHide:true,encoding:'utf8'
}).trimEnd()
delete process.env.DOCKER_CONTEXT

export const run=(...args)=>execFileSync('docker',args,{encoding:'utf8',windowsHide:true}).trim()
export function containerId(service){
  const id=run('ps','-q','--no-trunc','--filter','label=com.docker.compose.project=teampulse-graduation',
    '--filter','label=com.docker.compose.service='+service)
  assert.match(id,/^[0-9a-f]{64}$/)
  return id
}
