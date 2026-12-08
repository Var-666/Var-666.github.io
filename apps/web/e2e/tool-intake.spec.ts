import { openTool } from './helpers/navigation'
import { expect, test, type Page } from '@playwright/test'
import { PDFDocument } from 'pdf-lib'
import * as XLSX from 'xlsx'
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAFElEQVR4nGN0S33BgA0wYRUdtBIAPicBo5sMNB0AAAAASUVORK5CYII=',
  'base64',
)
const csv = (name: string, text: string) => ({
  name,
  mimeType: 'text/csv',
  buffer: Buffer.from(text),
})
async function pdf() {
  const document = await PDFDocument.create()
  document.addPage().drawText('Useful PDF text')
  return {
    name: 'source.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(await document.save()),
  }
}
async function intake(page: Page, files: Parameters<Page['setInputFiles']>[1]) {
  await page
    .getByRole('navigation', { name: '网站导航' })
    .getByRole('link', { name: '工具箱', exact: true })
    .click()
  await page.setInputFiles('input[aria-label="首页选择文件"]', files)
  await expect(page.getByRole('dialog', { name: '你想做什么？' })).toBeVisible()
  await expect(page.getByText('正在识别文件…', { exact: true })).toHaveCount(0)
}
async function task(page: Page, name: string) {
  await page
    .getByRole('dialog', { name: '你想做什么？' })
    .getByRole('button', { name, exact: true })
    .click()
}

test('首页识别误命名 PNG → 图片合 PDF → 继续整理 PDF，全程无需下载重传', async ({ page }) => {
  await page.goto('/tools/')
  await page.setInputFiles('input[aria-label="首页选择文件"]', {
    name: 'photo.txt',
    mimeType: 'text/plain',
    buffer: png,
  })
  await expect(page.getByRole('dialog', { name: '你想做什么？' })).toContainText(
    '按文件内容识别为 图片',
  )
  await task(page, '转换图片格式')
  await page.getByRole('button', { name: '开始转换', exact: true }).click()
  await page.locator('.file-row').getByRole('button', { name: '继续处理', exact: true }).click()
  await task(page, '图片合成 PDF')
  await page.getByRole('button', { name: '切换并导入', exact: true }).click()
  await expect(page.getByRole('region', { name: '图片 → PDF', exact: true })).toBeVisible()
  await expect(page.locator('.file-row')).toHaveCount(1)
  await expect(page.locator('.file-row')).toContainText('photo.txt.png')
  await page.getByRole('button', { name: '合并 PDF', exact: true }).click()
  await page
    .locator('.merged-result')
    .getByRole('button', { name: '继续处理', exact: true })
    .click()
  await task(page, '合并、提取、拆分页面')
  await expect(page.locator('.pdf-thumbnail canvas')).toBeVisible()
})

test('PDF 入口提取文字后整理；PDF 转 Word 的实际文字也可接力', async ({ page }) => {
  await page.goto('/tools/')
  await intake(page, await pdf())
  await task(page, '提取文字后整理')
  await expect(page.getByRole('textbox', { name: '原始文本', exact: true })).toHaveValue(
    'Useful PDF text',
  )
  await intake(page, await pdf())
  await task(page, 'PDF 转成 Word')
  await page.getByRole('button', { name: '开始转换', exact: true }).click()
  await expect(page.locator('.file-row a[download]')).toBeVisible()
  await page.locator('.file-row').getByRole('button', { name: '继续处理', exact: true }).click()
  await task(page, '整理提取的文字')
  await expect(page.getByRole('textbox', { name: '原始文本', exact: true })).toHaveValue(
    'Useful PDF text',
  )
  await openTool(page, '文件格式转换')
  await expect(page.locator('.file-row a[download]')).toBeVisible()
})

test('Excel 转 CSV 后直接接力表格批处理，保留 001 与中文', async ({ page }) => {
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet([
      ['编号', '名称'],
      ['001', '中文'],
    ]),
    '明细',
  )
  await page.goto('/tools/')
  // Keep the old content alive after close, while exposing the converted output.
  // Radix defers its outside pointerdown until click: that old event must not
  // dismiss the next intake opened by ContinueWith in the same click.
  const exitStyle = await page.addStyleTag({
    content: `
    .intake-dialog[data-state="closed"] {
      animation-duration: 60s !important;
      animation-play-state: paused !important;
      pointer-events: none !important;
    }
    div.fixed.inset-0[data-state="closed"] { pointer-events: none !important; }
  `,
  })
  await intake(page, {
    name: 'source.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer,
  })
  await task(page, 'Excel 转 CSV')
  // The retained modal keeps background controls aria-hidden during exit;
  // includeHidden selects them, while Playwright still requires a visible,
  // enabled hit target for the real pointer sequence.
  await expect(page.getByRole('combobox', { name: '工作表', includeHidden: true })).toBeVisible()
  await page.getByRole('button', { name: '开始转换', exact: true, includeHidden: true }).click()
  await expect(page.locator('.intake-dialog')).toHaveAttribute('data-state', 'closed')
  const continueWith = page.locator('.file-row').getByRole('button', {
    name: '继续处理',
    exact: true,
    includeHidden: true,
  })
  await continueWith.click()
  await expect(page.locator('.intake-dialog')).toHaveAttribute('data-state', 'open')
  await task(page, '合并、去重、筛选表格')
  await exitStyle.evaluate((style) => style.remove())
  await expect(page.locator('.table-preview')).toContainText('001')
  await expect(page.locator('.table-preview')).toContainText('中文')
  await page.getByRole('button', { name: '导出 CSV', exact: true }).click()
  const url = await page.locator('.table-tool a[download]').getAttribute('href')
  await openTool(page, 'PDF 页面整理')
  await openTool(page, '表格工具')
  expect(await page.evaluate(async (url) => (await fetch(url!)).ok, url)).toBe(true)
})

