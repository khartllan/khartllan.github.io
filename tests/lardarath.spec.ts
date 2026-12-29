import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

const root = '/인공어/고대-라르다라쓰어/';
const lesson = (i:number) => root + '첫걸음/' + String(i).padStart(2,'0');

test('the full course, author corrections and exercises are in the static HTML', async ({ browser, baseURL }) => {
  test.setTimeout(90_000);
  const context = await browser.newContext({baseURL, javaScriptEnabled:false, viewport:{width:320,height:800}});
  const page = await context.newPage();
  await page.goto(root+'첫걸음/');
  await expect(page.locator('.ld-books section')).toHaveCount(4);
  await expect(page.locator('.ld-books a')).toHaveCount(20);
  const ids=new Set<string>();
  let tokens=0;
  for(let i=1;i<=16;i++){
    await page.goto(lesson(i));
    await expect(page.locator('.ld-spread:visible')).toHaveCount(3);
    await expect(page.locator('#task .ld-model')).toHaveCount(1);
    await expect(page.locator('.ld-practice details')).toHaveCount(5);
    await expect(page.locator('#extra + dl dt')).toHaveCount(5);
    tokens+=await page.locator('.ld-original a').count();
    const turns=await page.locator('.ld-turn').evaluateAll(rows=>rows.map(row=>row.id));
    turns.forEach(id=>ids.add(id));
    await page.locator('#ld-writing').check();
    await expect(page.locator('.ld-turn .ld-ink:visible')).toHaveCount(turns.length);
    expect(await page.locator('.ld-turn').evaluateAll(rows=>rows.every(row=>
      row.querySelector('.ld-original')!.textContent===row.querySelector('.ld-ink')!.getAttribute('data-roman')))).toBeTruthy();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(320);
    if(i===5)await expect(page.locator('#t05-06')).toContainText('nub norunen');
    if(i===8)await expect(page.locator('#t08-03')).toContainText('nu thoi rothalu');
    if(i===11){
      await expect(page.locator('#t11-08')).toContainText('tsomalzer tsis nu rothuru');
      await expect(page.locator('#t11-09')).toContainText('tsomalzer nis tsa rothura');
    }
    if(i===13)await expect(page.locator('#t13-04')).toContainText('남쪽 평원 너머');
    if(i===14)await expect(page.locator('#t14-09')).toContainText('초지가 자라는 시기');
    if(i===15)await expect(page.locator('.ld-original').filter({hasText:'itsorakan'})).toHaveCount(2);
    if(i===16)await expect(page.locator('#t16-09 .ld-ko')).toContainText('바라본 장소');
  }
  expect(ids.size).toBe(209);
  expect(tokens).toBe(1253);
  await page.goto(root+'문법/');
  await expect(page.locator('.ld-books a')).toHaveCount(12);
  await page.locator('.ld-books a').nth(2).click();
  await expect(page.locator('h1')).toHaveText('명사');
  await expect(page.locator('article')).toContainText('pourozan-ith');
  await page.goto(root+'단어장');
  await expect(page.locator('.ld-dictionary')).toBeVisible();
  await page.locator('.ld-entry summary').first().click();
  await expect(page.locator('.ld-entry .ld-ink').first()).toBeVisible();
  await context.close();
});

test('look up an inflected form and return to its speaker, then read answers', async ({ page })=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto(lesson(11));
  await page.locator('[data-scene="1"]').click();
  await page.locator('#translations').uncheck();
  await expect(page.locator('.ld-ko:visible')).toHaveCount(0);
  await page.locator('#translations').check();
  await page.locator('#t11-08 .ld-original a').filter({hasText:'tsis'}).click();
  await expect(page.locator('#word')).toHaveValue('tsis');
  await expect(page.locator('.ld-entry:visible summary strong')).toHaveText('tsa');
  await expect(page.locator('.ld-selected')).toContainText('대격');
  await expect(page.locator('.ld-selected')).toContainText('11-08');
  await expect(page.locator('.ld-selected')).toBeInViewport();
  await expect(page.locator('.ld-dictionary section:visible')).toHaveCount(1);
  await page.locator('#return').click();
  await expect(page.locator('#t11-08')).toBeInViewport();
  await expect(page.locator('[data-scene="1"]')).toHaveAttribute('aria-pressed','true');
  await page.locator('#t11-08 summary').click();
  await expect(page.locator('#t11-08 dl')).toContainText('금지하는 사람');
  await page.locator('.ld-exercise summary').nth(1).click();
  await expect(page.locator('.ld-exercise details p').nth(1)).toBeVisible();
  await page.locator('.ld-guide:visible a').first().click();
  await expect(page.locator('h1')).toHaveText('문장의 기능');
  await page.locator('.prose a[href$="#t11-09"]').first().click();
  await expect(page.locator('#t11-09')).toBeInViewport();
});

