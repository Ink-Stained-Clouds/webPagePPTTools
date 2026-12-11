const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');

const overlap = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

(async () => {
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', offline: true });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(pathToFileURL(path.resolve(__dirname, '../editor/editor.html')).href);
    const load = async project => {
      await page.locator('#importFile').setInputFiles({ name: 'p.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)) });
      await page.locator('.is-active .sk-canvas').waitFor();
    };
    const rects = () => page.locator('.is-active .sk-canvas [data-object]').evaluateAll(nodes => nodes.map(n => ({
      x: parseFloat(n.style.left), y: parseFloat(n.style.top), w: parseFloat(n.style.width), h: parseFloat(n.style.height),
    })));
    const insert = name => page.getByRole('button', { name, exact: true }).click();

    // A busy-ish slide: every new object should find empty space, top-left first.
    await load({ masters: [{ id: 'm', objects: [{ type: 'rect', x: 0, y: 0, w: 100, h: 8 }] }],
      slides: [{ type: 'canvas', masterId: 'm', objects: [{ type: 'rect', x: 4, y: 10, w: 40, h: 40 }, { type: 'rect', x: 60, y: 60, w: 30, h: 30, hidden: true }] }] });
    for (const name of ['文本框', '矩形', '五角星', '椭圆']) await insert(name);
    const placed = await rects();
    const added = placed.slice(2);
    const fixed = [{ x: 0, y: 0, w: 100, h: 8 }, placed[0]];
    for (const [i, r] of added.entries()) {
      assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= 100 && r.y + r.h <= 100, 'stays on the canvas');
      for (const other of [...fixed, ...added.slice(0, i)]) assert.equal(overlap(r, other), 0, `insert ${i} avoids existing objects and the master`);
    }
    // Hidden objects don't reserve space: a slide whose only free area is under a hidden object uses it.
    await load({ slides: [{ type: 'canvas', objects: [
      { type: 'rect', x: 0, y: 0, w: 100, h: 60 },
      { type: 'rect', x: 0, y: 60, w: 100, h: 40, hidden: true },
    ] }] });
    await insert('矩形');
    const [, hiddenArea, landed] = await rects();
    assert.ok(overlap(landed, hiddenArea) > 0, 'lands in the space a hidden object occupies');
    assert.ok(landed.y >= 60, 'and avoids the visible object');

    // A full slide still produces a visibly offset object instead of hiding it exactly underneath.
    await load({ slides: [{ type: 'canvas', objects: [{ type: 'rect', x: 0, y: 0, w: 100, h: 100 }] }] });
    await insert('矩形');
    await insert('矩形');
    const [, first, second] = await rects();
    assert.notDeepEqual([first.x, first.y], [second.x, second.y]);

    // Undo removes an insert in one step.
    await page.locator('#btnUndo').click();
    assert.equal((await rects()).length, 2);
    assert.deepEqual(errors, []);
    console.log('Inserted objects avoid existing objects and masters, ignore hidden ones, and cascade on full slides');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
