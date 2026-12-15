const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');
const { launch } = require('./browser');
const { readHTML } = require('../editor/portable');

(async () => {
  const browser = await launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', offline: true });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(pathToFileURL(path.resolve(__dirname, '../editor/editor.html')).href);
    const project = { slides: [{ type: 'canvas', objects: [
      { type: 'rect', x: 30, y: 45, w: 8, h: 10, group: 'g' },
      { type: 'ellipse', x: 62, y: 45, w: 8, h: 10, rotation: 20, group: 'g' },
    ] }] };
    await page.locator('#importFile').setInputFiles({ name: 'group.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)) });
    const frame = page.locator('.is-active .sk-canvas');
    const first = frame.locator('.sk-object-rect');
    const handle = page.getByRole('button', { name: '旋转选区' });
    await first.click();
    const before = [[30, 45, 8, 10, 0], [62, 45, 8, 10, 20]];
    const read = () => frame.locator('[data-object]').evaluateAll(nodes => nodes.map(n => ['left', 'top', 'width', 'height', 'rotate'].map(key => parseFloat(n.style[key]) || 0)));
    const bounds = await frame.boundingBox();
    async function rotate(cancel) {
      const h = await handle.boundingBox();
      const cx = bounds.x + bounds.width / 2, cy = bounds.y + bounds.height / 2;
      const x = h.x + h.width / 2, y = h.y + h.height / 2;
      await page.keyboard.down('Shift');
      await page.mouse.move(x, y); await page.mouse.down();
      await page.mouse.move(cx - (y - cy), cy + (x - cx), { steps: 5 });
      if (cancel) await page.keyboard.press('Escape');
      await page.mouse.up(); await page.keyboard.up('Shift');
    }
    await rotate(true);
    assert.deepEqual(await read(), before);
    await rotate(false);
    const expected = [[46, 45 - 16 * bounds.width / bounds.height, 8, 10, 90], [46, 45 + 16 * bounds.width / bounds.height, 8, 10, 110]];
    const result = await read();
    result.forEach((row, i) => row.forEach((n, j) => assert.ok(Math.abs(n - expected[i][j]) < .1)));
    await page.locator('#btnUndo').click();
    assert.deepEqual(await read(), before);
    await page.locator('#btnRedo').click();
    assert.deepEqual(await read(), result);
    await first.click();
    await handle.press('ArrowRight');
    assert.deepEqual((await read()).map(row => row[4]), [91, 111]);
    await page.locator('#btnUndo').click();
    const pending = page.waitForEvent('download');
    await page.locator('#btnExportHTML').click();
    const parts = [];
    for await (const part of await (await pending).createReadStream()) parts.push(part);
    const saved = readHTML(Buffer.concat(parts).toString()).slides[0].objects;
    assert.deepEqual(saved.map(o => [o.x, o.y, o.w, o.h, o.rotation]), result);
    assert.ok(saved.every(o => o.group === 'g'));
    assert.deepEqual(errors, []);
    console.log('Group rotation, cancellation, keyboard, history, and HTML export passed');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
