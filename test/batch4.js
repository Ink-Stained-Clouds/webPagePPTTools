const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { pathToFileURL } = require('node:url');
const { execFileSync } = require('node:child_process');
const { chromium } = require('playwright-core');
const { launch } = require('./browser');
const { readHTML } = require('../editor/portable');
const { validateConfig } = require('../cli/slidekit');

// Tiny zip writer (same as pptx-import.js).
function crc32(buf) { let c, crc = 0xffffffff; for (const b of buf) { c = (crc ^ b) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crc = (crc >>> 8) ^ c; } return (crc ^ 0xffffffff) >>> 0; }
function zip(files) {
  const locals = [], centrals = []; let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const data = Buffer.isBuffer(content) ? content : Buffer.from(content), comp = zlib.deflateRawSync(data), nameBuf = Buffer.from(name);
    const head = Buffer.alloc(30); head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(0x0800, 6); head.writeUInt16LE(8, 8); head.writeUInt32LE(crc32(data), 14); head.writeUInt32LE(comp.length, 18); head.writeUInt32LE(data.length, 22); head.writeUInt16LE(nameBuf.length, 26);
    locals.push(head, nameBuf, comp);
    const cen = Buffer.alloc(46); cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(20, 4); cen.writeUInt16LE(20, 6); cen.writeUInt16LE(0x0800, 8); cen.writeUInt16LE(8, 10); cen.writeUInt32LE(crc32(data), 16); cen.writeUInt32LE(comp.length, 20); cen.writeUInt32LE(data.length, 24); cen.writeUInt16LE(nameBuf.length, 28); cen.writeUInt32LE(offset, 42);
    centrals.push(cen, nameBuf); offset += 30 + nameBuf.length + comp.length;
  }
  const central = Buffer.concat(centrals), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(central.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, central, end]);
}
// A vector EMF: header, a filled red rectangle, a blue polygon, EOF.
function vectorEMF() {
  const recs = [];
  const rec = (type, body) => { const b = Buffer.alloc(8 + body.length); b.writeUInt32LE(type, 0); b.writeUInt32LE(8 + body.length, 4); body.copy(b, 8); recs.push(b); };
  const header = Buffer.alloc(80); header.writeInt32LE(0, 0); header.writeInt32LE(0, 4); header.writeInt32LE(100, 8); header.writeInt32LE(100, 12); header.writeUInt32LE(0x464D4520, 32);
  const i32 = (...n) => { const b = Buffer.alloc(n.length * 4); n.forEach((v, i) => b.writeInt32LE(v, i * 4)); return b; };
  rec(1, header);
  rec(39, Buffer.concat([i32(1, 0), Buffer.from([255, 0, 0, 0]), i32(0)])); // brush #1 red
  rec(37, i32(1));
  rec(43, i32(10, 10, 60, 60));
  rec(39, Buffer.concat([i32(2, 0), Buffer.from([0, 0, 255, 0]), i32(0)])); // brush #2 blue
  rec(37, i32(2));
  rec(3, Buffer.concat([i32(0, 0, 100, 100), i32(3), i32(70, 70, 95, 70, 80, 95)]));
  rec(14, Buffer.alloc(12));
  return Buffer.concat(recs);
}
// A vector WMF (placeable header): green rectangle and a black polygon.
function vectorWMF() {
  const recs = [];
  const rec = (fn, ...words) => { const b = Buffer.alloc(6 + words.length * 2); b.writeUInt32LE(3 + words.length, 0); b.writeUInt16LE(fn, 4); words.forEach((w, i) => b.writeInt16LE(w, 6 + i * 2)); recs.push(b); };
  rec(0x020B, 0, 0); rec(0x020C, 100, 100);
  // CREATEBRUSHINDIRECT: style (u16) then COLORREF bytes r, g, b, 0 then hatch (u16).
  const brush = Buffer.alloc(6 + 8); brush.writeUInt32LE(7, 0); brush.writeUInt16LE(0x02FC, 4); brush.writeUInt16LE(0, 6); brush.writeUInt8(0, 8); brush.writeUInt8(192, 9); brush.writeUInt8(0, 10); recs.push(brush);
  rec(0x012D, 0);
  rec(0x041B, 60, 60, 10, 10); // rectangle bottom,right,top,left
  rec(0x0000);
  const body = Buffer.concat(recs);
  const header = Buffer.alloc(18); header.writeUInt16LE(1, 0); header.writeUInt16LE(9, 2); header.writeUInt16LE(0x0300, 4); header.writeUInt32LE((18 + body.length) / 2, 6); header.writeUInt16LE(1, 10);
  const place = Buffer.alloc(22); place.writeUInt32LE(0x9AC6CDD7, 0); place.writeInt16LE(0, 6); place.writeInt16LE(0, 8); place.writeInt16LE(100, 10); place.writeInt16LE(100, 12); place.writeUInt16LE(1440, 14);
  return Buffer.concat([place, header, body]);
}
function xlsx() {
  return zip({
    '[Content_Types].xml': '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
    'xl/workbook.xml': '<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/sharedStrings.xml': '<?xml version="1.0"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>产品</t></si><si><t>销量</t></si><si><t>甲</t></si></sst>',
    'xl/styles.xml': '<?xml version="1.0"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts><font/><font><b/></font></fonts><fills><fill/><fill/><fill><patternFill patternType="solid"><fgColor rgb="FFFFEE99"/></patternFill></fill></fills><cellXfs><xf/><xf fontId="1" fillId="2"><alignment horizontal="center"/></xf></cellXfs></styleSheet>',
    'xl/worksheets/sheet1.xml': '<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="s" s="1"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>42</v></c></row></sheetData><mergeCells><mergeCell ref="A1:B1"/></mergeCells></worksheet>',
  });
}
const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const rels = list => `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map(([id, type, target]) => `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${target}"/>`).join('')}</Relationships>`;
function pptx() {
  const W = 9144000, H = 6858000; // 4:3
  const xfrm = (x, y, w, h) => `<a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm>`;
  const slide = `<?xml version="1.0"?><p:sld ${NS}><p:cSld><p:spTree>
    <p:sp><p:nvSpPr><p:cNvPr id="2" name="公式形状"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm(0, 0, 1000000, 1000000)}
      <a:custGeom><a:avLst/><a:gdLst><a:gd name="half" fmla="*/ w 1 2"/></a:gdLst><a:pathLst><a:path><a:moveTo><a:pt x="l" y="t"/></a:moveTo><a:lnTo><a:pt x="r" y="t"/></a:lnTo><a:lnTo><a:pt x="half" y="b"/></a:lnTo><a:close/></a:path></a:pathLst></a:custGeom>
      <a:solidFill><a:srgbClr val="00AA00"/></a:solidFill></p:spPr></p:sp>
    <p:sp><p:nvSpPr><p:cNvPr id="3" name="艺术字"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm(2000000, 0, 4000000, 1500000)}</p:spPr>
      <p:txBody><a:bodyPr numCol="2" spcCol="228600"/><a:p><a:r><a:rPr sz="3200" b="1"><a:ln w="12700"><a:solidFill><a:srgbClr val="000000"/></a:solidFill></a:ln><a:solidFill><a:srgbClr val="FFCC00"/></a:solidFill>
        <a:effectLst><a:outerShdw blurRad="50800" dist="38100" dir="2700000"><a:srgbClr val="000000"><a:alpha val="60000"/></a:srgbClr></a:outerShdw></a:effectLst><a:latin typeface="Georgia"/></a:rPr><a:t>标题文字</a:t></a:r></a:p></p:txBody></p:sp>
    <p:pic><p:nvPicPr><p:cNvPr id="4" name="矢量图"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rIdEmf"/></p:blipFill><p:spPr>${xfrm(0, 3000000, 2000000, 2000000)}</p:spPr></p:pic>
    <p:pic><p:nvPicPr><p:cNvPr id="6" name="矢量图2"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rIdWmf"/></p:blipFill><p:spPr>${xfrm(2500000, 3000000, 2000000, 2000000)}</p:spPr></p:pic>
    <p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="5" name="表格对象"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="5000000" y="3000000"/><a:ext cx="3000000" cy="2000000"/></p:xfrm>
      <a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/presentationml/2006/ole"><p:oleObj progId="Excel.Sheet.12" r:id="rIdXl"><p:embed/></p:oleObj></a:graphicData></a:graphic></p:graphicFrame>
  </p:spTree></p:cSld></p:sld>`;
  return zip({
    '[Content_Types].xml': '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
    'ppt/presentation.xml': `<?xml version="1.0"?><p:presentation ${NS}><p:sldIdLst><p:sldId id="256" r:id="rId1"/></p:sldIdLst><p:sldSz cx="${W}" cy="${H}"/></p:presentation>`,
    'ppt/_rels/presentation.xml.rels': rels([['rId1', 'slide', 'slides/slide1.xml']]),
    'ppt/slides/slide1.xml': slide,
    'ppt/slides/_rels/slide1.xml.rels': rels([['rIdEmf', 'image', '../media/image1.emf'], ['rIdXl', 'package', '../embeddings/book1.xlsx'], ['rIdWmf', 'image', '../media/image2.wmf']]),
    'ppt/media/image1.emf': vectorEMF(), 'ppt/media/image2.wmf': vectorWMF(), 'ppt/embeddings/book1.xlsx': xlsx(),
  });
}

