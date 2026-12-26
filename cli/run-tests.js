#!/usr/bin/env node
/* Run every test in test/ one at a time, optionally on several browsers.
     node cli/run-tests.js                 # Chrome
     node cli/run-tests.js chrome msedge firefox webkit
   Firefox and WebKit need Playwright's browser builds once: npx playwright-core install firefox webkit */
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const browsers = process.argv.slice(2).length ? process.argv.slice(2) : ['chrome'];
const dir = path.resolve(__dirname, '../test');
const tests = fs.readdirSync(dir).filter(f => f.endsWith('.js') && f !== 'browser.js').sort();
let failed = 0;
for (const browser of browsers) {
  console.log(`\n== ${browser} (${tests.length} tests)`);
  for (const test of tests) {
    const started = Date.now();
    const run = spawnSync(process.execPath, [path.join(dir, test)], { env: { ...process.env, SK_BROWSER: browser }, encoding: 'utf8', timeout: 180000 });
    const ok = run.status === 0;
    if (!ok) failed++;
    const tail = (run.stdout + run.stderr).trim().split('\n').slice(ok ? -1 : -30).join('\n    ');
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${test} (${((Date.now() - started) / 1000).toFixed(1)}s)${ok ? '' : '\n    ' + (run.error?.message || tail)}`);
  }
}
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exitCode = failed ? 1 : 0;
