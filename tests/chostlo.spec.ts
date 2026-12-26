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
  // Compare like-for-like tiles, after the overview has given way to the regional relief.
  await expect(canvas).toHaveAttribute('data-level','4');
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
  await expect(canvas).toHaveAttribute('data-level','4');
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
      expect(loads).toContain('/canon-assets/v2.3.0/spread-'+period+'-'+id+'.webp');
      await expect(atlas.locator('.map-key span')).toHaveText(id === 'all' ? all : [name]);
      await expect(scale).toHaveText(start);
      await expect(atlas.locator('.map-indicator')).toBeEmpty();
      if (id === 'all') await expect(atlas.locator('.map-info')).toContainText('빗금');
    }
  }
  await expect(atlas.locator('.map-info')).toContainText('상고대 초기');
});

test('spread labels leave the small Arangsangar lake district visible', async ({ page }) => {
  await page.addInitScript(() => {
    const draw = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function(text, x, y, ...args) {
      if (text === '아울란' || text === '아랑상가르') {
        const metrics = this.measureText(text);
        const halfStroke = this.lineWidth / 2;
        if (text === '아울란') this.canvas.dataset.aulanTop = String(y - metrics.actualBoundingBoxAscent - halfStroke);
        else this.canvas.dataset.arangBottom = String(y + metrics.actualBoundingBoxDescent + halfStroke);
      }
      draw.call(this, text, x, y, ...args);
    };
  });
  for (const width of [360, 1280]) {
    await page.setViewportSize({ width, height: 830 });
    await page.goto('/history/expansion');
    const atlas = page.locator('#atlas');
    await expect(atlas.locator('canvas')).toBeVisible();
    for (const [region, zoom, latitude] of [
      ['세계 전체', 1, 0], ['아울란', 2.12, -40], ['아울란 북동부', 6.3, -10],
    ] as const) {
      await atlas.getByLabel('지도 지역').selectOption({ label:region });
      await expect(atlas.locator('.map-scale')).toContainText(zoom.toFixed(1)+'×');
      const bounds = await atlas.locator('canvas').evaluate((el, {zoom, latitude}) => {
        const degree = Math.min(el.clientWidth/360, el.clientHeight/180)*zoom;
        const y = (south:number) => el.clientHeight/2+(latitude+south)*degree;
        return { north:y(16.8), south:y(20.2), aulanTop:Number(el.dataset.aulanTop), arangBottom:Number(el.dataset.arangBottom) };
      }, {zoom, latitude});
      if (zoom < 3.25) expect(bounds.aulanTop).toBeGreaterThan(bounds.south);
      if (zoom >= 2) expect(bounds.arangBottom).toBeLessThan(bounds.north);
      if (region === '아울란 북동부' && width === 360) {
        const scale = await atlas.locator('.map-scale').evaluate((el:HTMLElement) => el.offsetTop + el.offsetHeight);
        expect(scale).toBeLessThan(bounds.north);
      }
    }
  }
});

test('the northeastern Aullan range appears later and stays distinct from Naiyuma', async ({ page }) => {
  await page.goto('/people/mollobolgeu');
  const atlas = page.locator('#atlas');
  await expect(atlas.locator('.map-info')).toContainText('나이유마');
  await atlas.getByRole('button', { name:'아울란 북동부 확대' }).click();
  await expect(atlas.locator('.map-region option:checked')).toHaveText('아울란 북동부');
  await expect(atlas.locator('.map-scale')).toContainText('6.3×');
  await expect(atlas.locator('canvas')).toHaveAttribute('data-level','4');
  // At the regional preset, inspect a four-degree square at 52°E 10°S.
  const purplePixels = () => atlas.locator('canvas').evaluate(async (el: HTMLCanvasElement) => {
    await new Promise(requestAnimationFrame);
    const degree = Math.min(el.width/360, el.height/180)*6.3;
    const x = el.width/2+(52-45)*degree, y = el.height/2;
    const pixels = el.getContext('2d')!.getImageData(x-2*degree, y-2*degree, 4*degree, 4*degree).data;
    let count = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      // Violet has red above green. A lake with RGB (67,137,166) also passes both blue thresholds.
      if (pixels[i] > pixels[i+1] && pixels[i+2] - pixels[i] > 20 && pixels[i+2] - pixels[i+1] > 25) count++;
    }
    return count;
  });
  expect(await purplePixels()).toBe(0);
  await atlas.getByLabel('확산 시기').selectOption('proto');
  await expect(atlas.locator('.map-info strong')).toContainText('원고대 말');
  expect(await purplePixels()).toBe(0);
  await atlas.getByLabel('확산 시기').selectOption('early');
  await expect(atlas.locator('.map-info')).toContainText('아랑상가르 몰로볼그의 생활권이 아울란 북동부까지');
  expect(await purplePixels()).toBeGreaterThan(10);
  await expect(atlas.locator('.map-info')).toContainText('나이유마 계통은 역사시대');
  const link = atlas.locator('.map-read');
  await expect(link).toHaveAttribute('href', '/people/mollobolgeu#아울란의-두-확산-경로');
  await expect(page.locator('#아울란의-두-확산-경로')).toHaveCount(1);
  await atlas.getByLabel('지성 종족').selectOption('all');
  await expect(atlas.locator('.map-info strong')).toContainText('다섯 종족 전체');
  await expect(atlas.locator('.map-info')).toContainText('아울란 북동부까지');
});

test('Hawia and Sseukuuhu share a shortcut to western Hruskrung', async ({ page }) => {
  await page.goto('/people/hawia');
  const atlas = page.locator('#atlas');
  for (const id of ['hawia','sseukuuhu'] as const) {
    await atlas.getByLabel('지성 종족').selectOption(id);
    await expect(atlas.locator('.map-info strong')).toContainText(peoples[id]);
    await atlas.getByRole('button', { name:'흐루스크룽 서부 확대' }).click();
    await expect(atlas.locator('.map-region option:checked')).toHaveText('흐루스크룽 서부');
    await expect(atlas.locator('.map-scale')).toContainText('7.0×');
    await atlas.locator('.zoom-reset').click();
  }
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
  await expect(image).toHaveAttribute('src','/canon-assets/v2.3.0/spread-pre-hawia.webp');
  await page.goto('/people/mollobolgeu');
  await expect(atlas.getByRole('link', {name:/두 확산 경로/})).toHaveAttribute('href', '/people/mollobolgeu#아울란의-두-확산-경로');
  await context.close();
});

test('the eastern rivers preset follows the southward extent of Hawia', async ({ page }) => {
  await page.goto('/people/hawia');
  const atlas=page.locator('#atlas');
  await expect(atlas.locator('.map-info')).toContainText('동부 하위아');
  await atlas.getByLabel('지도 지역').selectOption({ label:'흐루스크룽 동부 하천권' });
  await expect(atlas.locator('.map-scale')).toContainText('7.5×');
  const amber=await atlas.locator('canvas').evaluate(async (el:HTMLCanvasElement) => {
    await new Promise(requestAnimationFrame);
    const unit=Math.min(el.width/360,el.height/180)*7.5;
    const p=el.getContext('2d')!.getImageData(el.width/2+4*unit,el.height/2+3*unit,4*unit,3*unit).data;
    let count=0;
    for(let i=0;i<p.length;i+=4) if(p[i]-p[i+1]>35 && p[i+1]-p[i+2]>35) count++;
    return count;
  });
  expect(amber).toBeGreaterThan(10);
});
