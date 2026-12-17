const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');
const { launch, setColor } = require('./browser');
const { readHTML } = require('../editor/portable');
const { validateConfig } = require('../cli/slidekit');

// A 40×20 PNG (2:1), so contain/cover/fill produce visibly different layouts in a tall box.
// WebKit does not paint a 2×1 PNG at all, so the picture is larger than it strictly needs to be.
const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACgAAAAUCAIAAABwJOjsAAAAKElEQVR4nO3NMQ0AAAgDMKRNGs7BAy9N+rcmOUvPWYnFYrFYLBb/iRd6vREs2r2fdQAAAABJRU5ErkJggg==';

(async () => {
  const browser = await launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', offline: true });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(pathToFileURL(path.resolve(__dirname, '../editor/editor.html')).href);
    const project = { slides: [{ type: 'canvas', objects: [
      { type: 'image', src: png, alt: '甲', x: 5, y: 10, w: 20, h: 35 },
      { type: 'image', src: png, alt: '乙', x: 35, y: 10, w: 20, h: 35, fit: 'cover' },
      { type: 'rect', x: 65, y: 10, w: 20, h: 20 },
    ] }] };
    await page.locator('#importFile').setInputFiles({ name: 'i.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)) });
    const node = i => page.locator(`.is-active .sk-canvas [data-object="${i}"]`);
    const img = i => node(i).locator('img');
    const look = i => img(i).evaluate(n => { const s = getComputedStyle(n); return { fit: s.objectFit, radius: parseFloat(s.borderTopLeftRadius), border: s.borderTopStyle, color: s.borderTopColor }; });
    await img(0).evaluate(n => n.complete || new Promise(r => { n.onload = r; }));
    await page.getByRole('tab', { name: '图片', exact: true }).click();
    const fit = name => page.locator(`[data-image-fit="${name}"]`);
    const radius = page.getByRole('spinbutton', { name: '图片圆角' });
    const stroke = page.getByRole('combobox', { name: '图片边框线型' });
    const strokeWidth = page.getByRole('spinbutton', { name: '图片边框粗细' });
    const strokeColor = page.getByLabel('图片边框颜色');
    assert.equal(await fit('cover').isDisabled(), true);
    await node(2).click();
    assert.equal(await fit('cover').isDisabled(), true, 'shapes are not images');
    await node(0).click();
    await node(1).click({ modifiers: ['Shift'] });
    await node(2).click({ modifiers: ['Shift'] });
    assert.equal(await fit('contain').getAttribute('aria-pressed'), 'mixed');
    // Measure real pixels: share of rows down the box's centre column that show the picture.
    // The canvas behind it is opaque too, so test against the picture's own colour, sampled first.
    const paintedRows = async i => {
      // WebKit may screenshot before the picture is painted: wait for decode and two frames.
      await img(i).evaluate(n => (n.decode ? n.decode() : Promise.resolve()).catch(() => { }).then(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))));
      const png = await img(i).screenshot();
      return page.evaluate(async bytes => {
        const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/png' }));
        const canvas = document.createElement('canvas'); canvas.width = bitmap.width; canvas.height = bitmap.height; const c = canvas.getContext('2d');
        c.drawImage(bitmap, 0, 0);
        const { data } = c.getImageData(0, 0, bitmap.width, bitmap.height);
        const at = y => { const o = (y * bitmap.width + Math.floor(bitmap.width / 2)) * 4; return [data[o], data[o + 1], data[o + 2]]; };
        const ink = at(Math.floor(bitmap.height / 2)); // the picture always covers the centre
        // Skip the selection outline drawn along the top and bottom edges.
        const edge = Math.ceil(bitmap.height * .04);
        let painted = 0;
        for (let y = edge; y < bitmap.height - edge; y++) if (at(y).every((v, k) => Math.abs(v - ink[k]) < 24)) painted++;
        return painted / (bitmap.height - 2 * edge);
      }, [...png]);
    };
    assert.ok(await paintedRows(0) < 0.8, 'contain leaves empty bands in a tall box');
    await fit('cover').click();
    assert.deepEqual([(await look(0)).fit, (await look(1)).fit], ['cover', 'cover']);
    assert.ok(await paintedRows(0) > 0.97, 'cover paints the whole box');
    assert.equal(await fit('cover').getAttribute('aria-pressed'), 'true');
    await fit('fill').click();
    assert.equal((await look(0)).fit, 'fill');
    await radius.fill('40');
    await radius.press('Enter');
    assert.ok((await look(0)).radius > 0);
    assert.equal(await strokeWidth.isDisabled(), true, 'width needs a border first');
    await stroke.selectOption('solid');
    await strokeWidth.fill('12');
    await strokeWidth.press('Enter');
    await setColor(strokeColor, '#aa2244');
    assert.deepEqual([(await look(1)).border, (await look(1)).color], ['solid', 'rgb(170, 34, 68)']);
    assert.equal(await node(2).locator('.sk-object-shape').evaluate(n => getComputedStyle(n).borderTopStyle), 'none', 'mixed shape untouched');
    await page.locator('#btnUndo').click();
    assert.notEqual((await look(0)).color, 'rgb(170, 34, 68)');
    await page.locator('#btnRedo').click();
    // Fit changes the drawn image, not the object box.
    const box = await node(0).evaluate(n => [n.style.width, n.style.height]);
    assert.deepEqual(box, ['20%', '35%']);
    const pending = page.waitForEvent('download');
    await page.locator('#btnExportHTML').click();
    const chunks = [];
    for await (const chunk of await (await pending).createReadStream()) chunks.push(chunk);
    const html = Buffer.concat(chunks).toString();
    const saved = readHTML(html);
    const style = { fit: 'fill', cornerRadius: 40, strokeStyle: 'solid', strokeWidth: 12, strokeColor: '#aa2244' };
    assert.deepEqual(saved.slides[0].objects[0], { ...project.slides[0].objects[0], ...style });
    assert.deepEqual(saved.slides[0].objects[2], project.slides[0].objects[2]);
    assert.deepEqual(validateConfig(saved), []);
    saved.slides[0].objects[0].fit = 'tile';
    assert.equal(validateConfig(saved)[0].at, 'slides[0].objects[0].fit');
    await page.setContent(html);
    await img(1).waitFor();
    assert.deepEqual([(await look(1)).fit, (await look(1)).border], ['fill', 'solid']);
    assert.deepEqual(errors, []);
    console.log('Image fit, corners and borders: batch, mixed state, shape-safe, undo and offline playback');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
