const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');
const { readHTML } = require('../editor/portable');
const { validateConfig } = require('../cli/slidekit');

(async () => {
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', offline: true });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(pathToFileURL(path.resolve(__dirname, '../editor/editor.html')).href);
    await page.getByRole('button', { name: '文本框', exact: true }).click();
    await page.getByRole('tab', { name: '文字', exact: true }).click();
    const tools = page.getByRole('tabpanel', { name: '文字' });
    const button = name => tools.getByRole('button', { name, exact: true });
    const font = tools.getByRole('spinbutton', { name: '文字字号' });
    const text = page.locator('.is-active .sk-object-text');
    const formatting = () => text.evaluate(n => [n.style.fontSize, n.style.fontWeight, n.style.fontStyle, n.style.textDecoration, n.style.textAlign]);
    assert.equal(await font.inputValue(), '36');
    await font.fill('181');
    await font.press('Enter');
    assert.equal(await font.inputValue(), '36');
    await font.fill('42');
    await font.press('Enter');
    for (const name of ['粗体', '斜体', '下划线', '居中']) {
      await button(name).click();
      assert.equal(await button(name).getAttribute('aria-pressed'), 'true');
    }
    assert.deepEqual(await formatting(), ['4.2cqw', '700', 'italic', 'underline', 'center']);
    await page.locator('#btnUndo').click();
    assert.equal((await formatting()).at(-1), '');
    await page.locator('#btnRedo').click();
    assert.equal((await formatting()).at(-1), 'center');
    await text.click();
    await page.getByLabel('字号（设计像素）').fill('44');
    assert.equal(await font.inputValue(), '44');
    await page.getByRole('button', { name: '锁定选中对象' }).click();
    assert.equal(await button('粗体').isDisabled(), true);
    assert.equal(await font.isDisabled(), true);
    const pending = page.waitForEvent('download');
    await page.locator('#btnExportHTML').click();
    const chunks = [];
    for await (const chunk of await (await pending).createReadStream()) chunks.push(chunk);
    const html = Buffer.concat(chunks).toString();
    const project = readHTML(html);
    assert.deepEqual(validateConfig(project), []);
    const obj = project.slides[0].objects[0];
    assert.deepEqual([obj.fontSize, obj.bold, obj.italic, obj.underline, obj.align], [44, true, true, true, 'center']);
    await page.setContent(html);
    await text.waitFor();
    assert.deepEqual(await formatting(), ['4.4cqw', '700', 'italic', 'underline', 'center']);
    assert.deepEqual(errors, []);
    console.log('Text ribbon, validation, lock state, undo and offline export passed');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
