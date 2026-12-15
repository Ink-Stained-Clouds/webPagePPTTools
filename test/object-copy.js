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
      { type: 'rect', x: 55, y: 18, w: 12, h: 12, group: 'group-1', rotation: 15, effects: [{ anim: 'fade', trigger: 'click' }] },
      { type: 'text', text: '复制此组', x: 72, y: 18, w: 28, h: 12, group: 'group-1' },
    ] }, { type: 'canvas', objects: [{ type: 'ellipse', group: 'group-1' }] }] };
    await page.locator('#importFile').setInputFiles({ name: 'objects.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)) });
    const selected = page.locator('.is-active .is-selected[data-object]');
    const active = page.locator('.is-active [data-object]');
    const slides = page.locator('#thumbs .thumb-item');
    await active.first().click();
    await page.keyboard.press('Control+d');
    assert.equal(await active.count(), 4);
    assert.deepEqual(await selected.evaluateAll(nodes => nodes.map(n => n.dataset.object)), ['2', '3']);
    assert.deepEqual(await selected.evaluateAll(nodes => nodes.map(n => parseFloat(n.style.left))), [53, 70]);
    await page.locator('#btnUndo').click();
    assert.equal(await active.count(), 2);
    await active.first().click();
    await page.keyboard.press('Control+c');
    await slides.nth(1).click();
    await page.keyboard.press('Control+v');
    assert.equal(await active.count(), 3);
    assert.deepEqual(await selected.evaluateAll(nodes => nodes.map(n => n.dataset.object)), ['1', '2']);
    const pending = page.waitForEvent('download');
    await page.locator('#btnExportHTML').click();
    const chunks = [];
    for await (const chunk of await (await pending).createReadStream()) chunks.push(chunk);
    const saved = readHTML(Buffer.concat(chunks).toString());
    assert.deepEqual(saved.slides[0].objects, project.slides[0].objects);
    const [existing, copy, text] = saved.slides[1].objects;
    assert.notEqual(copy.group, existing.group);
    assert.equal(text.group, copy.group);
    assert.equal(copy.rotation, 15);
    assert.deepEqual(copy.effects, project.slides[0].objects[0].effects);
    assert.equal(text.text, '复制此组');
    assert.deepEqual(errors, []);
    console.log('Object duplicate, cross-slide paste, group separation, undo and export passed');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
