const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');
const { readHTML } = require('../editor/portable');

(async () => {
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', offline: true });
    const errors = [];
    page.on('pageerror', e => { errors.push(e.message); console.error(e.stack); });
    await page.goto(pathToFileURL(path.resolve(__dirname, '../editor/editor.html')).href);
    const project = { slides: [{ type: 'canvas', objects: [{ type: 'text', text: '第一段\n第二段\n第三段', x: 10, y: 10, w: 60, h: 50, fontSize: 40,
      paragraphs: [{}, { align: 'center' }, { align: 'right' }] }] }] };
    await page.locator('#importFile').setInputFiles({ name: 'p.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)) });
    const box = page.locator('.is-active .sk-object-text');
    await box.dblclick({ position: { x: 20, y: 20 } });
    const editor = page.getByRole('textbox', { name: '画布文字编辑' });
    const lines = editor.locator('.ed-line');
    // Every paragraph shows its own alignment while editing, and lines don't double up.
    assert.deepEqual(await lines.evaluateAll(l => l.map(n => getComputedStyle(n).textAlign)), ['start', 'center', 'right']);
    const heights = await lines.evaluateAll(l => l.map(n => n.getBoundingClientRect().height));
    assert.ok(heights.every(h => Math.abs(h - heights[0]) < 2), 'one visual line per paragraph: ' + heights);
    // Caret into line 2, press Enter, type: the new line takes line 2's alignment; line 3 keeps right.
    await editor.evaluate(input => {
      const t = input.querySelectorAll('.ed-line')[1].querySelector('span').firstChild;
      const r = document.createRange(); r.setStart(t, 3); r.collapse(true);
      const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
      input.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });
    await page.keyboard.press('Enter');
    await page.keyboard.type('新段');
    assert.deepEqual(await lines.evaluateAll(l => l.map(n => [n.textContent.replace('\n', ''), getComputedStyle(n).textAlign])),
      [['第一段', 'start'], ['第二段', 'center'], ['新段', 'center'], ['第三段', 'right']]);
    // Paragraph spacing and shading from the ribbon apply to the caret's paragraph.
    await page.getByRole('tab', { name: '文字', exact: true }).click();
    await page.locator('#ribbonParaSpace').fill('20');
    await page.locator('#ribbonParaSpace').press('Enter');
    await page.locator('#ribbonParaFill').evaluate(n => { n.value = '#334455'; n.dispatchEvent(new Event('change', { bubbles: true })); });
    await page.locator('#ribbonLineHeight').fill('2');
    await page.locator('#ribbonLineHeight').press('Enter');
    const third = lines.nth(2);
    assert.equal(await third.evaluate(n => getComputedStyle(n).backgroundColor), 'rgb(51, 68, 85)');
    assert.ok(await third.evaluate(n => parseFloat(getComputedStyle(n).marginTop)) > 5);
    await editor.press('Control+Enter');

    const paras = box.locator('.sk-para');
    assert.equal(await paras.count(), 4);
    assert.equal(await paras.nth(2).evaluate(n => getComputedStyle(n).backgroundColor), 'rgb(51, 68, 85)');
    // Undo restores the previous paragraphs in one step.
    await page.locator('#btnUndo').click();
    assert.equal(await box.locator('.sk-para').count(), 3);
    await page.locator('#btnRedo').click();
    const pending = page.waitForEvent('download');
    await page.locator('#btnExportHTML').click();
    const chunks = [];
    for await (const c of await (await pending).createReadStream()) chunks.push(c);
    const saved = readHTML(Buffer.concat(chunks).toString()).slides[0].objects[0];
    assert.equal(saved.text, '第一段\n第二段\n新段\n第三段');
    assert.deepEqual(saved.paragraphs, [{}, { align: 'center' }, { align: 'center', spaceBefore: 20, fill: '#334455', lineHeight: 2 }, { align: 'right' }]);
    assert.deepEqual(errors, []);
    console.log('Paragraphs: per-line alignment while editing, Enter carries formats, spacing/line height/shading, undo and export');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
