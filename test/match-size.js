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
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(pathToFileURL(path.resolve(__dirname, '../editor/editor.html')).href);
    const project = { slides: [{ type: 'canvas', objects: [
      { type: 'rect', x: 5, y: 5, w: 10, h: 10 },
      { type: 'rect', x: 30, y: 5, w: 20, h: 30 },
      { type: 'ellipse', x: 85, y: 85, w: 8, h: 8 },
      { type: 'text', text: '锁', x: 60, y: 40, w: 10, h: 10, locked: true },
    ] }] };
    await page.locator('#importFile').setInputFiles({ name: 'm.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)) });
    const node = i => page.locator(`.is-active .sk-canvas [data-object="${i}"]`);
    const geo = () => page.locator('.is-active .sk-canvas [data-object]').evaluateAll(n => n.map(x => ['left', 'top', 'width', 'height'].map(k => parseFloat(x.style[k]))));
    await page.getByRole('tab', { name: '排列', exact: true }).click();
    const sameW = page.getByRole('button', { name: '等宽', exact: true });
    const sameH = page.getByRole('button', { name: '等高', exact: true });
    const same = page.getByRole('button', { name: '同尺寸', exact: true });
    await node(0).click();
    assert.equal(await sameW.isDisabled(), true, 'needs at least two objects');
    // The last object picked is the reference.
    await node(2).click({ modifiers: ['Shift'] });
    await node(1).click({ modifiers: ['Shift'] });
    assert.deepEqual(await page.locator('.is-active .is-primary').evaluateAll(n => n.map(x => x.dataset.object)), ['1'], 'reference is marked');
    await sameW.click();
    let g = await geo();
    assert.deepEqual([g[0][2], g[1][2], g[2][2]], [20, 20, 20]);
    assert.deepEqual([g[0][3], g[2][3]], [10, 8], 'heights untouched');
    assert.deepEqual(g[2].slice(0, 2), [80, 85], 'pulled back inside the canvas when it would overflow');
    assert.deepEqual(g[0].slice(0, 2), [5, 5], 'top-left corner is kept');
    await sameH.click();
    g = await geo();
    assert.deepEqual([g[0][3], g[2][3]], [30, 30]);
    assert.equal(g[2][1], 70);
    // One click, one undo step each.
    await page.locator('#btnUndo').click();
    g = await geo();
    assert.deepEqual([g[0][3], g[2][3]], [10, 8]);
    await page.locator('#btnUndo').click();
    assert.deepEqual((await geo()).slice(0, 3), [[5, 5, 10, 10], [30, 5, 20, 30], [85, 85, 8, 8]]);
    await node(1).click();
    await node(0).click({ modifiers: ['Shift'] });
    await same.click();
    assert.deepEqual((await geo())[1], [30, 5, 10, 10], 'reference switches with the last pick');
    // Locked objects in the selection block the action.
    // Template pages fold the object list into 「页面对象」; canvas pages show it directly.
    const folded = page.locator('summary').getByText('页面对象', { exact: true });
    if (await folded.count()) await folded.click();
    await page.getByLabel('对象', { exact: true }).selectOption('3');
    await node(0).click({ modifiers: ['Shift'] });
    assert.equal(await same.isDisabled(), true);
    const pending = page.waitForEvent('download');
    await page.locator('#btnExportHTML').click();
    const chunks = [];
    for await (const chunk of await (await pending).createReadStream()) chunks.push(chunk);
    const saved = readHTML(Buffer.concat(chunks).toString()).slides[0].objects;
    assert.deepEqual([saved[1].w, saved[1].h, saved[3].w], [10, 10, 10]);
    assert.deepEqual(errors, []);
    console.log('Match size: width, height, both, last-picked reference, canvas clamping, locks, undo and export');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
