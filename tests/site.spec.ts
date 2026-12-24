import { createHash } from 'node:crypto';
import { globSync, readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
const language = '/인공어/고대-라르다라쓰어';
const edition = 'v2.0.0';
const released = '2026-12-24';
const canon = '/canon/' + edition;
const canonTitle = '카르틀란의 자연과 다섯 종족';
const firstTitle = '다섯 종족과 제국 원년';
// Compare the public indexes with the manuscripts, independently of the generated navigation.
const publicPaths = globSync('**/*.md', { cwd: 'content' })
  .map((file) => file.replaceAll('\\', '/'))
  .filter((file) => !/(^|\/)(private|templates|\.obsidian)\//.test(file))
  .filter((file) => !/^draft:\s*true\s*$/m.test(readFileSync('content/' + file, 'utf8').split('---')[1] ?? ''))
  .map((file) => ('/' + file).replace(/\/index\.md$/, '/').replace(/\.md$/, '').replace(/\s/g, '-'))
  .sort();
const pages = [
  ['/', '카르틀란'], ['/canon/', canonTitle], ['/인공어/', '인공어'], [`${language}/`, '고대 라르다라쓰어'],
  [`${language}/발음-체계`, '발음 체계'], [`${language}/명사`, '명사'], [`${language}/단어장`, '단어장'],
  [`${canon}/sky/system`, '하간과 여섯 행성'], [`${canon}/land/continents`, '세 대륙과 두 대륙 사이의 섬들'],
  [`${canon}/guide/herds`, '초식 짐승과 일하는 가축'], [`${canon}/minerals/ores`, '광맥에서 강모래까지'],
  [`${canon}/people/mollobolgeu`, '몰로볼그의 여덟 팔과 다섯 갈래의 전통'],
  [`${canon}/nature/soils`, '숲과 초원을 가르는 흙'],
] as const;

test('original routes preserve canonical URLs, Korean content, IPA, and mobile layout', async ({ page }) => {
  for (const [path, title] of pages) {
    expect((await page.goto(path))?.status(), path).toBe(200);
    await expect(page.locator('html')).toHaveAttribute('lang', 'ko');
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.locator('h1')).toHaveText(title);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', new URL(path, 'https://www.khartllan.com').href);
    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(() => document.fonts.ready);
      const size = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
      expect(size[0], `${path} at ${width}px`).toBeLessThanOrEqual(size[1]);
    }
  }
  await page.goto('/');
  await expect(page.locator('.hero-intro')).toContainText('카르틀란은 다섯 지성 종족이 살아가던 행성입니다.');
  await page.goto(`${language}/발음-체계`);
  for (const text of ['자음은 총 29개', 'th /θ/', 'gn /ɲ/', 'ng /ŋ/', 'uh /ə/', '6개의 단모음과 8개의 이중모음']) await expect(page.locator('.prose')).toContainText(text);
  await expect(page.locator('#자음-체계')).toBeVisible();
  await expect(page.locator('#모음-체계')).toBeVisible();
});

test('hierarchy, chapter order, breadcrumbs, mobile navigation, and dictionary link work', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(`${language}/발음-체계`);
  await expect(page.locator('.desktop-tree a:visible')).toHaveText(['카르틀란 소개', canonTitle, '인공어', '고대 라르다라쓰어', '발음 체계', '명사', '단어장']);
  await expect(page.locator('.desktop-tree [aria-current="page"]')).toHaveText('발음 체계');
  await expect(page.locator('.breadcrumbs a')).toHaveText(['카르틀란', '인공어', '고대 라르다라쓰어']);
  await expect(page.getByRole('navigation', { name: '문서 순서' }).getByRole('link', { name: /다음 기록/ })).toHaveAttribute('href', `${language}/명사`);
  await page.locator('.desktop-toc').getByRole('link', { name: '모음 체계' }).click();
  await expect(page).toHaveURL(new RegExp(encodeURI('#모음-체계') + '$'));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('.mobile-tree summary').click();
  await page.locator('.mobile-tree').getByRole('link', { name: '단어장', exact: true }).click();
  await expect(page.locator('h1')).toHaveText('단어장');
  await expect(page.locator('.prose a')).toHaveAttribute('href', 'https://docs.google.com/spreadsheets/d/1yyjEucWe45OcMyYciiNJ3iFMzzRP2uP4hl8NN0_OKfU/edit?usp=sharing');
});

