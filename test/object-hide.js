const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');
const { readHTML } = require('../editor/portable');
const { validateConfig } = require('../cli/slidekit');

(async () => {
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', offline: true });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(pathToFileURL(path.resolve(__dirname, '../editor/editor.html')).href);
    const project = { slides: [{ type: 'canvas', objects: [
      { type: 'text', text: '保留', x: 10, y: 10, w: 30, h: 20 },
      { type: 'text', text: '草稿备注', x: 50, y: 10, w: 30, h: 20, anim: 'fade', trigger: 'click' },
      { type: 'rect', x: 10, y: 50, w: 10, h: 10, group: 'g' },
      { type: 'ellipse', x: 30, y: 50, w: 10, h: 10, group: 'g' },
      { type: 'text', text: '锁住', x: 60, y: 60, w: 20, h: 10, locked: true },
    ] }] };
    await page.locator('#importFile').setInputFiles({ name: 'hide.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)) });
    const draft = page.locator('.is-active .sk-canvas [data-object="1"]');
    await draft.click();
    await page.getByRole('button', { name: '隐藏选中对象', exact: true }).click();
    assert.equal(await draft.evaluate(n => n.classList.contains('sk-object-hidden')), true);
    assert.ok(Number(await draft.evaluate(n => getComputedStyle(n).opacity)) < 1, 'editor still shows hidden objects faintly');
    await page.locator('.canvas-layers > summary').click();
    assert.equal(await page.locator('.layer-row').filter({ hasText: '草稿备注 · 已隐藏' }).count(), 1);
    await page.locator('#btnTimeline').click();
    assert.equal(await page.locator('.timeline-track').count(), 0, 'hidden objects do not animate');
    await page.locator('#btnUndo').click();
    assert.equal(await draft.evaluate(n => n.classList.contains('sk-object-hidden')), false);
    await page.locator('#btnRedo').click();
    const hiddenFlags = () => page.locator('.is-active .sk-canvas [data-object]').evaluateAll(nodes => nodes.map(n => n.classList.contains('sk-object-hidden')));
    // Ribbon toggle follows the current selection.
    await page.getByRole('tab', { name: '排列', exact: true }).click();
    const ribbonHide = page.locator('#ribbonHide');
    await page.locator('.is-active .sk-canvas [data-object="1"]').click();
    assert.equal(await ribbonHide.textContent(), '显示对象');
    await ribbonHide.click();
    assert.deepEqual(await hiddenFlags(), [false, false, false, false, false]);
    await ribbonHide.click();
    assert.deepEqual(await hiddenFlags(), [false, true, false, false, false]);
    // The row toggle hides a whole group without changing the selection.
    const eye = index => page.locator(`[data-layer-eye="${index}"]`);
    if (!await eye(2).isVisible()) await page.locator('.canvas-layers > summary').click();
    await eye(2).click();
    assert.deepEqual(await hiddenFlags(), [false, true, true, true, false]);
    assert.deepEqual(await page.locator('.is-active .sk-canvas .is-selected[data-object]').evaluateAll(n => n.map(x => x.dataset.object)), ['1']);
    assert.equal(await eye(3).getAttribute('aria-pressed'), 'true');
    assert.equal(await eye(4).isDisabled(), true, 'locked layers cannot be toggled');
    await page.locator('#btnUndo').click();
    assert.deepEqual(await hiddenFlags(), [false, true, false, false, false]);
    await page.locator('#btnRedo').click();
    await eye(3).click();
    assert.deepEqual(await hiddenFlags(), [false, true, false, false, false]);
    const pending = page.waitForEvent('download');
    await page.locator('#btnExportHTML').click();
    const chunks = [];
    for await (const chunk of await (await pending).createReadStream()) chunks.push(chunk);
    const html = Buffer.concat(chunks).toString();
    const saved = readHTML(html);
    assert.equal(saved.slides[0].objects[1].hidden, true);
    assert.deepEqual(validateConfig(saved), []);
    saved.slides[0].objects[1].hidden = 'yes';
    assert.equal(validateConfig(saved)[0].at, 'slides[0].objects[1].hidden');
    await page.setContent(html);
    const played = page.locator('.is-active .sk-canvas [data-object="1"]');
    await page.locator('.is-active .sk-canvas [data-object="0"]').waitFor();
    assert.equal(await played.isVisible(), false);
    await page.getByRole('button', { name: '编辑工程' }).click();
    await page.locator('.sk-object-hidden').first().waitFor();
    assert.deepEqual(errors, []);
    console.log('Hidden objects stay editable, skip playback and animation, undo and round-trip');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
