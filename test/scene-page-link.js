const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');
const { readHTML } = require('../editor/portable');
const { validateConfig } = require('../cli/slidekit');

(async () => {
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, offline: true });
    const errors = [];
    page.on('pageerror', e => { errors.push(e.message); console.error(e.stack); });
    page.on('dialog', d => d.accept());
    await page.goto(pathToFileURL(path.resolve(__dirname, '../editor/editor.html')).href);
    await page.locator('#importFile').setInputFiles({ name: 'p.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ slides: [{ type: 'canvas', objects: [] }, { type: 'canvas', objects: [] }] })) });
    await page.locator('.is-active .sk-canvas').waitFor();

    // The page template adds chapter cards, a live caption and control buttons next to the scene.
    await page.locator('#ribbonInsert').getByRole('button', { name: '3D 场景', exact: true }).click();
    await page.getByRole('combobox', { name: '套用场景模板' }).selectOption('secondaryPage');
    await page.waitForFunction(() => document.querySelectorAll('.is-active [data-object]').length === 9);
    // In the editor, chapter-bound cards stay visible for editing.
    assert.equal(await page.locator('.is-active [data-scene-chapters]').count(), 4);
    assert.equal(await page.locator('.is-active [data-scene-chapters]').first().evaluate(n => getComputedStyle(n).opacity !== '0'), true);

    // A plain text box can be wired by hand from the panel too.
    await page.locator('#ribbonInsert').getByRole('button', { name: '文本框', exact: true }).click();
    for (const [label, value] of [['左（%）', '25'], ['上（%）', '88'], ['高（%）', '8']]) {
      await page.getByRole('spinbutton', { name: label, exact: true }).fill(value);
      await page.getByRole('spinbutton', { name: label, exact: true }).press('Tab');
    }
    await page.getByRole('combobox', { name: '点击动作' }).selectOption('scene-reset');
    await page.locator('.scene-follow > summary').click();
    await page.getByRole('textbox', { name: '显示章节名', exact: true }).fill('第 {n} 种');
    await page.getByRole('textbox', { name: '显示章节名', exact: true }).press('Tab');

    const pending = page.waitForEvent('download');
    await page.locator('#btnExportHTML').click();
    const chunks = [];
    for await (const c of await (await pending).createReadStream()) chunks.push(c);
    const html = Buffer.concat(chunks).toString();
    const saved = readHTML(html);
    assert.deepEqual(validateConfig(saved).filter(i => i.level !== 'warn'), []);
    const objs = saved.slides[0].objects;
    const scene = objs.find(o => o.type === 'scene3d');
    assert.equal(scene.chapters.length, 4);
    assert.match(objs.at(-1).link, /^scene(@[\w-]+)?:reset$/);

    await page.setContent(html);
    const show = page.locator('.is-active .sk-object-scene3d');
    await show.locator('canvas').waitFor();
    const caption = page.locator('.is-active [data-scene-bind="当前：{scene}"]');
    const counter = page.locator('.is-active [data-scene-bind="第 {n} 种"]');
    await page.waitForFunction(() => document.querySelector('.is-active [data-scene-bind="当前：{scene}"]').textContent.startsWith('当前：α-螺旋'));
    const cards = page.locator('.is-active [data-scene-chapters]');
    const states = () => cards.evaluateAll(list => list.map(n => n.classList.contains('sk-scene-on')));
    assert.deepEqual(await states(), [true, false, false, false]);

    // "Next" moves the scene and everything bound to it.
    await page.locator('.is-active [data-link$=":next"]').click();
    await page.waitForFunction(() => document.querySelector('.is-active [data-scene-bind="当前：{scene}"]').textContent.startsWith('当前：β-片层'));
    assert.deepEqual(await states(), [false, true, false, false]);
    assert.equal(await counter.textContent(), '第 2 种');
    assert.equal(await page.locator('.sk-page-readout b').textContent(), '01', 'scene controls never turn the page');

    // Clicking a card jumps to its chapter.
    await cards.nth(3).click();
    await page.waitForFunction(() => document.querySelector('.is-active [data-scene-bind="第 {n} 种"]').textContent === '第 4 种');
    assert.match(await caption.textContent(), /卷曲/);

    // The toggle button pauses and relabels itself.
    const toggle = page.locator('.is-active [data-link$=":toggle"]');
    await toggle.click();
    await page.waitForFunction(() => !document.querySelector('.is-active .sk-object-scene3d').slidekitScene.playing);
    assert.match(await toggle.textContent(), /^播放/);
    assert.equal(await toggle.getAttribute('aria-pressed'), 'false');
    const t = await show.evaluate(n => n.slidekitScene.time);
    await page.waitForTimeout(300);
    assert.equal(await show.evaluate(n => n.slidekitScene.time), t, 'paused scene holds still');
    await toggle.click();
    assert.match(await toggle.textContent(), /^暂停/);

    // Reset goes back to the first chapter.
    await counter.click();
    await page.waitForFunction(() => document.querySelector('.is-active [data-scene-bind="第 {n} 种"]').textContent === '第 1 种');
    assert.deepEqual(await states(), [true, false, false, false], 'reset re-highlights the first card');
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
    assert.deepEqual(errors, []);
    console.log('Page objects control a 3D scene, show its chapter and follow chapters');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
