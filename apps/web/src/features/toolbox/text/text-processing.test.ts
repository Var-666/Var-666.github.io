import test from 'node:test'
import assert from 'node:assert/strict'
import { baseOptions, type ProcessResult } from './text'
import type { DiffHunk } from './text-diff'
import {
  startTextProcessing,
  TEXT_PROCESSING_ERROR,
  TEXT_PROCESSING_TIMEOUT_MS,
  TEXT_THREAD_ERROR,
  type TextProcessingRequest,
  type TextProcessingResponse,
} from './text-processing'

function fixture(id = 1, throwOnPost = false) {
  const results: ProcessResult[] = []
  const diffs: (DiffHunk[] | null)[] = []
  const errors: string[] = []
  const sent: TextProcessingRequest[] = []
  let terminated = 0
  const worker = {
    onmessage: null as ((event: MessageEvent<TextProcessingResponse>) => void) | null,
    onerror: null as ((event: ErrorEvent) => void) | null,
    onmessageerror: null as ((event: MessageEvent) => void) | null,
    postMessage: (job: TextProcessingRequest) => {
      if (throwOnPost) throw new Error('post failed')
      sent.push(job)
    },
    terminate: () => terminated++,
  }
  const cancel = startTextProcessing({ id, text: ' Ａ ', options: baseOptions }, () => worker, {
    onResult: (value) => results.push(value),
    onDiff: (value) => diffs.push(value),
    onError: (value) => errors.push(value),
  })
  return {
    worker,
    cancel,
    results,
    diffs,
    errors,
    sent,
    terminated: () => terminated,
    emit: (data: TextProcessingResponse) =>
      worker.onmessage?.(new MessageEvent('message', { data })),
  }
}
const processed: ProcessResult = { text: 'A', changes: [{ label: '转换全角字符', count: 1 }] }

test('正文立即交付，高亮另行交付；完成后清理线程和截止计时', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const job = fixture()
  t.after(job.cancel)
  assert.equal(job.sent.length, 1)
  job.emit({ id: 1, result: processed })
  assert.deepEqual(job.results, [processed])
  assert.deepEqual(job.diffs, [])
  assert.equal(job.terminated(), 0)
  job.emit({ id: 1, diff: [] })
  assert.deepEqual(job.diffs, [[]])
  assert.equal(job.terminated(), 1)
  t.mock.timers.tick(TEXT_PROCESSING_TIMEOUT_MS)
  assert.deepEqual(job.errors, [])
  assert.equal(job.terminated(), 1)
})

test('取消会终止计算并忽略已排队旧回调，新任务正常恢复', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const old = fixture()
  const queued = old.worker.onmessage
  old.cancel()
  old.cancel()
  assert.equal(old.terminated(), 1)
  queued?.(new MessageEvent('message', { data: { id: 1, result: processed } }))
  assert.deepEqual(old.results, [])
  const next = fixture(2)
  t.after(next.cancel)
  next.emit({ id: 1, result: processed })
  assert.deepEqual(next.results, [])
  next.emit({ id: 2, result: processed })
  next.emit({ id: 2, diff: [] })
  t.mock.timers.tick(TEXT_PROCESSING_TIMEOUT_MS)
  assert.deepEqual(next.results, [processed])
  assert.deepEqual([...old.errors, ...next.errors], [])
})

test('未返回正文的任务硬超时后终止、报告原错误，后续任务可恢复', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const hung = fixture()
  t.after(hung.cancel)
  t.mock.timers.tick(TEXT_PROCESSING_TIMEOUT_MS - 1)
  assert.equal(hung.terminated(), 0)
  t.mock.timers.tick(1)
  assert.equal(hung.terminated(), 1)
  assert.deepEqual(hung.errors, [TEXT_THREAD_ERROR])
  const next = fixture(2)
  t.after(next.cancel)
  next.emit({ id: 2, result: processed })
  next.emit({ id: 2, diff: null })
  assert.deepEqual(next.results, [processed])
  assert.deepEqual(next.errors, [])
})

test('正文已返回时卡住的高亮会被终止，保留成功正文', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const job = fixture()
  t.after(job.cancel)
  job.emit({ id: 1, result: processed })
  t.mock.timers.tick(TEXT_PROCESSING_TIMEOUT_MS)
  assert.equal(job.terminated(), 1)
  assert.deepEqual(job.results, [processed])
  assert.deepEqual(job.diffs, [null])
  assert.deepEqual(job.errors, [])
})

for (const kind of ['error', 'messageerror', 'post'] as const) {
  test(`${kind} 异常会清理线程并通过无差异降级返回正文`, (t) => {
    const job = fixture(1, kind === 'post')
    t.after(job.cancel)
    if (kind === 'error') job.worker.onerror?.({} as ErrorEvent)
    if (kind === 'messageerror') job.worker.onmessageerror?.(new MessageEvent('messageerror'))
    assert.equal(job.terminated(), 1)
    assert.equal(job.results[0]?.text, 'Ａ')
    assert.deepEqual(job.diffs, [null])
    assert.deepEqual(job.errors, [])
  })
}

test('正文处理失败时清理线程并保留原错误', (t) => {
  const job = fixture()
  t.after(job.cancel)
  job.emit({ id: 1, error: TEXT_PROCESSING_ERROR })
  assert.equal(job.terminated(), 1)
  assert.deepEqual(job.results, [])
  assert.deepEqual(job.errors, [TEXT_PROCESSING_ERROR])
})

test('高亮阶段线程异常仅省略高亮', (t) => {
  const job = fixture()
  t.after(job.cancel)
  job.emit({ id: 1, result: processed })
  job.worker.onerror?.({} as ErrorEvent)
  assert.equal(job.terminated(), 1)
  assert.deepEqual(job.results, [processed])
  assert.deepEqual(job.diffs, [null])
  assert.deepEqual(job.errors, [])
})

test('无法创建 Worker 时大面积全角转换仍返回正文，主线程省略差异', () => {
  const results: ProcessResult[] = []
  const diffs: (DiffHunk[] | null)[] = []
  const errors: string[] = []
  const cancel = startTextProcessing(
    { id: 1, text: 'Ａ'.repeat(10_000), options: { ...baseOptions, fullwidth: true } },
    () => {
      throw new Error('Worker unavailable')
    },
    {
      onResult: (value) => results.push(value),
      onDiff: (value) => diffs.push(value),
      onError: (value) => errors.push(value),
    },
  )
  cancel()
  assert.equal(results[0]?.text, 'A'.repeat(10_000))
  assert.deepEqual(diffs, [null])
  assert.deepEqual(errors, [])
})

test('主线程降级整理本身抛错时保留既有失败提示', () => {
  const options = Object.defineProperty({ ...baseOptions }, 'fullwidth', {
    get: () => {
      throw new Error('processing failed')
    },
  })
  const errors: string[] = []
  startTextProcessing(
    { id: 1, text: 'Ａ', options },
    () => {
      throw new Error('Worker unavailable')
    },
    {
      onResult: () => assert.fail('失败时不应返回成功正文'),
      onDiff: () => assert.fail('失败时不应返回高亮'),
      onError: (value) => errors.push(value),
    },
  )()
  assert.deepEqual(errors, [TEXT_PROCESSING_ERROR])
})
