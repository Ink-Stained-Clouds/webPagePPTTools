const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');
const { readHTML } = require('../editor/portable');

(async () => {
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', offline: true });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(pathToFileURL(path.resolve(__dirname, '../editor/editor.html')).href);
    const project = { slides: [{ type: 'canvas', objects: [{ type: 'rect', effects: [
      { anim: 'fade', trigger: 'click', durationMs: 500 },
      { anim: 'pulse', trigger: 'after', durationMs: 500 },
    ] }] }, { type: 'section', title: 'No effects' }] };
    await page.locator('#importFile').setInputFiles({ name: 'deck.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)) });
    await page.locator('.is-active .sk-object-rect').waitFor();
    await page.locator('#btnTimeline').click();
    const timeline = page.locator('#animationTimeline');
    const bar = timeline.locator('.timeline-bar');
    const position = index => bar.nth(index).evaluate(node => parseFloat(node.style.left));
    const width = index => bar.nth(index).evaluate(node => parseFloat(node.style.width));
    async function drag(label, dx) {
      const handle = timeline.getByRole('button', { name: label, exact: true });
      await handle.scrollIntoViewIfNeeded();
      const box = await handle.boundingBox();
      const x = box.x + box.width / 2, y = box.y + box.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + dx, y, { steps: 4 });
      await page.mouse.up();
    }
    assert.equal(await position(1), 60);
    await drag('效果 1 延迟', 24);
    assert.equal(await position(0), 24);
    assert.equal(await position(1), 84, 'after effect moves with its predecessor');
    await drag('效果 1 时长', 36);
    assert.equal(await width(0), 96);
    assert.equal(await position(1), 120);
    await page.locator('#btnUndo').click();
    assert.equal(await width(0), 60);
    await page.locator('#btnRedo').click();
    assert.equal(await width(0), 96);
    await timeline.getByRole('button', { name: '效果 2 延迟', exact: true }).press('ArrowRight');
    assert.equal(await position(1), 126);
    await timeline.getByRole('button', { name: '试播', exact: true }).click();
    const rect = page.locator('.is-active .sk-object-rect');
    assert.equal(await rect.isVisible(), false);
    await timeline.getByRole('button', { name: '下一组', exact: true }).click();
    assert.equal(await rect.isVisible(), true);
    await timeline.getByRole('button', { name: '结束', exact: true }).click();
    const pending = page.waitForEvent('download');
    await page.locator('#btnExportHTML').click();
    const chunks = [];
    for await (const chunk of await (await pending).createReadStream()) chunks.push(chunk);
    const effects = readHTML(Buffer.concat(chunks).toString()).slides[0].objects[0].effects;
    assert.deepEqual(effects.map(e => [e.delayMs, e.durationMs]), [[200, 800], [50, 500]]);
    await page.locator('#thumbs .thumb-item').nth(1).click();
    assert.equal(await bar.count(), 0);
    assert.match(await timeline.textContent(), /本页还没有/);
    assert.deepEqual(errors, []);
    console.log('Timeline drag, resize, dependent timing, undo/redo, playback and export passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
