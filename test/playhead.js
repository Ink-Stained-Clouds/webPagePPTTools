const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');
const { launch } = require('./browser');

(async () => {
  const browser = await launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(pathToFileURL(path.resolve(__dirname, '../editor/editor.html')).href);
    const project = { slides: [{ type: 'canvas', objects: [{ type: 'rect', effects: [
      { anim: 'fade', trigger: 'click', delayMs: 200, durationMs: 800 },
      { anim: 'path', trigger: 'click', durationMs: 1000, pathX: 100, pathControls: [0, -60, 100, -60] },
      { anim: 'fadeOut', trigger: 'click', durationMs: 500 },
    ] }] }, { type: 'section', title: 'Next' }] };
    await page.locator('#importFile').setInputFiles({ name: 'playhead.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)) });
    const rect = page.locator('.is-active .sk-object-rect');
    await rect.waitFor();
    await page.locator('#btnTimeline').click();
    const seeker = page.getByRole('slider', { name: '动画播放头' });
    const ruler = await page.locator('.timeline-ruler').boundingBox();
    const y = ruler.y + ruler.height / 2;
    await page.mouse.move(ruler.x + 72, y);
    await page.mouse.down();
    const opacity = await rect.evaluate(n => +getComputedStyle(n).opacity);
    assert.ok(opacity > 0 && opacity < 1);
    await page.mouse.move(ruler.x + 180, y, { steps: 4 });
    await page.mouse.up();
    const [x, dy] = await rect.evaluate(n => {
      const matrix = new DOMMatrix(getComputedStyle(n).transform);
      return [matrix.m41, matrix.m42];
    });
    assert.ok(x > 0 && x < 100 && dy < -10);
    // Engines round the range value slightly differently (1.49 or 1.50 s).
    assert.match(await seeker.getAttribute('aria-valuetext'), /^1\.(49|50|51) 秒$/);
    await seeker.press('End');
    assert.equal(await rect.isVisible(), false);
    await seeker.press('Home');
    assert.equal(await rect.isVisible(), false, 'delayed entrance starts hidden');
    await page.keyboard.press('Escape');
    assert.equal(await rect.isVisible(), true);
    assert.equal(await page.locator('.timeline-playhead').isVisible(), false);
    assert.equal(await rect.evaluate(n => n.style.transform), '');
    await page.locator('#btnUndo').click();
    assert.equal(await rect.count(), 0, 'scrubbing must not add an undo entry');
    assert.deepEqual(errors, []);
    console.log('Playhead drag, opacity, curved position, keyboard, reset and undo isolation passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
