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

    // Text contrast in the editor chrome (not slide content): WCAG AA, 4.5:1 (3:1 for large text).
    const lowContrast = await page.evaluate(() => {
      const rgb = s => (s.match(/[\d.]+/g) || []).map(Number);
      const lum = ([r, g, b]) => [r, g, b].map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }).reduce((s, v, i) => s + v * [.2126, .7152, .0722][i], 0);
      const bgOf = n => { for (; n; n = n.parentElement) { const c = rgb(getComputedStyle(n).backgroundColor); if (c.length >= 3 && (c[3] ?? 1) > .9) return c; } return [255, 255, 255]; };
      const out = new Set();
      for (const n of document.querySelectorAll('body *')) {
        if (n.closest('#skEditorPreview, .sk-slide, [hidden], [inert], svg') || !n.getClientRects().length) continue;
        if (![...n.childNodes].some(c => c.nodeType === 3 && c.data.trim())) continue;
        const cs = getComputedStyle(n);
        if (cs.visibility === 'hidden' || +cs.opacity === 0 || n.disabled || n.closest(':disabled')) continue;
        const fg = rgb(cs.color), bg = bgOf(n);
        const [a, b] = [lum(fg), lum(bg)].sort((x, y) => y - x);
        const ratio = (a + .05) / (b + .05);
        const large = parseFloat(cs.fontSize) >= 24 || (parseFloat(cs.fontSize) >= 18.66 && +cs.fontWeight >= 700);
        if (ratio < (large ? 3 : 4.5)) out.add(`${ratio.toFixed(2)} ${cs.color} on rgb(${bg.slice(0, 3)}) · ${n.tagName.toLowerCase()}.${[...n.classList].join('.')} “${n.textContent.trim().slice(0, 20)}”`);
      }
      return [...out];
    });
    if (process.env.SK_A11Y_LIST) console.log(lowContrast.join('\n'));
    assert.deepEqual(lowContrast, [], 'text below WCAG AA contrast');

    // Keyboard: Tab moves through the toolbar and focus is always visible.
    const invisibleFocus = [];
    await page.locator('body').click({ position: { x: 1, y: 1 } });
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press('Tab');
      const info = await page.evaluate(() => {
        const n = document.activeElement;
        if (!n || n === document.body) return null;
        const cs = getComputedStyle(n);
        const shown = (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) || cs.boxShadow !== 'none';
        return { shown, label: n.outerHTML.slice(0, 100) };
      });
      if (info && !info.shown) invisibleFocus.push(info.label);
    }
    if (process.env.SK_A11Y_LIST) console.log(invisibleFocus.join('\n'));
    assert.deepEqual([...new Set(invisibleFocus)], [], 'focused controls without a visible focus ring');
    console.log('Accessibility scan passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
