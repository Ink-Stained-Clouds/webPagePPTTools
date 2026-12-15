const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');
const { launch } = require('./browser');

(async () => {
  const browser = await launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', offline: true });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(pathToFileURL(path.resolve(__dirname, '../editor/editor.html')).href);
    const project = { masters: [{ id: 'base', objects: [{ type: 'rect', x: 3, y: 3, w: 70, h: 40 }] }], slides: [{ type: 'canvas', masterId: 'base', objects: [
      { type: 'rect', x: 10, y: 10, w: 10, h: 10, group: 'g' },
      { type: 'rect', x: 50, y: 55, w: 10, h: 10, group: 'g' },
      { type: 'ellipse', x: 65, y: 17, w: 10, h: 10 },
      { type: 'text', x: 85, y: 70, w: 10, h: 10, text: 'Outside' },
    ] }] };
    await page.locator('#importFile').setInputFiles({ name: 'marquee.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)) });
    const frame = page.locator('.sk-canvas-slide.is-active .sk-canvas');
    await frame.waitFor();
    const selected = () => frame.locator('.is-selected').evaluateAll(nodes => nodes.map(n => Number(n.dataset.object)));
    async function drag(x1, y1, x2, y2, { append = false, cancel = false } = {}) {
      const bounds = await frame.boundingBox();
      const move = (x, y, steps) => page.mouse.move(bounds.x + bounds.width * x / 100, bounds.y + bounds.height * y / 100, { steps });
      if (append) await page.keyboard.down('Shift');
      await move(x1, y1, 1);
      await page.mouse.down();
      await move(x2, y2, 5);
      await frame.locator('.object-marquee').waitFor();
      if (cancel) await page.keyboard.press('Escape');
      await page.mouse.up();
      if (append) await page.keyboard.up('Shift');
      assert.equal(await frame.locator('.object-marquee').count(), 0);
    }
    await drag(24, 25, 16, 15);
    assert.deepEqual(await selected(), [0, 1], 'partial intersection selects the whole group, not the master');
    await drag(60, 10, 73, 24, { append: true });
    assert.deepEqual(await selected(), [0, 1, 2]);
    await drag(80, 80, 90, 75, { cancel: true });
    assert.deepEqual(await selected(), [0, 1, 2]);
    await frame.click({ position: { x: 2, y: 2 } });
    assert.deepEqual(await selected(), []);
    await page.locator('#btnUndo').click();
    assert.equal(await frame.count(), 0, 'selection changes do not add history entries');
    assert.deepEqual(errors, []);
    console.log('Marquee reverse drag, partial hits, groups, append, cancel and undo isolation passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
