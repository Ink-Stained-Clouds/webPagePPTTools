/* ============================================================
   SlideKit v1.1 · 模块化 HTML 幻灯片框架
   提取并模块化自 ai-image-beta.html（AI IMAGE · 媒体评述与作文素材）
   ============================================================
   声明式用法：

     SlideKit.render({
       brand: 'MY DECK',
       theme: 'dark',            // 'dark' | 'light'
       transition: 'fade',       // 全局翻页切换：fade|rise|slideLeft|slideRight|zoom|flip|wipe|none
       slides: [ {type:'cover', ...}, {type:'cards', ...} ]
     });

   编程式用法：

     const deck = SlideKit.create(el, { embedded:true });
     deck.add / insert / replace / remove / move / rebuild
     deck.next / prev / goTo / show / setOption / setBrand

   版式：cover section cards split angles steps quote gallery table
         thankyou custom（见 README）
   每个条目可带 detail（悬浮放大）与 anim（入场动画：up|fade|left|right|zoom|none），
   每页可带 transition 覆盖全局切换。
   ============================================================ */
(function (global) {
  'use strict';

  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const reducedMotion = global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* Preset outlines in a 100×100 box. SVG (not clip-path) so strokes follow the outline. */
  const SHAPE_PRESETS = {
    triangle: '50,4 96,96 4,96',
    diamond: '50,3 97,50 50,97 3,50',
    arrow: '3,32 62,32 62,8 97,50 62,92 62,68 3,68',
    star: '50,4 61,38 97,38 68,59 79,94 50,73 21,94 32,59 3,38 39,38',
    hexagon: '26,5 74,5 97,50 74,95 26,95 3,50',
    parallelogram: '25,5 97,5 75,95 3,95',
    trapezoid: '22,5 78,5 97,95 3,95',
    pentagon: '50,3 97,38 79,95 21,95 3,38',
    octagon: '30,3 70,3 97,30 97,70 70,97 30,97 3,70 3,30',
    rightTriangle: '3,3 3,97 97,97',
    chevron: '3,5 70,5 97,50 70,95 3,95 30,50',
    homePlate: '3,5 75,5 97,50 75,95 3,95',
    leftArrow: '97,32 38,32 38,8 3,50 38,92 38,68 97,68',
    upArrow: '32,97 32,38 8,38 50,3 92,38 68,38 68,97',
    downArrow: '32,3 32,62 8,62 50,97 92,62 68,62 68,3',
    plus: '35,3 65,3 65,35 97,35 97,65 65,65 65,97 35,97 35,65 3,65 3,35 35,35',
    star6: '50,3 62,28 92,28 74,50 92,72 62,72 50,97 38,72 8,72 26,50 8,28 38,28',
  };
  /* Two-stop linear gradient: { from, to, angle } with CSS colors and degrees (0 = upward). */
  function gradientOf(obj) {
    const g = obj?.gradient;
    if (!g || typeof g.from !== 'string' || typeof g.to !== 'string' || !g.from.trim() || !g.to.trim()) return null;
    // Optional extra stops between from/to: [{ pos: 0–100, color }].
    const mids = Array.isArray(g.stops) ? g.stops.filter(s => s && Number.isFinite(s.pos) && typeof s.color === 'string' && s.color.trim()).map(s => ({ pos: clamp(s.pos, 0, 100), color: s.color })).sort((a, b) => a.pos - b.pos) : [];
    return { from: g.from, to: g.to, mids, angle: Number.isFinite(g.angle) ? ((g.angle % 360) + 360) % 360 : 180, radial: g.type === 'radial' };
  }
  /* crop: {l,t,r,b} percent trimmed from each source edge; the rest of the image fills the box. */
  function cropValues(crop) {
    const c = k => clamp(Number.isFinite(crop?.[k]) ? crop[k] : 0, 0, 95);
    const l = c('l'), t = c('t');
    return { l, t, r: Math.min(c('r'), 99 - l), b: Math.min(c('b'), 99 - t) };
  }
  function applyImageCrop(img, crop) {
    const { l, t, r, b } = cropValues(crop);
    if (!(l || t || r || b)) {
      if (img.dataset.cropped) {
        for (const key of ['position', 'objectFit', 'maxWidth', 'width', 'height', 'left', 'top']) img.style[key] = '';
        delete img.dataset.cropped;
        if (img.dataset.fit) img.style.objectFit = img.dataset.fit;
      }
      return;
    }
    if (!img.dataset.cropped) { img.dataset.cropped = '1'; img.dataset.fit = img.style.objectFit; }
    const vw = 100 - l - r, vh = 100 - t - b;
    Object.assign(img.style, { position: 'absolute', objectFit: 'fill', maxWidth: 'none',
      width: `${10000 / vw}%`, height: `${10000 / vh}%`, left: `${-l * 100 / vw}%`, top: `${-t * 100 / vh}%` });
  }
  const gradientStops = g => [`${g.from} 0%`, ...g.mids.map(s => `${s.color} ${s.pos}%`), `${g.to} 100%`].join(', ');
  const cssGradient = g => g.radial ? `radial-gradient(circle at center, ${gradientStops(g)})` : `linear-gradient(${g.angle}deg, ${gradientStops(g)})`;
  function presetShape(obj) {
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('class', 'sk-object-shape sk-shape-svg');
    svg.setAttribute('viewBox', '0 0 100 100');
    svg.setAttribute('preserveAspectRatio', 'none');
    // A free-form shape carries its own outline as an SVG path in a 100×100 box.
    const custom = obj.preset === 'custom' && typeof obj.path === 'string' && /^[MmLlHhVvCcSsQqTtAaZz0-9.,\s+-eE]+$/.test(obj.path);
    const poly = document.createElementNS(svgNS, custom ? 'path' : 'polygon');
    if (custom) { poly.setAttribute('d', obj.path); if (obj.fillRule === 'evenodd') poly.setAttribute('fill-rule', 'evenodd'); }
    else poly.setAttribute('points', SHAPE_PRESETS[obj.preset] || SHAPE_PRESETS.triangle);
    poly.style.fill = obj.fill === 'none' ? 'none' : obj.fill || 'var(--sk-cyan)';
    const grad = gradientOf(obj);
    if (grad) {
      const id = `sk-grad-${++svgSeq}`;
      const def = document.createElementNS(svgNS, grad.radial ? 'radialGradient' : 'linearGradient');
      def.id = id;
      if (!grad.radial) def.setAttribute('gradientTransform', `rotate(${grad.angle - 90} .5 .5)`);
      for (const [offset, color] of [[0, grad.from], ...grad.mids.map(s => [s.pos / 100, s.color]), [1, grad.to]]) {
        const stop = document.createElementNS(svgNS, 'stop');
        stop.setAttribute('offset', offset);
        stop.style.stopColor = color;
        def.append(stop);
      }
      const defs = document.createElementNS(svgNS, 'defs');
      defs.append(def);
      svg.append(defs);
      poly.style.fill = `url(#${id})`;
    }
    if (['solid', 'dashed', 'dotted'].includes(obj.strokeStyle)) {
      const width = clamp(Number.isFinite(obj.strokeWidth) ? obj.strokeWidth : 6, 1, 40);
      poly.style.stroke = typeof obj.strokeColor === 'string' ? obj.strokeColor : 'var(--sk-fg)';
      // Stroke width is set in screen pixels so it stays even when the box is stretched.
      poly.style.strokeWidth = `${width / 10}cqw`;
      poly.setAttribute('vector-effect', 'non-scaling-stroke');
      poly.style.strokeLinejoin = 'round';
      if (obj.strokeStyle === 'dashed') poly.style.strokeDasharray = `${width * 0.3}cqw ${width * 0.2}cqw`;
      if (obj.strokeStyle === 'dotted') { poly.style.strokeDasharray = `0 ${width * 0.2}cqw`; poly.style.strokeLinecap = 'round'; }
    }
    svg.append(poly);
    return svg;
  }

  /* Page aspect: [w, h]. Canvas units are 100*w by 100*h so SVG geometry stays undistorted. */
  let ASPECT = [16, 9];
  const ASPECTS = { '16:9': [16, 9], '4:3': [4, 3], '16:10': [16, 10], 'a4': [297, 210], '1:1': [1, 1], '9:16': [9, 16] };
  function parseAspect(v) {
    if (Array.isArray(v) && v.length === 2 && v.every(n => Number.isFinite(n) && n > 0)) return v;
    if (typeof v === 'string' && ASPECTS[v]) return ASPECTS[v];
    const m = typeof v === 'string' && /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(v);
    return m ? [+m[1], +m[2]] : [16, 9];
  }
  function setAspect(a) { ASPECT = Array.isArray(a) && a.length === 2 && a.every(n => Number.isFinite(n) && n > 0) ? a : [16, 9]; }
  /* SVG drawn in canvas units: the canvas follows the page aspect, so geometry stays undistorted
     and one unit equals one design pixel. */
  const svgNS = 'http://www.w3.org/2000/svg';
  let svgSeq = 0;
  function svgNode(tag, attrs, style) {
    const node = document.createElementNS(svgNS, tag);
    for (const [k, v] of Object.entries(attrs || {})) node.setAttribute(k, v);
    if (style) Object.assign(node.style, style);
    return node;
  }
  function unitSvg(w, h, cls) {
    const svg = svgNode('svg', { class: cls, viewBox: `0 0 ${w * ASPECT[0]} ${h * ASPECT[1]}`, preserveAspectRatio: 'none' });
    return svg;
  }
  const OBJECT_TYPES = ['text', 'image', 'rect', 'ellipse', 'shape', 'scene3d', 'line', 'table', 'chart', 'diagram', 'media', 'ink'];
  const finite = (v, fallback, lo, hi) => clamp(Number.isFinite(v) ? v : fallback, lo, hi);

  /* Line endpoints in canvas percent. Connected ends attach to the edge of the target object
     facing the other end, so connectors follow objects whenever the slide re-renders. */
  function lineGeometry(obj, rects) {
    const w = finite(obj.w, 30, 1, 100), h = finite(obj.h, 20, 1, 100);
    const x = finite(obj.x, 10, 0, 100 - w), y = finite(obj.y, 10, 0, 100 - h);
    const dir = obj.direction;
    let a = dir === 'h' ? [x, y + h / 2] : dir === 'v' ? [x + w / 2, y] : dir === 'up' ? [x, y + h] : [x, y];
    let b = dir === 'h' ? [x + w, y + h / 2] : dir === 'v' ? [x + w / 2, y + h] : dir === 'up' ? [x + w, y] : [x + w, y + h];
    // Explicit endpoints (set by dragging a line end) win over the box + direction.
    const pt = v => Array.isArray(v) && v.length === 2 && v.every(Number.isFinite) ? [clamp(v[0], 0, 100), clamp(v[1], 0, 100)] : null;
    if (pt(obj.start)) a = pt(obj.start);
    if (pt(obj.end)) b = pt(obj.end);
    const from = obj.fromId && rects.get(obj.fromId), to = obj.toId && rects.get(obj.toId);
    const center = r => [r.x + r.w / 2, r.y + r.h / 2];
    const edge = (r, toward) => {
      const [cx, cy] = center(r);
      const dx = (toward[0] - cx) * ASPECT[0], dy = (toward[1] - cy) * ASPECT[1];
      if (!dx && !dy) return [cx, cy];
      const t = Math.min(dx ? r.w * ASPECT[0] / 2 / Math.abs(dx) : Infinity, dy ? r.h * ASPECT[1] / 2 / Math.abs(dy) : Infinity, 1);
      return [cx + dx * t / ASPECT[0], cy + dy * t / ASPECT[1]];
    };
    if (from || to) {
      const aim = [from ? center(from) : a, to ? center(to) : b];
      if (from) a = edge(from, aim[1]);
      if (to) b = edge(to, aim[0]);
    }
    let bx = Math.min(a[0], b[0]), by = Math.min(a[1], b[1]);
    let bw = Math.abs(a[0] - b[0]), bh = Math.abs(a[1] - b[1]);
    if (bw < 1) { bx = clamp(bx - (1 - bw) / 2, 0, 99); bw = 1; }
    if (bh < 1) { by = clamp(by - (1 - bh) / 2, 0, 99); bh = 1; }
    return { x: bx, y: by, w: bw, h: bh, a, b };
  }
  function lineSvg(obj, g) {
    const svg = unitSvg(g.w, g.h, 'sk-line-svg');
    const p = ([px, py]) => [(px - g.x) * ASPECT[0], (py - g.y) * ASPECT[1]];
    const [x1, y1] = p(g.a), [x2, y2] = p(g.b);
    let d = `M${x1},${y1} L${x2},${y2}`;
    if (obj.lineShape === 'elbow') {
      d = Math.abs(x2 - x1) >= Math.abs(y2 - y1)
        ? `M${x1},${y1} H${(x1 + x2) / 2} V${y2} H${x2}` : `M${x1},${y1} V${(y1 + y2) / 2} H${x2} V${y2}`;
    }
    const color = typeof obj.strokeColor === 'string' && obj.strokeColor ? obj.strokeColor : 'var(--sk-fg)';
    const width = finite(obj.strokeWidth, 4, 1, 40);
    const path = svgNode('path', { d, fill: 'none' }, { stroke: color, strokeWidth: width, strokeLinecap: 'round', strokeLinejoin: 'round' });
    if (obj.strokeStyle === 'dashed') path.style.strokeDasharray = `${width * 3} ${width * 2}`;
    if (obj.strokeStyle === 'dotted') path.style.strokeDasharray = `0 ${width * 2}`;
    if (obj.arrowStart === true || obj.arrowEnd === true) {
      const id = `sk-arrow-${++svgSeq}`;
      const marker = svgNode('marker', { id, viewBox: '0 0 10 10', refX: 7, refY: 5, markerWidth: 4, markerHeight: 4, orient: 'auto-start-reverse' });
      marker.append(svgNode('path', { d: 'M0,0 L10,5 L0,10 z' }, { fill: color }));
      const defs = svgNode('defs');
      defs.append(marker);
      svg.append(defs);
      if (obj.arrowStart === true) path.setAttribute('marker-start', `url(#${id})`);
      if (obj.arrowEnd === true) path.setAttribute('marker-end', `url(#${id})`);
    }
    // A wide transparent twin makes thin lines easy to click.
    svg.append(svgNode('path', { d, fill: 'none', class: 'sk-line-hit' }, { stroke: 'transparent', strokeWidth: Math.max(24, width * 3) }), path);
    return svg;
  }

  /* Pen annotations kept in the project: { type: 'ink', x, y, w, h, strokes: [{ points: [[x, y], …],
     color, width, highlighter? }] }. Points are percent of the object box; width is in thousandths
     of the slide width, so strokes keep their look at any size. */
  const INK_COLOR = /^#[0-9a-f]{3,8}$/i;
  function inkSvg(obj, w, h) {
    const svg = unitSvg(w, h, 'sk-ink-svg');
    const sx = w * ASPECT[0] / 100, sy = h * ASPECT[1] / 100;
    for (const stroke of Array.isArray(obj.strokes) ? obj.strokes : []) {
      const points = (Array.isArray(stroke?.points) ? stroke.points : []).filter(p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]));
      if (!points.length) continue;
      svg.append(svgNode('path', { d: inkPath(points.map(([x, y]) => [x * sx, y * sy])), fill: 'none' }, {
        stroke: INK_COLOR.test(stroke.color) ? stroke.color : '#ff4d4f',
        // The slide is 100 × ASPECT[0] units wide, so a thousandth of its width is ASPECT[0] / 10.
        strokeWidth: finite(stroke.width, 4, .5, 60) * ASPECT[0] / 10,
        strokeLinecap: 'round', strokeLinejoin: 'round',
        opacity: stroke.highlighter === true ? .4 : 1, vectorEffect: 'none',
      }));
    }
    return svg;
  }
  /* A smooth path through the points (quadratic curves between midpoints). */
  function inkPath(pts) {
    if (pts.length === 1) return `M${pts[0][0]},${pts[0][1]} l0.01,0`;
    let d = `M${pts[0][0]},${pts[0][1]}`;
    for (let i = 1; i < pts.length - 1; i++) {
      const [x, y] = pts[i], [nx, ny] = pts[i + 1];
      d += ` Q${x},${y} ${(x + nx) / 2},${(y + ny) / 2}`;
    }
    const last = pts[pts.length - 1];
    return d + ` L${last[0]},${last[1]}`;
  }

  /* Series colors follow the theme accents in a fixed order; text stays in text inks. */
  const SERIES_COLORS = ['var(--sk-cyan)', 'var(--sk-violet)', 'var(--sk-rose)', 'var(--sk-mint)', 'var(--sk-amber)'];
  /* Pie slices use the same five accents; a sixth and later slices fold into a gray "其他"
     so no two slices ever share a color. */
  const SLICE_COLORS = [...SERIES_COLORS, 'var(--sk-muted)'];
  function pieSvg(obj, w, h, doughnut) {
    const W = w * ASPECT[0], H = h * ASPECT[1];
    const svg = unitSvg(w, h, 'sk-chart-svg');
    const fs = finite(obj.fontSize, 20, 8, 80);
    const allLabels = Array.isArray(obj.labels) ? obj.labels.map(String) : [];
    // Several series draw as concentric rings (inner = first series), sharing the slice colors.
    const seriesList = (Array.isArray(obj.series) ? obj.series : []).slice(0, 4);
    if (!seriesList.length) seriesList.push({ values: [] });
    // Slices beyond five fold into "其他" by the first series' ranking, for every ring alike.
    const first = allLabels.map((_, i) => Math.max(0, Number(seriesList[0]?.values?.[i]) || 0));
    let keep = allLabels.map((_, i) => i);
    if (allLabels.length > 5) keep = first.map((v, i) => i).sort((a, b) => first[b] - first[a]).slice(0, 4).sort((a, b) => a - b);
    const folded = allLabels.length > 5;
    const labels = [...keep.map(i => allLabels[i]), ...(folded ? ['其他'] : [])];
    const valuesOf = s => {
      const v = allLabels.map((_, i) => Math.max(0, Number(s?.values?.[i]) || 0));
      return [...keep.map(i => v[i]), ...(folded ? [v.reduce((t, x, i) => keep.includes(i) ? t : t + x, 0)] : [])];
    };
    const legendW = Math.min(W * .42, fs * (2.2 + Math.max(4, ...labels.map(l => l.length)) * .95 + 4));
    const cx = (W - legendW) / 2, cy = H / 2, R = Math.max(1, Math.min((W - legendW) / 2, H / 2) - fs * .6);
    const rings = seriesList.length;
    const hole = doughnut || rings > 1 ? R * (rings > 1 ? .3 : .55) : 0;
    const bandW = (R - hole) / rings;
    const arc = (r0, r1, a0, a1) => {
      const p = (r, a) => `${cx + r * Math.cos(a)},${cy + r * Math.sin(a)}`;
      const large = a1 - a0 > Math.PI ? 1 : 0;
      if (a1 - a0 >= Math.PI * 2 - 1e-6) {
        const full = r => `M${cx - r},${cy} a${r},${r} 0 1,0 ${r * 2},0 a${r},${r} 0 1,0 ${-r * 2},0`;
        return r0 > 0 ? `${full(r1)} ${full(r0)}` : full(r1);
      }
      return r0 > 0
        ? `M${p(r1, a0)} A${r1},${r1} 0 ${large} 1 ${p(r1, a1)} L${p(r0, a1)} A${r0},${r0} 0 ${large} 0 ${p(r0, a0)} Z`
        : `M${cx},${cy} L${p(r1, a0)} A${r1},${r1} 0 ${large} 1 ${p(r1, a1)} Z`;
    };
    seriesList.forEach((s, ri) => {
      const values = valuesOf(s);
      const total = values.reduce((a, b) => a + b, 0) || 1;
      const r0 = hole + bandW * ri, r1 = r0 + bandW;
      let angle = -Math.PI / 2;
      values.forEach((v, i) => {
        const a = v / total * Math.PI * 2;
        if (a <= 0) return;
        const slice = svgNode('path', { d: arc(r0, r1, angle, angle + a), 'fill-rule': 'evenodd' }, { fill: SLICE_COLORS[i % SLICE_COLORS.length], stroke: 'var(--sk-bg)', strokeWidth: 2 });
        const title = svgNode('title');
        title.textContent = `${rings > 1 && s?.name ? s.name + ' · ' : ''}${labels[i]}：${v}（${Math.round(v / total * 1000) / 10}%）`;
        slice.append(title);
        svg.append(slice);
        if (a > .35 && obj.dataLabels !== false) {
          const mid = angle + a / 2, rr = r0 > 0 ? (r0 + r1) / 2 : r1 * .62;
          const t = svgNode('text', { x: cx + rr * Math.cos(mid), y: cy + rr * Math.sin(mid), 'text-anchor': 'middle', 'dominant-baseline': 'middle', 'font-size': fs * (rings > 1 ? .75 : .9) }, { fill: 'var(--sk-bg)', fontWeight: 700 });
          t.textContent = obj.dataLabels === true ? String(v) : `${Math.round(v / total * 100)}%`;
          svg.append(t);
        }
        angle += a;
      });
    });
    labels.forEach((label, i) => {
      const y = cy - labels.length * fs * .75 + i * fs * 1.5 + fs * .75;
      svg.append(svgNode('rect', { x: W - legendW + fs * .4, y: y - fs * .4, width: fs * .8, height: fs * .8, rx: 2 }, { fill: SLICE_COLORS[i % SLICE_COLORS.length] }));
      const t = svgNode('text', { x: W - legendW + fs * 1.5, y, 'dominant-baseline': 'middle', 'font-size': fs }, { fill: 'var(--sk-fg)' });
      t.textContent = label;
      svg.append(t);
    });
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', `${obj.title || '图表'}：${labels.map((l, i) => `${l} ${valuesOf(seriesList[0])[i]}`).join('，')}${rings > 1 ? `（共 ${rings} 环，内环为 ${seriesList[0]?.name || '第一个系列'}）` : ''}`);
    return svg;
  }  /* Fills for n series: the five accents, then the same accents with a diagonal hatch. */
  function seriesPaints(svg, n) {
    if (n <= SERIES_COLORS.length) return SERIES_COLORS.slice(0, n);
    const defs = svgNode('defs');
    const out = [...SERIES_COLORS];
    for (let i = 0; i < n - SERIES_COLORS.length; i++) {
      const id = `sk-hatch-${++svgSeq}`;
      const p = svgNode('pattern', { id, width: 8, height: 8, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' });
      p.append(svgNode('rect', { width: 8, height: 8 }, { fill: `color-mix(in srgb, ${SERIES_COLORS[i]} 35%, var(--sk-bg))` }),
        svgNode('rect', { width: 4, height: 8 }, { fill: SERIES_COLORS[i] }));
      defs.append(p);
      out.push(`url(#${id})`);
    }
    svg.append(defs);
    return out;
  }
  /* Radar: one axis per category, one closed outline per series. */
  function radarSvg(obj, w, h) {
    const W = w * ASPECT[0], H = h * ASPECT[1];
    const svg = unitSvg(w, h, 'sk-chart-svg');
    const fs = finite(obj.fontSize, 20, 8, 80);
    const labels = Array.isArray(obj.labels) ? obj.labels.map(String) : [];
    const series = (Array.isArray(obj.series) ? obj.series : []).slice(0, SERIES_COLORS.length).map(s => ({ name: String(s?.name ?? ''), values: labels.map((_, i) => Number(s?.values?.[i]) || 0) }));
    const max = Math.max(1e-9, ...series.flatMap(s => s.values));
    const cx = W / 2, cy = H / 2 + (series.length > 1 ? fs : 0), r = Math.max(1, Math.min(W, H - (series.length > 1 ? fs * 2 : 0)) / 2 - fs * 2.2);
    const at = (i, f) => { const a = -Math.PI / 2 + i * 2 * Math.PI / Math.max(1, labels.length); return [cx + Math.cos(a) * r * f, cy + Math.sin(a) * r * f]; };
    for (const f of [.25, .5, .75, 1]) svg.append(svgNode('polygon', { points: labels.map((_, i) => at(i, f).join(',')).join(' '), fill: 'none' }, { stroke: 'var(--sk-line)', strokeWidth: 1.5 }));
    labels.forEach((label, i) => {
      svg.append(svgNode('line', { x1: cx, y1: cy, x2: at(i, 1)[0], y2: at(i, 1)[1] }, { stroke: 'var(--sk-line)', strokeWidth: 1.5 }));
      const [lx, ly] = at(i, 1.16);
      const t = svgNode('text', { x: lx, y: ly, 'text-anchor': 'middle', 'dominant-baseline': 'middle', 'font-size': fs }, { fill: 'var(--sk-muted)' });
      t.textContent = label;
      svg.append(t);
    });
    series.forEach((s, si) => {
      const pts = s.values.map((v, i) => at(i, v / max));
      svg.append(svgNode('polygon', { points: pts.map(p => p.join(',')).join(' ') }, { fill: SERIES_COLORS[si], fillOpacity: .18, stroke: SERIES_COLORS[si], strokeWidth: 3, strokeLinejoin: 'round' }));
      pts.forEach(([x, y], i) => {
        const dot = svgNode('circle', { cx: x, cy: y, r: 5 }, { fill: SERIES_COLORS[si], stroke: 'var(--sk-bg)', strokeWidth: 2 });
        const title = svgNode('title'); title.textContent = `${s.name ? s.name + ' · ' : ''}${labels[i]}：${s.values[i]}`; dot.append(title);
        svg.append(dot);
      });
    });
    if (series.length > 1) {
      let lx = 0;
      series.forEach((s, i) => {
        svg.append(svgNode('rect', { x: lx, y: fs * .3, width: fs * .8, height: fs * .8, rx: 2 }, { fill: SERIES_COLORS[i] }));
        const t = svgNode('text', { x: lx + fs * 1.1, y: fs * .7, 'dominant-baseline': 'middle', 'font-size': fs }, { fill: 'var(--sk-fg)' });
        t.textContent = s.name;
        svg.append(t);
        lx += fs * 1.6 + s.name.length * fs * .9 + fs;
      });
    }
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', obj.title || '雷达图');
    return svg;
  }
  function chartSvg(obj, w, h) {
    if (obj.chartType === 'pie' || obj.chartType === 'doughnut') return pieSvg(obj, w, h, obj.chartType === 'doughnut');
    const W = w * ASPECT[0], H = h * ASPECT[1];
    const svg = unitSvg(w, h, 'sk-chart-svg');
    const fs = finite(obj.fontSize, 20, 8, 80);
    const labels = Array.isArray(obj.labels) ? obj.labels.map(String) : [];
    if (obj.chartType === 'radar') return radarSvg(obj, w, h);
    // Up to 10 series: the five accents, then the same five with a 45° hatch so no two series look alike.
    const series = (Array.isArray(obj.series) ? obj.series : []).slice(0, SERIES_COLORS.length * 2)
      .map(s => ({ name: String(s?.name ?? ''), values: labels.map((_, i) => Number(s?.values?.[i]) || 0), sizes: Array.isArray(s?.sizes) ? labels.map((_, i) => Math.max(0, Number(s.sizes[i]) || 0)) : null }));
    const paint = seriesPaints(svg, series.length);
    const text = (x, y, value, anchor, extra) => {
      const t = svgNode('text', { x, y, 'text-anchor': anchor, 'dominant-baseline': 'middle', 'font-size': fs, ...extra }, { fill: 'var(--sk-muted)' });
      t.textContent = value;
      return t;
    };
    const legendH = series.length > 1 ? fs * 2 : fs * 0.6;
    if (series.length > 1) {
      let lx = 0;
      series.forEach((s, i) => {
        svg.append(svgNode('rect', { x: lx, y: fs * 0.5, width: fs * 0.8, height: fs * 0.8, rx: 2 }, { fill: paint[i] }));
        const t = text(lx + fs * 1.1, fs * 0.9, s.name, 'start');
        t.style.fill = 'var(--sk-fg)';
        svg.append(t);
        lx += fs * 1.6 + s.name.length * fs * 0.9 + fs;
      });
    }
    const stacked = obj.chartType === 'stackedBar';
    // Stacked bars scale to the column totals (positives and negatives stack separately).
    const all = stacked
      ? labels.flatMap((_, i) => [series.reduce((t, s) => t + Math.max(0, s.values[i]), 0), series.reduce((t, s) => t + Math.min(0, s.values[i]), 0)])
      : series.flatMap(s => s.values);
    const lo = Math.min(0, ...all), hiRaw = Math.max(0, ...all);
    const span = hiRaw - lo || 1;
    const step = (() => { const raw = span / 4, mag = 10 ** Math.floor(Math.log10(raw)); return [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= raw); })();
    const min = Math.floor(lo / step) * step, max = Math.ceil(hiRaw / step) * step || step;
    const fmt = v => Math.abs(v) >= 1000 ? `${+(v / 1000).toFixed(1)}k` : String(+v.toFixed(2));
    // Axis titles take a strip on the left (y) and at the bottom (x).
    const yTitle = typeof obj.yTitle === 'string' && obj.yTitle.trim(), xTitle = typeof obj.xTitle === 'string' && obj.xTitle.trim();
    const left = (yTitle ? fs * 1.6 : 0) + fs * 0.6 + Math.max(...[min, max].map(v => fmt(v).length)) * fs * 0.6, right = fs * 0.5;
    const top = legendH + fs * 0.4, bottom = H - fs * 1.8 - (xTitle ? fs * 1.4 : 0);
    const plotW = Math.max(1, W - left - right), plotH = Math.max(1, bottom - top);
    const yOf = v => bottom - (v - min) / (max - min) * plotH;
    for (let v = min; v <= max + step / 2; v += step) {
      const yy = yOf(v);
      svg.append(svgNode('line', { x1: left, x2: W - right, y1: yy, y2: yy }, { stroke: v === 0 ? 'var(--sk-muted)' : 'var(--sk-line)', strokeWidth: 1.5 }));
      svg.append(text(left - fs * 0.4, yy, fmt(v), 'end'));
    }
    const band = plotW / Math.max(1, labels.length);
    labels.forEach((label, i) => svg.append(text(left + band * (i + .5), bottom + fs * 0.95, label, 'middle')));
    if (xTitle) { const t = text(left + plotW / 2, H - fs * .6, xTitle, 'middle'); t.style.fill = 'var(--sk-fg)'; svg.append(t); }
    if (yTitle) { const t = text(fs * .7, top + plotH / 2, yTitle, 'middle', { transform: `rotate(-90 ${fs * .7} ${top + plotH / 2})` }); t.style.fill = 'var(--sk-fg)'; svg.append(t); }
    // Data labels: values printed at each point / bar end when obj.dataLabels is true.
    const valueLabel = (x, y, v, above = true) => {
      if (obj.dataLabels !== true) return;
      const t = text(x, y + (above ? -fs * .7 : fs * .7), fmt(v), 'middle', { 'font-size': fs * .85 });
      t.style.fill = 'var(--sk-fg)';
      svg.append(t);
    };
    const tip = (node, s, i) => {
      const title = svgNode('title');
      title.textContent = `${s.name ? s.name + ' · ' : ''}${labels[i]}：${s.values[i]}`;
      node.append(title);
    };
    if (obj.chartType === 'line' || obj.chartType === 'area' || obj.chartType === 'scatter') {
      series.forEach((s, si) => {
        const pts = s.values.map((v, i) => [left + band * (i + .5), yOf(v)]);
        if (obj.chartType === 'area' && pts.length) {
          // A translucent band under the line; later series sit on top.
          const base = yOf(Math.max(min, 0));
          svg.append(svgNode('path', { d: `M${pts[0][0]},${base} ${pts.map(p => `L${p[0]},${p[1]}`).join(' ')} L${pts.at(-1)[0]},${base} Z` },
            { fill: paint[si], fillOpacity: .28 }));
        }
        if (obj.chartType !== 'scatter' && obj.chartType !== 'bubble') svg.append(svgNode('polyline', { points: pts.map(p => p.join(',')).join(' '), fill: 'none' }, { stroke: SERIES_COLORS[si % 5], strokeWidth: 3, strokeLinejoin: 'round', strokeDasharray: si >= 5 ? '10 6' : '' }));
        // Bubbles size by area from s.sizes; scatter dots are fixed.
        const maxSize = obj.chartType === 'bubble' ? Math.max(1, ...series.flatMap(x => x.sizes || [])) : 1;
        pts.forEach(([px, py], i) => {
          const r = obj.chartType === 'bubble' ? Math.max(4, Math.sqrt((s.sizes?.[i] ?? 1) / maxSize) * Math.min(plotW, plotH) * .09) : obj.chartType === 'scatter' ? 8 : 6;
          const dot = svgNode('circle', { cx: px, cy: py, r }, { fill: paint[si], fillOpacity: obj.chartType === 'bubble' ? .75 : 1, stroke: 'var(--sk-bg)', strokeWidth: 2 });
          valueLabel(px, py - (r - 6), s.values[i]);
          tip(dot, s, i);
          svg.append(dot);
        });
      });
    } else if (stacked) {
      const bw = band * .62;
      labels.forEach((_, i) => {
        let up = 0, down = 0;
        series.forEach((s, si) => {
          const v = s.values[i];
          if (!v) return;
          const from = v >= 0 ? up : down, to = from + v;
          if (v >= 0) up = to; else down = to;
          const y1 = yOf(Math.max(from, to)), y2 = yOf(Math.min(from, to));
          // A 2-unit surface gap separates stacked segments.
          const seg = svgNode('rect', { x: left + band * i + (band - bw) / 2, y: y1 + 1, width: bw, height: Math.max(0, y2 - y1 - 2), rx: 3 }, { fill: paint[si] });
          if (obj.dataLabels === true && y2 - y1 > fs * 1.2) { const t = text(left + band * i + band / 2, (y1 + y2) / 2, fmt(v), 'middle', { 'font-size': fs * .8 }); t.style.fill = 'var(--sk-bg)'; t.style.fontWeight = 700; svg.append(seg, t); return; }
          tip(seg, s, i);
          svg.append(seg);
        });
      });
    } else {
      const n = Math.max(1, series.length);
      const groupW = band * 0.72, bw = Math.max(1, (groupW - 2 * (n - 1)) / n);
      series.forEach((s, si) => s.values.forEach((v, i) => {
        const bx = left + band * i + (band - groupW) / 2 + si * (bw + 2);
        const y0 = yOf(0), y1 = yOf(v), hgt = Math.abs(y0 - y1);
        const r = Math.min(4, bw / 2, hgt);
        const up = v >= 0, edge = up ? y1 : y1;
        const d = up
          ? `M${bx},${y0} V${edge + r} Q${bx},${edge} ${bx + r},${edge} H${bx + bw - r} Q${bx + bw},${edge} ${bx + bw},${edge + r} V${y0} Z`
          : `M${bx},${y0} V${edge - r} Q${bx},${edge} ${bx + r},${edge} H${bx + bw - r} Q${bx + bw},${edge} ${bx + bw},${edge - r} V${y0} Z`;
        const bar = svgNode('path', { d }, { fill: paint[si] });
        tip(bar, s, i);
        svg.append(bar);
        valueLabel(bx + bw / 2, up ? y1 : y1 + fs * 1.4, v);
      }));
    }
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', obj.title || '图表');
    return svg;
  }

  function tableNode(obj) {
    const table = el('table', 'sk-object-table-el');
    const rows = Array.isArray(obj.rows) ? obj.rows : [];
    const covered = coveredCells(obj);
    // Column widths (percent of the table) and row heights (relative weights).
    if (Array.isArray(obj.colWidths) && obj.colWidths.some(Number.isFinite)) {
      table.style.tableLayout = 'fixed';
      const group = el('colgroup');
      const total = obj.colWidths.reduce((t, v) => t + (Number.isFinite(v) && v > 0 ? v : 0), 0) || 1;
      obj.colWidths.forEach(v => { const col = el('col'); if (Number.isFinite(v) && v > 0) col.style.width = `${v / total * 100}%`; group.append(col); });
      table.append(group);
    }
    rows.forEach((row, r) => {
      const tr = el('tr');
      const rh = obj.rowHeights?.[r];
      if (Number.isFinite(rh) && rh > 0) tr.style.height = `${rh / (obj.rowHeights.reduce((t, v) => t + (Number.isFinite(v) && v > 0 ? v : 1), 0) || 1) * 100}%`;
      (Array.isArray(row) ? row : []).forEach((cell, c) => {
        // Cells covered by a merge are left out; the merging cell spans over them.
        if (covered.has(`${r},${c}`)) return;
        const td = el(r === 0 && obj.header !== false ? 'th' : 'td', null, String(cell ?? ''));
        const fmt = cellFormat(obj, r, c);
        if (fmt.rowspan > 1) td.rowSpan = fmt.rowspan;
        if (fmt.colspan > 1) td.colSpan = fmt.colspan;
        if (typeof fmt.fill === 'string' && fmt.fill) td.style.backgroundColor = fmt.fill;
        if (typeof fmt.color === 'string' && fmt.color) td.style.color = fmt.color;
        if (['left', 'center', 'right'].includes(fmt.align)) td.style.textAlign = fmt.align;
        if (['top', 'middle', 'bottom'].includes(fmt.valign)) td.style.verticalAlign = fmt.valign;
        if (typeof fmt.bold === 'boolean') td.style.fontWeight = fmt.bold ? '700' : '400';
        // Cell borders: none, all, or any of top/right/bottom/left, in the cell's border color.
        if (typeof fmt.border === 'string') {
          const bc = typeof fmt.borderColor === 'string' && fmt.borderColor ? fmt.borderColor : 'var(--sk-fg)';
          const sides = fmt.border === 'all' ? ['top', 'right', 'bottom', 'left'] : fmt.border === 'none' ? [] : fmt.border.split(/[\s,]+/);
          for (const side of ['top', 'right', 'bottom', 'left']) td.style[`border${side[0].toUpperCase()}${side.slice(1)}`] = sides.includes(side) ? `2px solid ${bc}` : 'none';
        }
        td.dataset.cell = `${r},${c}`;
        tr.append(td);
      });
      table.append(tr);
    });
    return table;
  }
  /* Per-cell format: obj.cells["r,c"] = { fill, color, align, valign, bold, rowspan, colspan }. */
  function cellFormat(obj, r, c) {
    const f = obj.cells?.[`${r},${c}`];
    if (!f || typeof f !== 'object') return {};
    return { ...f, rowspan: finite(f.rowspan, 1, 1, 50) | 0, colspan: finite(f.colspan, 1, 1, 50) | 0 };
  }
  function coveredCells(obj) {
    const covered = new Set();
    for (const key of Object.keys(obj.cells || {})) {
      const [r, c] = key.split(',').map(Number);
      const { rowspan = 1, colspan = 1 } = cellFormat(obj, r, c);
      for (let i = 0; i < rowspan; i++) for (let j = 0; j < colspan; j++) if (i || j) covered.add(`${r + i},${c + j}`);
    }
    return covered;
  }

  const DIAGRAM_LAYOUTS = ['process', 'cycle', 'hierarchy', 'pyramid', 'funnel', 'timeline', 'matrix', 'radial', 'venn'];
  /* Diagram items come from text lines; leading spaces (2 per level) nest hierarchy items. */
  function diagramNode(obj) {
    const layout = DIAGRAM_LAYOUTS.includes(obj.layout) ? obj.layout : 'process';
    const root = el('div', `sk-diagram sk-diagram-${layout}`);
    const lines = String(obj.text ?? '').split(/\r\n?|\n/).filter(line => line.trim());
    // Nodes can be moved one by one (nodeOffsets, % of the diagram box) and recolored (nodeColors).
    let seq = 0;
    const node = label => {
      const i = seq++;
      const n = el('div', 'sk-dg-node', label.trim());
      n.dataset.node = i;
      const off = obj.nodeOffsets?.[i];
      if (Array.isArray(off) && off.length === 2 && off.every(Number.isFinite)) n.style.translate = `${clamp(off[0], -100, 100)}cqw ${clamp(off[1], -100, 100)}cqh`;
      const c = obj.nodeColors?.[i];
      if (typeof c === 'string' && c) n.style.setProperty('--sk-dg-fill', c);
      return n;
    };
    if (layout === 'process') {
      lines.forEach((line, i) => {
        if (i) root.append(el('span', 'sk-dg-arrow', '➜'));
        root.append(node(line));
      });
    } else if (layout === 'pyramid' || layout === 'funnel') {
      // Stacked bands that narrow upward (pyramid) or downward (funnel).
      lines.forEach((line, i) => {
        const item = node(line);
        const k = lines.length > 1 ? i / (lines.length - 1) : 0;
        item.style.width = `${layout === 'pyramid' ? 30 + 70 * k : 100 - 70 * k}%`;
        root.append(item);
      });
    } else if (layout === 'timeline') {
      root.append(el('div', 'sk-dg-axis'));
      lines.forEach((line, i) => {
        const item = node(line);
        item.classList.add(i % 2 ? 'is-below' : 'is-above');
        item.style.left = `${lines.length > 1 ? 6 + 88 * i / (lines.length - 1) : 50}%`;
        root.append(item, Object.assign(el('span', 'sk-dg-dot'), { style: `left:${lines.length > 1 ? 6 + 88 * i / (lines.length - 1) : 50}%` }));
      });
    } else if (layout === 'matrix') {
      // 2×2 grid; extra items wrap into more rows.
      lines.forEach(line => root.append(node(line)));
    } else if (layout === 'radial') {
      // The first line is the hub, the rest surround it.
      const [hub, ...spokes] = lines;
      if (hub) { const h = node(hub); h.classList.add('is-hub'); root.append(h); }
      spokes.forEach((line, i) => {
        const angle = -Math.PI / 2 + i * 2 * Math.PI / spokes.length;
        const item = node(line);
        item.style.left = `${50 + Math.cos(angle) * 38}%`;
        item.style.top = `${50 + Math.sin(angle) * 36}%`;
        root.append(Object.assign(el('span', 'sk-dg-spoke'), { style: `rotate:${angle}rad` }), item);
      });
    } else if (layout === 'venn') {
      // Overlapping circles around the center; more sets sit further out and get a little smaller.
      const list = lines.slice(0, 6);
      list.forEach((line, i) => {
        const item = node(line);
        const angle = -Math.PI / 2 + i * 2 * Math.PI / list.length;
        const r = list.length > 1 ? (list.length <= 3 ? 14 : 18) : 0;
        if (list.length > 3) item.style.width = `${46 - (list.length - 3) * 4}%`;
        item.style.left = `${50 + Math.cos(angle) * r}%`;
        item.style.top = `${50 + Math.sin(angle) * r * 1.4}%`;
        root.append(item);
      });
    } else if (layout === 'cycle') {
      root.append(el('div', 'sk-dg-ring'));
      lines.forEach((line, i) => {
        const angle = -Math.PI / 2 + i * 2 * Math.PI / lines.length;
        const item = node(line);
        item.style.left = `${50 + Math.cos(angle) * 36}%`;
        item.style.top = `${50 + Math.sin(angle) * 36}%`;
        root.append(item);
      });
    } else {
      const top = el('ul');
      const stack = [{ depth: -1, list: top }];
      for (const line of lines) {
        const depth = Math.floor(line.match(/^\s*/)[0].replace(/\t/g, '  ').length / 2);
        while (stack.length > 1 && stack.at(-1).depth >= depth) stack.pop();
        const parent = stack.at(-1);
        let list = parent.list;
        if (parent.li) {
          list = parent.li.querySelector(':scope > ul') || parent.li.appendChild(el('ul'));
        }
        const li = el('li');
        li.append(node(line));
        list.append(li);
        stack.push({ depth, li, list });
      }
      root.append(top);
    }
    return root;
  }

  function mediaNode(obj) {
    const kind = obj.kind === 'audio' ? 'audio' : 'video';
    const media = el(kind);
    media.controls = obj.controls !== false;
    media.loop = obj.loop === true;
    media.preload = 'metadata';
    if (kind === 'video') media.playsInline = true;
    const src = typeof obj.src === 'string' ? obj.src.trim() : '';
    if (src && (isMediaRef(src) || /^data:(video|audio)\/[\w.+-]+;base64,/i.test(src) || safeProtocol(src))) lazySource(media, src);
    return media;
  }

  /* ---------------- Media sources ----------------
     Exported files keep big media at the end of the HTML and refer to them as "sk-media:N".
     A resolver (set by the page) turns a ref into a blob: URL the first time it is needed.
     Video and audio get their source only when their page is at or next to the current one,
     so a deck with 300 MB of video opens without decoding any of it. */
  let mediaResolver = null;
  const isMediaRef = src => typeof src === 'string' && src.startsWith('sk-media:');
  const safeProtocol = src => { try { return ['http:', 'https:', 'file:', 'blob:'].includes(new URL(src, document.baseURI).protocol); } catch (_) { return false; } };
  // Refs that could not be resolved yet (their block not parsed), with what to fill in later.
  const unresolved = [];
  function resolveSrc(src, fill) {
    if (!isMediaRef(src)) return src;
    const url = mediaResolver?.(src) || '';
    if (!url && fill) unresolved.push({ src, fill });
    return url;
  }
  function setMediaResolver(fn) { mediaResolver = typeof fn === 'function' ? fn : null; }
  /* Fill in everything that asked for a file before the file's block was parsed. */
  function retryMedia() {
    const list = unresolved.splice(0);
    for (const { src, fill } of list) { const url = mediaResolver?.(src); if (url) fill(url); else unresolved.push({ src, fill }); }
    for (const slide of document.querySelectorAll('.sk-slide.is-active')) {
      attachSources(slide);
      for (const near of [slide.previousElementSibling, slide.nextElementSibling]) if (near) attachSources(near);
    }
  }
  // Video and audio wait until their page comes near (attachSources).
  function lazySource(media, src) {
    media.dataset.skSrc = src;
  }
  function attachSources(scope) {
    for (const media of scope.querySelectorAll('[data-sk-src]')) {
      const src = resolveSrc(media.dataset.skSrc);
      if (!src) continue; // not parsed yet: retryMedia tries again
      delete media.dataset.skSrc;
      media.src = src;
      if (media.autoplay) media.play().catch(() => { });
    }
  }

  /* Links: next | prev | first | last | slide:N | http(s)/mailto URL. */
  function validLink(link) {
    if (typeof link !== 'string') return '';
    const value = link.trim();
    if (/^(next|prev|first|last)$/.test(value) || /^slide:\d{1,4}$/.test(value)) return value;
    // 3D scene control: scene:<action>[:<arg>], optionally scoped as scene@<id>:<action>.
    if (/^scene(@[\w-]{1,40})?:(play|pause|toggle|reset|next|prev|chapter:\d{1,3})$/.test(value)) return value;
    return /^(https?:\/\/|mailto:)\S+$/i.test(value) ? value : '';
  }

  /* ---------------- 段内混排 ----------------
     A text object may carry runs: [{ text, bold?, italic?, underline?, strikethrough?, color?, fontSize?, fontFamily? }].
     obj.text stays the plain text. If runs drift from it (edited elsewhere), they are re-aligned by
     keeping the unchanged prefix and suffix, so formatting survives ordinary text edits. */
  const FONT_STACKS = {
    sans: '"Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", sans-serif',
    serif: 'SimSun, "Songti SC", "Noto Serif CJK SC", serif',
    kai: 'KaiTi, "Kaiti SC", "STKaiti", serif',
    mono: 'Consolas, "SFMono-Regular", monospace',
  };
  /* Fonts: the four built-in stacks, plus any named font — embedded in the project (config.fonts)
     or installed on the viewer's computer. Unknown names fall back to the default sans stack. */
  const FONT_NAME = /^[\w㐀-鿿　-〿＀-￯ .'-]{1,60}$/;
  const isCustomFont = v => typeof v === 'string' && !Object.hasOwn(FONT_STACKS, v) && FONT_NAME.test(v);
  // A named font falls back to the built-in stack its name suggests (宋/serif, 楷, mono…).
  const fallbackStack = v => /kai|楷/i.test(v) ? FONT_STACKS.kai : /song|宋|serif|times|georgia|仿宋|fangsong|ming|明/i.test(v) ? FONT_STACKS.serif : /consol|courier|mono|code/i.test(v) ? FONT_STACKS.mono : FONT_STACKS.sans;
  const fontStack = v => FONT_STACKS[v] || (isCustomFont(v) ? `"${v.replace(/"/g, '')}", ${fallbackStack(v)}` : '');
  const loadedFonts = new Set();
  function installFonts(fonts) {
    for (const f of Array.isArray(fonts) ? fonts : []) {
      // A font whose block isn't parsed yet installs once it is (retryMedia).
      const data = resolveSrc(f?.data, () => installFonts([f]));
      if (!f || !isCustomFont(f.name) || typeof data !== 'string' || !/^(blob:|data:(font\/(woff2?|ttf|otf)|application\/(font-woff2?|x-font-(ttf|otf)|octet-stream|vnd\.ms-opentype));base64,)/.test(data)) continue;
      const key = f.name + ':' + String(f.data).length + ':' + String(f.data).slice(-24);
      if (loadedFonts.has(key)) continue;
      loadedFonts.add(key);
      const style = document.createElement('style');
      style.dataset.skFont = f.name;
      style.textContent = `@font-face{font-family:"${f.name.replace(/"/g, '')}";src:url(${data});font-display:swap}`;
      document.head.append(style);
    }
  }
  const RUN_KEYS = ['bold', 'italic', 'underline', 'strikethrough', 'color', 'fontSize', 'fontFamily', 'link', 'highlight', 'script'];
  function cleanRun(run) {
    const out = { text: String(run?.text ?? '') };
    for (const key of RUN_KEYS) {
      const v = run?.[key];
      if (['bold', 'italic', 'underline', 'strikethrough'].includes(key) ? typeof v === 'boolean'
        : key === 'fontSize' ? Number.isFinite(v) : key === 'fontFamily' ? (Object.hasOwn(FONT_STACKS, v) || isCustomFont(v)) : key === 'link' ? !!validLink(v)
        : key === 'script' ? ['super', 'sub'].includes(v) : typeof v === 'string' && v !== '') out[key] = v;
    }
    return out;
  }
  const runStyleKey = run => JSON.stringify(RUN_KEYS.map(key => run[key] ?? null));
  const isStyled = run => RUN_KEYS.some(key => run[key] != null);
  function mergeRuns(runs) {
    const out = [];
    for (const run of runs) {
      if (!run.text) continue;
      const last = out[out.length - 1];
      if (last && runStyleKey(last) === runStyleKey(run)) last.text += run.text;
      else out.push({ ...run });
    }
    return out;
  }
  function sliceRuns(runs, from, to) {
    const out = [];
    let pos = 0;
    for (const run of runs) {
      const start = pos, end = pos + run.text.length;
      pos = end;
      const lo = Math.max(from, start), hi = Math.min(to, end);
      if (hi > lo) out.push({ ...run, text: run.text.slice(lo - start, hi - start) });
    }
    return out;
  }
  function textRuns(obj) {
    const text = String(obj?.text ?? '');
    if (!Array.isArray(obj?.runs) || !obj.runs.length) return [{ text }];
    const runs = mergeRuns(obj.runs.map(cleanRun));
    const old = runs.map(r => r.text).join('');
    if (old === text) return runs.length ? runs : [{ text }];
    let p = 0;
    while (p < old.length && p < text.length && old[p] === text[p]) p++;
    let s = 0;
    while (s < old.length - p && s < text.length - p && old[old.length - 1 - s] === text[text.length - 1 - s]) s++;
    const head = sliceRuns(runs, 0, p), tail = sliceRuns(runs, old.length - s, old.length);
    // New characters take the style of the text just before them.
    const style = head[head.length - 1] || tail[0] || { text: '' };
    const merged = mergeRuns([...head, { ...style, text: text.slice(p, text.length - s) }, ...tail]);
    return merged.length ? merged : [{ text }];
  }
  function styleRun(span, run, obj, decorated) {
    if (run.bold != null) span.style.fontWeight = run.bold ? '700' : '400';
    if (run.italic != null) span.style.fontStyle = run.italic ? 'italic' : 'normal';
    if (decorated) {
      // CSS can't remove a parent's underline, so when runs decorate, every run carries its own.
      const u = run.underline ?? obj.underline === true, s = run.strikethrough ?? obj.strikethrough === true;
      span.style.textDecoration = [u && 'underline', s && 'line-through'].filter(Boolean).join(' ') || 'none';
    }
    if (run.color) span.style.color = run.color;
    if (Number.isFinite(run.fontSize)) span.style.fontSize = `${clamp(run.fontSize, 8, 180) / 10}cqw`;
    if (run.fontFamily) span.style.fontFamily = fontStack(run.fontFamily);
    // Highlight: a marker-pen band behind the text.
    if (run.highlight) { span.style.backgroundColor = run.highlight; span.style.boxDecorationBreak = 'clone'; span.style.padding = '0 .08em'; }
    if (run.script === 'super' || run.script === 'sub') { span.style.verticalAlign = run.script; span.style.fontSize = '.65em'; }
  }
  const runsDecorate = runs => runs.some(r => r.underline != null || r.strikethrough != null);

  /* ---------------- 小工具 ---------------- */
  function renderObjectText(box, obj) {
    // Only replace authored text, not the editor's handles or input overlay.
    for (const child of [...box.childNodes]) {
      if (child.nodeType === 3 || child.classList?.contains('sk-text-list') || child.classList?.contains('sk-text-runs')) child.remove();
    }
    const runs = textRuns(obj);
    const styled = runs.some(isStyled), decorated = runsDecorate(runs);
    const fill = (parent, list) => {
      for (const run of list) {
        if (!styled) { parent.append(run.text); continue; }
        // A linked run is an <a>; the deck's click handler follows it (pages or web addresses).
        const span = el(run.link ? 'a' : 'span', 'sk-run', run.text);
        if (run.link) { span.dataset.link = run.link; span.classList.add('sk-run-link'); if (/^(https?|mailto):/i.test(run.link)) { span.href = run.link; span.target = '_blank'; span.rel = 'noopener'; } else span.href = '#'; }
        styleRun(span, run, obj, decorated);
        parent.append(span);
      }
    };
    const paras = Array.isArray(obj.paragraphs) && obj.paragraphs.some(p => p && typeof p === 'object') ? obj.paragraphs : null;
    if (!['bullet', 'number'].includes(obj.listStyle)) {
      const wrap = el('span', 'sk-text-runs');
      if (!paras) fill(wrap, runs);
      else {
        // Per-paragraph alignment and spacing: each line becomes its own block.
        wrap.classList.add('sk-text-paras');
        splitLines(runs).forEach((line, i) => {
          const p = el('span', 'sk-para');
          fill(p, line);
          if (!line.length) p.append('​');
          styleParagraph(p, paras[i]);
          wrap.append(p);
        });
      }
      box.prepend(wrap);
      return;
    }
    const list = el(obj.listStyle === 'bullet' ? 'ul' : 'ol', 'sk-text-list');
    splitLines(runs).forEach((line, i) => {
      if (!line.map(r => r.text).join('').trim()) return;
      const li = el('li');
      fill(li, line);
      if (paras) styleParagraph(li, paras[i]);
      list.append(li);
    });
    box.prepend(list);
  }
  function splitLines(runs) {
    const lines = [[]];
    for (const run of runs) {
      run.text.split(/\r\n?|\n/).forEach((part, i) => {
        if (i) lines.push([]);
        if (part) lines[lines.length - 1].push({ ...run, text: part });
      });
    }
    return lines;
  }
  /* Paragraph format: { align, lineHeight, spaceBefore (design px), indent (design px) }. */
  const PARA_KEYS = ['align', 'lineHeight', 'spaceBefore', 'indent'];
  function styleParagraph(node, p) {
    if (!p || typeof p !== 'object') return;
    if (['left', 'center', 'right', 'justify'].includes(p.align)) node.style.textAlign = p.align;
    if (Number.isFinite(p.lineHeight)) node.style.lineHeight = String(clamp(p.lineHeight, 1, 3));
    if (Number.isFinite(p.spaceBefore) && p.spaceBefore > 0) node.style.marginTop = `${clamp(p.spaceBefore, 0, 200) / 10}cqw`;
    if (Number.isFinite(p.indent) && p.indent > 0) node.style.textIndent = `${clamp(p.indent, 0, 200) / 10}cqw`;
    // Paragraph shading: a background band behind just this paragraph.
    if (typeof p.fill === 'string' && /^#[0-9a-f]{6}$/i.test(p.fill)) { node.style.backgroundColor = p.fill; node.style.paddingInline = '.3em'; node.style.borderRadius = '.2em'; }
    // Paragraph border: a left bar (quote style) or a full box, in the paragraph's border color.
    const bc = typeof p.borderColor === 'string' && /^#[0-9a-f]{6}$/i.test(p.borderColor) ? p.borderColor : 'var(--sk-cyan)';
    if (p.border === 'left') { node.style.borderLeft = `.25em solid ${bc}`; node.style.paddingLeft = '.6em'; }
    if (p.border === 'box') { node.style.border = `.1em solid ${bc}`; node.style.padding = '.2em .5em'; node.style.borderRadius = '.25em'; }
    if (p.border) node.style.display = 'block';
  }

  /* Shrink a text box's font until its content fits, re-checking when the box resizes. */
  const fitObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(entries => { for (const e of entries) fitText(e.target); }) : null;
  function fitText(box) {
    if (!box.isConnected || !box.clientHeight) return;
    // The authored size is set after the text renders, so capture it on the first fit.
    if (!box.dataset.fitBase) box.dataset.fitBase = box.style.fontSize || getComputedStyle(box).fontSize;
    box.style.fontSize = box.dataset.fitBase;
    let scale = 1;
    for (let i = 0; i < 24 && (box.scrollHeight > box.clientHeight + 1 || box.scrollWidth > box.clientWidth + 1) && scale > .15; i++) {
      scale *= .9;
      box.style.fontSize = `calc(${box.dataset.fitBase} * ${scale.toFixed(3)})`;
    }
  }
  /* WordArt-style effects: { shadow:{x,y,blur,color,alpha}, glow:{size,color,alpha}, outline:{width,color}, reflection:true }
     sizes in design pixels (1000 = canvas width). */
  function applyTextEffects(box, fx) {
    if (!fx || typeof fx !== 'object') return;
    const u = v => `${(Number(v) || 0) / 10}cqw`;
    const rgba = (hex, a) => /^#[0-9a-f]{6}$/i.test(hex || '') ? `rgb(${parseInt(hex.slice(1, 3), 16)} ${parseInt(hex.slice(3, 5), 16)} ${parseInt(hex.slice(5, 7), 16)} / ${clamp(Number.isFinite(a) ? a : 1, 0, 1)})` : 'rgb(0 0 0 / .5)';
    const shadows = [];
    if (fx.shadow) shadows.push(`${u(fx.shadow.x)} ${u(fx.shadow.y)} ${u(fx.shadow.blur)} ${rgba(fx.shadow.color, fx.shadow.alpha)}`);
    if (fx.glow) { const g = rgba(fx.glow.color, fx.glow.alpha); shadows.push(`0 0 ${u(fx.glow.size)} ${g}`, `0 0 ${u((fx.glow.size || 0) / 2)} ${g}`); }
    if (shadows.length) box.style.textShadow = shadows.join(', ');
    if (fx.outline && Number(fx.outline.width) > 0) { box.style.webkitTextStroke = `${u(fx.outline.width)} ${/^#[0-9a-f]{6}$/i.test(fx.outline.color || '') ? fx.outline.color : '#000'}`; box.style.paintOrder = 'stroke fill'; }
    if (fx.reflection === true) box.style.webkitBoxReflect = 'below 0 linear-gradient(transparent 55%, rgb(255 255 255 / .35))';
  }
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }
  function isHttpUrl(s) { return /^https?:\/\//.test(s); }
  function pad2(n) { return String(n).padStart(2, '0'); }

  /* detail 字段（悬浮放大）+ anim（入场动画）→ data-* / class */
  const DETAIL_KEYS = [
    ['label', 'data-label'],
    ['title', 'data-title'],
    ['more', 'data-more'],
    ['note', 'data-note'],
    ['srcUrl', 'data-src-url'],
    ['srcLabel', 'data-src-label'],
  ];
  const animationSpecs = new WeakMap();
  const entranceTransforms = new Map([
    ['up', 'translateY(22px)'], ['left', 'translateX(46px)'],
    ['right', 'translateX(-46px)'], ['zoom', 'scale(.86)'], ['fade', 'none'],
  ]);

  const motionEffects = new Map([
    ['appear', ['in', [{ opacity: 1 }, { opacity: 1 }]]],
    ['fromTop', ['in', [{ opacity: 0, transform: 'translateY(-45px)' }, { opacity: 1, transform: 'none' }]]],
    ['wipeIn', ['in', [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0)' }]]],
    ['pulse', ['emphasis', [{ transform: 'none' }, { transform: 'scale(1.12)' }, { transform: 'none' }]]],
    ['spin', ['emphasis', [{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }]]],
    ['shake', ['emphasis', [0, -12, 12, -8, 8, 0].map(x => ({ transform: `translateX(${x}px)` }))]],
    ['fadeOut', ['out', [{ opacity: 1 }, { opacity: 0 }]]],
    ['flyOut', ['out', [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateX(70px)' }]]],
    ['zoomOut', ['out', [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.25)' }]]],
    ['wipeOut', ['out', [{ clipPath: 'inset(0)' }, { clipPath: 'inset(0 0 0 100%)' }]]],
    ['path', ['path', null]],
  ]);

  function pathFrames(start, path) {
    const from = start ? new DOMMatrix(start) : null;
    const x = from?.m41 || 0, y = from?.m42 || 0;
    if (!path.controls) return [{ transform: start || 'none' }, { transform: path.endpoint }];
    const [ax, ay, bx, by] = path.controls;
    return Array.from({ length: 49 }, (_, i) => {
      const t = i / 48, u = 1 - t;
      const cubic = (p0, p1, p2, p3) => u ** 3 * p0 + 3 * u ** 2 * t * p1 + 3 * u * t ** 2 * p2 + t ** 3 * p3;
      return { offset: t, transform: `translate(${cubic(x, ax, bx, path.x)}px, ${cubic(y, ay, by, path.y)}px)` };
    });
  }

  function bindEntrance(node, item) {
    if (item.anim) {
      node.classList.add('sk-reveal');
      node.dataset.anim = item.anim;
    }
    const specs = Array.isArray(item.effects) ? item.effects.filter(effect => effect?.anim && effect.anim !== 'none')
      : item.anim !== 'none' && (motionEffects.has(item.anim) || item.trigger || item.durationMs != null || item.delayMs != null) ? [item] : [];
    if (specs.length) {
      node.classList.add('sk-entrance');
      animationSpecs.set(node, specs);
    }
  }

  function applyDetail(node, item) {
    bindEntrance(node, item);
    const d = (item && item.detail) || item;
    const hasDetail = DETAIL_KEYS.some(([k]) => d && d[k] != null);
    const anim = item && item.anim;
    if (!hasDetail && !anim) return node;
    node.classList.add('sk-reveal');
    if (anim) node.dataset.anim = anim;
    if (hasDetail) {
      node.classList.add('sk-expand-card');
      node.tabIndex = 0;
      DETAIL_KEYS.forEach(([k, attr]) => {
        if (d[k] != null) node.setAttribute(attr, d[k]);
      });
    }
    return node;
  }

  /* ============================================================
     版式渲染器
     ============================================================ */
  function heroMark() {
    const mark = el('div', 'sk-hero-mark sk-reveal');
    mark.append(
      el('span', 'sk-hero-orbit'),
      el('span', 'sk-hero-orbit two'),
      (() => { const f = el('span', 'sk-hero-frame'); f.append(el('i'), el('i')); return f; })(),
      (() => { const c = el('span', 'sk-hero-corners'); c.append(el('em'), el('em')); return c; })()
    );
    return mark;
  }

  function appendTitle(h2, cfg) {
    if (cfg.grad) {
      h2.append(
        document.createTextNode(cfg.grad.before || ''),
        el('span', 'sk-grad', cfg.grad.text),
        document.createTextNode(cfg.grad.after || '')
      );
    } else {
      h2.textContent = cfg.title || '';
    }
  }

  /* Template parts can be dragged in the editor. cfg.offsets = { partKey: [dx, dy] } in percent
     of the slide (cqw/cqh), applied with the independent `translate` property so entrance
     animations, which use `transform`, still work. */
  function part(node, key, cfg) {
    node.dataset.part = key;
    const off = cfg?.offsets?.[key];
    if (Array.isArray(off) && off.length === 2 && off.every(Number.isFinite) && (off[0] || off[1])) {
      node.style.translate = `${clamp(off[0], -100, 100)}cqw ${clamp(off[1], -100, 100)}cqh`;
    }
    return node;
  }

  function head(wrap, cfg) {
    if (cfg.kicker) wrap.append(part(el('p', 'sk-kicker sk-reveal', cfg.kicker), 'kicker', cfg));
    const h2 = el('h2', 'sk-h2 sk-reveal');
    appendTitle(h2, cfg);
    wrap.append(part(h2, 'title', cfg));
    if (cfg.intro) wrap.append(part(el('p', 'sk-subtitle sk-reveal', cfg.intro), 'intro', cfg));
  }

  const layouts = {

    cover(cfg) {
      const sec = el('section', 'sk-slide sk-hero');
      const wrap = el('div', 'sk-wrap');
      const mark = heroMark();
      const title = el('h1', 'sk-title');
      if (cfg.ghost) title.append(el('b', null, cfg.ghost));
      title.append(el('span', 'cn', cfg.cn || cfg.title || ''), el('span', 'en', cfg.en || cfg.title || ''));
      mark.append(title);
      if (cfg.tagline) mark.append(el('p', 'sk-hero-tagline', cfg.tagline));
      wrap.append(part(mark, 'hero', cfg));
      if (cfg.meta && cfg.meta.length) {
        const meta = part(el('div', 'sk-hero-meta'), 'meta', cfg);
        cfg.meta.forEach(m => meta.append(el('span', null, m)));
        wrap.append(meta);
      }
      sec.append(wrap);
      return { element: sec, config: cfg };
    },

    section(cfg) {
      const sec = el('section', 'sk-slide');
      const wrap = el('div', 'sk-wrap');
      head(wrap, cfg);
      if (cfg.subtitle) wrap.append(part(el('p', 'sk-subtitle sk-reveal', cfg.subtitle), 'subtitle', cfg));
      sec.append(wrap);
      return { element: sec, config: cfg };
    },

    cards(cfg) {
      const sec = el('section', 'sk-slide');
      sec.dataset.size = 'compact';
      const wrap = el('div', 'sk-wrap');
      head(wrap, cfg);
      const items = cfg.items || [];
      const grid = el('div', 'sk-cards sk-reveal');
      const cols = cfg.cols || (items.length <= 2 ? 2 : items.length <= 3 ? 3 : 4);
      grid.classList.add('sk-cards-' + clamp(Number(cols) || 4, 2, 4));
      items.forEach((item, i) => {
        const card = part(el('article', 'sk-card'), 'item-' + i, cfg);
        applyDetail(card, item);
        if (item.ico) card.append(el('span', 'sk-ico', item.ico));
        if (item.title) card.append(el('h3', null, item.title));
        if (item.text) card.append(el('p', null, item.text));
        grid.append(card);
      });
      wrap.append(grid);
      if (cfg.source) wrap.append(part(el('p', 'sk-source sk-reveal', cfg.source), 'source', cfg));
      sec.append(wrap);
      return { element: sec, config: cfg };
    },

    split(cfg) {
      const sec = el('section', 'sk-slide');
      sec.dataset.size = 'compact';
      const wrap = el('div', 'sk-wrap');
      head(wrap, cfg);
      const box = el('div', 'sk-split sk-reveal');
      [['pro', cfg.pro, '支持的声音'], ['con', cfg.con, '反对的声音']].forEach(([kind, item, fallback]) => {
        if (!item) return;
        const card = part(el('div', 'sk-card'), kind, cfg);
        applyDetail(card, item);
        card.tabIndex = 0;
        card.append(el('span', 'sk-tag ' + kind, item.tag || fallback));
        card.append(el('p', null, item.text));
        box.append(card);
      });
      wrap.append(box);
      if (cfg.source) wrap.append(part(el('p', 'sk-source sk-reveal', cfg.source), 'source', cfg));
      sec.append(wrap);
      return { element: sec, config: cfg };
    },

    angles(cfg) {
      const sec = el('section', 'sk-slide');
      sec.dataset.size = 'compact';
      const wrap = el('div', 'sk-wrap');
      head(wrap, cfg);
      const box = el('div', 'sk-angles sk-reveal');
      (cfg.items || []).forEach((item, i) => {
        const card = part(el('article', 'sk-angle'), 'item-' + i, cfg);
        applyDetail(card, item);
        card.tabIndex = 0;
        card.append(el('h3', null, item.title));
        if (item.claim) card.append(el('p', 'sk-angle-claim', item.claim));
        if (item.line) card.append(el('p', 'sk-angle-line', item.line));
        if (item.for) card.append(el('p', 'sk-angle-for', '适合：' + item.for));
        box.append(card);
      });
      wrap.append(box);
      if (cfg.source) wrap.append(part(el('p', 'sk-source sk-reveal', cfg.source), 'source', cfg));
      sec.append(wrap);
      return { element: sec, config: cfg };
    },

    steps(cfg) {
      const sec = el('section', 'sk-slide');
      sec.dataset.size = 'compact';
      const wrap = el('div', 'sk-wrap');
      head(wrap, cfg);
      const box = el('div', 'sk-steps sk-reveal');
      (cfg.items || []).forEach((item, i) => {
        const row = part(el('div', 'sk-step'), 'item-' + i, cfg);
        applyDetail(row, item);
        row.tabIndex = 0;
        if (item.no != null) row.append(el('span', 'sk-step-no', item.no));
        row.append(el('p', null, item.text));
        box.append(row);
      });
      wrap.append(box);
      if (cfg.source) wrap.append(part(el('p', 'sk-source sk-reveal', cfg.source), 'source', cfg));
      sec.append(wrap);
      return { element: sec, config: cfg };
    },

    quote(cfg) {
      const sec = el('section', 'sk-slide');
      sec.dataset.size = 'compact';
      const wrap = el('div', 'sk-wrap');
      head(wrap, cfg);
      const block = el('blockquote', 'sk-quote sk-reveal');
      (cfg.paragraphs || []).forEach((item, i) => {
        const p = part(el('p', null, item.text), 'item-' + i, cfg);
        applyDetail(p, item);
        p.tabIndex = 0;
        block.append(p);
      });
      wrap.append(block);
      if (cfg.source) wrap.append(part(el('p', 'sk-source sk-reveal', cfg.source), 'source', cfg));
      sec.append(wrap);
      return { element: sec, config: cfg };
    },

    gallery(cfg) {
      const sec = el('section', 'sk-slide');
      const wrap = el('div', 'sk-wrap');
      head(wrap, cfg);
      const grid = el('div', 'sk-gallery sk-reveal');
      (cfg.items || []).forEach((item, i) => {
        const fig = part(el('figure', 'sk-thumb sk-expand-card'), 'item-' + i, cfg);
        bindEntrance(fig, item);
        fig.tabIndex = 0;
        fig.dataset.img = resolveSrc(item.src || '', url => { fig.dataset.img = url; });
        fig.dataset.cap = item.cap || '';
        fig.dataset.type = item.type || 'image';
        if (item.poster) fig.dataset.poster = resolveSrc(item.poster, url => { fig.dataset.poster = url; });
        const media = el(item.type === 'video' ? 'video' : 'img');
        media.alt = item.cap || '';
        if (item.type === 'video') {
          // Looping preview clips play in the show; the editor keeps them on their first frame.
          media.muted = true; media.loop = true; media.autoplay = !document.querySelector('.sk-embedded');
          media.setAttribute('playsinline', '');
          media.setAttribute('preload', 'metadata');
          if (item.poster) media.poster = resolveSrc(item.poster, url => { media.poster = url; });
        }
        const size = (nw, nh) => {
          const maxW = 158, maxH = 210;
          const scale = Math.min(maxW / Math.max(1, nw), maxH / Math.max(1, nh));
          media.style.width = Math.max(1, Math.round(nw * scale)) + 'px';
          media.style.height = Math.max(1, Math.round(nh * scale)) + 'px';
        };
        if (item.type === 'video') {
          media.addEventListener('loadedmetadata', () => size(media.videoWidth, media.videoHeight));
        } else {
          media.addEventListener('load', () => size(media.naturalWidth, media.naturalHeight));
        }
        if (item.type === 'video') lazySource(media, item.src || '');
        else media.src = resolveSrc(item.src || '', url => { media.src = url; });
        fig.append(media, el('span', null, item.cap || ''));
        grid.append(fig);
      });
      wrap.append(grid);
      if (cfg.source) wrap.append(part(el('p', 'sk-source sk-reveal', cfg.source), 'source', cfg));
      sec.append(wrap);
      return { element: sec, config: cfg };
    },

    table(cfg) {
      const sec = el('section', 'sk-slide');
      const wrap = el('div', 'sk-wrap');
      head(wrap, cfg);
      if (cfg.caption) wrap.append(el('p', 'sk-caption sk-reveal', cfg.caption));
      const scroll = part(el('div', 'sk-table-scroll sk-reveal'), 'table', cfg);
      scroll.tabIndex = 0;
      scroll.setAttribute('aria-label', cfg.ariaLabel || '数据表，可上下滚动');
      const table = el('table', 'sk-table');
      const thead = el('thead');
      const headRow = el('tr');
      (cfg.columns || []).forEach(name => headRow.append(el('th', null, String(name))));
      thead.append(headRow);
      table.append(thead);
      const tbody = el('tbody');
      (cfg.rows || []).forEach(row => {
        const tr = el('tr');
        (Array.isArray(row) ? row : (cfg.columns || []).map(c => row[c])).forEach(value => {
          tr.append(el('td', null, String(value ?? '—')));
        });
        tbody.append(tr);
      });
      table.append(tbody);
      scroll.append(table);
      wrap.append(scroll);
      if (cfg.source) wrap.append(el('p', 'sk-caption sk-reveal', cfg.source));
      sec.append(wrap);
      return { element: sec, config: cfg };
    },

    thankyou(cfg) {
      cfg = cfg || {};
      const sec = el('section', 'sk-slide sk-hero sk-thanks');
      const wrap = el('div', 'sk-wrap');
      const mark = heroMark();
      const title = el('h2', 'sk-title');
      if (cfg.ghost) title.append(el('b', null, cfg.ghost));
      title.append(el('span', 'cn', cfg.cn || '感谢观看'), el('span', 'en', cfg.en || cfg.cn || '感谢观看'));
      mark.append(title);
      if (cfg.tagline) mark.append(el('p', 'sk-hero-tagline', cfg.tagline));
      wrap.append(part(mark, 'hero', cfg));
      sec.append(wrap);
      return { element: sec, config: cfg };
    },

    canvas(cfg, master) {
      const sec = el('section', 'sk-slide sk-canvas-slide');
      const frame = el('div', 'sk-canvas');
      frame.setAttribute('role', 'group');
      frame.setAttribute('aria-label', cfg.title || '自由画布');
      if (cfg.fill || master?.fill) frame.style.backgroundColor = cfg.fill || master.fill;
      const lower = Array.isArray(master?.objects) ? master.objects : [];
      const upper = Array.isArray(cfg.objects) ? cfg.objects : [];
      const rects = new Map();
      for (const obj of [...lower, ...upper]) {
        if (!obj || typeof obj.id !== 'string' || obj.type === 'line' || obj.hidden === true) continue;
        const w = finite(obj.w, 30, 1, 100), h = finite(obj.h, 20, 1, 100);
        rects.set(obj.id, { x: finite(obj.x, 10, 0, 100 - w), y: finite(obj.y, 10, 0, 100 - h), w, h });
      }
      [...lower, ...upper].forEach((obj, index) => {
        const inherited = index < lower.length;
        if (!obj || !OBJECT_TYPES.includes(obj.type)) return;
        const geometry = obj.type === 'line' ? lineGeometry(obj, rects) : obj;
        const layer = inherited ? ' sk-object-inherit' : '';
        const box = el('div', 'sk-object sk-object-' + obj.type + layer);
        if (!inherited) {
          box.dataset.object = index - lower.length;
          // Hidden objects stay in the project for editing but never play or show.
          if (obj.hidden === true) box.classList.add('sk-object-hidden');
          else bindEntrance(box, obj);
        }
        const size = (val, fallback, min, max) => clamp(Number.isFinite(val) ? val : fallback, min, max);
        const w = size(geometry.w, 30, 1, 100);
        const h = size(geometry.h, 20, 1, 100);
        Object.assign(box.style, {
          left: `${size(geometry.x, 10, 0, 100 - w)}%`, top: `${size(geometry.y, 10, 0, 100 - h)}%`,
          width: `${w}%`, height: `${h}%`,
          // Separate the authored angle from the timeline's animated transform.
          rotate: Number.isFinite(obj.rotation) && obj.rotation % 360 !== 0 ? `${obj.rotation % 360}deg` : '',
          // filter, not opacity: entrance/exit effects animate opacity, and the two multiply.
          filter: Number.isFinite(obj.opacity) && obj.opacity < 100 ? `opacity(${clamp(obj.opacity, 0, 100)}%)` : '',
        });
        // Mirror the content, not the box, so editor handles keep their corners.
        // Text never mirrors: reversed glyphs are never what an author wants.
        if (obj.type !== 'text' && (obj.flipX === true || obj.flipY === true)) {
          box.classList.add('sk-object-flipped');
          box.style.setProperty('--sk-flip', `${obj.flipX === true ? -1 : 1} ${obj.flipY === true ? -1 : 1}`);
        }
        if (obj.type === 'text') {
          renderObjectText(box, obj);
          // autofit: shrink the text until it fits the box (like PowerPoint's 'shrink text on overflow').
          // Fit once the box is laid out (the observer fires on first layout and on every resize).
          if (obj.autofit === true) { box.classList.add('sk-autofit'); fitObserver?.observe(box); }
          box.style.color = obj.color || 'inherit';
          if (typeof obj.fill === 'string') box.style.backgroundColor = obj.fill;
          if (gradientOf(obj)) box.style.backgroundImage = cssGradient(gradientOf(obj));
          if (Number.isFinite(obj.padding) && obj.padding > 0) {
            // Keep the authored box size and leave content space even on small boxes.
            box.style.setProperty('--sk-text-padding', `min(${size(obj.padding, 0, 0, 80) / 10}cqw, calc(${w}cqw * .4), calc(${h}cqh * .4))`);
          }
          if (['solid', 'dashed', 'dotted'].includes(obj.borderStyle)) {
            box.style.borderStyle = obj.borderStyle;
            box.style.borderWidth = `min(${size(obj.borderWidth, 8, 1, 32) / 10}cqw, calc(${w}cqw * .08), calc(${h}cqh * .08))`;
            box.style.borderColor = 'var(--sk-fg)';
            if (typeof obj.borderColor === 'string') box.style.borderColor = obj.borderColor;
          }
          if (Number.isFinite(obj.cornerRadius) && obj.cornerRadius > 0) {
            box.style.setProperty('--sk-text-radius', `min(${size(obj.cornerRadius, 0, 0, 80) / 10}cqw, ${w / 2}cqw, ${h / 2}cqh)`);
          }
          if (['soft', 'strong'].includes(obj.boxShadow)) box.dataset.boxShadow = obj.boxShadow;
          box.style.fontSize = `${size(obj.fontSize, 36, 8, 180) / 10}cqw`;
          if (['left', 'center', 'right'].includes(obj.align)) box.style.textAlign = obj.align;
          if (obj.verticalAlign === 'middle') box.style.alignContent = 'safe center';
          if (obj.verticalAlign === 'bottom') box.style.alignContent = 'safe end';
          if (obj.bold) box.style.fontWeight = '700';
          if (obj.italic === true) box.style.fontStyle = 'italic';
          const decorations = [];
          if (obj.underline === true) decorations.push('underline');
          if (obj.strikethrough === true) decorations.push('line-through');
          if (decorations.length && !runsDecorate(textRuns(obj))) box.style.textDecoration = decorations.join(' ');
          if (Number.isFinite(obj.letterSpacing) && obj.letterSpacing !== 0) {
            box.style.letterSpacing = `${clamp(obj.letterSpacing, -8, 40) / 10}cqw`;
          }
          if (obj.fontFamily) box.style.fontFamily = fontStack(obj.fontFamily);
          if (Number.isFinite(obj.lineHeight)) box.style.lineHeight = String(clamp(obj.lineHeight, 1, 3));
          // Text columns.
          if (Number.isFinite(obj.columns) && obj.columns > 1) { box.style.columnCount = String(clamp(obj.columns | 0, 2, 4)); box.style.columnGap = `${size(obj.columnGap, 30, 0, 200) / 10}cqw`; }
          applyTextEffects(box, obj.textEffects);
        } else if (obj.type === 'image') {
          const img = el('img');
          img.alt = obj.alt || '';
          img.draggable = false;
          if (['cover', 'fill'].includes(obj.fit)) img.style.objectFit = obj.fit;
          // Only "cover" crops, so only it has a crop position to choose.
          if (obj.fit === 'cover' && ['top', 'bottom', 'left', 'right'].includes(obj.focus)) img.style.objectPosition = obj.focus;
          // crop: {l,t,r,b} percent trimmed from each source edge; the remaining part fills the box.
          applyImageCrop(img, obj.crop);
          if (obj.mask === 'ellipse') box.style.clipPath = 'ellipse(50% 50% at 50% 50%)';
          const filters = [];
          if (Number.isFinite(obj.brightness) && obj.brightness !== 100) filters.push(`brightness(${clamp(obj.brightness, 0, 200)}%)`);
          if (Number.isFinite(obj.contrast) && obj.contrast !== 100) filters.push(`contrast(${clamp(obj.contrast, 0, 200)}%)`);
          if (obj.filter === 'grayscale') filters.push('grayscale(1)');
          if (obj.filter === 'sepia') filters.push('sepia(.85)');
          if (obj.filter === 'blur') filters.push('blur(.3cqw)');
          if (obj.filter === 'saturate') filters.push('saturate(1.8)');
          if (filters.length) img.style.filter = filters.join(' ');
          if (Number.isFinite(obj.cornerRadius) && obj.cornerRadius > 0) {
            img.style.borderRadius = `min(${size(obj.cornerRadius, 0, 0, 80) / 10}cqw, ${w / 2}cqw, ${h / 2}cqh)`;
          }
          if (['solid', 'dashed', 'dotted'].includes(obj.strokeStyle)) {
            img.style.border = `min(${size(obj.strokeWidth, 6, 1, 40) / 10}cqw, calc(${w}cqw * .2), calc(${h}cqh * .2)) ${obj.strokeStyle}`;
            img.style.borderColor = typeof obj.strokeColor === 'string' ? obj.strokeColor : 'var(--sk-fg)';
          }
          const src = typeof obj.src === 'string' ? obj.src.trim() : '';
          if (src) {
            // Images resolve at once (small, and pages may need their size); refs decode on first use.
            if (isMediaRef(src)) img.src = resolveSrc(src, url => { img.src = url; });
            else if (safeProtocol(src) || /^data:image\/(png|jpeg|gif|webp|avif);base64,/i.test(src)) img.src = src;
          }
          img.decoding = 'async';
          box.append(img);
        } else if (obj.type === 'line') {
          box.append(lineSvg(obj, geometry));
          box.setAttribute('aria-hidden', 'true');
        } else if (obj.type === 'table') {
          box.append(tableNode(obj));
          box.style.fontSize = `${size(obj.fontSize, 22, 8, 80) / 10}cqw`;
        } else if (obj.type === 'chart') {
          box.append(chartSvg(obj, w, h));
        } else if (obj.type === 'diagram') {
          box.append(diagramNode(obj));
          box.style.fontSize = `${size(obj.fontSize, 24, 8, 80) / 10}cqw`;
          if (typeof obj.fill === 'string' && obj.fill) box.style.setProperty('--sk-dg-fill', obj.fill);
        } else if (obj.type === 'media') {
          box.append(mediaNode(obj));
        } else if (obj.type === 'scene3d') {
          if (global.SlideKitScene) global.SlideKitScene(box, obj);
          else box.append(el('span', 'sk-3d-fallback', obj.label || '3D 场景'));
        } else if (obj.type === 'ink') {
          box.append(inkSvg(obj, w, h));
          box.setAttribute('aria-hidden', 'true');
        } else if (obj.type === 'shape') {
          box.append(presetShape(obj));
          if (['soft', 'strong'].includes(obj.boxShadow)) box.dataset.boxShadow = obj.boxShadow;
          box.setAttribute('aria-hidden', 'true');
        } else {
          const shape = el('div', 'sk-object-shape');
          shape.style.backgroundColor = obj.fill === 'none' ? 'transparent' : obj.fill || 'var(--sk-cyan)';
          if (gradientOf(obj)) shape.style.backgroundImage = cssGradient(gradientOf(obj));
          if (['solid', 'dashed', 'dotted'].includes(obj.strokeStyle)) {
            shape.style.borderStyle = obj.strokeStyle;
            shape.style.borderWidth = `min(${size(obj.strokeWidth, 6, 1, 40) / 10}cqw, calc(${w}cqw * .2), calc(${h}cqh * .2))`;
            shape.style.borderColor = typeof obj.strokeColor === 'string' ? obj.strokeColor : 'var(--sk-fg)';
          }
          if (obj.type === 'rect' && Number.isFinite(obj.cornerRadius) && obj.cornerRadius > 0) {
            shape.style.borderRadius = `min(${size(obj.cornerRadius, 0, 0, 80) / 10}cqw, ${w / 2}cqw, ${h / 2}cqh)`;
          }
          // The box clips overflow, so a shadowed shape is inset to keep its shadow visible.
          if (['soft', 'strong'].includes(obj.boxShadow)) box.dataset.boxShadow = obj.boxShadow;
          box.append(shape);
          box.setAttribute('aria-hidden', 'true');
        }
        if (!inherited) {
          if (obj.type === 'scene3d' && typeof obj.id === 'string') box.dataset.sceneId = obj.id;
          if (typeof obj.sceneTarget === 'string' && obj.sceneTarget) box.dataset.sceneTarget = obj.sceneTarget;
          if (obj.type === 'text' && typeof obj.sceneText === 'string' && obj.sceneText.trim()) box.dataset.sceneBind = obj.sceneText;
          if (Array.isArray(obj.sceneChapters) && obj.sceneChapters.length) {
            box.dataset.sceneChapters = obj.sceneChapters.filter(Number.isInteger).join(',');
            box.dataset.sceneMode = obj.sceneMode === 'dim' ? 'dim' : 'hide';
          }
          if (obj.type === 'text' && typeof obj.toggleLabels === 'string' && obj.toggleLabels.includes('|')) box.dataset.sceneToggleLabels = obj.toggleLabels;
        }
        const link = validLink(obj.link);
        if (link && !inherited) {
          box.dataset.link = link;
          box.classList.add('sk-object-link');
          box.title = obj.linkTitle || (/^(https?|mailto):/i.test(link) ? link : '跳转');
        }
        frame.append(box);
      });
      sec.append(frame);
      return { element: sec, config: cfg };
    },

    custom(cfg) {
      const sec = el('section', 'sk-slide');
      const wrap = el('div', 'sk-wrap');
      head(wrap, cfg);
      const body = el('div', 'sk-reveal');
      if (typeof cfg.html === 'string') body.innerHTML = cfg.html;
      else if (cfg.node) body.append(cfg.node);
      wrap.append(body);
      if (cfg.source) wrap.append(part(el('p', 'sk-source sk-reveal', cfg.source), 'source', cfg));
      sec.append(wrap);
      return { element: sec, config: cfg };
    },
  };

  /* ============================================================
     Deck：装配 + 导航 + 切换动画 + 增删改 + 预览
     ============================================================ */
  const T_CLASSES = ['sk-t-fade', 'sk-t-rise', 'sk-t-slideLeft', 'sk-t-slideRight', 'sk-t-zoom', 'sk-t-flip', 'sk-t-wipe'];

  function create(root, options) {
    options = options || {};
    const host = typeof root === 'string' ? $(root) : (root || document.body);
    host.dataset.slidekit = '';
    if (options.embedded) host.classList.add('sk-embedded');

    // Page shape: every canvas and template slide uses the project's aspect ratio.
    function applyAspect() {
      const a = parseAspect(options.aspect);
      setAspect(a);
      host.style.setProperty('--sk-aspect-w', a[0]);
      host.style.setProperty('--sk-aspect-h', a[1]);
    }
    applyAspect();
    installFonts(options.fonts);
    const theme = options.theme || 'dark';
    document.documentElement.setAttribute('data-slidekit-theme', theme);

    const stage = el('div', 'sk-stage');
    stage.setAttribute('aria-hidden', 'true');
    const deck = el('div', 'sk-deck');
    const topbar = el('header', 'sk-topbar');
    const brand = el('div', 'sk-brand', options.brand || 'SLIDEKIT');
    const track = el('div', 'sk-progress-track');
    track.append(el('i'));
    const readout = el('div', 'sk-page-readout');
    const pageNow = el('b', null, '01');
    const pageTotal = el('span', null, '00');
    readout.append(pageNow, ' / ', pageTotal);
    topbar.append(brand, track, readout);
    const dotsNav = el('nav', 'sk-dots');
    host.append(stage, topbar, deck, dotsNav);

    const backgroundTarget = options.background !== 'none' ? stage : null;

    /* 工具条 */
    const toolbar = el('div', 'sk-toolbar');
    const fsBtn = el('button', 'sk-tool-btn', '⛶ 全屏');
    fsBtn.type = 'button';
    fsBtn.title = '全屏放映 (F)';
    fsBtn.addEventListener('click', () => toggleFullscreen());
    const printBtn = el('button', 'sk-tool-btn', '⎙ 打印');
    printBtn.type = 'button';
    printBtn.title = '打印 / 导出 PDF (Ctrl+P)';
    printBtn.addEventListener('click', () => global.print());
    const autoBtn = el('button', 'sk-tool-btn');
    autoBtn.type = 'button';
    autoBtn.hidden = options.embedded || !options.autoplay;
    autoBtn.addEventListener('click', toggleAutoplay);
    toolbar.append(fsBtn, printBtn, autoBtn);
    host.append(toolbar);

    const fsTarget = options.fullscreenTarget || document.documentElement;
    function toggleFullscreen() {
      if (document.fullscreenElement) document.exitFullscreen().catch(() => { });
      else fsTarget.requestFullscreen().catch(() => { });
    }

    /* ---- 状态 ---- */
    const slides = [];
    const dots = [];
    let current = 0;
    let lockUntil = 0;
    let wheelAccumulator = 0;
    let clickAdvance = options.clickAdvance !== false;

    function nearestSlide() {
      const scrollTop = deck.scrollTop;
      let nearest = 0, distance = Infinity;
      slides.forEach((slide, index) => {
        const value = Math.abs(slide.element.offsetTop - scrollTop);
        if (value < distance) { distance = value; nearest = index; }
      });
      return nearest;
    }

    /* 每个 click 开始一组；with/after 相对于组内上一效果。 */
    let timelineSlide;
    let groups = [];
    let played = 0;
    let runs = [];
    let previewing = false;
    const motionMs = (value, fallback) => Number.isFinite(value) ? clamp(value, 0, 60000) : fallback;

    function setPending(node, pending) {
      node.classList.toggle('sk-entrance-pending', pending);
      node.inert = pending;
    }

    let seekTime = null;
    function setSeekTime(time) {
      if (seekTime === time) return;
      seekTime = time;
      deck.dispatchEvent(new CustomEvent('slidekit:seek', { detail: time }));
    }

    function resetTimeline(slide, complete = false) {
      setSeekTime(null);
      for (const run of runs) run.cancel();
      runs = [];
      timelineSlide = slide;
      groups = [];
      played = 0;
      if (!slide) return;
      const nodes = $$('.sk-entrance', slide.element);
      if (Array.isArray(slide.config.objects)) {
        const rank = node => {
          if (node.dataset.object == null) return -1;
          const value = slide.config.objects[node.dataset.object]?.animationOrder;
          return Number.isFinite(value) ? value : Infinity;
        };
        nodes.sort((a, b) => rank(a) - rank(b));
      }
      const queue = nodes.flatMap(node => (animationSpecs.get(node) || []).map(spec => ({ node, spec })));
      const order = spec => Number.isFinite(spec.order) ? spec.order : Infinity;
      queue.sort((a, b) => (order(a.spec) === order(b.spec) ? 0 : order(a.spec) < order(b.spec) ? -1 : 1));
      for (const { node, spec } of queue) {
        const trigger = spec.trigger || 'with';
        const duration = motionMs(spec.durationMs, 500);
        if (!groups.length || trigger === 'click') groups.push({ click: trigger === 'click', effects: [] });
        const effects = groups.at(-1).effects;
        const previous = effects.at(-1);
        const precedingOnNode = effects.findLast(effect => effect.node === node);
        const relativeStart = previous ? previous.start + (trigger === 'after' ? previous.duration : 0) : 0;
        const start = Math.max(relativeStart, precedingOnNode ? precedingOnNode.start + precedingOnNode.duration : 0) + motionMs(spec.delayMs, 0);
        const transform = entranceTransforms.get(spec.anim) || entranceTransforms.get('up');
        const [kind, frames] = motionEffects.get(spec.anim) || ['in', [{ opacity: 0, transform }, { opacity: 1, transform: 'none' }]];
        const coordinate = value => Number.isFinite(value) ? clamp(value, -2000, 2000) : 0;
        // CSS applies rotate before transform. Express canvas-space motion in the rotated object's local axes.
        const angle = -(parseFloat(node.style.rotate) || 0) * Math.PI / 180;
        const local = (x, y) => {
          x = coordinate(x); y = coordinate(y);
          return angle ? [x * Math.cos(angle) - y * Math.sin(angle), x * Math.sin(angle) + y * Math.cos(angle)].map(v => Math.round(v * 1e6) / 1e6) : [x, y];
        };
        const [x, y] = local(spec.pathX, spec.pathY);
        const endpoint = `translate(${x}px, ${y}px)`;
        const c = spec.pathControls;
        const controls = Array.isArray(c) && c.length === 4 ? [...local(c[0], c[1]), ...local(c[2], c[3])] : null;
        effects.push({ node, spec, start, duration, kind, frames, endpoint, path: { x, y, endpoint, controls } });
      }
      const editing = options.embedded && !previewing;
      restoreTimeline(complete && !editing ? groups.length : 0, editing);
      if (complete || editing) played = groups.length;
      else if (groups[0] && !groups[0].click) playGroup();
    }

    function restoreTimeline(count, editing = false) {
      const initialized = new Set();
      for (const { effects } of groups) for (const { node, kind } of effects) {
        if (initialized.has(node)) continue;
        initialized.add(node);
        node.style.transform = '';
        setPending(node, !editing && kind === 'in');
      }
      for (const { effects } of groups.slice(0, count)) for (const { node, kind, endpoint } of effects) {
        if (kind === 'in' || kind === 'out') setPending(node, kind === 'out');
        if (kind === 'path') node.style.transform = endpoint;
      }
    }

    function settleTimeline() {
      setSeekTime(null);
      for (const run of runs) run.cancel();
      runs = [];
      restoreTimeline(played);
    }

    function effectKeyframes(node, kind, frames, path) {
      const base = node.style.transform;
      if (kind === 'path') return pathFrames(base, path);
      return base ? frames.map(frame => frame.transform ? { ...frame, transform: `${base} ${frame.transform === 'none' ? '' : frame.transform}`.trim() } : frame) : frames;
    }

    function seekPreview(ms) {
      if (!options.embedded || timelineSlide !== slides[current] || !groups.length || !Number.isFinite(ms)) return;
      previewing = true;
      setSeekTime(ms);
      slides[current].element.classList.remove(...T_CLASSES);
      dismissPreview();
      for (const run of runs) run.cancel();
      runs = [];
      restoreTimeline(0);
      played = 0;
      let offset = 0;
      for (const group of groups) {
        if (ms < offset) break;
        played++;
        for (const { node, start, duration, kind, frames, endpoint, path } of group.effects) {
          const elapsed = ms - offset - start;
          if (elapsed < 0) continue;
          if (elapsed >= duration) {
            if (kind === 'in' || kind === 'out') setPending(node, kind === 'out');
            if (kind === 'path') node.style.transform = endpoint;
            continue;
          }
          if (kind === 'in') setPending(node, false);
          if (node.inert) continue;
          const effect = node.animate(effectKeyframes(node, kind, frames, path), { duration, easing: 'ease-out' });
          effect.pause();
          effect.currentTime = elapsed;
          runs.push({ cancel: () => effect.cancel() });
        }
        offset += group.effects.reduce((end, effect) => Math.max(end, effect.start + effect.duration), 0);
      }
    }

    function playGroup() {
      const group = groups[played++];
      const finishOnNode = new Map();
      for (const { node, start, duration, kind, frames, endpoint, path } of group.effects) {
        const timer = reducedMotion ? null : setTimeout(run, start);
        let effect;
        let finished = false;
        function finish() {
          if (finished) return;
          finished = true;
          if (effect) { effect.onfinish = null; effect.cancel(); }
          if (kind === 'in' || kind === 'out') setPending(node, kind === 'out');
          if (kind === 'path') node.style.transform = endpoint;
        }
        if (reducedMotion) { finish(); continue; }
        const preceding = finishOnNode.get(node);
        finishOnNode.set(node, finish);
        function run() {
          preceding?.();
          if (kind === 'in') setPending(node, false);
          if (duration === 0 || (node.inert && kind !== 'in')) { finish(); return; }
          effect = node.animate(effectKeyframes(node, kind, frames, path), { duration, easing: 'ease-out' });
          effect.onfinish = finish;
        }
        runs.push({ cancel() {
          clearTimeout(timer);
          if (effect) { effect.onfinish = null; effect.cancel(); }
        } });
      }
    }

    const autoplay = options.embedded ? null : options.autoplay;
    let autoRunning = !!autoplay, autoTimer, autoUntil = 0, autoRemaining = null;
    const autoDelay = (value, fallback) => Number.isFinite(value) ? clamp(value, 100, 600000) : fallback;
    const groupDuration = group => reducedMotion ? 0 : group.effects.reduce((end, e) => Math.max(end, e.start + e.duration), 0);
    function updateAutoButton() {
      autoBtn.textContent = autoRunning ? '暂停自动放映' : '继续自动放映';
      autoBtn.setAttribute('aria-pressed', String(autoRunning));
    }
    updateAutoButton();
    function suspendAuto() {
      if (autoTimer != null) autoRemaining = Math.max(0, autoUntil - performance.now());
      clearTimeout(autoTimer);
      autoTimer = null;
    }
    function scheduleAuto(duration = 0, reset = true) {
      if (!autoplay || !slides[current]) return;
      if (reset) {
        clearTimeout(autoTimer);
        autoTimer = null;
        autoRemaining = duration + (played < groups.length ? autoDelay(autoplay.stepDelayMs, 700) :
          autoDelay(slides[current].config.advanceMs, autoDelay(autoplay.slideDelayMs, 3500)));
      }
      if (!autoRunning || document.hidden || autoTimer != null || autoRemaining == null) return;
      autoUntil = performance.now() + autoRemaining;
      autoTimer = setTimeout(() => {
        autoTimer = null;
        if (!autoRunning || document.hidden) {
          autoRemaining = Math.max(0, autoUntil - performance.now());
          return;
        }
        autoRemaining = null;
        if (played < groups.length || current < slides.length - 1) advance();
        else if (autoplay.loop === true) {
          if (slides.length === 1) { replay(); }
          else goTo(0);
        } else {
          autoRunning = false;
          updateAutoButton();
        }
      }, autoRemaining);
    }
    function toggleAutoplay() {
      if (!autoplay) return;
      autoRunning = !autoRunning;
      updateAutoButton();
      if (!autoRunning) suspendAuto();
      else if (autoRemaining != null) scheduleAuto(0, false);
      else if (current === slides.length - 1 && played === groups.length) {
        if (slides.length === 1) replay(); else goTo(0);
      } else scheduleAuto();
    }
    if (autoplay) document.addEventListener('visibilitychange', () => {
      if (document.hidden) suspendAuto(); else scheduleAuto(0, false);
    });

    function advance() {
      if (played < groups.length) {
        if (runs.length) settleTimeline();
        playGroup();
        scheduleAuto(groupDuration(groups[played - 1]));
      }
      else if (options.embedded && previewing) stopPreview();
      else if (current < slides.length - 1) goTo(current + 1);
    }

    function retreat() {
      const firstClick = groups[0]?.click ? 0 : 1;
      if (played > firstClick) {
        played--;
        settleTimeline();
        scheduleAuto();
      } else if (options.embedded && previewing) stopPreview();
      else if (current > 0) goTo(current - 1, true);
    }

    function replay() {
      const slide = slides[current];
      if (!slide) return;
      previewing = !!options.embedded;
      host.classList.toggle('sk-previewing', previewing);
      playTransition(slide);
      resetTimeline(slide);
      scheduleAuto(played ? groupDuration(groups[played - 1]) : 0);
    }

    function stopPreview() {
      previewing = false;
      host.classList.remove('sk-previewing');
      resetTimeline(slides[current], true);
    }

    /* ---- 切换动画 ---- */
    function playTransition(slide) {
      const type = slide.config.transition != null ? slide.config.transition : (options.transition || 'fade');
      const node = slide.element;
      const cls = 'sk-t-' + type;
      node.classList.remove(...T_CLASSES);
      const duration = slide.config.transitionMs;
      node.style.animationDuration = Number.isFinite(duration) ? `${motionMs(duration, 0)}ms` : '';
      if (!T_CLASSES.includes(cls) || reducedMotion || duration === 0) return;
      void node.offsetWidth;
      node.classList.add(cls);
    }

    function goTo(index, complete = false) {
      const next = clamp(index, 0, slides.length - 1);
      const slide = slides[next];
      if (!slide) return;
      if (options.embedded && previewing) stopPreview();
      if (current !== next) {
        slides[current]?.element.classList.remove(...T_CLASSES);
        // The editor switches pages without the page transition; 试播 (replay) still shows it.
        if (!options.embedded) playTransition(slide);
      }
      current = next;
      // While this jump's scroll settles, a scroll event from an earlier position must not
      // pull the page back (seen on Linux Chrome after quick successive jumps).
      jumpTarget = { index: next, until: performance.now() + 400 };
      deck.scrollTo({ top: slide.element.offsetTop, behavior: 'instant' });
      syncUI(complete);
    }
    let jumpTarget = null;

    function syncUI(complete = false) {
      if (timelineSlide !== slides[current]) {
        if (options.embedded) { previewing = false; host.classList.remove('sk-previewing'); }
        resetTimeline(slides[current], complete);
        scheduleAuto(!complete && played ? groupDuration(groups[played - 1]) : 0);
      }
      const progress = slides.length > 1 ? current / (slides.length - 1) : 1;
      document.documentElement.style.setProperty('--sk-scroll-progress', progress.toFixed(3));
      pageNow.textContent = pad2(current + 1);
      dots.forEach((dot, index) => dot.classList.toggle('active', index === current));
      slides.forEach((slide, index) => slide.element.classList.toggle('is-active', index === current));
      const last = slides[slides.length - 1];
      document.body.classList.toggle('sk-is-thanks', !!(last && last.config.type === 'thankyou' && current === slides.length - 1));
      // Video and audio load for this page and its neighbours only; far pages stay empty.
      for (const i of [current, current + 1, current - 1]) if (slides[i]) attachSources(slides[i].element);
      dismissPreview();
      if (options.onSlideChange) options.onSlideChange(current, slides[current]);
      deck.dispatchEvent(new CustomEvent('slidekit:slide', { detail: { index: current } }));
    }

    /* ---- 构建与增删改 ---- */
    function buildSlide(spec) {
      const layout = layouts[spec.type];
      if (!layout) throw new Error('SlideKit: unknown layout "' + spec.type + '"');
      const master = spec.type === 'canvas' && !spec.masterDraft && spec.masterId && Array.isArray(options.masters)
        ? options.masters.find(m => m?.id === spec.masterId) : undefined;
      const built = layout(spec, master);
      if (spec.type !== 'canvas' && (options.embedded || spec.objects?.length)) {
        const { element } = layouts.canvas({ objects: spec.objects });
        const layer = element.firstElementChild;
        layer.classList.add('sk-template-objects');
        built.element.append(layer);
      }
      built.element.dataset.page = pad2(slides.length + 1);
      bindExpandCards(built.element);
      return built;
    }

    function makeDot(built, label) {
      const button = el('button', 'sk-dot');
      button.type = 'button';
      button.setAttribute('aria-label', '第 ' + (slides.indexOf(built) + 1) + ' 页' + (label ? ' · ' + label : ''));
      button.addEventListener('click', () => goTo(slides.indexOf(built)));
      return button;
    }

    /* Header/footer bands: { header, footer, pageNumber, date, skipFirst } in options.footer.
       Slides opt out with hideFooter: true. Section labels come from slide.section. */
    function paintFooters() {
      const f = options.footer || {};
      let section = '';
      slides.forEach((s, i) => {
        s.element.querySelector(':scope > .sk-footer')?.remove();
        if (typeof s.config.section === 'string' && s.config.section.trim()) section = s.config.section.trim();
        if (s.config.hideFooter === true || (f.skipFirst === true && i === 0)) return;
        const left = [f.footer, f.showSection === true ? section : ''].filter(v => typeof v === 'string' && v.trim()).join(' · ');
        const date = f.date === true ? new Date().toLocaleDateString('zh-CN') : typeof f.date === 'string' ? f.date : '';
        // Page number format: "n / total" (default), "n", "第 n 页", "Page n", or "01".
        const formats = { total: `${i + 1} / ${slides.length}`, plain: String(i + 1), cn: `第 ${i + 1} 页`, en: `Page ${i + 1}`, pad: pad2(i + 1) };
        const num = f.pageNumber === true ? formats[f.numberFormat] || formats.total : '';
        if (!f.header && !left && !date && !num) return;
        const band = el('div', 'sk-footer');
        band.setAttribute('aria-hidden', 'true');
        if (f.header) band.append(el('span', 'sk-footer-header', f.header));
        const numNode = el('span', 'sk-footer-num', num);
        // Position: br (default) | bc | bl | tr | tl.
        if (['bc', 'bl', 'tr', 'tl'].includes(f.numberPosition)) numNode.dataset.pos = f.numberPosition;
        if (Number.isFinite(f.numberSize)) numNode.style.fontSize = `${clamp(f.numberSize, 8, 60) / 10}cqw`;
        if (typeof f.numberColor === 'string' && f.numberColor) numNode.style.color = f.numberColor;
        if (f.numberStyle === 'badge') numNode.classList.add('sk-footer-badge');
        band.append(el('span', 'sk-footer-left', left), el('span', 'sk-footer-date', date), numNode);
        s.element.append(band);
      });
    }

    function renumber() {
      slides.forEach((s, i) => { s.element.dataset.page = pad2(i + 1); });
      paintFooters();
      dots.forEach((d, i) => d.setAttribute('aria-label', '第 ' + (i + 1) + ' 页'));
      pageTotal.textContent = pad2(slides.length);
    }

    function addAt(spec, index) {
      const built = buildSlide(spec);
      const ref = slides[index] ? slides[index].element : null;
      deck.insertBefore(built.element, ref);
      slides.splice(index, 0, built);
      const button = el('button', 'sk-dot');
      button.type = 'button';
      button.setAttribute('aria-label', '第 ' + (index + 1) + ' 页');
      button.addEventListener('click', () => goTo(slides.indexOf(built)));
      const refDot = dots[index] || null;
      dotsNav.insertBefore(button, refDot);
      dots.splice(index, 0, button);
      renumber();
      return built;
    }

    function add(spec) { return addAt(spec, slides.length); }

    function removeAt(index) {
      if (slides.length <= 1) return;
      const s = slides[index];
      if (!s) return;
      s.element.remove();
      dots[index].remove();
      slides.splice(index, 1);
      dots.splice(index, 1);
      if (current >= slides.length) current = slides.length - 1;
      renumber();
      deck.scrollTo({ top: slides[current].element.offsetTop, behavior: 'auto' });
      syncUI();
    }

    function replaceAt(index, spec) {
      const old = slides[index];
      if (!old) return;
      const built = buildSlide(spec);
      built.element.dataset.page = old.element.dataset.page;
      old.element.replaceWith(built.element);
      slides[index] = built;
      if (index === current) built.element.classList.add('is-active');
      paintFooters();
      syncUI();
      return built;
    }

    function moveAt(from, to) {
      if (from === to || !slides[from]) return;
      const [s] = slides.splice(from, 1);
      slides.splice(to, 0, s);
      const [d] = dots.splice(from, 1);
      dots.splice(to, 0, d);
      slides.forEach(sl => deck.appendChild(sl.element));
      dots.forEach(dt => dotsNav.appendChild(dt));
      if (current === from) current = to;
      renumber();
      deck.scrollTo({ top: slides[current].element.offsetTop, behavior: 'auto' });
      syncUI();
    }

    /* Rebuild the deck from a list of slide specs. Pages whose spec is unchanged since they were
       built keep their elements (and loaded media), so editing one page of a 60-page deck
       rebuilds that page only. A page also rebuilds when anything it depends on outside its own
       spec changed: masters, aspect, footer, theme and fonts all count. */
    const keyOf = spec => { try { return JSON.stringify(spec); } catch (_) { return null; } };
    // Footers are repainted on every rebuild (renumber) and fonts are global, so only what the
    // page markup itself is built from counts here.
    const contextKey = () => keyOf([options.masters || null, options.aspect || null, options.theme || null, ASPECT]);
    let builtContext = null;
    function rebuild(list, keepIndex) {
      list = list || [];
      const context = contextKey();
      const reuse = context === builtContext;
      builtContext = context;
      // Old pages by spec text, so moved or duplicated pages are still reused.
      // The page on screen is always rebuilt: the editor patches its elements in place (text
      // edits, drags, crops), so its markup may no longer match the spec it was built from.
      const pool = new Map();
      if (reuse) for (const s of slides) {
        if (s.key == null || s === slides[current] || s.element.classList.contains('is-active')) continue;
        const bucket = pool.get(s.key) || []; bucket.push(s); pool.set(s.key, bucket);
      }
      const next = list.map(spec => {
        const key = keyOf(spec);
        const old = key != null && pool.get(key)?.shift();
        if (old) {
          old.config = spec;
          // Editor marks belong to the current selection, which the editor repaints after this.
          old.element.querySelectorAll('.canvas-inline-text, .grid-editor, .object-resize, .object-rotate, .selection-bounds, .line-end, .crop-handle, .canvas-grid, .canvas-guide, .canvas-ruler, .object-marquee, .sk-ink-layer').forEach(n => n.remove());
          const marks = ['is-selected', 'is-primary', 'is-locked', 'is-editing-text', 'is-editing-grid', 'is-cropping', 'is-part-selected', 'is-node-selected', 'sk-3d-editing'];
          old.element.querySelectorAll(marks.map(c => '.' + c).join(',')).forEach(n => n.classList.remove(...marks));
          old.element.classList.remove(...T_CLASSES);
          return old;
        }
        const built = buildSlide(spec);
        built.key = key;
        return built;
      });
      // Put the elements in order, removing the ones not reused.
      const keep = new Set(next.map(s => s.element));
      for (const s of slides) if (!keep.has(s.element)) s.element.remove();
      next.forEach((s, i) => { if (deck.children[i] !== s.element) deck.insertBefore(s.element, deck.children[i] || null); });
      slides.length = 0;
      slides.push(...next);
      dotsNav.replaceChildren();
      dots.length = 0;
      slides.forEach(built => { const dot = makeDot(built); dots.push(dot); dotsNav.append(dot); });
      renumber();
      current = clamp(keepIndex || 0, 0, Math.max(0, slides.length - 1));
      // A page kept across the rebuild must have its timeline replayed as if new.
      timelineSlide = null;
      if (slides[current]) deck.scrollTo({ top: slides[current].element.offsetTop, behavior: 'auto' });
      syncUI();
    }

    deck.addEventListener('animationend', event => {
      if (event.target.parentElement === deck && event.animationName.startsWith('skT')) {
        event.target.classList.remove(...T_CLASSES);
      }
    });

    /* ---- 滚轮 / 滚动 / 键盘 / 点击翻页 ---- */
    let scrollTimer = 0;
    let scrollPending = false;
    let previousScrollTop = 0;

    deck.addEventListener('wheel', event => {
      const list = event.target instanceof Element ? event.target.closest('.sk-table-scroll, .sk-gallery') : null;
      if (list && list.scrollHeight > list.clientHeight + 1) {
        wheelAccumulator = 0;
        return;
      }
      event.preventDefault();
      dismissPreview();
      const now = performance.now();
      if (now < lockUntil) return;
      let delta = event.deltaY;
      if (event.deltaMode === 1) delta *= 16;
      else if (event.deltaMode === 2) delta *= 100;
      wheelAccumulator += delta;
      if (Math.abs(wheelAccumulator) < 44) return;
      const direction = wheelAccumulator > 0 ? 1 : -1;
      wheelAccumulator = 0;
      lockUntil = now + 600;
      if (options.embedded && !previewing) goTo(current + direction);
      else if (direction > 0) advance();
      else retreat();
    }, { passive: false });

    deck.addEventListener('scroll', () => {
      const delta = deck.scrollTop - previousScrollTop;
      previousScrollTop = deck.scrollTop;
      deck.style.setProperty('--sk-scroll-shift', clamp(delta * .16, -8, 8) + 'px');
      deck.classList.add('is-scrolling');
      clearTimeout(scrollTimer);
      scrollTimer = setTimeout(() => {
        deck.classList.remove('is-scrolling');
        deck.style.setProperty('--sk-scroll-shift', '0px');
      }, 150);
      if (backgroundApi && backgroundApi.setScroll) backgroundApi.setScroll(deck.scrollTop / Math.max(1, innerHeight));
      if (scrollPending) return;
      scrollPending = true;
      requestAnimationFrame(() => {
        scrollPending = false;
        const index = nearestSlide();
        if (jumpTarget && performance.now() < jumpTarget.until && index !== jumpTarget.index) {
          // A stale position: put the deck back on the page we just jumped to.
          deck.scrollTo({ top: slides[jumpTarget.index].element.offsetTop, behavior: 'instant' });
          return;
        }
        jumpTarget = null;
        if (index !== current) { current = index; syncUI(); }
      });
    }, { passive: true });

    /* 3D scene ↔ page objects. A page object finds its scene by id, else the first scene on its slide. */
    function sceneOf(node, id) {
      const slide = node.closest('.sk-slide');
      const boxes = [...(slide?.querySelectorAll('.sk-object-scene3d') || [])];
      const box = id ? boxes.find(b => b.dataset.sceneId === id) : boxes[0];
      return box?.slidekitScene || null;
    }
    deck.addEventListener('slidekit:scene', event => {
      const slide = event.target.closest('.sk-slide');
      if (!slide) return;
      const { id, chapter, name, playing } = event.detail;
      for (const node of slide.querySelectorAll('[data-scene-bind], [data-scene-chapters], [data-link^="scene"]')) {
        const target = node.dataset.sceneTarget || '';
        if (target && target !== id) continue;
        if (node.dataset.sceneBind) {
          // Text bound to the scene shows the chapter name (or its number) in place of {scene}.
          const text = node.dataset.sceneBind.replace(/\{scene\}/g, name).replace(/\{n\}/g, chapter + 1);
          // The bound text replaces the box's authored text (plain text or its runs wrapper).
          for (const child of [...node.childNodes]) if (child.nodeType === 3 || child.classList?.contains('sk-text-runs') || child.classList?.contains('sk-text-list')) child.remove();
          node.prepend(document.createTextNode(text));
        }
        if (node.dataset.sceneChapters) {
          const on = node.dataset.sceneChapters.split(',').map(Number).includes(chapter + 1);
          node.classList.toggle('sk-scene-off', !on);
          node.classList.toggle('sk-scene-on', on);
        }
        if (/:(toggle|play|pause)$/.test(node.dataset.link || '')) node.setAttribute('aria-pressed', String(playing));
        if (/:toggle$/.test(node.dataset.link || '') && node.dataset.sceneToggleLabels) {
          const [onLabel, offLabel] = node.dataset.sceneToggleLabels.split('|');
          for (const child of [...node.childNodes]) if (child.nodeType === 3 || child.classList?.contains('sk-text-runs') || child.classList?.contains('sk-text-list')) child.remove();
          node.prepend(document.createTextNode(playing ? onLabel : offLabel));
        }
      }
    });

    /* 点击空白处翻到下一页（类 WPS 放映；可关闭） */
    deck.addEventListener('click', event => {
      if (!(event.target instanceof Element)) return;
      const linked = event.target.closest('.sk-run-link[data-link]') || event.target.closest('.sk-object-link[data-link]');
      if (linked && !(options.embedded && !previewing) && !event.target.closest('audio,video')) {
        event.preventDefault();
        const link = linked.dataset.link;
        if (link === 'next') goTo(current + 1);
        else if (link === 'prev') goTo(current - 1);
        else if (link === 'first') goTo(0);
        else if (link === 'last') goTo(slides.length - 1);
        else if (link.startsWith('slide:')) goTo(Number(link.slice(6)) - 1);
        else if (link.startsWith('scene')) {
          const [, id, action, arg] = /^scene(?:@([\w-]+))?:(\w+)(?::(\d+))?$/.exec(link) || [];
          sceneOf(linked, id)?.command(action, arg);
        }
        else global.open(link, '_blank', 'noopener');
        return;
      }
      if (!clickAdvance) return;
      if (event.target.closest('audio,video')) return;
      if (options.embedded && !previewing && event.target.closest('.sk-canvas-slide,.sk-template-objects')) return;
      if (event.target.closest('a,button,input,textarea,select,.sk-expand-card,.sk-thumb,.sk-object-scene3d,.sk-table-scroll,.sk-preview,.sk-preview-backdrop,.sk-toolbar,.sk-dots')) return;
      if (document.body.classList.contains('sk-has-preview')) return;
      advance();
    });

    global.addEventListener('keydown', event => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.target?.isContentEditable) return;
      if (event.key === 'Escape' && previewing) stopPreview();
      const ae = document.activeElement;
      const tag = (ae && ae.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (ae && ae.closest && ae.closest('.sk-table-scroll')) return;
      if (tag === 'BUTTON' && (event.key === ' ' || event.key === 'Spacebar')) return;
      switch (event.key) {
        case 'ArrowDown': case 'PageDown': case 'ArrowRight': case ' ':
          event.preventDefault(); advance(); break;
        case 'ArrowUp': case 'PageUp': case 'ArrowLeft':
          event.preventDefault(); retreat(); break;
        case 'Home': event.preventDefault(); goTo(0); break;
        case 'End': event.preventDefault(); goTo(slides.length - 1); break;
        case 'f': case 'F': toggleFullscreen(); break;
        default: break;
      }
    });

    /* ============================================================
       卡片悬浮放大预览
       ============================================================ */
    const previewBackdrop = el('div', 'sk-preview-backdrop');
    previewBackdrop.setAttribute('aria-hidden', 'true');
    const cardPreview = el('article', 'sk-preview');
    cardPreview.setAttribute('aria-hidden', 'true');
    host.append(previewBackdrop, cardPreview);
    let previewSource = null;
    let previewInteractiveTimer = 0;
    let previewWasEntered = false;

    function previewArea() {
      const parent = cardPreview.offsetParent;
      if (!parent) return { x: 0, y: 0, width: document.documentElement.clientWidth, height: document.documentElement.clientHeight, sx: 1, sy: 1 };
      const rect = parent.getBoundingClientRect();
      const sx = rect.width / parent.offsetWidth || 1;
      const sy = rect.height / parent.offsetHeight || 1;
      return { x: rect.left + (parent.clientLeft - parent.scrollLeft) * sx,
        y: rect.top + (parent.clientTop - parent.scrollTop) * sy,
        width: parent.clientWidth, height: parent.clientHeight, sx, sy };
    }

    function sizePreview() {
      const area = previewArea();
      const width = Math.max(1, area.width - 32);
      const height = Math.max(1, area.height - 32);
      if (cardPreview.classList.contains('is-image')) {
        cardPreview.style.width = `${Math.min(width, area.width * .86)}px`;
        cardPreview.style.height = `${Math.min(height, area.height * .82)}px`;
      }
      cardPreview.style.maxWidth = `${width}px`;
      cardPreview.style.maxHeight = `${height}px`;
      cardPreview.style.setProperty('--pv-target-x', `${(area.width - cardPreview.offsetWidth) / 2}px`);
      cardPreview.style.setProperty('--pv-target-y', `${(area.height - cardPreview.offsetHeight) / 2}px`);
      return area;
    }

    function showCardPreview(card) {
      const area = previewArea();
      if (area.width < 250 || area.height < 160 || getComputedStyle(cardPreview).display === 'none') return;
      const hostSlide = card.closest('.sk-slide');
      if (hostSlide && !hostSlide.classList.contains('is-active')) return;
      if (previewSource === card && document.body.classList.contains('sk-has-preview')) return;
      clearTimeout(previewInteractiveTimer);
      hideCardPreview(previewSource, false);
      previewSource = card;
      previewWasEntered = false;
      document.body.classList.remove('sk-preview-active');
      cardPreview.style.width = '';
      cardPreview.style.height = '';

      const isThumb = card.classList.contains('sk-thumb');
      if (isThumb) {
        cardPreview.classList.remove('is-article');
        cardPreview.classList.add('is-image');
        const isVideo = card.dataset.type === 'video';
        const media = el(isVideo ? 'video' : 'img');
        if (isVideo) {
          media.muted = true; media.loop = true; media.autoplay = true;
          media.setAttribute('playsinline', '');
          if (card.dataset.poster) media.poster = card.dataset.poster;
        }
        media.alt = card.dataset.cap || '';
        const cap = el('div', 'pv-cap', card.dataset.cap || '');
        cardPreview.replaceChildren(media, cap);
        const place = () => {
          if (previewSource !== card) return;
          finishPreviewLayout(card);
        };
        if (isVideo) {
          media.addEventListener('loadedmetadata', place, { once: true });
          media.src = card.dataset.img || '';
          media.play().catch(() => { });
          if (media.readyState >= 1) place();
        } else {
          media.addEventListener('load', place, { once: true });
          media.src = card.dataset.img || '';
          if (media.complete && media.naturalWidth) place();
        }
      } else if (card.dataset.more !== undefined) {
        cardPreview.classList.remove('is-image');
        cardPreview.classList.add('is-article');
        const nodes = [];
        if (card.dataset.label) nodes.push(el('span', 'pv-tag', card.dataset.label));
        if (card.dataset.title) nodes.push(el('h3', null, card.dataset.title));
        card.dataset.more.split('||').map(s => s.trim()).filter(Boolean)
          .forEach(text => nodes.push(el('p', null, text)));
        if (card.dataset.note) nodes.push(el('div', 'pv-note', card.dataset.note));
        const srcUrl = card.dataset.srcUrl || '';
        if (isHttpUrl(srcUrl)) {
          const a = el('a', 'pv-src-link', (card.dataset.srcLabel || '核对来源') + ' ↗');
          a.href = srcUrl; a.target = '_blank'; a.rel = 'noopener noreferrer';
          nodes.push(a);
        }
        cardPreview.replaceChildren(...nodes);
        finishPreviewLayout(card);
      } else {
        cardPreview.classList.remove('is-image', 'is-article');
        const icon = card.querySelector('.sk-ico');
        const heading = card.querySelector('h3');
        const detail = card.querySelector('p');
        cardPreview.replaceChildren(...[icon, heading, detail].filter(Boolean).map(n => n.cloneNode(true)));
        finishPreviewLayout(card);
      }
    }

    function finishPreviewLayout(card) {
      if (previewSource !== card) return;
      const sourceRect = card.getBoundingClientRect();
      cardPreview.classList.add('is-resetting');
      const area = sizePreview();
      cardPreview.style.setProperty('--pv-from-x', `${(sourceRect.left - area.x) / area.sx}px`);
      cardPreview.style.setProperty('--pv-from-y', `${(sourceRect.top - area.y) / area.sy}px`);
      cardPreview.style.setProperty('--pv-scale-x', (sourceRect.width / area.sx / Math.max(1, cardPreview.offsetWidth)).toFixed(4));
      cardPreview.style.setProperty('--pv-scale-y', (sourceRect.height / area.sy / Math.max(1, cardPreview.offsetHeight)).toFixed(4));
      card.classList.add('is-preview-source');
      void cardPreview.offsetWidth;
      cardPreview.classList.remove('is-resetting');
      requestAnimationFrame(() => {
        if (previewSource !== card) return;
        document.body.classList.add('sk-has-preview');
        previewInteractiveTimer = setTimeout(() => {
          if (previewSource !== card) return;
          if (card.classList.contains('sk-thumb')) return;
          document.body.classList.add('sk-preview-active');
          if (cardPreview.matches(':hover')) previewWasEntered = true;
        }, 540);
      });
    }

    function hideCardPreview(card) {
      if (!card || previewSource !== card) return;
      clearTimeout(previewInteractiveTimer);
      previewSource = null;
      previewWasEntered = false;
      card.classList.remove('is-preview-source');
      document.body.classList.remove('sk-preview-active', 'sk-has-preview');
    }

    function dismissPreview() {
      clearTimeout(previewInteractiveTimer);
      if (previewSource) previewSource.classList.remove('is-preview-source');
      previewSource = null;
      document.body.classList.remove('sk-preview-active', 'sk-has-preview');
    }

    cardPreview.addEventListener('pointerenter', () => { previewWasEntered = true; });
    cardPreview.addEventListener('pointerleave', () => {
      if (!previewWasEntered || !previewSource) return;
      hideCardPreview(previewSource);
    });
    previewBackdrop.addEventListener('click', () => hideCardPreview(previewSource));
    global.addEventListener('keydown', event => {
      if (event.key === 'Escape') hideCardPreview(previewSource);
    });

    function bindExpandCards(scope) {
      $$('.sk-expand-card', scope).forEach(card => {
        card.addEventListener('pointerenter', () => showCardPreview(card));
        card.addEventListener('focus', () => showCardPreview(card));
        card.addEventListener('blur', () => { if (!card.matches(':hover')) hideCardPreview(card); });
        card.addEventListener('pointerleave', () => {
          setTimeout(() => {
            if (previewSource !== card) return;
            if (cardPreview.matches(':hover') || card.matches(':hover')) return;
            hideCardPreview(card);
          }, 140);
        });
        card.addEventListener('pointermove', event => {
          const rect = card.getBoundingClientRect();
          card.style.setProperty('--sk-mx', ((event.clientX - rect.left) / rect.width * 100).toFixed(1) + '%');
          card.style.setProperty('--sk-my', ((event.clientY - rect.top) / rect.height * 100).toFixed(1) + '%');
        });
      });
    }

    /* ---- 背景插件 ---- */
    let backgroundApi = null;
    if (backgroundTarget && global.SlideKitBackground) {
      try { backgroundApi = global.SlideKitBackground(backgroundTarget, options); }
      catch (err) { console.warn('[SlideKit] background plugin failed:', err); }
    }

    /* ---- resize ---- */
    if (options.embedded) new ResizeObserver(() => {
      if (slides[current]) deck.scrollTo({ top: slides[current].element.offsetTop, behavior: 'instant' });
      if (previewSource) sizePreview();
    }).observe(host);
    let resizeTimer = 0;
    function handleResize() {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (backgroundApi && backgroundApi.resize) backgroundApi.resize();
        if (slides[current]) deck.scrollTo({ top: slides[current].element.offsetTop, behavior: 'auto' });
        if (previewSource) {
          if (previewArea().width < 250) dismissPreview();
          else sizePreview();
        }
      }, 100);
    }
    global.addEventListener('resize', handleResize);
    global.addEventListener('orientationchange', handleResize);

    /* ---- 对外 API ---- */
    const api = {
      add, addAt, removeAt, replaceAt, moveAt, rebuild,
      goTo, next: () => goTo(current + 1), prev: () => goTo(current - 1),
      advance, retreat, replay, stopPreview, seekPreview,
      presentationState() { return { index: current, count: slides.length, group: played, groups: groups.length }; },
      stepPreview() { if (options.embedded && previewing) advance(); },
      animationSchedule() {
        let offset = 0, click = 0;
        const slide = slides[current];
        if (slide !== timelineSlide || !slide) return [];
        return groups.flatMap((group, index) => {
          if (group.click) click++;
          const rows = group.effects.map(({ node, spec, start, duration, kind }) => {
            const objectIndex = node.dataset.object == null ? null : Number(node.dataset.object);
            const obj = slide.config.objects?.[objectIndex];
            return {
              objectIndex, effectIndex: Array.isArray(obj?.effects) ? obj.effects.indexOf(spec) : null,
              label: obj ? (obj.label || obj.text || obj.alt || '') : node.querySelector('h3')?.textContent || node.textContent,
              anim: spec.anim || 'up', kind, group: index, click, start: offset + start, duration,
              delay: motionMs(spec.delayMs, 0), trigger: spec.trigger || 'with',
            };
          });
          offset += group.effects.reduce((end, e) => Math.max(end, e.start + e.duration), 0);
          return rows;
        });
      },
      addAll: list => list.map(add),
      get current() { return current; },
      get count() { return slides.length; },
      slides,
      element: deck,
      show(index) { goTo(index); },
      setOption(key, value) { options[key] = value; if (key === 'footer') paintFooters(); if (key === 'aspect') applyAspect(); if (key === 'fonts') installFonts(value); },
      setBrand(text) { brand.textContent = text; },
      setClickAdvance(v) { clickAdvance = !!v; },
      syncUI,
    };

    function boot() {
      current = nearestSlide();
      syncUI();
    }
    if (document.readyState === 'complete') requestAnimationFrame(boot);
    else global.addEventListener('load', () => requestAnimationFrame(boot), { once: true });

    return api;
  }

  /* ---------------- 声明式入口 ---------------- */
  function render(config) {
    const deck = create(document.body, config);
    deck.addAll(config.slides || []);
    return deck;
  }

  global.SlideKit = { create, render, layouts, renderObjectText, installFonts, fontStack, isCustomFont, parseAspect, aspect: () => ASPECT, lineGeometry, styleParagraph, paraKeys: ['align', 'lineHeight', 'spaceBefore', 'indent', 'fill', 'border', 'borderColor'], textRuns, mergeRuns, sliceRuns, styleRun, runKeys: RUN_KEYS, applyImageCrop, cropValues, objectTypes: OBJECT_TYPES, setMediaResolver, resolveSrc, isMediaRef, retryMedia, version: '1.1.0' };
})(window);
