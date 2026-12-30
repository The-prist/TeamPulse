import {getLlama} from 'node-llama-cpp'
import {createServer} from 'node:http'
import {createHash} from 'node:crypto'
import {createReadStream} from 'node:fs'

const rawPort=process.env.TP_SEMANTIC_PORT??'18994'
const port=Number(rawPort)
if(!/^\d{1,5}$/.test(rawPort)||port<1||port>65535)throw Error('Invalid TP_SEMANTIC_PORT')
// Change this prefix whenever tokenization, truncation or embedding behavior changes.
const digest=createHash('sha256').update('node-llama-cpp/3.22.5:cpu:ctx512:trim508by10:v1\0')
for await(const bytes of createReadStream(process.argv[2]))digest.update(bytes)
const identity=digest.digest('hex')
const llama=await getLlama({gpu:false,build:'never'})
const model=await llama.loadModel({modelPath:process.argv[2]})
const context=await model.createEmbeddingContext({contextSize:512,threads:4})
const cache=new Map()
async function embed(text){
  const key=createHash('sha256').update(text).digest('hex')
  if(cache.has(key))return cache.get(key)
  while(model.tokenize(text).length>508)text=text.slice(0,-10)
  const vector=await context.getEmbeddingFor(text)
  if(cache.size>=4096)cache.delete(cache.keys().next().value)
  cache.set(key,vector)
  return vector
}
let pending=0
let queue=Promise.resolve()
createServer(async(req,res)=>{
  if(!['/rank','/embed'].includes(req.url)||req.method!=='POST'||req.headers['content-type']!=='application/json'){
    res.writeHead(404).end();return
  }
  if(pending>=4){res.writeHead(503).end();return}
  pending++
  try{
    req.setEncoding('utf8')
    let raw=''
    for await(const part of req){
      raw+=part
      if(raw.length>2000000)throw Error('size')
    }
    const input=JSON.parse(raw)
    const rank=req.url==='/rank'
    const {q}=input
    const passages=rank?input.passages:input.texts
    if((rank&&(typeof q!=='string'||!q.trim()||q.length>120))||!Array.isArray(passages)||passages.length>512||
      passages.some(p=>typeof p!=='string'||!p.trim()||p.length>450))throw Error('input')
    const task=queue.then(async()=>{
      if(res.destroyed)return
      const query=rank?await embed(q):null
      const result=[]
      for(const text of passages){
        if(res.destroyed)return
        const embedding=await embed(text)
        if(rank){
          const score=query.calculateCosineSimilarity(embedding)
          if(!Number.isFinite(score))throw Error('score')
          result.push(score)
        }else{
          const values=Array.from(embedding.vector)
          if(!values.length||values.length>4096||!values.every(Number.isFinite)||
            (result.length&&values.length!==result[0].length))throw Error('vector')
          result.push(values)
        }
      }
      res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(rank?result:{model:identity,vectors:result}))
    })
    queue=task.catch(()=>{})
    await task
  }catch{res.writeHead(400).end()}finally{pending--}
}).listen(port,'127.0.0.1')
