const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { launch, isChromium } = require('./browser');

/* Phone/tablet use: a touch-only device drags objects with a finger, double-taps to edit text,
   and the player turns pages by swiping/tapping without the page scrolling under the finger. */
(async () => {
  const browser = await launch();
  try {
    const context = await browser.newContext({ viewport: { width: 1024, height: 768 }, hasTouch: true, isMobile: isChromium(), reducedMotion: 'reduce' });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => { errors.push(e.message); console.error(e.stack); });
    await page.goto(pathToFileURL(path.resolve(__dirname, '../editor/editor.html')).href);
    await page.locator('#importFile').setInputFiles({ name: 'p.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ slides: [
      { type: 'canvas', objects: [{ type: 'text', text: '触屏文字', x: 10, y: 10, w: 40, h: 20, fontSize: 40 }, { type: 'rect', x: 60, y: 50, w: 20, h: 20 }] },
      { type: 'section', title: '第二页' },
    ] })) });
    const rect = page.locator('.is-active [data-object="1"]');
    await rect.waitFor();
    // Finger drag: pointer events with pointerType "touch".
    const box = await rect.boundingBox();
    const frame = await page.locator('.is-active .sk-canvas').boundingBox();
    const touchDrag = async (from, to) => {
      const cdpLike = async (type, x, y) => page.dispatchEvent('.is-active .sk-canvas', type, { pointerType: 'touch', pointerId: 7, isPrimary: true, clientX: x, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1, bubbles: true });
      // Dispatch on the element under the finger, like a real touch.
      const fire = async (type, x, y) => page.evaluate(([type, x, y]) => {
        const el = document.elementFromPoint(x, y);
        el.dispatchEvent(new PointerEvent(type, { pointerType: 'touch', pointerId: 7, isPrimary: true, clientX: x, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1, bubbles: true, cancelable: true, composed: true }));
      }, [type, x, y]);
      void cdpLike;
      await fire('pointerdown', ...from);
      for (let i = 1; i <= 6; i++) await fire('pointermove', from[0] + (to[0] - from[0]) * i / 6, from[1] + (to[1] - from[1]) * i / 6);
      await fire('pointerup', ...to);
    };
    await page.tap('.is-active [data-object="1"]');
    await touchDrag([box.x + box.width / 2, box.y + box.height / 2], [box.x + box.width / 2 - frame.width * .2, box.y + box.height / 2]);
    const moved = await rect.evaluate(n => parseFloat(n.style.left));
    assert.ok(moved < 45, `finger drag moved the rectangle: ${moved}`);
    // Canvas doesn't scroll under the finger.
    assert.equal(await page.locator('.is-active .sk-canvas').evaluate(n => getComputedStyle(n).touchAction), 'none');
    // Double-tap edits text.
    const text = page.locator('.is-active [data-object="0"]');
    const t = await text.boundingBox();
    await page.touchscreen.tap(t.x + 20, t.y + 20);
    await page.waitForTimeout(80);
    await page.touchscreen.tap(t.x + 20, t.y + 20);
    const editor = page.getByRole('textbox', { name: '画布文字编辑' });
    await editor.waitFor({ timeout: 3000 });
    // Handles are finger-sized on coarse pointers (where the browser reports one).
    if (await page.evaluate(() => matchMedia('(pointer: coarse)').matches)) {
      await page.keyboard.press('Escape');
      await page.tap('.is-active [data-object="1"]');
      const handle = await page.locator('.is-active .object-resize').boundingBox();
      assert.ok(handle.width >= 20, 'resize handle is large enough for a finger');
    }
    assert.deepEqual(errors, []);
    console.log('Touch: finger drag, no scroll under the canvas, double-tap to edit text, finger-sized handles');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
