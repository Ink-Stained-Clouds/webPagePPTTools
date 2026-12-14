const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');
const { readHTML } = require('../editor/portable');
const { validateConfig } = require('../cli/slidekit');

/* Minimal zip writer (deflate) so the fixture is built here instead of checked in. */
function crc32(buf) {
  let c, crc = 0xffffffff;
  for (const b of buf) { c = (crc ^ b) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crc = (crc >>> 8) ^ c; }
  return (crc ^ 0xffffffff) >>> 0;
}
function zip(files) {
  const locals = [], centrals = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const data = Buffer.isBuffer(content) ? content : Buffer.from(content);
    const comp = zlib.deflateRawSync(data);
    const nameBuf = Buffer.from(name);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(0x0800, 6); head.writeUInt16LE(8, 8);
    head.writeUInt32LE(crc32(data), 14); head.writeUInt32LE(comp.length, 18); head.writeUInt32LE(data.length, 22); head.writeUInt16LE(nameBuf.length, 26);
    locals.push(head, nameBuf, comp);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(20, 4); cen.writeUInt16LE(20, 6); cen.writeUInt16LE(0x0800, 8); cen.writeUInt16LE(8, 10);
    cen.writeUInt32LE(crc32(data), 16); cen.writeUInt32LE(comp.length, 20); cen.writeUInt32LE(data.length, 24); cen.writeUInt16LE(nameBuf.length, 28); cen.writeUInt32LE(offset, 42);
    centrals.push(cen, nameBuf);
    offset += 30 + nameBuf.length + comp.length;
  }
  const central = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(central.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, central, end]);
}

const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const REL = t => `http://schemas.openxmlformats.org/officeDocument/2006/relationships/${t}`;
const rels = list => `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map(([id, type, target]) => `<Relationship Id="${id}" Type="${REL(type)}" Target="${target}"/>`).join('')}</Relationships>`;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP4z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==', 'base64');
const xfrm = (x, y, w, h, extra = '') => `<a:xfrm${extra}><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm>`;

