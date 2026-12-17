const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');
const { launch } = require('./browser');
const { buildStandaloneHTML, validateConfig } = require('../cli/slidekit');
const { readHTML } = require('../editor/portable');

(async () => {
  const browser = await launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ offline: true, viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const object = { type: 'rect', effects: [
      { anim: 'path', trigger: 'click', pathX: 10, pathY: 0, durationMs: 0 },
      { anim: 'path', trigger: 'click', pathX: 110, pathY: 0, pathControls: [10, -100, 110, -100], durationMs: 3000 },
    ] };
    const project = { slides: [{ type: 'canvas', objects: [object] }] };
    assert.deepEqual(validateConfig(project), []);
    const html = buildStandaloneHTML(project);
    assert.deepEqual(readHTML(html), project);
    await page.setContent(html);
    const rect = page.locator('.is-active .sk-object-rect');
    await rect.waitFor();
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(() => ['translate(10px, 0px)', 'translate(10px)'].includes(document.querySelector('.sk-object-rect').style.transform));
    await page.keyboard.press('ArrowRight');
    const position = await page.waitForFunction(() => {
      const node = document.querySelector('.sk-object-rect');
      const anim = node.getAnimations()[0];
      if (!anim) return false;
      anim.pause(); anim.currentTime = 1500;
      const m = new DOMMatrix(getComputedStyle(node).transform);
      return [m.m41, m.m42];
    });
    const [x, y] = await position.jsonValue();
    assert.ok(x > 10 && x < 110 && y < -30);
    await page.keyboard.press('ArrowLeft');
    // Compare the position, not the spelling: Firefox writes translate(10px) for translate(10px, 0px).
    assert.deepEqual(await rect.evaluate(n => { const m = new DOMMatrix(n.style.transform); return [m.m41, m.m42]; }), [10, 0]);

    await page.goto(pathToFileURL(path.resolve(__dirname, '../editor/editor.html')).href);
    await page.locator('#importFile').setInputFiles({ name: 'path.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)) });
    await rect.click();
    await page.getByText('入场动画与计时', { exact: true }).click();
    await page.getByLabel('路径形状').first().selectOption('curve');
    await page.getByLabel('控制点 1 Y', { exact: true }).first().fill('-52');
    assert.match(await page.locator('.motion-path-preview path').first().getAttribute('d'), / C /);
    const handle = page.locator('.motion-path-preview [data-point="1"]').first();
    await handle.scrollIntoViewIfNeeded();
    const control = await handle.boundingBox();
    await page.mouse.move(control.x + control.width / 2, control.y + control.height / 2);
    await page.mouse.down();
    await page.mouse.move(control.x + control.width / 2 + 12, control.y + control.height / 2 + 7, { steps: 3 });
    await page.mouse.up();
    const draggedY = Number(await page.getByLabel('控制点 1 Y', { exact: true }).first().inputValue());
    assert.notEqual(draggedY, -52);
    const download = page.waitForEvent('download');
    await page.locator('#btnExportHTML').click();
    const chunks = [];
    for await (const chunk of await (await download).createReadStream()) chunks.push(chunk);
    assert.equal(readHTML(Buffer.concat(chunks).toString()).slides[0].objects[0].effects[0].pathControls[1], draggedY);
    assert.deepEqual(errors, []);
    console.log('Bezier movement, previous displacement, rewind, editor and offline export passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
