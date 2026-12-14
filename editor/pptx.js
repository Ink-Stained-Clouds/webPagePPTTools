/* Read a PowerPoint / WPS .pptx file into a SlideKit project.
   Every slide becomes a freeform canvas page. Runs entirely in the browser: the zip is
   inflated with DecompressionStream and the XML parsed with DOMParser, so it works offline.

   SlideKitPPTX.read(arrayBuffer, { name }) → Promise<{ config, warnings }>  */
(function (global) {
  'use strict';

  /* ---------------- zip ---------------- */
  async function unzip(buffer) {
    const bytes = new Uint8Array(buffer);
    const view = new DataView(buffer);
    let eocd = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
      if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('不是有效的 .pptx（找不到 zip 目录）');
    const count = view.getUint16(eocd + 10, true);
    let p = view.getUint32(eocd + 16, true);
    const utf8 = new TextDecoder('utf-8');
    const entries = new Map();
    for (let n = 0; n < count; n++) {
      if (view.getUint32(p, true) !== 0x02014b50) throw new Error('zip 目录损坏');
      const method = view.getUint16(p + 10, true);
      const compSize = view.getUint32(p + 20, true);
      const nameLen = view.getUint16(p + 28, true), extraLen = view.getUint16(p + 30, true), commentLen = view.getUint16(p + 32, true);
      const local = view.getUint32(p + 42, true);
      const name = utf8.decode(bytes.subarray(p + 46, p + 46 + nameLen));
      p += 46 + nameLen + extraLen + commentLen;
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      entries.set(name, { method, data: bytes.subarray(start, start + compSize) });
    }
    const cache = new Map();
    async function bytesOf(name) {
      const entry = entries.get(name);
      if (!entry) return null;
      if (cache.has(name)) return cache.get(name);
      let out;
      if (entry.method === 0) out = entry.data;
      else if (entry.method === 8) {
        const stream = new Blob([entry.data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
        out = new Uint8Array(await new Response(stream).arrayBuffer());
      } else throw new Error(`不支持的压缩方式 ${entry.method}：${name}`);
      cache.set(name, out);
      return out;
    }
    return { has: name => entries.has(name), bytes: bytesOf, size: name => entries.get(name)?.data.length || 0,
      text: async name => { const b = await bytesOf(name); return b ? utf8.decode(b) : null; } };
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

  async function dataURL(zip, path) {
    const b = await zip.bytes(path);
    if (!b) return '';
    const blob = new Blob([b], { type: mimeOf(path) || 'application/octet-stream' });
    return new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = reject; r.readAsDataURL(blob); });
  }

  async function read(buffer, { name = '' } = {}) {
    const zip = await unzip(buffer);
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

  /* DrawingML custom geometry → one SVG path scaled into a 100×100 box. Supports moveTo, lnTo,
     cubicBezTo, quadBezTo, arcTo and close; guide formulas are not evaluated (numbers only). */
  function customPath(custGeom) {
    const parts = [];
    for (const path of all(custGeom, 'path')) {
      const pw = int(attr(path, 'w'), 0) || 1, ph = int(attr(path, 'h'), 0) || 1;
      const pt = n => `${round(int(attr(n, 'x')) / pw * 100, 2)},${round(int(attr(n, 'y')) / ph * 100, 2)}`;
      let cur = [0, 0];
      for (const cmd of path.children) {
        const pts = kids(cmd, 'pt');
        if (pts.some(n => !/^-?\d+$/.test(attr(n, 'x') || '') || !/^-?\d+$/.test(attr(n, 'y') || ''))) return null; // guide names: can't evaluate
        if (cmd.localName === 'moveTo') parts.push(`M${pt(pts[0])}`);
        else if (cmd.localName === 'lnTo') parts.push(`L${pt(pts[0])}`);
        else if (cmd.localName === 'cubicBezTo') parts.push(`C${pts.map(pt).join(' ')}`);
        else if (cmd.localName === 'quadBezTo') parts.push(`Q${pts.map(pt).join(' ')}`);
        else if (cmd.localName === 'close') parts.push('Z');
        else if (cmd.localName === 'arcTo') {
          // Elliptical arc given by radii and start/sweep angles (60000ths of a degree).
          const wR = int(attr(cmd, 'wR')) / pw * 100, hR = int(attr(cmd, 'hR')) / ph * 100;
          const st = int(attr(cmd, 'stAng')) / 60000 * Math.PI / 180, sw = int(attr(cmd, 'swAng')) / 60000 * Math.PI / 180;
          const last = parts.join(' ').match(/(-?[\d.]+),(-?[\d.]+)(?!.*\d)/);
          cur = last ? [+last[1], +last[2]] : cur;
          const cx = cur[0] - wR * Math.cos(st), cy = cur[1] - hR * Math.sin(st);
          const ex = cx + wR * Math.cos(st + sw), ey = cy + hR * Math.sin(st + sw);
          parts.push(`A${round(wR, 2)},${round(hR, 2)} 0 ${Math.abs(sw) > Math.PI ? 1 : 0},${sw > 0 ? 1 : 0} ${round(ex, 2)},${round(ey, 2)}`);
        } else return null;
      }
    }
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

  function fontFamily(name) {
    if (!name) return undefined;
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
        else if (prst === 'custom' && customPath(kid(spPr, 'custGeom'))) { shape.type = 'shape'; shape.preset = 'custom'; shape.path = customPath(kid(spPr, 'custGeom')); }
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
        if (ff && ff !== (box.fontFamily || 'sans')) run.fontFamily = ff;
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
    ctx.warn(`有 ${ext.toUpperCase()} 格式的矢量图浏览器无法显示，已留空，请在原文件中另存为 PNG 后替换。`);
    return null;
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
        if (ctx.zip.size(rel.target) > MEDIA_LIMIT) ctx.warn(`已嵌入较大的音视频（${rel.target.split('/').pop()}，约 ${Math.round(ctx.zip.size(rel.target) / 1048576)} MB），导出的 HTML 会相应变大。`);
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
        const color = ctx.color(all(tc, 'rPr').map(n => kid(n, 'solidFill')).find(Boolean))?.hex;
        if (color) f.color = color;
        if (Object.keys(f).length) cells[`${r},${c}`] = f;
        return attr(tc, 'hMerge') === '1' || attr(tc, 'vMerge') === '1' ? '' : paragraphsText(tc);
      }));
      const sizes = all(tbl, 'rPr').map(r => int(attr(r, 'sz'))).filter(Boolean);
      const obj = { type: 'table', ...g, rows, ...(Object.keys(cells).length ? { cells } : {}), ...(group ? { group } : {}) };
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
        const chartType = { pieChart: 'pie', pie3DChart: 'pie', ofPieChart: 'pie', doughnutChart: 'doughnut', areaChart: 'area', area3DChart: 'area', scatterChart: 'scatter', bubbleChart: 'scatter', lineChart: 'line', line3DChart: 'line', radarChart: 'line' }[kind.localName]
          || (/stacked/i.test(grouping || '') ? 'stackedBar' : 'bar');
        if (!/bar|line|area|scatter|pie|doughnut/i.test(kind.localName)) ctx.warn(`图表类型 ${kind.localName} 已改为柱状图。`);
        const series = kids(kind, 'ser').slice(0, 5).map(ser => ({
          name: all(kid(ser, 'tx'), 'v')[0]?.textContent || '',
          values: all(kid(ser, 'val') || kid(ser, 'yVal'), 'pt').sort((a, b) => int(attr(a, 'idx')) - int(attr(b, 'idx'))).map(pt => Number(kid(pt, 'v')?.textContent) || 0),
        }));
        const firstSer = kids(kind, 'ser')[0];
        const labels = all(kid(firstSer, 'cat') || kid(firstSer, 'xVal'), 'pt').sort((a, b) => int(attr(a, 'idx')) - int(attr(b, 'idx'))).map(pt => kid(pt, 'v')?.textContent || '');
        const title = all(kid(doc.documentElement, 'chart') || doc, 'title')[0];
        out.objects.push({ type: 'chart', chartType, ...g, labels: labels.length ? labels : series[0]?.values.map((_, i) => String(i + 1)) || [], series,
          ...(title ? { title: all(title, 't').map(t => t.textContent).join('') } : {}), ...(group ? { group } : {}) });
        if (kids(kind, 'ser').length > 5) ctx.warn('图表最多保留 5 个系列。');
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
