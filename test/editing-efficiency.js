const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');
const { readHTML } = require('../editor/portable');
const { validateConfig } = require('../cli/slidekit');

const PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP4z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==';

(async () => {
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', offline: true });
    const errors = [];
    page.on('pageerror', error => { errors.push(error.message); console.error(error.stack); });
    page.on('dialog', dialog => { errors.push(dialog.message()); dialog.dismiss(); });
    await page.goto(pathToFileURL(path.resolve(__dirname, '../editor/editor.html')).href);
    const project = { slides: [
      { type: 'canvas', section: '开场', objects: [
        { type: 'image', src: PIXEL, x: 10, y: 10, w: 40, h: 40, fit: 'fill' },
        { type: 'rect', x: 60, y: 10, w: 20, h: 20 },
        { type: 'text', text: '苹果 和 香蕉', x: 60, y: 50, w: 30, h: 10 },
      ] },
      { type: 'cover', cn: '苹果之歌' },
      { type: 'canvas', section: '正文', objects: [] },
    ] };
    await page.locator('#importFile').setInputFiles({ name: 'p.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)) });
    await page.locator('.is-active .sk-canvas').waitFor();
    const obj = i => page.locator(`.is-active .sk-canvas [data-object="${i}"]`);
    const tab = name => page.getByRole('tab', { name, exact: true }).click();

    // Undo/redo restore the selection.
    await obj(1).click();
    await page.keyboard.press('ArrowRight');
    await page.locator('#btnUndo').click();
    assert.equal(await obj(1).evaluate(n => n.classList.contains('is-selected')), true, 'undo keeps selection');
    await page.locator('#btnRedo').click();
    assert.equal(await obj(1).evaluate(n => n.classList.contains('is-selected')), true, 'redo keeps selection');

    // Gradient fill on the rectangle.
    await tab('形状');
    await page.locator('#ribbonGradient').click();
    assert.match(await obj(1).locator('.sk-object-shape').evaluate(n => getComputedStyle(n).backgroundImage), /linear-gradient/);

    // Image: brightness, filter and drag-crop.
    await obj(0).click();
    await tab('图片');
    await page.getByLabel('图片亮度').fill('140');
    await page.getByLabel('图片亮度').press('Enter');
    await page.getByLabel('图片滤镜').selectOption('grayscale');
    assert.match(await obj(0).locator('img').evaluate(n => n.style.filter), /brightness\(140%\).*grayscale/);
    await page.locator('#ribbonImageCrop').click();
    const handle = obj(0).locator('.crop-l');
    const hb = await handle.boundingBox();
    const before = await obj(0).boundingBox();
    await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
    await page.mouse.down();
    await page.mouse.move(hb.x + 60, hb.y + hb.height / 2, { steps: 5 });
    await page.mouse.up();
    const after = await obj(0).boundingBox();
    assert.ok(after.x > before.x + 40 && after.width < before.width - 40, 'crop shrinks the box from the left');
    assert.match(await obj(0).locator('img').evaluate(n => n.style.left), /^-/);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.is-cropping, .crop-handle').count(), 0, 'Esc ends cropping');

    // Grid, rulers and guides.
    await tab('视图');
    await page.locator('#viewGrid').check();
    await page.locator('#viewRulers').check();
    assert.equal(await page.locator('.is-active .canvas-grid').count(), 1);
    assert.equal(await page.locator('.is-active .canvas-ruler').count(), 2);
    const ruler = await page.locator('.is-active .canvas-ruler-x').boundingBox();
    const frame = await page.locator('.is-active .sk-canvas').boundingBox();
    await page.mouse.move(ruler.x + 100, ruler.y + 5);
    await page.mouse.down();
    await page.mouse.move(ruler.x + 100, frame.y + frame.height * 0.3, { steps: 4 });
    await page.mouse.up();
    assert.equal(await page.locator('.is-active .canvas-guide-x').count(), 0, 'dragging the top ruler makes a horizontal guide');
    assert.equal(await page.locator('.is-active .canvas-guide-y').count(), 1);
    // Dragging an object near the guide snaps its top edge to it.
    const guideY = await page.locator('.is-active .canvas-guide-y').evaluate(n => parseFloat(n.style.top));
    const rect = await obj(1).boundingBox();
    await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
    await page.mouse.down();
    const targetTop = frame.y + frame.height * guideY / 100 + 3;
    await page.mouse.move(rect.x + rect.width / 2, targetTop + rect.height / 2, { steps: 6 });
    if (process.env.SHOT) await page.locator('.is-active .sk-canvas').screenshot({ path: process.env.SHOT });
    await page.mouse.up();
    assert.ok(Math.abs(await obj(1).evaluate(n => parseFloat(n.style.top)) - guideY) < 0.01, 'snaps to guide');
    await page.locator('#viewClearGuides').click();
    assert.equal(await page.locator('.is-active .canvas-guide').count(), 0);

    // Find and replace across slides, objects included.
    await page.keyboard.press('Control+h');
    await page.locator('#findText').fill('苹果');
    assert.match(await page.locator('#findStatus').textContent(), /共 2 处/);
    await page.locator('#replaceText').fill('橙子');
    await page.locator('#replaceAll').click();
    assert.match(await page.locator('#findStatus').textContent(), /已替换 2 处/);
    assert.equal(await obj(2).textContent(), '橙子 和 香蕉');
    await page.locator('#findClose').click();

    // Header/footer and page numbers.
    await page.locator('.global-panel > summary').click();
    await page.locator('.ed-footer-settings > summary').click();
    await page.getByLabel('页脚文字').fill('机密');
    await page.getByLabel('显示页码').check();
    await page.getByLabel('页脚显示章节名').check();
    assert.equal(await page.locator('.is-active .sk-footer-num').textContent(), '1 / 3');
    assert.equal(await page.locator('.is-active .sk-footer-left').textContent(), '机密 · 开场');
    assert.equal(await page.locator('.thumb-section').count(), 2);

    // Slide sorter: grid of thumbnails, drag to reorder.
    await page.locator('#ribbonSorter').click();
    const cards = page.locator('.sorter-card');
    assert.equal(await cards.count(), 3);
    await cards.nth(0).dragTo(cards.nth(2));
    const order = await page.evaluate(() => [...document.querySelectorAll('.sorter-label')].map(n => n.textContent));
    assert.match(order[2], /^3\./);
    if (process.env.SHOT) await page.locator('.ed-center').screenshot({ path: process.env.SHOT.replace('.png', '-sorter.png') });
    await page.locator('#ribbonSorter').click();
    assert.equal(await page.locator('#skEditorPreview').isVisible(), true);

    const pending = page.waitForEvent('download');
    await page.locator('#btnExportHTML').click();
    const chunks = [];
    for await (const chunk of await (await pending).createReadStream()) chunks.push(chunk);
    const html = Buffer.concat(chunks).toString();
    const saved = readHTML(html);
    assert.deepEqual(validateConfig(saved).filter(i => i.level !== 'warn'), []);
    assert.equal(saved.slides[2].objects[0].filter, 'grayscale');
    assert.ok(saved.slides[2].objects[0].crop.l > 0);
    await page.setContent(html);
    await page.locator('.is-active .sk-footer-num').waitFor({ state: 'attached' });
    assert.equal(await page.locator('.is-active .sk-footer-num').textContent(), '1 / 3');
    assert.deepEqual(errors, []);
    console.log('Undo selection, gradients, crop and image adjustments, grid/rulers/guides, find/replace, footers, sections and the slide sorter work');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
