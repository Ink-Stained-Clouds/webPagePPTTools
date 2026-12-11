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
    ] }] };
    await page.locator('#importFile').setInputFiles({ name: 'hide.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)) });
    const draft = page.locator('.is-active .sk-canvas [data-object="1"]');
    await draft.click();
    await page.getByRole('button', { name: '隐藏选中对象', exact: true }).click();
    assert.equal(await draft.evaluate(n => n.classList.contains('sk-object-hidden')), true);
    assert.ok(Number(await draft.evaluate(n => getComputedStyle(n).opacity)) < 1, 'editor still shows hidden objects faintly');
    await page.locator('.canvas-layers > summary').click();
    assert.equal(await page.getByRole('button', { name: /草稿备注 · 已隐藏/ }).count(), 1);
    await page.locator('#btnTimeline').click();
    assert.equal(await page.locator('.timeline-track').count(), 0, 'hidden objects do not animate');
    await page.locator('#btnUndo').click();
    assert.equal(await draft.evaluate(n => n.classList.contains('sk-object-hidden')), false);
    await page.locator('#btnRedo').click();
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
