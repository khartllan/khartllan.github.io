import { expect, test } from '@playwright/test';

const peoples = {
  aasse: '아아쎄', hawia: '하위아', mollobolgeu: '몰로볼그', sseukuuhu: '쓰쿠우후', kajubin: '카주빈',
};
const all = Object.values(peoples);
const eras = { pre: '선사시대 말', proto: '원고대 말', early: '상고대 말' };

test('the prehistoric range overlay zooms to Chostlo and leaves the original relief intact', async ({ page }) => {
  await page.goto('/');
  const atlas = page.locator('#atlas');
  const layer = atlas.locator('.map-layer');
  const canvas = atlas.locator('canvas');
  const frame = async () => canvas.evaluate(async (el: HTMLCanvasElement) => {
    await new Promise(requestAnimationFrame);
    const ctx = el.getContext('2d')!;
    const pixels = ctx.getImageData(0, 0, el.width, el.height).data;
    let green = 0, purple = 0;
    for (let i = 0; i < pixels.length; i += 16) {
      if (pixels[i+1] - pixels[i] > 45 && pixels[i+1] - pixels[i+2] > 20) green++;
      if (pixels[i] - pixels[i+1] > 45 && pixels[i+2] - pixels[i+1] > 20) purple++;
    }
    return { green, purple };
  });
  await expect(canvas).toBeVisible();
  await atlas.getByLabel('지도 지역').selectOption({ label:'초스틀로 산맥' });
  await expect(atlas.locator('.map-scale')).toContainText('5.0×');
  const relief = await frame();
  await layer.selectOption({ label: '다섯 종족의 확산' });
  await expect(atlas.locator('.map-info')).toContainText('트하카트강');
  await expect(atlas.locator('.map-key span')).toHaveText(all);
  await expect(atlas.locator('.map-read')).toHaveAttribute('href', '/history/expansion');
  const ranges = await frame();
  expect(ranges.green).toBeGreaterThan(relief.green);
  expect(ranges.purple).toBeGreaterThan(relief.purple);
  await atlas.locator('.zoom-reset').click();
  await expect(atlas.locator('.map-scale')).toContainText('1.0×');
  await atlas.getByRole('button', { name:'초스틀로 확대' }).click();
  await expect(atlas.locator('.map-region option:checked')).toHaveText('초스틀로 산맥');
  await expect(atlas.locator('.map-scale')).toContainText('5.0×');
  await layer.selectOption('relief');
  await expect(atlas.locator('.map-info strong')).toContainText('지형');
  await expect(atlas.locator('.map-era')).toBeHidden();
  await expect(atlas.locator('.map-people')).toBeHidden();
  expect(await frame()).toEqual(relief);
});

test('all 18 spread overlays load individually and preserve the selected region', async ({ page }) => {
  test.setTimeout(90_000);
  const loads: string[] = [];
  page.on('response', res => {
    const path = new URL(res.url()).pathname;
    if (path.includes('/spread-') && res.ok()) loads.push(path);
  });
  await page.goto('/history/expansion');
  const atlas = page.locator('#atlas');
  await expect(atlas.locator('canvas')).toBeVisible();
  await atlas.getByRole('button', { name:'초스틀로 확대' }).click();
  const scale = atlas.locator('.map-scale');
  await expect(scale).toContainText('5.0×');
  const start = await scale.innerText();
  for (const [period, era] of Object.entries(eras)) {
    await atlas.getByLabel('확산 시기').selectOption(period);
    for (const [id, name] of Object.entries({ all:'다섯 종족 전체', ...peoples })) {
      await atlas.getByLabel('지성 종족').selectOption(id);
      await expect(atlas.locator('.map-info strong')).toHaveText(era+' · '+name);
      expect(loads).toContain('/canon-assets/v2.2.0/spread-'+period+'-'+id+'.webp');
      await expect(atlas.locator('.map-key span')).toHaveText(id === 'all' ? all : [name]);
      await expect(scale).toHaveText(start);
      await expect(atlas.locator('.map-indicator')).toBeEmpty();
      if (id === 'all') await expect(atlas.locator('.map-info')).toContainText('빗금');
    }
  }
  await expect(atlas.locator('.map-info')).toContainText('상고대 초기');
});

test('people and history chapters open on the corresponding prehistoric ranges on mobile', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 360, height: 800 });
  const pages = new Map(['/people/', '/history/', '/history/chronology', '/history/expansion'].map(path => [path, 'all']));
  for (const id of Object.keys(peoples)) pages.set('/people/'+id, id);
  for (const [path, id] of pages) {
    await page.goto(path);
    const atlas = page.locator('#atlas');
    await expect(atlas.locator('.map-layer')).toHaveValue('precivil');
    await expect(atlas.locator('.map-people')).toHaveValue(id);
    await expect(atlas.locator('.map-era')).toHaveValue('pre');
    await expect(atlas.locator('.map-info')).toContainText('선사시대 말');
    await expect(atlas.locator('.map-key span')).toHaveText(id === 'all' ? all : [peoples[id as keyof typeof peoples]]);
    await expect(atlas.locator('.map-info')).toContainText('국경을 뜻하지 않습니다');
    await expect(atlas.locator('.map-indicator')).toBeEmpty();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  }
});

test('the historical spread and its key remain readable without scripts', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ javaScriptEnabled:false, baseURL });
  const page = await context.newPage();
  await page.goto('/people/hawia');
  const atlas = page.locator('#atlas');
  await expect(atlas.locator('.map-key span')).toHaveText(['하위아']);
  const image = atlas.getByAltText('선사시대 말까지 확인된 하위아의 생활권');
  await expect(image).toBeVisible();
  await expect(image).toHaveJSProperty('naturalWidth', 3600);
  await context.close();
});
