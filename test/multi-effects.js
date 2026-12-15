const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');
const { launch } = require('./browser');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const { buildStandaloneHTML, validateConfig } = require('../cli/slidekit');
const { readHTML } = require('../editor/portable');

(async () => {
  const browser = await launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const project = { slides: [{ type: 'canvas', objects: [{ type: 'rect', effects: [
      { anim: 'fade', trigger: 'click', durationMs: 0 },
      { anim: 'path', trigger: 'after', pathX: 30, durationMs: 0 },
      { anim: 'pulse', trigger: 'click', durationMs: 40 },
      { anim: 'fadeOut', trigger: 'click', durationMs: 40 },
    ] }] }, { type: 'section', title: 'Next' }] };
    const btn = name => page.getByRole('button', { name, exact: true });
    assert.deepEqual(validateConfig(project), []);
    assert.ok(validateConfig({ slides: [{ type: 'canvas', objects: [{ type: 'rect', effects: [null] }] }] }).some(i => i.level === 'error'));
    await page.setContent(buildStandaloneHTML(project));
    const rect = page.locator('.sk-object-rect');
    await page.locator('.sk-canvas-slide.is-active').waitFor();
    assert.equal(await rect.isVisible(), false);
    await page.keyboard.press('ArrowRight');
    const moved = () => page.waitForFunction(() => document.querySelector('.sk-object-rect').style.transform.replace(', 0px)', ')') === 'translate(30px)');
    await moved();
    await rect.waitFor();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await rect.waitFor({ state: 'hidden' });
    await page.keyboard.press('ArrowLeft');
    await rect.waitFor();
    await moved();
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await rect.waitFor({ state: 'hidden' });
    assert.equal(await rect.evaluate(n => n.style.transform), '');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await page.locator('.is-active .sk-h2').waitFor();
    await page.keyboard.press('ArrowLeft');
    await page.locator('.sk-canvas-slide.is-active').waitFor();
    assert.equal(await rect.isVisible(), false);

    const ordered = { slides: [{ type: 'canvas', objects: [
      { type: 'rect', effects: [{ anim: 'appear', trigger: 'click', order: 2, durationMs: 0 }] },
      { type: 'ellipse', effects: [{ anim: 'appear', trigger: 'click', order: 1, durationMs: 0 }] },
    ] }] };
    await page.setContent(buildStandaloneHTML(ordered));
    await page.locator('.sk-canvas-slide.is-active').waitFor();
    await page.keyboard.press('ArrowRight');
    await page.locator('.sk-object-ellipse').waitFor();
    assert.equal(await rect.isVisible(), false);

    await page.goto(pathToFileURL(path.resolve(__dirname, '../editor/editor.html')).href);
    const legacy = { slides: [{ type: 'canvas', objects: [{ type: 'rect', anim: 'fade', trigger: 'click' }] }] };
    await page.locator('#importFile').setInputFiles({ name: 'legacy.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(legacy)) });
    await rect.click();
    await page.getByText('入场动画与计时', { exact: true }).click();
    await btn('＋ 添加动画效果').click();
    await btn('上移效果 2').click();
    assert.equal(await page.getByLabel('动画效果').first().inputValue(), 'pulse');
    await btn('删除效果 1').click();
    assert.equal(await page.getByLabel('动画效果').count(), 1);
    const pending = page.waitForEvent('download');
    await page.locator('#btnExportHTML').click();
    const chunks = [];
    for await (const chunk of await (await pending).createReadStream()) chunks.push(chunk);
    const saved = readHTML(Buffer.concat(chunks).toString('utf8')).slides[0].objects[0];
    assert.deepEqual(saved.effects, [{ anim: 'fade', trigger: 'click' }]);
    assert.equal(saved.anim, undefined);
    assert.deepEqual(errors, []);
    console.log('Multiple effects, rapid advance, rewind, legacy migration and HTML export passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