test('dictionary forms, Korean, apostrophes and scope',async({page})=>{
  await page.goto(root+'단어장?unit=11');
  const field=page.locator('#word');
  const found=page.locator('.ld-entry:visible');
  await field.fill('tsashalzan');
  await expect(found).toContainText('칼날');
  await page.locator('#unit').selectOption('12');
  await expect(found).toHaveCount(0);
  await page.locator('#through').check();
  await expect(found).toHaveCount(1);
  await page.locator('#clear').click();
  await expect(found).toHaveCount(1011);
  for(const v of ["a'el","a’el","a‘el"]){
    await field.fill(v);
    await expect(found.locator('summary strong')).toHaveText("a'el");
  }
  await field.fill('남쪽');
  await expect(found.filter({hasText:'dzaud'})).toHaveCount(1);
  await field.fill('gnoiz');
  await expect(found.locator(':scope > summary')).toContainText('3 · 3₈');
  await field.fill('nub');
  await expect(found.locator(':scope > summary')).toContainText('2 · 2₈');
  await page.goto('/search/?q=tsomalzer');
  await expect(page.locator('.search-results li:visible a[href$="/첫걸음/11"]')).toBeVisible();
});

test('vertical script, grammatical signs and preference across course pages',async({page})=>{
  await page.setViewportSize({width:320,height:800});
  await page.goto(root);
  await expect(page.locator('.ld-greeting .ld-ink')).toHaveCount(2);
  await page.goto(lesson(1));
  const first=page.locator('#t01-01 .ld-ink');
  await expect(first).toBeHidden();
  await page.locator('#ld-writing').check();
  await expect(first).toBeVisible();
  await expect(first).toHaveCSS('writing-mode','vertical-rl');
  await expect(first).toHaveCSS('text-orientation','upright');
  // nu with type 1 and the directional sign, followed by the comma.
  await expect(first).toContainText('\ue200\ue173\ue216\ue260');
  expect(await page.evaluate(async()=> (await document.fonts.load('36px "Ancient Lardarath"','\ue173')).length)).toBeGreaterThan(0);
  await page.goto(root+'문법/06');
  await expect(page.locator('#ld-writing')).toBeChecked();
  const example=(text:string)=>page.locator(`.ld-ink[data-roman="${text}"]`).first();
  await expect(example('le-Ø-em-u')).toBeVisible();
  expect(await example('le-Ø-em-u').textContent()).toBe(await example('lemu').textContent());
  await expect(example('mothqe-’at-al-at')).toContainText('\ue220\ue236\ue240\ue251');
  await page.goto(root+'발음-체계#script-key');
  await page.locator('#ld-writing').uncheck();
  await page.locator('#script-key summary').click();
  await expect(page.locator('#script-key details .ld-ink:visible')).toHaveCount(93);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(320);
  await page.goto(root+'단어장?q=tsis');
  await expect(page.locator('.ld-entry .ld-ink')).toHaveCount(1488);
  await expect(example('tsis')).toBeVisible();
  await expect(example('tsis')).toContainText('\ue200\ue121\ue211');
});

test('five downloadable PDFs include a two-sheet A4 reference and 48 scenes',async({request})=>{
  for(const book of ['sheet','primer','words','grammar','parallel']){
    const path='lardarath/'+book+'.pdf';
    expect((await request.head('/'+path)).ok()).toBeTruthy();
    const data=readFileSync('dist/'+path,'latin1');
    expect(data.startsWith('%PDF-')).toBeTruthy();
    const count=(data.match(/\/Type\s*\/Page\b/g)||[]).length;
    if(book==='sheet')expect(count).toBe(4);
    else if(book==='parallel')expect(count).toBe(48);
    else expect(count).toBeGreaterThan(12);
    expect(data).not.toMatch(/file:\/\/\/|127\.0\.0\.1/);
  }
});
