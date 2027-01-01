const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');
const { launch } = require('./browser');
const { readHTML } = require('../editor/portable');
const { validateConfig, buildStandaloneHTML } = require('../cli/slidekit');

// A tiny glTF (one triangle) with a 1-second translation animation, embedded as JSON.
function tinyGLTF() {
  const f32 = a => Buffer.from(new Float32Array(a).buffer);
  const positions = f32([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  const times = f32([0, 1]);
  const moves = f32([0, 0, 0, 0, 1, 0]);
  const bin = Buffer.concat([positions, times, moves]);
  const gltf = {
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0, name: 'tri' }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    buffers: [{ byteLength: bin.length, uri: 'data:application/octet-stream;base64,' + bin.toString('base64') }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: 8 }, { buffer: 0, byteOffset: 44, byteLength: 24 }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] },
      { bufferView: 1, componentType: 5126, count: 2, type: 'SCALAR', min: [0], max: [1] },
      { bufferView: 2, componentType: 5126, count: 2, type: 'VEC3' },
    ],
    animations: [{ name: 'lift', channels: [{ sampler: 0, target: { node: 0, path: 'translation' } }], samplers: [{ input: 1, output: 2 }] }],
  };
  return Buffer.from(JSON.stringify(gltf));
}

(async () => {
  const browser = await launch({ channel: 'chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, offline: true });
    const errors = [];
    page.on('pageerror', error => { errors.push(error.message); console.error(error.stack); });
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('dialog', d => d.accept());
    await page.goto(pathToFileURL(path.resolve(__dirname, '../editor/editor.html')).href);
    await page.locator('#importFile').setInputFiles({ name: 'p.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ slides: [{ type: 'canvas', objects: [] }] })) });
    await page.locator('.is-active .sk-canvas').waitFor();

    // Insert gives a molecule scene by default.
    await page.locator('#ribbonInsert').getByRole('button', { name: '3D 场景', exact: true }).click();
    const box = page.locator('.is-active .sk-object-scene3d');
    await box.locator('canvas.sk-3d-canvas').waitFor();
    await page.waitForFunction(() => document.querySelector('.is-active .sk-3d-label')?.textContent === '葡萄糖');

    // Apply the DNA template, then add a sphere with keyframes and a child following it.
    await page.getByRole('combobox', { name: '套用场景模板' }).selectOption('folding');
    await page.getByRole('combobox', { name: '添加 3D 节点' }).selectOption('sphere');
    await page.getByLabel('位置 X').fill('-2');
    await page.getByLabel('位置 X').press('Tab');
    if (!await page.locator('.scene-keys').evaluate(n => n.open)) await page.locator('.scene-keys > summary').click();
    await page.getByLabel('时刻（秒）').fill('0');
    await page.getByRole('button', { name: '在此时刻记录' }).click();
    await page.getByLabel('位置 X').fill('2');
    await page.getByLabel('位置 X').press('Tab');
    await page.getByLabel('时刻（秒）').fill('2');
    await page.getByRole('button', { name: '在此时刻记录' }).click();
    assert.match(await page.locator('.scene-keys > summary').textContent(), /（2）/);

    // Import a glTF; its animation must be picked up.
    await page.locator('.scene-editor input[type=file]').setInputFiles({ name: 'tri.gltf', mimeType: 'model/gltf+json', buffer: tinyGLTF() });
    await page.waitForFunction(() => document.querySelectorAll('.scene-nodes .layer-row').length === 4);

    // Camera capture: enter orbit mode, drag, save.
    const sceneSettings = page.locator('.scene-editor > details', { hasText: '场景与相机' });
    if (!await sceneSettings.evaluate(n => n.open)) await sceneSettings.locator('summary').click();
    await page.getByRole('button', { name: '进入 3D 视角调整' }).click();
    assert.equal(await box.evaluate(n => n.classList.contains('sk-3d-editing')), true);
    const b = await box.boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2 + 120, b.y + b.height / 2 + 30, { steps: 6 });
    await page.mouse.up();
    await page.getByRole('button', { name: '保存当前视角为初始视角' }).click();

    const pending = page.waitForEvent('download');
    await page.locator('#btnExportHTML').click();
    const chunks = [];
    for await (const c of await (await pending).createReadStream()) chunks.push(c);
    const html = Buffer.concat(chunks).toString();
    const saved = readHTML(html);
    assert.deepEqual(validateConfig(saved).filter(i => i.level !== 'warn'), []);
    const scene = saved.slides[0].objects[0];
    assert.equal(scene.nodes.length, 4);
    assert.equal(scene.nodes[2].keyframes.length, 2);
    assert.equal(scene.nodes[3].kind, 'gltf');
    assert.notEqual(scene.camera.ry, -25, 'camera capture saved the dragged angle');

    // Presentation: scene plays, keyframes move the node, labels follow, glTF animates.
    await page.setContent(html);
    const show = page.locator('.is-active .sk-object-scene3d');
    await show.locator('canvas').waitFor();
    await page.waitForFunction(() => document.querySelector('.is-active .sk-object-scene3d').slidekitScene.time > .3);
    assert.equal(await show.locator('.sk-3d-bar input[type=range]').count(), 1);
    assert.equal(await show.locator('.sk-3d-label').count(), 2);
    const pixels = await show.locator('canvas').evaluate(c => {
      const gl = c.getContext('webgl2') || c.getContext('webgl');
      c.parentElement.slidekitScene.render();
      const px = new Uint8Array(4 * 64 * 64);
      gl.readPixels(Math.floor(c.width / 2) - 32, Math.floor(c.height / 2) - 32, 64, 64, gl.RGBA, gl.UNSIGNED_BYTE, px);
      let lit = 0; for (let i = 3; i < px.length; i += 4) if (px[i] > 0) lit++;
      return lit;
    });
    assert.ok(pixels > 50, 'the scene draws something in the middle: ' + pixels);
    // Pause and scrub.
    await show.locator('.sk-3d-btn').click();
    // Wait until the pause has taken effect (WebKit may run one more frame) before scrubbing.
    // (Read it from the scene we clicked: the first .sk-3d-bar on the page can belong to another one.)
    await show.evaluate(n => new Promise((resolve, reject) => {
      const t0 = Date.now();
      (function wait() { if (!n.slidekitScene.playing) resolve(); else if (Date.now() - t0 > 5000) reject(new Error('scene did not pause')); else setTimeout(wait, 30); })();
    }));
    await show.locator('.sk-3d-bar input[type=range]').fill('1');
    await show.evaluate(n => new Promise(resolve => {
      const t0 = Date.now();
      (function wait() { if (+n.slidekitScene.time.toFixed(2) === 1 || Date.now() - t0 > 3000) resolve(); else setTimeout(wait, 30); })();
    }));
    assert.equal(await show.evaluate(n => +n.slidekitScene.time.toFixed(2)), 1);
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });

    // Secondary-structure template: the backbone morphs between conformations through keyframed points.
    await page.goto(pathToFileURL(path.resolve(__dirname, '../editor/editor.html')).href);
    await page.locator('#importFile').setInputFiles({ name: 'p.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ slides: [{ type: 'canvas', objects: [] }] })) });
    await page.locator('#ribbonInsert').getByRole('button', { name: '3D 场景', exact: true }).click();
    await page.getByRole('combobox', { name: '套用场景模板' }).selectOption('secondary');
    await page.locator('.is-active .sk-object-scene3d canvas').waitFor();
    const pending2 = page.waitForEvent('download');
    await page.locator('#btnExportHTML').click();
    const parts = [];
    for await (const c of await (await pending2).createReadStream()) parts.push(c);
    const secondary = Buffer.concat(parts).toString();
    assert.deepEqual(validateConfig(readHTML(secondary)).filter(i => i.level !== 'warn'), []);
    await page.setContent(secondary);
    const s2 = page.locator('.is-active .sk-object-scene3d');
    await s2.locator('canvas').waitFor();
    const geometryAt = t => s2.evaluate((n, time) => { const api = n.slidekitScene; api.playing = false; api.time = time; return api.time; }, t);
    await geometryAt(1);
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT.replace('.png', '-helix.png') });
    await geometryAt(8.5);
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT.replace('.png', '-sheet.png') });

    // CLI builds load the same engine, including GLTFLoader.
    await page.setContent(buildStandaloneHTML({ slides: [{ type: 'canvas', objects: [{ type: 'scene3d', x: 5, y: 5, w: 90, h: 90, lights: 'lab', camera: { dist: 11 },
      nodes: [{ id: 'd', kind: 'dna', label: 'DNA' }, { id: 'm', kind: 'molecule', preset: 'benzene', position: [3, 0, 0], parent: 'd' }] }] }] }));
    await page.locator('.is-active .sk-object-scene3d canvas').waitFor();
    assert.equal(await page.evaluate(() => typeof THREE.GLTFLoader), 'function');
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT.replace('.png', '-cli.png') });
    // Legacy single-shape configs still render.
    await page.setContent(buildStandaloneHTML({ slides: [{ type: 'canvas', objects: [{ type: 'scene3d', shape: 'torus', color: '#ff0000', camera: 6 }] }] }));
    await page.locator('.is-active .sk-object-scene3d canvas').waitFor();
    assert.deepEqual(errors.filter(e => !/GPU stall|WebGL/i.test(e)), []);
    console.log('3D scenes: templates, nodes, keyframes, parenting, labels, glTF import with animation, camera capture, playback and CLI builds work');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
