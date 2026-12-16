/* The play-only export leaves the editor out, stays small and still presents. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { launch } = require('./browser');
const portable = require('../editor/portable');

(async () => {
  const src = fs.readFileSync(path.resolve(__dirname, '../editor/assets.generated.js'), 'utf8');
  const assets = JSON.parse(src.slice(src.indexOf('= ') + 2).replace(/;\s*$/, ''));
  const config = { slides: [{ type: 'cover', title: '仅放映', notes: '秘密' }, { type: 'section', title: '第二页' }] };
  const full = portable.build(config, assets);
  const view = portable.build(config, assets, { viewOnly: true, stripNotes: true });
  assert.ok(view.length < full.length / 4, `view-only ${view.length} vs full ${full.length}`);
  assert.ok(!view.includes('秘密'), 'notes stripped');
  const browser = await launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.setContent(view);
    await page.locator('.sk-slide.is-active').waitFor();
    assert.match(await page.locator('.sk-slide.is-active').textContent(), /仅放映/);
    assert.equal(await page.locator('#sk-edit-project').count(), 0, 'no edit button');
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(() => /第二页/.test(document.querySelector('.sk-slide.is-active')?.textContent));
    assert.deepEqual(errors, []);
    console.log(`View-only export passed (${Math.round(view.length / 1024)} KB vs ${Math.round(full.length / 1024)} KB)`);
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
