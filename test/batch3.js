const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');
const { readHTML } = require('../editor/portable');
const { validateConfig, buildStandaloneHTML } = require('../cli/slidekit');

const PDB = ['ATOM      1  CA  ALA A   1       0.000   0.000   0.000  1.00  0.00           C',
  'ATOM      2  CA  ALA A   2       3.800   0.000   0.000  1.00  0.00           C',
  'ATOM      3  CA  ALA A   3       3.800   3.800   0.000  1.00  0.00           C',
  'ATOM      4  CA  ALA A   4       0.000   3.800   0.000  1.00  0.00           C',
  'ATOM      5  CA  ALA A   5       0.000   3.800   3.800  1.00  0.00           C'].join('\n');

(async () => {
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', offline: true });
    const errors = [];
    page.on('pageerror', e => { errors.push(e.message); console.error(e.stack); });
    page.on('dialog', d => d.accept('https://example.com'));
    await page.goto(pathToFileURL(path.resolve(__dirname, '../editor/editor.html')).href);
    const project = { slides: [{ type: 'canvas', objects: [
      { type: 'chart', chartType: 'pie', x: 2, y: 2, w: 30, h: 30, labels: ['甲', '乙', '丙', '丁', '戊', '己'], series: [{ name: 'A', values: [5, 4, 3, 2, 1, 1] }] },
      { type: 'chart', chartType: 'stackedBar', x: 34, y: 2, w: 30, h: 30, labels: ['一', '二'], series: [{ name: 'A', values: [1, 2] }, { name: 'B', values: [3, 1] }] },
      { type: 'table', x: 66, y: 2, w: 32, h: 30, rows: [['a', 'b', 'c'], ['d', 'e', 'f']] },
      { type: 'diagram', layout: 'pyramid', x: 2, y: 36, w: 30, h: 30, text: '顶\n中\n底' },
      { type: 'text', text: '这是一段很长的文字，'.repeat(5), x: 34, y: 36, w: 20, h: 12, fontSize: 40, autofit: true },
      { type: 'text', text: '链接文字\n引用段落', x: 56, y: 36, w: 40, h: 20, fontSize: 30 },
      { type: 'scene3d', x: 2, y: 70, w: 30, h: 28, nodes: [{ id: 't', kind: 'trace', pdb: PDB, highlight: [[2, 3]] }] },
      { type: 'shape', preset: 'custom', path: 'M0,0 L100,0 L50,100 Z', x: 34, y: 70, w: 10, h: 20 },
    ] }] };
    await page.locator('#importFile').setInputFiles({ name: 'p.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)) });
    const obj = i => page.locator(`.is-active .sk-canvas [data-object="${i}"]`);
    await obj(0).waitFor();

    // Charts: pie folds the sixth slice into "其他"; stacked bars draw one segment per value.
    assert.equal(await obj(0).locator('svg > path').count(), 5);
    assert.match(await obj(0).locator('svg').getAttribute('aria-label'), /其他 2/);
    assert.equal(await obj(1).locator('svg rect[rx="3"]').count(), 4);
    // Diagram pyramid: bands widen downward.
    const widths = await obj(3).locator('.sk-dg-node').evaluateAll(l => l.map(n => n.getBoundingClientRect().width));
    assert.ok(widths[0] < widths[1] && widths[1] < widths[2]);
    // Autofit shrank the text to fit its box.
    await page.waitForFunction(() => { const n = document.querySelector('.is-active [data-object="4"]'); return n.scrollHeight <= n.clientHeight + 1; }, null, { timeout: 5000 }).catch(() => {});
    assert.ok(await obj(4).evaluate(n => n.scrollHeight <= n.clientHeight + 1), 'autofit text fits');
    // Custom shape path renders.
    assert.equal(await obj(7).locator('path').getAttribute('d'), 'M0,0 L100,0 L50,100 Z');

    // Table: select a1..b1 with shift-click, merge, then shade.
    await obj(2).dblclick();
    await page.getByRole('textbox', { name: '第 1 行第 1 列' }).click();
    await page.getByRole('textbox', { name: '第 1 行第 2 列' }).click({ modifiers: ['Shift'] });
    await page.getByRole('button', { name: '合并单元格' }).click();
    await page.locator('.grid-tools').getByRole('button', { name: '居中', exact: true }).click();
    await page.getByLabel('单元格底色').evaluate(n => { n.value = '#336699'; n.dispatchEvent(new Event('change', { bubbles: true })); });
    await page.getByRole('button', { name: '完成' }).click();
    const merged = obj(2).locator('th[colspan="2"]');
    assert.equal(await merged.textContent(), 'a b');
    assert.equal(await merged.evaluate(n => getComputedStyle(n).backgroundColor), 'rgb(51, 102, 153)');

    // Text: link the first two characters; box the second paragraph.
    await obj(5).dblclick({ position: { x: 10, y: 10 } });
    const editor = page.getByRole('textbox', { name: '画布文字编辑' });
    const select = (s, e) => editor.evaluate((input, [s, e]) => {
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
    await page.getByRole('tab', { name: '文字', exact: true }).click();
    await select(0, 2);
    await page.locator('#ribbonTextLink').click();
    await editor.focus();
    await select(6, 6);
    await page.getByLabel('段落边框', { exact: true }).selectOption('box');
    await editor.press('Control+Enter');
    assert.equal(await obj(5).locator('a.sk-run-link').textContent(), '链接');
    assert.notEqual(await obj(5).locator('.sk-para').nth(1).evaluate(n => getComputedStyle(n).borderTopStyle), 'none');

    // Page aspect 4:3 reshapes the canvas.
    await page.locator('.global-panel > summary').click();
    await page.getByLabel('页面比例').selectOption('4:3');
    const box = await page.locator('.is-active .sk-canvas').boundingBox();
    assert.ok(Math.abs(box.width / box.height - 4 / 3) < .02, 'canvas is 4:3');

    // Direct PDF download, no print dialog.
    await page.locator('.ed-file-menu > summary').click();
    await page.getByRole('button', { name: '导出 PDF / 打印讲义' }).click();
    const pdfDl = page.waitForEvent('download');
    await page.getByRole('button', { name: '下载 PDF 文件' }).click();
    const pdfChunks = [];
    for await (const c of await (await pdfDl).createReadStream()) pdfChunks.push(c);
    const pdf = Buffer.concat(pdfChunks).toString('latin1');
    assert.match(pdf, /^%PDF-1\.4/);
    assert.equal((pdf.match(/\/Type \/Page /g) || []).length, 1);
    assert.match(pdf, /\/DCTDecode/);
    await page.locator('dialog.pdf-dialog').waitFor({ state: 'detached' });

    const pending = page.waitForEvent('download');
    await page.locator('#btnExportHTML').click();
    const chunks = [];
    for await (const c of await (await pending).createReadStream()) chunks.push(c);
    const html = Buffer.concat(chunks).toString();
    const saved = readHTML(html);
    assert.deepEqual(validateConfig(saved).filter(i => i.level !== 'warn'), []);
    assert.equal(saved.aspect, '4:3');
    assert.deepEqual(saved.slides[0].objects[2].cells['0,0'], { colspan: 2, align: 'center', fill: '#336699' });
    assert.equal(saved.slides[0].objects[5].runs[0].link, 'https://example.com');

    // The player: 4:3 page, the run link opens, the PDB trace draws.
    await page.setContent(html);
    const play = await page.locator('.is-active .sk-canvas').boundingBox();
    assert.ok(Math.abs(play.width / play.height - 4 / 3) < .02);
    assert.equal(await page.locator('.is-active a.sk-run-link').getAttribute('href'), 'https://example.com');
    await page.locator('.is-active .sk-object-scene3d canvas').waitFor();
    await page.waitForFunction(() => document.querySelector('.is-active .sk-object-scene3d').slidekitScene);
    // CLI accepts the trace kind and the new layouts.
    assert.deepEqual(validateConfig({ aspect: '16:10', slides: [{ type: 'canvas', objects: [{ type: 'diagram', layout: 'venn', text: 'a' }, { type: 'scene3d', nodes: [{ kind: 'trace', pdb: PDB }] }] }] }), []);
    void buildStandaloneHTML;
    assert.deepEqual(errors, []);
    console.log('Aspect ratio, pie/stacked charts, merged/shaded table cells, new diagrams, autofit, text links, paragraph borders, direct PDF, custom shapes and PDB traces');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
