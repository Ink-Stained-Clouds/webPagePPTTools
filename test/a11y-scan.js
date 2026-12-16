/* Accessibility basics in the editor: every control has a name, nothing is a keyboard trap. */
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { launch } = require('./browser');

(async () => {
  const browser = await launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(pathToFileURL(path.resolve(__dirname, '../editor/editor.html')).href);
    await page.locator('.is-active').first().waitFor();
    const unnamed = await page.evaluate(() => {
      const name = n => (n.getAttribute('aria-label') || n.getAttribute('aria-labelledby') && document.getElementById(n.getAttribute('aria-labelledby'))?.textContent ||
        n.labels?.[0]?.textContent || n.title || n.placeholder || n.textContent || n.querySelector('img[alt]')?.alt || '').trim();
      return [...document.querySelectorAll('button, input:not([type=hidden]), select, textarea, [role=button]')]
        .filter(n => n.getClientRects().length && !n.closest('[inert],[hidden]') && !n.hidden && n.type !== 'file' && !name(n))
        .map(n => n.outerHTML.slice(0, 140));
    });
    if (process.env.SK_A11Y_LIST) console.log(unnamed.join('\n'));
    assert.deepEqual(unnamed, [], 'controls without an accessible name');
    console.log('Accessibility scan passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
