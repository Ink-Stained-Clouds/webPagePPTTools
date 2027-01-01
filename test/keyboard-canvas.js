/* Canvas objects can be edited with the keyboard alone: focus the canvas, Tab through objects
   (a group is one stop), arrows move, Alt+arrows resize, Ctrl+[ / ] rotate, Enter edits text,
   Delete removes, Escape clears, and Esc then Tab leaves the canvas. */
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { launch } = require('./browser');

(async () => {
  const browser = await launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(pathToFileURL(path.resolve(__dirname, '../editor/editor.html')).href);
    const project = { slides: [{ type: 'canvas', objects: [
      { type: 'text', text: '标题', x: 10, y: 10, w: 30, h: 10 },
      { type: 'rect', x: 50, y: 20, w: 10, h: 10, group: 'g' },
      { type: 'ellipse', x: 65, y: 20, w: 10, h: 10, group: 'g' },
      { type: 'rect', x: 20, y: 60, w: 20, h: 20, hidden: true },
      { type: 'rect', x: 70, y: 60, w: 20, h: 20 },
    ] }] };
    await page.locator('#importFile').setInputFiles({ name: 'k.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)) });
    const node = i => page.locator(`.is-active .sk-canvas [data-object="${i}"]`);
    await node(0).waitFor();
    const geo = i => node(i).evaluate(n => ['left', 'top', 'width', 'height'].map(k => +parseFloat(n.style[k]).toFixed(3)).concat(n.style.rotate || ''));
    const selected = () => page.locator('.is-active .sk-canvas .is-selected[data-object]').evaluateAll(ns => ns.map(n => +n.dataset.object).sort());
    const canvas = page.locator('#skEditorPreview');
    await canvas.focus();
    assert.equal(await canvas.evaluate(n => n === document.activeElement), true, 'the canvas takes keyboard focus');

    // Tab: the text, then the group as one stop, then skips the hidden object.
    await page.keyboard.press('Tab');
    assert.deepEqual(await selected(), [0]);
    assert.match(await page.locator('.sr-only[aria-live]').textContent(), /标题/, 'the selection is announced');
    await page.keyboard.press('Tab');
    assert.deepEqual(await selected(), [1, 2], 'a group is one stop');
    await page.keyboard.press('Tab');
    assert.deepEqual(await selected(), [4], 'hidden objects are skipped');
    await page.keyboard.press('Shift+Tab');
    assert.deepEqual(await selected(), [1, 2], 'Shift+Tab goes back');
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Shift+Tab');
    assert.deepEqual(await selected(), [4], 'it wraps around');

    // Move, resize, rotate.
    const start = await geo(4);
    await page.keyboard.press('ArrowLeft');
    assert.ok((await geo(4))[0] < start[0], 'arrows move');
    await page.keyboard.press('Alt+Shift+ArrowRight');
    assert.ok((await geo(4))[2] > start[2], 'Alt+arrows resize');
    await page.keyboard.press('Alt+ArrowUp');
    assert.ok((await geo(4))[3] < start[3]);
    await page.keyboard.press('Control+BracketRight');
    assert.equal((await geo(4))[4], '15deg', 'Ctrl+] rotates 15°');
    await page.keyboard.press('Control+Shift+BracketLeft');
    assert.equal((await geo(4))[4], '14deg', 'Ctrl+Shift+[ rotates 1° back');
    // One undo per step.
    await page.locator('#btnUndo').click();
    assert.equal((await geo(4))[4], '15deg');

    // Enter edits the text box.
    await canvas.focus();
    await page.keyboard.press('Escape');
    assert.deepEqual(await selected(), [], 'Escape clears the selection');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    const editor = page.getByRole('textbox', { name: '画布文字编辑' });
    await editor.waitFor();
    await page.keyboard.press('End');
    await page.keyboard.insertText('！');
    await page.keyboard.press('Control+Enter');
    assert.equal(await node(0).textContent(), '标题！');

    // Delete removes the selected object. (The text box is still selected after editing, so
    // two Tabs go group → last object.)
    await canvas.focus();
    assert.deepEqual(await selected(), [0], 'the edited text box stays selected');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    assert.deepEqual(await selected(), [4]);
    await page.keyboard.press('Delete');
    assert.equal(await page.locator('.is-active .sk-canvas [data-object]').count(), 4);

    // Esc with nothing selected, then Tab, moves focus out of the canvas.
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Tab');
    assert.equal(await canvas.evaluate(n => n === document.activeElement), false, 'Esc then Tab leaves the canvas');
    assert.deepEqual(errors, []);
    console.log('Keyboard-only canvas editing: focus, Tab stops, move, resize, rotate, edit, delete and leave passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
