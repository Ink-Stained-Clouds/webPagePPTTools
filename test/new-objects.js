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
    page.on('pageerror', error => { errors.push(error.message); console.error(error.stack); });
    page.on('dialog', dialog => { errors.push(dialog.message()); console.error(dialog.message()); dialog.dismiss(); });
    page.on('console', m => { if (m.type() === 'error') console.error(m.text()); });
    await page.goto(pathToFileURL(path.resolve(__dirname, '../editor/editor.html')).href);
    const project = { slides: [
      { type: 'canvas', objects: [
        { type: 'rect', id: 'a', x: 5, y: 10, w: 20, h: 20 },
        { type: 'rect', id: 'b', x: 60, y: 60, w: 20, h: 20 },
        { type: 'line', fromId: 'a', toId: 'b', arrowEnd: true, lineShape: 'elbow' },
        { type: 'text', text: '下一页', x: 40, y: 2, w: 20, h: 8, link: 'slide:2' },
      ] },
      { type: 'canvas', objects: [] },
    ] };
    await page.locator('#importFile').setInputFiles({ name: 'p.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)) });
    await page.locator('.is-active .sk-canvas').waitFor();
    const line = page.locator('.is-active [data-object="2"]');
    const box = () => line.evaluate(n => [n.style.left, n.style.top, n.style.width, n.style.height].map(parseFloat));
    const before = await box();
    assert.ok(before[0] >= 15 && before[0] <= 26, 'connector starts at the edge of object a: ' + before);
    assert.equal(await line.locator('path[marker-end]').count(), 1);
    // Moving the target moves the connector.
    await page.locator('.is-active [data-object="1"]').click();
    for (let i = 0; i < 5; i++) await page.keyboard.press('Shift+ArrowLeft');
    const after = await box();
    assert.notDeepEqual(after, before);

    for (const name of ['表格', '柱状图', '折线图', '流程图', '层级图', '循环图', '视频', '音频', '直线']) {
      await page.locator('#ribbonInsert').getByRole('button', { name, exact: true }).click();
    }
    const frame = page.locator('.is-active .sk-canvas');
    assert.equal(await frame.locator('.sk-object-table-el th').count(), 3);
    assert.equal(await frame.locator('.sk-chart-svg').count(), 2);
    assert.equal(await frame.locator('.sk-chart-svg path').count() >= 8, true, 'bars drawn');
    assert.equal(await frame.locator('.sk-chart-svg polyline').count(), 2);
    assert.equal(await frame.locator('.sk-diagram-process .sk-dg-node').count(), 4);
    assert.equal(await frame.locator('.sk-diagram-hierarchy .sk-dg-node').count(), 4);
    assert.equal(await frame.locator('.sk-diagram-cycle .sk-dg-node').count(), 4);
    assert.equal(await frame.locator('video').count(), 1);
    assert.equal(await frame.locator('audio').count(), 1);

    // Editing chart data from the panel re-renders.
    await page.locator('.canvas-layers > summary').click();
    await page.locator('.layer-row').filter({ hasText: '柱状图' }).click();
    await page.getByRole('textbox', { name: '数据系列' }).fill('销量: 1, 2, 3, 4');
    assert.equal(await frame.locator('.sk-chart-svg').first().locator('path').count(), 4);

    if (process.env.SHOT) await frame.screenshot({ path: process.env.SHOT });
    const pending = page.waitForEvent('download');
    await page.locator('#btnExportHTML').click();
    const chunks = [];
    for await (const chunk of await (await pending).createReadStream()) chunks.push(chunk);
    const html = Buffer.concat(chunks).toString();
    const saved = readHTML(html);
    assert.deepEqual(validateConfig(saved).filter(issue => issue.level !== 'warn'), []);

    // In the presentation, the action button jumps to slide 2.
    await page.setContent(html);
    await page.locator('.is-active .sk-object-link').click();
    await page.waitForFunction(() => document.querySelector('.sk-page-readout b').textContent === '02');
    assert.deepEqual(errors, []);
    console.log('Lines, connectors, tables, charts, diagrams, media and links insert, edit and play');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
