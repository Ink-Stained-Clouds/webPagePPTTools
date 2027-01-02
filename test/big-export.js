/* A project with big media exports as ONE html file, streamed (no giant string), with the media
   at the end of the file. The exported file opens fast (media decode only when a page needs
   them), turns into the editor without copying media again, re-exports identically, and older
   exports with inline data: URLs still open. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { launch } = require('./browser');
const { readHTML } = require('../editor/portable');

(async () => {
  const browser = await launch({ channel: 'chrome' });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', acceptDownloads: true });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('dialog', d => d.accept());
    await page.goto(pathToFileURL(path.resolve(__dirname, '../editor/editor.html')).href);

    // Three pages; the 20 MB "video" sits on page 3 and an image on page 1.
    const video = Buffer.alloc(20 * 1024 * 1024, 5);
    const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/N2kAAAAASUVORK5CYII=';
    const bigPng = Buffer.concat([Buffer.from(png, 'base64'), Buffer.alloc(12000, 1)]).toString('base64'); // over the inline limit
    const project = { slides: [
      { type: 'canvas', objects: [{ type: 'text', text: '第一页', x: 5, y: 5, w: 30, h: 10 }, { type: 'image', src: 'data:image/png;base64,' + bigPng, x: 50, y: 10, w: 20, h: 20 }] },
      { type: 'canvas', objects: [{ type: 'text', text: '第二页', x: 5, y: 5, w: 30, h: 10 }] },
      { type: 'canvas', objects: [{ type: 'media', kind: 'video', src: 'data:video/mp4;base64,' + video.toString('base64'), x: 10, y: 10, w: 50, h: 50 }] },
    ] };
    await page.locator('#importFile').setInputFiles({ name: 'big.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)) });
    await page.locator('.is-active .sk-object-text').waitFor();

    // Export: one file, media after the scripts, project refers to them by id.
    const pending = page.waitForEvent('download');
    const t0 = Date.now();
    await page.locator('#btnExportHTML').click();
    const download = await pending;
    // Playwright stores downloads under a random name with no extension; browsers only render a
    // file:// page as HTML when it ends in .html, so save a copy with its real name.
    assert.match(download.suggestedFilename(), /\.html$/);
    const file = path.join(require('node:os').tmpdir(), `sk-big-${process.pid}.html`);
    await download.saveAs(file);
    console.log(`export: ${Date.now() - t0} ms, ${Math.round(fs.statSync(file).size / 1048576)} MB`);
    const html = fs.readFileSync(file, 'utf8');
    const projectAt = html.indexOf('id="slidekit-project-v1"'), mediaAt = html.indexOf('id="sk-media-0"'), initAt = html.lastIndexOf('SlideKitPortable.pageMedia');
    assert.ok(projectAt > 0 && mediaAt > initAt && initAt > projectAt, 'media come after the project and the startup script');
    // Real blocks hold base64 up to </script> (the tag text also appears inside the bundled code).
    const blocks = [...html.matchAll(/id="sk-media-(\d+)" data-type="([^"]*)">([A-Za-z0-9+/=]*)<\/script>/g)].map(m => `${m[1]}:${m[2]}`);
    const refs = [...new Set(html.slice(projectAt, html.indexOf('</script>', projectAt)).match(/sk-media:\d+/g) || [])];
    assert.equal(blocks.length, 2, `one block per file (image and video); blocks ${blocks}, refs in project ${refs}`);
    const saved = readHTML(html); // command-line reading turns refs back into data: URLs
    assert.equal(saved.slides[2].objects[0].src, 'data:video/mp4;base64,' + video.toString('base64'), 'the video survives byte for byte');
    assert.equal(saved.slides[0].objects[1].src, 'data:image/png;base64,' + bigPng);

    // Open the exported file: page 1 shows, the video (page 3) is not decoded yet.
    const show = await context.newPage();
    const showErrors = [];
    show.on('pageerror', e => showErrors.push(e.message));
    show.on('dialog', d => d.accept());
    const t1 = Date.now();
    await show.goto(pathToFileURL(file).href);
    await show.locator('.sk-slide.is-active .sk-object-text').waitFor({ timeout: 8000 }).catch(async e => {
      console.log('show state:', JSON.stringify({ errors: showErrors, slides: await show.locator('.sk-slide').count(), active: await show.locator('.sk-slide.is-active').count(),
        text: await show.locator('.sk-object-text').count(), body: (await show.locator('body').innerText()).slice(0, 200) }));
      throw e;
    });
    console.log(`open exported file: ${Date.now() - t1} ms`);
    const state = await show.evaluate(() => ({
      blocks: [...document.querySelectorAll('script[type="application/octet-stream"]')].map(n => n.id + ':' + n.dataset.type),
      img: document.querySelector('.sk-slide.is-active img')?.getAttribute('src')?.slice(0, 40),
      video: document.querySelector('video')?.getAttribute('src')?.slice(0, 40) ?? null,
      slides: document.querySelectorAll('.sk-slide').length,
    }));
    assert.equal(state.blocks.length, 1, 'only the page-1 image has been decoded: ' + JSON.stringify(state));
    assert.match(await show.locator('.sk-slide.is-active img').getAttribute('src'), /^blob:/);
    // Going to page 2 brings page 3's video into range and decodes it.
    await show.keyboard.press('ArrowRight');
    await show.waitForFunction(() => document.querySelector('.sk-page-readout b').textContent === '02');
    await show.waitForFunction(() => document.querySelector('video')?.src.startsWith('blob:'));
    assert.equal(await show.locator('script[type="application/octet-stream"]').count(), 0, 'decoded blocks are dropped from the page');

    // Edit from the show: the editor adopts the same Blobs, then re-exports the same bytes.
    await show.locator('#sk-edit-project').click();
    await show.locator('#btnExportHTML').waitFor();
    await show.locator('#thumbs .thumb-item').nth(2).click();
    assert.match(await show.locator('.is-active video').getAttribute('src'), /^blob:/);
    const again = show.waitForEvent('download');
    await show.locator('#btnExportHTML').click();
    const second = readHTML(fs.readFileSync(await (await again).path(), 'utf8'));
    assert.equal(second.slides[2].objects[0].src, saved.slides[2].objects[0].src, 're-export keeps the video');

    // Reopening the exported HTML in the editor (打开工程) reads media from the file.
    await page.locator('#importFile').setInputFiles(file);
    await page.locator('#thumbs .thumb-item').nth(2).click();
    await page.waitForFunction(() => document.querySelector('.is-active video')?.src.startsWith('blob:'));
    const size = await page.evaluate(async () => (await (await fetch(document.querySelector('.is-active video').src)).blob()).size);
    assert.equal(size, video.length, 'opened export: video intact');

    // An export from before this change (inline data: URLs) still opens.
    const old = html.replace(/"sk-media:1"/, '"data:video/mp4;base64,' + video.toString('base64') + '"').replace(/<script type="application\/octet-stream" id="sk-media-1"[^>]*>[^<]*<\/script>/, '');
    const oldFile = path.join(path.dirname(file), `sk-old-${process.pid}.html`);
    fs.writeFileSync(oldFile, old);
    const legacy = await context.newPage();
    await legacy.goto(pathToFileURL(oldFile).href);
    await legacy.keyboard.press('End');
    await legacy.waitForFunction(() => document.querySelector('video')?.src.startsWith('data:video/mp4'));

    assert.deepEqual(errors, []);
    assert.deepEqual(showErrors, []);
    console.log('Big media: streamed single-file export, lazy decoding, editor hand-off, re-export and old files passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
