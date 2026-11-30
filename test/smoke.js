/* Smoke test: render examples/demo.html in a headless browser, check slides + interactions. */
const { chromium } = require('playwright-core');
const path = require('path');

(async () => {
  const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('CONSOLE: ' + m.text()); });

  await page.goto('file:///' + path.resolve(__dirname, '..', 'examples', 'demo.html').replace(/\\/g, '/'));
  await page.waitForTimeout(1200);

  const report = await page.evaluate(() => {
    const deck = document.querySelector('.sk-deck');
    const slides = [...document.querySelectorAll('.sk-slide')];
    const dots = [...document.querySelectorAll('.sk-dot')];
    const readout = document.querySelector('.sk-page-readout');
    return {
      slideCount: slides.length,
      dotCount: dots.length,
      readout: readout && readout.textContent.trim(),
      types: slides.map(s => [...s.classList].filter(c => c !== 'sk-slide' && c !== 'sk-reveal').join(',') + '|' + s.dataset.page),
      brand: document.querySelector('.sk-brand') && document.querySelector('.sk-brand').textContent,
      firstActive: slides.findIndex(s => s.classList.contains('is-active')),
      hasToolbar: !!document.querySelector('.sk-toolbar'),
      theme: document.documentElement.getAttribute('data-slidekit-theme'),
    };
  });
  console.log(JSON.stringify(report, null, 2));

  // keyboard nav
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(1500);
  const activeAfterKey = await page.evaluate(() =>
    [...document.querySelectorAll('.sk-slide')].findIndex(s => s.classList.contains('is-active')));
  console.log('active after ArrowDown:', activeAfterKey);

  // dot nav (wait for smooth scroll to settle)
  await page.click('.sk-dot:nth-child(5)');
  await page.waitForTimeout(1500);
  const activeAfterDot = await page.evaluate(() =>
    [...document.querySelectorAll('.sk-slide')].findIndex(s => s.classList.contains('is-active')));
  console.log('active after dot click:', activeAfterDot);

  // Escape closes preview
  await page.keyboard.press('Escape');
  await page.waitForTimeout(600);
  const previewClosed = await page.evaluate(() => !document.body.classList.contains('sk-has-preview'));
  console.log('preview closed by Esc:', previewClosed);
  if (!previewClosed) errors.push('Esc did not close preview');

  // hover an expand card to trigger preview
  const card = await page.$('.sk-slide:nth-child(5) .sk-expand-card');
  if (card) {
    await card.hover();
    await page.waitForTimeout(800);
    const previewShown = await page.evaluate(() =>
      document.body.classList.contains('sk-has-preview') &&
      !!document.querySelector('.sk-preview h3'));
    console.log('preview shown:', previewShown);
    const title = await page.evaluate(() => {
      const h = document.querySelector('.sk-preview h3');
      return h && h.textContent;
    });
    console.log('preview title:', title);
  }

  console.log('ERRORS:', errors.length ? errors : 'none');
  await browser.close();
  if (report.slideCount !== 10 || report.dotCount !== 10) { console.error('FAIL: counts'); process.exit(1); }
  if (activeAfterKey !== 1) { console.error('FAIL: keyboard nav'); process.exit(1); }
  if (activeAfterDot !== 4) { console.error('FAIL: dot nav'); process.exit(1); }
  if (errors.length) { process.exit(1); }
  console.log('SMOKE OK');
})().catch(e => { console.error(e); process.exit(1); });
