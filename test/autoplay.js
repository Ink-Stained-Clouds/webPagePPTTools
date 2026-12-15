const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');
const { launch } = require('./browser');
const { validateConfig, buildStandaloneHTML } = require('../cli/slidekit');
const { readHTML } = require('../editor/portable');

(async () => {
  const browser = await launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const project = { autoplay: { slideDelayMs: 900, stepDelayMs: 200, loop: true }, slides: [
      { type: 'canvas', advanceMs: 500, objects: [{ type: 'rect', effects: [
        { anim: 'fade', trigger: 'click', durationMs: 400 },
        { anim: 'pulse', trigger: 'click', durationMs: 300 },
      ] }] }, { type: 'section', title: 'Second' },
    ] };
    assert.deepEqual(validateConfig(project), []);
    assert.equal(validateConfig({ ...project, autoplay: { slideDelayMs: 1, loop: 'yes' } }).filter(i => i.level === 'error').length, 2);
    assert.deepEqual(readHTML(buildStandaloneHTML(project)), project);
    await page.clock.install();
    await page.clock.pauseAt(new Date(Date.now() + 1000));
    await page.setContent(buildStandaloneHTML(project));
    const run = ms => page.clock.runFor(ms);
    const first = () => page.locator('.is-active.sk-canvas-slide').count();
    const pending = () => page.locator('.is-active .sk-entrance-pending').count();
    const toggle = () => page.evaluate(() => [...document.querySelectorAll('.sk-tool-btn')].find(n => n.textContent.includes('自动放映')).click());
    await run(50);
    assert.equal(await pending(), 1);
    await toggle();
    await run(2500);
    assert.equal(await pending(), 1);
    await toggle();
    await run(201);
    assert.equal(await pending(), 0);
    await run(1000);
    assert.equal(await first(), 1, 'both groups and slide dwell must be counted');
    await run(400);
    assert.equal(await first(), 0);
    await run(900);
    assert.equal(await first(), 1);
    assert.equal(await pending(), 1, 'loop resets the first slide animations');

    const stopped = await browser.newPage({ reducedMotion: 'reduce' });
    stopped.on('pageerror', e => errors.push(e.message));
    await stopped.setContent(buildStandaloneHTML({ autoplay: { slideDelayMs: 100 }, slides: [{ type: 'section', title: 'Only page' }] }));
    await stopped.getByRole('button', { name: '继续自动放映' }).waitFor();
    assert.equal(await stopped.locator('.is-active .sk-h2').textContent(), 'Only page');

    const editor = await browser.newPage();
    editor.on('pageerror', e => errors.push(e.message));
    await editor.goto(pathToFileURL(path.resolve(__dirname, '../editor/editor.html')).href);
    await editor.locator('.global-panel summary').first().click();
    await editor.getByText('自动放映', { exact: true }).click();
    await editor.getByLabel('启用自动放映').check();
    await editor.getByLabel('循环放映').check();
    await editor.getByLabel('默认每页停留（毫秒）').fill('2000');
    await editor.getByLabel('自动换页停留（毫秒）').fill('1200');
    const pendingFile = editor.waitForEvent('download');
    await editor.locator('#btnExportHTML').click();
    const chunks = [];
    for await (const chunk of await (await pendingFile).createReadStream()) chunks.push(chunk);
    const saved = readHTML(Buffer.concat(chunks).toString('utf8'));
    assert.deepEqual(saved.autoplay, { loop: true, slideDelayMs: 2000 });
    assert.equal(saved.slides[0].advanceMs, 1200);
    assert.deepEqual(errors, []);
    console.log('Autoplay ordering, pause/resume, loop, final stop, editor and offline export passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
