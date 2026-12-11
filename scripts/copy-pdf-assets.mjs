import { cpSync, mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const web = fileURLToPath(new URL('../apps/web/', import.meta.url))
const require = createRequire(join(web, 'package.json'))
const pdf = dirname(require.resolve('pdfjs-dist/package.json'))

export function copyPdfAssets(publicDirectory = join(web, 'public')) {
  const target = join(publicDirectory, 'pdf-assets')
  mkdirSync(target, { recursive: true })
  // Keep the complete installed decoder set, including JS fallbacks and license notices.
  for (const directory of ['cmaps', 'standard_fonts', 'wasm'])
    cpSync(join(pdf, directory), join(target, directory), { recursive: true })
  const workerTarget = join(publicDirectory, 'tools/pdf-assets')
  mkdirSync(workerTarget, { recursive: true })
  // Match openPdf's compatibility build in the separate worker realm as well.
  cpSync(join(pdf, 'legacy/build/pdf.worker.min.mjs'), join(workerTarget, 'pdf.worker.min.mjs'))
  cpSync(require.resolve('@neslinesli93/qpdf-wasm/dist/qpdf.wasm'), join(target, 'qpdf.wasm'))
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) copyPdfAssets()
