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
    const objects = [{ type: 'rect', x: 10, y: 10, w: 10, h: 20, group: 'g' }, { type: 'text', x: 30, y: 30, w: 20, h: 10, fontSize: 30, text: 'Title', group: 'g' }];
    const project = { slides: [{ type: 'canvas', objects }] };
    await page.locator('#importFile').setInputFiles({ name: 'resize.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)) });
    const frame = page.locator('.is-active .sk-canvas');
    const rect = frame.locator('.sk-object-rect');
    const read = () => frame.locator('[data-object]').evaluateAll(nodes => nodes.map(n => ['left', 'top', 'width', 'height'].map(p => parseFloat(n.style[p]))));
    const near = (actual, expected) => actual.forEach((row, i) => row.forEach((value, j) => assert.ok(Math.abs(value - expected[i][j]) < 0.25, `${actual} vs ${expected}`)));
    const before = [[10, 10, 10, 20], [30, 30, 20, 10]];
    await rect.click();
    async function resize(dx, dy, { cancel = false, proportional = false } = {}) {
      const f = await frame.boundingBox();
      const handle = await frame.locator('.selection-bounds .object-resize').boundingBox();
      const x = handle.x + handle.width / 2, y = handle.y + handle.height / 2;
      if (proportional) await page.keyboard.down('Shift');
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + f.width * dx / 100, y + f.height * dy / 100, { steps: 5 });
      if (cancel) await page.keyboard.press('Escape');
      await page.mouse.up();
      if (proportional) await page.keyboard.up('Shift');
    }
    await resize(20, 15, { cancel: true });
    assert.deepEqual(await read(), before);
    await resize(20, 15);
    near(await read(), [[10, 10, 15, 30], [40, 40, 30, 15]]);
    await page.locator('#btnUndo').click();
    assert.deepEqual(await read(), before);
    await rect.click();
    await resize(10, 7.5, { proportional: true });
    const fitted = await read();
    near(fitted, [[10, 10, 12.5, 25], [35, 35, 25, 12.5]]);
    assert.ok(Math.abs(fitted[0][2] / fitted[0][3] - .5) < .001);
    const pending = page.waitForEvent('download');
    await page.locator('#btnExportHTML').click();
    const chunks = [];
    for await (const chunk of await (await pending).createReadStream()) chunks.push(chunk);
    const exported = readHTML(Buffer.concat(chunks).toString()).slides[0].objects;
    near(exported.map(o => [o.x, o.y, o.w, o.h]), fitted);
    assert.equal(exported[1].fontSize, 30);
    assert.equal(exported[0].group, 'g');
    assert.deepEqual(errors, []);
    console.log('Group resize, aspect ratio, cancel, undo and portable export passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
