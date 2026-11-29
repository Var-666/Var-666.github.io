// 整理前后差异计算：先用行级对齐找出增删块，再对「替换块」做字符级细化，
// 得到两侧高亮所需的精确字符范围。纯函数，运行在文本处理 Worker 中。
import { diffChars, diffLines } from 'diff'

export type DiffRange = { start: number; end: number }
export type DiffHunk = {
  id: number
  kind: 'add' | 'remove' | 'replace'
  /** 原文中的范围；add 时 start === end 表示插入点 */
  source: DiffRange
  /** 结果中的范围；remove 时 start === end */
  result: DiffRange
  /** 原文一侧被删除或替换掉的字符范围 */
  sourceRuns: DiffRange[]
  /** 结果一侧新增的字符范围 */
  resultRuns: DiffRange[]
}

// 字符上限保留；行级对齐与所有字符级细化共用时间、编辑量预算。
// diff 的 timeout 不覆盖分词等全部工作，因此调用前后也核对总截止时间。
export const DIFF_MAX_CHARS = 200_000
export const DIFF_TIMEOUT_MS = 150
export const DIFF_MAX_EDIT_LENGTH = 2_000

type DiffBudget = { deadline: number; edits: number }
function remainingBudget(budget: DiffBudget) {
  const timeout = budget.deadline - performance.now()
  return timeout > 0 ? { timeout, maxEditLength: budget.edits } : null
}

export function textDiff(source: string, result: string): DiffHunk[] | null {
  if (source.length + result.length > DIFF_MAX_CHARS) return null
  if (source === result) return []
  const budget: DiffBudget = {
    deadline: performance.now() + DIFF_TIMEOUT_MS,
    edits: DIFF_MAX_EDIT_LENGTH,
  }
  const options = remainingBudget(budget)
  if (!options) return null
  const lines = diffLines(source, result, options)
  if (!lines) return null
  for (const part of lines) if (part.added || part.removed) budget.edits -= part.count
  const hunks: DiffHunk[] = []
  let sourceOffset = 0
  let resultOffset = 0
  let pendingRemoved = ''
  let pendingAdded = ''
  let pendingSourceStart = 0
  let pendingResultStart = 0

  const flush = (): boolean => {
    const oldText = pendingRemoved
    const newText = pendingAdded
    pendingRemoved = ''
    pendingAdded = ''
    if (oldText === newText) return true
    const hunk: DiffHunk = {
      id: hunks.length + 1,
      kind: oldText && newText ? 'replace' : oldText ? 'remove' : 'add',
      source: { start: pendingSourceStart, end: pendingSourceStart + oldText.length },
      result: { start: pendingResultStart, end: pendingResultStart + newText.length },
      sourceRuns: [],
      resultRuns: [],
    }
    if (hunk.kind === 'remove') {
      hunk.sourceRuns = [hunk.source]
    } else if (hunk.kind === 'add') {
      hunk.resultRuns = [hunk.result]
    } else {
      if (!refine(hunk, oldText, newText, budget)) return false
      // 行级不同但字符级全同（例如仅换行归属差异）时无需标注
      if (!hunk.sourceRuns.length && !hunk.resultRuns.length) return true
      // 按字符级结果修正语义：只有一侧有变化的「替换」实际是行内插入或行内删除
      if (!hunk.sourceRuns.length) hunk.kind = 'add'
      else if (!hunk.resultRuns.length) hunk.kind = 'remove'
    }
    hunks.push(hunk)
    return true
  }

  for (const part of lines) {
    if (!remainingBudget(budget)) return null
    if (!part.added && !part.removed) {
      if (!flush()) return null
      sourceOffset += part.value.length
      resultOffset += part.value.length
      continue
    }
    if (!pendingRemoved && !pendingAdded) {
      pendingSourceStart = sourceOffset
      pendingResultStart = resultOffset
    }
    if (part.removed) {
      pendingRemoved += part.value
      sourceOffset += part.value.length
    } else {
      pendingAdded += part.value
      resultOffset += part.value.length
    }
  }
  if (!flush() || !remainingBudget(budget)) return null
  return hunks
}

// 将替换块的旧文与新文做字符级对比，换算回全文坐标
function refine(hunk: DiffHunk, oldText: string, newText: string, budget: DiffBudget): boolean {
  const options = remainingBudget(budget)
  if (!options) return false
  const chars = diffChars(oldText, newText, options)
  if (!chars || !remainingBudget(budget)) return false
  let oldOffset = 0
  let newOffset = 0
  const push = (runs: DiffRange[], start: number, length: number) => {
    const last = runs[runs.length - 1]
    const range = { start, end: start + length }
    // 相邻的同侧变更合并，减少渲染节点
    if (last && last.end === range.start) last.end = range.end
    else runs.push(range)
  }
  for (const part of chars) {
    if (part.added || part.removed) budget.edits -= part.count
    if (!part.added && !part.removed) {
      oldOffset += part.value.length
      newOffset += part.value.length
    } else if (part.removed) {
      push(hunk.sourceRuns, hunk.source.start + oldOffset, part.value.length)
      oldOffset += part.value.length
    } else {
      push(hunk.resultRuns, hunk.result.start + newOffset, part.value.length)
      newOffset += part.value.length
    }
  }
  return !!remainingBudget(budget)
}
