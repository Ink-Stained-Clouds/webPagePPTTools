const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');
const { readHTML } = require('../editor/portable');
const { validateConfig } = require('../cli/slidekit');

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', offline: true });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(pathToFileURL(path.resolve(__dirname, '../editor/editor.html')).href);
    const project = { slides: [{ type: 'canvas', objects: [
      { type: 'text', text: '底层锁定', locked: true },
      { type: 'text', text: '组合 A', group: 'g', anim: 'fade', trigger: 'click' },
      { type: 'text', text: '中间对象', anim: 'fade', trigger: 'click' },
      { type: 'text', text: '组合 B', group: 'g', anim: 'fade', trigger: 'click' },
      { type: 'text', text: '顶层对象', anim: 'fade', trigger: 'click' },
    ] }] };
    await page.locator('#importFile').setInputFiles({ name: 'layers.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)) });
    const canvas = page.locator('.is-active .sk-canvas');
    await canvas.waitFor();
    const list = page.getByRole('group', { name: '图层列表（从上到下）' });
    const button = name => page.getByRole('button', { name, exact: true });
    const stack = () => canvas.locator('[data-object]').allTextContents();
    await page.locator('.canvas-layers > summary').click();
    assert.match(await list.getByRole('button').first().textContent(), /顶层对象/);
    await list.getByRole('button', { name: /底层锁定.*已锁定/ }).click();
    assert.equal(await button('上移一层').isDisabled(), true);
    await list.getByRole('button', { name: /组合 A/ }).click();
    assert.equal(await list.locator('[aria-pressed="true"]').count(), 2);
    await button('上移一层').click();
    assert.deepEqual(await stack(), ['底层锁定', '中间对象', '组合 A', '顶层对象', '组合 B']);
    await button('置于顶层').click();
    assert.deepEqual(await stack(), ['底层锁定', '中间对象', '顶层对象', '组合 A', '组合 B']);
    await page.locator('#btnUndo').click();
    assert.deepEqual(await stack(), ['底层锁定', '中间对象', '组合 A', '顶层对象', '组合 B']);
    await page.locator('#btnRedo').click();
    await page.locator('#btnTimeline').click();
    const names = await page.locator('.timeline-track').count();
    assert.equal(names, 4);
    assert.deepEqual((await page.locator('.timeline-name').allTextContents()).slice(1).map(name => name.match(/组合 [AB]|中间对象|顶层对象/)[0]), ['组合 A', '中间对象', '组合 B', '顶层对象']);
    await list.getByRole('button', { name: /顶层对象/ }).click();
    const layerName = page.getByRole('textbox', { name: '图层名称', exact: true });
    const rename = async value => { await layerName.fill(value); await layerName.press('Enter'); };
    await rename('  主标题 <A>  ');
    assert.equal(await layerName.inputValue(), '主标题 <A>');
    assert.equal(await list.getByRole('button', { name: '文本框 · 主标题 <A>', exact: true }).count(), 1);
    assert.equal(await page.getByRole('option', { name: /主标题 <A>/ }).count(), 1);
    assert.equal(await page.locator('.timeline-name').filter({ hasText: '主标题 <A>' }).count(), 1);
    await rename('');
    assert.equal(await list.getByRole('button', { name: /顶层对象/ }).count(), 1);
    await page.locator('#btnUndo').click();
    assert.equal(await list.getByRole('button', { name: /主标题 <A>/ }).count(), 1);
    await page.locator('#btnUndo').click();
    assert.equal(await list.getByRole('button', { name: /主标题 <A>/ }).count(), 0);
    await page.locator('#btnRedo').click();
    assert.equal(await list.getByRole('button', { name: /主标题 <A>/ }).count(), 1);
    const search = page.getByRole('searchbox', { name: '搜索图层' });
    const rows = list.getByRole('button');
    const order = await stack();
    await search.fill('  主标题 <a>  ');
    assert.deepEqual(await rows.allTextContents(), ['文本框 · 主标题 <A>']);
    await rows.first().click();
    assert.equal(await search.inputValue(), '  主标题 <a>  ');
    assert.equal(await rows.first().getAttribute('aria-pressed'), 'true');
    await search.fill('顶层对象');
    assert.deepEqual(await rows.allTextContents(), ['文本框 · 主标题 <A>']);
    await search.fill('TEXT');
    assert.equal(await rows.count(), 5);
    await search.fill('不存在的图层');
    assert.equal(await rows.count(), 0);
    assert.equal(await page.getByText('没有匹配的图层。', { exact: true }).isVisible(), true);
    assert.deepEqual(await stack(), order);
    assert.equal(await canvas.locator('.is-selected[data-object]').count(), 1);
    await button('清空搜索').click();
    assert.equal(await rows.count(), 5);
    await page.locator('#btnUndo').click();
    assert.equal(await list.getByRole('button', { name: /主标题 <A>/ }).count(), 0);
    await page.locator('#btnRedo').click();
    assert.equal(await list.getByRole('button', { name: /主标题 <A>/ }).count(), 1);
    const pending = page.waitForEvent('download');
    await page.locator('#btnExportHTML').click();
    const chunks = [];
    for await (const chunk of await (await pending).createReadStream()) chunks.push(chunk);
    const html = Buffer.concat(chunks).toString();
    const saved = readHTML(html);
    const objects = saved.slides[0].objects;
    assert.deepEqual(objects.map(obj => obj.text), await stack());
    assert.equal(objects.find(obj => obj.text === '顶层对象').layerName, '主标题 <A>');
    assert.deepEqual(validateConfig(saved), []);
    objects[2].layerName = 'x'.repeat(81);
    assert.equal(validateConfig(saved)[0].at, 'slides[0].objects[2].layerName');
    await page.setContent(html);
    await canvas.waitFor();
    await page.keyboard.press('ArrowRight');
    assert.equal(await canvas.getByText('组合 A').isVisible(), true);
    assert.equal(await canvas.getByText('中间对象').isVisible(), false);
    assert.deepEqual(errors, []);
    console.log('Layers preserve selection, history, animation playback, and portable export');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
