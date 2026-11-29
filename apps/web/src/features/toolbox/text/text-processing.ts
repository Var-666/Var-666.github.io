import { processText, type Options, type ProcessResult } from './text'
import type { DiffHunk } from './text-diff'

export type TextProcessingRequest = { id: number; text: string; options: Options }
export type TextProcessingResponse =
  | { id: number; result: ProcessResult }
  | { id: number; diff: DiffHunk[] | null }
  | { id: number; error: string }

type TextProcessingWorker = {
  postMessage: (job: TextProcessingRequest) => void
  terminate: () => void
  onmessage: ((event: MessageEvent<TextProcessingResponse>) => void) | null
  onerror: ((event: ErrorEvent) => void) | null
  onmessageerror: ((event: MessageEvent) => void) | null
}

type Callbacks = {
  onResult: (result: ProcessResult) => void
  onDiff: (diff: DiffHunk[] | null) => void
  onError: (error: string) => void
}

export const TEXT_PROCESSING_TIMEOUT_MS = 5_000
export const TEXT_PROCESSING_ERROR = '文字处理失败，请减少文本长度后重试。'
export const TEXT_THREAD_ERROR = '处理线程暂时不可用，请修改文字重试，或刷新页面。'

// 每项任务拥有自己的 Worker；取消和截止时间都通过 terminate 中断同步计算。
// 工厂由客户端 effect 提供，模块加载时不访问浏览器 API。
export function startTextProcessing(
  job: TextProcessingRequest,
  createWorker: () => TextProcessingWorker,
  callbacks: Callbacks,
): () => void {
  // 无 Worker 时保留整理功能，主线程不再计算差异。
  const fallback = (error = TEXT_PROCESSING_ERROR) => {
    let result: ProcessResult
    try {
      result = processText(job.text, job.options)
    } catch {
      callbacks.onError(error)
      return
    }
    callbacks.onResult(result)
    callbacks.onDiff(null)
  }
  let worker: TextProcessingWorker
  try {
    worker = createWorker()
  } catch {
    fallback()
    return () => {}
  }

  let stopped = false
  let hasResult = false
  const stop = () => {
    if (stopped) return
    stopped = true
    clearTimeout(timeout)
    worker.onmessage = null
    worker.onerror = null
    worker.onmessageerror = null
    worker.terminate()
  }
  const fail = (error: string, allowFallback = false) => {
    if (stopped) return
    stop()
    // 正文已返回时，超时或错误仅省略可选的高亮。
    if (hasResult) callbacks.onDiff(null)
    else if (allowFallback) fallback(error)
    else callbacks.onError(error)
  }
  worker.onmessage = ({ data }) => {
    if (stopped || data.id !== job.id) return
    if ('error' in data) fail(data.error)
    else if ('result' in data) {
      hasResult = true
      callbacks.onResult(data.result)
    } else if (hasResult) {
      stop()
      callbacks.onDiff(data.diff)
    }
  }
  worker.onerror = () => fail(TEXT_THREAD_ERROR, true)
  worker.onmessageerror = () => fail(TEXT_THREAD_ERROR, true)
  // 硬超时不降级：不能把可能卡住的正文处理搬到主线程。
  const timeout = setTimeout(() => fail(TEXT_THREAD_ERROR), TEXT_PROCESSING_TIMEOUT_MS)
  try {
    worker.postMessage(job)
  } catch {
    fail(TEXT_THREAD_ERROR, true)
  }
  return stop
}
