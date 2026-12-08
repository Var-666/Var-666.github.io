import { expect, test, type Page } from '@playwright/test'
import * as XLSX from 'xlsx'
import { unzipSync } from 'fflate'
import Papa from 'papaparse'

const old = '编号,名称,数量,备注\n001,甲,1,旧备注\n002,乙,2,删除备注\n003,丙,3,不变备注'
const newer = '编号,名称,数量,备注\n001,甲,10,新备注\n004,丁,4,新增备注\n003,丙,3,不变备注'
async function upload(page: Page, left = old, right = newer) {
  await page.goto('/tools/#/compare')
  for (const [label, name, body] of [
    ['旧表（左）', 'old.csv', left],
    ['新表（右）', 'new.csv', right],
  ])
    await page
      .getByLabel(`选择${label}文件`, { exact: true })
      .setInputFiles({ name, mimeType: 'text/csv', buffer: Buffer.from(body) })
}
async function output(page: Page) {
  const link = page.locator('.compare-tool a[download]')
  await expect(link).toBeVisible()
  return new Uint8Array(
    await page.evaluate(
      async (url) => Array.from(new Uint8Array(await (await fetch(url)).arrayBuffer())),
      await link.getAttribute('href'),
    ),
  )
}
async function choose(page: Page, label: string, value: string) {
  await page.getByRole('combobox', { name: label, exact: true }).click()
  await page.getByRole('option', { name: value, exact: true }).click()
}

test('误选格式和损坏工作簿保留旧表与原 XLSX，成功替换后撤销旧下载', async ({ page }) => {
  await upload(page)
  await page.getByRole('button', { name: /^导出 XLSX/ }).click()
  const link = page.locator('.compare-tool a[download]')
  const original = await output(page)
  const url = await link.getAttribute('href')
  for (const [file, error] of [
    [
      { name: 'wrong.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7') },
      /wrong\.pdf：请选择 CSV 或 XLSX 文件/,
    ],
    [
      {
        name: 'broken.xlsx',
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        buffer: Buffer.from('not an XLSX archive'),
      },
      /broken\.xlsx：/,
    ],
  ] as const) {
    await page.getByLabel('选择旧表（左）文件', { exact: true }).setInputFiles(file)
    await expect(page.locator('.compare-error[role="alert"]')).toContainText(error)
    await expect(page.locator('.compare-file-meta').filter({ hasText: 'old.csv' })).toBeVisible()
    await expect(page.getByRole('button', { name: '修改 1', exact: true })).toBeVisible()
    await expect(link).toHaveAttribute('href', url!)
    expect(await output(page)).toEqual(original)
  }
  await page.getByLabel('选择旧表（左）文件', { exact: true }).setInputFiles({
    name: 'replacement.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(old.replace('001,甲,1,旧备注', '001,甲,5,旧备注')),
  })
  await expect(
    page.locator('.compare-file-meta').filter({ hasText: 'replacement.csv' }),
  ).toBeVisible()
  await expect(link).toHaveCount(0)
  await expect
    .poll(() =>
      page.evaluate(async (oldUrl) => {
        try {
          await fetch(oldUrl!)
          return false
        } catch {
          return true
        }
      }, url),
    )
    .toBe(true)
  await page.getByRole('button', { name: /^导出 XLSX/ }).click()
  const workbook = XLSX.read(await output(page), { type: 'array' })
  const changed = workbook.Sheets[workbook.SheetNames[2]]
  expect(changed.C2.v).toBe('5')
  expect(changed.D2.v).toBe('10')
})

test('编码重读失败不撤销对比下载，保留旧表与真实读取方式', async ({ page }) => {
  await page.goto('/tools/#/compare')
  await page.getByLabel('选择旧表（左）文件', { exact: true }).setInputFiles({
    name: '中文.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('b1e0bac52cc3fbb3c60a3030312cd6d0cec40a', 'hex'),
  })
  await page.getByLabel('选择新表（右）文件', { exact: true }).setInputFiles({
    name: 'new.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('编号,名称\n001,测试'),
  })
  await page.getByRole('button', { name: /^导出 XLSX/ }).click()
  const link = page.locator('.compare-tool a[download]')
  const original = await output(page)
  const url = await link.getAttribute('href')
  await choose(page, '旧表（左）读取编码', 'UTF-8')
  await expect(page.locator('.compare-error[role="alert"]')).toContainText('无法按 UTF-8 读取')
  await expect(page.getByRole('combobox', { name: '旧表（左）读取编码', exact: true })).toHaveText(
    '自动识别',
  )
  await expect(page.locator('.compare-file-meta').filter({ hasText: '中文.csv' })).toBeVisible()
  await expect(link).toHaveAttribute('href', url!)
  expect(await output(page)).toEqual(original)
  await choose(page, '旧表（左）读取编码', 'GBK / GB18030')
  await expect(page.getByRole('combobox', { name: '旧表（左）读取编码', exact: true })).toHaveText(
    'GBK / GB18030',
  )
  await expect(link).toHaveCount(0)
  await page.getByRole('button', { name: /^导出 XLSX/ }).click()
  const workbook = XLSX.read(await output(page), { type: 'array' })
  const changed = workbook.Sheets[workbook.SheetNames[2]]
  expect(changed.C2.v).toBe('中文')
  expect(changed.D2.v).toBe('测试')
})

