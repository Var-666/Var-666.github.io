import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { PDFDocument, PDFName } from 'pdf-lib'
import { openPdf, pdfToText } from './file-convert'

const require = createRequire(import.meta.url)
const pdfjsDirectory = dirname(require.resolve('pdfjs-dist/package.json'))

// Generated locally with Pillow 12.3/OpenJPEG 2.5.4 (lossless RGB JPEG2000, 8×4 pixels):
// four red columns (240,0,0), then four green columns (0,160,0), on every row.
// No downloaded or user document data is embedded in this fixture.
const jpeg2000 = Buffer.from(
  'AAAADGpQICANCocKAAAAFGZ0eXBqcDIgAAAAAGpwMiAAAAAtanAyaAAAABZpaGRyAAAABAAAAAgAAwcHAAAAAAAPY29scgEAAAAAABAAAAC8anAyY/9P/1EALwAAAAAACAAAAAQAAAAAAAAAAAAAAAgAAAAEAAAAAAAAAAAAAwcBAQcBAQcBAf9SAAwAAAABAAIEBAAB/1wACkBASEhQSEhQ/2QAJQABQ3JlYXRlZCBieSBPcGVuSlBFRyB2ZXJzaW9uIDIuNS40/5AACgAAAAAAPgAB/5PfgBgC5TvfgBgH01ffgBAJP8/ADARgGMfaBgAG4nuAx9oIAA0NKT/H2ggADg24f4D/2Q==',
  'base64',
)

async function jpxPdf() {
  const pdf = await PDFDocument.create()
  const image = pdf.context.register(
    pdf.context.stream(jpeg2000, {
      Type: 'XObject',
      Subtype: 'Image',
      Width: 8,
      Height: 4,
      ColorSpace: 'DeviceRGB',
      BitsPerComponent: 8,
      Filter: 'JPXDecode',
    }),
  )
  const page = pdf.addPage([80, 40])
  page.node.set(PDFName.of('Resources'), pdf.context.obj({ XObject: { TestImage: image } }))
  page.node.set(
    PDFName.of('Contents'),
    pdf.context.register(pdf.context.stream('q 80 0 0 40 0 0 cm /TestImage Do Q')),
  )
  return new File([Uint8Array.from(await pdf.save())], 'local-jpx.pdf', {
    type: 'application/pdf',
  })
}

test('openPdf decodes a real JPX image through the configured local WASM path without dropping pixels', async (t) => {
  // Supply the installed worker directly because Node cannot resolve the browser's /tools/ URL.
  const worker = await import(require.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs'))
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'pdfjsWorker')
  Object.defineProperty(globalThis, 'pdfjsWorker', { value: worker, configurable: true })
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'pdfjsWorker', previous)
    else Reflect.deleteProperty(globalThis, 'pdfjsWorker')
  })
  const requested: string[] = []
  const readFile = fs.readFile.bind(fs)
  t.mock.method(fs, 'readFile', (...[path, options]: Parameters<typeof fs.readFile>) => {
    const requestedPath =
      typeof path === 'string' ? path : path instanceof URL ? path.pathname : String(path)
    if (requestedPath.startsWith('/pdf-assets/')) {
      requested.push(requestedPath)
      // Adapt browser URL reads to the installed local assets; the actual decoder bytes are untouched.
      return readFile(join(pdfjsDirectory, requestedPath.slice('/pdf-assets/'.length)), options)
    }
    return readFile(path, options)
  })
  const task = await openPdf(await jpxPdf())
  try {
    const pdf = await task.promise
    assert.equal(pdf.numPages, 1)
    const page = await pdf.getPage(1)
    const { OPS, GlobalWorkerOptions } = await import('pdfjs-dist/legacy/build/pdf.mjs')
    assert.equal(GlobalWorkerOptions.workerSrc, '/tools/pdf-assets/pdf.worker.min.mjs')
    const operators = await page.getOperatorList()
    const index = operators.fnArray.indexOf(OPS.paintImageXObject)
    assert.ok(index >= 0, 'the page must actually draw the JPX image')
    type DecodedImage = { width: number; height: number; data: Uint8ClampedArray }
    const decoded = await new Promise<DecodedImage | null>((resolve) => {
      page.objs.get(operators.argsArray[index][0], resolve)
    })
    assert.ok(decoded, 'a successfully parsed PDF must not silently contain a null image')
    assert.equal(decoded.width, 8)
    assert.equal(decoded.height, 4)
    const channels = decoded.data.length / (8 * 4)
    assert.ok(channels === 3 || channels === 4)
    for (let y = 0; y < 4; y++)
      for (let x = 0; x < 8; x++) {
        const start: number = (y * 8 + x) * channels
        assert.deepEqual(
          [...decoded.data.slice(start, start + 3)],
          x < 4 ? [240, 0, 0] : [0, 160, 0],
        )
      }
    assert.ok(requested.includes('/pdf-assets/wasm/openjpeg.wasm'))
    assert.ok(requested.every((path) => path.startsWith('/pdf-assets/wasm/')))
    page.cleanup()
  } finally {
    await task.destroy()
  }
})

test('PDF text extraction still reads a locally generated ordinary PDF and preserves page order', async (t) => {
  const worker = await import(require.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs'))
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'pdfjsWorker')
  Object.defineProperty(globalThis, 'pdfjsWorker', { value: worker, configurable: true })
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'pdfjsWorker', previous)
    else Reflect.deleteProperty(globalThis, 'pdfjsWorker')
  })
  const pdf = await PDFDocument.create()
  pdf.addPage().drawText('FIRST PAGE')
  pdf.addPage().drawText('SECOND PAGE')
  const progress: string[] = []
  const extracted = await pdfToText(
    new File([Uint8Array.from(await pdf.save())], 'text.pdf', { type: 'application/pdf' }),
    (message) => progress.push(message),
  )
  assert.equal(extracted.pages, 2)
  assert.equal(extracted.text, 'FIRST PAGE\n\nSECOND PAGE')
  assert.equal(progress.length, 2)
})
