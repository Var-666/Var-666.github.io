import test from 'node:test'
import assert from 'node:assert/strict'
import { unzipSync } from 'fflate'
import { createRequire } from 'node:module'
import { imagesToPdf, packOutputs } from './file-media'
import { pdfSheetGeometry, type PdfSheetSize } from './media-options'

// PDF.js ships this optional Node canvas backend; use it for actual JPEG/PDF pixel regressions.
const require = createRequire(import.meta.url)
type CanvasRuntime = {
  createCanvas: (width: number, height: number) => HTMLCanvasElement
  loadImage: (bytes: Buffer) => Promise<{ width: number; height: number }>
  DOMMatrix: typeof DOMMatrix
  Path2D: typeof Path2D
  ImageData: typeof ImageData
}
let canvasRuntime: CanvasRuntime | undefined
try {
  canvasRuntime = createRequire(require.resolve('pdfjs-dist/package.json'))('@napi-rs/canvas')
} catch {
  // Report an explicit skip when PDF.js's optional native backend is unavailable.
}

test('multi-page and multi-table export packs every named output without altering bytes', async () => {
  const output = await packOutputs(
    [
      { name: '表.page-1.png', blob: new Blob([new Uint8Array([137, 80, 78, 71])]) },
      { name: '表.table-1.csv', blob: new Blob(['\uFEFF编号\r\n001']) },
    ],
    'result.zip',
  )
  assert.equal(output.name, 'result.zip')
  assert.equal(output.blob.type, 'application/zip')
  const files = unzipSync(new Uint8Array(await output.blob.arrayBuffer()))
  assert.deepEqual([...files['表.page-1.png']], [137, 80, 78, 71])
  assert.deepEqual(files['表.table-1.csv'], new TextEncoder().encode('\uFEFF编号\r\n001'))
})
test('archive rejects oversized output before reading its bytes', async () => {
  const blob = { size: 101 * 1024 * 1024 } as Blob
  await assert.rejects(packOutputs([{ name: 'big.png', blob }], 'big.zip'), /100 MB/)
})

test('reserved object key cannot silently disappear from the archive', async () => {
  await assert.rejects(
    packOutputs([{ name: '__proto__', blob: new Blob(['content']) }], 'renamed.zip'),
    /文件名/,
  )
})

test('packing consumes generators only up to the byte boundary and preserves duplicate named files', async () => {
  let generated = 0,
    reads = 0
  function* tooBig() {
    for (let index = 0; index < 3; index++) {
      generated++
      yield {
        name: `${index}.txt`,
        blob: {
          size: 60 * 1024 * 1024,
          arrayBuffer: async () => {
            reads++
            return new ArrayBuffer(1)
          },
        } as Blob,
      }
    }
  }
  await assert.rejects(packOutputs(tooBig(), 'large.zip'), /100 MB/)
  assert.equal(generated, 2)
  assert.equal(reads, 1)
  const output = await packOutputs(
    [
      { name: 'same.txt', blob: new Blob(['one']) },
      { name: 'SAME.TXT', blob: new Blob(['two']) },
      { name: 'same (2).txt', blob: new Blob(['three']) },
    ],
    'names.zip',
  )
  const entries = unzipSync(new Uint8Array(await output.blob.arrayBuffer()))
  assert.deepEqual(Object.keys(entries), ['same.txt', 'SAME (2).TXT', 'same (2) (2).txt'])
  assert.deepEqual(
    Object.values(entries).map((bytes) => new TextDecoder().decode(bytes)),
    ['one', 'two', 'three'],
  )
  assert.deepEqual(
    output.parts!.map((part) => part.name),
    Object.keys(entries),
  )
})

test('packing respects cancellation before reading and ignores the pending file without reading the next', async () => {
  const cancelled = new AbortController()
  cancelled.abort()
  await assert.rejects(packOutputs([], 'cancelled.zip', cancelled.signal), { name: 'AbortError' })

  const controller = new AbortController()
  let release = () => {}
  let entered = () => {}
  let nextReads = 0
  const started = new Promise<void>((resolve) => {
    entered = resolve
  })
  const gate = new Promise<ArrayBuffer>((resolve) => {
    release = () => resolve(new Uint8Array([1, 2, 3]).buffer)
  })
  const first = new Blob(['one'])
  const second = new Blob(['two'])
  Object.defineProperty(first, 'arrayBuffer', {
    value: async () => {
      entered()
      return gate
    },
  })
  Object.defineProperty(second, 'arrayBuffer', {
    value: async () => {
      nextReads++
      return new Uint8Array([4]).buffer
    },
  })
  const packing = packOutputs(
    [
      { name: 'one.txt', blob: first },
      { name: 'two.txt', blob: second },
    ],
    'cancelled.zip',
    controller.signal,
  )
  const rejected = assert.rejects(packing, { name: 'AbortError' })
  await started
  controller.abort()
  release()
  await rejected
  assert.equal(nextReads, 0)

  const result = await packOutputs(
    [{ name: 'fresh.txt', blob: new Blob(['fresh']) }],
    'fresh.zip',
    new AbortController().signal,
  )
  const files = unzipSync(new Uint8Array(await result.blob.arrayBuffer()))
  assert.equal(new TextDecoder().decode(files['fresh.txt']), 'fresh')
})

