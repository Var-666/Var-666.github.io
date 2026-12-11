import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { copyPdfAssets } from './copy-pdf-assets.mjs'

const require = createRequire(new URL('../apps/web/package.json', import.meta.url))
const pdf = dirname(require.resolve('pdfjs-dist/package.json'))

function filesUnder(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? filesUnder(join(directory, entry.name)).map((name) => join(entry.name, name))
      : [entry.name],
  )
}

test('PDF assets include the installed decoders, JS fallbacks and notices byte for byte in the offline manifest', () => {
  const directory = mkdtempSync(join(tmpdir(), 'var-pdf-assets-'))
  try {
    copyPdfAssets(directory)
    const wasmFiles = filesUnder(join(pdf, 'wasm'))
    for (const name of ['openjpeg.wasm', 'jbig2.wasm', 'qcms_bg.wasm'])
      assert.ok(wasmFiles.includes(name), `installed decoder missing: ${name}`)
    for (const name of ['openjpeg_nowasm_fallback.js', 'jbig2_nowasm_fallback.js'])
      assert.ok(wasmFiles.includes(name), `installed fallback missing: ${name}`)
    for (const name of ['cmaps', 'standard_fonts', 'wasm']) {
      const installed = join(pdf, name)
      const copied = join(directory, 'pdf-assets', name)
      assert.deepEqual(filesUnder(copied).sort(), filesUnder(installed).sort())
      for (const file of filesUnder(installed))
        assert.deepEqual(readFileSync(join(copied, file)), readFileSync(join(installed, file)))
    }
    assert.deepEqual(
      readFileSync(join(directory, 'tools/pdf-assets/pdf.worker.min.mjs')),
      readFileSync(join(pdf, 'legacy/build/pdf.worker.min.mjs')),
    )
    assert.deepEqual(
      readFileSync(join(directory, 'pdf-assets/qpdf.wasm')),
      readFileSync(require.resolve('@neslinesli93/qpdf-wasm/dist/qpdf.wasm')),
    )

    // Exercise the existing offline generator with a temporary static export, without a Next build.
    mkdirSync(join(directory, '_next/static/chunks'), { recursive: true })
    for (const name of ['index.html', 'tools/index.html'])
      writeFileSync(join(directory, name), '<html><head></head><body></body></html>')
    writeFileSync(join(directory, 'sitemap.xml'), '<lastmod>2000-01-01</lastmod>')
    execFileSync(process.execPath, [
      fileURLToPath(new URL('./build-offline.mjs', import.meta.url)),
      directory,
    ])
    const serviceWorker = readFileSync(join(directory, 'tools/sw.js'), 'utf8')
    for (const name of wasmFiles)
      assert.ok(serviceWorker.includes(JSON.stringify(`/pdf-assets/wasm/${name}`)), name)
    assert.ok(serviceWorker.includes('"/tools/pdf-assets/pdf.worker.min.mjs"'))
    assert.ok(serviceWorker.includes('"/pdf-assets/qpdf.wasm"'))
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})
