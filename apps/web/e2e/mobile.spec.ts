import { expect, test, type Page } from '@playwright/test'

async function expectComfortableTargets(page: Page) {
  const sizes = await page
    .locator(
      '.app-shell button:not([role="switch"]):not([role="checkbox"]), .app-shell a[download], .app-shell .editor-tools > label',
    )
    .evaluateAll((elements) =>
      elements.flatMap((element) => {
        const box = element.getBoundingClientRect()
        if (!box.width || !box.height) return []
        return [
          {
            name: element.getAttribute('aria-label') ?? element.textContent?.trim(),
            width: box.width,
            height: box.height,
          },
        ]
      }),
    )
  expect(sizes.length).toBeGreaterThan(0)
  expect(sizes.filter((box) => box.width < 43.5 || box.height < 43.5)).toEqual([])
}

// 390px 手机宽度核对：核心控件可达、无横向溢出（溢出是移动端最常见的回归）
test.use({ viewport: { width: 390, height: 844 } })

async function expectNoHorizontalOverflow(page: import('@playwright/test').Page) {
  const overflow = await page.evaluate(() => {
    const root = document.scrollingElement ?? document.documentElement
    return { scrollWidth: root.scrollWidth, innerWidth: window.innerWidth }
  })
  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 1)
}

test('首页：五个工具卡片单列可达', async ({ page }) => {
  await page.goto('/tools/')
  await expect(page.getByRole('heading', { name: '全部工具' })).toBeVisible()
  for (const title of ['文本整理', '文件格式转换', '表格工具', 'PDF 页面整理', '批量重命名'])
    await expect(page.locator('.tool-card', { hasText: title })).toBeVisible()
  await expectNoHorizontalOverflow(page)
})

test('文件工具：压缩模式选项换行展示，队列长文件名不断行溢出', async ({ page }) => {
  await page.goto('/tools/#/files')
  await page.getByRole('tab', { name: '图片' }).click()
  await page.getByRole('button', { name: '图片压缩' }).click()
  await expect(page.getByRole('combobox', { name: '目标大小' })).toBeVisible()
  // 最小合法 PNG（1×1），扩展名必须满足压缩模式的 accept 校验
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  )
  await page.setInputFiles('input[aria-label="选择待转换文件"]', {
    name: '一个特别特别特别长的中文文件名用来测试换行行为是否正常.png',
    mimeType: 'image/png',
    buffer: png,
  })
  await expect(page.locator('.file-row')).toBeVisible()
  await expectNoHorizontalOverflow(page)
})

test('文本工具：更多操作面板与批量替换控件在窄屏可用', async ({ page }) => {
  await page.goto('/tools/#/text')
  await page.getByRole('button', { name: '更多操作' }).click()
  await expect(page.getByRole('textbox', { name: '第 1 条查找' })).toBeVisible()
  await expectNoHorizontalOverflow(page)
})

test('表格对比：双栏折叠为单列，交换图标竖排', async ({ page }) => {
  await page.goto('/tools/#/compare')
  const grid = page.locator('.compare-grid')
  await expect(grid).toBeVisible()
  const direction = await grid.evaluate((element) => getComputedStyle(element).gridTemplateColumns)
  expect(direction.split(' ').length).toBe(1) // 单列
  await expectNoHorizontalOverflow(page)
})

test('PDF 整理与重命名：主控件在视口内且无横向溢出', async ({ page }) => {
  await page.goto('/tools/#/pdf')
  await expect(page.getByRole('heading', { name: 'PDF 页面整理' })).toBeVisible()
  await expect(page.locator('.file-drop')).toBeVisible()
  await expectNoHorizontalOverflow(page)
  await page.goto('/tools/#/rename')
  await expect(page.getByRole('heading', { name: '批量重命名' })).toBeVisible()
  await page.getByRole('button', { name: '统一名称', exact: true }).click()
  await expect(page.getByRole('textbox', { name: '统一名称' })).toBeVisible()
  await expectNoHorizontalOverflow(page)
})

test('表格工具：选项行换行且不溢出', async ({ page }) => {
  await page.goto('/tools/#/table')
  await expect(page.getByRole('heading', { name: '表格工具' })).toBeVisible()
  await expect(
    page.getByRole('button', { name: '添加表格文件（CSV / XLSX，最多 10 个）' }),
  ).toBeVisible()
  await expectNoHorizontalOverflow(page)
})

for (const width of [320, 390]) {
  test(`${width}px: 文本页签、导入与结果按钮具有舒适点击区域`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 })
    await page.goto('/tools/#/text')
    await expect(page.getByRole('heading', { name: '文本整理', exact: true })).toBeVisible()
    await page.getByRole('textbox', { name: '原始文本', exact: true }).fill('  手机   整理')
    await expect(page.getByRole('status').filter({ hasText: '文本整理已完成' })).toBeAttached()
    await expectComfortableTargets(page)
    await page.getByRole('tab', { name: '整理结果', exact: true }).click()
    const result = page.getByRole('textbox', { name: '整理结果', exact: true })
    await expect(result).toBeVisible()
    await expect(result).toHaveValue('手机 整理')
    await expectComfortableTargets(page)
    await expectNoHorizontalOverflow(page)
  })

  test(`${width}px: 文件模式与重命名队列操作扩大后仍可达`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 })
    await page.goto('/tools/#/files')
    await expect(page.getByRole('heading', { name: '文件格式转换', exact: true })).toBeVisible()
    await expectComfortableTargets(page)
    await expectNoHorizontalOverflow(page)
    await page.goto('/tools/#/rename')
    await page.setInputFiles('input[aria-label="选择需要重命名的文件"]', [
      { name: '一个很长的原始文件名-a.txt', mimeType: 'text/plain', buffer: Buffer.from('a') },
      { name: 'b.txt', mimeType: 'text/plain', buffer: Buffer.from('b') },
    ])
    await expect(page.locator('.rename-new input')).toHaveCount(2)
    await expectComfortableTargets(page)
    await page.getByRole('button', { name: /生成 ZIP/ }).click()
    await expect(page.locator('a[download]')).toBeVisible()
    await expectComfortableTargets(page)
    await expectNoHorizontalOverflow(page)
  })
}

test('手机快捷工具提示可横向查看，末尾入口获得焦点后仍可进入', async ({ page }) => {
  await page.goto('/tools/')
  await expect(page.getByText('左右滑动，查看全部 6 项工具')).toBeVisible()
  const shelf = page.locator('.tool-shelf')
  await expect(shelf).toHaveAttribute('aria-describedby', 'tool-shelf-hint')
  const compare = shelf.getByRole('link', { name: '表格对比', exact: true })
  await compare.focus()
  await expect.poll(() => shelf.evaluate((list) => list.scrollLeft)).toBeGreaterThan(0)
  const bounds = await compare.boundingBox()
  expect(bounds!.x).toBeGreaterThanOrEqual(0)
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(391)
  await compare.press('Enter')
  await expect(page.getByRole('heading', { name: '表格对比', exact: true })).toBeVisible()
})