function fixture() {
  const W = 12192000, H = 6858000;
  const slide1 = `<?xml version="1.0"?><p:sld ${NS}><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="102030"/></a:solidFill></p:bgPr></p:bg><p:spTree>
    <p:sp><p:nvSpPr><p:cNvPr id="2" name="标题 1"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr/>
      <p:txBody><a:bodyPr anchor="ctr"/><a:p><a:pPr algn="ctr"/><a:r><a:rPr sz="4400" b="1"><a:solidFill><a:schemeClr val="accent1"/></a:solidFill></a:rPr><a:t>导入测试</a:t></a:r></a:p></p:txBody></p:sp>
    <p:sp><p:nvSpPr><p:cNvPr id="3" name="要点"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm(W * .1, H * .4, W * .4, H * .3)}<a:prstGeom prst="rect"/></p:spPr>
      <p:txBody><a:bodyPr/><a:p><a:pPr><a:buChar char="•"/></a:pPr><a:r><a:rPr sz="2000"/><a:t>第一点</a:t></a:r></a:p><a:p><a:pPr><a:buChar char="•"/></a:pPr><a:r><a:rPr sz="2000"/><a:t>第二点</a:t></a:r><a:r><a:rPr sz="2000" b="1"><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></a:rPr><a:t>重点</a:t></a:r></a:p></p:txBody></p:sp>
    <p:sp><p:nvSpPr><p:cNvPr id="4" name="星"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm(W * .6, H * .1, W * .1, H * .15, ' rot="2700000"')}<a:prstGeom prst="star5"/><a:solidFill><a:srgbClr val="FF8800"/></a:solidFill></p:spPr></p:sp>
    <p:sp><p:nvSpPr><p:cNvPr id="5" name="渐变框"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm(W * .75, H * .1, W * .2, H * .15)}<a:prstGeom prst="roundRect"/>
      <a:gradFill><a:gsLst><a:gs pos="0"><a:srgbClr val="00AAFF"/></a:gs><a:gs pos="100000"><a:srgbClr val="AA00FF"/></a:gs></a:gsLst><a:lin ang="0"/></a:gradFill></p:spPr></p:sp>
    <p:cxnSp><p:nvCxnSpPr><p:cNvPr id="6" name="箭头"/><p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr><p:spPr>${xfrm(W * .1, H * .8, W * .3, 0)}<a:prstGeom prst="straightConnector1"/>
      <a:ln w="38100"><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill><a:tailEnd type="triangle"/></a:ln></p:spPr></p:cxnSp>
    <p:grpSp><p:nvGrpSpPr><p:cNvPr id="7" name="组合"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="${W * .6}" y="${H * .5}"/><a:ext cx="${W * .3}" cy="${H * .3}"/><a:chOff x="0" y="0"/><a:chExt cx="${W * .6}" cy="${H * .6}"/></a:xfrm></p:grpSpPr>
      <p:pic><p:nvPicPr><p:cNvPr id="8" name="图片" descr="示例图片"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rIdImg"/><a:srcRect l="10000" r="20000"/></p:blipFill><p:spPr>${xfrm(0, 0, W * .3, H * .6)}<a:prstGeom prst="rect"/></p:spPr></p:pic>
      <p:sp><p:nvSpPr><p:cNvPr id="9" name="圆"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm(W * .3, 0, W * .3, H * .6)}<a:prstGeom prst="ellipse"/><a:solidFill><a:srgbClr val="33CC66"/></a:solidFill></p:spPr></p:sp>
    </p:grpSp>
    <p:sp><p:nvSpPr><p:cNvPr id="20" name="平行四边形"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm(W * .02, H * .02, W * .05, H * .05)}<a:prstGeom prst="parallelogram"/>
      <a:gradFill><a:gsLst><a:gs pos="0"><a:srgbClr val="FF0000"/></a:gs><a:gs pos="50000"><a:srgbClr val="00FF00"/></a:gs><a:gs pos="100000"><a:srgbClr val="0000FF"/></a:gs></a:gsLst><a:lin ang="0"/></a:gradFill></p:spPr></p:sp>
    <p:sp><p:nvSpPr><p:cNvPr id="21" name="头像"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm(W * .9, H * .9, W * .05, H * .05)}<a:prstGeom prst="ellipse"/><a:blipFill><a:blip r:embed="rIdImg"/><a:stretch/></a:blipFill></p:spPr></p:sp>
  </p:spTree></p:cSld><p:transition><p:fade/></p:transition>
  <p:timing><p:tnLst><p:par><p:cTn id="1" nodeType="tmRoot"><p:childTnLst><p:seq><p:cTn id="2" nodeType="mainSeq"><p:childTnLst>
    <p:par><p:cTn id="3"><p:childTnLst><p:par><p:cTn id="4"><p:childTnLst>
      <p:par><p:cTn id="5" presetID="2" presetClass="entr" presetSubtype="8" nodeType="clickEffect"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst><p:set><p:cBhvr><p:cTn id="6" dur="1"/><p:tgtEl><p:spTgt spid="3"/></p:tgtEl></p:cBhvr></p:set><p:anim><p:cBhvr><p:cTn id="7" dur="750"/><p:tgtEl><p:spTgt spid="3"/></p:tgtEl></p:cBhvr></p:anim></p:childTnLst></p:cTn></p:par>
      <p:par><p:cTn id="8" presetID="10" presetClass="entr" nodeType="withEffect"><p:stCondLst><p:cond delay="250"/></p:stCondLst><p:childTnLst><p:animEffect><p:cBhvr><p:cTn id="9" dur="500"/><p:tgtEl><p:spTgt spid="7"/></p:tgtEl></p:cBhvr></p:animEffect></p:childTnLst></p:cTn></p:par>
    </p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par>
  </p:childTnLst></p:cTn></p:seq></p:childTnLst></p:cTn></p:par></p:tnLst></p:timing></p:sld>`;
  const slide2 = `<?xml version="1.0"?><p:sld ${NS}><p:cSld><p:spTree>
    <p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="2" name="表格"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>${xfrm(W * .05, H * .1, W * .4, H * .3).replace(/a:xfrm/g, 'p:xfrm')}
      <a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1"/><a:tblGrid><a:gridCol w="1"/><a:gridCol w="1"/></a:tblGrid>
        <a:tr h="1"><a:tc><a:txBody><a:p><a:r><a:t>项目</a:t></a:r></a:p></a:txBody></a:tc><a:tc><a:txBody><a:p><a:r><a:t>数值</a:t></a:r></a:p></a:txBody></a:tc></a:tr>
        <a:tr h="1"><a:tc><a:txBody><a:p><a:r><a:t>甲</a:t></a:r></a:p></a:txBody></a:tc><a:tc><a:txBody><a:p><a:r><a:t>12</a:t></a:r></a:p></a:txBody></a:tc></a:tr>
      </a:tbl></a:graphicData></a:graphic></p:graphicFrame>
    <p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="3" name="图表"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>${xfrm(W * .5, H * .1, W * .45, H * .5).replace(/a:xfrm/g, 'p:xfrm')}
      <a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="rIdChart"/></a:graphicData></a:graphic></p:graphicFrame>
  </p:spTree></p:cSld></p:sld>`;
  const chart = `<?xml version="1.0"?><c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart><c:plotArea><c:barChart>
    <c:ser><c:tx><c:strRef><c:strCache><c:pt idx="0"><c:v>销量</c:v></c:pt></c:strCache></c:strRef></c:tx>
      <c:cat><c:strRef><c:strCache><c:pt idx="0"><c:v>一月</c:v></c:pt><c:pt idx="1"><c:v>二月</c:v></c:pt></c:strCache></c:strRef></c:cat>
      <c:val><c:numRef><c:numCache><c:pt idx="0"><c:v>5</c:v></c:pt><c:pt idx="1"><c:v>9</c:v></c:pt></c:numCache></c:numRef></c:val></c:ser>
  </c:barChart></c:plotArea></c:chart></c:chartSpace>`;
  const hidden = `<?xml version="1.0"?><p:sld ${NS} show="0"><p:cSld><p:spTree/></p:cSld></p:sld>`;
  const layout = `<?xml version="1.0"?><p:sldLayout ${NS}><p:cSld><p:spTree>
    <p:sp><p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr>${xfrm(W * .1, H * .05, W * .8, H * .2)}</p:spPr></p:sp>
  </p:spTree></p:cSld></p:sldLayout>`;
  const master = `<?xml version="1.0"?><p:sldMaster ${NS}><p:cSld><p:spTree/></p:cSld><p:txStyles><p:titleStyle><a:lvl1pPr><a:defRPr sz="4000"/></a:lvl1pPr></p:titleStyle></p:txStyles></p:sldMaster>`;
  const theme = `<?xml version="1.0"?><a:theme ${NS}><a:themeElements><a:clrScheme name="t"><a:dk1><a:srgbClr val="FFFFFF"/></a:dk1><a:lt1><a:srgbClr val="000000"/></a:lt1><a:accent1><a:srgbClr val="4472C4"/></a:accent1></a:clrScheme>
    <a:fontScheme name="f"><a:majorFont><a:latin typeface="Arial"/><a:ea typeface="宋体"/></a:majorFont><a:minorFont><a:latin typeface="Arial"/><a:ea typeface="微软雅黑"/></a:minorFont></a:fontScheme></a:themeElements></a:theme>`;
  const notes = `<?xml version="1.0"?><p:notes ${NS}><p:cSld><p:spTree><p:sp><p:nvSpPr><p:cNvPr id="2" name="n"/><p:cNvSpPr/><p:nvPr><p:ph type="body"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:p><a:r><a:t>这是备注</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:notes>`;
  return zip({
    '[Content_Types].xml': '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
    'docProps/core.xml': '<?xml version="1.0"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>PPTX 夹具</dc:title></cp:coreProperties>',
    'ppt/presentation.xml': `<?xml version="1.0"?><p:presentation ${NS}><p:sldIdLst><p:sldId id="256" r:id="rId1"/><p:sldId id="257" r:id="rId2"/><p:sldId id="258" r:id="rId3"/></p:sldIdLst><p:sldSz cx="${W}" cy="${H}"/></p:presentation>`,
    'ppt/_rels/presentation.xml.rels': rels([['rId1', 'slide', 'slides/slide1.xml'], ['rId2', 'slide', 'slides/slide2.xml'], ['rId3', 'slide', 'slides/slide3.xml']]),
    'ppt/slides/slide1.xml': slide1, 'ppt/slides/slide2.xml': slide2, 'ppt/slides/slide3.xml': hidden,
    'ppt/slides/_rels/slide1.xml.rels': rels([['rIdL', 'slideLayout', '../slideLayouts/slideLayout1.xml'], ['rIdImg', 'image', '../media/image1.png'], ['rIdN', 'notesSlide', '../notesSlides/notesSlide1.xml']]),
    'ppt/slides/_rels/slide2.xml.rels': rels([['rIdL', 'slideLayout', '../slideLayouts/slideLayout1.xml'], ['rIdChart', 'chart', '../charts/chart1.xml']]),
    'ppt/slides/_rels/slide3.xml.rels': rels([['rIdL', 'slideLayout', '../slideLayouts/slideLayout1.xml']]),
    'ppt/slideLayouts/slideLayout1.xml': layout,
    'ppt/slideLayouts/_rels/slideLayout1.xml.rels': rels([['rIdM', 'slideMaster', '../slideMasters/slideMaster1.xml']]),
    'ppt/slideMasters/slideMaster1.xml': master,
    'ppt/slideMasters/_rels/slideMaster1.xml.rels': rels([['rIdT', 'theme', '../theme/theme1.xml']]),
    'ppt/theme/theme1.xml': theme, 'ppt/media/image1.png': PNG, 'ppt/charts/chart1.xml': chart,
    'ppt/notesSlides/notesSlide1.xml': notes,
  });
}

