/* Shared browser launcher for the tests.
   SK_BROWSER = chrome (default) | msedge | firefox | webkit. CHROME_PATH still overrides Chromium.
   Extra Chromium flags passed by a test are kept; other engines ignore Chromium-only flags. */
const playwright = require('playwright-core');

function engine() {
  const name = (process.env.SK_BROWSER || 'chrome').toLowerCase();
  if (name === 'firefox') return { type: playwright.firefox, name };
  if (name === 'webkit' || name === 'safari') return { type: playwright.webkit, name: 'webkit' };
  return { type: playwright.chromium, name: name === 'msedge' || name === 'edge' ? 'msedge' : 'chrome' };
}

function launch(options = {}) {
  const { type, name } = engine();
  if (type !== playwright.chromium) {
    const { args: _a, channel: _c, executablePath: _e, ...rest } = options;
    // Headless Firefox on a GPU-less Linux machine (CI) turns WebGL off; allow the software renderer.
    if (name === 'firefox') rest.firefoxUserPrefs = { 'webgl.force-enabled': true, 'webgl.disabled': false, ...rest.firefoxUserPrefs };
    return type.launch(rest);
  }
  if (process.env.CHROME_PATH && name === 'chrome') return type.launch({ ...options, channel: undefined, executablePath: process.env.CHROME_PATH });
  return type.launch({ ...options, executablePath: undefined, channel: name });
}

/* Firefox opens its native color dialog on fill() and the automated page crashes, so tests set
   <input type=color> values directly and fire the same events a user's pick would. */
async function setColor(locator, value) {
  await locator.evaluate((n, v) => { n.value = v; n.dispatchEvent(new Event('input', { bubbles: true })); n.dispatchEvent(new Event('change', { bubbles: true })); }, value);
}

module.exports = { launch, setColor, engine: () => engine().name, isChromium: () => engine().type === playwright.chromium };