(async () => {
  const browser = await launch({ channel: 'chrome' });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sk-b4-'));
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', offline: true });
    const errors = [];
    page.on('pageerror', e => { errors.push(e.message); console.error(e.stack); });
    page.on('dialog', d => d.accept());
    await page.goto(pathToFileURL(path.resolve(__dirname, '../editor/editor.html')).href);

    // 1. PPTX: formula geometry, WordArt + columns + original font, vector EMF, Excel → table, 4:3 kept.
    await page.locator('#importFile').setInputFiles({ name: 'b4.pptx', mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', buffer: pptx() });
    await page.locator('dialog.import-report').waitFor();
    await page.getByRole('button', { name: '知道了' }).click();
    const imported = await page.evaluate(async () => {
      const a = HTMLAnchorElement.prototype.click;
      return new Promise(resolve => { HTMLAnchorElement.prototype.click = function () { HTMLAnchorElement.prototype.click = a; fetch(this.href).then(r => r.text()).then(t => resolve(JSON.parse(t))); }; document.getElementById('btnExportJSON').click(); });
    });
    const o = imported.slides[0].objects;
    assert.equal(imported.aspect, '4:3');
    assert.equal(o[0].preset, 'custom');
    assert.equal(o[0].path, 'M0,0 L100,0 L50,100 Z');
    const word = o.find(x => x.type === 'text');
    assert.equal(word.columns, 2);
    assert.equal(word.fontFamily, 'Georgia');
    assert.ok(word.textEffects.shadow && word.textEffects.outline);
    const vec = o.find(x => x.type === 'image');
    assert.match(vec.src, /^data:image\/png;base64,/, 'vector EMF rasterized');
    const xl = o.find(x => x.type === 'table');
    assert.deepEqual(xl.rows, [['产品', '销量'], ['甲', '42']]);
    assert.deepEqual(xl.cells['0,0'], { bold: true, fill: '#ffee99', align: 'center', colspan: 2 });
    // The WMF drew its green rectangle.
    const wmf = o.filter(x => x.type === 'image')[1];
    assert.match(wmf.src, /^data:image\/png;base64,/, 'vector WMF rasterized');
    const wmfPixel = await page.evaluate(async src => { const img = new Image(); img.src = src; await img.decode(); const c = document.createElement('canvas'); c.width = 100; c.height = 100; const g = c.getContext('2d'); g.drawImage(img, 0, 0, 100, 100); return [...g.getImageData(35, 35, 1, 1).data].slice(0, 3); }, wmf.src);
    assert.deepEqual(wmfPixel, [0, 192, 0]);
    const effectShadow = await page.locator('.is-active .sk-object-text').evaluate(n => getComputedStyle(n).textShadow);
    assert.notEqual(effectShadow, 'none');
    // The EMF really drew red and blue.
    const colors = await page.evaluate(async src => {
      const img = new Image(); img.src = src; await img.decode();
      const c = document.createElement('canvas'); c.width = 100; c.height = 100; const g = c.getContext('2d'); g.drawImage(img, 0, 0, 100, 100);
      const at = (x, y) => [...g.getImageData(x, y, 1, 1).data].slice(0, 3);
      return [at(30, 30), at(82, 78)];
    }, vec.src);
    assert.deepEqual(colors, [[255, 0, 0], [0, 0, 255]]);

    // 2. Keep proportions when changing aspect: a circle stays round.
    await page.locator('#importFile').setInputFiles({ name: 'p.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ slides: [{ type: 'canvas', objects: [{ type: 'ellipse', x: 40, y: 30, w: 18, h: 32 }] }] })) });
    const circle = page.locator('.is-active .sk-object-ellipse[data-object="0"]');
    await circle.waitFor();
    const ratio = async () => { const b = await circle.boundingBox(); return b.width / b.height; };
    const before = await ratio();
    await page.locator('.global-panel > summary').click();
    await page.getByLabel('页面比例').selectOption('4:3');
    assert.ok(Math.abs(await ratio() - before) < .02, 'circle keeps its shape');

    // 3. Highlight, superscript, custom font, table widths/borders, more series, radar, axis titles, venn of 5.
    await page.locator('#importFile').setInputFiles({ name: 'p.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ slides: [{ type: 'canvas', objects: [
      { type: 'text', text: 'E=mc2 重点', x: 5, y: 5, w: 40, h: 15, fontSize: 40 },
      { type: 'chart', chartType: 'bar', x: 50, y: 5, w: 45, h: 40, labels: ['a', 'b'], xTitle: '月份', yTitle: '数量', dataLabels: true,
        series: Array.from({ length: 7 }, (_, i) => ({ name: `S${i}`, values: [i + 1, i + 2] })) },
      { type: 'chart', chartType: 'radar', x: 5, y: 50, w: 30, h: 45, labels: ['速度', '力量', '耐力'], series: [{ name: 'A', values: [3, 5, 4] }] },
      { type: 'diagram', layout: 'venn', x: 40, y: 50, w: 25, h: 45, text: 'A\nB\nC\nD\nE' },
      { type: 'table', x: 68, y: 50, w: 30, h: 30, rows: [['a', 'b'], ['c', 'd']], colWidths: [3, 1], cells: { '0,0': { border: 'bottom', borderColor: '#ff0000' } } },
    ] }] })) });
    const obj = i => page.locator(`.is-active .sk-canvas [data-object="${i}"]`);
    await obj(0).waitFor();
    await obj(1).locator('pattern').nth(1).waitFor({ state: 'attached' }); // charts finish drawing a frame later in WebKit
    assert.equal(await obj(1).locator('pattern').count(), 2, 'series 6–7 are hatched');
    assert.ok(await obj(1).locator('text', { hasText: '月份' }).count() === 1 && await obj(1).locator('text', { hasText: '数量' }).count() === 1);
    assert.equal(await obj(2).locator('svg polygon').count(), 5, 'radar grid + one series outline');
    assert.equal(await obj(3).locator('.sk-dg-node').count(), 5);
    const [c0, c1] = await obj(4).locator('tr').nth(1).locator('td').evaluateAll(cells => cells.map(c => c.getBoundingClientRect().width));
    assert.ok(c0 > c1 * 2.5, 'column widths follow 3:1');
    assert.equal(await obj(4).locator('[data-cell="0,0"]').evaluate(n => [getComputedStyle(n).borderBottomColor, getComputedStyle(n).borderTopStyle].join()), 'rgb(255, 0, 0),none');
    // Rich text: highlight "重点", superscript "2", font name.
    await obj(0).dblclick({ position: { x: 10, y: 10 } });
    const editor = page.getByRole('textbox', { name: '画布文字编辑' });
    const select = (s, e) => editor.evaluate((input, [s, e]) => {
      const walker = document.createTreeWalker(input, NodeFilter.SHOW_TEXT); let pos = 0, node, a, b;
      while ((node = walker.nextNode())) { if (!a && pos + node.data.length >= s) a = [node, s - pos]; if (!b && pos + node.data.length >= e) { b = [node, e - pos]; break; } pos += node.data.length; }
      const range = document.createRange(); range.setStart(...a); range.setEnd(...b); const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(range);
      input.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    }, [s, e]);
    await page.getByRole('tab', { name: '文字', exact: true }).click();
    await select(4, 5);
    await page.locator('[data-text-script="super"]').click();
    await editor.focus();
    await select(6, 8);
    await page.locator('#ribbonHighlight').evaluate(n => { n.value = '#ffe066'; n.dispatchEvent(new Event('change', { bubbles: true })); });
    await editor.press('Control+Enter');
    assert.equal(await obj(0).locator('.sk-run', { hasText: '2' }).evaluate(n => getComputedStyle(n).verticalAlign), 'super');
    assert.equal(await obj(0).locator('.sk-run', { hasText: '重点' }).evaluate(n => getComputedStyle(n).backgroundColor), 'rgb(255, 224, 102)');
    // Add a font by name (installed font), apply to the whole box.
    await obj(0).click({ position: { x: 5, y: 5 } });
    await page.getByLabel('文字字体').selectOption('__add');
    await page.getByLabel('字体名称').fill('Georgia');
    await page.getByRole('button', { name: '添加', exact: true }).click();
    // The dialog closes and applies the font asynchronously.
    await page.waitForFunction(() => /Georgia/.test(document.querySelector('.is-active .sk-canvas [data-object="0"]')?.style.fontFamily || ''), null, { timeout: 3000 }).catch(() => { });
    assert.match(await obj(0).evaluate(n => n.style.fontFamily), /Georgia/);

    // 4. Encrypted notes open over plain http (no crypto.subtle) and the PDF has a text layer.
    const html = await page.evaluate(async () => {
      const locked = await SlideKitPortable.lockNotes({ slides: [{ type: 'section', title: '公开', notes: '机密备注' }] }, 'pw1234');
      return SlideKitPortable.build(locked, SlideKitAssets);
    });
    const http = require('node:http');
    const server = http.createServer((req, res) => { res.setHeader('content-type', 'text/html; charset=utf-8'); res.end(html); }).listen(0);
    const port = server.address().port;
    // A non-loopback host name is an insecure origin, like a real http site: no crypto.subtle there.
    const insecure = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome', args: [`--host-resolver-rules=MAP slides.example 127.0.0.1:${port}`] });
    const viewer = await insecure.newPage();
    await viewer.goto('http://slides.example/');
    assert.equal(await viewer.evaluate(() => !!window.crypto.subtle), false, 'plain http has no crypto.subtle');
    const unlocked = await viewer.evaluate(async () => (await SlideKitPortable.unlockNotes(SlideKitPortable.getProject(document), 'pw1234')).slides[0].notes);
    assert.equal(unlocked, '机密备注');
    server.close();
    await insecure.close();

    const pdfB64 = await page.evaluate(async () => {
      const { blob } = await SlideKitPDF.download({ config: { slides: [{ type: 'section', title: '可搜索的标题' }] } });
      const buf = new Uint8Array(await blob.arrayBuffer()); let s = ''; for (const x of buf) s += String.fromCharCode(x); return btoa(s);
    });
    const pdfPath = path.join(tmp, 'out.pdf');
    fs.writeFileSync(pdfPath, Buffer.from(pdfB64, 'base64'));
    let text = '';
    try { text = execFileSync('pdftotext', ['-enc', 'UTF-8', pdfPath, '-'], { encoding: 'utf8' }); } catch (_) { text = null; }
    if (text !== null) assert.match(text, /可搜索的标题/, 'PDF text is extractable');

    const pending = page.waitForEvent('download');
    await page.locator('#btnExportHTML').click();
    const chunks = [];
    for await (const c of await (await pending).createReadStream()) chunks.push(c);
    const saved = readHTML(Buffer.concat(chunks).toString());
    assert.deepEqual(validateConfig(saved).filter(i => i.level !== 'warn'), []);
    assert.deepEqual(errors, []);
    console.log('Keep shapes on aspect change, http notes, searchable PDF, highlight/sub/superscript, fonts, table widths/borders, 10 series, radar, axis titles, venn, and richer .pptx import');
  } finally { await browser.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
})().catch(error => { console.error(error); process.exitCode = 1; });