test('the field guide opens its own branch and has usable species anchors', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${canon}/guide/`);
  await page.locator('.child-documents a[href$="/guide/herds"]').click();
  await expect(page.locator('.desktop-tree [aria-current="page"]')).toHaveText('초식 짐승과 일하는 가축');
  await expect(page.locator('.desktop-tree a[href$="/sky/system"]:visible')).toHaveCount(0);
  expect(await page.locator('.breadcrumbs a').evaluateAll((a) => a.map((el) => el.getAttribute('href'))))
    .toEqual(['/', '/canon/', canon + '/', canon + '/guide/']);
  await expect(page.locator('.prose h3#카돈사르')).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('.mobile-tree summary').click();
  await page.locator('.mobile-tree a[href$="/guide/algae"]').click();
  await expect(page.locator('.prose h3#별눈말')).toBeVisible();
});

test('all 900 species and 99 distinct mineral maps are readable from their chapter lists', async ({ page }) => {
  const species: string[] = [];
  const maps: string[] = [];
  for (const [folder, count] of [['guide', 24], ['minerals', 8]] as const) {
    const prefix = `${canon}/${folder}/`;
    await page.goto(prefix);
    const chapters = page.locator('.child-documents a');
    await expect(chapters).toHaveCount(count);
    // Parse the published articles without loading a separate browser tab and font set for each chapter.
    const results = await chapters.evaluateAll(async (links) => Promise.all(links.map(async (link) => {
      const path = link.getAttribute('href')!;
      const response = await fetch(path);
      if (!response.ok) throw new Error(`${path}: ${response.status}`);
      const article = new DOMParser().parseFromString(await response.text(), 'text/html').querySelector('.prose');
      if (!article) throw new Error(`No article at ${path}`);
      return {
        path,
        names: [...article.querySelectorAll('h3[id]')].map((node) => node.textContent!.trim()),
        maps: [...article.querySelectorAll('img')].map((image) => {
          if (!image.alt.trim()) throw new Error(`Missing alternative text at ${path}`);
          return image.getAttribute('src')!;
        }),
      };
    })));
    expect(results.map(({ path }) => path).sort()).toEqual(publicPaths.filter((path) => path.startsWith(prefix) && path !== prefix));
    for (const result of results) {
      if (folder === 'guide') {
        expect(result.names.length, result.path).toBeGreaterThan(0);
        species.push(...result.names);
      } else {
        expect(result.maps.length, result.path).toBeGreaterThan(0);
        maps.push(...result.maps);
      }
    }
  }
  expect(species).toHaveLength(900);
  expect(new Set(species).size).toBe(900);
  expect(maps).toHaveLength(99);
  expect(new Set(maps).size).toBe(99);
  for (const src of maps) expect(src.startsWith(`/canon-assets/${edition}/ore-`), src).toBe(true);
  // Decode a few at a time to keep memory bounded even for the largest maps.
  await page.evaluate(async (urls) => {
    for (let i = 0; i < urls.length; i += 5) {
      await Promise.all(urls.slice(i, i + 5).map(async (url) => {
        const image = new Image();
        image.src = url;
        await image.decode().catch(() => { throw new Error(`Broken map at ${url}`); });
      }));
    }
  }, maps);
});

test('original footnote anchors work in both directions', async ({ page }) => {
  await page.goto(`${language}/`);
  await expect(page.locator('#user-content-fn-1')).toContainText('데이노니쿠스');
  await expect(page.locator('#user-content-fn-2')).toContainText('씨앗에서 태어나');
  await page.locator('#user-content-fnref-1').click();
  await expect(page).toHaveURL(/#user-content-fn-1$/);
  await page.locator('#user-content-fn-1 a').click();
  await expect(page).toHaveURL(/#user-content-fnref-1$/);
  await expect(page.locator('.prose')).toContainText('사나사르히타린(Sanasarkhitarin)');
});

test('search handles titles, body text, IPA, query URLs, and empty states', async ({ page }) => {
  await page.goto('/search/');
  const query = page.getByRole('searchbox');
  const visible = page.locator('.search-results li:visible');
  await expect(visible).toHaveCount(publicPaths.length);
  for (const term of ['발음 체계', 'θ']) {
    await query.fill(term);
    await expect(visible.locator('a[href$="/발음-체계"]')).toBeVisible();
  }
  await expect(visible).toHaveCount(1);
  await query.fill('쓰쿠우후');
  await expect(visible.locator('a[href$="/people/sseukuuhu"]')).toBeVisible();
  await expect(visible.getByRole('heading', { name: '고대 라르다라쓰어', exact: true })).toBeVisible();
  const matches = await visible.locator('h2').allTextContents();
  expect(new URL(page.url()).searchParams.get('q')).toBe('쓰쿠우후');
  await page.reload();
  await expect(query).toHaveValue('쓰쿠우후');
  await expect(visible.locator('h2')).toHaveText(matches);
  await query.fill('아랑상가르');
  await expect(visible.locator('a[href$="/people/mollobolgeu"]')).toBeVisible();
  await query.fill('활뿔뜀영양');
  await expect(visible).toHaveCount(1);
  await expect(visible.locator('a')).toHaveAttribute('href', `${canon}/guide/herds`);
  await query.fill('zzzz-no-matching-document');
  await expect(visible).toHaveCount(0);
  await expect(page.locator('#no-results')).toBeVisible();
  await query.fill('');
  await expect(visible).toHaveCount(publicPaths.length);
  await expect(page.locator('#no-results')).toBeHidden();
});

test('internal links, feeds, sitemap, and legacy HTML addresses remain reachable', async ({ page, request }) => {
  const links = new Set(publicPaths);
  for (const [path] of pages) {
    await page.goto(path);
    (await page.locator('a[href^="/"]').evaluateAll((anchors) => anchors.map((anchor) => anchor.getAttribute('href')!))).forEach((href) => links.add(href));
  }
  await Promise.all([...links].map(async (path) => expect((await request.get(path)).status(), path).toBe(200)));
  for (const leaf of ['발음-체계', '명사', '단어장']) {
    expect((await request.get(`${language}/${leaf}.html`)).status()).toBe(200);
    expect((await request.get(`${language}/${leaf}/`)).status()).toBe(200);
  }
  const sitemap = await (await request.get('/sitemap.xml')).text();
  for (const path of publicPaths) expect(sitemap).toContain(new URL(path, 'https://www.khartllan.com').href);
  const rss = await (await request.get('/index.xml')).text();
  expect(rss.match(/<item>/g)).toHaveLength(publicPaths.length - 1);
  for (const path of publicPaths.filter((path) => path !== '/')) {
    expect(rss).toContain(`<link>${new URL(path, 'https://www.khartllan.com').href}</link>`);
  }
  expect((await request.get('/missing-record/')).status()).toBe(404);
});

test('reading and the full document list work without JavaScript', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, baseURL });
  const page = await context.newPage();
  await page.goto(`${language}/`);
  await expect(page.locator('.prose')).toContainText('범(凡)-라르다라쓰(Lardarath) 문화권');
  await expect(page.locator('.desktop-tree a[href$="/단어장"]')).toBeVisible();
  await page.goto('/search/');
  const entries = page.locator('.search-results li a');
  expect(await entries.evaluateAll((a) => a.map((el) => el.getAttribute('href')).sort())).toEqual(publicPaths);
  await expect(page.locator('.search-fallback')).toBeVisible();
  await page.locator('.search-results a[href$="/people/mollobolgeu"]').click();
  await expect(page.locator('.prose')).toContainText('나이유마의 선조는 저지대 호수에서 육상화했다.');
  await context.close();
});

test('keyboard access, pure white background, and local Noto fonts work', async ({ page }) => {
  const externalFonts: string[] = [];
  page.on('request', (request) => { if (/fonts\.(googleapis|gstatic)\.com/.test(request.url())) externalFonts.push(request.url()); });
  await page.goto('/');
  await page.keyboard.press('Tab');
  await expect(page.locator('.skip-link')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#main$/);
  const style = await page.locator('body').evaluate((body) => ({ background: getComputedStyle(document.documentElement).backgroundColor, font: getComputedStyle(body).fontFamily }));
  expect(style.background).toBe('rgb(255, 255, 255)');
  expect(style.font).toContain('Noto Sans');
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.fonts.check('15px "Noto Sans KR Variable"', '카르틀란'))).toBe(true);
  expect(externalFonts).toHaveLength(0);
});

test('the public edition, versioned text, history and rights are linked', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.edition-label span')).toHaveText('정사 ' + edition);
  await expect(page.locator('.edition-label time')).toHaveAttribute('datetime', released);
  await expect(page.locator('.edition-title')).toContainText(canonTitle);
  await expect(page.locator('.site-footer')).toContainText('송준현 (Joon-Hyun Song)');
  await page.locator('.hero-links .primary-link').click();
  await expect(page).toHaveURL(/\/canon\/$/);
  const prose = await page.locator('.prose').innerText();
  await expect(page.locator('h1')).toHaveText(canonTitle);
  await expect(page.locator(`.edition-nav a[href="/editions/${edition}/"]`)).toBeVisible();
  await expect(page.locator(`article a[href="${canon}/"]`).first()).toBeVisible();
  await page.locator('.edition-nav').getByRole('link', { name: '변경 이력' }).click();
  await expect(page.locator('#rights')).toHaveText('저작권');
  await expect(page.locator('section h2 a')).toHaveText([`${edition} · ${canonTitle}`, `v1.0.0 · ${firstTitle}`]);
  await page.locator('section h2 a').first().click();
  expect(new URL(page.url()).pathname).toBe(`/editions/${edition}/`);
  await expect(page.locator('.article-header time')).toHaveAttribute('datetime', released);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://www.khartllan.com/canon/');
  expect(await page.locator('.prose').innerText()).toBe(prose);
  await page.goto('/editions/v1.0.0/');
  await expect(page.locator('h1')).toHaveText(firstTitle);
  await expect(page.locator('.article-header time')).toHaveAttribute('datetime', '2026-12-22');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://www.khartllan.com/editions/v1.0.0/');
  const original = await page.locator('.prose').innerText();
  for (const term of ['아아쎄', '하위아', '카주빈', '쓰쿠우후', '몰로볼그', '완전한 육상 생물', '아랑상가르 산맥 북사면', '제국 원년(0)']) {
    expect(original).toContain(term);
  }
  for (const path of ['/editions/', '/editions/v1.0.0/', `/editions/${edition}/`, canon + '/']) {
    await page.setViewportSize({ width: 320, height: 900 });
    await page.goto(path);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  }
});

test('the first edition stays unchanged when a new edition is published', () => {
  const source = readFileSync('editions/v1.0.0.md', 'utf8');
  expect(createHash('sha256').update(source.replace(/\r\n/g, '\n')).digest('hex'))
    .toBe('dab30c3a7cf3181715d2ff015b2b4b21ebca6357c6583eca02465517c04ef9b0');
});
