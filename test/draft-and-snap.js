const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');
const { launch } = require('./browser');

(async () => {
  const browser = await launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(pathToFileURL(path.resolve(__dirname, '../editor/editor.html')).href);
    const project = { slides: [{ type: 'canvas', objects: [
      { type: 'rect', x: 10, y: 20, w: 20, h: 20 }, { type: 'ellipse', x: 55, y: 20, w: 20, h: 20 },
    ] }] };
    await page.locator('#importFile').setInputFiles({ name: 'deck.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)) });
    const frame = page.locator('.is-active .sk-canvas');
    const rect = frame.locator('.sk-object-rect');
    await rect.waitFor();
    const b = await rect.boundingBox(), f = await frame.boundingBox();
    await page.mouse.move(b.x + 12, b.y + 12);
    await page.mouse.down();
    await page.mouse.move(b.x + 12 + f.width * .25 - 3, b.y + 12);
    assert.equal(await frame.locator('.object-guide-x').count(), 1);
    await page.mouse.up();
    const left = () => rect.evaluate(n => parseFloat(n.style.left));
    assert.equal(await left(), 35);
    await rect.click({ position: { x: 12, y: 12 } });
    await page.keyboard.press('Shift+ArrowRight');
    assert.equal(await left(), 35.625);
    assert.equal(await page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))), true);
    await page.waitForFunction(() => document.querySelector('#draftMessage').textContent.includes('草稿已保存'));
    await page.reload();
    await page.locator('#btnRestoreDraft').waitFor({ state: 'visible' });
    assert.equal(await rect.count(), 0);
    await page.locator('#btnRestoreDraft').click();
    assert.equal(await left(), 35.625);
    const pending = page.waitForEvent('download');
    await page.locator('#btnExportHTML').click();
    await pending;
    await page.waitForFunction(() => /已发起导出/.test(document.querySelector('#draftMessage').textContent));
    await page.reload();
    await page.locator('#btnRestoreDraft').waitFor({ state: 'visible' }); // export does not erase the recovery copy
    page.once('dialog', dialog => dialog.accept());
    await page.locator('#btnDiscardDraft').click();
    await page.waitForFunction(() => /无未导出改动/.test(document.querySelector('#draftMessage').textContent));
    await page.reload();
    await page.waitForFunction(() => /自动保存已开启/.test(document.querySelector('#draftMessage').textContent));
    assert.equal(await page.locator('#btnRestoreDraft').isVisible(), false);
    assert.deepEqual(errors, []);
    console.log('Canvas snapping, keyboard nudge and local draft recovery passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
