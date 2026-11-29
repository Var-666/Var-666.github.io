import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { Worker } from 'node:worker_threads'
import { baseOptions } from './text'
import type { TextProcessingResponse } from './text-processing'

// 用实际 Worker 处理入口验证消息顺序；隔离线程使无预算 diff 的回归也能被硬中止。
test('一万个全角字符的慢例先交付正文，再在预算内省略高亮', async () => {
  const worker = new Worker(
    `
      const { parentPort, workerData } = require('node:worker_threads')
      require(workerData.registerPath).register()
      globalThis.self = {
        postMessage: (data) => parentPort.postMessage(data),
        set onmessage(handler) { parentPort.on('message', data => handler({ data })) },
      }
      require(workerData.modulePath)
    `,
    {
      eval: true,
      workerData: {
        registerPath: createRequire(import.meta.url).resolve('tsx/cjs/api'),
        modulePath: fileURLToPath(new URL('./workers/text.worker.ts', import.meta.url)),
      },
    },
  )
  const messages: TextProcessingResponse[] = []
  const started = performance.now()
  try {
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('文本 Worker 超过 3 秒未完成')), 3_000)
      worker.once('error', (error) => {
        clearTimeout(timeout)
        reject(error)
      })
      worker.on('message', (message: TextProcessingResponse) => {
        messages.push(message)
        if ('diff' in message || 'error' in message) {
          clearTimeout(timeout)
          resolve()
        }
      })
      worker.postMessage({
        id: 9,
        text: 'Ａ'.repeat(10_000),
        options: { ...baseOptions, fullwidth: true },
      })
    })
    assert.equal(messages.length, 2)
    assert.ok('result' in messages[0], '正文消息必须先于高亮消息')
    if ('result' in messages[0]) {
      assert.equal(messages[0].result.text, 'A'.repeat(10_000))
      assert.ok(messages[0].result.changes.some((change) => change.count === 10_000))
    }
    assert.deepEqual(messages[1], { id: 9, diff: null })
    assert.ok(performance.now() - started < 3_000)
  } finally {
    await worker.terminate()
  }
})
