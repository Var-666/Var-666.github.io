export async function processPdfLocal(
  file: Blob,
  mode: 'decrypt' | 'compress',
  password = '',
  signal?: AbortSignal,
) {
  signal?.throwIfAborted()
  const limit = mode === 'decrypt' ? 20 : 100
  if (!file.size || file.size > limit * 1024 * 1024)
    throw new Error(`PDF 不能为空，且不超过 ${limit} MB。`)
  if (password.length > 1024 || /[\r\n\0]/.test(password))
    throw new Error('密码最多 1024 字符，不支持换行或空字符。')
  const bytes = await file.arrayBuffer()
  signal?.throwIfAborted()
  return new Promise<Blob>((resolve, reject) => {
    const worker = new Worker(
      /* webpackChunkName: "qpdf.worker" */ new URL('./workers/qpdf.worker.ts', import.meta.url),
      { type: 'module' },
    )
    let settled = false
    const stop = () => {
      clearTimeout(timeout)
      signal?.removeEventListener('abort', abort)
      worker.onmessage = null
      worker.onerror = null
      worker.terminate()
    }
    const fail = (error: unknown) => {
      if (settled) return
      settled = true
      stop()
      reject(error)
    }
    const abort = () => fail(signal?.reason ?? new DOMException('已取消 PDF 处理。', 'AbortError'))
    const timeout = setTimeout(() => {
      fail(new Error('PDF 处理超过 30 秒，已停止，请减少页面或文件大小。'))
    }, 30_000)
    signal?.addEventListener('abort', abort, { once: true })
    if (signal?.aborted) {
      abort()
      return
    }
    worker.onerror = () => fail(new Error('PDF 处理器加载失败，请刷新或完成离线准备后重试。'))
    worker.onmessage = ({ data }: MessageEvent<{ error?: string; bytes: ArrayBuffer }>) => {
      if (settled) return
      if (signal?.aborted) {
        abort()
        return
      }
      if (data.error) {
        fail(new Error(data.error))
        return
      }
      settled = true
      stop()
      resolve(new Blob([data.bytes], { type: 'application/pdf' }))
    }
    try {
      worker.postMessage({ bytes, mode, password }, [bytes])
    } catch {
      fail(new Error('无法传递 PDF，请重试。'))
    }
  })
}
