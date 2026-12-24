import { test, expect } from '@playwright/test';

test('the observatory is reachable from the narrow header and astronomy articles', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/astronomy/');
  const header = page.getByRole('navigation', { name: '주 메뉴' });
  await expect(header.getByRole('link', { name: '세계 지도' })).toBeVisible();
  const observatory = header.getByRole('link', { name: '천문대' });
  await expect(observatory).toBeVisible();
  await expect(observatory).toHaveAttribute('href', '/observatory/');
  const links = page.getByRole('navigation', { name: '천문대 바로가기' });
  await expect(links.locator('a[href*="#"]')).toHaveCount(7);
  await page.goto('/astronomy/calendars');
  await expect(links.getByText('다섯 역법 비교')).toHaveAttribute('href', '/observatory/#calendar/compare');
  await page.goto('/astronomy/satellites');
  await expect(links.getByText('일식과 월식 찾기')).toHaveAttribute('href', '/observatory/#events');
});

test('the atlas passes the selected point or map centre to the sky view', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 800 });
  await page.goto('/geography/');
  const map = page.locator('.atlas');
  const link = map.getByRole('link', { name: '이곳에서 하늘 보기' });
  await expect(link).toHaveAttribute('href', '/observatory/?lat=0.00000&lon=0.00000#sky');
  const canvas = map.locator('canvas');
  await canvas.scrollIntoViewIfNeeded();
  const { width, height } = (await canvas.boundingBox())!;
  await canvas.click({ position: { x: width / 4, y: height * .75 } });
  await expect(map.locator('.map-coordinates')).toContainText('관측점');
  const target = new URL((await link.getAttribute('href'))!, page.url());
  expect(target.hash).toBe('#sky');
  expect(Math.abs(Number(target.searchParams.get('lat')) + 45)).toBeLessThan(1);
  expect(Math.abs(Number(target.searchParams.get('lon')) + 90)).toBeLessThan(1);
  await map.getByLabel('지도 지역').selectOption({ label: '나이유마' });
  await expect(link).toHaveAttribute('href', '/observatory/?lat=-64.00000&lon=66.00000#sky');
});
