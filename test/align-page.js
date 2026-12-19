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
      { type: 'rect', x: 10, y: 20, w: 20, h: 10 },
      { type: 'rect', x: 40, y: 50, w: 10, h: 10, group: 'g' },
      { type: 'ellipse', x: 55, y: 50, w: 10, h: 20, group: 'g' },
      { type: 'text', text: '锁', x: 80, y: 80, w: 10, h: 10, locked: true },
    ] }] };
    await page.locator('#importFile').setInputFiles({ name: 'a.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)) });
    const node = i => page.locator(`.is-active .sk-canvas [data-object="${i}"]`);
    const pos = () => page.locator('.is-active .sk-canvas [data-object]').evaluateAll(n => n.map(x => [parseFloat(x.style.left), parseFloat(x.style.top)]));
    await page.getByRole('tab', { name: '排列', exact: true }).click();
    const align = page.getByRole('combobox', { name: '对齐与分布', exact: true });
    const toPage = page.getByLabel('相对页面');
    // A single object aligns to the page without ticking anything.
    await node(0).click();
    assert.equal(await align.isDisabled(), false);
    assert.equal(await toPage.isDisabled(), true);
    await align.selectOption('x:center');
    assert.deepEqual((await pos())[0], [40, 20]);
    await align.selectOption('y:end');
    assert.deepEqual((await pos())[0], [40, 90]);
    await align.selectOption('x:start');
    assert.deepEqual((await pos())[0], [0, 90]);
    await page.locator('#btnUndo').click();
    assert.deepEqual((await pos())[0], [40, 90]);
    // A group is one unit: it moves as a block and keeps its internal spacing.
    await node(1).click();
    await align.selectOption('x:end');
    assert.deepEqual((await pos()).slice(1, 3), [[75, 50], [90, 50]]);
    await align.selectOption('y:center');
    assert.deepEqual((await pos()).slice(1, 3), [[75, 40], [90, 40]]);
    // Multi-select: default is object-to-object; ticking 相对页面 moves the whole selection.
    await node(0).click({ modifiers: ['Shift'] });
    assert.equal(await toPage.isDisabled(), false);
    await align.selectOption('y:start');
    assert.deepEqual((await pos()).slice(0, 3).map(p => p[1]), [40, 40, 40], 'object-to-object aligns to the top-most');
    await toPage.check();
    await align.selectOption('y:start');
    assert.deepEqual((await pos()).slice(0, 3).map(p => p[1]), [0, 0, 0]);
    const widths = [20, 10, 10];
    const before = (await pos()).slice(0, 3).map(p => p[0]);
    await align.selectOption('x:center');
    const block = (await pos()).slice(0, 3).map(p => p[0]);
    const lo = Math.min(...block), hi = Math.max(...block.map((x, i) => x + widths[i]));
    assert.equal(lo + hi, 100, 'selection bounds are centred on the page');
    assert.deepEqual(block.map(x => x - block[0]), before.map(x => x - before[0]), 'selection keeps its internal spread');
    await align.selectOption('x:space');
    const spaced = (await pos()).slice(0, 3).map(p => p[0]);
    assert.deepEqual([spaced[0], spaced[2] + 10], [0, 100], 'two units spread from edge to edge');
    assert.equal(await page.locator('#ribbonAlignStatus').textContent(), '');
    // Locked objects are never moved, and locked selections disable alignment.
    await node(3).click({ force: true }).catch(() => {});
    // Template pages fold the object list into 「页面对象」; canvas pages show it directly.
    const folded = page.locator('summary').getByText('页面对象', { exact: true });
    if (await folded.count()) await folded.click();
    await page.getByLabel('对象', { exact: true }).selectOption('3');
    assert.equal(await align.isDisabled(), true);
    const pending = page.waitForEvent('download');
    await page.locator('#btnExportHTML').click();
    const chunks = [];
    for await (const chunk of await (await pending).createReadStream()) chunks.push(chunk);
    const saved = readHTML(Buffer.concat(chunks).toString()).slides[0].objects;
    assert.deepEqual(saved.map(o => [o.x, o.y]), [...spaced.map((x, i) => [x, 0]), [80, 80]]);
    assert.deepEqual(errors, []);
    console.log('Page alignment: single objects, groups as blocks, page-relative multi-select, spacing, undo and export');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
