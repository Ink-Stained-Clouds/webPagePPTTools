const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');
const { launch } = require('./browser');
const { readHTML } = require('../editor/portable');

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP4z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==';

(async () => {
  const browser = await launch({ channel: 'chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  // A folder with a deck that refers to a local image by relative path.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sk-pdf-'));
  fs.mkdirSync(path.join(dir, 'img'));
  fs.writeFileSync(path.join(dir, 'img', 'pic.png'), Buffer.from(PNG, 'base64'));
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, offline: true });
    const errors = [];
    page.on('pageerror', e => { errors.push(e.message); console.error(e.stack); });
    page.on('dialog', d => d.accept());
    await page.goto(pathToFileURL(path.resolve(__dirname, '../editor/editor.html')).href);
    const project = { brand: 'PDF 测试', footer: { pageNumber: true }, slides: [
      { type: 'cover', cn: '封面标题', notes: '第一页的备注' },
      { type: 'canvas', objects: [
        { type: 'text', text: '画布文字', x: 5, y: 5, w: 40, h: 15, anim: 'up', trigger: 'click' },
        { type: 'image', src: 'img/pic.png', x: 50, y: 10, w: 30, h: 30 },
        { type: 'image', src: 'https://example.com/remote.png', x: 50, y: 50, w: 10, h: 10 },
        { type: 'scene3d', x: 5, y: 40, w: 40, h: 55, nodes: [{ id: 'm', kind: 'molecule', preset: 'benzene' }] },
        { type: 'text', text: '隐藏', hidden: true, x: 60, y: 80, w: 20, h: 10 },
      ] },
      { type: 'cards', title: '卡片', items: [{ title: '一', text: 'a' }], offsets: { title: [10, 0] } },
    ] };
    await page.locator('#importFile').setInputFiles({ name: 'p.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)) });
    await page.locator('.is-active .sk-title', { hasText: '封面标题' }).waitFor();

    // Build the print documents for each layout from the live project (without opening a print dialog).
    const html = await page.evaluate(async () => {
      const config = await new Promise(resolve => {
        // Read the live project through an export of JSON.
        const a = HTMLAnchorElement.prototype.click;
        HTMLAnchorElement.prototype.click = function () { HTMLAnchorElement.prototype.click = a; fetch(this.href).then(r => r.text()).then(t => resolve(JSON.parse(t))); };
        document.getElementById('btnExportJSON').click();
      });
      const out = {};
      for (const layout of ['slides', 'handout3', 'handout6', 'notes']) {
        const pages = await SlideKitPDF.renderSlides(config, SlideKitPDF.parseRange('all', config.slides.length, 0));
        out[layout] = SlideKitPDF.printDocument(config, pages, layout);
      }
      return out;
    });
    const sheets = (h, cls) => (h.match(new RegExp(`class="pp-sheet ${cls}`, 'g')) || []).length;
    assert.equal(sheets(html.slides, 'pp-full'), 3);
    assert.equal(sheets(html.handout3, 'pp-handout'), 1);
    assert.equal(sheets(html.handout6, 'pp-handout'), 1);
    assert.equal(sheets(html.notes, 'pp-notes'), 3);
    assert.match(html.notes, /第一页的备注/);
    assert.match(html.slides, /画布文字/, 'click-triggered entrance is printed as finished');
    assert.doesNotMatch(html.slides, />隐藏</, 'hidden objects are not printed');
    assert.match(html.slides, /3 \/ 3/, 'footer page numbers count the whole deck');
    assert.match(html.slides, /data:image\/png;base64,iVBOR[^"]{40,}/, '3D scene captured as an image');

    // Render the slides layout to a real PDF and check page count.
    // page.pdf() exists only in Chromium; on other engines the print document itself is checked above.
    if (require('./browser').isChromium()) {
      const printPage = await browser.newPage();
      await printPage.setContent(html.slides);
      const pdf = await printPage.pdf({ preferCSSPageSize: true, printBackground: true });
      const pageCount = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
      assert.equal(pageCount, 3);
      if (process.env.SHOT) { await printPage.setViewportSize({ width: 1200, height: 900 }); await printPage.screenshot({ path: process.env.SHOT, fullPage: false }); }
      const handout = await browser.newPage();
      await handout.setContent(html.handout6);
      assert.equal((( await handout.pdf({ preferCSSPageSize: true, printBackground: true })).toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length, 1);
      if (process.env.SHOT) { await handout.setViewportSize({ width: 900, height: 1300 }); await handout.screenshot({ path: process.env.SHOT.replace('.png', '-handout.png') }); }
    }

    // The dialog drives the same code and calls print.
    await page.evaluate(() => { window.__printed = 0; });
    await page.locator('.ed-file-menu > summary').click();
    await page.getByRole('button', { name: '导出 PDF / 打印讲义' }).click();
    await page.getByRole('combobox', { name: '输出版式' }).selectOption('notes');
    await page.getByRole('combobox', { name: '页面范围' }).selectOption('custom');
    await page.getByLabel('页码范围').fill('1-2');
    await page.evaluate(() => {
      // Count print calls on the frame the exporter creates.
      new MutationObserver(list => { for (const m of list) for (const n of m.addedNodes) if (n.classList?.contains('pdf-print-frame')) n.contentWindow.print = () => { window.__printed++; window.__printedSheets = n.contentDocument.querySelectorAll('.pp-sheet').length; }; })
        .observe(document.body, { childList: true });
    });
    await page.getByRole('button', { name: '用打印窗口输出' }).click();
    await page.waitForFunction(() => window.__printed === 1);
    assert.equal(await page.evaluate(() => window.__printedSheets), 2);

    // HTML export embeds local references. (WebKit won't load the editor's scripts into a page copied to another
    // folder over file://, so this part runs on Chromium and Firefox.)
    if (require('./browser').engine() === 'webkit') { assert.deepEqual(errors, []); console.log('PDF export (slides, handouts, notes, ranges) and HTML export bundling of local references work'); return; }
    // HTML export embeds local references: serve the editor from the deck folder so img/pic.png resolves.
    fs.copyFileSync(path.resolve(__dirname, '../editor/editor.html'), path.join(dir, 'editor.html'));
    // Load scripts from the repo but keep the page itself in the deck folder, so relative media paths resolve there.
    const scripts = fs.readFileSync(path.resolve(__dirname, '../editor/editor.html'), 'utf8')
      .replace(/(src|href)="(?!https?:|data:)([^"]+)"/g, (m, a, f) => `${a}="${pathToFileURL(path.resolve(__dirname, '../editor', f)).href}"`);
    fs.writeFileSync(path.join(dir, 'editor.html'), scripts);
    const local = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    local.on('pageerror', e => { errors.push(e.message); console.error('LOCAL', e.stack); });
    await local.goto(pathToFileURL(path.join(dir, 'editor.html')).href);
    await local.locator('#importFile').setInputFiles({ name: 'p.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)) });
    await local.locator('.is-active .sk-title').waitFor();
    const pending = local.waitForEvent('download');
    await local.locator('#btnExportHTML').click();
    await local.getByRole('button', { name: '保留备注（可读）' }).click();
    // Chromium can't read neighbouring files from file:// and asks for the folder; Firefox reads them directly.
    const folder = local.getByLabel('选择引用文件所在的文件夹');
    if (await folder.waitFor({ state: 'attached', timeout: 3000 }).then(() => true, () => false)) await folder.setInputFiles(dir);
    const chunks = [];
    for await (const c of await (await pending).createReadStream()) chunks.push(c);
    const saved = readHTML(Buffer.concat(chunks).toString());
    const srcs = saved.slides[1].objects.filter(o => o.type === 'image').map(o => o.src.slice(0, 22));
    assert.deepEqual(srcs, ['data:image/png;base64,', 'https://example.com/re'], 'local file embedded, web address kept');
    assert.deepEqual(errors, []);
    console.log('PDF export (slides, handouts, notes, ranges) and HTML export bundling of local references work');
  } finally { await browser.close(); fs.rmSync(dir, { recursive: true, force: true }); }
})().catch(error => { console.error(error); process.exitCode = 1; });
