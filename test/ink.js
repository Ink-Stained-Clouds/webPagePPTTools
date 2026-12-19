/* Pen annotations in the show: pen, highlighter, eraser and laser; per-page ink; drawing in the
   presenter view reaches the audience window; kept ink becomes an 'ink' object in the editor. */
const assert = require('node:assert/strict');
const { launch } = require('./browser');
const { buildStandaloneHTML, validateConfig } = require('../cli/slidekit');

(async () => {
  const browser = await launch({ channel: 'chrome' });
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('dialog', d => d.accept());
    const project = { slides: [
      { type: 'canvas', objects: [{ type: 'text', text: '第一页', x: 5, y: 5, w: 40, h: 12 }] },
      { type: 'cover', cn: '第二页' },
    ] };
    await page.setContent(buildStandaloneHTML(project));
    const bar = page.locator('.sk-ink-bar');
    await bar.waitFor();
    const layer = () => page.locator('.sk-slide.is-active > .sk-ink-layer');
    const strokes = () => layer().locator('svg path').count();
    const readout = () => page.locator('.sk-page-readout b').textContent();

    // Pen: draw a stroke, which must not turn the page.
    await page.keyboard.press('p');
    assert.equal(await bar.getByRole('button', { name: '画笔 (P)' }).getAttribute('aria-pressed'), 'true');
    const box = await layer().boundingBox();
    const draw = async (x1, y1, x2, y2) => {
      await page.mouse.move(box.x + box.width * x1, box.y + box.height * y1);
      await page.mouse.down();
      for (let i = 1; i <= 8; i++) await page.mouse.move(box.x + box.width * (x1 + (x2 - x1) * i / 8), box.y + box.height * (y1 + (y2 - y1) * i / 8));
      await page.mouse.up();
    };
    await draw(.2, .5, .6, .55);
    assert.equal(await strokes(), 1);
    assert.equal(await readout(), '01', 'drawing does not advance');
    const d = await layer().locator('svg path').first().getAttribute('d');
    assert.match(d, /^M[\d.]+,[\d.]+ Q/);

    // Highlighter: wide and translucent.
    await page.keyboard.press('h');
    await draw(.2, .7, .5, .7);
    const hl = layer().locator('svg path').nth(1);
    assert.equal(await hl.getAttribute('opacity'), '.4');
    assert.ok(+await hl.getAttribute('stroke-width') > +await layer().locator('svg path').first().getAttribute('stroke-width') * 3);

    // A colour applies to the pen or highlighter in use; from the eraser it switches to the pen.
    await bar.getByRole('button', { name: '颜色 #4dabf7' }).click();
    assert.equal(await bar.getByRole('button', { name: '荧光笔 (H)' }).getAttribute('aria-pressed'), 'true');
    await page.keyboard.press('e');
    await bar.getByRole('button', { name: '颜色 #4dabf7' }).click();
    assert.equal(await bar.getByRole('button', { name: '画笔 (P)' }).getAttribute('aria-pressed'), 'true');
    await draw(.7, .2, .8, .4);
    assert.equal(await layer().locator('svg path').nth(2).getAttribute('stroke'), '#4dabf7');

    // Eraser removes only the stroke it touches.
    await page.keyboard.press('e');
    await draw(.73, .3, .77, .3); // across the blue line, which passes (75%, 30%)
    assert.equal(await strokes(), 2);

    // Laser: a dot while held, no ink left behind.
    await page.keyboard.press('l');
    await page.mouse.move(box.x + box.width * .5, box.y + box.height * .3);
    await page.mouse.down();
    assert.equal(await page.locator('.sk-slide.is-active .sk-laser').evaluate(n => !n.hidden && n.getBoundingClientRect().width > 0), true);
    await page.mouse.up();
    assert.equal(await strokes(), 2);

    // Escape puts the tools away; then a click turns the page again, and ink is per page.
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('body').getAttribute('data-ink-tool'), 'none');
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(() => document.querySelector('.sk-page-readout b').textContent === '02');
    assert.equal(await strokes(), 0, 'page 2 starts clean');
    await page.keyboard.press('ArrowLeft');
    await page.waitForFunction(() => document.querySelector('.sk-page-readout b').textContent === '01');
    assert.equal(await strokes(), 2, 'page 1 keeps its ink');

    // Presenter view: drawing there shows up in the show window.
    const popupPromise = page.waitForEvent('popup');
    await page.locator('#sk-presenter').click();
    const presenter = await popupPromise;
    const pad = presenter.locator('.ink-stage svg');
    await pad.waitFor();
    const pb = await pad.boundingBox();
    await presenter.mouse.move(pb.x + pb.width * .3, pb.y + pb.height * .3);
    await presenter.mouse.down();
    for (let i = 1; i <= 6; i++) await presenter.mouse.move(pb.x + pb.width * (.3 + i * .05), pb.y + pb.height * .3);
    await presenter.mouse.up();
    await page.waitForFunction(() => document.querySelectorAll('.sk-slide.is-active > .sk-ink-layer svg path').length === 3);
    assert.equal(await presenter.locator('.ink-stage svg path').count(), 3, 'pad shows the show ink too');

    // Keep: opening the editor carries the ink along as an 'ink' object.
    await presenter.close();
    await page.locator('#sk-edit-project').click();
    await page.locator('#btnExportHTML').waitFor();
    const kept = await page.evaluate(() => new Promise(resolve => {
      const a = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click = function () { HTMLAnchorElement.prototype.click = a; fetch(this.href).then(r => r.text()).then(t => resolve(JSON.parse(t))); };
      document.getElementById('btnExportJSON').click();
    }));
    const ink = kept.slides[0].objects.find(o => o.type === 'ink');
    assert.ok(ink, 'ink object added to page 1');
    assert.equal(ink.strokes.length, 3);
    assert.equal(kept.slides[1].objects, undefined, 'page 2 untouched');
    assert.deepEqual(validateConfig(kept).filter(i => i.level === 'error'), []);
    assert.equal(await page.locator('.is-active .sk-object-ink svg path').count(), 3, 'editor renders the kept ink');

    // From the editor's own show window: ink drawn there comes back when the window closes.
    const showPromise = page.waitForEvent('popup');
    await page.locator('#btnPresent').click();
    const show = await showPromise;
    await show.locator('.sk-ink-bar').waitFor();
    await show.keyboard.press('p');
    const sl = await show.locator('.sk-slide.is-active > .sk-ink-layer').boundingBox();
    await show.mouse.move(sl.x + sl.width * .1, sl.y + sl.height * .9);
    await show.mouse.down();
    await show.mouse.move(sl.x + sl.width * .3, sl.y + sl.height * .9, { steps: 5 });
    await show.mouse.up();
    await page.waitForTimeout(700); // the editor samples the show's ink twice a second
    await show.close();
    await page.waitForFunction(() => document.querySelectorAll('.is-active .sk-object-ink').length === 2, null, { timeout: 5000 });
    await page.locator('#btnUndo').click();
    assert.equal(await page.locator('.is-active .sk-object-ink').count(), 1, 'keeping show ink is one undo step');
    // Touch: a finger stroke draws and does not scroll to the next page.
    const phone = await browser.newContext({ viewport: { width: 400, height: 760 }, hasTouch: true, isMobile: require('./browser').engine() !== 'firefox', reducedMotion: 'reduce' });
    const touch = await phone.newPage();
    await touch.setContent(buildStandaloneHTML(project));
    await touch.locator('.sk-ink-bar').waitFor();
    await touch.locator('.sk-ink-bar').getByRole('button', { name: '画笔 (P)' }).tap();
    const tl = await touch.locator('.sk-slide.is-active > .sk-ink-layer').boundingBox();
    const client = touch.context().browser().browserType().name() === 'chromium' ? await phone.newCDPSession(touch) : null;
    if (client) {
      // A real finger drag (Playwright's tap is a single point).
      const pt = (x, y) => [{ x: tl.x + tl.width * x, y: tl.y + tl.height * y }];
      await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(.2, .4) });
      for (let i = 1; i <= 8; i++) await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(.2 + i * .05, .4 - i * .03) });
      await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await touch.waitForTimeout(400);
      assert.equal(await touch.locator('.sk-slide.is-active > .sk-ink-layer svg path').count(), 1, 'finger draws');
      assert.equal(await touch.locator('.sk-page-readout b').textContent(), '01', 'finger stroke does not turn the page');
    }
    await phone.close();

    assert.deepEqual(errors, []);
    console.log('Show annotations: pen, highlighter, eraser, laser, presenter sync and keeping ink passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
