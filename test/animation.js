const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');
const { validateConfig, buildStandaloneHTML } = require('../cli/slidekit');

const config = { slides: [
  { type: 'cards', items: [
    { title: 'A', trigger: 'click', durationMs: 80 },
    { title: 'B', trigger: 'with', durationMs: 100 },
    { title: 'C', trigger: 'after', delayMs: 80 },
    { title: 'D', trigger: 'click', delayMs: 300 },
  ] },
  { type: 'section', title: 'Next', transition: 'wipe', transitionMs: 900 },
] };
const root = path.resolve(__dirname, '..');

(async () => {
  assert.deepEqual(validateConfig(config), []);
  assert.ok(validateConfig({ slides: [{ type: 'quote', paragraphs: [{ text: 'Test', delayMs: -1 }] }] }).some(i => i.level === 'error'));
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' });
  try {
    let page = await browser.newPage();
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    await page.clock.install();
    await page.setContent(buildStandaloneHTML(config));
    const pending = () => page.locator('.sk-slide.is-active .sk-entrance-pending').count();
    const waitPending = n => page.waitForFunction(n => document.querySelectorAll('.sk-slide.is-active .sk-entrance-pending').length === n, n);
    await waitPending(4);
    await page.clock.pauseAt(new Date(Date.now() + 1000));
    await page.keyboard.press('ArrowRight');
    await page.clock.runFor(50);
    assert.equal(await pending(), 2);
    await page.clock.resume();
    await waitPending(1);
    await page.keyboard.press('ArrowLeft');
    await waitPending(4);
    await page.keyboard.press('ArrowRight');
    await waitPending(1);
    await page.keyboard.press('ArrowRight');
    await waitPending(0);
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(() => document.querySelector('.is-active .sk-h2')?.textContent === 'Next');
    assert.equal(await page.locator('.is-active.sk-t-wipe').evaluate(node => getComputedStyle(node).animationDuration), '0.9s');
    await page.keyboard.press('ArrowLeft');
    await page.waitForFunction(() => document.querySelector('.is-active .sk-card'));
    assert.equal(await pending(), 0, 'previous slide is shown fully built');

    await page.close();
    page = await browser.newPage({ reducedMotion: 'reduce' });
    page.on('pageerror', err => errors.push(err.message));
    await page.setContent(buildStandaloneHTML(config));
    await waitPending(4);
    await page.keyboard.press('ArrowRight');
    assert.equal(await pending(), 1, 'reduced motion skips timing, not click groups');

    await page.goto(pathToFileURL(path.join(root, 'editor', 'editor.html')).href);
    await page.locator('#thumbs .thumb-item').nth(1).click();
    const first = page.locator('.item-editor').first();
    await first.getByText('入场动画与计时', { exact: true }).click();
    await first.getByLabel('开始方式').selectOption('click');
    await page.getByRole('button', { name: '试播本页动画' }).click();
    await waitPending(1);
    await page.getByRole('button', { name: '下一步', exact: true }).click();
    await waitPending(0);
    assert.deepEqual(errors, []);
    console.log('Animation and editor tests passed');
  } finally {
    await browser.close();
  }
})().catch(err => { console.error(err); process.exitCode = 1; });
