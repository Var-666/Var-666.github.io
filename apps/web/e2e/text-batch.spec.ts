import { expect, test } from '@playwright/test'
import { unzipSync } from 'fflate'

test('批量文件处理：应用当前规则、坏编码隔离、ZIP 内容核对', async ({ page }) => {
  await page.goto('/tools/#/text')
  await expect(page.getByRole('heading', { name: '文本整理' })).toBeVisible()
  await page.getByRole('button', { name: '更多操作' }).click()
  // 默认规则（压缩空行 + 去行尾空格）应把三连空行压成单空行
  await page.setInputFiles('input[aria-label="添加批量文本文件"]', [
    {
      name: '好.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('第一行  \n\n\n\n第二行', 'utf8'),
    },
    {
      name: '乙.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('只有  一行', 'utf8'),
    },
    {
      name: '坏.bin',
      mimeType: 'application/octet-stream',
      buffer: Buffer.from([0xff, 0xfe, 0x00]),
    },
  ])
  await expect(page.locator('.batch-item')).toHaveCount(3)
  await page.getByRole('button', { name: /开始处理/ }).click()
  await expect(page.getByText(/批量处理完成：成功 2 个，失败 1 个/)).toBeVisible()
  await expect(page.locator('.batch-item.state-error, .batch-state.state-error')).toHaveCount(1)
  await expect(page.getByText('无法按 UTF-8 或 GBK / GB18030 读取，请检查文件编码。')).toBeVisible()
  await expect(page.getByText('好-整理.txt · 0.0 KB → 0.0 KB · 3 处调整')).toBeVisible()
  // 打包下载并核对清理后的内容
  await page.getByRole('button', { name: '打包下载 ZIP' }).click()
  const zipLink = page.locator('a[download="批量整理结果.zip"]')
  await expect(zipLink).toBeVisible()
  const base64 = await page.evaluate(
    async (url) => {
      const buffer = await (await fetch(url)).arrayBuffer()
      const bytes = new Uint8Array(buffer)
      let binary = ''
      for (const byte of bytes) binary += String.fromCharCode(byte)
      return btoa(binary)
    },
    await zipLink.getAttribute('href'),
  )
  const bytes = Buffer.from(base64, 'base64')
  const files = unzipSync(new Uint8Array(bytes))
  expect(Object.keys(files).sort()).toEqual(['乙-整理.txt', '好-整理.txt'])
  expect(Buffer.from(files['好-整理.txt']).toString('utf8')).toBe('第一行\n\n第二行')
  // 默认预设折叠空格：双空格变单空格，规则确实随主编辑器生效
  expect(Buffer.from(files['乙-整理.txt']).toString('utf8')).toBe('只有 一行')
})

test('移除首个待处理文件后，剩余文件名、正文和 ZIP 内容仍一一对应', async ({ page }) => {
  await page.goto('/tools/#/text')
  await page.getByRole('button', { name: /^更多操作/ }).click()
  await page.getByLabel('添加批量文本文件', { exact: true }).setInputFiles(
    ['A', 'B', 'C'].map((name) => ({
      name: `${name}.txt`,
      mimeType: 'text/plain',
      buffer: Buffer.from(`来自 ${name} 的独有正文`),
    })),
  )
  await page.getByRole('button', { name: '移除 A.txt', exact: true }).click()
  await expect(page.locator('.batch-item')).toHaveCount(2)
  // 重设编码会重建等待条目，文件引用也应随同保留。
  await page.getByRole('combobox', { name: '批量读取编码', exact: true }).click()
  await page.getByRole('option', { name: 'UTF-8', exact: true }).click()
  await page.getByRole('button', { name: '开始处理', exact: true }).click()
  for (const name of ['B', 'C']) {
    const link = page.locator(`.batch-item a[download="${name}-整理.txt"]`)
    await expect(link).toBeVisible()
    expect(
      await page.evaluate(
        async (url) => (await fetch(url!)).text(),
        await link.getAttribute('href'),
      ),
    ).toBe(`来自 ${name} 的独有正文`)
  }
  await page.getByRole('button', { name: '打包下载 ZIP', exact: true }).click()
  const zipLink = page.locator('a[download="批量整理结果.zip"]')
  await expect(zipLink).toBeVisible()
  const files = unzipSync(
    new Uint8Array(
      await page.evaluate(
        async (url) => Array.from(new Uint8Array(await (await fetch(url!)).arrayBuffer())),
        await zipLink.getAttribute('href'),
      ),
    ),
  )
  expect(Object.keys(files).sort()).toEqual(['B-整理.txt', 'C-整理.txt'])
  for (const name of ['B', 'C'])
    expect(Buffer.from(files[`${name}-整理.txt`]).toString('utf8')).toBe(`来自 ${name} 的独有正文`)
})

