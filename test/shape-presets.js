const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');
const { readHTML } = require('../editor/portable');
const { validateConfig, buildStandaloneHTML } = require('../cli/slidekit');

(async () => {
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', offline: true });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(pathToFileURL(path.resolve(__dirname, '../editor/editor.html')).href);
    await page.locator('#importFile').setInputFiles({ name: 'blank.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ slides: [{ type: 'canvas', objects: [] }] })) });
    await page.locator('.is-active .sk-canvas').waitFor();
    const presets = { triangle: '三角形', diamond: '菱形', arrow: '箭头', star: '五角星', hexagon: '六边形' };
    for (const name of Object.values(presets)) await page.getByRole('button', { name, exact: true }).click();
    const polygons = page.locator('.is-active .sk-canvas .sk-shape-svg polygon');
    assert.equal(await polygons.count(), 5);
    assert.deepEqual(await polygons.evaluateAll(nodes => nodes.map(n => n.points.numberOfItems)), [3, 4, 7, 10, 6]);
    const star = page.locator('.is-active .sk-canvas [data-object="3"]');
    await page.locator('.canvas-layers > summary').click();
    const starRow = page.locator('.layer-row').filter({ hasText: '五角星' });
    assert.equal(await starRow.count(), 1);
    // Inserted shapes stack with a small offset, so pick the covered star from the layer list.
    await starRow.click();
    await page.getByRole('tab', { name: '形状', exact: true }).click();
    const fill = page.getByLabel('形状填充色');
    await fill.fill('#ff8800');
    await fill.dispatchEvent('change');
    await page.getByRole('combobox', { name: '形状描边线型' }).selectOption('dashed');
    await page.getByRole('combobox', { name: '形状阴影' }).selectOption('soft');
    assert.equal(await page.getByRole('spinbutton', { name: '矩形圆角' }).isDisabled(), true, 'presets have no corner radius');
    const poly = star.locator('polygon');
    assert.deepEqual(await poly.evaluate(n => { const s = getComputedStyle(n); return [s.fill, s.strokeDasharray !== 'none']; }), ['rgb(255, 136, 0)', true]);
    assert.notEqual(await star.locator('svg').evaluate(n => getComputedStyle(n).filter), 'none');
    await page.getByRole('tab', { name: '排列', exact: true }).click();
    await page.locator('[data-flip="x"]').click();
    assert.equal(await star.evaluate(n => n.classList.contains('sk-object-flipped')), true);
    await page.locator('#btnUndo').click();
    await page.locator('#btnUndo').click();
    assert.equal(await star.locator('svg').evaluate(n => getComputedStyle(n).filter), 'none');
    await page.locator('#btnRedo').click();
    await page.locator('#btnRedo').click();
    const pending = page.waitForEvent('download');
    await page.locator('#btnExportHTML').click();
    const chunks = [];
    for await (const chunk of await (await pending).createReadStream()) chunks.push(chunk);
    const html = Buffer.concat(chunks).toString();
    const saved = readHTML(html);
    assert.deepEqual(saved.slides[0].objects.map(o => o.preset), Object.keys(presets));
    assert.deepEqual(validateConfig(saved), []);
    saved.slides[0].objects[0].preset = 'heart';
    assert.equal(validateConfig(saved)[0].at, 'slides[0].objects[0].preset');
    await page.setContent(html);
    await page.locator('.is-active .sk-shape-svg').first().waitFor();
    assert.equal(await page.locator('.is-active .sk-shape-svg').count(), 5);
    assert.equal(await page.locator('.is-active [data-object="3"] polygon').evaluate(n => getComputedStyle(n).fill), 'rgb(255, 136, 0)');
    // CLI builds render the same preset geometry.
    await page.setContent(buildStandaloneHTML({ slides: [{ type: 'canvas', objects: [{ type: 'shape', preset: 'arrow', x: 10, y: 10, w: 40, h: 20 }] }] }));
    assert.equal(await page.locator('.is-active .sk-shape-svg polygon').evaluate(n => n.points.numberOfItems), 7);
    assert.deepEqual(errors, []);
    console.log('Preset shapes insert, style, flip, undo and render the same in exports and CLI builds');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
