import {getLlama,LlamaChatSession} from 'node-llama-cpp'
import http from 'node:http'
const llama=await getLlama({gpu:false,build:'never'})
const model=await llama.loadModel({modelPath:process.argv[2]})
const context=await model.createContext({contextSize:4096,threads:4})
const seq=context.getSequence()
let busy=false
http.createServer(async(req,res)=>{
 if(req.url!='/v1/chat/completions'||req.method!='POST'||busy){res.writeHead(503);return res.end()}
 busy=true
 try{
 let body='';for await(const c of req)body+=c
 const {messages}=JSON.parse(body)
 await seq.clearHistory()
 const s=new LlamaChatSession({contextSequence:seq,systemPrompt:messages[0].content})
 const content=await s.prompt(messages[1].content,{maxTokens:160,temperature:0})
 res.setHeader('Content-Type','application/json');res.end(JSON.stringify({choices:[{message:{content}}]}))
 s.dispose()
 }catch(e){console.error(e.message);res.writeHead(500);res.end()}finally{busy=false}
}).listen(18992,'127.0.0.1',()=>console.log('ready'))
