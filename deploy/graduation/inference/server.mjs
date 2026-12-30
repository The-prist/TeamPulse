import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'

// Keep the vocabulary in sync with Synthesis.LABELS. Dialogue, summaries and
// planning remain free-form even when an uploaded text mentions classification.
export const categories = ['需求分析','设计文档','交付记录','测试报告','会议纪要','学习笔记','实验记录','其他资料']

// The CPU model owns one mutable sequence. Serialize complete requests, and
// discard abandoned requests before inference. Never log prompts or answers.
export function createModelServer(generate, maxPending = 4) {
  let pending = 0
  let tail = Promise.resolve()
  return createServer(async (req, res) => {
    if (req.url !== '/v1/chat/completions' || req.method !== 'POST') {
      return res.writeHead(404).end()
    }
    if (pending >= maxPending) return res.writeHead(503, { 'Retry-After': '3' }).end()
    pending++
    try {
      req.setEncoding('utf8')
      let raw = ''
      for await (const chunk of req) {
        raw += chunk
        if (raw.length > 128000) return res.writeHead(413).end()
      }
      let messages
      try {
        messages = JSON.parse(raw)?.messages
      } catch {
        return res.writeHead(400).end()
      }
      if (!Array.isArray(messages) || messages.length !== 2 ||
          messages.some(m => typeof m?.content !== 'string' || !m.content.trim())) {
        return res.writeHead(400).end()
      }
      const task = tail.then(async () => {
        if (res.destroyed) return
        const content = await generate(messages[0].content, messages[1].content,
          req.headers['x-teampulse-task'] === 'classify')
        if (res.destroyed) return
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ choices: [{ message: { content } }] }))
      })
      tail = task.catch(() => {})
      await task
    } catch {
      if (!res.destroyed && !res.headersSent) res.writeHead(500).end()
    } finally {
      pending--
    }
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { getLlama, LlamaChatSession } = await import('node-llama-cpp')
  const llama = await getLlama({ gpu: false, build: 'never' })
  const model = await llama.loadModel({ modelPath: process.argv[2] })
  const context = await model.createContext({ contextSize: 4096, threads: 4 })
  const seq = context.getSequence()
  const categoryGrammar = await llama.createGrammar({
    grammar: 'root ::= ' + categories.map(label => JSON.stringify(label)).join(' | ')
  })
  const server = createModelServer(async (systemPrompt, prompt, classify) => {
    await seq.clearHistory()
    const session = new LlamaChatSession({ contextSequence: seq, systemPrompt })
    try {
      const options = { maxTokens: 160, temperature: 0 }
      if (classify) options.grammar = categoryGrammar
      return await session.prompt(prompt, options)
    } finally {
      session.dispose()
    }
  })
  server.listen(Number(process.env.TP_LLM_PORT || 18992), '127.0.0.1', () => console.log('ready'))
}
