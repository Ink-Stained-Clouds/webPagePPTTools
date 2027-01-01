/* The editor preview stays still: no fade-ins, no page transitions, no looping decoration and no
   autoplaying clips, until 试播动画 (replay) is pressed. The exported show still animates. */
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { launch } = require('./browser');
const { buildStandaloneHTML } = require('../cli/slidekit');

(async () => {
  const browser = await launch({ channel: 'chrome' });
  try {
    // No reducedMotion here: the point is what happens when motion is allowed.
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(pathToFileURL(path.resolve(__dirname, '../editor/editor.html')).href);
    const project = { transition: 'zoom', slides: [
      { type: 'cover', cn: '封面', en: 'COVER' },
      { type: 'cards', title: '卡片', items: [{ title: '一', text: 'a' }, { title: '二', text: 'b' }] },
      { type: 'canvas', objects: [{ type: 'text', text: '入场', x: 5, y: 5, w: 40, h: 12, anim: 'up', trigger: 'with' }] },
    ] };
    await page.locator('#importFile').setInputFiles({ name: 'm.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)) });
    await page.locator('.is-active .sk-title').waitFor();
    const preview = page.locator('#skEditorPreview');

    // Cover: the decorative orbit and scan lines are paused, the title is fully shown at once.
    const paused = () => preview.evaluate(root => [...root.querySelectorAll('.sk-slide.is-active, .sk-slide.is-active *')]
      .filter(n => getComputedStyle(n).animationName !== 'none').every(n => getComputedStyle(n).animationPlayState === 'paused'));
    assert.equal(await paused(), true, 'looping decoration is paused in the editor');
    assert.equal(await preview.locator('.sk-slide.is-active .sk-title').evaluate(n => getComputedStyle(n.closest('.sk-reveal') || n).opacity), '1');

    // Switching pages: no transition class, and reveal text is at full opacity immediately.
    await page.locator('#thumbs .thumb-item').nth(1).click();
    const slide = preview.locator('.sk-slide.is-active');
    await slide.locator('.sk-h2').waitFor();
    assert.equal(await slide.evaluate(n => [...n.classList].some(c => c.startsWith('sk-t-'))), false, 'no page transition in the editor');
    assert.equal(await slide.locator('.sk-reveal').first().evaluate(n => getComputedStyle(n).opacity), '1', 'no fade-in in the editor');

    // Canvas entrance animations wait for 试播动画.
    await page.locator('#thumbs .thumb-item').nth(2).click();
    const text = preview.locator('.sk-slide.is-active .sk-object-text');
    await text.waitFor();
    assert.equal(await text.evaluate(n => n.getAnimations().filter(a => a.playState === 'running').length), 0);
    await page.getByRole('tab', { name: '动画', exact: true }).click();
    await page.locator('#ribbonReplay').click();
    assert.equal(await preview.evaluate(n => n.classList.contains('sk-previewing')), true, '试播 turns motion on');
    assert.ok(await text.evaluate(n => n.getAnimations().length) > 0, 'the entrance plays during 试播');
    // Leaving the page ends the preview and everything is still again.
    await page.locator('#thumbs .thumb-item').nth(0).click();
    assert.equal(await preview.evaluate(n => n.classList.contains('sk-previewing')), false);
    assert.equal(await paused(), true);

    // The exported show still animates.
    const show = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await show.setContent(buildStandaloneHTML(project));
    await show.locator('.sk-slide.is-active .sk-title').waitFor();
    assert.equal(await show.evaluate(() => [...document.querySelectorAll('.sk-slide.is-active *')]
      .some(n => getComputedStyle(n).animationName !== 'none' && getComputedStyle(n).animationPlayState === 'running')), true, 'the show keeps its motion');
    assert.deepEqual(errors, []);
    console.log('Editor preview stays still until 试播动画; the show still animates');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
