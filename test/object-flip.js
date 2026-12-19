const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');
const { launch } = require('./browser');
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
      { type: 'rect', x: 10, y: 10, w: 20, h: 20, rotation: 30, opacity: 60 },
      { type: 'text', text: '不镜像', x: 40, y: 10, w: 30, h: 20 },
      { type: 'ellipse', x: 10, y: 50, w: 20, h: 20, locked: true },
    ] }] };
    await page.locator('#importFile').setInputFiles({ name: 'flip.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)) });
    const node = i => page.locator(`.is-active .sk-canvas [data-object="${i}"]`);
    // Chrome shortens a uniform scale ("-1 -1") to one value; expand it for comparison.
    // The flip mirrors the content element, leaving the box (and its handles) unmirrored.
    const style = i => node(i).evaluate(n => {
      const s = getComputedStyle(n);
      const raw = getComputedStyle(n.firstElementChild).scale;
      const scale = /^-?[\d.]+$/.test(raw) ? `${raw} ${raw}` : raw;
      return [scale, s.rotate, s.filter];
    });
    await page.getByRole('tab', { name: '排列', exact: true }).click();
    const flipH = page.locator('[data-flip="x"]');
    const flipV = page.locator('[data-flip="y"]');
    await node(1).click();
    assert.equal(await flipH.isDisabled(), true, 'text alone cannot flip');
    await node(0).click({ modifiers: ['Shift'] });
    await flipH.click();
    assert.deepEqual(await style(0), ['-1 1', '30deg', 'opacity(0.6)'], 'flip keeps rotation and opacity');
    assert.equal(await node(1).evaluate(n => n.classList.contains('sk-object-flipped')), false, 'text in a mixed selection is skipped');
    await flipV.click();
    assert.equal((await style(0))[0], '-1 -1');
    await flipH.click();
    assert.equal((await style(0))[0], '1 -1');
    await page.locator('#btnUndo').click();
    assert.equal((await style(0))[0], '-1 -1');
    await page.locator('#btnRedo').click();
    // Flipped objects still resize from the handle without losing the flip.
    await node(0).click();
    const handle = node(0).locator('.object-resize');
    const widthBefore = await node(0).evaluate(n => parseFloat(n.style.width));
    // Compare in local axes: the handle must sit at the box's own bottom-right corner, unaffected by the flip.
    assert.deepEqual(await handle.evaluate(h => [h.offsetLeft + h.offsetWidth === h.parentElement.clientWidth, h.offsetTop + h.offsetHeight === h.parentElement.clientHeight, getComputedStyle(h).scale]), [true, true, 'none']);
    const box = await handle.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + 40, box.y + 30, { steps: 4 });
    await page.mouse.up();
    assert.equal((await style(0))[0], '1 -1');
    assert.ok(await node(0).evaluate(n => parseFloat(n.style.width)) > widthBefore, 'dragging the handle outward still grows a flipped object');
    // Template pages fold the object list into 「页面对象」; canvas pages show it directly.
    const folded = page.locator('summary').getByText('页面对象', { exact: true });
    if (await folded.count()) await folded.click();
    await page.getByLabel('对象', { exact: true }).selectOption('2');
    assert.equal(await flipH.isDisabled(), true, 'locked objects cannot flip');
    const pending = page.waitForEvent('download');
    await page.locator('#btnExportHTML').click();
    const chunks = [];
    for await (const chunk of await (await pending).createReadStream()) chunks.push(chunk);
    const html = Buffer.concat(chunks).toString();
    const saved = readHTML(html);
    const [rect, text] = saved.slides[0].objects;
    assert.deepEqual([rect.flipX, rect.flipY, text.flipX], [undefined, true, undefined]);
    assert.deepEqual(validateConfig(saved), []);
    text.flipX = true;
    assert.equal(validateConfig(saved)[0].level, 'warn');
    rect.flipY = 'yes';
    assert.ok(validateConfig(saved).some(issue => issue.at.endsWith('.flipY') && issue.level === 'error'));
    await page.setContent(html);
    await node(0).waitFor();
    assert.equal((await style(0))[0], '1 -1');
    assert.deepEqual(errors, []);
    console.log('Flip mirrors shapes, skips text, composes with rotation and opacity, undoes and round-trips');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
