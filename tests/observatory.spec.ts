import { test, expect } from '@playwright/test';

test('the browser computes locally and restores a shared moment across views', async ({ page }) => {
  test.setTimeout(100_000);
  const errors: string[] = [], blocks = new Set<string>();
  page.on('pageerror', err => errors.push(err.message));
  page.on('response', res => {
    if (!res.ok() && res.status() !== 304) errors.push(res.url());
    if (/orbit-\d+\.npz$/.test(res.url())) blocks.add(res.url());
    if (res.url().includes('/v1/')) errors.push(res.url());
  });
  await page.goto('/observatory/?lat=-64.44&lon=66.12&year=-100#sky');
  await expect(page.locator('.sky-heading p')).toContainText('64.44°S', {timeout:60_000});
  await expect(page.locator('#date')).toContainText('제전 100년');
  await expect(page.locator('[data-view]')).toHaveCount(7);
  await expect(page.locator('.sky-moons [data-target]')).toHaveCount(2);
  expect(blocks.size).toBeGreaterThan(0);
  expect(blocks.size).toBeLessThanOrEqual(2);
  await page.locator('#settings').click();
  const link = new URL(await page.locator('input[name="share"]').inputValue());
  expect(link.searchParams.get('lon')).toBe('66.12');
  expect(Number(link.searchParams.get('t'))).toBeGreaterThan(0);
  await page.keyboard.press('Escape');
  await page.locator('[data-view="orbits"]').click();
  await expect(page.locator('.orb-msg[hidden]')).toBeAttached({timeout:15_000});
  await page.locator('[data-view="calendar"]').click();
  await expect(page.locator('.cal-cell').first()).toBeVisible({timeout:15_000});
  await expect(page.locator('#date')).toContainText('제전 100년');
  expect(errors).toEqual([]);
});
