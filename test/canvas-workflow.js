const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const { chromium } = require('playwright-core');
const { validateConfig, buildStandaloneHTML } = require('../cli/slidekit');

(async () => {
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1500, height: 900 }, reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(pathToFileURL(path.resolve(__dirname, '../editor/editor.html')).href);
    const config = { masters: [{ id: 'm', name: '页脚', objects: [{ type: 'text', text: '旧页脚', x: 10, y: 80, w: 25, h: 10 }] }], slides: [
      { type: 'canvas', masterId: 'm', objects: [
        { type: 'rect', x: 5, y: 8, w: 10, h: 15 },
        { type: 'ellipse', x: 29, y: 30, w: 15, h: 15 },
        { type: 'text', text: '第三项', x: 75, y: 15, w: 20, h: 15 },
      ] },
      { type: 'canvas', masterId: 'm', objects: [] },
    ] };
    assert.deepEqual(validateConfig(config), []);
    assert.ok(validateConfig({ ...config, masters: [] }).some(issue => issue.level === 'error' && issue.at.endsWith('.masterId')));
    await page.locator('#importFile').setInputFiles({ name: 'deck.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(config)) });
    const active = page.locator('.is-active.sk-canvas-slide');
    const own = active.locator('[data-object]');
    await own.nth(0).click();
    await own.nth(1).click({ modifiers: ['Shift'] });
    await own.nth(2).click({ modifiers: ['Shift'] });
    const coordinates = name => own.evaluateAll((nodes, name) => nodes.map(n => parseFloat(n.style[name])), name);
    const btn = name => page.getByRole('button', { name, exact: true });
    await btn('横向等距').click();
    assert.deepEqual(await coordinates('left'), [5, 37.5, 75]);
    await btn('顶端对齐').click();
    assert.deepEqual(await coordinates('top'), [8, 8, 8]);
    await page.keyboard.press('Control+z');
    assert.deepEqual(await coordinates('top'), [8, 30, 15]);
    await btn('重做').click();
    assert.deepEqual(await coordinates('top'), [8, 8, 8]);
    await own.nth(0).click();
    await own.nth(1).click({ modifiers: ['Shift'] });
    await btn('组合').click();
    await active.locator('.sk-canvas').click({ position: { x: 10, y: 10 } });
    await own.nth(1).click();
    assert.equal(await own.filter({ visible: true }).count(), 3);
    assert.equal(await active.locator('.is-selected').count(), 2);
    const frame = await active.locator('.sk-canvas').boundingBox();
    const box = await own.nth(1).boundingBox();
    await page.mouse.move(box.x + 12, box.y + 12);
    await page.mouse.down();
    await page.mouse.move(box.x + 12 + frame.width * .1, box.y + 12, { steps: 3 });
    await page.mouse.up();
    assert.ok((await coordinates('left')).every((x, i) => Math.abs(x - [15, 47.5, 75][i]) < .2));
    await btn('取消组合').click();
    await own.nth(2).click();
    await page.getByText('入场动画与计时', { exact: true }).click();
    await page.getByLabel('开始方式').selectOption('click');
    await btn('试播本页动画').click();
    assert.equal(await active.locator('.sk-entrance-pending').count(), 1);
    await btn('下一步').click();
    assert.equal(await active.locator('.sk-entrance-pending').count(), 0);

    await btn('在新页面编辑母版副本').click();
    await active.locator('.sk-object-text').click();
    await page.getByRole('textbox', { name: '文字', exact: true }).fill('新页脚');
    page.once('dialog', dialog => dialog.accept());
    await btn('保存母版并关闭工作页').click();
    const footers = page.locator('.sk-object-inherit');
    assert.deepEqual(await footers.allTextContents(), ['新页脚', '新页脚']);
    await btn('撤销').click();
    assert.deepEqual(await footers.allTextContents(), ['旧页脚', '旧页脚']);
    await btn('重做').click();
    assert.deepEqual(await footers.allTextContents(), ['新页脚', '新页脚']);
    config.slides[0].objects[2].trigger = 'click';
    await page.setContent(buildStandaloneHTML(config));
    await page.locator('.is-active .sk-object-inherit').waitFor();
    assert.equal(await page.locator('.is-active .sk-object-inherit').textContent(), '旧页脚');
    assert.equal(await active.locator('.sk-entrance-pending').count(), 1);
    await page.keyboard.press('ArrowRight');
    assert.equal(await active.locator('.sk-entrance-pending').count(), 0);
    assert.deepEqual(errors, []);
    console.log('Canvas history, group movement, alignment, animation and shared master tests passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
