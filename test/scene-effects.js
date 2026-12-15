const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');
const { launch } = require('./browser');
const { buildStandaloneHTML, validateConfig } = require('../cli/slidekit');
const { readHTML } = require('../editor/portable');

(async () => {
  const browser = await launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage({ offline: true, reducedMotion: 'reduce', viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const project = { slides: [{ type: 'canvas', objects: [
      { type: 'scene3d', shape: 'torus', color: '#dd7744', x: 5, y: 10, w: 40, h: 60 },
      { type: 'rect', x: 53, anim: 'fadeOut', trigger: 'click' },
      { type: 'text', text: 'Move', x: 64, anim: 'path', trigger: 'click', pathX: 24, pathY: 32 },
    ] }] };
    assert.deepEqual(validateConfig(project), []);
    const html = buildStandaloneHTML(project);
    assert.deepEqual(readHTML(html), project);
    await page.setContent(html);
    const model = page.locator('.sk-object-scene3d canvas');
    await model.waitFor({ timeout: 12000 });
    const box = await model.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 30, box.y + box.height / 2 + 10);
    await page.mouse.up();
    assert.equal(await page.locator('.sk-object-rect').isVisible(), true);
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.locator('.sk-object-rect').isVisible(), false);
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.locator('.sk-object-text').evaluate(n => n.style.transform), 'translate(24px, 32px)');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    assert.equal(await page.locator('.sk-object-rect').isVisible(), true);
    assert.equal(await page.locator('.sk-object-text').evaluate(n => n.style.transform), '');

    await page.goto(pathToFileURL(path.resolve(__dirname, '../editor/editor.html')).href);
    await page.locator('#btnAdd').click();
    await page.locator('[data-layout="canvas"]').click();
    await page.getByRole('button', { name: '＋3D 场景' }).click();
    await page.getByLabel('类型').selectOption('sphere');
    await page.getByLabel('旋转（度） Y').fill('75');
    await page.getByLabel('旋转（度） Y').press('Tab');
    await page.locator('.is-active .sk-object-scene3d canvas').waitFor();
    const pending = page.waitForEvent('download');
    await page.locator('#btnExportHTML').click();
    const chunks = [];
    for await (const chunk of await (await pending).createReadStream()) chunks.push(chunk);
    const exported = readHTML(Buffer.concat(chunks).toString('utf8'));
    const obj = exported.slides.find(s => s.type === 'canvas').objects[0];
    assert.equal(obj.nodes[0].kind, 'sphere');
    assert.equal(obj.nodes[0].rotation[1], 75);
    assert.deepEqual(errors, []);
    console.log('Offline Three.js, scene editing/export and animation rewind passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
