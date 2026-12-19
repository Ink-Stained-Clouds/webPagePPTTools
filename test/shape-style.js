const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');
const { launch, setColor } = require('./browser');
const { readHTML } = require('../editor/portable');
const { validateConfig } = require('../cli/slidekit');

(async () => {
  const browser = await launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', offline: true });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(pathToFileURL(path.resolve(__dirname, '../editor/editor.html')).href);
    const project = { slides: [{ type: 'canvas', objects: [
      { type: 'rect', x: 5, y: 10, w: 20, h: 20, fill: '#336699' },
      { type: 'ellipse', x: 35, y: 10, w: 20, h: 20, strokeStyle: 'dashed', strokeWidth: 10 },
      { type: 'text', text: '文字', x: 65, y: 10, w: 20, h: 20 },
      { type: 'rect', x: 5, y: 50, w: 20, h: 20, locked: true },
    ] }] };
    await page.locator('#importFile').setInputFiles({ name: 'shape.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)) });
    const shape = i => page.locator(`.is-active .sk-canvas [data-object="${i}"] .sk-object-shape`);
    const look = i => shape(i).evaluate(n => { const s = getComputedStyle(n); return { bg: s.backgroundColor, style: s.borderTopStyle, width: parseFloat(s.borderTopWidth), color: s.borderTopColor }; });
    const node = i => page.locator(`.is-active .sk-canvas [data-object="${i}"]`);
    await page.getByRole('tab', { name: '形状', exact: true }).click();
    const fill = page.getByLabel('形状填充色');
    const strokeStyle = page.getByRole('combobox', { name: '形状描边线型' });
    const strokeWidth = page.getByRole('spinbutton', { name: '形状描边粗细' });
    const strokeColor = page.getByLabel('形状描边颜色');
    assert.equal(await fill.isDisabled(), true);
    await node(2).click();
    assert.equal(await fill.isDisabled(), true, 'text boxes are not shapes');
    await node(0).click();
    await node(1).click({ modifiers: ['Shift'] });
    await node(2).click({ modifiers: ['Shift'] });
    assert.equal(await page.locator('#ribbonShapeFillHint').textContent(), '颜色混合');
    assert.equal(await strokeStyle.inputValue(), 'mixed');
    assert.equal(await strokeWidth.inputValue(), '10', 'width only reads shapes that have a stroke');
    await strokeStyle.selectOption('solid');
    assert.deepEqual([(await look(0)).style, (await look(1)).style], ['solid', 'solid']);
    assert.equal(await strokeWidth.getAttribute('placeholder'), '混合');
    await strokeWidth.fill('41');
    await strokeWidth.press('Enter');
    assert.equal(await strokeWidth.getAttribute('placeholder'), '混合');
    await strokeWidth.fill('12');
    await strokeWidth.press('Enter');
    assert.equal((await look(0)).width, (await look(1)).width);
    await setColor(strokeColor, '#cc3300');
    assert.equal((await look(0)).color, 'rgb(204, 51, 0)');
    await page.getByRole('button', { name: '无填充', exact: true }).click();
    assert.deepEqual([(await look(0)).bg, (await look(1)).bg], ['rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0)']);
    await page.locator('#btnUndo').click();
    assert.equal((await look(0)).bg, 'rgb(51, 102, 153)');
    await page.locator('#btnRedo').click();
    await node(0).click();
    await node(1).click({ modifiers: ['Shift'] });
    await node(2).click({ modifiers: ['Shift'] });
    await setColor(fill, '#22aa66');
    assert.equal((await look(1)).bg, 'rgb(34, 170, 102)');
    assert.equal(await node(2).evaluate(n => n.style.backgroundColor), '', 'mixed text box keeps its own fill');
    await strokeStyle.selectOption('');
    assert.equal((await look(0)).style, 'none');
    assert.equal(await strokeWidth.isDisabled(), true);
    await strokeStyle.selectOption('dotted');
    assert.equal((await look(0)).color, 'rgb(204, 51, 0)', 'turning the stroke back on keeps its colour');
    // Corner radius only reaches rectangles; shadows reach both shapes.
    const radius = page.getByRole('spinbutton', { name: '矩形圆角' });
    const shadow = page.getByRole('combobox', { name: '形状阴影' });
    const extras = i => shape(i).evaluate(n => { const s = getComputedStyle(n); return [parseFloat(s.borderTopLeftRadius), s.boxShadow !== 'none']; });
    const ellipseRadius = (await extras(1))[0];
    await radius.fill('30');
    await radius.press('Enter');
    assert.ok((await extras(0))[0] > 0);
    assert.equal((await extras(1))[0], ellipseRadius, 'ellipse keeps its own curvature');
    await shadow.selectOption('soft');
    assert.deepEqual([(await extras(0))[1], (await extras(1))[1]], [true, true]);
    // The shadow sits fully inside the object box, which clips overflow.
    const inside = await page.locator('.is-active .sk-canvas [data-object="0"]').evaluate(box => {
      const b = box.getBoundingClientRect(), s = box.firstElementChild.getBoundingClientRect();
      return s.left > b.left && s.top > b.top && s.right < b.right && s.bottom < b.bottom;
    });
    assert.equal(inside, true);
    await page.locator('#btnUndo').click();
    assert.equal((await extras(0))[1], false);
    await page.locator('#btnRedo').click();
    await node(1).click();
    assert.equal(await radius.isDisabled(), true, 'an ellipse alone has no corner radius');
    // Template pages fold the object list into 「页面对象」; canvas pages show it directly.
    const folded = page.locator('summary').getByText('页面对象', { exact: true });
    if (await folded.count()) await folded.click();
    await page.getByLabel('对象', { exact: true }).selectOption('3');
    assert.equal(await fill.isDisabled(), true, 'locked shapes keep their style');
    const pending = page.waitForEvent('download');
    await page.locator('#btnExportHTML').click();
    const chunks = [];
    for await (const chunk of await (await pending).createReadStream()) chunks.push(chunk);
    const html = Buffer.concat(chunks).toString();
    const saved = readHTML(html);
    const [rect, ellipse] = saved.slides[0].objects;
    const stroke = { fill: '#22aa66', strokeStyle: 'dotted', strokeWidth: 12, strokeColor: '#cc3300' };
    assert.deepEqual(rect, { ...project.slides[0].objects[0], ...stroke, cornerRadius: 30, boxShadow: 'soft' });
    assert.deepEqual(ellipse, { ...project.slides[0].objects[1], ...stroke, boxShadow: 'soft' });
    assert.deepEqual(validateConfig(saved), []);
    Object.assign(rect, { strokeStyle: 'ridge', strokeWidth: 0, strokeColor: 3, cornerRadius: 81, boxShadow: 'huge' });
    assert.deepEqual(validateConfig(saved).map(i => i.at.split('.').at(-1)), ['strokeStyle', 'strokeWidth', 'strokeColor', 'cornerRadius', 'boxShadow']);
    await page.setContent(html);
    await shape(0).waitFor();
    assert.deepEqual([(await look(0)).style, (await look(0)).bg], ['dotted', 'rgb(34, 170, 102)']);
    assert.deepEqual(errors, []);
    console.log('Shape fill and stroke: batch, mixed state, text-safe, locks, undo and offline playback');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
