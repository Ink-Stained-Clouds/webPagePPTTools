/* Read a PowerPoint / WPS .pptx file into a SlideKit project.
   Every slide becomes a freeform canvas page. Runs entirely in the browser: the zip is
   inflated with DecompressionStream and the XML parsed with DOMParser, so it works offline.

   SlideKitPPTX.read(arrayBuffer, { name }) → Promise<{ config, warnings }>  */
(function (global) {
  'use strict';

  /* ---------------- zip ----------------
     Reads straight from the File (or Blob): only the directory and the parts asked for are
     loaded, so a 340 MB deck never sits in memory as one buffer. Media are handed out as Blobs
     — an uncompressed entry is just a slice of the file on disk. XML parts are cached. */
  async function unzip(source) {
    const file = source instanceof Blob ? source : new Blob([source]);
    const readAt = async (start, length) => new DataView(await file.slice(start, start + length).arrayBuffer());
    const tailLen = Math.min(file.size, 65557);
    const tail = await readAt(file.size - tailLen, tailLen);
    let eocd = -1;
    for (let i = tailLen - 22; i >= 0; i--) if (tail.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error('不是有效的 .pptx（找不到 zip 目录）');
    const count = tail.getUint16(eocd + 10, true);
    const dirSize = tail.getUint32(eocd + 12, true), dirStart = tail.getUint32(eocd + 16, true);
    const dir = await readAt(dirStart, dirSize);
    const utf8 = new TextDecoder('utf-8');
    const entries = new Map();
    for (let n = 0, p = 0; n < count; n++) {
      if (dir.getUint32(p, true) !== 0x02014b50) throw new Error('zip 目录损坏');
      const method = dir.getUint16(p + 10, true);
      const compSize = dir.getUint32(p + 20, true), rawSize = dir.getUint32(p + 24, true);
      const nameLen = dir.getUint16(p + 28, true), extraLen = dir.getUint16(p + 30, true), commentLen = dir.getUint16(p + 32, true);
      const local = dir.getUint32(p + 42, true);
      const name = utf8.decode(new Uint8Array(dir.buffer, dir.byteOffset + p + 46, nameLen));
      p += 46 + nameLen + extraLen + commentLen;
      entries.set(name, { method, local, compSize, rawSize });
    }
    async function dataStart(entry) {
      if (entry.start == null) {
        const head = await readAt(entry.local, 30);
        entry.start = entry.local + 30 + head.getUint16(26, true) + head.getUint16(28, true);
      }
      return entry.start;
    }
    // The part as a Blob (decompressed if needed). Nothing is kept in memory for stored parts.
    async function blobOf(name, type = '') {
      const entry = entries.get(name);
      if (!entry) return null;
      const start = await dataStart(entry);
      const raw = file.slice(start, start + entry.compSize);
      if (entry.method === 0) return new Blob([raw], { type });
      if (entry.method !== 8) throw new Error(`不支持的压缩方式 ${entry.method}：${name}`);
      const out = await new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
      return type ? new Blob([out], { type }) : out;
    }
    const cache = new Map();
    async function bytesOf(name) {
      if (!entries.has(name)) return null;
      if (!cache.has(name)) cache.set(name, blobOf(name).then(b => b.arrayBuffer()).then(a => new Uint8Array(a)));
      return cache.get(name);
    }
    return { has: name => entries.has(name), bytes: bytesOf, blob: blobOf, size: name => entries.get(name)?.rawSize || entries.get(name)?.compSize || 0,
      text: async name => { const b = await bytesOf(name); return b ? utf8.decode(b) : null; },
      forget: name => cache.delete(name) };
  }

  /* ---------------- xml helpers (match by local name, ignore prefixes) ---------------- */
  const parser = new DOMParser();
  const parse = text => text ? parser.parseFromString(text, 'application/xml') : null;
  const kids = (node, name) => node ? [...node.children].filter(c => c.localName === name) : [];
  const kid = (node, ...path) => { let n = node; for (const name of path) { n = kids(n, name)[0]; if (!n) return null; } return n; };
  const all = (node, name) => node ? [...node.getElementsByTagNameNS('*', name)] : [];
  const attr = (node, name) => node?.getAttribute(name) ?? null;
  const rAttr = (node, name) => node?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', name) || node?.getAttribute('r:' + name) || null;
  const int = (v, d = 0) => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : d; };
  const round = (n, k = 3) => Math.round(n * 10 ** k) / 10 ** k;

  function resolvePath(base, target) {
    if (target.startsWith('/')) return target.slice(1);
    const parts = base.split('/').slice(0, -1);
    for (const seg of target.split('/')) {
      if (seg === '..') parts.pop(); else if (seg !== '.') parts.push(seg);
    }
    return parts.join('/');
  }
  async function rels(zip, part) {
    const dir = part.split('/').slice(0, -1).join('/');
    const file = `${dir}/_rels/${part.split('/').pop()}.rels`;
    const doc = parse(await zip.text(file));
    const map = new Map();
    for (const r of all(doc, 'Relationship')) {
      const external = attr(r, 'TargetMode') === 'External';
      map.set(attr(r, 'Id'), { type: attr(r, 'Type') || '', target: external ? attr(r, 'Target') : resolvePath(part, attr(r, 'Target')), external });
    }
    return map;
  }
  const relOfType = (map, suffix) => [...map.values()].find(r => r.type.endsWith('/' + suffix));

  /* ---------------- colors ---------------- */
  function hexToHsl(hex) {
    const [r, g, b] = [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
    const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
    if (max === min) return [0, 0, l];
    const d = max - min, s = l > .5 ? d / (2 - max - min) : d / (max + min);
    const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [h / 6, s, l];
  }
  function hslToHex([h, s, l]) {
    const f = n => { const k = (n + h * 12) % 12, a = s * Math.min(l, 1 - l); return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0'); };
    return f(0) + f(8) + f(4);
  }
  function makeColorReader(scheme) {
    const alias = { tx1: 'dk1', bg1: 'lt1', tx2: 'dk2', bg2: 'lt2' };
    return function color(fillParent) {
      // fillParent holds one of srgbClr / schemeClr / sysClr / prstClr
      if (!fillParent) return null;
      const c = [...fillParent.children].find(n => ['srgbClr', 'schemeClr', 'sysClr', 'prstClr', 'scrgbClr'].includes(n.localName));
      if (!c) return null;
      let hex = null;
      if (c.localName === 'srgbClr') hex = attr(c, 'val');
      else if (c.localName === 'sysClr') hex = attr(c, 'lastClr') || (attr(c, 'val') === 'window' ? 'FFFFFF' : '000000');
      else if (c.localName === 'schemeClr') hex = scheme[alias[attr(c, 'val')] || attr(c, 'val')] || null;
      else if (c.localName === 'prstClr') hex = { black: '000000', white: 'FFFFFF', red: 'FF0000', blue: '0000FF', green: '008000', yellow: 'FFFF00', gray: '808080' }[attr(c, 'val')] || null;
      if (!hex || !/^[0-9a-f]{6}$/i.test(hex)) return null;
      let hsl = hexToHsl(hex);
      for (const m of c.children) {
        const v = int(attr(m, 'val')) / 100000;
        if (m.localName === 'lumMod') hsl[2] *= v;
        else if (m.localName === 'lumOff') hsl[2] += v;
        else if (m.localName === 'tint') hsl[2] = hsl[2] + (1 - hsl[2]) * (1 - v);
        else if (m.localName === 'shade') hsl[2] *= v;
        else if (m.localName === 'satMod') hsl[1] *= v;
      }
      hsl = [hsl[0], Math.min(1, Math.max(0, hsl[1])), Math.min(1, Math.max(0, hsl[2]))];
      const alpha = kid(c, 'alpha');
      return { hex: '#' + hslToHex(hsl).toLowerCase(), alpha: alpha ? int(attr(alpha, 'val')) / 100000 : 1 };
    };
  }

  /* ---------------- main ---------------- */
  const PRESET_SHAPES = { triangle: 'triangle', diamond: 'diamond', rightArrow: 'arrow', star5: 'star', hexagon: 'hexagon', parallelogram: 'parallelogram',
    trapezoid: 'trapezoid', pentagon: 'pentagon', octagon: 'octagon', rtTriangle: 'rightTriangle', chevron: 'chevron', homePlate: 'homePlate',
    leftArrow: 'leftArrow', upArrow: 'upArrow', downArrow: 'downArrow', plus: 'plus', mathPlus: 'plus', star6: 'star6' };
  const LINE_SHAPES = new Set(['line', 'straightConnector1', 'bentConnector2', 'bentConnector3', 'bentConnector4', 'curvedConnector3']);
  const TRANSITIONS = { fade: 'fade', push: 'slideLeft', cover: 'slideLeft', pull: 'slideRight', wipe: 'wipe', split: 'wipe', zoom: 'zoom', flip: 'flip', cut: 'none', random: 'fade' };
  const MEDIA_LIMIT = 20 * 1024 * 1024;
  const mimeOf = name => ({ png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', svg: 'image/svg+xml',
    mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav' })[name.split('.').pop().toLowerCase()] || '';

  /* A media part as a URL. In the editor (SlideKitMedia present) it is a blob: URL over the
     part's bytes — no base64 copy, and stored parts are read from disk on demand. Elsewhere
     (command-line tools) it is a data: URL as before. */
  async function dataURL(zip, path) {
    const type = mimeOf(path) || 'application/octet-stream';
    const blob = await zip.blob(path, type);
    if (!blob) return '';
    if (global.SlideKitMedia?.fromBlob) return global.SlideKitMedia.fromBlob(blob, type);
    return new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = reject; r.readAsDataURL(blob); });
  }

  async function read(source, { name = '' } = {}) {
    const zip = await unzip(source);
    const warnings = [];
    const warn = msg => { if (!warnings.includes(msg)) warnings.push(msg); };
    const presPart = 'ppt/presentation.xml';
    const pres = parse(await zip.text(presPart));
    if (!pres) throw new Error('缺少 ppt/presentation.xml，不是 PowerPoint 文件');
    const sz = kid(pres.documentElement, 'sldSz');
    const W = int(attr(sz, 'cx'), 12192000), H = int(attr(sz, 'cy'), 6858000);
    // Keep the source page shape: common ratios map to a named aspect, others are kept exactly.
    const ratio = W / H;
    const named = [['16:9', 16 / 9], ['16:10', 1.6], ['4:3', 4 / 3], ['a4', 297 / 210], ['1:1', 1], ['9:16', 9 / 16]].find(([, r]) => Math.abs(r - ratio) < .01);
    const aspect = named ? named[0] : [round(W / 12700), round(H / 12700)];
    const slideWidthPt = W / 12700;
    slideAspectH = H / W;
    const px = pt => round(pt / slideWidthPt * 1000, 1); // design px: 1000 = canvas width
    const presRels = await rels(zip, presPart);
    const core = parse(await zip.text('docProps/core.xml'));
    const brand = all(core, 'title')[0]?.textContent?.trim() || name.replace(/\.pptx$/i, '') || '导入的演示';

    // Layout/master/theme parts are shared; parse each once.
    const partCache = new Map();
    async function part(path) {
      if (!partCache.has(path)) partCache.set(path, (async () => ({ doc: parse(await zip.text(path)), rels: await rels(zip, path) }))());
      return partCache.get(path);
    }
    async function themeOf(masterPath) {
      const master = await part(masterPath);
      const themeRel = relOfType(master.rels, 'theme');
      const theme = themeRel ? await part(themeRel.target) : null;
      const scheme = {};
      const clr = all(theme?.doc, 'clrScheme')[0];
      for (const c of clr ? clr.children : []) {
        const v = kid(c, 'srgbClr') ? attr(kid(c, 'srgbClr'), 'val') : attr(kid(c, 'sysClr'), 'lastClr');
        if (v) scheme[c.localName] = v;
      }
      const fonts = { major: attr(all(theme?.doc, 'majorFont')[0] && kid(all(theme.doc, 'majorFont')[0], 'ea'), 'typeface') || attr(all(theme?.doc, 'majorFont')[0] && kid(all(theme.doc, 'majorFont')[0], 'latin'), 'typeface') || '',
        minor: attr(all(theme?.doc, 'minorFont')[0] && kid(all(theme.doc, 'minorFont')[0], 'ea'), 'typeface') || attr(all(theme?.doc, 'minorFont')[0] && kid(all(theme.doc, 'minorFont')[0], 'latin'), 'typeface') || '' };
      return { scheme, fonts };
    }

    const slideIds = all(pres, 'sldId');
    const slides = [];
    let hidden = 0;
    for (const sid of slideIds) {
      const rel = presRels.get(rAttr(sid, 'id'));
      if (!rel) continue;
      const slidePath = rel.target;
      const slide = await part(slidePath);
      if (attr(slide.doc.documentElement, 'show') === '0') { hidden++; continue; }
      const layoutRel = relOfType(slide.rels, 'slideLayout');
      const layout = layoutRel ? await part(layoutRel.target) : null;
      const masterRel = layout && relOfType(layout.rels, 'slideMaster');
      const master = masterRel ? await part(masterRel.target) : null;
      const { scheme, fonts } = masterRel ? await themeOf(masterRel.target) : { scheme: {}, fonts: {} };
      const color = makeColorReader(scheme);
      const textDefault = '#' + (scheme.dk1 || '000000').toLowerCase();
      slides.push(await readSlide({ zip, slide, slidePath, layout, master, color, fonts, px, W, H, warn, textDefault }));
    }
    if (hidden) warn(`跳过了 ${hidden} 张隐藏幻灯片。`);
    if (!slides.length) throw new Error('文件中没有可导入的幻灯片');
    // Pick the editor theme from the first slide's background brightness.
    const bg = slides[0].fill;
    const light = !bg || hexToHsl(bg.slice(1))[2] > .55;
    return { config: { brand, theme: light ? 'light' : 'dark', transition: 'fade', ...(aspect !== '16:9' ? { aspect } : {}), slides }, warnings };
  }

  /* Placeholder lookup: a slide shape with <p:ph> but no geometry inherits from layout, then master. */
  function placeholderKey(sp) {
    const ph = all(kid(sp, 'nvSpPr') || kid(sp, 'nvPicPr') || sp, 'ph')[0];
    if (!ph) return null;
    return { type: attr(ph, 'type') || 'body', idx: attr(ph, 'idx') };
  }
  function findPlaceholder(doc, key) {
    if (!doc || !key) return null;
    const shapes = all(doc, 'sp');
    const same = s => { const k = placeholderKey(s); return k && k.type === key.type && (key.idx == null || k.idx === key.idx); };
    return shapes.find(same) || shapes.find(s => { const k = placeholderKey(s); return k && k.type === key.type; })
      || (key.idx != null ? shapes.find(s => placeholderKey(s)?.idx === key.idx) : null);
  }

  async function readSlide(ctx) {
    const { slide, layout, master, color, warn } = ctx;
    const root = slide.doc.documentElement;
    const out = { type: 'canvas', title: '', objects: [] };
    // Background: slide, then layout, then master.
    for (const doc of [slide.doc, layout?.doc, master?.doc]) {
      const bgPr = all(doc, 'bgPr')[0];
      if (!bgPr) continue;
      const solid = kid(bgPr, 'solidFill');
      if (solid) { out.fill = color(solid)?.hex; break; }
      const grad = kid(bgPr, 'gradFill');
      if (grad) { out.fill = color(all(grad, 'gs')[0])?.hex; warn('渐变背景已改为纯色。'); break; }
      const blip = all(bgPr, 'blip')[0];
      if (blip) {
        const owner = doc === slide.doc ? slide : doc === layout?.doc ? layout : master;
        const rel = owner.rels.get(rAttr(blip, 'embed'));
        if (rel) out.objects.push({ type: 'image', src: await dataURL(ctx.zip, rel.target), alt: '背景', fit: 'cover', x: 0, y: 0, w: 100, h: 100, layerName: '背景图片', locked: true });
        break;
      }
    }
    const tree = all(root, 'spTree')[0];
    let groupSeq = 0;
    const identity = { ox: 0, oy: 0, sx: 1, sy: 1, cx: 0, cy: 0 };
    async function walk(node, tf, group) {
      for (const child of node.children) {
        const name = child.localName;
        const before = out.objects.length;
        // Remember the source shape id so animations can find the imported object.
        const spid = attr(all(child, 'cNvPr')[0], 'id');
        const tag = () => { for (let k = before; k < out.objects.length; k++) if (out.objects[k]._spid == null) out.objects[k]._spid = spid; };
        if (name === 'sp') { await readShape(ctx, child, tf, group, out); tag(); }
        else if (name === 'cxnSp') { await readShape(ctx, child, tf, group, out, true); tag(); }
        else if (name === 'pic') { await readPicture(ctx, child, tf, group, out); tag(); }
        else if (name === 'graphicFrame') { await readFrame(ctx, child, tf, group, out); tag(); }
        else if (name === 'grpSp') {
          const xfrm = kid(child, 'grpSpPr', 'xfrm');
          const off = kid(xfrm, 'off'), ext = kid(xfrm, 'ext'), chOff = kid(xfrm, 'chOff'), chExt = kid(xfrm, 'chExt');
          const ox = int(attr(off, 'x')), oy = int(attr(off, 'y'));
          const ew = int(attr(ext, 'cx'), 1), eh = int(attr(ext, 'cy'), 1);
          const cw = int(attr(chExt, 'cx'), ew) || 1, chh = int(attr(chExt, 'cy'), eh) || 1;
          // Compose: child EMU → group space → parent space.
          const local = { ox, oy, sx: ew / cw, sy: eh / chh, cx: int(attr(chOff, 'x')), cy: int(attr(chOff, 'y')) };
          const composed = { ox: tf.ox + (local.ox - tf.cx) * tf.sx, oy: tf.oy + (local.oy - tf.cy) * tf.sy, sx: tf.sx * local.sx, sy: tf.sy * local.sy, cx: local.cx, cy: local.cy };
          await walk(child, composed, group || `group-${++groupSeq}`);
          for (let k = before; k < out.objects.length; k++) (out.objects[k]._gspid ||= []).push(spid);
        } else if (name === 'AlternateContent') {
          // Prefer the fallback branch; it holds plain DrawingML for newer features.
          const branch = kid(child, 'Fallback') || kid(child, 'Choice');
          if (branch) await walk(branch, tf, group);
        }
      }
    }
    await walk(tree, identity, null);
    out.title = out.objects.find(o => o.type === 'text' && o._title)?.text?.split('\n')[0]?.slice(0, 40) || '';
    for (const o of out.objects) delete o._title;
    if (!out.title) delete out.title;
    if (!out.fill) delete out.fill;

    // Notes.
    const notesRel = relOfType(slide.rels, 'notesSlide');
    if (notesRel) {
      const notes = parse(await ctx.zip.text(notesRel.target));
      const body = all(notes, 'sp').find(s => placeholderKey(s)?.type === 'body');
      const text = body ? paragraphsText(body) : '';
      if (text.trim()) out.notes = text.trim();
    }
    // Transition.
    const tr = kid(root, 'transition') || all(root, 'transition')[0];
    if (tr) {
      const effect = [...tr.children].find(c => TRANSITIONS[c.localName]);
      if (effect) out.transition = TRANSITIONS[effect.localName];
    }
    importAnimations(root, out, warn);
    for (const o of out.objects) { delete o._spid; delete o._gspid; }
    return out;
  }

  /* PowerPoint animations → SlideKit effects. Each <p:cTn presetClass presetID> under the main
     sequence targets a shape id (<p:spTgt spid>). Click groups follow nodeType clickEffect /
     withEffect / afterEffect. Presets without a close match fall back to a fade of the same class. */
  const ENTRANCE = { 1: 'appear', 10: 'fade', 2: 'up', 3: 'wipeIn', 22: 'wipeIn', 53: 'zoom', 23: 'zoom', 21: 'wipeIn', 16: 'wipeIn', 12: 'up', 42: 'up', 47: 'fromTop', 26: 'zoom' };
  const EMPHASIS = { 6: 'pulse', 8: 'spin', 26: 'pulse', 32: 'pulse', 34: 'shake', 35: 'pulse' };
  const EXIT = { 1: 'fadeOut', 10: 'fadeOut', 2: 'flyOut', 3: 'wipeOut', 22: 'wipeOut', 53: 'zoomOut', 23: 'zoomOut', 21: 'wipeOut' };
  // Fly-in direction (presetSubtype) picks which side it enters from.
  const FLY_FROM = { 1: 'fromTop', 2: 'right', 4: 'up', 8: 'left' };
  let slideAspectH = 9 / 16;
  function importAnimations(root, out, warn) {
    const timing = kid(root, 'timing');
    if (!timing) return;
    const seq = all(timing, 'cTn').find(c => attr(c, 'nodeType') === 'mainSeq');
    if (!seq) return;
    // A shape id maps to its object; a group id maps to every object inside the group.
    const byShape = new Map();
    out.objects.forEach((o, i) => {
      if (o._spid != null) byShape.set(o._spid, [...(byShape.get(o._spid) || []), i]);
      for (const g of o._gspid || []) byShape.set(g, [...(byShape.get(g) || []), i]);
    });
    let order = 0, skipped = 0, matched = 0, iterated = false;
    for (const ctn of all(seq, 'cTn')) {
      const cls = attr(ctn, 'presetClass');
      if (!cls || !['entr', 'emph', 'exit', 'path'].includes(cls)) { if (cls && cls !== 'mediacall') skipped++; continue; }
      const id = int(attr(ctn, 'presetID'));
      const target = all(ctn, 'spTgt')[0];
      const indices = byShape.get(attr(target, 'spid'));
      if (!indices) { skipped++; continue; }
      let anim = cls === 'entr' ? ENTRANCE[id] : cls === 'emph' ? EMPHASIS[id] : EXIT[id];
      // Motion paths ("path" class) become SlideKit path effects: endpoint plus Bézier controls.
      const motion = all(ctn, 'animMotion')[0];
      let pathFx = null;
      if (cls === 'path' || motion) {
        const p = attr(motion, 'path') || '';
        const nums = (p.match(/-?\d*\.?\d+(?:e-?\d+)?/gi) || []).map(Number);
        // Path coordinates are fractions of the slide; SlideKit paths are design pixels (1600 wide).
        const toPx = (x, y) => [Math.round(x * 1600), Math.round(y * 1600 * slideAspectH)];
        if (nums.length >= 4) {
          const end = toPx(nums.at(-2), nums.at(-1));
          pathFx = { anim: 'path', pathX: end[0], pathY: end[1] };
          const c = /C/i.test(p) && nums.length >= 8 ? nums.slice(2, 6) : null;
          if (c) pathFx.pathControls = [...toPx(c[0], c[1]), ...toPx(c[2], c[3])];
        }
      }
      if (cls === 'path' && !pathFx) { skipped++; continue; }
      if (cls === 'entr' && id === 2) anim = FLY_FROM[int(attr(ctn, 'presetSubtype'))] || 'up';
      if (pathFx) anim = 'path';
      else if (!anim) { anim = cls === 'entr' ? 'fade' : cls === 'emph' ? 'pulse' : 'fadeOut'; skipped++; }
      // Word/letter-by-letter text animation plays as one effect on the whole box.
      if (all(ctn, 'iterate')[0]) iterated = true;
      const node = attr(ctn, 'nodeType');
      const trigger = node === 'withEffect' ? 'with' : node === 'afterEffect' ? 'after' : 'click';
      // Inner behaviours include a 1 ms visibility switch; the effect's length is the longest one.
      const durs = all(ctn, 'cTn').map(c => attr(c, 'dur')).filter(d => d && d !== 'indefinite').map(d => int(d)).filter(d => d > 1);
      const dur = durs.length ? Math.max(...durs) : 500;
      const delay = int(attr(kid(kid(ctn, 'stCondLst'), 'cond'), 'delay'), 0);
      ++order;
      indices.forEach((index, k) => {
        const obj = out.objects[index];
        obj.effects ||= [];
        // Group members play together: only the first follows the original trigger.
        obj.effects.push({ anim, trigger: k ? 'with' : trigger, durationMs: Math.min(60000, dur), ...(delay > 0 ? { delayMs: Math.min(60000, delay) } : {}), ...(pathFx || {}), order });
      });
      matched++;
    }
    for (const o of out.objects) { delete o._spid; delete o._gspid; }
    if (skipped) warn('部分少见的动画效果已改为相近的效果。');
    if (iterated) warn('逐字/逐词出现的文字动画改为整段一起出现。');
    void matched;
  }

  /* DrawingML custom geometry → one SVG path scaled into a 100×100 box. Guide formulas (avLst,
     gdLst) are evaluated with the shape's real size, so formula-driven outlines import too. */
  function evalGuides(custGeom, w, h) {
    const env = { w, h, l: 0, t: 0, r: w, b: h, wd2: w / 2, hd2: h / 2, wd4: w / 4, hd4: h / 4, wd8: w / 8, hd8: h / 8, wd3: w / 3, hd3: h / 3, wd6: w / 6, hd6: h / 6, wd10: w / 10, hd10: h / 10, wd12: w / 12, wd32: w / 32,
      hc: w / 2, vc: h / 2, ss: Math.min(w, h), ls: Math.max(w, h), ssd2: Math.min(w, h) / 2, ssd4: Math.min(w, h) / 4, ssd6: Math.min(w, h) / 6, ssd8: Math.min(w, h) / 8, ssd16: Math.min(w, h) / 16, ssd32: Math.min(w, h) / 32,
      cd2: 10800000, cd4: 5400000, cd8: 2700000, '3cd4': 16200000, '3cd8': 8100000, '5cd8': 13500000, '7cd8': 18900000 };
    const val = t => { if (t == null) return 0; if (/^-?\d+(\.\d+)?$/.test(t)) return +t; if (t in env) return env[t]; throw new Error('unknown guide ' + t); };
    const rad = a => a / 60000 * Math.PI / 180;
    const fmla = f => {
      const [op, ...a] = f.trim().split(/\s+/);
      const [x, y, z] = a.map(val);
      switch (op) {
        case '*/': return x * y / z; case '+-': return x + y - z; case '+/': return (x + y) / z; case '?:': return x > 0 ? y : z;
        case 'abs': return Math.abs(x); case 'at2': return Math.atan2(y, x) * 180 / Math.PI * 60000;
        case 'cat2': return x * Math.cos(Math.atan2(z, y)); case 'sat2': return x * Math.sin(Math.atan2(z, y));
        case 'cos': return x * Math.cos(rad(y)); case 'sin': return x * Math.sin(rad(y)); case 'tan': return x * Math.tan(rad(y));
        case 'max': return Math.max(x, y); case 'min': return Math.min(x, y); case 'mod': return Math.hypot(x, y, z);
        case 'pin': return y < x ? x : y > z ? z : y; case 'sqrt': return Math.sqrt(x); case 'val': return x;
        default: throw new Error('unknown formula ' + op);
      }
    };
    for (const list of ['avLst', 'gdLst']) for (const gd of all(kid(custGeom, list), 'gd')) env[attr(gd, 'name')] = fmla(attr(gd, 'fmla') || 'val 0');
    return val;
  }
  function customPath(custGeom, shapeW = 100000, shapeH = 100000) {
    let val;
    try { val = evalGuides(custGeom, shapeW, shapeH); } catch (_) { return null; }
    const parts = [];
    try {
      for (const path of all(custGeom, 'path')) {
        // A path without w/h uses the shape's own coordinate space.
        const pw = int(attr(path, 'w'), 0) || shapeW, ph = int(attr(path, 'h'), 0) || shapeH;
        const sx = v => round(val(v) / pw * 100, 2), sy = v => round(val(v) / ph * 100, 2);
        const pt = n => `${sx(attr(n, 'x'))},${sy(attr(n, 'y'))}`;
        let cur = [0, 0];
        for (const cmd of path.children) {
          const pts = kids(cmd, 'pt');
          if (cmd.localName === 'moveTo') { parts.push(`M${pt(pts[0])}`); cur = [sx(attr(pts[0], 'x')), sy(attr(pts[0], 'y'))]; }
          else if (cmd.localName === 'lnTo') { parts.push(`L${pt(pts[0])}`); cur = [sx(attr(pts[0], 'x')), sy(attr(pts[0], 'y'))]; }
          else if (cmd.localName === 'cubicBezTo' || cmd.localName === 'quadBezTo') {
            parts.push(`${cmd.localName === 'cubicBezTo' ? 'C' : 'Q'}${pts.map(pt).join(' ')}`);
            const last = pts[pts.length - 1]; cur = [sx(attr(last, 'x')), sy(attr(last, 'y'))];
          } else if (cmd.localName === 'close') parts.push('Z');
          else if (cmd.localName === 'arcTo') {
            // Elliptical arc from the current point, by radii and start/sweep angles (60000ths of a degree).
            const wR = val(attr(cmd, 'wR')) / pw * 100, hR = val(attr(cmd, 'hR')) / ph * 100;
            const st = val(attr(cmd, 'stAng')) / 60000 * Math.PI / 180, sw = val(attr(cmd, 'swAng')) / 60000 * Math.PI / 180;
            const cx = cur[0] - wR * Math.cos(st), cy = cur[1] - hR * Math.sin(st);
            const ex = cx + wR * Math.cos(st + sw), ey = cy + hR * Math.sin(st + sw);
            parts.push(`A${round(wR, 2)},${round(hR, 2)} 0 ${Math.abs(sw) > Math.PI ? 1 : 0},${sw > 0 ? 1 : 0} ${round(ex, 2)},${round(ey, 2)}`);
            cur = [ex, ey];
          } else return null;
        }
      }
    } catch (_) { return null; }
    return parts.length ? parts.join(' ') : null;
  }
  function geometry(ctx, xfrm, tf) {
    const off = kid(xfrm, 'off'), ext = kid(xfrm, 'ext');
    if (!off || !ext) return null;
    const x = tf.ox + (int(attr(off, 'x')) - tf.cx) * tf.sx;
    const y = tf.oy + (int(attr(off, 'y')) - tf.cy) * tf.sy;
    const w = int(attr(ext, 'cx')) * tf.sx, h = int(attr(ext, 'cy')) * tf.sy;
    const g = { x: x / ctx.W * 100, y: y / ctx.H * 100, w: Math.max(w / ctx.W * 100, .2), h: Math.max(h / ctx.H * 100, .2) };
    // Clamp into the canvas (the editor and runtime require it).
    g.w = Math.min(100, g.w); g.h = Math.min(100, g.h);
    g.x = Math.min(Math.max(0, g.x), 100 - g.w); g.y = Math.min(Math.max(0, g.y), 100 - g.h);
    for (const k of ['x', 'y', 'w', 'h']) g[k] = round(g[k]);
    const rot = int(attr(xfrm, 'rot')) / 60000;
    if (rot) g.rotation = round(((rot + 180) % 360 + 360) % 360 - 180, 1);
    if (attr(xfrm, 'flipH') === '1') g.flipX = true;
    if (attr(xfrm, 'flipV') === '1') g.flipY = true;
    return g;
  }
  function xfrmOf(ctx, node, spPrName = 'spPr') {
    const own = kid(node, spPrName, 'xfrm') || kid(node, 'xfrm');
    if (own && kid(own, 'off')) return own;
    const key = placeholderKey(node);
    for (const doc of [ctx.layout?.doc, ctx.master?.doc]) {
      const ph = findPlaceholder(doc, key);
      const x = ph && kid(ph, 'spPr', 'xfrm');
      if (x && kid(x, 'off')) return x;
    }
    return null;
  }

  function paragraphsText(sp) {
    const body = kid(sp, 'txBody');
    if (!body) return '';
    return kids(body, 'p').map(p => [...p.children].map(r => r.localName === 'r' || r.localName === 'fld' ? (kid(r, 't')?.textContent || '') : r.localName === 'br' ? '\n' : '').join('')).join('\n');
  }

  // Keep the original font name; the player falls back to a matching built-in stack when the
  // viewer doesn't have it installed.
  function fontFamily(name) {
    if (!name) return undefined;
    if (/^[\w㐀-鿿　-〿＀-￯ .'-]{1,60}$/.test(name) && !/^\+m[jn]-/.test(name)) return name;
    if (/kai|楷/i.test(name)) return 'kai';
    if (/song|宋|serif|times|georgia|仿宋|fangsong|ming/i.test(name)) return 'serif';
    if (/consol|courier|mono|code/i.test(name)) return 'mono';
    return 'sans';
  }

  /* Style inheritance for text: run → paragraph → shape list style → layout/master placeholder → master text styles. */
  function inheritedRunProps(ctx, sp, level = 1) {
    const key = placeholderKey(sp);
    const sources = [];
    for (const doc of [ctx.layout?.doc, ctx.master?.doc]) {
      const ph = findPlaceholder(doc, key);
      if (ph) sources.push(kid(ph, 'txBody', 'lstStyle', `lvl${level}pPr`));
    }
    const styles = all(ctx.master?.doc, 'txStyles')[0];
    if (styles) {
      const which = !key ? 'otherStyle' : ['title', 'ctrTitle'].includes(key.type) ? 'titleStyle' : 'bodyStyle';
      sources.push(kid(styles, which, `lvl${level}pPr`));
    }
    return sources.filter(Boolean);
  }

  async function readShape(ctx, sp, tf, group, out, connector = false) {
    const { color, px, warn } = ctx;
    const spPr = kid(sp, 'spPr');
    const xfrm = xfrmOf(ctx, sp);
    if (!xfrm) return;
    const g = geometry(ctx, xfrm, tf);
    if (!g) return;
    const prst = attr(kid(spPr, 'prstGeom'), 'prst') || (kid(spPr, 'custGeom') ? 'custom' : 'rect');
    const fillNode = spPr && [...spPr.children].find(c => ['solidFill', 'noFill', 'gradFill', 'blipFill', 'pattFill'].includes(c.localName));
    const ln = kid(spPr, 'ln');
    const style = kid(sp, 'style');
    // Fill: explicit, else the shape style's fillRef color (most theme shapes use this).
    let fill, gradient;
    if (fillNode?.localName === 'solidFill') fill = color(fillNode);
    else if (fillNode?.localName === 'gradFill') {
      const stops = all(fillNode, 'gs').map(gs => ({ pos: int(attr(gs, 'pos')), c: color(gs) })).filter(s => s.c).sort((a, b) => a.pos - b.pos);
      if (stops.length >= 2) {
        const ang = int(attr(kid(fillNode, 'lin'), 'ang'), 5400000) / 60000;
        gradient = { from: stops[0].c.hex, to: stops.at(-1).c.hex, angle: round((ang + 90) % 360) };
        if (stops.length > 2) gradient.stops = stops.slice(1, -1).map(s => ({ pos: round(s.pos / 1000, 1), color: s.c.hex }));
        if (kid(fillNode, 'path')) gradient.type = 'radial';
      }
    } else if (!fillNode && style && !connector) {
      const ref = kid(style, 'fillRef');
      if (ref && attr(ref, 'idx') !== '0') fill = color(ref);
    }
    // Picture-filled shape: becomes an image object shaped like the original where possible.
    if (fillNode?.localName === 'blipFill') {
      const blip = all(fillNode, 'blip')[0];
      const rel = blip && ctx.slide.rels.get(rAttr(blip, 'embed'));
      if (rel && /^image\/(png|jpeg|gif|webp)$/.test(mimeOf(rel.target))) {
        const img = { type: 'image', ...g, alt: attr(kid(sp, 'nvSpPr', 'cNvPr'), 'descr') || '', fit: kid(fillNode, 'tile') ? 'cover' : 'fill', src: await dataURL(ctx.zip, rel.target), ...(group ? { group } : {}) };
        const src = kid(fillNode, 'srcRect');
        if (src) {
          const crop = {};
          for (const k of ['l', 't', 'r', 'b']) { const v = int(attr(src, k)) / 1000; if (v > 0) crop[k] = Math.min(95, round(v, 2)); }
          if (Object.keys(crop).length) img.crop = crop;
        }
        if (prst === 'ellipse') img.mask = 'ellipse';
        else if (prst === 'roundRect') img.cornerRadius = Math.min(80, round(Math.min(g.w * 10, g.h * 10 * ctx.H / ctx.W) * .17, 1));
        else if (!['rect', 'custom'].includes(prst)) warn(`图片填充的 ${prst} 形状已改为矩形图片。`);
        out.objects.push(img);
        if (!paragraphsText(sp).trim()) return;
      } else warn('图片填充的形状已改为纯色。');
    }
    const noFill = fillNode?.localName === 'noFill';
    // Line.
    let stroke = null;
    if (ln && !kid(ln, 'noFill')) {
      const c = color(kid(ln, 'solidFill')) || (style ? color(kid(style, 'lnRef')) : null);
      const dash = attr(kid(ln, 'prstDash'), 'val') || 'solid';
      stroke = { color: c?.hex, width: Math.max(1, Math.min(40, px(int(attr(ln, 'w'), 12700) / 12700))), style: /dot/.test(dash) && !/dash/i.test(dash) ? 'dotted' : dash === 'solid' ? 'solid' : 'dashed',
        head: kid(ln, 'headEnd') && attr(kid(ln, 'headEnd'), 'type') !== 'none', tail: kid(ln, 'tailEnd') && attr(kid(ln, 'tailEnd'), 'type') !== 'none' };
    } else if (!ln && style && (connector || LINE_SHAPES.has(prst))) {
      const c = color(kid(style, 'lnRef'));
      if (c) stroke = { color: c.hex, width: 3, style: 'solid' };
    }
    const name = attr(kid(sp, 'nvSpPr', 'cNvPr') || kid(sp, 'nvCxnSpPr', 'cNvPr'), 'name');
    const base = { ...g, ...(group ? { group } : {}) };
    const opacityOf = c => c && c.alpha < 1 ? Math.round(c.alpha * 100) : undefined;

    if (connector || LINE_SHAPES.has(prst)) {
      const line = { type: 'line', x: g.x, y: g.y, w: Math.max(g.w, 1), h: Math.max(g.h, 1), strokeWidth: stroke?.width || 3, ...(group ? { group } : {}) };
      // A line runs corner to corner of its box; flips choose which diagonal.
      if (g.h < .5) line.direction = 'h';
      else if (g.w < .5) line.direction = 'v';
      else line.direction = (!!g.flipX !== !!g.flipY) ? 'up' : 'down';
      if (/bent/.test(prst)) line.lineShape = 'elbow';
      if (stroke?.color) line.strokeColor = stroke.color;
      if (stroke?.style && stroke.style !== 'solid') line.strokeStyle = stroke.style;
      // headEnd is at the start point, tailEnd at the end; flips swap them.
      let start = !!stroke?.head, end = !!stroke?.tail;
      if (g.flipX && line.direction === 'h' || g.flipY && line.direction === 'v') [start, end] = [end, start];
      if (start) line.arrowStart = true;
      if (end) line.arrowEnd = true;
      if (g.rotation) line.rotation = g.rotation;
      out.objects.push(line);
      return;
    }

    const text = paragraphsText(sp);
    const hasText = text.replace(/\n/g, '').trim().length > 0;
    const shapeFill = noFill ? 'none' : fill?.hex;
    const isRect = prst === 'rect' || prst === 'roundRect' || prst === 'snip1Rect' || prst === 'round2SameRect';
    const visibleShape = (shapeFill && shapeFill !== 'none') || gradient || stroke;
    if (!isRect || !hasText) {
      if (visibleShape) {
        const shape = { ...base };
        if (prst === 'ellipse') shape.type = 'ellipse';
        else if (isRect) shape.type = 'rect';
        else if (PRESET_SHAPES[prst]) { shape.type = 'shape'; shape.preset = PRESET_SHAPES[prst]; }
        else if (prst === 'custom' && customPath(kid(spPr, 'custGeom'), int(attr(kid(xfrm, 'ext'), 'cx'), 100000), int(attr(kid(xfrm, 'ext'), 'cy'), 100000))) {
          shape.type = 'shape'; shape.preset = 'custom'; shape.path = customPath(kid(spPr, 'custGeom'), int(attr(kid(xfrm, 'ext'), 'cx'), 100000), int(attr(kid(xfrm, 'ext'), 'cy'), 100000));
        }
        else { shape.type = 'rect'; warn(`部分形状（如 ${prst}）没有对应形状，已改为矩形。`); }
        if (shapeFill) shape.fill = shapeFill;
        if (gradient) shape.gradient = gradient;
        if (stroke) { shape.strokeStyle = stroke.style; shape.strokeWidth = stroke.width; if (stroke.color) shape.strokeColor = stroke.color; }
        if (prst === 'roundRect') shape.cornerRadius = Math.min(80, round(Math.min(g.w * 10, g.h * 10 * ctx.H / ctx.W) * .17, 1));
        if (opacityOf(fill)) shape.opacity = opacityOf(fill);
        if (name) shape.layerName = name.slice(0, 80);
        out.objects.push(shape);
      }
      if (!hasText) return;
    }
    const box = { type: 'text', ...base, text };
    if (name) box.layerName = name.slice(0, 80);
    if (isRect) {
      if (shapeFill && shapeFill !== 'none') box.fill = shapeFill;
      if (gradient) box.gradient = gradient;
      if (stroke) { box.borderStyle = stroke.style; box.borderWidth = Math.min(32, stroke.width); if (stroke.color) box.borderColor = stroke.color; }
      if (prst === 'roundRect') box.cornerRadius = Math.min(80, round(Math.min(g.w * 10, g.h * 10 * ctx.H / ctx.W) * .17, 1));
    } else { delete box.rotation; if (g.rotation) box.rotation = g.rotation; delete box.flipX; delete box.flipY; }
    applyTextFormat(ctx, sp, box);
    const key = placeholderKey(sp);
    if (key && ['title', 'ctrTitle'].includes(key.type)) box._title = true;
    out.objects.push(box);
  }

  /* SlideKit formats a whole text box; take the dominant run's formatting. */
  function applyTextFormat(ctx, sp, box) {
    const { color, px, fonts, textDefault } = ctx;
    const body = kid(sp, 'txBody');
    const bodyPr = kid(body, 'bodyPr');
    const anchor = attr(bodyPr, 'anchor');
    if (anchor === 'ctr') box.verticalAlign = 'middle';
    else if (anchor === 'b') box.verticalAlign = 'bottom';
    else if (!anchor) {
      // Titles anchor to the bottom/middle in most masters when unspecified.
      const key = placeholderKey(sp);
      for (const doc of [ctx.layout?.doc, ctx.master?.doc]) {
        const a = attr(kid(findPlaceholder(doc, key), 'txBody', 'bodyPr'), 'anchor');
        if (a) { if (a === 'ctr') box.verticalAlign = 'middle'; else if (a === 'b') box.verticalAlign = 'bottom'; break; }
      }
    }
    const paragraphs = kids(body, 'p');
    const runs = paragraphs.flatMap(p => kids(p, 'r'));
    // The longest run decides the box's formatting.
    const main = runs.reduce((best, r) => (kid(r, 't')?.textContent.length || 0) > (kid(best, 't')?.textContent.length || 0) ? r : best, runs[0]);
    const firstP = paragraphs.find(p => kids(p, 'r').length) || paragraphs[0];
    const pPr = kid(firstP, 'pPr');
    const level = int(attr(pPr, 'lvl')) + 1;
    const inherited = inheritedRunProps(ctx, sp, level);
    const lstLvl = kid(body, 'lstStyle', `lvl${level}pPr`);
    const chain = [kid(main, 'rPr'), kid(firstP, 'endParaRPr'), kid(pPr, 'defRPr'), kid(lstLvl, 'defRPr'), ...inherited.map(n => kid(n, 'defRPr'))].filter(Boolean);
    const pick = name => { for (const n of chain) { const v = attr(n, name); if (v != null) return v; } return null; };
    const sz = int(pick('sz'), 1800) / 100;
    const scale = int(attr(kid(bodyPr, 'normAutofit'), 'fontScale'), 100000) / 100000;
    box.fontSize = Math.max(8, Math.min(180, px(sz * scale)));
    if (kid(bodyPr, 'normAutofit')) box.autofit = true;
    // Text columns.
    const numCol = int(attr(bodyPr, 'numCol'), 1);
    if (numCol > 1) { box.columns = Math.min(4, numCol); const gap = int(attr(bodyPr, 'spcCol'), 0); if (gap) box.columnGap = Math.min(200, px(gap / 12700)); }
    // WordArt effects on the main run: shadow, glow, outline and reflection.
    const effects = chain.map(n => kid(n, 'effectLst')).find(Boolean);
    const outline = chain.map(n => kid(n, 'ln')).find(n => n && kid(n, 'solidFill'));
    const fx = {};
    const sh = kid(effects, 'outerShdw');
    if (sh) {
      const dist = int(attr(sh, 'dist')) / 12700, dir = int(attr(sh, 'dir')) / 60000 * Math.PI / 180;
      fx.shadow = { x: round(px(dist * Math.cos(dir)), 1), y: round(px(dist * Math.sin(dir)), 1), blur: round(px(int(attr(sh, 'blurRad')) / 12700), 1), color: color(sh)?.hex || '#000000', alpha: color(sh)?.alpha ?? .5 };
    }
    const glow = kid(effects, 'glow');
    if (glow) fx.glow = { size: round(px(int(attr(glow, 'rad')) / 12700), 1), color: color(glow)?.hex || '#ffffff', alpha: color(glow)?.alpha ?? .6 };
    if (kid(effects, 'reflection')) fx.reflection = true;
    if (outline) fx.outline = { width: round(px(int(attr(outline, 'w'), 12700) / 12700), 1), color: color(kid(outline, 'solidFill'))?.hex || '#000000' };
    if (Object.keys(fx).length) box.textEffects = fx;
    if (pick('b') === '1') box.bold = true;
    if (pick('i') === '1') box.italic = true;
    const u = pick('u');
    if (u && u !== 'none') box.underline = true;
    const strike = pick('strike');
    if (strike && strike !== 'noStrike') box.strikethrough = true;
    let c = null;
    for (const n of chain) { c = color(kid(n, 'solidFill')); if (c) break; }
    box.color = c?.hex || textDefault;
    let face = null;
    for (const n of chain) { face = attr(kid(n, 'ea'), 'typeface') || attr(kid(n, 'latin'), 'typeface'); if (face) break; }
    if (face === '+mj-ea' || face === '+mj-lt') face = fonts.major;
    if (face === '+mn-ea' || face === '+mn-lt') face = fonts.minor;
    const family = fontFamily(face);
    if (family) box.fontFamily = family;
    const spc = pick('spc');
    if (spc) box.letterSpacing = Math.max(-8, Math.min(40, px(int(spc) / 100)));
    // Paragraph alignment and spacing come from the paragraph, then inherited levels.
    const pChain = [pPr, lstLvl, ...inherited].filter(Boolean);
    const algn = pChain.map(n => attr(n, 'algn')).find(Boolean);
    if (algn === 'ctr') box.align = 'center';
    else if (algn === 'r') box.align = 'right';
    const lnPct = pChain.map(n => attr(kid(kid(n, 'lnSpc'), 'spcPct'), 'val')).find(Boolean);
    if (lnPct) box.lineHeight = Math.max(1, Math.min(3, round(int(lnPct) / 100000 * 1.2, 2)));
    // Lists: only when every non-empty paragraph is bulleted the same way.
    const filled = paragraphs.filter(p => kids(p, 'r').some(r => kid(r, 't')?.textContent.trim()));
    const kind = p => {
      const own = kid(p, 'pPr');
      if (kid(own, 'buNone')) return '';
      if (kid(own, 'buAutoNum')) return 'number';
      if (kid(own, 'buChar')) return 'bullet';
      const lvl = int(attr(own, 'lvl')) + 1;
      for (const n of [kid(body, 'lstStyle', `lvl${lvl}pPr`), ...inheritedRunProps(ctx, sp, lvl)]) {
        if (!n) continue;
        if (kid(n, 'buNone')) return '';
        if (kid(n, 'buAutoNum')) return 'number';
        if (kid(n, 'buChar')) return 'bullet';
      }
      return '';
    };
    const kinds = new Set(filled.map(kind));
    if (filled.length && kinds.size === 1 && [...kinds][0]) box.listStyle = [...kinds][0];
    // Insets (default 0.1" left/right, 0.05" top/bottom).
    const lIns = int(attr(bodyPr, 'lIns'), 91440);
    box.padding = Math.min(80, Math.max(0, round(px(lIns / 12700), 1)));
    if (!box.padding) delete box.padding;
    // Paragraphs aligned differently from the first one keep their own alignment.
    const alignOf = p => {
      const v = attr(kid(p, 'pPr'), 'algn') || pChain.slice(1).map(n => attr(n, 'algn')).find(Boolean);
      return v === 'ctr' ? 'center' : v === 'r' ? 'right' : v === 'just' ? 'justify' : 'left';
    };
    const boxAlign = box.align || 'left';
    const paraFormats = paragraphs.map(p => alignOf(p) !== boxAlign ? { align: alignOf(p) } : {});
    if (paraFormats.some(p => p.align)) box.paragraphs = paraFormats;
    // Mixed formatting: each run keeps what differs from the box's main format.
    const out = [];
    paragraphs.forEach((p, pi) => {
      if (pi) out.push({ text: '\n' });
      for (const r of p.children) {
        if (r.localName === 'br') { out.push({ text: '\n' }); continue; }
        if (r.localName !== 'r' && r.localName !== 'fld') continue;
        const text = kid(r, 't')?.textContent || '';
        if (!text) continue;
        const rPr = kid(r, 'rPr');
        const run = { text };
        const b = attr(rPr, 'b'), i = attr(rPr, 'i'), u = attr(rPr, 'u'), s = attr(rPr, 'strike');
        if (b != null && (b === '1') !== !!box.bold) run.bold = b === '1';
        if (i != null && (i === '1') !== !!box.italic) run.italic = i === '1';
        if (u != null && (u !== 'none') !== !!box.underline) run.underline = u !== 'none';
        if (s != null && (s !== 'noStrike') !== !!box.strikethrough) run.strikethrough = s !== 'noStrike';
        const rc = color(kid(rPr, 'solidFill'))?.hex;
        if (rc && rc !== box.color) run.color = rc;
        const rs = attr(rPr, 'sz');
        if (rs) { const size = Math.max(8, Math.min(180, px(int(rs) / 100 * scale))); if (size !== box.fontSize) run.fontSize = size; }
        let rf = attr(kid(rPr, 'ea'), 'typeface') || attr(kid(rPr, 'latin'), 'typeface');
        if (rf === '+mj-ea' || rf === '+mj-lt') rf = fonts.major;
        if (rf === '+mn-ea' || rf === '+mn-lt') rf = fonts.minor;
        const ff = fontFamily(rf);
        if (ff && ff !== box.fontFamily) run.fontFamily = ff;
        out.push(run);
      }
    });
    const merged = [];
    for (const run of out) {
      const last = merged[merged.length - 1];
      const key = r => JSON.stringify({ ...r, text: 0 });
      if (last && key(last) === key(run)) last.text += run.text; else merged.push({ ...run });
    }
    if (merged.some(r => Object.keys(r).length > 1) && merged.map(r => r.text).join('') === box.text) box.runs = merged;
  }

  /* A picture part as a data URL the browser can show. PNG/JPEG/GIF/WebP pass through; BMP is
     converted to PNG; EMF/WMF yield their embedded bitmap when they contain one (common for
     pasted screenshots and charts), otherwise nothing. */
  async function pictureData(ctx, path) {
    const mime = mimeOf(path);
    if (/^image\/(png|jpeg|gif|webp)$/.test(mime)) return dataURL(ctx.zip, path);
    const bytes = await ctx.zip.bytes(path);
    if (!bytes) return null;
    const ext = path.split('.').pop().toLowerCase();
    let dib = null;
    if (ext === 'bmp' || ext === 'dib') dib = bytes[0] === 0x42 && bytes[1] === 0x4d ? bytes.subarray(14) : bytes;
    else if (ext === 'emf') dib = largestEmfBitmap(bytes);
    else if (ext === 'wmf') dib = largestWmfBitmap(bytes);
    const url = dib && dibToPNG(dib);
    if (url) return url;
    // No embedded bitmap: draw the vector records (EMF) as SVG, then rasterize so the player accepts it.
    const vector = ext === 'emf' ? emfToSVG(bytes) : ext === 'wmf' ? wmfToSVG(bytes) : null;
    if (vector) { const png = await svgToPNG(vector); if (png) return png; }
    ctx.warn(`有 ${ext.toUpperCase()} 格式的矢量图浏览器无法显示，已留空，请在原文件中另存为 PNG 后替换。`);
    return null;
  }
  /* Vector EMF → SVG. Covers the records PowerPoint/Office charts and clip art mostly use:
     header bounds, window/viewport mapping, pens, brushes, fonts, move/line, rectangles, ellipses,
     polygons and polylines (16- and 32-bit), poly-Béziers, paths (begin/end/fill/stroke) and
     ExtTextOutW text. Unsupported records are skipped, so the result is close but not exact. */
  function emfToSVG(b) {
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    if (v.getUint32(0, true) !== 1 || v.getUint32(40, true) !== 0x464D4520) return null;
    const bounds = [8, 12, 16, 20].map(o => v.getInt32(o, true));
    let win = { x: 0, y: 0, w: 1, h: 1 }, view = { x: 0, y: 0, w: 1, h: 1 }, hasWin = false;
    const objects = [];
    let pen = { color: '#000', width: 1, none: false }, brush = { color: '#fff', none: true }, font = { size: 12, color: '#000' };
    let textColor = '#000', cur = [0, 0], path = null, bkTransparent = true;
    const out = [];
    const color = o => { const c = v.getUint32(o, true); return `#${[c & 255, (c >> 8) & 255, (c >> 16) & 255].map(n => n.toString(16).padStart(2, '0')).join('')}`; };
    const mx = x => hasWin ? (x - win.x) * view.w / win.w + view.x : x;
    const my = y => hasWin ? (y - win.y) * view.h / win.h + view.y : y;
    const style = (fill, stroke) => `fill="${fill && !brush.none ? brush.color : 'none'}" stroke="${stroke && !pen.none ? pen.color : 'none'}" stroke-width="${Math.max(.5, pen.width * Math.abs(view.w / win.w || 1))}"`;
    const points = (o, n, wide) => Array.from({ length: n }, (_, i) => wide ? [mx(v.getInt32(o + i * 8, true)), my(v.getInt32(o + i * 8 + 4, true))] : [mx(v.getInt16(o + i * 4, true)), my(v.getInt16(o + i * 4 + 2, true))]);
    const emit = d => { if (path) path.push(d); else out.push(d); };
    let p = 0;
    while (p + 8 <= b.length) {
      const type = v.getUint32(p, true), size = v.getUint32(p + 4, true);
      if (size < 8 || p + size > b.length) break;
      const r = p + 8;
      switch (type) {
        case 9: win.w = v.getInt32(r, true); win.h = v.getInt32(r + 4, true); hasWin = true; break; // SETWINDOWEXTEX
        case 10: win.x = v.getInt32(r, true); win.y = v.getInt32(r + 4, true); hasWin = true; break; // SETWINDOWORGEX
        case 11: view.w = v.getInt32(r, true); view.h = v.getInt32(r + 4, true); break; // SETVIEWPORTEXTEX
        case 12: view.x = v.getInt32(r, true); view.y = v.getInt32(r + 4, true); break; // SETVIEWPORTORGEX
        case 18: bkTransparent = v.getUint32(r, true) === 1; break; // SETBKMODE
        case 24: textColor = color(r); break; // SETTEXTCOLOR
        case 38: objects[v.getUint32(r, true)] = { kind: 'pen', none: v.getUint32(r + 4, true) === 5, width: v.getInt32(r + 8, true) || 1, color: color(r + 16) }; break; // CREATEPEN
        case 95: objects[v.getUint32(r, true)] = { kind: 'pen', none: (v.getUint32(r + 12, true) & 15) === 5, width: v.getUint32(r + 16, true) || 1, color: color(r + 24) }; break; // EXTCREATEPEN
        case 39: objects[v.getUint32(r, true)] = { kind: 'brush', none: v.getUint32(r + 4, true) === 1, color: color(r + 8) }; break; // CREATEBRUSHINDIRECT
        case 82: objects[v.getUint32(r, true)] = { kind: 'font', size: Math.abs(v.getInt32(r + 4, true)) || 12 }; break; // EXTCREATEFONTINDIRECTW
        case 37: { // SELECTOBJECT (stock objects have the high bit set)
          const id = v.getUint32(r, true);
          if (id & 0x80000000) {
            const s = id & 0x7fffffff;
            if (s === 5) brush = { none: true }; else if (s <= 4) brush = { none: false, color: ['#fff', '#c0c0c0', '#808080', '#404040', '#000'][s] };
            if (s === 8) pen = { none: true, width: 1 }; else if (s === 6 || s === 7) pen = { none: false, width: 1, color: s === 6 ? '#fff' : '#000' };
          } else {
            const o = objects[id];
            if (o?.kind === 'pen') pen = o; else if (o?.kind === 'brush') brush = o; else if (o?.kind === 'font') font = o;
          }
          break;
        }
        case 27: cur = [mx(v.getInt32(r, true)), my(v.getInt32(r + 4, true))]; if (path) path.push(`M${cur.join(',')}`); break; // MOVETOEX
        case 54: { const pt = [mx(v.getInt32(r, true)), my(v.getInt32(r + 4, true))]; if (path) path.push(`L${pt.join(',')}`); else out.push(`<path d="M${cur.join(',')} L${pt.join(',')}" ${style(false, true)}/>`); cur = pt; break; } // LINETO
        case 43: case 42: { // RECTANGLE / ELLIPSE
          const [l, t, rr, bb] = [0, 4, 8, 12].map(o => v.getInt32(r + o, true));
          const x = mx(l), y = my(t), w = mx(rr) - x, h = my(bb) - y;
          emit(type === 43 ? `<rect x="${Math.min(x, x + w)}" y="${Math.min(y, y + h)}" width="${Math.abs(w)}" height="${Math.abs(h)}" ${style(true, true)}/>`
            : `<ellipse cx="${x + w / 2}" cy="${y + h / 2}" rx="${Math.abs(w / 2)}" ry="${Math.abs(h / 2)}" ${style(true, true)}/>`);
          break;
        }
        case 3: case 4: case 86: case 87: case 2: case 88: case 5: case 89: { // POLYGON/POLYLINE/POLYBEZIER (32/16-bit)
          const wide = [3, 4, 2, 5].includes(type);
          const n = v.getUint32(r + 16, true);
          const pts = points(r + 20, n, wide);
          if (!pts.length) break;
          const bez = type === 2 || type === 88 || type === 5 || type === 89;
          const fromCur = type === 5 || type === 89; // POLYBEZIERTO continues from the current point
          let d = fromCur ? `L${cur.join(',')}` : `M${pts[0].join(',')}`;
          const rest = fromCur ? pts : pts.slice(1);
          if (bez) for (let i = 0; i + 2 < rest.length; i += 3) d += ` C${rest[i].join(',')} ${rest[i + 1].join(',')} ${rest[i + 2].join(',')}`;
          else d += rest.map(q => ` L${q.join(',')}`).join('');
          const closed = type === 3 || type === 86;
          if (path) path.push(fromCur ? d.slice(d.indexOf(' ') + 1) : d);
          else out.push(`<path d="${d}${closed ? ' Z' : ''}" ${style(closed, true)}/>`);
          cur = pts[pts.length - 1];
          break;
        }
        case 59: path = []; break; // BEGINPATH
        case 60: break; // ENDPATH
        case 61: if (path) path.push('Z'); break; // CLOSEFIGURE
        case 62: case 63: case 64: // FILLPATH / STROKEANDFILLPATH / STROKEPATH
          if (path?.length) out.push(`<path d="${path.join(' ')}" fill-rule="evenodd" ${style(type !== 64, type !== 62)}/>`);
          path = null;
          break;
        case 84: { // EXTTEXTOUTW
          const tx = mx(v.getInt32(r + 36, true)), ty = my(v.getInt32(r + 40, true));
          const n = v.getUint32(r + 44, true), off = v.getUint32(r + 48, true);
          let s = '';
          for (let i = 0; i < n; i++) s += String.fromCharCode(v.getUint16(p + off + i * 2, true));
          const esc = s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
          if (s.trim()) out.push(`<text x="${tx}" y="${ty}" font-size="${Math.abs(font.size * (view.h / win.h || 1))}" fill="${textColor}" dominant-baseline="hanging" font-family="sans-serif">${esc}</text>`);
          break;
        }
        default: break;
      }
      void bkTransparent;
      if (type === 14) break; // EOF
      p += size;
    }
    if (!out.length) return null;
    const [l, t, rr, bb] = bounds;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${l} ${t} ${Math.max(1, rr - l)} ${Math.max(1, bb - t)}" preserveAspectRatio="none">${out.join('')}</svg>`;
    return 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svg)));
  }
  async function svgToPNG(url, width = 1200) {
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const ratio = (img.naturalHeight || 1) / (img.naturalWidth || 1);
      const canvas = document.createElement('canvas');
      canvas.width = width; canvas.height = Math.max(1, Math.round(width * (Number.isFinite(ratio) && ratio > 0 ? ratio : .75)));
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/png');
    } catch (_) { return null; }
  }
  /* Vector WMF → SVG: window origin/extent, pens, brushes, fonts, rectangles, ellipses, polygons,
     polylines, poly-polygons, move/line and text. Records are 16-bit; coordinates are logical units. */
  function wmfToSVG(b) {
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    let p = 0, bounds = null;
    if (v.getUint32(0, true) === 0x9AC6CDD7) { bounds = [6, 8, 10, 12].map(o => v.getInt16(o, true)); p = 22; }
    p += v.getUint16(p + 2, true) * 2;
    let win = { x: 0, y: 0, w: 0, h: 0 };
    const table = [];
    let pen = { none: false, color: '#000', width: 1 }, brush = { none: false, color: '#fff' }, font = { size: 12 };
    let textColor = '#000', cur = [0, 0];
    const out = [];
    const color = o => `#${[v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2)].map(n => n.toString(16).padStart(2, '0')).join('')}`;
    const addObj = obj => { const i = table.findIndex(x => !x); if (i < 0) table.push(obj); else table[i] = obj; };
    const style = (fill, stroke = true) => `fill="${fill && !brush.none ? brush.color : 'none'}" stroke="${stroke && !pen.none ? pen.color : 'none'}" stroke-width="${Math.max(1, pen.width)}"`;
    const pts = (o, n) => Array.from({ length: n }, (_, i) => [v.getInt16(o + i * 4, true), v.getInt16(o + i * 4 + 2, true)]);
    while (p + 6 <= b.length) {
      const size = v.getUint32(p, true) * 2, fn = v.getUint16(p + 4, true), r = p + 6;
      if (size < 6 || p + size > b.length) break;
      switch (fn) {
        case 0x020B: win.y = v.getInt16(r, true); win.x = v.getInt16(r + 2, true); break; // SETWINDOWORG (y, x)
        case 0x020C: win.h = v.getInt16(r, true); win.w = v.getInt16(r + 2, true); break; // SETWINDOWEXT (y, x)
        case 0x0209: textColor = color(r); break; // SETTEXTCOLOR
        case 0x02FA: addObj({ kind: 'pen', none: v.getUint16(r, true) === 5, width: v.getInt16(r + 2, true) || 1, color: color(r + 6) }); break; // CREATEPENINDIRECT
        case 0x02FC: addObj({ kind: 'brush', none: v.getUint16(r, true) === 1, color: color(r + 2) }); break; // CREATEBRUSHINDIRECT
        case 0x02FB: addObj({ kind: 'font', size: Math.abs(v.getInt16(r, true)) || 12 }); break; // CREATEFONTINDIRECT
        case 0x00F7: case 0x01F9: case 0x0142: case 0x06FF: addObj({ kind: 'other' }); break; // palette/pattern/region objects still take a slot
        case 0x012D: { const o = table[v.getUint16(r, true)]; if (o?.kind === 'pen') pen = o; else if (o?.kind === 'brush') brush = o; else if (o?.kind === 'font') font = o; break; } // SELECTOBJECT
        case 0x01F0: table[v.getUint16(r, true)] = null; break; // DELETEOBJECT
        case 0x0214: cur = [v.getInt16(r + 2, true), v.getInt16(r, true)]; break; // MOVETO (y, x)
        case 0x0213: { const pt = [v.getInt16(r + 2, true), v.getInt16(r, true)]; out.push(`<path d="M${cur.join(',')} L${pt.join(',')}" ${style(false)}/>`); cur = pt; break; } // LINETO
        case 0x041B: case 0x0418: { // RECTANGLE / ELLIPSE (bottom, right, top, left)
          const [bt, rt, tp, lf] = [0, 2, 4, 6].map(o => v.getInt16(r + o, true));
          out.push(fn === 0x041B ? `<rect x="${Math.min(lf, rt)}" y="${Math.min(tp, bt)}" width="${Math.abs(rt - lf)}" height="${Math.abs(bt - tp)}" ${style(true)}/>`
            : `<ellipse cx="${(lf + rt) / 2}" cy="${(tp + bt) / 2}" rx="${Math.abs(rt - lf) / 2}" ry="${Math.abs(bt - tp) / 2}" ${style(true)}/>`);
          break;
        }
        case 0x0324: case 0x0325: { // POLYGON / POLYLINE
          const list = pts(r + 2, v.getInt16(r, true));
          if (list.length) out.push(`<path d="M${list.map(q => q.join(',')).join(' L')}${fn === 0x0324 ? ' Z' : ''}" ${style(fn === 0x0324)}/>`);
          break;
        }
        case 0x0538: { // POLYPOLYGON
          const n = v.getUint16(r, true), counts = Array.from({ length: n }, (_, i) => v.getUint16(r + 2 + i * 2, true));
          let o = r + 2 + n * 2;
          const d = counts.map(k => { const list = pts(o, k); o += k * 4; return `M${list.map(q => q.join(',')).join(' L')} Z`; }).join(' ');
          out.push(`<path d="${d}" fill-rule="evenodd" ${style(true)}/>`);
          break;
        }
        case 0x0521: case 0x0A32: { // TEXTOUT / EXTTEXTOUT
          let s = '', x, y;
          if (fn === 0x0521) { const len = v.getInt16(r, true); for (let i = 0; i < len; i++) s += String.fromCharCode(v.getUint8(r + 2 + i)); const after = r + 2 + len + (len & 1); y = v.getInt16(after, true); x = v.getInt16(after + 2, true); }
          else { y = v.getInt16(r, true); x = v.getInt16(r + 2, true); const len = v.getInt16(r + 4, true), opts = v.getUint16(r + 6, true); const start = r + 8 + (opts & 6 ? 8 : 0); for (let i = 0; i < len; i++) s += String.fromCharCode(v.getUint8(start + i)); }
          // Single-byte text is ANSI; decode as GBK so Chinese text from Chinese Office files reads correctly.
          try { s = new TextDecoder('gbk').decode(Uint8Array.from(s, ch => ch.charCodeAt(0))); } catch (_) { }
          const esc = s.replace(/[&<>]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[ch]));
          if (s.trim()) out.push(`<text x="${x}" y="${y}" font-size="${font.size}" fill="${textColor}" dominant-baseline="hanging" font-family="sans-serif">${esc}</text>`);
          break;
        }
        default: break;
      }
      if (fn === 0) break;
      p += size;
    }
    if (!out.length) return null;
    const box = win.w && win.h ? [win.x, win.y, win.w, win.h] : bounds ? [bounds[0], bounds[1], bounds[2] - bounds[0], bounds[3] - bounds[1]] : null;
    if (!box) return null;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box.join(' ')}" preserveAspectRatio="none">${out.join('')}</svg>`;
    return 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svg)));
  }
  // EMR_STRETCHDIBITS (81) / EMR_BITBLT (76) / EMR_STRETCHBLT (77) records carry a DIB.
  function largestEmfBitmap(b) {
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    let best = null, p = 0;
    while (p + 8 <= b.length) {
      const type = v.getUint32(p, true), size = v.getUint32(p + 4, true);
      if (size < 8 || p + size > b.length) break;
      const offsets = { 81: [48, 52, 56, 60], 76: [84, 88, 92, 96], 77: [100, 104, 108, 112] }[type];
      if (offsets) {
        const [ohdr, chdr, obits, cbits] = offsets.map(o => v.getUint32(p + o, true));
        if (chdr && cbits && ohdr + chdr <= size && obits + cbits <= size) {
          const dib = new Uint8Array(chdr + cbits);
          dib.set(b.subarray(p + ohdr, p + ohdr + chdr), 0);
          dib.set(b.subarray(p + obits, p + obits + cbits), chdr);
          if (!best || dib.length > best.length) best = dib;
        }
      }
      if (type === 14) break; // EMR_EOF
      p += size;
    }
    return best;
  }
  // META_STRETCHDIB (0x0F43) / META_DIBSTRETCHBLT (0x0B41) records in a WMF.
  function largestWmfBitmap(b) {
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    let p = v.getUint32(0, true) === 0x9AC6CDD7 ? 22 : 0; // skip placeable header
    p += v.getUint16(p + 2, true) * 2; // header size in words
    let best = null;
    while (p + 6 <= b.length) {
      const size = v.getUint32(p, true) * 2, fn = v.getUint16(p + 4, true);
      if (size < 6 || p + size > b.length) break;
      const skip = fn === 0x0F43 ? 28 : fn === 0x0B41 ? 26 : 0;
      if (skip) { const dib = b.subarray(p + skip, p + size); if (!best || dib.length > best.length) best = dib; }
      if (fn === 0) break;
      p += size;
    }
    return best;
  }
  // Decode an uncompressed DIB (24/32-bit, or 8/4/1-bit with palette) into a PNG data URL.
  function dibToPNG(dib) {
    try {
      const v = new DataView(dib.buffer, dib.byteOffset, dib.byteLength);
      const hs = v.getUint32(0, true), w = v.getInt32(4, true), hRaw = v.getInt32(8, true), bpp = v.getUint16(14, true), comp = v.getUint32(16, true);
      const h = Math.abs(hRaw);
      if (w <= 0 || h <= 0 || w * h > 40e6 || (comp !== 0 && comp !== 3)) return null;
      const colors = bpp <= 8 ? (v.getUint32(32, true) || 1 << bpp) : 0;
      const pal = hs + (comp === 3 && hs === 40 ? 12 : 0);
      const data = pal + colors * 4;
      const stride = Math.ceil(w * bpp / 32) * 4;
      const canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      const ctx2 = canvas.getContext('2d');
      const img = ctx2.createImageData(w, h);
      for (let y = 0; y < h; y++) {
        const row = data + (hRaw > 0 ? h - 1 - y : y) * stride;
        for (let x = 0; x < w; x++) {
          let r, g, bl, a = 255;
          if (bpp === 24 || bpp === 32) { const o = row + x * (bpp / 8); bl = dib[o]; g = dib[o + 1]; r = dib[o + 2]; if (bpp === 32 && dib[o + 3]) a = dib[o + 3]; }
          else {
            const bit = x * bpp, byte = dib[row + (bit >> 3)], idx = (byte >> (8 - bpp - (bit & 7))) & ((1 << bpp) - 1);
            const o = pal + idx * 4; bl = dib[o]; g = dib[o + 1]; r = dib[o + 2];
          }
          const i = (y * w + x) * 4;
          img.data[i] = r; img.data[i + 1] = g; img.data[i + 2] = bl; img.data[i + 3] = a;
        }
      }
      ctx2.putImageData(img, 0, 0);
      return canvas.toDataURL('image/png');
    } catch (_) { return null; }
  }

  async function readPicture(ctx, pic, tf, group, out) {
    const xfrm = xfrmOf(ctx, pic);
    const g = xfrm && geometry(ctx, xfrm, tf);
    if (!g) return;
    const nv = kid(pic, 'nvPicPr', 'nvPr');
    const blip = all(kid(pic, 'blipFill'), 'blip')[0];
    const name = attr(kid(pic, 'nvPicPr', 'cNvPr'), 'descr') || attr(kid(pic, 'nvPicPr', 'cNvPr'), 'name') || '';
    // Video/audio: <a:videoFile r:link> or <p14:media r:embed>.
    const mediaRef = all(nv, 'media')[0] || all(nv, 'videoFile')[0] || all(nv, 'audioFile')[0];
    if (mediaRef) {
      const id = rAttr(mediaRef, 'embed') || rAttr(mediaRef, 'link');
      const rel = ctx.slide.rels.get(id);
      const kindIsAudio = !!all(nv, 'audioFile')[0] || /audio/.test(mimeOf(rel?.target || ''));
      const media = { type: 'media', kind: kindIsAudio ? 'audio' : 'video', ...g, ...(group ? { group } : {}) };
      delete media.flipX; delete media.flipY;
      if (rel?.external) media.src = rel.target;
      else if (rel) {
        // Always embed so nothing goes missing; very large media make the HTML big, so say so.
        media.src = await dataURL(ctx.zip, rel.target);
        if (ctx.zip.size(rel.target) > MEDIA_LIMIT) ctx.warn(`已嵌入较大的音视频（${rel.target.split('/').pop()}，约 ${Math.round(ctx.zip.size(rel.target) / 1048576)} MB），会一起保存在导出的 HTML 里。`);
      }
      if (name) media.layerName = name.slice(0, 80);
      out.objects.push(media);
      return;
    }
    if (!blip) return;
    const rel = ctx.slide.rels.get(rAttr(blip, 'embed')) || ctx.slide.rels.get(rAttr(blip, 'link'));
    if (!rel) return;
    const img = { type: 'image', ...g, alt: name.slice(0, 200), fit: 'fill', ...(group ? { group } : {}) };
    if (rel.external) img.src = rel.target;
    else {
      // r:embed is the raster picture; for SVG icons Office stores a PNG fallback there.
      img.src = await pictureData(ctx, rel.target) || '';
    }
    const src = kid(kid(pic, 'blipFill'), 'srcRect');
    if (src) {
      const crop = {};
      for (const k of ['l', 't', 'r', 'b']) { const v = int(attr(src, k)) / 1000; if (v > 0) crop[k] = Math.min(95, round(v, 2)); }
      if (Object.keys(crop).length) img.crop = crop;
    }
    const prst = attr(kid(kid(pic, 'spPr'), 'prstGeom'), 'prst');
    if (prst === 'roundRect') img.cornerRadius = Math.min(80, round(Math.min(g.w * 10, g.h * 10 * ctx.H / ctx.W) * .17, 1));
    if (prst === 'ellipse') img.mask = 'ellipse';
    out.objects.push(img);
  }

  /* First worksheet of an .xlsx as a grid of display strings (shared strings, inline strings,
     numbers and booleans; cached formula results are used as-is). Capped at 30×12 cells. */
  async function xlsxRows(buffer) {
    const book = await unzip(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength));
    const shared = all(parse(await book.text('xl/sharedStrings.xml')), 'si').map(si => all(si, 't').map(t => t.textContent).join(''));
    const wbRels = await rels(book, 'xl/workbook.xml');
    const firstSheet = all(parse(await book.text('xl/workbook.xml')), 'sheet')[0];
    const target = (firstSheet && wbRels.get(rAttr(firstSheet, 'id'))?.target) || 'xl/worksheets/sheet1.xml';
    const sheet = parse(await book.text(target));
    if (!sheet) return null;
    const colIndex = ref => [...ref.replace(/\d+/g, '')].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
    const grid = [];
    for (const row of all(sheet, 'row')) {
      const r = int(attr(row, 'r'), grid.length + 1) - 1;
      if (r >= 30) break;
      for (const cell of kids(row, 'c')) {
        const c = colIndex(attr(cell, 'r') || 'A1');
        if (c >= 12) continue;
        const t = attr(cell, 't'), raw = kid(cell, 'v')?.textContent ?? '';
        const value = t === 's' ? shared[int(raw)] ?? '' : t === 'inlineStr' ? all(cell, 't').map(n => n.textContent).join('') : t === 'b' ? (raw === '1' ? 'TRUE' : 'FALSE') : raw;
        (grid[r] ||= [])[c] = String(value);
      }
    }
    const width = Math.max(0, ...grid.map(r => r?.length || 0));
    if (!width || !grid.length) return null;
    const rows = Array.from({ length: grid.length }, (_, r) => Array.from({ length: width }, (_, i) => grid[r]?.[i] ?? ''));
    // Cell styling: bold and fill from the workbook styles, plus merged ranges.
    const styles = parse(await book.text('xl/styles.xml'));
    const fonts = all(kid(styles?.documentElement, 'fonts'), 'font').map(f => !!kid(f, 'b'));
    const fills = all(kid(styles?.documentElement, 'fills'), 'fill').map(f => { const fg = kid(kid(f, 'patternFill'), 'fgColor'); const rgb = attr(fg, 'rgb'); return rgb && /^[0-9a-f]{8}$/i.test(rgb) ? '#' + rgb.slice(2).toLowerCase() : null; });
    const xfs = all(kid(styles?.documentElement, 'cellXfs'), 'xf').map(xf => ({ bold: fonts[int(attr(xf, 'fontId'))], fill: fills[int(attr(xf, 'fillId'))], align: attr(kid(xf, 'alignment'), 'horizontal') }));
    const cells = {};
    for (const row of all(sheet, 'row')) for (const cell of kids(row, 'c')) {
      const ref = attr(cell, 'r') || '';
      const r = int(ref.replace(/\D/g, ''), 0) - 1, c = colIndex(ref);
      if (r < 0 || r >= 30 || c >= 12) continue;
      const xf = xfs[int(attr(cell, 's'))];
      if (!xf) continue;
      const f = {};
      if (xf.bold) f.bold = true;
      if (xf.fill) f.fill = xf.fill;
      if (xf.align === 'center' || xf.align === 'right') f.align = xf.align;
      if (Object.keys(f).length) cells[`${r},${c}`] = f;
    }
    for (const m of all(sheet, 'mergeCell')) {
      const [a, z] = (attr(m, 'ref') || '').split(':');
      if (!a || !z) continue;
      const r0 = int(a.replace(/\D/g, '')) - 1, c0 = colIndex(a), r1 = int(z.replace(/\D/g, '')) - 1, c1 = colIndex(z);
      if (r0 >= 30 || c0 >= 12) continue;
      cells[`${r0},${c0}`] = { ...(cells[`${r0},${c0}`] || {}), ...(r1 > r0 ? { rowspan: Math.min(r1, 29) - r0 + 1 } : {}), ...(c1 > c0 ? { colspan: Math.min(c1, 11) - c0 + 1 } : {}) };
    }
    // Drop empty trailing rows.
    while (rows.length && !rows[rows.length - 1].some(Boolean)) rows.pop();
    return rows.length ? { rows, cells } : null;
  }
  async function readFrame(ctx, frame, tf, group, out) {
    const xfrm = kid(frame, 'xfrm');
    const g = xfrm && geometry(ctx, xfrm, tf);
    if (!g) return;
    delete g.flipX; delete g.flipY;
    const tbl = all(frame, 'tbl')[0];
    if (tbl) {
      // Keep the full grid (merged-away cells stay as empty strings) and record merges and fills per cell.
      const cells = {};
      const rows = kids(tbl, 'tr').map((tr, r) => kids(tr, 'tc').map((tc, c) => {
        const f = {};
        const span = int(attr(tc, 'gridSpan'), 1), rspan = int(attr(tc, 'rowSpan'), 1);
        if (span > 1) f.colspan = span;
        if (rspan > 1) f.rowspan = rspan;
        const tcPr = kid(tc, 'tcPr');
        const fill = ctx.color(kid(tcPr, 'solidFill'))?.hex;
        if (fill) f.fill = fill;
        const algn = attr(kid(kid(kid(tc, 'txBody'), 'p'), 'pPr'), 'algn');
        if (algn === 'ctr') f.align = 'center'; else if (algn === 'r') f.align = 'right';
        const anchor = attr(tcPr, 'anchor');
        if (anchor === 'ctr') f.valign = 'middle'; else if (anchor === 'b') f.valign = 'bottom';
        if (all(tc, 'rPr').some(n => attr(n, 'b') === '1')) f.bold = true;
        const sides = [['lnT', 'top'], ['lnR', 'right'], ['lnB', 'bottom'], ['lnL', 'left']].filter(([tag]) => { const ln = kid(tcPr, tag); return ln && !kid(ln, 'noFill') && int(attr(ln, 'w'), 12700) > 0 && kid(ln, 'solidFill'); });
        if (sides.length) { f.border = sides.length === 4 ? 'all' : sides.map(s => s[1]).join(' '); const bc = ctx.color(kid(kid(tcPr, sides[0][0]), 'solidFill'))?.hex; if (bc) f.borderColor = bc; }
        const color = ctx.color(all(tc, 'rPr').map(n => kid(n, 'solidFill')).find(Boolean))?.hex;
        if (color) f.color = color;
        if (Object.keys(f).length) cells[`${r},${c}`] = f;
        return attr(tc, 'hMerge') === '1' || attr(tc, 'vMerge') === '1' ? '' : paragraphsText(tc);
      }));
      const sizes = all(tbl, 'rPr').map(r => int(attr(r, 'sz'))).filter(Boolean);
      const cols = all(kid(tbl, 'tblGrid'), 'gridCol').map(gc => int(attr(gc, 'w')));
      const heights = kids(tbl, 'tr').map(tr => int(attr(tr, 'h')));
      const obj = { type: 'table', ...g, rows, ...(Object.keys(cells).length ? { cells } : {}), ...(group ? { group } : {}) };
      // Relative column widths / row heights, in 1/1000 of the table.
      const rel = list => { const t = list.reduce((a, b) => a + b, 0); return t ? list.map(v => Math.max(1, Math.round(v / t * 1000))) : null; };
      if (cols.length && new Set(cols).size > 1) obj.colWidths = rel(cols);
      if (heights.length && new Set(heights).size > 1) obj.rowHeights = rel(heights);
      if (sizes.length) obj.fontSize = Math.max(8, Math.min(80, ctx.px(sizes.sort((a, b) => a - b)[sizes.length >> 1] / 100)));
      const first = kid(tbl, 'tblPr');
      if (first && attr(first, 'firstRow') !== '1') obj.header = false;
      out.objects.push(obj);
      return;
    }
    const chartRef = all(frame, 'chart')[0];
    if (chartRef) {
      const rel = ctx.slide.rels.get(rAttr(chartRef, 'id'));
      const doc = rel && parse(await ctx.zip.text(rel.target));
      const plot = all(doc, 'plotArea')[0];
      const kind = plot && [...plot.children].find(c => /Chart$/.test(c.localName));
      if (kind) {
        const grouping = attr(kid(kind, 'grouping'), 'val');
        const chartType = { pieChart: 'pie', pie3DChart: 'pie', ofPieChart: 'pie', doughnutChart: 'doughnut', areaChart: 'area', area3DChart: 'area', scatterChart: 'scatter', bubbleChart: 'bubble', lineChart: 'line', line3DChart: 'line', radarChart: 'radar' }[kind.localName]
          || (/stacked/i.test(grouping || '') ? 'stackedBar' : 'bar');
        if (!/bar|line|area|scatter|pie|doughnut/i.test(kind.localName)) ctx.warn(`图表类型 ${kind.localName} 已改为柱状图。`);
        const series = kids(kind, 'ser').slice(0, 10).map(ser => ({
          ...(kid(ser, 'bubbleSize') ? { sizes: all(kid(ser, 'bubbleSize'), 'pt').sort((a, b) => int(attr(a, 'idx')) - int(attr(b, 'idx'))).map(pt => Number(kid(pt, 'v')?.textContent) || 0) } : {}),
          name: all(kid(ser, 'tx'), 'v')[0]?.textContent || '',
          values: all(kid(ser, 'val') || kid(ser, 'yVal'), 'pt').sort((a, b) => int(attr(a, 'idx')) - int(attr(b, 'idx'))).map(pt => Number(kid(pt, 'v')?.textContent) || 0),
        }));
        const firstSer = kids(kind, 'ser')[0];
        const labels = all(kid(firstSer, 'cat') || kid(firstSer, 'xVal'), 'pt').sort((a, b) => int(attr(a, 'idx')) - int(attr(b, 'idx'))).map(pt => kid(pt, 'v')?.textContent || '');
        const title = all(kid(doc.documentElement, 'chart') || doc, 'title')[0];
        out.objects.push({ type: 'chart', chartType, ...g, labels: labels.length ? labels : series[0]?.values.map((_, i) => String(i + 1)) || [], series,
          ...(title ? { title: all(title, 't').map(t => t.textContent).join('') } : {}), ...(group ? { group } : {}) });
        if (kids(kind, 'ser').length > 10) ctx.warn('图表最多保留 10 个系列。');
        // Axis titles and data labels.
        const axTitle = tag => { const ax = all(plot, tag)[0]; const t = ax && kid(ax, 'title'); return t ? all(t, 't').map(n => n.textContent).join('') : ''; };
        const chartObj = out.objects[out.objects.length - 1];
        const xT = axTitle('catAx') || axTitle('dateAx'), yT = axTitle('valAx');
        if (xT) chartObj.xTitle = xT;
        if (yT) chartObj.yTitle = yT;
        if (all(kind, 'dLbls').some(d => attr(kid(d, 'showVal'), 'val') === '1')) chartObj.dataLabels = true;
        return;
      }
    }
    const smart = all(frame, 'relIds')[0];
    if (smart) {
      // SmartArt text lives in the diagram data part; rebuild it as a SlideKit diagram.
      const rel = ctx.slide.rels.get(rAttr(smart, 'dm'));
      const data = rel && parse(await ctx.zip.text(rel.target));
      const points = all(data, 'pt').filter(pt => !attr(pt, 'type') || attr(pt, 'type') === 'node');
      const lines = points.map(pt => all(pt, 't').map(t => t.textContent).join('').trim()).filter(Boolean);
      if (lines.length) {
        const layoutRel = ctx.slide.rels.get(rAttr(smart, 'lo'));
        const lo = layoutRel ? (await ctx.zip.text(layoutRel.target)) || '' : '';
        const layout = /cycle/i.test(lo) ? 'cycle' : /hierarchy|orgChart/i.test(lo) ? 'hierarchy' : /pyramid/i.test(lo) ? 'pyramid' : /funnel/i.test(lo) ? 'funnel'
          : /venn/i.test(lo) ? 'venn' : /radial|hub/i.test(lo) ? 'radial' : /matrix|grid/i.test(lo) ? 'matrix' : /timeline/i.test(lo) ? 'timeline' : 'process';
        out.objects.push({ type: 'diagram', layout, ...g, text: lines.join('\n'), ...(group ? { group } : {}) });
        ctx.warn('SmartArt 已转换为图示，版式和配色可能与原文件不同。');
        return;
      }
    }
    // Embedded Excel workbook: read its first sheet into an editable table.
    const ole = all(frame, 'oleObj')[0];
    if (ole && /excel|sheet/i.test(attr(ole, 'progId') || '')) {
      const rel = ctx.slide.rels.get(rAttr(ole, 'id'));
      const bytes = rel && await ctx.zip.bytes(rel.target);
      const sheet = bytes && /\.xlsx$/i.test(rel.target) ? await xlsxRows(bytes).catch(() => null) : null;
      if (sheet?.rows.length) {
        out.objects.push({ type: 'table', ...g, rows: sheet.rows, ...(Object.keys(sheet.cells).length ? { cells: sheet.cells } : {}), header: false, ...(group ? { group } : {}) });
        ctx.warn('嵌入的 Excel 表格已转换为可编辑的表格（第一个工作表的数值、加粗、底色、对齐和合并单元格；公式和图表不保留）。');
        return;
      }
    }
    // OLE objects (embedded Excel, Visio…) carry a preview picture; show that.
    const olePic = all(frame, 'blip')[0];
    if (all(frame, 'oleObj')[0] && olePic) {
      const rel = ctx.slide.rels.get(rAttr(olePic, 'embed'));
      const src = rel && await pictureData(ctx, rel.target);
      if (src) {
        out.objects.push({ type: 'image', ...g, src, alt: '嵌入对象预览', fit: 'fill', ...(group ? { group } : {}) });
        ctx.warn('嵌入对象（如 Excel、Visio）已导入为预览图，不能再编辑其内容。');
        return;
      }
    }
    // Unknown frame (SmartArt, OLE…): keep its text so nothing is silently lost.
    const text = all(frame, 't').map(t => t.textContent).join('\n').trim();
    if (text) out.objects.push({ type: 'text', ...g, text, fontSize: 24, color: ctx.textDefault, ...(group ? { group } : {}) });
    else ctx.warn('部分嵌入对象（如 OLE、SmartArt 图形）无法导入。');
  }

  global.SlideKitPPTX = { read };
})(window);
