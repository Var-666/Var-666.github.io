import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog'
import {
  identifyFile,
  intakeTasks,
  prepareTransfer,
  taskLimit,
  fileKindLabel,
  validateIntakeFiles,
  type IdentifiedFile,
} from './file-intake'
import type { IntakeInput, NewTransfer } from './tool-transfer'

export function FileIntakeDialog({
  input,
  onClose,
  onChoose,
  onReplaceFiles,
}: {
  input: IntakeInput | null
  onClose: () => void
  onChoose: (value: NewTransfer) => void
  onReplaceFiles: (files: File[]) => void
}) {
  const picker = useRef<HTMLInputElement>(null)
  const retry = useRef<HTMLButtonElement>(null)
  const [result, setResult] = useState<{
    input: IntakeInput
    files: IdentifiedFile[]
    error: string
  } | null>(null)
  const working = !!input && result?.input !== input
  const identified = result?.input === input ? result.files : []
  const error = result?.input === input ? result.error : ''
  useEffect(() => {
    if (!input) {
      setResult(null)
      return
    }
    let cancelled = false
    ;(async () => {
      try {
        validateIntakeFiles(input.files)
        const values = await Promise.all(input.files.map(identifyFile))
        if (!cancelled) setResult({ input, files: values, error: '' })
      } catch (error) {
        if (!cancelled)
          setResult({
            input,
            files: [],
            error: error instanceof Error ? error.message : '无法识别文件。',
          })
      }
    })()
    return () => {
      cancelled = true
    }
  }, [input])
  return (
    <Dialog
      open={!!input}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <DialogContent
        className="intake-dialog z-[60]"
        onPointerDownOutside={(event) => {
          // Exit animations keep the old layer alive. Radix dispatches its
          // outside pointerdown on click, after ContinueWith opens a new intake.
          const target = event.detail.originalEvent.target
          if (target instanceof Element && target.closest('[data-tool-transfer-trigger="true"]')) {
            event.preventDefault()
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>你想做什么？</DialogTitle>
          <DialogDescription>
            {working || error ? input?.files.length : identified.length} 个文件 · 全程本地处理
          </DialogDescription>
        </DialogHeader>
        <div className="intake-scroll">
          {working && <p role="status">正在识别文件…</p>}
          {error && <p role="alert">{error}</p>}
          <ul className="intake-file-list">
            {identified.map((entry, index) => (
              <li key={index}>
                <span>
                  {entry.file.name}
                  <small>
                    {fileKindLabel(entry.kind)}
                    {entry.note ? ` · ${entry.note}` : ''}
                  </small>
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`移除待处理文件 ${entry.file.name}`}
                  onClick={() => {
                    setResult((previous) =>
                      previous && previous.input === input
                        ? { ...previous, files: previous.files.filter((_, i) => i !== index) }
                        : previous,
                    )
                    if (identified.length === 1) requestAnimationFrame(() => retry.current?.focus())
                  }}
                >
                  移除
                </Button>
              </li>
            ))}
          </ul>
          {!working && !identified.length && (
            <div className="space-y-3">
              {!error && <p role="status">没有待处理文件，可以重新选择。</p>}
              <Button ref={retry} variant="outline" onClick={() => picker.current?.click()}>
                重新选择文件
              </Button>
            </div>
          )}
          <input
            ref={picker}
            type="file"
            multiple
            tabIndex={-1}
            className="sr-only"
            aria-label="重新选择待处理文件"
            onChange={(event) => {
              const files = Array.from(event.target.files ?? [])
              event.target.value = ''
              if (files.length) onReplaceFiles(files)
            }}
          />
          <div className="intake-tasks">
            {input?.text !== undefined && (
              <Button
                variant="outline"
                onClick={() => onChoose({ target: 'text', text: input.text, preset: 'pdf' })}
              >
                整理提取的文字
              </Button>
            )}
            {intakeTasks(identified).map((task) => {
              const limit = taskLimit(task, identified)
              return (
                <Button
                  key={task.id}
                  variant="outline"
                  disabled={!!limit}
                  title={limit || undefined}
                  onClick={() => onChoose(prepareTransfer(task, identified))}
                >
                  {task.title}
                  {limit && <small>{limit}</small>}
                </Button>
              )
            })}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
