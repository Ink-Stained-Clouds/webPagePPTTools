const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');
const { readHTML } = require('../editor/portable');

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', offline: true });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(pathToFileURL(path.resolve(__dirname, '../editor/editor.html')).href);
    const project = { slides: [{ type: 'canvas', objects: [
      { type: 'text', text: '底层锁定', locked: true },
      { type: 'text', text: '组合 A', group: 'g', anim: 'fade', trigger: 'click' },
      { type: 'text', text: '中间对象', anim: 'fade', trigger: 'click' },
      { type: 'text', text: '组合 B', group: 'g', anim: 'fade', trigger: 'click' },
      { type: 'text', text: '顶层对象', anim: 'fade', trigger: 'click' },
    ] }] };
    await page.locator('#importFile').setInputFiles({ name: 'layers.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)) });
    const canvas = page.locator('.is-active .sk-canvas');
    await canvas.waitFor();
    const list = page.getByRole('group', { name: '图层列表（从上到下）' });
    const button = name => page.getByRole('button', { name, exact: true });
    const stack = () => canvas.locator('[data-object]').allTextContents();
    await page.locator('.canvas-layers > summary').click();
    assert.match(await list.getByRole('button').first().textContent(), /顶层对象/);
    await list.getByRole('button', { name: /底层锁定.*已锁定/ }).click();
    assert.equal(await button('上移一层').isDisabled(), true);
    await list.getByRole('button', { name: /组合 A/ }).click();
    assert.equal(await list.locator('[aria-pressed="true"]').count(), 2);
    await button('上移一层').click();
    assert.deepEqual(await stack(), ['底层锁定', '中间对象', '组合 A', '顶层对象', '组合 B']);
    await button('置于顶层').click();
    assert.deepEqual(await stack(), ['底层锁定', '中间对象', '顶层对象', '组合 A', '组合 B']);
    await page.locator('#btnUndo').click();
    assert.deepEqual(await stack(), ['底层锁定', '中间对象', '组合 A', '顶层对象', '组合 B']);
    await page.locator('#btnRedo').click();
    await page.locator('#btnTimeline').click();
    const names = await page.locator('.timeline-track').count();
    assert.equal(names, 4);
    assert.deepEqual((await page.locator('.timeline-name').allTextContents()).slice(1).map(name => name.match(/组合 [AB]|中间对象|顶层对象/)[0]), ['组合 A', '中间对象', '组合 B', '顶层对象']);
    const pending = page.waitForEvent('download');
    await page.locator('#btnExportHTML').click();
    const chunks = [];
    for await (const chunk of await (await pending).createReadStream()) chunks.push(chunk);
    const html = Buffer.concat(chunks).toString();
    assert.deepEqual(readHTML(html).slides[0].objects.map(obj => obj.text), await stack());
    await page.setContent(html);
    await canvas.waitFor();
    await page.keyboard.press('ArrowRight');
    assert.equal(await canvas.getByText('组合 A').isVisible(), true);
    assert.equal(await canvas.getByText('中间对象').isVisible(), false);
    assert.deepEqual(errors, []);
    console.log('Layers preserve selection, history, animation playback, and portable export');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
