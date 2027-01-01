/* PDF / print export. Builds a print document in a hidden frame and opens the browser's
   print dialog ("Save as PDF"). Each slide is rendered on a fixed 1600×900 stage at its
   finished animation state; 3D scenes and videos are captured as still images first.

   SlideKitPDF.open({ config, assets, layout: 'slides'|'handout2'|'handout3'|'handout6'|'notes',
                      range: 'all'|'current'|'1-3,5', current, hidden: false }) */
(function (global) {
  'use strict';
  // The stage is 1600 px wide; its height follows the project's page aspect.
  const STAGE_W = 1600;
  let STAGE_H = 900;
  const stageHeight = config => { const [w, h] = SlideKit.parseAspect(config.aspect); return Math.round(STAGE_W * h / w); };

  function parseRange(range, count, current) {
    if (range === 'current') return [current];
    if (!range || range === 'all') return [...Array(count).keys()];
    const out = new Set();
    for (const part of String(range).split(/[,，\s]+/)) {
      const m = /^(\d+)(?:-(\d+))?$/.exec(part.trim());
      if (!m) continue;
      const a = Math.max(1, +m[1]), b = Math.min(count, +(m[2] || m[1]));
      for (let i = a; i <= b; i++) out.add(i - 1);
    }
    return [...out].sort((x, y) => x - y);
  }

  /* Render every slide off-screen in its finished state and capture live canvases. */
  async function renderSlides(config, indices) {
    STAGE_H = stageHeight(config);
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    Object.assign(frame.style, { position: 'fixed', left: '-10000px', top: '0', width: STAGE_W + 'px', height: STAGE_H + 'px', border: '0' });
    document.body.append(frame);
    const doc = frame.contentDocument;
    // three.js may still be packed (file opened from a compact export): unpack it first.
    const assets = global.SlideKitPortable?.unpackAssets ? await global.SlideKitPortable.unpackAssets(global.SlideKitAssets) : global.SlideKitAssets;
    const theme = config.theme === 'light' ? 'light' : 'dark';
    doc.open();
    doc.write(`<!doctype html><html data-slidekit-theme="${theme}"><head><meta charset="utf-8"><style>${assets.css}
      html,body{margin:0;width:${STAGE_W}px;height:${STAGE_H}px;overflow:hidden}
      .sk-reveal,.sk-entrance,.sk-entrance-pending{opacity:1!important;transform:none!important;visibility:visible!important;transition:none!important;animation:none!important}
      *{transition:none!important;animation:none!important}</style></head><body><div id="host" style="width:${STAGE_W}px;height:${STAGE_H}px"></div></body></html>`);
    doc.close();
    const win = frame.contentWindow;
    for (const [key, src] of [['three', assets.three], ['scene', assets.scene], ['core', assets.core]]) {
      if (!src || (key !== 'core' && !hasScenes(config))) continue;
      const s = doc.createElement('script');
      s.textContent = src;
      doc.head.append(s);
    }
    const pages = [];
    for (const index of indices) {
      const host = doc.getElementById('host');
      host.replaceChildren();
      const deck = win.SlideKit.create(host, { embedded: true, background: 'none', brand: config.brand, masters: config.masters, footer: config.footer, aspect: config.aspect, fonts: config.fonts, theme });
      deck.rebuild([JSON.parse(JSON.stringify(config.slides[index]))], 0);
      // Footer page numbers must count the whole deck, not this one-slide copy.
      const slide = host.querySelector('.sk-slide');
      slide.classList.add('is-active');
      // Let images, fonts and 3D scenes settle.
      await Promise.all([...slide.querySelectorAll('img')].map(img => img.complete ? null : new Promise(r => { img.onload = img.onerror = r; })));
      await doc.fonts?.ready;
      await new Promise(r => setTimeout(r, slide.querySelector('.sk-object-scene3d') ? 700 : 60));
      for (const box of slide.querySelectorAll('.sk-object-scene3d')) {
        const api = box.slidekitScene;
        if (api) { api.playing = false; api.render(); }
      }
      // Swap live media for still images.
      for (const canvas of slide.querySelectorAll('canvas')) {
        try {
          const img = doc.createElement('img');
          img.src = canvas.toDataURL('image/png');
          img.className = canvas.className;
          Object.assign(img.style, { position: 'absolute', inset: '0', width: '100%', height: '100%' });
          canvas.replaceWith(img);
        } catch (_) { /* tainted canvas: keep the fallback label */ }
      }
      for (const video of slide.querySelectorAll('video')) {
        const img = doc.createElement('div');
        img.className = 'sk-print-media';
        img.textContent = video.poster ? '' : '▶ 视频';
        if (video.poster) img.style.backgroundImage = `url("${video.poster}")`;
        video.replaceWith(img);
      }
      // Editor-only views: hidden objects, empty template layers, selection marks.
      slide.querySelectorAll('audio, .sk-3d-bar, .sk-3d-fallback, .sk-object-hidden, .object-resize, .object-rotate, .selection-bounds, .canvas-grid, .canvas-guide, .canvas-ruler').forEach(n => n.remove());
      slide.querySelectorAll('.is-selected, .is-part-selected').forEach(n => n.classList.remove('is-selected', 'is-part-selected'));
      // Footer number for the real position.
      const num = slide.querySelector('.sk-footer-num');
      if (num) num.textContent = `${index + 1} / ${config.slides.length}`;
      slide.dataset.page = String(index + 1).padStart(2, '0');
      pages.push({ index, html: slide.outerHTML, notes: config.slides[index].notes || '' });
    }
    frame.remove();
    return pages;
  }
  const hasScenes = config => [...(config.slides || []), ...(config.masters || [])].some(s => s.objects?.some(o => o?.type === 'scene3d'));

  function escapeHTML(text) { return String(text).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

  function printDocument(config, pages, layout) {
    STAGE_H = stageHeight(config);
    const ratio = STAGE_H / STAGE_W;
    const assets = global.SlideKitAssets;
    const theme = config.theme === 'light' ? 'light' : 'dark';
    const per = { slides: 1, handout2: 2, handout3: 3, handout6: 6, notes: 1 }[layout] || 1;
    const landscape = layout === 'slides';
    // Each slide sits in a box of known width, scaled down from the 1600×900 stage.
    const slideBox = (page, width) => `<div class="pp-slide" style="width:${width}mm;height:${width * ratio}mm">
      <div class="pp-stage" data-slidekit="" style="transform:scale(calc(${width}mm / ${STAGE_W}px))"><div class="sk-deck pp-deck">${page.html}</div></div></div>`;
    const sheets = [];
    if (layout === 'slides') {
      // Fit the slide inside the landscape sheet whatever its aspect.
      const width = Math.min(297, 210 / ratio);
      for (const page of pages) sheets.push(`<section class="pp-sheet pp-full">${slideBox(page, width)}</section>`);
    } else if (layout === 'notes') {
      for (const page of pages) sheets.push(`<section class="pp-sheet pp-notes">${slideBox(page, 170)}<div class="pp-note"><h3>第 ${page.index + 1} 页 · 备注</h3><p>${escapeHTML(page.notes) || '<span class="pp-empty">（无备注）</span>'}</p></div></section>`);
    } else {
      for (let i = 0; i < pages.length; i += per) {
        const group = pages.slice(i, i + per);
        const width = per === 2 ? 150 : per === 3 ? 95 : 88;
        const cells = group.map(p => per === 3
          ? `<div class="pp-row">${slideBox(p, width)}<div class="pp-lines"><span class="pp-no">${p.index + 1}</span>${'<i></i>'.repeat(7)}</div></div>`
          : `<figure class="pp-cell">${slideBox(p, width)}<figcaption>${p.index + 1}</figcaption></figure>`).join('');
        sheets.push(`<section class="pp-sheet pp-handout pp-h${per}"><header>${escapeHTML(config.brand || '')}</header><div class="pp-grid">${cells}</div><footer>${Math.floor(i / per) + 1}</footer></section>`);
      }
    }
    return `<!doctype html><html lang="zh-CN" data-slidekit-theme="${theme}"><head><meta charset="utf-8"><title>${escapeHTML(config.brand || 'SlideKit')}</title>
<style>${assets.css}
@page { size: A4 ${landscape ? 'landscape' : 'portrait'}; margin: 0; }
html, body { margin: 0; background: #fff; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { font: 12px/1.5 "Microsoft YaHei", "PingFang SC", sans-serif; color: #222; }
.pp-sheet { width: ${landscape ? 297 : 210}mm; height: ${landscape ? 210 : 297}mm; box-sizing: border-box; page-break-after: always; break-after: page; overflow: hidden; position: relative; background: #fff; }
.pp-sheet:last-child { page-break-after: auto; break-after: auto; }
.pp-full { display: grid; place-items: center; background: var(--sk-bg); }
.pp-slide { position: relative; overflow: hidden; background: var(--sk-bg); color: var(--sk-fg); border-radius: 1mm; }
.pp-handout .pp-slide, .pp-notes .pp-slide { outline: .3mm solid #bbb; }
.pp-stage { position: absolute; left: 0; top: 0; width: ${STAGE_W}px; height: ${STAGE_H}px; transform-origin: 0 0; }
.pp-deck { position: absolute; inset: 0; overflow: hidden; height: ${STAGE_H}px; }
.pp-deck .sk-slide { height: ${STAGE_H}px; min-height: ${STAGE_H}px; width: ${STAGE_W}px; }
.pp-deck .sk-slide::before { display: none; }
.sk-reveal, .sk-entrance, .sk-entrance-pending { opacity: 1 !important; transform: none !important; visibility: visible !important; }
.sk-print-media { position: absolute; inset: 0; display: grid; place-items: center; background: #111 center/cover no-repeat; color: #fff; font-size: 28px; }
.pp-handout { padding: 12mm 14mm; display: flex; flex-direction: column; }
.pp-handout header, .pp-handout footer { color: #777; font-size: 10px; }
.pp-handout footer { margin-top: auto; text-align: center; }
.pp-grid { flex: 1; display: grid; align-content: start; gap: 8mm; margin-top: 6mm; justify-content: center; }
.pp-h2 .pp-grid { grid-template-columns: 150mm; gap: 14mm; }
.pp-h6 .pp-grid { grid-template-columns: 88mm 88mm; gap: 8mm 6mm; }
.pp-cell { margin: 0; }
.pp-cell figcaption { text-align: center; color: #666; font-size: 10px; margin-top: 1.5mm; }
.pp-row { display: grid; grid-template-columns: 95mm 1fr; gap: 8mm; align-items: start; }
.pp-lines { display: grid; gap: 7mm; padding-top: 2mm; }
.pp-lines i { display: block; border-bottom: .3mm solid #ccc; }
.pp-no { color: #888; font-size: 10px; }
.pp-notes { padding: 16mm 20mm; display: flex; flex-direction: column; align-items: center; gap: 10mm; }
.pp-note { width: 170mm; }
.pp-note h3 { margin: 0 0 3mm; font-size: 13px; color: #444; }
.pp-note p { margin: 0; white-space: pre-wrap; font-size: 13px; line-height: 1.7; }
.pp-empty { color: #aaa; }
@media screen { body { background: #666; } .pp-sheet { margin: 10px auto; box-shadow: 0 2px 10px #0006; } }
</style></head><body>${sheets.join('')}</body></html>`;
  }

  async function open({ config, layout = 'slides', range = 'all', current = 0, onStatus } = {}) {
    const indices = parseRange(range, config.slides.length, current);
    if (!indices.length) throw new Error('页码范围里没有页面');
    onStatus?.(`正在排版 ${indices.length} 页…`);
    const pages = await renderSlides(config, indices);
    const html = printDocument(config, pages, layout);
    // Print from a hidden frame so the editor stays as it is.
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.className = 'pdf-print-frame';
    Object.assign(frame.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0' });
    document.body.append(frame);
    frame.contentDocument.open();
    frame.contentDocument.write(html);
    frame.contentDocument.close();
    const win = frame.contentWindow;
    await Promise.all([...frame.contentDocument.images].map(img => img.complete ? null : new Promise(r => { img.onload = img.onerror = r; })));
    await frame.contentDocument.fonts?.ready;
    onStatus?.('');
    const cleanup = () => setTimeout(() => frame.remove(), 500);
    win.addEventListener('afterprint', cleanup, { once: true });
    win.focus();
    win.print();
    return { frame, html, pages: indices.length };
  }

  /* ---------- Direct PDF download (no print dialog) ----------
     Each sheet of the print document is drawn to a canvas via an SVG foreignObject and embedded
     as a JPEG page. Text becomes part of the image, so it can't be selected, but margins and
     backgrounds come out exactly as designed without any print settings. */
  async function sheetImages(html, onStatus) {
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    Object.assign(frame.style, { position: 'fixed', left: '-20000px', top: '0', width: '1400px', height: '1000px', border: '0' });
    document.body.append(frame);
    const doc = frame.contentDocument;
    doc.open(); doc.write(html); doc.close();
    await Promise.all([...doc.images].map(img => img.complete ? null : new Promise(r => { img.onload = img.onerror = r; })));
    await doc.fonts?.ready;
    const style = [...doc.querySelectorAll('style')].map(s => s.textContent).join('\n');
    const sheets = [...doc.querySelectorAll('.pp-sheet')];
    const out = [];
    for (const [i, sheet] of sheets.entries()) {
      onStatus?.(`正在生成第 ${i + 1} / ${sheets.length} 页…`);
      const { width, height } = sheet.getBoundingClientRect();
      const scale = 2;
      const xhtml = new XMLSerializer().serializeToString(sheet);
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width * scale}" height="${height * scale}"><foreignObject width="${width}" height="${height}" transform="scale(${scale})">`
        + `<div xmlns="http://www.w3.org/1999/xhtml" data-slidekit-theme="${doc.documentElement.dataset.slidekitTheme}"><style>${style.replace(/@media screen[^{]*\{[^}]*\}[^}]*\}/g, '')}</style>${xhtml}</div></foreignObject></svg>`;
      const img = new Image();
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(width * scale); canvas.height = Math.round(height * scale);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0);
      const jpeg = await new Promise(r => canvas.toBlob(r, 'image/jpeg', .92));
      // Text layer: every line of text with its box on the sheet, so the PDF is searchable and copyable.
      const origin = sheet.getBoundingClientRect();
      const words = [];
      const walker = doc.createTreeWalker(sheet, NodeFilter.SHOW_TEXT);
      for (let node; (node = walker.nextNode());) {
        const text = node.data.replace(/\s+/g, ' ');
        if (!text.trim()) continue;
        const range = doc.createRange();
        range.selectNodeContents(node);
        // One entry per visual line: group the character rects by line top.
        const lines = new Map();
        for (let i = 0; i < node.data.length; i++) {
          range.setStart(node, i); range.setEnd(node, i + 1);
          const r = range.getBoundingClientRect();
          if (!r.height) continue;
          // Spaces keep their place inside a line but never start one.
          const key = Math.round(r.top);
          if (/\s/.test(node.data[i]) && !lines.has(key)) continue;
          const line = lines.get(key) || { x: r.left, y: r.top, h: r.height, right: r.right, text: '' };
          line.text += node.data[i]; line.right = Math.max(line.right, r.right); line.x = Math.min(line.x, r.left); line.h = Math.max(line.h, r.height);
          lines.set(key, line);
        }
        for (const l of lines.values()) if (l.text.trim()) words.push({ text: l.text.replace(/\s+/g, ' ').trimEnd(), x: l.x - origin.left, y: l.y - origin.top, w: l.right - l.x, h: l.h });
      }
      out.push({ bytes: new Uint8Array(await jpeg.arrayBuffer()), w: canvas.width, h: canvas.height, mmW: width * 25.4 / 96, mmH: height * 25.4 / 96, words, cssW: width, cssH: height });
    }
    frame.remove();
    return out;
  }
  /* Minimal PDF 1.4 writer: one full-page JPEG per page. */
  function pdfFromImages(images) {
    const enc = new TextEncoder();
    const chunks = [];
    let length = 0;
    const offsets = [];
    const push = data => { const b = typeof data === 'string' ? enc.encode(data) : data; chunks.push(b); length += b.length; };
    push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    const obj = (n, body) => { offsets[n] = length; push(`${n} 0 obj\n`); body(); push('\nendobj\n'); };
    const pageIds = images.map((_, i) => 3 + i * 3);
    // Shared invisible-text font: Adobe's standard Chinese CID font, supplied by every PDF reader,
    // addressed by UCS-2 code points so any Chinese or Latin text can be written as hex.
    const fontId = 3 + images.length * 3, descId = fontId + 1, cidId = fontId + 2;
    obj(1, () => push('<< /Type /Catalog /Pages 2 0 R >>'));
    obj(2, () => push(`<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(' ')}] /Count ${images.length} >>`));
    images.forEach((im, i) => {
      const page = 3 + i * 3, content = page + 1, image = page + 2;
      const pw = im.mmW * 72 / 25.4, ph = im.mmH * 72 / 25.4;
      obj(page, () => push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw.toFixed(2)} ${ph.toFixed(2)}] /Resources << /XObject << /Im${i} ${image} 0 R >> /Font << /F1 ${fontId} 0 R >> >> /Contents ${content} 0 R >>`));
      // Invisible text (render mode 3) laid over the picture, each line stretched to its box.
      const k = pw / (im.cssW || pw);
      const hex = s => [...s].map(ch => { const c = ch.codePointAt(0); return c > 0xffff ? '' : c.toString(16).padStart(4, '0'); }).join('');
      const text = (im.words || []).map(wd => {
        const size = Math.max(1, wd.h * k * .85), x = wd.x * k, y = ph - (wd.y + wd.h * .82) * k;
        const natural = size * [...wd.text].length; // CJK glyphs are ~1 em wide
        const hz = Math.max(1, Math.min(1000, wd.w * k / natural * 100));
        return `BT 3 Tr /F1 ${size.toFixed(2)} Tf ${hz.toFixed(1)} Tz 1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm <${hex(wd.text)}> Tj ET`;
      }).join('\n');
      const draw = `q ${pw.toFixed(2)} 0 0 ${ph.toFixed(2)} 0 0 cm /Im${i} Do Q\n${text}`;
      const drawBytes = enc.encode(draw);
      obj(content, () => { push(`<< /Length ${drawBytes.length} >>\nstream\n`); push(drawBytes); push('\nendstream'); });
      obj(image, () => { push(`<< /Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.bytes.length} >>\nstream\n`); push(im.bytes); push('\nendstream'); });
    });
    // Identity-H: each 2-byte code is a glyph id equal to the character's code point. Only the
    // ToUnicode map matters (text is invisible), so copy/search return the original characters.
    const used = [...new Set(images.flatMap(im => (im.words || []).flatMap(w => [...w.text].map(ch => ch.codePointAt(0)).filter(c => c <= 0xffff))))].sort((a, b) => a - b);
    const h4 = n => n.toString(16).padStart(4, '0');
    const ranges = [];
    for (let i = 0; i < used.length; i += 100) ranges.push(`${Math.min(100, used.length - i)} beginbfchar\n${used.slice(i, i + 100).map(c => `<${h4(c)}> <${h4(c)}>`).join('\n')}\nendbfchar`);
    const cmap = `/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /SlideKit-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n${ranges.join('\n')}\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend`;
    const toUni = cidId + 1;
    obj(fontId, () => push(`<< /Type /Font /Subtype /Type0 /BaseFont /SlideKitText /Encoding /Identity-H /DescendantFonts [${cidId} 0 R] /ToUnicode ${toUni} 0 R >>`));
    obj(descId, () => push('<< /Type /FontDescriptor /FontName /SlideKitText /Flags 4 /FontBBox [0 -200 1000 800] /ItalicAngle 0 /Ascent 800 /Descent -200 /CapHeight 700 /StemV 80 >>'));
    obj(cidId, () => push(`<< /Type /Font /Subtype /CIDFontType2 /BaseFont /SlideKitText /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${descId} 0 R /DW 1000 /CIDToGIDMap /Identity >>`));
    const cmapBytes = enc.encode(cmap);
    obj(toUni, () => { push(`<< /Length ${cmapBytes.length} >>\nstream\n`); push(cmapBytes); push('\nendstream'); });
    const xref = length;
    const count = toUni + 1;
    push(`xref\n0 ${count}\n0000000000 65535 f \n`);
    for (let n = 1; n < count; n++) push(`${String(offsets[n]).padStart(10, '0')} 00000 n \n`);
    push(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
    return new Blob(chunks, { type: 'application/pdf' });
  }
  async function download({ config, layout = 'slides', range = 'all', current = 0, onStatus } = {}) {
    const indices = parseRange(range, config.slides.length, current);
    if (!indices.length) throw new Error('页码范围里没有页面');
    onStatus?.(`正在排版 ${indices.length} 页…`);
    const pages = await renderSlides(config, indices);
    const images = await sheetImages(printDocument(config, pages, layout), onStatus);
    onStatus?.('');
    return { blob: pdfFromImages(images), pages: images.length };
  }

  global.SlideKitPDF = { open, download, pdfFromImages, parseRange, printDocument, renderSlides };
})(window);