test('跨工具换转换方式前保留旧队列，取消与确认路径均可用', async ({ page }) => {
  await page.goto('/tools/#/files?mode=csv-json')
  await page.setInputFiles(
    'input[aria-label="选择待转换文件"]',
    csv('old.csv', '编号,名称\n001,原内容'),
  )
  await intake(page, { name: 'new.png', mimeType: 'image/png', buffer: png })
  await task(page, '转换图片格式')
  await expect(page.getByRole('dialog', { name: '导入新任务' })).toBeVisible()
  await page.getByRole('button', { name: '保留当前内容', exact: true }).click()
  await expect(page.locator('.file-row')).toContainText('old.csv')
  await intake(page, { name: 'new.png', mimeType: 'image/png', buffer: png })
  await task(page, '转换图片格式')
  await page.getByRole('button', { name: '切换并导入', exact: true }).click()
  await expect(page.getByRole('region', { name: '图片互转', exact: true })).toBeVisible()
  await expect(page.locator('.file-row')).toHaveCount(1)
  await expect(page.locator('.file-row')).toContainText('new.png')
})

test('两份表格直接比较，重新导入已有对比时支持保留', async ({ page }) => {
  await page.goto('/tools/')
  await intake(page, [csv('old.csv', '编号,名称\n001,旧值'), csv('new.csv', '编号,名称\n001,新值')])
  await task(page, '比较两份表格差异')
  await expect(page.getByText('修改 1', { exact: true })).toBeVisible()
  await intake(page, [csv('a.csv', '编号,名称\n002,甲'), csv('b.csv', '编号,名称\n003,乙')])
  await task(page, '比较两份表格差异')
  await page.getByRole('button', { name: '保留当前内容', exact: true }).click()
  await expect(page.locator('.compare-change')).toContainText('旧值')
})

test('多份文本进入批量面板且 StrictMode 不重复入队；过量任务可移除后恢复', async ({ page }) => {
  await page.goto('/tools/')
  await intake(page, [
    { name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('a  b') },
    { name: 'b.txt', mimeType: 'text/plain', buffer: Buffer.from('c  d') },
  ])
  await task(page, '批量整理文本')
  await expect(page.locator('.batch-item')).toHaveCount(2)
  await page.getByRole('button', { name: '开始处理', exact: true }).click()
  await expect(page.locator('.batch-state.state-done')).toHaveCount(2)
  await intake(page, [csv('a.csv', 'a,b\n1,2'), csv('b.csv', 'a,b\n3,4'), csv('c.csv', 'a,b\n5,6')])
  await expect(
    page.getByRole('button', { name: '比较两份表格差异 最多 2 个文件', exact: true }),
  ).toBeDisabled()
  await page.getByRole('button', { name: '移除待处理文件 c.csv', exact: true }).click()
  await expect(page.getByRole('button', { name: '比较两份表格差异', exact: true })).toBeEnabled()
})

