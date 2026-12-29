import {getLlama} from 'node-llama-cpp'
import {createServer} from 'node:http'
import {createHash} from 'node:crypto'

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
  if(req.url!='/rank'||req.method!=='POST'||req.headers['content-type']!=='application/json'){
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
    const {q,passages}=JSON.parse(raw)
    if(typeof q!=='string'||!q.trim()||q.length>120||!Array.isArray(passages)||passages.length>512||
      passages.some(p=>typeof p!=='string'||!p.trim()||p.length>450))throw Error('input')
    const task=queue.then(async()=>{
      const query=await embed(q)
      const scores=[]
      for(const text of passages){
        if(res.destroyed)return
        scores.push(query.calculateCosineSimilarity(await embed(text)))
      }
      res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(scores))
    })
    queue=task.catch(()=>{})
    await task
  }catch{res.writeHead(400).end()}finally{pending--}
}).listen(18994,'127.0.0.1')
