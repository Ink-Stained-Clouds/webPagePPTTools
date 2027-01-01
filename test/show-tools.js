/* WPS-style show tools: zoom and pan, magnifier, black/white screen, jump to page, overview,
   right-click menu, timer, notes as subtitles and the idle cursor. */
const assert = require('node:assert/strict');
const { launch } = require('./browser');
const { buildStandaloneHTML } = require('../cli/slidekit');

(async () => {
  const browser = await launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
    if (process.env.SK_THROTTLE && require('./browser').isChromium()) await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: +process.env.SK_THROTTLE });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const project = { slides: Array.from({ length: 12 }, (_, i) => i === 0
      ? { type: 'canvas', notes: '第一页的备注', objects: [{ type: 'text', text: '第一页', x: 5, y: 5, w: 40, h: 12 }] }
      : { type: 'section', title: `第${i + 1}页` }) };
    await page.setContent(buildStandaloneHTML(project));
    await page.locator('.sk-ink-bar').waitFor();
    const readout = () => page.locator('.sk-page-readout b').textContent();
    const active = () => page.locator('.sk-slide.is-active');
    const transform = () => active().evaluate(n => n.style.transform);

    // Zoom: + zooms the page; 0 resets; Ctrl+wheel zooms around the cursor; the page doesn't turn.
    await page.keyboard.press('=');
    assert.match(await transform(), /scale\(1\.25\)/);
    await page.keyboard.press('0');
    assert.equal(await transform(), '');
    await page.mouse.move(300, 300);
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -100);
    await page.mouse.wheel(0, -100);
    await page.keyboard.up('Control');
    assert.match(await transform(), /scale\(1\.44\)/);
    assert.equal(await readout(), '01', 'zooming does not turn the page');
    // Drag pans and is not a click that turns the page.
    const before = await transform();
    await page.mouse.move(600, 400);
    await page.mouse.down();
    await page.mouse.move(500, 350, { steps: 5 });
    await page.mouse.up();
    assert.notEqual(await transform(), before, 'dragging pans');
    assert.equal(await readout(), '01', 'a pan is not a click');
    await page.keyboard.press('Escape');
    assert.equal(await transform(), '', 'Escape resets zoom');

    // Magnifier follows the pointer.
    await page.keyboard.press('z');
    await page.mouse.move(400, 300);
    assert.equal(await page.locator('.sk-lens').evaluate(n => !n.hidden && n.querySelector('.sk-slide') !== null), true);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.sk-lens').count(), 0);

    // Black and white screens; any key brings the slide back without turning it.
    await page.keyboard.press('b');
    assert.equal(await page.locator('.sk-curtain').getAttribute('data-kind'), 'black');
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.locator('.sk-curtain').isHidden(), true);
    assert.equal(await readout(), '01', 'the key that lifts the curtain does not also advance');
    await page.keyboard.press('w');
    assert.equal(await page.locator('.sk-curtain').getAttribute('data-kind'), 'white');
    await page.keyboard.press('w');
    assert.equal(await page.locator('.sk-curtain').isHidden(), true, 'W again toggles back');

    // Type a page number and Enter.
    await page.keyboard.type('11');
    assert.match(await page.locator('.sk-jump').textContent(), /11/);
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('.sk-page-readout b').textContent === '11');
    await page.keyboard.type('99');
    await page.keyboard.press('Enter');
    assert.equal(await readout(), '11', 'an out-of-range page is ignored');

    // Overview: G shows every page; arrow keys and Enter pick one.
    await page.keyboard.press('g');
    assert.equal(await page.locator('.sk-overview-card').count(), 12);
    assert.equal(await page.locator('.sk-overview-card.is-current .sk-overview-num').textContent(), '11');
    // Record what actually receives the click, in case something covers the card.
    await page.evaluate(() => {
      window.__clicks = [];
      document.querySelector('.sk-deck').addEventListener('slidekit:slide', e => window.__clicks.push('slide→' + e.detail.index));
      document.querySelector('.sk-deck').addEventListener('scroll', () => window.__clicks.push('scroll ' + Math.round(document.querySelector('.sk-deck').scrollTop)), { passive: true });
      for (const type of ['pointerdown', 'pointerup', 'click']) document.addEventListener(type, e => {
        const t = e.target;
        window.__clicks.push(`${type}:${t.tagName}.${(t.className?.baseVal ?? t.className) || ''}${e.defaultPrevented ? ' (prevented)' : ''}`);
      }, true);
    });
    const card3 = page.locator('.sk-overview-card').nth(2);
    await card3.scrollIntoViewIfNeeded();
    const hit = await card3.evaluate(n => { const r = n.getBoundingClientRect(); const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { rect: [r.left, r.top, r.width, r.height].map(Math.round), top: `${top?.tagName}.${(top?.className?.baseVal ?? top?.className) || ''}` }; });
    await card3.click();
    await page.waitForFunction(() => document.querySelector('.sk-page-readout b').textContent === '03', null, { timeout: 5000 }).catch(async e => {
      console.log('overview jump state:', JSON.stringify({ hit, ...(await page.evaluate(() => ({ readout: document.querySelector('.sk-page-readout b').textContent,
        overviewOpen: !!document.querySelector('.sk-overview'), clicks: [...new Set(window.__clicks)].slice(0, 30), gridScroll: document.querySelector('.sk-overview')?.scrollTop }))) }));
      throw e;
    });
    assert.equal(await page.locator('.sk-overview').count(), 0);

    // Right-click menu: page actions and the pen tools.
    await page.mouse.click(640, 400, { button: 'right' });
    const menu = page.locator('.sk-show-menu');
    await menu.waitFor();
    await page.evaluate(() => {
      window.__clicks = [];
      const deck = document.querySelector('.sk-deck');
      deck.addEventListener('slidekit:slide', e => window.__clicks.push('slide→' + e.detail.index));
      deck.addEventListener('scroll', () => window.__clicks.push('scroll ' + Math.round(deck.scrollTop)), { passive: true });
      const orig = deck.scrollTo.bind(deck);
      deck.scrollTo = (...a) => { window.__clicks.push('scrollTo ' + JSON.stringify(a[0])); return orig(...a); };
      window.addEventListener('error', e => window.__clicks.push('error ' + e.message));
    });
    await menu.getByRole('menuitem', { name: /第一页/ }).click();
    await page.waitForFunction(() => document.querySelector('.sk-page-readout b').textContent === '01', null, { timeout: 5000 }).catch(async e => {
      console.log('menu jump state:', JSON.stringify(await page.evaluate(() => ({ readout: document.querySelector('.sk-page-readout b').textContent,
        deckScroll: document.querySelector('.sk-deck').scrollTop, slideTops: [...document.querySelectorAll('.sk-slide')].slice(0, 3).map(s => s.offsetTop),
        active: [...document.querySelectorAll('.sk-slide')].findIndex(s => s.classList.contains('is-active')), events: [...new Set(window.__clicks)].slice(0, 30),
        snap: getComputedStyle(document.querySelector('.sk-deck')).scrollSnapType, behavior: getComputedStyle(document.querySelector('.sk-deck')).scrollBehavior }))));
      throw e;
    });
    await page.mouse.click(640, 400, { button: 'right' });
    await menu.getByRole('menuitemcheckbox', { name: /画笔/ }).click();
    assert.equal(await page.locator('body').getAttribute('data-ink-tool'), 'pen');
    await page.keyboard.press('Escape');
    // Menu keyboard: arrows and Escape.
    await page.mouse.click(640, 400, { button: 'right' });
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Escape');
    assert.equal(await menu.count(), 0);

    // Timer and notes as subtitles.
    await page.keyboard.press('t');
    await page.waitForFunction(() => /^\d\d:\d\d:\d\d {2}· {2}\d\d:\d\d$/.test(document.querySelector('.sk-show-timer').textContent));
    await page.keyboard.press('s');
    assert.equal(await page.locator('.sk-subtitle').textContent(), '第一页的备注');
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(() => document.querySelector('.sk-page-readout b').textContent === '02');
    assert.equal(await page.locator('.sk-subtitle').isHidden(), true, 'pages without notes show no subtitle');

    // The cursor hides after two idle seconds and comes back on movement.
    await page.mouse.move(700, 420);
    await page.waitForFunction(() => document.body.classList.contains('sk-cursor-idle'), null, { timeout: 4000 });
    await page.mouse.move(710, 430);
    assert.equal(await page.locator('body').evaluate(n => n.classList.contains('sk-cursor-idle')), false);

    // Arrow keys still turn pages normally.
    await page.keyboard.press('ArrowLeft');
    await page.waitForFunction(() => document.querySelector('.sk-page-readout b').textContent === '01');
    assert.deepEqual(errors, []);
    console.log('Show tools: zoom, pan, magnifier, black/white screen, jump, overview, menu, timer, subtitles and idle cursor passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