(async () => {
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', offline: true });
    const errors = [];
    page.on('pageerror', e => { errors.push(e.message); console.error(e.stack); });
    page.on('dialog', d => d.accept());
    await page.goto(pathToFileURL(path.resolve(__dirname, '../editor/editor.html')).href);
    await page.locator('#importFile').setInputFiles({ name: '夹具.pptx', mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', buffer: fixture() });
    const report = page.locator('dialog.import-report');
    await report.waitFor();
    assert.match(await report.locator('h2').textContent(), /已导入 2 页/);
    assert.match(await report.textContent(), /跳过了 1 张隐藏幻灯片/);
    await report.getByRole('button', { name: '知道了' }).click();

    const frame = page.locator('.is-active .sk-canvas');
    // Title inherits its position from the layout placeholder and its color from the theme.
    const title = frame.locator('.sk-object-text', { hasText: '导入测试' });
    assert.deepEqual(await title.evaluate(n => [n.style.left, n.style.top, n.style.width, getComputedStyle(n).color, n.style.fontWeight, n.style.textAlign]),
      ['10%', '5%', '80%', 'rgb(68, 114, 196)', '700', 'center']);
    assert.equal(await frame.locator('.sk-text-list li').count(), 2);
    assert.equal(await frame.locator('.sk-shape-svg polygon').first().evaluate(n => getComputedStyle(n).fill), 'rgb(255, 136, 0)');
    assert.equal(await frame.locator('.sk-object-line path[marker-end]').count(), 1);
    // Group children are mapped through the group's scale: image at 60%,50%, 15%×30%.
    const img = frame.locator('.sk-object-image').first();
    assert.deepEqual(await img.evaluate(n => [n.style.left, n.style.top, n.style.width, n.style.height]), ['60%', '50%', '15%', '30%']);

    const pending = page.waitForEvent('download');
    await page.locator('#btnExportHTML').click();
    await page.getByRole('button', { name: '保留备注（可读）' }).click();
    const chunks = [];
    for await (const c of await (await pending).createReadStream()) chunks.push(c);
    const saved = readHTML(Buffer.concat(chunks).toString());
    assert.deepEqual(validateConfig(saved).filter(i => i.level !== 'warn'), []);
    assert.equal(saved.brand, 'PPTX 夹具');
    assert.equal(saved.theme, 'dark');
    const [s1, s2] = saved.slides;
    assert.equal(s1.fill, '#102030');
    assert.equal(s1.notes, '这是备注');
    assert.equal(s1.transition, 'fade');
    assert.equal(s1.title, '导入测试');
    const points = s1.objects.find(o => o.layerName === '要点');
    assert.equal(points.text, '第一点\n第二点重点');
    assert.deepEqual(points.runs, [{ text: '第一点\n第二点' }, { text: '重点', bold: true, color: '#ff0000' }]);
    // Animations: the bullet box flies in from the left on click; the group fades in with it, 250 ms later.
    assert.deepEqual(points.effects, [{ anim: 'left', trigger: 'click', durationMs: 750, order: 1 }]);
    const groupFx = s1.objects.filter(o => o.group && o.effects).map(o => o.effects[0]);
    assert.equal(groupFx.length, 2);
    assert.deepEqual(groupFx.map(e => [e.anim, e.trigger, e.delayMs]), [['fade', 'with', 250], ['fade', 'with', 250]]);
    const para = s1.objects.find(o => o.preset === 'parallelogram');
    assert.deepEqual(para.gradient.stops, [{ pos: 50, color: '#00ff00' }]);
    const avatar = s1.objects.find(o => o.mask === 'ellipse');
    assert.match(avatar.src, /^data:image\/png/);
    const star = s1.objects.find(o => o.preset === 'star');
    assert.equal(star.rotation, 45);
    const grad = s1.objects.find(o => o.layerName === '渐变框');
    assert.deepEqual(grad.gradient, { from: '#00aaff', to: '#aa00ff', angle: 90 });
    assert.ok(grad.cornerRadius > 0);
    const imgObj = s1.objects.find(o => o.type === 'image');
    assert.deepEqual(imgObj.crop, { l: 10, r: 20 });
    assert.equal(imgObj.alt, '示例图片');
    assert.equal(imgObj.group, s1.objects.find(o => o.type === 'ellipse').group);
    assert.deepEqual(s2.objects.find(o => o.type === 'table').rows, [['项目', '数值'], ['甲', '12']]);
    const chart = s2.objects.find(o => o.type === 'chart');
    assert.deepEqual([chart.chartType, chart.labels, chart.series], ['bar', ['一月', '二月'], [{ name: '销量', values: [5, 9] }]]);

    // Undo goes back to the project that was open before the import.
    await page.locator('#btnUndo').click();
    assert.notEqual(await page.locator('#slideCount').textContent(), '2 页');

    // Smoke-test real decks from disk when present (not part of the repo).
    for (const file of (process.env.PPTX_SAMPLES || '').split(';').filter(Boolean)) {
      if (!fs.existsSync(file) || fs.statSync(file).size > 60 * 1024 * 1024) continue;
      await page.locator('#importFile').setInputFiles(file);
      await report.waitFor();
      console.log(path.basename(file), '→', (await report.locator('h2').textContent()), '|', (await report.locator('li').allTextContents()).join(' / '));
      if (process.env.SHOT) await page.locator('.ed-center').screenshot({ path: process.env.SHOT.replace('.png', `-${path.basename(file).slice(0, 6)}.png`) });
      await report.getByRole('button', { name: '知道了' }).click();
    }
    assert.deepEqual(errors, []);
    console.log('PPTX import: text, placeholders, theme colors, shapes, lines, groups, images, tables, charts, notes, transitions and hidden slides');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
