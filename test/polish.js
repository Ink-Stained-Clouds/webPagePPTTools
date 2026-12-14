const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');
const { readHTML } = require('../editor/portable');
const { validateConfig } = require('../cli/slidekit');

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP4z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==';

(async () => {
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', offline: true });
    const errors = [];
    page.on('pageerror', e => { errors.push(e.message); console.error(e.stack); });
    page.on('dialog', d => d.accept());
    await page.goto(pathToFileURL(path.resolve(__dirname, '../editor/editor.html')).href);
    const project = { footer: { pageNumber: true, numberFormat: 'cn', numberPosition: 'tr', numberStyle: 'badge' }, slides: [{ type: 'canvas', objects: [
      { type: 'rect', id: 'box', x: 70, y: 60, w: 20, h: 20 },
      { type: 'line', x: 10, y: 10, w: 20, h: 1, direction: 'h', arrowEnd: true },
      { type: 'table', x: 5, y: 30, w: 30, h: 20, rows: [['项目', '值'], ['甲', '1']] },
      { type: 'chart', x: 40, y: 5, w: 25, h: 25, labels: ['一', '二'], series: [{ name: 'A', values: [1, 2] }] },
      { type: 'diagram', layout: 'process', x: 5, y: 60, w: 50, h: 20, text: '甲\n乙\n丙' },
      { type: 'image', src: PNG, x: 40, y: 35, w: 20, h: 20, crop: { l: 20, r: 20 } },
      { type: 'text', text: '左对齐\n居中这一行', x: 60, y: 30, w: 35, h: 20, fontSize: 30 },
      { type: 'rect', x: 85, y: 5, w: 10, h: 10, gradient: { from: '#ff0000', to: '#0000ff', type: 'radial' } },
      { type: 'scene3d', x: 2, y: 84, w: 15, h: 15, nodes: [{ kind: 'sphere' }] },
    ] }, { type: 'section', title: '第二页' }] };
    await page.locator('#importFile').setInputFiles({ name: 'p.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)) });
    const obj = i => page.locator(`.is-active .sk-canvas [data-object="${i}"]`);
    const frame = await page.locator('.is-active .sk-canvas').boundingBox();
    const at = (x, y) => [frame.x + frame.width * x / 100, frame.y + frame.height * y / 100];
    const drag = async (from, to) => { await page.mouse.move(...from); await page.mouse.down(); await page.mouse.move(...to, { steps: 6 }); await page.mouse.up(); };

    // 1. Line end handles: drag the end onto the rectangle to connect it.
    await obj(1).click({ force: true, position: { x: 30, y: 2 } }).catch(() => {});
    await page.locator('.canvas-layers > summary').click();
    await page.locator('.layer-row').filter({ hasText: '线条' }).click();
    assert.equal(await page.locator('.is-active .line-end').count(), 2);
    await drag(at(30, 10.5), at(80, 70));
    // Drag the start to a free point.
    await page.locator('.layer-row').filter({ hasText: '线条' }).click();
    await page.keyboard.down('Alt');
    await drag(at(10, 10.5), at(90, 95));
    await page.keyboard.up('Alt');

    // 2. Table and chart: edit cells in place.
    await obj(2).dblclick();
    const cell = page.getByRole('textbox', { name: '第 2 行第 2 列' });
    await cell.fill('99');
    await page.getByRole('button', { name: '＋行' }).click();
    await page.getByRole('textbox', { name: '第 3 行第 1 列' }).fill('乙');
    await page.getByRole('button', { name: '完成' }).click();
    assert.match(await obj(2).textContent(), /99/);
    await obj(3).dblclick();
    await page.getByRole('textbox', { name: '系列 1 · 分类 2 数值' }).fill('7');
    await page.getByRole('button', { name: '＋分类' }).click();
    await page.getByRole('textbox', { name: '分类 3', exact: true }).fill('三');
    await page.keyboard.press('Control+Enter');

    // 3. Diagram: select, then drag one node.
    await obj(4).click({ position: { x: 4, y: 4 } });
    const node1 = obj(4).locator('.sk-dg-node[data-node="1"]');
    const n = await node1.boundingBox();
    await drag([n.x + n.width / 2, n.y + n.height / 2], [n.x + n.width / 2, n.y + n.height / 2 + 40]);
    assert.ok((await node1.boundingBox()).y > n.y + 30, 'node moved down');

    // 4. Crop: drag inside the image to move the picture within the window.
    await obj(5).click();
    await page.getByRole('tab', { name: '图片', exact: true }).click();
    await page.locator('#ribbonImageCrop').click();
    const im = await obj(5).boundingBox();
    await drag([im.x + im.width / 2, im.y + im.height / 2], [im.x + im.width / 2 + 30, im.y + im.height / 2]);
    await page.keyboard.press('Escape');

    // 5. Paragraph alignment while editing: put the caret on line 2 and center it.
    await obj(6).dblclick({ position: { x: 10, y: 10 } });
    const editor = page.getByRole('textbox', { name: '画布文字编辑' });
    await editor.evaluate(input => {
      const node = [...input.querySelectorAll('span')].at(-1).firstChild;
      const range = document.createRange(); range.setStart(node, node.data.length - 2); range.collapse(true);
      const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(range);
      input.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });
    await page.getByRole('tab', { name: '文字', exact: true }).click();
    await page.locator('[data-text-align="center"]').click();
    await editor.press('Control+Enter');
    const paras = obj(6).locator('.sk-para');
    assert.deepEqual(await paras.evaluateAll(list => list.map(p => getComputedStyle(p).textAlign)), ['start', 'center']);

    // 6. Character format brush: copy bold red from one selection, paint another.
    await obj(6).dblclick({ position: { x: 10, y: 10 } });
    const pick = (s, e) => editor.evaluate((input, [s, e]) => {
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
    }, [s, e]);
    await pick(0, 1);
    await page.locator('[data-text-style="bold"]').click();
    await page.locator('#ribbonTextColor').evaluate(n => { n.value = '#ff0000'; n.dispatchEvent(new Event('change', { bubbles: true })); });
    await editor.focus();
    await pick(0, 1);
    await page.locator('#ribbonTextBrush').click();
    assert.match(await page.locator('#ribbonTextBrushHint').textContent(), /已复制文字格式/);
    await editor.focus();
    await pick(4, 6);
    await editor.press('Control+Enter');
    const red = await obj(6).locator('.sk-run').evaluateAll(list => list.filter(s => getComputedStyle(s).color === 'rgb(255, 0, 0)').map(s => s.textContent));
    assert.deepEqual(red, ['左', '居中']);

    // 7. Radial gradient and page number options render.
    assert.match(await obj(7).locator('.sk-object-shape').evaluate(n => getComputedStyle(n).backgroundImage), /radial-gradient/);
    const num = page.locator('.is-active .sk-footer-num');
    assert.equal(await num.textContent(), '第 1 页');
    assert.equal(await num.getAttribute('data-pos'), 'tr');
    assert.equal(await num.evaluate(n => n.classList.contains('sk-footer-badge')), true);

    // 8. Slide sorter shows a still of the 3D scene.
    await page.getByRole('tab', { name: '视图', exact: true }).click();
    await page.locator('#ribbonSorter').click();
    await page.waitForFunction(() => document.querySelector('.sorter-card .sk-object-scene3d img[src^="data:image/png"]'), null, { timeout: 15000 });
    await page.locator('#ribbonSorter').click();

    const pending = page.waitForEvent('download');
    await page.locator('#btnExportHTML').click();
    const chunks = [];
    for await (const c of await (await pending).createReadStream()) chunks.push(c);
    const saved = readHTML(Buffer.concat(chunks).toString());
    assert.deepEqual(validateConfig(saved).filter(i => i.level !== 'warn'), []);
    const o = saved.slides[0].objects;
    assert.equal(o[1].toId, 'box');
    assert.deepEqual(o[1].start.map(Math.round), [90, 95]);
    assert.deepEqual(o[2].rows, [['项目', '值'], ['甲', '99'], ['乙', '']]);
    assert.deepEqual([o[3].labels, o[3].series[0].values], [['一', '二', '三'], [1, 7, 0]]);
    assert.ok(o[4].nodeOffsets[1][1] > 5, 'diagram node offset saved');
    assert.ok(o[5].crop.l < 20 && o[5].crop.r > 20 && Math.abs(o[5].crop.l + o[5].crop.r - 40) < .1, `crop window moved: ${JSON.stringify(o[5].crop)}`);
    assert.deepEqual(o[6].paragraphs, [{}, { align: 'center' }]);
    assert.deepEqual(errors, []);
    console.log('Line ends, in-place table/chart editing, diagram nodes, crop panning, paragraph alignment, character brush, radial gradients, page numbers and 3D sorter stills');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
