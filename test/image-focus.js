const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');
const { launch } = require('./browser');
const { readHTML } = require('../editor/portable');
const { validateConfig } = require('../cli/slidekit');

// 2×1 picture: left pixel red, right pixel blue. In a tall "cover" box only one half fits.
const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAD0lEQVR4nGP4z8DAwPAfAAcAAf9+CLHQAAAAAElFTkSuQmCC';

(async () => {
  const browser = await launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', offline: true });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(pathToFileURL(path.resolve(__dirname, '../editor/editor.html')).href);
    const project = { slides: [{ type: 'canvas', objects: [
      { type: 'image', src: png, alt: '双色', x: 10, y: 10, w: 10, h: 40 },
      { type: 'image', src: png, alt: '完整', x: 40, y: 10, w: 10, h: 40 },
    ] }] };
    await page.locator('#importFile').setInputFiles({ name: 'f.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)) });
    const node = i => page.locator(`.is-active .sk-canvas [data-object="${i}"]`);
    const img = i => node(i).locator('img');
    await img(0).evaluate(n => n.complete || new Promise(r => { n.onload = r; }));
    // Dominant colour across the box's centre row, read from a real screenshot.
    const hue = async i => {
      const shot = await img(i).screenshot();
      return page.evaluate(async bytes => {
        const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/png' }));
        const canvas = document.createElement('canvas'); canvas.width = bitmap.width; canvas.height = bitmap.height; const c = canvas.getContext('2d');
        c.drawImage(bitmap, 0, 0);
        const { data } = c.getImageData(0, Math.floor(bitmap.height / 2), bitmap.width, 1);
        let red = 0, blue = 0;
        for (let x = 0; x < bitmap.width; x++) {
          const [r, , b] = data.slice(x * 4, x * 4 + 3);
          if (r > 180 && b < 90) red++;
          if (b > 180 && r < 90) blue++;
        }
        return red > blue * 3 ? 'red' : blue > red * 3 ? 'blue' : 'both';
      }, [...shot]);
    };
    await page.getByRole('tab', { name: '图片', exact: true }).click();
    const focus = page.getByRole('combobox', { name: '裁切位置' });
    await node(0).click();
    assert.equal(await focus.isDisabled(), true, 'no crop position before the image is cropped');
    await page.locator('[data-image-fit="cover"]').click();
    assert.equal(await focus.isDisabled(), false);
    assert.equal(await focus.inputValue(), 'center');
    await focus.selectOption('left');
    assert.equal(await hue(0), 'red');
    await focus.selectOption('right');
    assert.equal(await hue(0), 'blue');
    await page.locator('#btnUndo').click();
    assert.equal(await hue(0), 'red');
    await page.locator('#btnRedo').click();
    // Mixed: the uncropped image is ignored, so only the cropped one counts.
    await node(0).click();
    await node(1).click({ modifiers: ['Shift'] });
    assert.equal(await focus.inputValue(), 'right');
    await focus.selectOption('left');
    assert.equal(await hue(0), 'red');
    assert.equal(await img(1).evaluate(n => n.style.objectPosition), '', 'contain image keeps no crop position');
    // Switching back to contain drops nothing: the saved focus returns with cover.
    // Clicking a member of a multi-selection keeps the selection (to drag it), so clear first.
    await page.locator('.is-active .sk-canvas').click({ position: { x: 5, y: 5 } });
    await node(0).click();
    assert.equal(await page.locator('.is-active .sk-canvas .is-selected').count(), 1);
    await page.locator('[data-image-fit="contain"]').click();
    assert.equal(await focus.isDisabled(), true);
    assert.equal(await hue(0), 'both');
    await page.locator('[data-image-fit="cover"]').click();
    assert.equal(await hue(0), 'red');
    const pending = page.waitForEvent('download');
    await page.locator('#btnExportHTML').click();
    const chunks = [];
    for await (const chunk of await (await pending).createReadStream()) chunks.push(chunk);
    const html = Buffer.concat(chunks).toString();
    const saved = readHTML(html);
    assert.deepEqual([saved.slides[0].objects[0].fit, saved.slides[0].objects[0].focus], ['cover', 'left']);
    assert.deepEqual([saved.slides[0].objects[1].fit, saved.slides[0].objects[1].focus], [undefined, undefined], JSON.stringify(saved.slides[0].objects[1]));
    assert.deepEqual(validateConfig(saved), []);
    saved.slides[0].objects[1].focus = 'top';
    const issues = validateConfig(saved);
    assert.deepEqual(issues.map(i => [i.level, i.at]), [['warn', 'slides[0].objects[1].focus']], `focus without cover is only a warning: ${JSON.stringify(issues)}`);
    saved.slides[0].objects[0].focus = 'middle';
    assert.ok(validateConfig(saved).some(i => i.level === 'error' && i.at.endsWith('.focus')));
    await page.setContent(html);
    await img(0).waitFor();
    await img(0).evaluate(n => n.complete || new Promise(r => { n.onload = r; }));
    assert.equal(await hue(0), 'red');
    assert.deepEqual(errors, []);
    console.log('Image crop position keeps the chosen side, survives fit changes, undo and offline playback');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
