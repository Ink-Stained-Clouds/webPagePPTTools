const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');
const { readHTML } = require('../editor/portable');
const { validateConfig, buildStandaloneHTML } = require('../cli/slidekit');

(async () => {
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', offline: true });
    const errors = [];
    page.on('pageerror', e => { errors.push(e.message); console.error(e.stack); });
    await page.goto(pathToFileURL(path.resolve(__dirname, '../editor/editor.html')).href);
    const project = { slides: [{ type: 'canvas', objects: [{ type: 'text', text: '春眠不觉晓', x: 10, y: 10, w: 60, h: 20, fontSize: 48 }] }] };
    await page.locator('#importFile').setInputFiles({ name: 'p.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)) });
    const box = page.locator('.is-active .sk-object-text');
    const editor = page.getByRole('textbox', { name: '画布文字编辑' });
    // Select characters 2–4 ("不觉") by offset inside the editor.
    const select = (start, end) => editor.evaluate((input, [s, e]) => {
      const walker = document.createTreeWalker(input, NodeFilter.SHOW_TEXT);
      let pos = 0, node, a, b;
      while ((node = walker.nextNode())) {
        if (!a && pos + node.data.length >= s) a = [node, s - pos];
        if (!b && pos + node.data.length >= e) { b = [node, e - pos]; break; }
        pos += node.data.length;
      }
      const range = document.createRange(); range.setStart(...a); range.setEnd(...b);
      const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(range);
      input.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    }, [start, end]);

    await box.dblclick({ position: { x: 20, y: 20 } });
    await page.getByRole('tab', { name: '文字', exact: true }).click();
    assert.match(await page.locator('#ribbonTextScope').textContent(), /选中部分文字/);
    await select(2, 4);
    assert.equal(await page.locator('#ribbonTextScope').textContent(), '仅设置选中的文字');
    // Bold, color and size apply to the selection only; the ribbon keeps the edit open.
    await page.locator('[data-text-style="bold"]').click();
    assert.equal(await page.locator('[data-text-style="bold"]').getAttribute('aria-pressed'), 'true');
    const color = page.locator('#ribbonTextColor');
    await color.evaluate(n => { n.value = '#ff3366'; n.dispatchEvent(new Event('change', { bubbles: true })); });
    await page.locator('#ribbonFontSize').fill('72');
    await page.locator('#ribbonFontSize').press('Enter');
    // Ctrl+I inside the editor italicizes the same selection.
    await editor.focus();
    await select(2, 4);
    await page.keyboard.press('Control+i');
    // Typing right after the styled part inherits its style.
    await select(4, 4);
    await page.keyboard.type('呀');
    await page.keyboard.press('Control+Enter');

    const spans = box.locator('.sk-run');
    assert.deepEqual(await spans.allTextContents(), ['春眠', '不觉呀', '晓']);
    const look = await spans.nth(1).evaluate(n => { const s = getComputedStyle(n); return [s.fontWeight, s.fontStyle, s.color]; });
    assert.deepEqual(look, ['700', 'italic', 'rgb(255, 51, 102)']);
    const sizes = await spans.evaluateAll(list => list.map(n => parseFloat(getComputedStyle(n).fontSize)));
    assert.ok(sizes[1] > sizes[0] * 1.4, 'selected run is larger: ' + sizes);
    assert.equal(await page.getByRole('textbox', { name: '文字', exact: true }).inputValue(), '春眠不觉呀晓');

    // Undo/redo restore the runs.
    await page.locator('#btnUndo').click();
    assert.equal(await box.locator('.sk-run').count(), 0);
    await page.locator('#btnRedo').click();
    assert.equal(await box.locator('.sk-run').count(), 3);

    // Editing the plain text in the side panel keeps the formatting of unchanged parts.
    const side = page.getByRole('textbox', { name: '文字', exact: true });
    await side.fill('春眠不觉呀晓，处处闻啼鸟');
    assert.deepEqual(await box.locator('.sk-run').allTextContents(), ['春眠', '不觉呀', '晓，处处闻啼鸟']);

    // Whole-box bold overrides per-run bold (the run setting is cleared).
    await box.click({ position: { x: 5, y: 5 } });
    await page.locator('[data-text-style="bold"]').click();
    const pending = page.waitForEvent('download');
    await page.locator('#btnExportHTML').click();
    const chunks = [];
    for await (const c of await (await pending).createReadStream()) chunks.push(c);
    const html = Buffer.concat(chunks).toString();
    const saved = readHTML(html);
    assert.deepEqual(validateConfig(saved).filter(i => i.level !== 'warn'), []);
    const obj = saved.slides[0].objects[0];
    assert.equal(obj.bold, true);
    assert.ok(obj.runs.every(r => r.bold == null), 'per-run bold dropped by whole-box bold');
    assert.deepEqual(obj.runs[1], { text: '不觉呀', italic: true, color: '#ff3366', fontSize: 72 });

    // The player renders the same runs, also inside lists.
    await page.setContent(html);
    assert.equal(await page.locator('.is-active .sk-run').nth(1).evaluate(n => getComputedStyle(n).color), 'rgb(255, 51, 102)');
    await page.setContent(buildStandaloneHTML({ slides: [{ type: 'canvas', objects: [{ type: 'text', listStyle: 'bullet', text: '一行\n二行', x: 5, y: 5, w: 50, h: 30,
      runs: [{ text: '一' }, { text: '行\n二', underline: true }, { text: '行' }] }] }] }));
    const items = page.locator('.is-active .sk-text-list li');
    await items.first().waitFor();
    assert.deepEqual(await items.allTextContents(), ['一行', '二行']);
    assert.equal(await items.nth(0).locator('.sk-run').nth(1).evaluate(n => getComputedStyle(n).textDecorationLine), 'underline');
    assert.equal(await items.nth(1).locator('.sk-run').nth(1).evaluate(n => getComputedStyle(n).textDecorationLine), 'none');
    assert.deepEqual(errors, []);
    console.log('Rich text: per-selection bold/italic/color/size, typing inherits style, undo, panel edits keep runs, export and lists');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
