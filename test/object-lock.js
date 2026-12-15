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
    page.on('pageerror', err => errors.push(err.message));
    await page.goto(pathToFileURL(path.resolve(__dirname, '../editor/editor.html')).href);
    const project = { slides: [{ type: 'canvas', objects: [
      { type: 'rect', x: 15, y: 18, w: 12, h: 14, group: 'g', anim: 'fade', trigger: 'click' },
      { type: 'text', x: 39, y: 18, w: 16, h: 13, text: '锁定文字', group: 'g' },
      { type: 'ellipse', x: 65, y: 18, w: 12, h: 14 },
    ] }] };
    await page.locator('#importFile').setInputFiles({ name: 'lock.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)) });
    const frame = page.locator('.is-active .sk-canvas');
    await frame.locator('.sk-object-rect').click();
    await page.getByRole('button', { name: '锁定选中对象', exact: true }).click();
    assert.equal(await frame.locator('.is-locked').count(), 2);
    assert.equal(await frame.locator('.object-resize,.object-rotate').count(), 0);
    assert.equal(await page.getByRole('button', { name: '创建副本' }).isDisabled(), true);
    await page.locator('#panelTitle').click();
    await page.keyboard.press('Delete');
    await page.keyboard.press('ArrowRight');
    assert.equal(await frame.locator('[data-object]').count(), 3);
    assert.equal(await frame.locator('.sk-object-rect').evaluate(n => n.style.left), '15%');
    const bounds = await frame.boundingBox();
    await page.mouse.move(bounds.x + bounds.width * .10, bounds.y + bounds.height * .10);
    await page.mouse.down();
    await page.mouse.move(bounds.x + bounds.width * .80, bounds.y + bounds.height * .40, { steps: 5 });
    await page.mouse.up();
    assert.deepEqual(await frame.locator('.is-selected').evaluateAll(nodes => nodes.map(n => n.dataset.object)), ['2']);
    await page.getByLabel('对象', { exact: true }).selectOption('1');
    assert.equal(await frame.locator('.is-locked.is-selected').count(), 2);
    await page.getByRole('button', { name: '解锁选中对象', exact: true }).click();
    assert.equal(await frame.locator('.is-locked').count(), 0);
    await page.locator('#btnUndo').click();
    assert.equal(await frame.locator('.is-locked').count(), 2);
    const pending = page.waitForEvent('download');
    await page.locator('#btnExportHTML').click();
    const chunks = [];
    for await (const chunk of await (await pending).createReadStream()) chunks.push(chunk);
    const html = Buffer.concat(chunks).toString();
    const saved = readHTML(html);
    assert.deepEqual(validateConfig(saved), []);
    assert.deepEqual(saved.slides[0].objects.map(o => o.locked ?? false), [true, true, false]);
    await page.locator('#btnTimeline').click();
    assert.equal(await page.locator('.timeline-bar').count(), 1);
    assert.equal(await page.locator('.timeline-bar button').count(), 0);
    await page.setContent(html);
    await page.locator('.is-active .sk-object-text').waitFor();
    assert.equal(await page.locator('.is-active .is-locked').count(), 0);
    await page.getByRole('button', { name: '编辑工程' }).click();
    await page.locator('.is-active .is-locked').first().waitFor();
    assert.equal(await page.locator('.is-active .is-locked').count(), 2);
    assert.deepEqual(errors, []);
    console.log('Object locks protect groups, undo, export, playback and reopen passed');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