test('移除已完成文件后回收单文件和旧 ZIP，再打包仅包含剩余文件', async ({ page }) => {
  await page.goto('/tools/#/text')
  await page.getByRole('button', { name: /^更多操作/ }).click()
  await page.getByLabel('添加批量文本文件', { exact: true }).setInputFiles(
    ['A', 'B', 'C'].map((name) => ({
      name: `${name}.txt`,
      mimeType: 'text/plain',
      buffer: Buffer.from(`正文 ${name}`),
    })),
  )
  await page.getByRole('button', { name: '开始处理', exact: true }).click()
  const removedLink = page.locator('.batch-item a[download="A-整理.txt"]')
  await expect(removedLink).toBeVisible()
  const removedUrl = await removedLink.getAttribute('href')
  const pack = page.getByRole('button', { name: '打包下载 ZIP', exact: true })
  await expect(pack).toBeEnabled()
  await pack.click()
  const zipLink = page.locator('a[download="批量整理结果.zip"]')
  await expect(zipLink).toBeVisible()
  const zipUrl = await zipLink.getAttribute('href')
  await page.getByRole('button', { name: '移除 A.txt', exact: true }).click()
  await expect(zipLink).toHaveCount(0)
  for (const url of [removedUrl, zipUrl])
    expect(
      await page.evaluate(async (url) => {
        try {
          await fetch(url!)
          return false
        } catch {
          return true
        }
      }, url),
    ).toBe(true)
  await pack.click()
  await expect(zipLink).toBeVisible()
  const files = unzipSync(
    new Uint8Array(
      await page.evaluate(
        async (url) => Array.from(new Uint8Array(await (await fetch(url!)).arrayBuffer())),
        await zipLink.getAttribute('href'),
      ),
    ),
  )
  expect(Object.keys(files).sort()).toEqual(['B-整理.txt', 'C-整理.txt'])
  expect(Buffer.from(files['B-整理.txt']).toString('utf8')).toBe('正文 B')
  expect(Buffer.from(files['C-整理.txt']).toString('utf8')).toBe('正文 C')
})

for (const change of ['移除', '清空', '改编码'] as const)
  test(`ZIP 打包中${change}队列不发布旧结果，恢复后下载内容正确`, async ({ page }) => {
    await page.goto('/tools/#/text')
    await page.getByRole('button', { name: /^更多操作/ }).click()
    const input = page.getByLabel('添加批量文本文件', { exact: true })
    const files = (names: string[]) =>
      names.map((name) => ({
        name: `${name}.txt`,
        mimeType: 'text/plain',
        buffer: Buffer.from(`正文 ${name}`),
      }))
    await input.setInputFiles(files(['A', 'B', 'C']))
    await page.getByRole('button', { name: '开始处理', exact: true }).click()
    await expect(page.locator('.batch-state.state-done')).toHaveCount(3)

    // 暂停真实打包的第一个文本 Blob 读取，跟踪是否发布了过期的 ZIP URL。
    await page.evaluate(() => {
      const state = window as Window & {
        textZipPaused?: boolean
        releaseTextZip?: () => void
        textZipReadCount: number
        textZipUrls: string[]
      }
      state.textZipReadCount = 0
      state.textZipUrls = []
      const originalRead = Blob.prototype.arrayBuffer
      const originalUrl = URL.createObjectURL
      const gate = new Promise<void>((resolve) => {
        state.releaseTextZip = resolve
      })
      let pause = true
      Blob.prototype.arrayBuffer = async function () {
        if (this.type === 'text/plain;charset=utf-8') {
          if (pause) {
            pause = false
            state.textZipPaused = true
            await gate
          }
          const result = await originalRead.call(this)
          state.textZipReadCount += 1
          return result
        }
        return originalRead.call(this)
      }
      URL.createObjectURL = function (blob) {
        const url = originalUrl.call(URL, blob)
        if (blob instanceof Blob && blob.type === 'application/zip') state.textZipUrls.push(url)
        return url
      }
    })
    const pack = page.getByRole('button', { name: '打包下载 ZIP', exact: true })
    const zipLink = page.locator('a[download="批量整理结果.zip"]')
    await pack.click()
    await page.waitForFunction(() => (window as Window & { textZipPaused?: boolean }).textZipPaused)
    if (change === '移除')
      await page.getByRole('button', { name: '移除 A.txt', exact: true }).click()
    else if (change === '清空')
      await page.getByRole('button', { name: '清空列表', exact: true }).click()
    else {
      await page.getByRole('combobox', { name: '批量读取编码', exact: true }).click()
      await page.getByRole('option', { name: 'UTF-8', exact: true }).click()
    }
    await page.evaluate(() =>
      (window as Window & { releaseTextZip?: () => void }).releaseTextZip?.(),
    )
    await expect
      .poll(() =>
        page.evaluate(() => (window as Window & { textZipReadCount: number }).textZipReadCount),
      )
      .toBe(3)
    await page.evaluate(
      () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
    )
    expect(
      await page.evaluate(() => (window as Window & { textZipUrls: string[] }).textZipUrls),
    ).toEqual([])
    await expect(zipLink).toHaveCount(0)

    const remaining =
      change === '移除' ? ['B', 'C'] : change === '清空' ? ['D', 'E'] : ['A', 'B', 'C']
    if (change === '清空') await input.setInputFiles(files(remaining))
    if (change !== '移除') {
      await page.getByRole('button', { name: '开始处理', exact: true }).click()
      await expect(page.locator('.batch-state.state-done')).toHaveCount(remaining.length)
    }
    await pack.click()
    await expect(zipLink).toBeVisible()
    const parts = unzipSync(
      new Uint8Array(
        await page.evaluate(
          async (url) => Array.from(new Uint8Array(await (await fetch(url!)).arrayBuffer())),
          await zipLink.getAttribute('href'),
        ),
      ),
    )
    expect(Object.keys(parts).sort()).toEqual(remaining.map((name) => `${name}-整理.txt`))
    for (const name of remaining)
      expect(Buffer.from(parts[`${name}-整理.txt`]).toString('utf8')).toBe(`正文 ${name}`)
  })