test(
  'imagesToPdf renders centered cover crops and uncropped contain on each sheet and orientation',
  { skip: !canvasRuntime && 'PDF.js optional @napi-rs/canvas backend is not installed' },
  async () => {
    const native = canvasRuntime!
    const previous = new Map<string, PropertyDescriptor | undefined>()
    const install = (name: string, value: unknown) => {
      previous.set(name, Object.getOwnPropertyDescriptor(globalThis, name))
      Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
    }
    const canvases: HTMLCanvasElement[] = []
    let opened = 0,
      closed = 0
    install('DOMMatrix', native.DOMMatrix)
    install('Path2D', native.Path2D)
    install('ImageData', native.ImageData)
    install('createImageBitmap', async (file: Blob) => {
      const image = await native.loadImage(Buffer.from(await file.arrayBuffer()))
      opened++
      return Object.assign(image, { close: () => closed++ })
    })
    // Only the DOM allocation is adapted: image decoding, JPEG encoding and PDF rendering are real.
    install('document', {
      createElement: (name: string) => {
        assert.equal(name, 'canvas')
        const canvas = native.createCanvas(1, 1)
        canvases.push(canvas)
        return canvas
      },
    })
    try {
      const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
      pdfjs.GlobalWorkerOptions.workerSrc =
        require.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs')
      for (const size of ['a4', 'a3', 'letter'] as PdfSheetSize[]) {
        for (const orientation of ['portrait', 'landscape'] as const) {
          const portrait = orientation === 'portrait'
          const source = native.createCanvas(portrait ? 300 : 100, portrait ? 100 : 300)
          const context = source.getContext('2d')!
          for (const [index, color] of ['#f00000', '#00a000', '#0000f0'].entries()) {
            context.fillStyle = color
            context.fillRect(portrait ? index * 100 : 0, portrait ? 0 : index * 100, 100, 100)
          }
          const image = new File(
            [Buffer.from(source.toDataURL('image/png').split(',')[1], 'base64')],
            'stripes.png',
            { type: 'image/png' },
          )
          source.width = source.height = 0
          for (const fit of ['contain', 'cover'] as const) {
            const output = await imagesToPdf([image, image], () => {}, { size, orientation, fit })
            assert.equal(output.name, '合并图片.pdf')
            const task = pdfjs.getDocument({
              data: new Uint8Array(await output.blob.arrayBuffer()),
            })
            try {
              const pdf = await task.promise
              assert.equal(pdf.numPages, 2)
              for (const number of [1, 2]) {
                const page = await pdf.getPage(number)
                const viewport = page.getViewport({ scale: 0.4 })
                const geometry = pdfSheetGeometry(size, orientation)
                assert.ok(Math.abs(viewport.width / 0.4 - (geometry.widthMm * 72) / 25.4) < 0.02)
                assert.ok(Math.abs(viewport.height / 0.4 - (geometry.heightMm * 72) / 25.4) < 0.02)
                const rendered = native.createCanvas(
                  Math.ceil(viewport.width),
                  Math.ceil(viewport.height),
                )
                const pixels = rendered.getContext('2d')!
                await page.render({ canvas: rendered, canvasContext: pixels, viewport }).promise
                const sample = (x: number, y: number) =>
                  [
                    ...pixels.getImageData(
                      Math.floor(x * rendered.width),
                      Math.floor(y * rendered.height),
                      1,
                      1,
                    ).data,
                  ].slice(0, 3)
                const green = (color: number[]) =>
                  assert.ok(
                    color[1] > 130 && color[0] < 35 && color[2] < 35,
                    `${size}/${orientation}/${fit}: ${color}`,
                  )
                green(sample(0.5, 0.5))
                if (fit === 'cover') {
                  // The red/blue outer thirds are cropped symmetrically; every edge is filled green.
                  for (const [x, y] of [
                    [0.05, 0.5],
                    [0.95, 0.5],
                    [0.5, 0.05],
                    [0.5, 0.95],
                  ])
                    green(sample(x, y))
                } else {
                  const red = sample(portrait ? 0.05 : 0.5, portrait ? 0.5 : 0.05)
                  const blue = sample(portrait ? 0.95 : 0.5, portrait ? 0.5 : 0.95)
                  assert.ok(red[0] > 200 && red[1] < 35 && red[2] < 35)
                  assert.ok(blue[2] > 200 && blue[0] < 35 && blue[1] < 35)
                  for (const edge of [0.05, 0.95])
                    assert.ok(
                      sample(portrait ? 0.5 : edge, portrait ? edge : 0.5).every(
                        (value) => value > 245,
                      ),
                    )
                }
                page.cleanup()
                rendered.width = rendered.height = 0
              }
            } finally {
              await task.destroy()
            }
          }
        }
      }
      assert.equal(opened, 24)
      assert.equal(closed, opened)
      assert.ok(canvases.every((canvas) => canvas.width === 0 && canvas.height === 0))
    } finally {
      for (const [name, descriptor] of previous)
        if (descriptor) Object.defineProperty(globalThis, name, descriptor)
        else Reflect.deleteProperty(globalThis, name)
    }
  },
)
