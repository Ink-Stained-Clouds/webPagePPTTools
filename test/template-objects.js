const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');
const { launch } = require('./browser');
const { validateConfig } = require('../cli/slidekit');
const { readHTML } = require('../editor/portable');

(async () => {
  const browser = await launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', offline: true });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(pathToFileURL(path.resolve(__dirname, '../editor/editor.html')).href);
    const file = { slides: [{ type: 'section', title: '模板标题' }, { type: 'cards', title: '原有卡片', items: [{ title: '卡片内容', text: '模板内容' }] }] };
    await page.locator('#importFile').setInputFiles({ name: 'template.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)) });
    await page.locator('.is-active .sk-h2').getByText('模板标题', { exact: true }).waitFor();
    await page.locator('summary').getByText('页面对象', { exact: true }).click();
    await page.getByRole('button', { name: '＋文本框' }).click();
    const object = page.locator('.is-active .sk-template-objects .sk-object-text');
    await object.dblclick({ position: { x: 12, y: 12 } });
    const input = page.getByRole('textbox', { name: '画布文字编辑' });
    await input.fill('自由文字');
    await input.press('Control+Enter');
    await page.getByLabel('左（%）').fill('29');
    await page.getByLabel('左（%）').press('Tab');
    assert.equal(await object.evaluate(n => n.style.left), '29%');
    await object.click({ position: { x: 12, y: 12 } });
    await page.keyboard.press('Control+c');
    await page.locator('#thumbs .thumb-item').nth(1).click();
    await page.keyboard.press('Control+v');
    assert.equal(await object.textContent(), '自由文字');
    assert.equal(await page.locator('.is-active .sk-card h3').textContent(), '卡片内容');
    await page.locator('.global-panel > summary').click();
    await page.getByText('自动放映', { exact: true }).click();
    const checkbox = page.getByLabel('启用自动放映');
    assert.equal(await checkbox.evaluate(n => getComputedStyle(n).appearance), 'none');
    await checkbox.check();
    await checkbox.uncheck();
    // Thin scrollbars where the engine supports scrollbar-width (WebKit does not).
    // Headless Firefox reports 'none' for every element, so first ask whether a bare element reports 'thin'.
    const reportsThin = await page.evaluate(() => {
      const probe = document.createElement('div');
      probe.style.cssText = 'scrollbar-width:thin;overflow:auto;position:absolute;width:10px;height:10px';
      document.body.append(probe);
      const value = getComputedStyle(probe).scrollbarWidth;
      probe.remove();
      return value === 'thin';
    });
    if (reportsThin) assert.equal(await page.locator('.ed-right').evaluate(n => getComputedStyle(n).scrollbarWidth), 'thin');
    const download = page.waitForEvent('download');
    await page.locator('#btnExportHTML').click();
    const chunks = [];
    for await (const chunk of await (await download).createReadStream()) chunks.push(chunk);
    const html = Buffer.concat(chunks).toString();
    assert.deepEqual(validateConfig(readHTML(html)), []);
    await page.setContent(html);
    assert.equal(await object.textContent(), '自由文字');
    assert.equal(await page.locator('.is-active .sk-h2').textContent(), '模板标题');
    assert.deepEqual(errors, []);
    console.log('Layered template editing, cross-layout paste, themed controls and offline playback passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
