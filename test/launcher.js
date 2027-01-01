/* The Windows launcher routes SlideKit projects into the editor (#sk-edit) and other pages to the
   saved browser, and an exported HTML opened with #sk-edit lands in the editor. Windows only. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const { launch } = require('./browser');
const { buildStandaloneHTML } = require('../cli/slidekit');

(async () => {
  if (process.platform !== 'win32') { console.log('Launcher test skipped (Windows only)'); return; }
  const root = path.resolve(__dirname, '..');
  const exe = path.join(root, 'installer/dist/SlideKit安装.exe');
  const build = spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(root, 'installer/build.ps1')], { encoding: 'utf8' });
  assert.equal(build.status, 0, build.stderr || build.stdout);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sk-launch-'));
  const log = path.join(dir, 'log.txt');
  // A stand-in browser that records its argument (a .cmd can't be started without a shell, so use a tiny exe via csc).
  const fake = path.join(dir, 'fakebrowser.exe');
  const src = path.join(dir, 'fake.cs');
  fs.writeFileSync(src, `class F { static void Main(string[] a) { System.IO.File.AppendAllText(@"${log}", string.Join(" ", a) + "\\n"); } }`);
  const csc = path.join(process.env.WINDIR, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe');
  assert.equal(spawnSync(csc, ['/nologo', `/out:${fake}`, src]).status, 0);

  const project = path.join(dir, '演示 工程.html');
  fs.writeFileSync(project, buildStandaloneHTML({ slides: [{ type: 'cover', cn: '启动器测试' }] }));
  const plain = path.join(dir, 'plain.html');
  fs.writeFileSync(plain, '<!doctype html><title>x</title><p>普通网页');

  // Point the launcher at the fake browser for the duration of the test, then restore.
  const reg = (...a) => spawnSync('reg', a, { encoding: 'utf8' });
  const before = reg('query', 'HKCU\\Software\\SlideKit', '/v', 'Browser');
  const saved = /Browser\s+REG_SZ\s+(.+)/.exec(before.stdout || '')?.[1]?.trim();
  reg('add', 'HKCU\\Software\\SlideKit', '/v', 'Browser', '/d', fake, '/f');
  try {
    for (const f of [project, plain]) {
      const run = spawnSync(exe, [f]);
      assert.equal(run.status, 0, `launcher did not run: ${run.error?.message || ''} (exe exists: ${fs.existsSync(exe)}; dist: ${fs.readdirSync(path.dirname(exe)).join(', ')})`);
    }
    const waitFor = n => { for (let i = 0; i < 50; i++) { if (fs.existsSync(log) && fs.readFileSync(log, 'utf8').trim().split('\n').length >= n) return; spawnSync('cmd', ['/c', 'timeout /t 0 >nul']); } };
    waitFor(2);
  } finally {
    if (saved) reg('add', 'HKCU\\Software\\SlideKit', '/v', 'Browser', '/d', saved, '/f');
    else reg('delete', 'HKCU\\Software\\SlideKit', '/f');
  }
  const [first, second] = fs.readFileSync(log, 'utf8').trim().split('\n');
  assert.equal(first, pathToFileURL(project).href + '#sk-edit', 'project opens in the editor');
  assert.equal(second, plain, 'other pages open unchanged');

  // The exported page itself switches to the editor when opened with #sk-edit.
  const browser = await launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(first);
    await page.locator('#btnExportHTML').waitFor();
    assert.match(await page.locator('.is-active').first().textContent(), /启动器测试/);
    assert.ok(!page.url().includes('#sk-edit'), 'hash is cleared so reload shows the show');
    await page.goto(pathToFileURL(project).href);
    assert.equal(await page.locator('#btnExportHTML').count(), 0, 'without the hash it still opens as a show');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
  console.log('Launcher routes projects to the editor and other pages to the browser');
})().catch(e => { console.error(e); process.exitCode = 1; });
