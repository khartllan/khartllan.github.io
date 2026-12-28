import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

test('voice plays the example before fetching models, then synthesizes a new IPA sentence locally', async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  const origin = new URL(baseURL!).origin;
  const models = new Set<string>();
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => {
    const url = new URL(request.url());
    if (!['https:', 'http:'].includes(url.protocol)) return;
    if (url.origin !== origin) errors.push(request.url());
    if (url.pathname.startsWith('/voice-engine/assets/')) models.add(url.pathname);
  });

  await page.goto('/voice/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('음성 편집실');
  const ipa = page.locator('#ipa');
  const wav = page.locator('#wav');
  const listen = page.locator('#listen');
  await expect(ipa).toHaveValue('sak emeʃ t͡sa nod, eʃmil nu?');
  await expect(wav).toHaveAttribute('href', /.+/);
  await expect(wav).toBeEnabled();
  const example = await wav.getAttribute('href');
  expect(models.size).toBe(0);
  await listen.click();
  await expect.poll(() => page.locator('#audio').evaluate((audio: HTMLAudioElement) =>
    audio.currentTime > 0 || audio.ended)).toBe(true);
  expect(models.size).toBe(0);

  await page.locator('#language').selectOption('ipa');
  await ipa.fill('qaɮa, ħakʰa, ʕaɬi?');
  await expect(page.locator('#wav:not([href]), #wav[aria-disabled=true]')).toBeAttached();
  await page.locator('#fine summary').click();
  await page.locator('#phones button').filter({ hasText: 'ɮ' }).first().click();
  await expect(page.locator('#selected')).toContainText('ɮ');
  await listen.click();
  await expect(wav).toHaveAttribute('href', /^blob:/, { timeout: 100_000 });
  await expect(wav).toBeEnabled();
  expect(await wav.getAttribute('href')).not.toBe(example);
  const header = await wav.evaluate(async (link: HTMLAnchorElement) => {
    const bytes = await (await fetch(link.href)).arrayBuffer();
    return new TextDecoder().decode(bytes.slice(0, 12));
  });
  expect(header.startsWith('RIFF') && header.endsWith('WAVE')).toBe(true);
  expect(models.size).toBe(16);
  expect(errors).toEqual([]);
});

test('mobile voice saves a custom spelling table and restores the sentence in this browser', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/voice/');
  await expect(page.locator('#listen')).toBeEnabled();
  const text = page.locator('#text');
  const ipa = page.locator('#ipa');
  await page.locator('#language').selectOption('new');
  await page.locator('#langName').fill('시험 언어');
  await page.locator('#table').fill('s = s\nh = h\nsh = ʃ\na = a\nq = k');
  await page.getByRole('button', { name: '적용하기' }).click();
  await text.fill('shaqa sa!');
  await expect(ipa).toHaveValue('ʃaka sa!');
  await page.locator('#store').click();
  await page.locator('#name').fill('모바일 표기');
  await page.getByRole('button', { name: '브라우저에 저장' }).click();
  await page.reload();
  await page.locator('#files').click();
  await page.locator('#items button').filter({ hasText: '모바일 표기' }).click();
  await expect(text).toHaveValue('shaqa sa!');
  await expect(ipa).toHaveValue('ʃaka sa!');
  await text.fill('qasha?');
  await expect(ipa).toHaveValue('kaʃa?');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
});

test('a rule table travels without a sentence, and manual IPA drafts survive switching modes', async ({ page }) => {
  await page.goto('/voice/');
  const lang = page.locator('#language');
  const ipa = page.locator('#ipa');
  await ipa.fill('saka?');
  await lang.selectOption('new');
  await page.fill('#langName','우리말');
  await page.fill('#table','sh = ʃ\na = a');
  await page.getByRole('button', { name: '적용하기' }).click();
  await expect(ipa).toHaveValue('');
  await page.click('#store');
  const file = page.waitForEvent('download');
  await page.click('#export');
  const json = readFileSync(await (await file).path(), 'utf8');
  expect(JSON.parse(json)).toMatchObject({text:'',ipa:'',edits:{}});
  await page.keyboard.press('Escape');
  await lang.selectOption('ld');
  await expect(ipa).toHaveValue('saka?');
  await page.reload();
  await page.click('#files');
  const send = (body: string) => page.setInputFiles('#upload',{name:'voice.json',mimeType:'application/json',buffer:Buffer.from(body)});
  await send('{"format":"invalid"}');
  await expect(page.locator('#libError')).not.toBeEmpty();
  await send(json);
  await expect(lang).toHaveValue('own');
  await page.fill('#text','sha!');
  await expect(ipa).toHaveValue('ʃa!');
  await page.fill('#text','she!');
  await expect(page.locator('#inputError')).toContainText('규칙');
  await expect(page.locator('#listen')).toBeDisabled();
});
