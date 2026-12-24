import { test, expect, type Page } from '@playwright/test';

const pause = '자전과 공전 일시 정지';
const play = '자전과 공전 재생';

async function expectPoster(page: Page) {
  const poster = page.locator('.orbit-poster');
  await expect(page.locator('.orbit-hero')).toHaveAttribute('data-state', 'static');
  await expect(poster).toBeVisible();
  await expect.poll(() => poster.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
}

test('the project introduction and the world map remain available without JavaScript', async ({ browser, baseURL }) => {
  const page = await browser.newPage({ baseURL, javaScriptEnabled: false });
  try {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('카르틀란');
    await expectPoster(page);
    const intro = page.locator('#project');
    await expect(intro).toBeVisible();
    await expect(intro).toContainText('고물 창고');
    await expect(intro).toContainText('진실의 위계');
    const world = page.locator('.header-nav').getByRole('link', { name: '세계 지도' });
    await expect(world).toHaveAttribute('href', '/#atlas');
    await world.click();
    await expect(page).toHaveURL(/\/#atlas$/);
    await expect(page.locator('#atlas .map-base')).toBeInViewport();
    await page.goto('/search/');
    await expect(page.locator('.search-results a[href="/"] h2')).toHaveText('프로젝트 카르틀란');
  } finally {
    await page.close();
  }
});

test('without WebGL the hero displays its poster and the atlas still renders', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => {
    const proto = HTMLCanvasElement.prototype;
    proto.getContext = new Proxy(proto.getContext, {
      apply(target, canvas, args) {
        return /webgl/.test(args[0]) ? null : Reflect.apply(target, canvas, args);
      },
    });
  });
  await page.goto('/');
  await page.locator('#atlas').scrollIntoViewIfNeeded();
  await expect(page.locator('#atlas canvas')).toBeVisible();
  await expectPoster(page);
  expect(errors).toEqual([]);
});

test('the hero and map panel fit narrow mobile screens', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await page.evaluate(() => document.fonts.ready);
    const hero = page.locator('.orbit-hero');
    const panel = hero.locator('.orbit-detail');
    await expect(panel).toBeVisible();
    await expect(panel.locator('.orbit-label')).toBeVisible();
    const rect = await panel.boundingBox();
    const intro = await page.locator('#project').boundingBox();
    expect(rect!.x).toBeGreaterThanOrEqual(-1);
    expect(rect!.x + rect!.width).toBeLessThanOrEqual(width + 1);
    expect(rect!.y + rect!.height).toBeLessThanOrEqual(intro!.y + 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
});

test.describe('WebGL2 orbital scene', () => {
  test.beforeEach(async ({ page }) => {
    const available = await page.evaluate(() => !!document.createElement('canvas').getContext('webgl2'));
    test.skip(!available, 'WebGL2 unavailable in this browser. The poster tests cover the fallback.');
  });

  test('the rotating planet starts automatically and is controllable from the keyboard', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/');
    const hero = page.locator('.orbit-hero');
    await expect(hero).toHaveAttribute('data-state', 'playing', { timeout: 15_000 });
    await expect(hero.locator('canvas.orbit-render')).toBeVisible();
    await expect(hero.locator('.starfield')).toBeVisible();
    const toggle = hero.locator('.orbit-toggle');
    await expect(toggle).toHaveAccessibleName(pause);
    await toggle.press('Space');
    await expect(hero).toHaveAttribute('data-state', 'paused');
    await expect(toggle).toHaveAccessibleName(play);
    await toggle.press('Enter');
    await expect(hero).toHaveAttribute('data-state', 'playing');
    await expect(toggle).toHaveAccessibleName(pause);
  });

  test('reduced motion starts paused and each preview opens the corresponding atlas layer', async ({ page }) => {
    test.setTimeout(45_000);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    const hero = page.locator('.orbit-hero');
    await expect(hero).toHaveAttribute('data-state', 'paused', { timeout: 15_000 });
    await expect(hero.locator('.orbit-toggle')).toHaveAccessibleName(play);
    await expect(hero.locator('.orbit-mode')).toHaveCount(3);
    const open = hero.locator('.orbit-open');
    await expect(open).toHaveAttribute('href', '#atlas');
    for (const [label, title, layer] of [
      ['생물', '생물 분포도', 'bio'],
      ['기온', '기온 분포도', 'temperature'],
      ['지형', '지형도', 'relief'],
    ]) {
      const button = hero.locator('.orbit-mode').filter({ hasText: label });
      await button.click();
      await expect(button).toHaveAttribute('aria-pressed', 'true');
      await expect(hero.locator('.orbit-mode[aria-pressed="true"]')).toHaveCount(1);
      await expect(hero.locator('.orbit-detail .orbit-label')).toHaveText(title);
      await open.click();
      await expect(page.locator('#atlas .map-layer')).toHaveValue(layer);
      await expect(page.locator('#atlas canvas')).toBeInViewport();
    }
  });
});
