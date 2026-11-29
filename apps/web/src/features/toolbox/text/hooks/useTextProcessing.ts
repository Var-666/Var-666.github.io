import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import type { Options, ProcessResult } from '@/features/toolbox/text/text'
import type { DiffHunk } from '@/features/toolbox/text/text-diff'
import { startTextProcessing } from '../text-processing'

export function useTextProcessing(source: string, options: Options, composing: boolean) {
  const [result, setResult] = useState<ProcessResult>({ text: '', changes: [] })
  const [processing, setProcessing] = useState(false)
  const [failed, setFailed] = useState(false)
  const [diff, setDiff] = useState<DiffHunk[] | null>(null)
  const request = useRef(0)
  useEffect(() => {
    const id = ++request.current
    setFailed(false)
    setDiff(null)
    if (composing) {
      setProcessing(true)
      return
    }
    if (!source) {
      setResult({ text: '', changes: [] })
      setDiff([])
      setProcessing(false)
      return
    }
    setProcessing(true)
    let cancel: (() => void) | undefined
    const timer = setTimeout(() => {
      cancel = startTextProcessing(
        { id, text: source, options },
        () =>
          new Worker(
            /* webpackChunkName: "text.worker" */ new URL(
              '../workers/text.worker.ts',
              import.meta.url,
            ),
            { type: 'module' },
          ),
        {
          onResult: (processed) => {
            if (id !== request.current) return
            setResult(processed)
            setProcessing(false)
            setFailed(false)
          },
          onDiff: (hunks) => {
            if (id === request.current) setDiff(hunks)
          },
          onError: (error) => {
            if (id !== request.current) return
            setFailed(true)
            setDiff(null)
            setProcessing(false)
            toast.error(error)
          },
        },
      )
    }, 180)
    return () => {
      clearTimeout(timer)
      cancel?.()
    }
  }, [source, options, composing])
  return { result, processing, failed, diff, request }
}