test('文本设置快捷键可用，手机从卡片切换工具保留草稿', async ({ page }) => {
  await page.goto('/tools/#/text')
  await page.getByRole('textbox', { name: '原始文本', exact: true }).fill('保留的草稿')
  await page.keyboard.press('ControlOrMeta+Shift+k')
  await expect(page.getByRole('heading', { name: '整理设置', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '完成', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.setViewportSize({ width: 390, height: 844 })
  await openTool(page, 'PDF 页面整理')
  await expect(page.getByRole('heading', { name: 'PDF 页面整理', exact: true })).toBeVisible()
  await openTool(page, '文本整理')
  await expect(page.getByRole('textbox', { name: '原始文本', exact: true })).toHaveValue(
    '保留的草稿',
  )
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(1)
})

test('全局拖放和截图粘贴推荐任务，现有工具的拖放/粘贴仍直接入队', async ({ page }) => {
  await page.goto('/tools/#/pdf')
  const source = await pdf()
  const data = await page.evaluateHandle(
    ({ name, bytes, type }) => {
      const data = new DataTransfer()
      data.items.add(new File([new Uint8Array(bytes)], name, { type }))
      return data
    },
    { name: source.name, bytes: [...source.buffer], type: source.mimeType },
  )
  await page.locator('.file-drop').dispatchEvent('drop', { dataTransfer: data })
  await expect(page.locator('.pdf-thumbnail canvas')).toBeVisible()
  await expect(page.getByRole('dialog', { name: '你想做什么？' })).toHaveCount(0)
  await page.locator('.app-shell').dispatchEvent('drop', { dataTransfer: data })
  await expect(page.getByRole('dialog', { name: '你想做什么？' })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.evaluate(
    (bytes) => {
      const data = new DataTransfer()
      data.items.add(new File([new Uint8Array(bytes)], 'clipboard.png', { type: 'image/png' }))
      document.body.dispatchEvent(
        new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
      )
    },
    [...png],
  )
  await task(page, '转换图片格式')
  await expect(page.locator('.file-row')).toHaveCount(1)
  await page.evaluate(
    (bytes) => {
      const data = new DataTransfer()
      data.items.add(new File([new Uint8Array(bytes)], 'clipboard2.png', { type: 'image/png' }))
      document.body.dispatchEvent(
        new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
      )
    },
    [...png],
  )
  await expect(page.locator('.file-row')).toHaveCount(2)
  await expect(page.getByRole('dialog', { name: '你想做什么？' })).toHaveCount(0)
})

for (const colorScheme of ['light', 'dark'] as const)
  test(`390px ${colorScheme}: 文件任务面板与表格功能切换无溢出`, async ({ page }, info) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
    await page.goto('/tools/')
    await page.addStyleTag({
      content: '*,*::before,*::after{transition:none!important;animation:none!important}',
    })
    const noOverflow = async () =>
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
      ).toBeLessThanOrEqual(1)
    await noOverflow()
    await page.screenshot({ path: info.outputPath('home-mobile.png'), fullPage: true })
    await intake(page, [
      csv('一份很长的中文文件名需要在文件列表里面正常换行.csv', 'a,b\n1,2'),
      csv('b.csv', 'a,b\n3,4'),
      csv('c.csv', 'a,b\n5,6'),
    ])
    await noOverflow()
    const dialog = page.getByRole('dialog', { name: '你想做什么？' })
    await expect(dialog).toBeInViewport({ ratio: 1 })
    await page.screenshot({ path: info.outputPath('intake-mobile.png'), fullPage: true })
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await openTool(page, '表格工具')
    await page.getByRole('tab', { name: '表格对比', exact: true }).click()
    await noOverflow()
    await page.screenshot({ path: info.outputPath('table-tools-mobile.png'), fullPage: true })
  })

test.describe('取消未完成的交接', () => {
  test.use({ serviceWorkers: 'block' })
  test('目标工具加载失败后，返回首页仍可发送文件到其他工具', async ({ page }) => {
    await page.route('**/_next/static/chunks/PdfTool.*.js', (route) => route.abort())
    await page.goto('/tools/')
    await intake(page, await pdf())
    await task(page, '合并、提取、拆分页面')
    await expect(page.locator('[role="alert"]:not(#__next-route-announcer__)')).toContainText(
      'PDF 页面整理加载失败',
    )
    await page.getByRole('link', { name: '返回全部工具', exact: true }).click()
    await intake(page, csv('still-usable.csv', 'a,b\n1,2'))
    await task(page, '批量修改文件名')
    await expect(page.locator('.rename-table')).toContainText('still-usable.csv')
  })
})

test('混合PDF与图片从全局任务直接进入同一页面列表', async ({ page }) => {
  await page.goto('/tools/')
  await intake(page, [await pdf(), { name: 'photo.png', mimeType: 'image/png', buffer: png }])
  await task(page, '将图片加入 PDF 页面')
  await expect(page.locator('.pdf-page')).toHaveCount(2)
  await expect(page.locator('.pdf-page-origin').filter({ hasText: 'photo.png' })).toBeVisible()
})

test('导入超限或移除所有文件后，可在原窗口用键盘重新选择并继续任务', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/tools/')
  await intake(
    page,
    Array.from({ length: 101 }, (_, index) => csv(`${index}.csv`, '编号,名称\n001,原内容')),
  )
  const dialog = page.getByRole('dialog', { name: '你想做什么？' })
  await expect(dialog.getByRole('alert')).toContainText('一次最多选择 100 个文件')
  await expect(dialog).toContainText('101 个文件')
  const retry = dialog.getByRole('button', { name: '重新选择文件', exact: true })
  await retry.focus()
  const firstChooser = page.waitForEvent('filechooser')
  await retry.press('Enter')
  await (await firstChooser).setFiles(csv('selected.csv', '编号,名称\n001,原内容'))
  await expect(dialog.getByRole('alert')).toHaveCount(0)
  await dialog
    .getByRole('button', { name: '移除待处理文件 selected.csv', exact: true })
    .press('Enter')
  await expect(dialog.getByRole('status')).toHaveText('没有待处理文件，可以重新选择。')
  await expect(retry).toBeFocused()
  const secondChooser = page.waitForEvent('filechooser')
  await retry.press('Enter')
  await (
    await secondChooser
  ).setFiles([csv('old.csv', '编号,名称\n001,旧值'), csv('new.csv', '编号,名称\n001,新值')])
  await task(page, '比较两份表格差异')
  await expect(page.getByText('修改 1', { exact: true })).toBeVisible()
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(1)
})
