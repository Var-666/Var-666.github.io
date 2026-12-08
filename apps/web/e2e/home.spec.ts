import { expect, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.goto('/tools/')
  await expect(page.getByRole('heading', { name: '全部工具' })).toBeVisible()
})

test('工具首页只保留网站导航、导入区和五个工具入口', async ({ page }) => {
  await expect(page.getByRole('navigation', { name: '网站导航' })).toBeVisible()
  await expect(page.locator('.site-header')).toHaveCount(0)
  await expect(page.getByRole('searchbox')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: '常见任务', exact: true })).toHaveCount(0)
  await expect(page.locator('.tool-card')).toHaveCount(5)
  await expect(page.locator('.tool-count')).toHaveCount(0)
  await expect(
    page
      .locator('.tool-card')
      .filter({ has: page.getByRole('heading', { name: '表格工具', exact: true }) }),
  ).toHaveCount(1)
})

test('统一表格入口可切换两个模式，返回后批量导入草稿保留', async ({ page }) => {
  await page
    .locator('.tool-card')
    .filter({ has: page.getByRole('heading', { name: '表格工具', exact: true }) })
    .click()
  await expect(page.getByRole('heading', { name: '表格工具', exact: true })).toBeVisible()
  await page.getByLabel('添加表格文件', { exact: true }).setInputFiles({
    name: 'draft.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('编号,名称\n001,甲'),
  })
  await expect(page.locator('.table-file-row')).toContainText('draft.csv')
  await page.getByRole('tab', { name: '表格对比', exact: true }).click()
  await expect(page.getByRole('heading', { name: '表格对比', exact: true })).toBeVisible()
  await page.getByRole('tab', { name: '批量处理', exact: true }).click()
  await expect(page.locator('.table-file-row')).toContainText('draft.csv')
})

test('收藏工具保存到本地，刷新后仍在常用区', async ({ page }) => {
  await page.getByRole('button', { name: '收藏批量重命名' }).click()
  await expect(page.getByRole('heading', { name: '常用工具' })).toBeVisible()
  // 本地只保存工具 id，不含任何正文或文件内容
  const stored = await page.evaluate(() => localStorage.getItem('var-favorite-tools'))
  expect(JSON.parse(stored ?? '[]')).toEqual(['rename'])
  await page.reload()
  await expect(page.getByRole('heading', { name: '常用工具' })).toBeVisible()
  await expect(page.getByRole('button', { name: '取消收藏批量重命名' })).toBeVisible()
  await page.getByRole('button', { name: '取消收藏批量重命名' }).click()
  await expect(page.getByRole('heading', { name: '常用工具' })).toHaveCount(0)
})

test('打开过的工具出现在最近使用', async ({ page }) => {
  await page.locator('.tool-card').filter({ hasText: 'PDF 页面整理' }).click()
  await expect(page).toHaveURL(/#\/pdf$/)
  // 面包屑只在进入工具后渲染，等待它确认 React 已处理导航（避免 URL 与状态间的竞态）
  await expect(page.locator('.tool-breadcrumb')).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('heading', { name: '全部工具' })).toBeVisible()
  await expect(page.getByRole('heading', { name: '最近使用' })).toBeVisible()
  await expect(page.locator('.task-chip').filter({ hasText: 'PDF 页面整理' }).first()).toBeVisible()
})

test('功能详情默认收起，卡片链接能重复展开，键盘可切换工具', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const disclosure = page.locator('.cap-disclosure')
  const summary = disclosure.locator('summary')
  await expect(disclosure).not.toHaveAttribute('open')
  await expect(page.getByRole('tablist', { name: '选择工具' })).toBeHidden()
  await page.getByRole('link', { name: 'PDF 页面整理功能详解', exact: true }).click()
  await expect(disclosure).toHaveAttribute('open', '')
  await expect(page.getByRole('tab', { name: 'PDF 页面整理', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  )
  await expect(page.getByRole('tabpanel')).toContainText('列表最多 100 页')
  expect(
    await page.getByRole('tablist', { name: '选择工具' }).evaluate((list) =>
      Array.from(list.querySelectorAll('[role="tab"]')).every((tab) => {
        const panel = document.getElementById(tab.getAttribute('aria-controls') ?? '')
        return (
          panel?.getAttribute('role') === 'tabpanel' &&
          panel.getAttribute('aria-labelledby') === tab.id
        )
      }),
    ),
  ).toBe(true)
  await expect(summary).toBeFocused()
  await summary.press('Enter')
  await expect(disclosure).not.toHaveAttribute('open')
  // URL 没变，再次点击同一详情链接也要展开。
  await page.getByRole('link', { name: 'PDF 页面整理功能详解', exact: true }).click()
  await expect(disclosure).toHaveAttribute('open', '')
  await page.getByRole('tab', { name: 'PDF 页面整理', exact: true }).press('ArrowRight')
  const rename = page.getByRole('tab', { name: '批量重命名', exact: true })
  await expect(rename).toBeFocused()
  await expect(rename).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('tabpanel')).toContainText('最多 100 个文件')
  await expect(
    page.getByRole('tabpanel').getByRole('link', { name: '打开批量重命名' }),
  ).toHaveAttribute('href', '#/rename')
})

test('详情深链接与浏览器返回展开对应工具，保留表格两个模式', async ({ page }) => {
  await page.goto('/tools/#cap-table')
  const disclosure = page.locator('.cap-disclosure')
  await expect(disclosure).toHaveAttribute('open', '')
  const table = page.getByRole('tab', { name: '表格工具', exact: true })
  await expect(table).toHaveAttribute('aria-selected', 'true')
  const panel = page.getByRole('tabpanel')
  await expect(panel).toContainText('合计 20 万行 · 100 万格')
  await expect(panel.getByRole('link', { name: '批量处理', exact: true })).toHaveAttribute(
    'href',
    '#/table',
  )
  await panel.getByRole('link', { name: '表格对比', exact: true }).click()
  await expect(page.getByRole('heading', { name: '表格对比', exact: true })).toBeVisible()
  await page.goBack()
  await expect(disclosure).toHaveAttribute('open', '')
  await expect(table).toHaveAttribute('aria-selected', 'true')
  await page.getByRole('link', { name: '批量重命名功能详解', exact: true }).click()
  await expect(page.getByRole('tab', { name: '批量重命名', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  )
  await page.goBack()
  await expect(table).toHaveAttribute('aria-selected', 'true')
})
