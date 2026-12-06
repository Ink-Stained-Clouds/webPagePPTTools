const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');
const { readHTML } = require('../editor/portable');

(async () => {
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', offline: true });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(pathToFileURL(path.resolve(__dirname, '../editor/editor.html')).href);
    const format = { fontSize: 24, italic: true, fill: '#245678', padding: 16, listStyle: 'bullet', borderStyle: 'dashed' };
    const source = { type: 'text', text: '源样式', x: 15, y: 15, w: 40, h: 25, ...format };
    const target = { type: 'text', text: '保留内容', x: 10, y: 45, w: 50, h: 32, rotation: 10, effects: [{ anim: 'pulse', trigger: 'click' }] };
    const rect = { type: 'rect', x: 68, y: 45, w: 15, h: 24, fill: '#444455' };
    // The locked box overlaps part of the target: aiming at it must not paint through it.
    const locked = { ...target, text: '保持锁定', x: 10, y: 45, w: 15, h: 17, rotation: 0, locked: true };
    const project = { slides: [
      { type: 'canvas', title: '源页', objects: [source] },
      { type: 'section', title: '目标页', objects: [{ ...target, bold: true, color: '#ffffff' }, rect, locked] },
    ] };
    await page.locator('#importFile').setInputFiles({ name: 'brush.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)) });
    const active = page.locator('.sk-slide.is-active');
    const object = index => active.locator(`[data-object="${index}"]`);
    const thumb = index => page.locator('#thumbs .thumb-item').nth(index);
    await active.getByText(source.text, { exact: true }).click();
    await page.getByRole('tab', { name: '文字', exact: true }).click();
    const brush = page.getByRole('button', { name: '格式刷', exact: true });
    const pressed = () => brush.getAttribute('aria-pressed');
    await brush.click();
    assert.equal(await pressed(), 'true');
    await page.keyboard.press('Escape');
    assert.equal(await pressed(), 'false');
    await brush.click();
    await thumb(1).click();
    assert.equal(await pressed(), 'true');
    await object(1).click();
    await object(2).click();
    assert.equal(await pressed(), 'true');
    assert.equal(await object(0).evaluate(n => n.style.backgroundColor), '');
    await object(0).click();
    assert.equal(await pressed(), 'false');
    assert.equal(await object(0).locator('ul li').textContent(), target.text);
    assert.equal(await object(0).evaluate(n => n.style.fontWeight), '');
    assert.equal(await object(0).evaluate(n => n.style.backgroundColor), 'rgb(36, 86, 120)');
    await page.locator('#btnUndo').click();
    await thumb(1).click();
    assert.equal(await object(0).evaluate(n => n.style.fontWeight), '700');
    assert.equal(await object(0).evaluate(n => n.style.backgroundColor), '');
    await page.locator('#btnRedo').click();
    assert.equal(await object(0).locator('ul li').textContent(), target.text);
    await thumb(0).click();
    await object(0).click();
    await brush.click();
    await thumb(1).click();
    await page.getByRole('tab', { name: '排列', exact: true }).click();
    await page.locator('#ribbonLayers').click();
    await page.getByRole('button', { name: '文本框 · 保留内容', exact: true }).press('Enter');
    await page.getByRole('tab', { name: '文字', exact: true }).click();
    assert.equal(await pressed(), 'false');
    await page.locator('#btnUndo').click();
    await thumb(1).click();
    assert.equal(await object(0).evaluate(n => n.style.fontWeight), '700');
    await page.locator('#btnRedo').click();
    assert.equal(await object(0).locator('ul li').textContent(), target.text);
    const download = page.waitForEvent('download');
    await page.locator('#btnExportHTML').click();
    const chunks = [];
    for await (const chunk of await (await download).createReadStream()) chunks.push(chunk);
    const html = Buffer.concat(chunks).toString();
    const exported = readHTML(html);
    assert.deepEqual(exported.slides[0].objects, [source]);
    assert.deepEqual(exported.slides[1].objects, [{ ...target, ...format }, rect, locked]);
    await page.setContent(html);
    await page.keyboard.press('ArrowRight');
    await active.getByText('目标页', { exact: true }).waitFor();
    assert.equal(await object(0).locator('ul li').textContent(), target.text);
    assert.equal(await object(0).evaluate(n => getComputedStyle(n).borderTopStyle), 'dashed');
    assert.deepEqual(errors, []);
    console.log('Text format brush: cross-slide, locked targets, keyboard, undo and offline export passed');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
