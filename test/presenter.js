const assert = require('node:assert/strict');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');
const { buildStandaloneHTML } = require('../cli/slidekit');
const { readHTML } = require('../editor/portable');

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ offline: true, reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const note = '仅供主讲 <b>不会被当成 HTML</b>';
    await page.setContent(buildStandaloneHTML({ slides: [
      { type: 'canvas', title: '开场', notes: note, objects: [{ type: 'text', text: '听众看到的内容', anim: 'fade', trigger: 'click' }] },
      { type: 'section', title: '总结', notes: '结束语' },
    ] }));
    assert.equal(await page.getByText(note, { exact: true }).isVisible(), false);
    const opening = page.waitForEvent('popup');
    await page.getByRole('button', { name: '演讲者视图' }).click();
    const view = await opening;
    view.on('pageerror', e => errors.push(e.message));
    await view.getByText(note, { exact: true }).waitFor();
    assert.deepEqual(await view.locator('.page-title').allTextContents(), ['1 · 开场', '2 · 总结']);
    await view.getByRole('button', { name: '下一步' }).click();
    await view.getByText('1 / 2 页 · 动画 1 / 1 组').waitFor();
    assert.equal(await page.locator('.is-active .sk-object-text').isVisible(), true);
    await view.keyboard.press('ArrowRight');
    assert.equal(await page.locator('.is-active .sk-h2').textContent(), '总结');
    await view.getByText('结束语', { exact: true }).waitFor();
    await view.waitForFunction(() => document.querySelector('time').textContent !== '00:00:00');
    await view.getByRole('button', { name: '重置计时' }).click();
    assert.equal(await view.locator('time').textContent(), '00:00:00');
    await page.locator('.sk-dot').first().click();
    await view.getByText(note, { exact: true }).waitFor();
    const closing = view.waitForEvent('close');
    await page.getByRole('button', { name: '编辑工程' }).click();
    await closing;
    await page.getByText('演讲者备注', { exact: true }).click();
    assert.equal(await page.getByLabel('本页备注').inputValue(), note);
    await page.getByLabel('本页备注').fill('新的备注');
    const audience = page.waitForEvent('download');
    await page.locator('.ed-file-menu > summary').click();
    await page.getByRole('button', { name: '导出无备注 HTML' }).click();
    const audienceBytes = [];
    for await (const chunk of await (await audience).createReadStream()) audienceBytes.push(chunk);
    const audienceHTML = Buffer.concat(audienceBytes).toString();
    assert.ok(!audienceHTML.includes('新的备注') && !audienceHTML.includes('结束语'));
    assert.ok(readHTML(audienceHTML).slides.every(slide => !Object.hasOwn(slide, 'notes')));
    assert.equal(await page.getByLabel('本页备注').inputValue(), '新的备注');
    assert.equal(await page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))), true);
    const pending = page.waitForEvent('download');
    await page.locator('#btnExportHTML').click();
    const chunks = [];
    for await (const chunk of await (await pending).createReadStream()) chunks.push(chunk);
    assert.equal(readHTML(Buffer.concat(chunks).toString()).slides[0].notes, '新的备注');
    const cliConfig = { slides: [{ type: 'section', title: 'Public', notes: 'unique-private-note' }] };
    const stripped = execFileSync(process.execPath, [path.resolve(__dirname, '../cli/slidekit.js'), 'build', '-', '--strip-notes', '--stdout'], { input: JSON.stringify(cliConfig), encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
    assert.ok(!stripped.includes('unique-private-note'));
    assert.deepEqual(readHTML(stripped), { slides: [{ type: 'section', title: 'Public' }] });
    assert.deepEqual(errors, []);
    console.log('Offline presenter view, notes, timer and playback synchronization passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