test('真实读取等待状态可见，完成后收回等待提示', async ({ page }) => {
  await page.goto('/tools/#/compare')
  await expect(page.getByRole('heading', { name: '表格对比', exact: true })).toBeVisible()
  await page.evaluate(() => {
    const state = window as Window & {
      compareReadPaused?: boolean
      releaseCompareRead?: () => void
    }
    const original = Blob.prototype.arrayBuffer
    const gate = new Promise<void>((resolve) => {
      state.releaseCompareRead = resolve
    })
    Blob.prototype.arrayBuffer = async function () {
      if (this instanceof File && this.name === 'slow.csv') {
        Blob.prototype.arrayBuffer = original
        state.compareReadPaused = true
        await gate
      }
      return original.call(this)
    }
  })
  await page.getByLabel('选择旧表（左）文件', { exact: true }).setInputFiles({
    name: 'slow.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(old),
  })
  await page.waitForFunction(
    () => (window as Window & { compareReadPaused?: boolean }).compareReadPaused,
  )
  const status = page.locator('.compare-tool > [role="status"]')
  await expect(status).toContainText('正在读取或导出表格，请稍候。')
  expect((await status.boundingBox())?.height).toBeGreaterThanOrEqual(18)
  expect((await status.boundingBox())?.width).toBeGreaterThan(100)
  await page.evaluate(() =>
    (window as Window & { releaseCompareRead?: () => void }).releaseCompareRead?.(),
  )
  await expect(page.locator('.compare-file-meta').filter({ hasText: 'slow.csv' })).toBeVisible()
  await expect(status).toHaveText('')
})

test('新增/删除显示整行，统计按钮切换类型，筛选不影响 XLSX 中全部差异和真实填充色', async ({
  page,
}) => {
  await upload(page)
  await expect(page.getByRole('table', { name: '新增记录（1）', exact: true })).toContainText(
    '新增备注',
  )
  await expect(page.getByRole('table', { name: '删除记录（1）', exact: true })).toContainText(
    '删除备注',
  )
  await page.getByRole('button', { name: '新增 1', exact: true }).click()
  await expect(page.getByRole('table', { name: '删除记录（1）', exact: true })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: '修改记录（1）', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: /^导出 XLSX/ }).click()
  const workbook = XLSX.read(await output(page), { type: 'array', cellStyles: true })
  expect(workbook.SheetNames).toHaveLength(3)
  const added = workbook.Sheets[workbook.SheetNames[0]],
    removed = workbook.Sheets[workbook.SheetNames[1]],
    changed = workbook.Sheets[workbook.SheetNames[2]]
  expect(added.A2.v).toBe('004')
  expect(removed.A2.v).toBe('002')
  expect(changed.C2.v).toBe('1')
  expect(changed.D2.v).toBe('10')
  expect(added.A2.s.fgColor.rgb).toBe('E2F0D9')
  expect(removed.A2.s.fgColor.rgb).toBe('FCE4E4')
  expect(changed.C2.s.fgColor.rgb).toBe('FCE4E4')
  expect(changed.D2.s.fgColor.rgb).toBe('E2F0D9')
  expect(added.A2.t).toBe('s')
  await page.getByRole('button', { name: '未变 1', exact: true }).click()
  await expect(page.getByRole('table', { name: '未变记录（1）', exact: true })).toContainText('003')
  await expect(page.getByRole('table', { name: '新增记录（1）', exact: true })).toHaveCount(0)
})

test('组合主键区分同编号不同地区，导出保留完整元组、空值与重复诊断', async ({ page }) => {
  await upload(
    page,
    '编号,地区,数量\n001,北京,1\n001,上海,2\n,空白,3',
    '编号,地区,数量\n001,北京,10\n001,上海,2\n002,深圳,4\n,空白,5',
  )
  await page.getByRole('switch', { name: '使用组合主键', exact: true }).click()
  await page.getByRole('checkbox', { name: '主键字段 地区', exact: true }).check()
  await expect(page.getByRole('button', { name: '修改 1', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '未变 1', exact: true })).toBeVisible()
  await expect(page.getByText(/重复主键（按首次出现匹配）/)).toHaveCount(0)
  await expect(page.getByText(/主键为空：旧表 1 行、新表 1 行/)).toBeVisible()
  await page.getByRole('button', { name: '导出 CSV（ZIP 三个文件）', exact: true }).click()
  const files = unzipSync(await output(page))
  const text = Buffer.from(files['修改明细.csv'])
    .toString()
    .replace(/^\uFEFF/, '')
  expect(Papa.parse<string[]>(text).data[1]).toEqual(['["001","北京"]', '数量', '1', '10'])
})

