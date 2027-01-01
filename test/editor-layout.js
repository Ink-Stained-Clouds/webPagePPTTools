const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');
const { launch } = require('./browser');

(async () => {
  const browser = await launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 820 }, reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(pathToFileURL(path.resolve(__dirname, '../editor/editor.html')).href);
    const host = page.locator('#skEditorPreview');
    const slides = page.locator('#thumbs .thumb-item');
    await slides.nth(1).click();
    const before = await host.boundingBox();
    await page.locator('#btnToggleSlides').click();
    assert.ok((await host.boundingBox()).width > before.width + 100);
    assert.equal(await host.locator('.is-active .sk-h2').textContent(), '欢迎使用 SlideKit 编辑器');
    await page.locator('#btnToggleSlides').click();
    const project = { slides: [
      { type: 'cards', title: 'Card', items: [{ title: 'Example', detail: { title: 'Centered article', more: '正文。' } }] },
      { type: 'gallery', title: 'Gallery', items: [{ src: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/N2kAAAAASUVORK5CYII=', cap: 'Pixel' }] },
    ] };
    await page.locator('#importFile').setInputFiles({ name: 'layout.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)) });
    await host.locator('.is-active .sk-card').filter({ hasText: 'Example' }).hover();
    const popup = host.locator('.sk-preview');
    await popup.getByText('Centered article').waitFor();
    async function centered() {
      await page.waitForFunction(() => {
        const host = document.querySelector('#skEditorPreview').getBoundingClientRect();
        const popup = document.querySelector('.sk-preview').getBoundingClientRect();
        return Math.abs(host.left + host.right - popup.left - popup.right) < 4 &&
          Math.abs(host.top + host.bottom - popup.top - popup.bottom) < 4;
      }, null, { timeout: 8000 }).catch(async e => {
        // The popup re-centres after a .5 s size transition; report where it ended up if it didn't.
        console.log('preview position:', JSON.stringify(await page.evaluate(() => {
          const pv = document.querySelector('.sk-preview'), cs = getComputedStyle(pv);
          return { host: document.querySelector('#skEditorPreview').getBoundingClientRect(), popup: pv.getBoundingClientRect(), body: document.body.className, cls: pv.className,
            transform: cs.transform, transition: cs.transitionProperty, target: [cs.getPropertyValue('--pv-target-x'), cs.getPropertyValue('--pv-target-y')], animations: pv.getAnimations().map(a => `${a.transitionProperty || a.animationName}:${a.playState}:${Math.round(a.currentTime)}`) };
        })));
        throw e;
      });
      const [h, p] = await Promise.all([host.boundingBox(), popup.boundingBox()]);
      assert.ok(p.x >= h.x && p.y >= h.y && p.x + p.width <= h.x + h.width && p.y + p.height <= h.y + h.height);
    }
    await centered();
    await page.setViewportSize({ width: 1100, height: 700 });
    await centered();
    await page.keyboard.press('Escape');
    await slides.nth(1).click();
    await host.locator('.is-active .sk-thumb').focus();
    await popup.locator('img').waitFor();
    await centered();
    await page.setViewportSize({ width: 390, height: 760 });
    await page.locator('#btnToggleSlides').click();
    await page.locator('#slidesPane').waitFor();
    await page.locator('#btnToggleProperties').click();
    await page.locator('#propertiesPane').waitFor();
    assert.equal(await page.locator('#slidesPane').isVisible(), false);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.deepEqual(errors, []);
    console.log('Editor panels and centered card/image previews passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
