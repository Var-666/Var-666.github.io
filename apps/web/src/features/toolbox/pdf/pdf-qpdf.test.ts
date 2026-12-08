import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { EncryptedPdfError, loadOrganizablePdf } from './pdf-organize'
import { processPdfLocal } from './pdf-qpdf'

test('独立pypdf生成的AES-256文件被识别为加密，不冒充可读文档', async () => {
  const bytes = readFileSync(new URL('../../../../e2e/fixtures/encrypted.pdf', import.meta.url))
  await assert.rejects(loadOrganizablePdf(new Uint8Array(bytes)), EncryptedPdfError)
})
test('qpdf入口在启动Worker前拒绝过大输入与异常密码', async () => {
  await assert.rejects(processPdfLocal(new Blob(), 'decrypt'), /不能为空/)
  await assert.rejects(
    processPdfLocal(new Blob([new Uint8Array(20 * 1024 * 1024 + 1)]), 'decrypt'),
    /20 MB/,
  )
  await assert.rejects(processPdfLocal(new Blob(['%PDF']), 'decrypt', 'bad\npassword'), /换行/)
  await assert.rejects(processPdfLocal(new Blob(['%PDF']), 'decrypt', 'x'.repeat(1025)), /1024/)
})

test('qpdf取消终止当前Worker并清理回调，迟到消息不影响下一任务', async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'Worker')
  const instances: FakeWorker[] = []
  let onStart: (() => void) | undefined
  class FakeWorker {
    onerror: ((event: Event) => void) | null = null
    onmessage: ((event: MessageEvent<{ bytes: ArrayBuffer; error?: string }>) => void) | null = null
    terminated = 0
    constructor() {
      instances.push(this)
      onStart?.()
    }
    postMessage() {}
    terminate() {
      this.terminated++
    }
  }
  Object.defineProperty(globalThis, 'Worker', { configurable: true, value: FakeWorker })
  try {
    const controller = new AbortController()
    const started = new Promise<void>((resolve) => {
      onStart = resolve
    })
    const pending = processPdfLocal(new Blob(['%PDF']), 'compress', '', controller.signal)
    const rejected = assert.rejects(
      pending,
      (error: unknown) => error instanceof DOMException && error.name === 'AbortError',
    )
    await started
    const late = instances[0].onmessage!
    controller.abort()
    await rejected
    assert.equal(instances[0].terminated, 1)
    assert.equal(instances[0].onmessage, null)
    assert.equal(instances[0].onerror, null)
    late({ data: { bytes: new TextEncoder().encode('late').buffer } } as MessageEvent<{
      bytes: ArrayBuffer
    }>)

    const nextController = new AbortController()
    const nextStarted = new Promise<void>((resolve) => {
      onStart = resolve
    })
    const next = processPdfLocal(new Blob(['%PDF']), 'decrypt', '', nextController.signal)
    await nextStarted
    instances[1].onmessage!({
      data: { bytes: new TextEncoder().encode('%PDF-next').buffer },
    } as MessageEvent<{ bytes: ArrayBuffer }>)
    assert.equal(await (await next).text(), '%PDF-next')
    assert.equal(instances[1].terminated, 1)
    nextController.abort()
    assert.equal(instances[1].terminated, 1)
  } finally {
    if (previous) Object.defineProperty(globalThis, 'Worker', previous)
    else Reflect.deleteProperty(globalThis, 'Worker')
  }
})

test('qpdf在读取尚未完成时取消，不再启动Worker', async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'Worker')
  let started = false
  Object.defineProperty(globalThis, 'Worker', {
    configurable: true,
    value: class {
      constructor() {
        started = true
      }
    },
  })
  try {
    let release!: (value: ArrayBuffer) => void
    const file = new Blob(['%PDF'])
    file.arrayBuffer = () =>
      new Promise<ArrayBuffer>((resolve) => {
        release = resolve
      })
    const controller = new AbortController()
    const pending = processPdfLocal(file, 'compress', '', controller.signal)
    const rejected = assert.rejects(
      pending,
      (error: unknown) => error instanceof DOMException && error.name === 'AbortError',
    )
    controller.abort()
    release(new TextEncoder().encode('%PDF').buffer)
    await rejected
    assert.equal(started, false)
  } finally {
    if (previous) Object.defineProperty(globalThis, 'Worker', previous)
    else Reflect.deleteProperty(globalThis, 'Worker')
  }
})
