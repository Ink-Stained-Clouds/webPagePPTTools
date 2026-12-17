const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');
const { launch } = require('./browser');
const { readHTML } = require('../editor/portable');
const { validateConfig } = require('../cli/slidekit');

(async () => {
  const browser = await launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', offline: true });
    const errors = [];
    page.on('pageerror', e => { errors.push(e.message); console.error(e.stack); });
    await page.goto(pathToFileURL(path.resolve(__dirname, '../editor/editor.html')).href);
    const project = { slides: [{ type: 'cards', kicker: '眉题', title: '卡片标题', items: [{ ico: '01', title: '一', text: 'a' }, { ico: '02', title: '二', text: 'b' }] }, { type: 'section', title: '第二页' }] };
    await page.locator('#importFile').setInputFiles({ name: 'p.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)) });
    const title = page.locator('.is-active [data-part="title"]');
    await title.waitFor();
    const before = await title.boundingBox();
    const slide = await page.locator('.is-active.sk-slide').evaluate(n => { const s = getComputedStyle(n), r = n.getBoundingClientRect(); return { width: r.width - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight), height: r.height - parseFloat(s.paddingTop) - parseFloat(s.paddingBottom) }; });
    await page.mouse.move(before.x + 20, before.y + before.height / 2);
    await page.mouse.down();
    await page.mouse.move(before.x + 20 + slide.width * .1, before.y + before.height / 2 + slide.height * .05, { steps: 6 });
    await page.mouse.up();
    const after = await title.boundingBox();
    assert.ok(Math.abs(after.x - before.x - slide.width * .1) < 4, 'title moved right by 10%');
    assert.equal(await page.locator('.sk-page-readout b').textContent(), '01', 'dragging never turns the page');
    assert.equal(await title.evaluate(n => n.classList.contains('is-part-selected')), true);
    // Keyboard nudge on the selected part.
    await page.keyboard.press('Shift+ArrowDown');
    // A card moves on its own.
    const card = page.locator('.is-active [data-part="item-1"]');
    // Cards slide in with a 0.75 s transform transition: measure only once they stop moving.
    const settled = async locator => {
      await locator.evaluate(n => Promise.all(n.getAnimations().map(a => a.finished.catch(() => { }))));
      let last = await locator.boundingBox();
      for (let i = 0; i < 40; i++) {
        await page.waitForTimeout(50);
        const next = await locator.boundingBox();
        if (Math.abs(next.y - last.y) < .5 && Math.abs(next.x - last.x) < .5) return next;
        last = next;
      }
      return last;
    };
    const c0 = await settled(card);
    await page.mouse.move(c0.x + 10, c0.y + 10);
    await page.mouse.down();
    await page.mouse.move(c0.x + 10, c0.y + 10 - slide.height * .1, { steps: 5 });
    await page.mouse.up();
    // Undo restores the card; redo brings it back.
    await page.locator('#btnUndo').click();
    assert.ok(Math.abs((await settled(card)).y - c0.y) < 2);
    await page.locator('#btnRedo').click();
    // Reset one part from the panel.
    await page.getByRole('button', { name: '复位选中内容' }).click();
    assert.ok(Math.abs((await settled(card)).y - c0.y) < 2);

    const pending = page.waitForEvent('download');
    await page.locator('#btnExportHTML').click();
    const chunks = [];
    for await (const c of await (await pending).createReadStream()) chunks.push(c);
    const html = Buffer.concat(chunks).toString();
    const saved = readHTML(html);
    assert.deepEqual(validateConfig(saved).filter(i => i.level !== 'warn'), []);
    const [dx, dy] = saved.slides[0].offsets.title;
    assert.ok(Math.abs(dx - 10) < .6 && Math.abs(dy - 6) < .6, `title offset ${dx},${dy}`);
    assert.equal(saved.slides[0].offsets['item-1'], undefined);
    // The player places the part at the same offset.
    await page.setContent(html);
    assert.match(await page.locator('.is-active [data-part="title"]').evaluate(n => n.style.translate), /cqw .*cqh/);
    assert.deepEqual(errors, []);
    console.log('Template parts drag, nudge, undo, reset and play at the saved offsets');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
