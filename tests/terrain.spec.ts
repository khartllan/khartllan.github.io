import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

const root='/canon-assets/v2.4.0/';

test('the atlas reveals smaller catchments at successive levels and preserves the selected class', async ({page})=>{
  const errors:string[]=[];
  page.on('response',r=>{if(r.url().includes(root)&&!r.ok()) errors.push(r.url());});
  await page.goto('/geography/rivers');
  const atlas=page.locator('#atlas');
  const view=atlas.locator('canvas');
  const region=atlas.locator('.map-region');
  const fine=atlas.getByRole('button',{name:'250–2,500',exact:true});
  const buried=atlas.getByRole('button',{name:'지하 구간 포함'});
  await expect(view).toHaveAttribute('data-level','0');
  await expect(fine).toBeDisabled();
  await expect(buried).toBeDisabled();
  await region.selectOption('2');
  await expect(view).toHaveAttribute('data-level','4');
  await expect(atlas.getByRole('button',{name:'2,500–25,000',exact:true})).toBeEnabled();
  await region.selectOption('7');
  await expect(view).toHaveAttribute('data-level','16');
  await expect(buried).toBeEnabled();
  await fine.click();
  await expect(fine).toHaveAttribute('aria-pressed','true');
  await expect.poll(()=>view.evaluate((c:HTMLCanvasElement)=>{
    const px=c.getContext('2d')!.getImageData(0,0,c.width,c.height).data;
    let count=0;
    for(let j=0;j<px.length;j+=4) if(px[j]===152&&px[j+1]===29&&px[j+2]===50) count++;
    return count;
  })).toBeGreaterThan(5);
  await region.selectOption('0');
  await expect(atlas.locator('.map-indicator')).toContainText('더 확대');
  await fine.click();
  await expect(fine).toBeDisabled();
  await atlas.locator('.map-layer').selectOption('relief');
  await expect(atlas.locator('.map-info')).toContainText('해발고도');
  await region.selectOption('5');
  await expect(view).toHaveAttribute('data-level','8');
  expect(errors).toEqual([]);
});

test('a missing detail tile leaves the full overview available',async ({page})=>{
  await page.route('**/rivers-16-*.webp',route=>route.abort());
  await page.goto('/geography/rivers');
  const view=page.locator('#atlas canvas');
  await expect(view).toHaveAttribute('data-level','0');
  await page.locator('.map-region').selectOption('7');
  await expect(view).toHaveAttribute('data-level','-1');
  await expect(page.locator('.map-info')).toContainText('전역 지도');
  await page.locator('.zoom-reset').click();
  await expect(view).toHaveAttribute('data-level','0');
});

test('the revised elevation and six published skylines match the packaged observatory', async ({page})=>{
  const modules=JSON.parse(readFileSync('dist/observatory/runtime/modules.json','utf8'));
  for (const [i,height] of [2540,354,7493,4448,1362,2074].entries()) {
    const site=JSON.parse(modules['web/assets/ridge'+i+'.json']);
    expect(site.height_m).toBe(height);
    expect(site.elevation_m).toBe(height-2);
    expect(site.source).toBe('hydro50-v1');
    expect(site.silhouette).toHaveLength(1800);
    expect(site.horizon).toHaveLength(180);
  }
  await page.goto('/astronomy/satellites');
  await expect(page.locator('.prose')).toContainText('3.36°');
  await page.goto('/editions/v2.3.0/astronomy/satellites');
  await expect(page.locator('.prose')).toContainText('3.09°');
  await page.goto('/editions/v2.3.0/history/expansion');
  await expect(page.locator('.prose img[src*="/v2.4.0/"]')).toHaveCount(0);
});

test('the hydrology chapter has a matching static fallback',async ({browser,baseURL})=>{
  const page=await browser.newPage({baseURL,javaScriptEnabled:false});
  try{
    await page.goto('/geography/rivers');
    await expect(page.locator('#atlas .map-base')).toHaveAttribute('src',root+'rivers.webp');
    await expect(page.locator('.prose img[src$="people-aasse-confluence.webp"]')).toBeVisible();
  } finally{await page.close();}
});

test('the deep link opens the marked Katankal underground reaches',async ({page})=>{
  await page.goto('/geography/rivers?region=underground#atlas');
  await expect(page.locator('.map-region')).toHaveValue('12');
  const view=page.locator('#atlas canvas');
  await expect(view).toHaveAttribute('data-level','16');
  await page.getByRole('button',{name:'지하 구간 포함'}).click();
  await expect.poll(()=>view.evaluate((c:HTMLCanvasElement)=>{
    const px=c.getContext('2d')!.getImageData(0,0,c.width,c.height).data;
    let count=0;
    for(let j=0;j<px.length;j+=4) if(px[j]===152&&px[j+1]===29&&px[j+2]===50) count++;
    return count;
  })).toBeGreaterThan(50);
});

test('the two upland lakes and the lowland lake are distinct in the current edition',async ({page})=>{
  await page.goto('/geography/lakes');
  const article=page.locator('.prose');
  await expect(article).toContainText('약 38.1km²의 호수');
  await expect(article).toContainText('남쪽 대호의 수면 면적은 약 4,054km²');
  await expect(article.locator('img[src$="naiyuma-lakes.webp"]')).toHaveCount(1);
  await page.goto('/editions/v2.3.0/geography/lakes');
  await expect(article).toContainText('남쪽 대호의 면적은 약 38.1km²');
});