test('对比结果跨工具保留，规则变化回收旧下载；读取失败保留旧表与真实编码', async ({ page }) => {
  await upload(page)
  await page.getByRole('button', { name: /^导出 XLSX/ }).click()
  const link = page.locator('.compare-tool a[download]')
  const url = await link.getAttribute('href')
  await page.evaluate(() => {
    location.hash = '#/'
  })
  await expect(page.getByRole('heading', { name: '全部工具', exact: true })).toBeVisible()
  expect(await page.evaluate(async (url) => (await fetch(url)).ok, url)).toBeTruthy()
  await page.evaluate(() => {
    location.hash = '#/compare'
  })
  await expect(link).toBeVisible()
  await page.getByRole('button', { name: '新增 1', exact: true }).click()
  await expect(link).toBeVisible()
  await choose(page, '主键列', '名称')
  await expect(link).toHaveCount(0)
  await expect
    .poll(() =>
      page.evaluate(async (url) => {
        try {
          await fetch(url)
          return false
        } catch {
          return true
        }
      }, url),
    )
    .toBeTruthy()
  await page.getByLabel('选择旧表（左）文件', { exact: true }).setInputFiles({
    name: 'bad.csv',
    mimeType: 'text/csv',
    buffer: Buffer.alloc(2 * 1024 * 1024 + 1, 120),
  })
  await expect(page.getByText(/CSV 单个最多 2 MB/)).toBeVisible()
  await expect(page.locator('.compare-file-meta').filter({ hasText: 'old.csv' })).toBeVisible()
  await expect(page.getByRole('button', { name: '新增 1', exact: true })).toBeVisible()
})

test('导出 XLSX 的真实异步阶段锁定全部规则，完成后可改规则并回收旧下载', async ({ page }) => {
  await upload(page)
  await page.getByRole('switch', { name: '使用组合主键', exact: true }).click()
  await page.getByRole('checkbox', { name: '主键字段 名称', exact: true }).check()
  await page.getByText('比较范围与空格规则', { exact: true }).click()
  const primary = page.getByRole('combobox', { name: '主键列', exact: true })
  const composite = page.getByRole('switch', { name: '使用组合主键', exact: true })
  const extraKey = page.getByRole('checkbox', { name: '主键字段 名称', exact: true })
  const spaces = page.getByRole('switch', { name: '空格规范化', exact: true })
  const quantity = page.getByRole('checkbox', { name: '数量', exact: true })
  for (const control of [primary, composite, extraKey, spaces, quantity])
    await expect(control).toBeEnabled()

  // 暂停高亮处理真正读取 XLSX Blob 的步骤，不依赖导出速度或生产测试开关。
  await page.evaluate(() => {
    const state = window as Window & {
      compareExportPaused?: boolean
      releaseCompareExport?: () => void
    }
    const original = Blob.prototype.arrayBuffer
    const gate = new Promise<void>((resolve) => {
      state.releaseCompareExport = resolve
    })
    Blob.prototype.arrayBuffer = async function () {
      if (this.type === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') {
        Blob.prototype.arrayBuffer = original
        state.compareExportPaused = true
        await gate
      }
      return original.call(this)
    }
  })
  await page.getByRole('button', { name: /^导出 XLSX/ }).click()
  await page.waitForFunction(
    () => (window as Window & { compareExportPaused?: boolean }).compareExportPaused,
  )
  for (const control of [primary, composite, extraKey, spaces, quantity])
    await expect(control).toBeDisabled()
  const status = page.locator('.compare-tool > [role="status"]')
  await expect(status).toContainText('正在读取或导出表格，请稍候。')
  expect((await status.boundingBox())?.height).toBeGreaterThanOrEqual(18)
  expect((await status.boundingBox())?.width).toBeGreaterThan(100)
  await expect(page.locator('.compare-tool a[download]')).toHaveCount(0)
  await page.evaluate(() =>
    (window as Window & { releaseCompareExport?: () => void }).releaseCompareExport?.(),
  )

  const book = XLSX.read(await output(page), { type: 'array' })
  expect(book.Sheets[book.SheetNames[2]].C2.v).toBe('1')
  expect(book.Sheets[book.SheetNames[2]].D2.v).toBe('10')
  for (const control of [primary, composite, extraKey, spaces, quantity])
    await expect(control).toBeEnabled()
  const link = page.locator('.compare-tool a[download]')
  const oldUrl = await link.getAttribute('href')
  await quantity.uncheck()
  await expect(link).toHaveCount(0)
  await expect
    .poll(() =>
      page.evaluate(async (url) => {
        try {
          await fetch(url!)
          return false
        } catch {
          return true
        }
      }, oldUrl),
    )
    .toBe(true)
})

for (const theme of ['light', 'dark'] as const)
  test(`390px ${theme}: 整行结果、组合主键和高级规则可达，统计筛选无溢出`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' })
    await upload(page)
    await page.addStyleTag({
      content: '*,*::before,*::after{transition:none!important;animation:none!important}',
    })
    await page.getByRole('switch', { name: '使用组合主键', exact: true }).click()
    await page.getByRole('checkbox', { name: '主键字段 名称', exact: true }).check()
    await page.getByText('比较范围与空格规则', { exact: true }).click()
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
    ).toBeTruthy()
    await page.screenshot({ path: info.outputPath('compare-upgrade-mobile.png'), fullPage: true })
  })
