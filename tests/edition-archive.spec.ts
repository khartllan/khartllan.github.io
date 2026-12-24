import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';

const archive = '/editions/v2.1.0';
const revised = ['/people/', '/people/aasse', '/people/kajubin', '/people/hawia', '/people/mollobolgeu', '/people/sseukuuhu', '/history/', '/history/chronology'];

test('the 65 published v2.1.0 chapters still resolve to the original manuscript bytes', async ({ page }) => {
  await page.goto(archive + '/');
  const links = await page.locator('article .prose a').evaluateAll(nodes => nodes.map(n => n.getAttribute('href')!));
  expect(links).toHaveLength(65);
  for (const path of revised) expect(links).toContain(archive + path);
  const digest = createHash('sha256');
  // Each chapter must be archived when it first diverges from the shared copy.
  const paths = links.map(link => ({
    path: link.startsWith(archive + '/') ? link.slice(archive.length) : link,
    source: link.startsWith(archive + '/') ? link.slice(1) : 'content' + link
  }));
  for (const { path, source } of paths.sort((a,b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0)) {
    const md = readFileSync(source + (path.endsWith('/') ? 'index' : '') + '.md', 'utf8');
    digest.update(path + '\0' + md.replace(/\r\n/g, '\n') + '\0');
  }
  expect(digest.digest('hex')).toEqual('168aaebd595198942e29c7bf117668d913d23203318f146e9a384778eb0da27c');
});

test('archived people and history chapters keep their links and plates without JavaScript', async ({ browser, baseURL }) => {
  const page = await browser.newPage({ baseURL, javaScriptEnabled: false, viewport: { width: 320, height: 880 } });
  try {
    for (const path of revised) {
      const url = archive + path;
      expect((await page.goto(url))?.ok(), url).toBeTruthy();
      await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', 'https://www.khartllan.com' + url);
      await expect(page.locator('.article-header .eyebrow')).toContainText('v2.1.0');
      await expect(page.locator('.edition-nav a').last()).toHaveAttribute('href', path);
      if (path.endsWith('/')) {
        for (const child of revised.filter(p => p.startsWith(path) && p !== path)) {
          await expect(page.locator(`.prose a[href="${archive + child}"]`)).toBeVisible();
        }
      } else {
        await expect(page.locator('.prose img').first()).toHaveAttribute('src', /^\/canon-assets\/v2\.1\.0\//);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth), url).toBeLessThanOrEqual(320);
    }
  } finally { await page.close(); }
});

test('the original v2.2.0 expansion and all three revised accounts keep their earlier maps', async ({ page }) => {
  const prefix='/editions/v2.2.0';
  await page.goto(prefix+'/');
  const links=await page.locator('article .prose a').evaluateAll(nodes => nodes.map(a => a.getAttribute('href')));
  expect(links).toHaveLength(66);
  for (const path of ['/history/expansion','/people/hawia','/people/mollobolgeu','/people/sseukuuhu']) {
    expect(links).toContain(prefix+path);
    expect((await page.goto(prefix+path))?.ok()).toBeTruthy();
    await expect(page.locator('.prose img').first()).toHaveAttribute('src', /^\/canon-assets\/v2\.2\.0\//);
    await expect(page.locator('.prose img[src*="/v2.3.0/"]')).toHaveCount(0);
    await expect(page.locator('.edition-nav a').last()).toHaveAttribute('href', path);
  }
});
