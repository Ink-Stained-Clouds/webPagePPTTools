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
      { type: 'rect', x: 10, y: 10, w: 20, h: 20, fill: '#336699' },
      { type: 'text', text: '水印', x: 40, y: 10, w: 30, h: 20, opacity: 40, anim: 'fade', trigger: 'click' },
      { type: 'ellipse', x: 10, y: 50, w: 20, h: 20, locked: true },
    ] }] };
    await page.locator('#importFile').setInputFiles({ name: 'opacity.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)) });
    const node = i => page.locator(`.is-active .sk-canvas [data-object="${i}"]`);
    const filter = i => node(i).evaluate(n => { const f = getComputedStyle(n).filter; return f === 'none' ? '' : f; });
    await page.getByRole('tab', { name: '排列', exact: true }).click();
    const slider = page.locator('#ribbonOpacity');
    const value = page.getByRole('spinbutton', { name: '对象不透明度（%）' });
    assert.equal(await slider.isDisabled(), true);
    await node(1).click();
    assert.equal(await value.inputValue(), '40');
    assert.equal(await filter(1), 'opacity(0.4)');
    await node(0).click({ modifiers: ['Shift'] });
    assert.equal(await value.getAttribute('placeholder'), '混合');
    // Dragging previews without committing; release commits one undo step.
    for (const step of ['30', '55', '70']) {
      await slider.evaluate((n, v) => { n.value = v; n.dispatchEvent(new Event('input', { bubbles: true })); }, step);
    }
    assert.equal(await filter(0), 'opacity(0.7)');
    assert.equal(await page.locator('#btnRedo').isDisabled(), true);
    await slider.evaluate(n => n.dispatchEvent(new Event('change', { bubbles: true })));
    assert.equal(await value.inputValue(), '70');
    await page.locator('#btnUndo').click();
    assert.equal(await filter(0), '');
    assert.equal(await filter(1), 'opacity(0.4)');
    await page.locator('#btnRedo').click();
    assert.equal(await filter(0), 'opacity(0.7)');
    await node(0).click();
    await value.fill('101');
    await value.press('Enter');
    assert.equal(await filter(0), 'opacity(0.7)');
    await value.fill('100');
    await value.press('Enter');
    assert.equal(await filter(0), '');
    await page.locator('#btnUndo').click();
    await page.getByLabel('对象', { exact: true }).selectOption('2').catch(async () => {
      await page.locator('summary').getByText('页面对象', { exact: true }).click();
      await page.getByLabel('对象', { exact: true }).selectOption('2');
    });
    assert.equal(await slider.isDisabled(), true, 'locked objects keep their opacity');
    const pending = page.waitForEvent('download');
    await page.locator('#btnExportHTML').click();
    const chunks = [];
    for await (const chunk of await (await pending).createReadStream()) chunks.push(chunk);
    const html = Buffer.concat(chunks).toString();
    const saved = readHTML(html);
    assert.deepEqual(saved.slides[0].objects.map(o => o.opacity), [70, 70, undefined]);
    assert.deepEqual(validateConfig(saved), []);
    saved.slides[0].objects[0].opacity = 120;
    assert.equal(validateConfig(saved)[0].at, 'slides[0].objects[0].opacity');
    await page.setContent(html);
    await node(0).waitFor();
    assert.equal(await node(0).evaluate(n => getComputedStyle(n).filter), 'opacity(0.7)');
    // Entrance animation still runs on top of the authored opacity.
    await page.keyboard.press('ArrowRight');
    assert.equal(await node(1).evaluate(n => getComputedStyle(n).filter), 'opacity(0.7)');
    assert.deepEqual(errors, []);
    console.log('Object opacity: live preview, single undo step, mixed selections, locks and offline playback');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
