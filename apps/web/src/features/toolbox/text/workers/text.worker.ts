import { processText, type ProcessResult } from '../text'
import { textDiff } from '../text-diff'
import {
  TEXT_PROCESSING_ERROR,
  type TextProcessingRequest,
  type TextProcessingResponse,
} from '../text-processing'

const reply = (message: TextProcessingResponse) => self.postMessage(message)
self.onmessage = (event: MessageEvent<TextProcessingRequest>) => {
  const { id, text, options } = event.data
  let result: ProcessResult
  try {
    result = processText(text, options)
  } catch {
    reply({ id, error: TEXT_PROCESSING_ERROR })
    return
  }
  // 整理结果不等待可选高亮，差异超时或线程终止也不影响已返回的正文。
  reply({ id, result })
  reply({ id, diff: textDiff(text, result.text) })
}
