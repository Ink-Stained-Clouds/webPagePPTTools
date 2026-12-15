const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');
const { launch } = require('./browser');
const { buildStandaloneHTML } = require('../cli/slidekit');
const { readHTML } = require('../editor/portable');

const project = {
  brand: '测试 </script> <完整工程>', theme: 'light',
  masters: [{ id: 'm', name: '底层', objects: [{ type: 'text', text: '母版' }] }],
  slides: [{ type: 'canvas', masterId: 'm', transition: 'zoom', objects: [
    { type: 'text', text: '原文 </script>', x: 20, group: 'g', anim: 'zoom', trigger: 'click' },
    { type: 'rect', x: 55, group: 'g' },
  ] }, { type: 'section', title: '下一页' }],
};

async function download(page, target) {
  const file = page.waitForEvent('download');
  await page.locator('#btnExportHTML').click();
  await (await file).saveAs(target);
}

(async () => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'slidekit-portable-'));
  const browser = await launch({ channel: 'chrome' });
  try {
    const context = await browser.newContext({ offline: true, reducedMotion: 'reduce', viewport: { width: 1500, height: 900 } });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const target = path.join(temp, 'project.html');
    const output = path.join(temp, 'saved.html');
    const engineHTML = buildStandaloneHTML(project);
    assert.deepEqual(readHTML(engineHTML), project);
    await fs.writeFile(target, engineHTML);
    await page.goto(pathToFileURL(target).href);
    await page.locator('.is-active .sk-object-inherit').waitFor();
    assert.equal(await page.locator('.is-active .sk-entrance-pending').count(), 1);
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.locator('.is-active .sk-entrance-pending').count(), 0);
    await page.locator('#sk-edit-project').click();
    await page.locator('#thumbs .thumb-item').first().waitFor();
    await page.locator('.global-panel > summary').click();
    const brand = page.getByLabel('演示名称');
    for (let i = 1; i <= 40; i++) {
      await brand.fill('版本 ' + i);
      await brand.blur();
    }
    for (let i = 0; i < 35; i++) await page.locator('#btnUndo').click();
    assert.equal(await brand.inputValue(), '版本 5');
    await page.locator('#btnRedo').click();
    assert.equal(await brand.inputValue(), '版本 6');
    await download(page, output);
    const saved = readHTML(await fs.readFile(output, 'utf8'));
    assert.deepEqual(saved, { ...project, brand: '版本 6' });
    await page.goto(pathToFileURL(output).href);
    await page.locator('.is-active .sk-object-inherit').waitFor();
    assert.equal(await page.title(), '版本 6');
    await page.locator('#sk-edit-project').click();
    await brand.waitFor({ state: 'attached' });
    assert.equal(await brand.inputValue(), '版本 6');
    await page.goto(pathToFileURL(path.resolve(__dirname, '../editor/editor.html')).href);
    await page.locator('#importFile').setInputFiles(output);
    await page.waitForFunction(() => document.querySelector('[aria-label="演示名称"]').value === '版本 6');
    await download(page, path.join(temp, 'from-editor.html'));
    assert.deepEqual(readHTML(await fs.readFile(path.join(temp, 'from-editor.html'), 'utf8')), saved);
    assert.deepEqual(errors, []);
    console.log('Portable HTML: offline play/edit/save/reopen, editor import/export, and 35 undo steps passed');
  } finally {
    await browser.close();
    await fs.rm(temp, { recursive: true, force: true });
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
