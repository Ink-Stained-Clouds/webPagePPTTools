/* A project with a big embedded video stays fast to edit and undo, exports the original data,
   and survives as a local draft (IndexedDB) even though it is far over localStorage's limit. */
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { launch } = require('./browser');
const { readHTML } = require('../editor/portable');

(async () => {
  const browser = await launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(pathToFileURL(path.resolve(__dirname, '../editor/editor.html')).href);
    const bytes = Buffer.alloc(24 * 1024 * 1024, 7); // 24 MB "video" → 32 MB of base64 text
    const video = 'data:video/mp4;base64,' + bytes.toString('base64');
    const project = { slides: [{ type: 'canvas', objects: [
      { type: 'text', text: '标题', x: 5, y: 5, w: 40, h: 12 },
      { type: 'media', kind: 'video', src: video, x: 50, y: 20, w: 40, h: 40 },
    ] }, { type: 'section', title: '第二页' }] };
    await page.locator('#importFile').setInputFiles({ name: 'big.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)) });
    await page.locator('.is-active .sk-object-text').waitFor();
    assert.match(await page.locator('.is-active video').getAttribute('src'), /^blob:/, 'preview plays from a blob URL');

    // Typing ten characters and undoing must not copy the video each time.
    const text = page.locator('.is-active .sk-object-text');
    await text.dblclick({ position: { x: 10, y: 10 } });
    const input = page.getByRole('textbox', { name: '画布文字编辑' });
    await input.press('End');
    const typed = Date.now();
    for (const ch of '一二三四五六七八九十') await page.keyboard.insertText(ch);
    await input.press('Control+Enter');
    const typeMs = Date.now() - typed;
    const undone = Date.now();
    await page.locator('#btnUndo').click();
    await page.waitForFunction(() => document.querySelector('.is-active .sk-object-text')?.textContent === '标题');
    const undoMs = Date.now() - undone;
    console.log(`type 10 chars: ${typeMs} ms, undo: ${undoMs} ms`);
    assert.ok(undoMs < 1000, `undo took ${undoMs} ms`);
    await page.locator('#btnRedo').click();

    // Export writes the original data URL back.
    const pending = page.waitForEvent('download');
    await page.locator('.ed-file-menu summary').click();
    await page.locator('#btnExportJSON').click();
    const file = await (await pending).path();
    const exported = JSON.parse(require('node:fs').readFileSync(file, 'utf8'));
    assert.equal(exported.slides[0].objects[1].src, video, 'JSON export restores the embedded video');
    assert.equal(exported.slides[0].objects[0].text, '标题一二三四五六七八九十');
    const pendingHTML = page.waitForEvent('download');
    const exportStart = Date.now();
    await page.locator('#btnExportHTML').click();
    const download = await pendingHTML;
    console.log(`HTML export with a 24 MB video: ${Date.now() - exportStart} ms`);
    const html = require('node:fs').readFileSync(await download.path(), 'utf8');
    assert.equal(readHTML(html).slides[0].objects[1].src, video, 'HTML export restores the embedded video');

    // Edit again, then check the draft (far over localStorage's limit) restores after reload.
    await text.dblclick({ position: { x: 10, y: 10 } });
    await input.press('End');
    await page.keyboard.insertText('！');
    await input.press('Control+Enter');
    await page.waitForFunction(() => document.querySelector('#draftMessage').textContent.includes('草稿已保存'), null, { timeout: 30000 }).catch(async e => { console.log('draftMessage:', await page.locator('#draftMessage').textContent()); throw e; });
    await page.reload();
    await page.locator('#btnRestoreDraft').waitFor({ state: 'visible', timeout: 30000 });
    await page.locator('#btnRestoreDraft').click();
    await page.locator('.is-active .sk-object-text').waitFor();
    assert.equal(await page.locator('.is-active .sk-object-text').textContent(), '标题一二三四五六七八九十！');
    const src = await page.locator('.is-active video').getAttribute('src');
    assert.match(src, /^blob:/);
    const size = await page.evaluate(async url => (await (await fetch(url)).blob()).size, src);
    assert.equal(size, bytes.length, 'restored draft keeps the whole video');
    assert.deepEqual(errors, []);
    console.log('Large embedded media: fast edits, faithful export and IndexedDB drafts passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
