/* ============================================================
   SlideKit · 放映批注（画笔、荧光笔、橡皮、激光笔）
   SlideKitInk(deck, { host, getSlideConfig, onKeep, channel })
     deck            SlideKit.create() 返回的放映对象
     host            放映的根元素（工具条放在这里）
     onKeep(map)     结束放映并选择「保留」时，收到 { 页序号: [stroke, …] }
     channel         BroadcastChannel 名称：演讲者视图和放映窗口用它同步笔迹
   每页的笔迹只在放映期间存在，除非用户选择保留（保留后成为 type:'ink' 对象）。
   坐标：笔迹点是该页画布（16:9 等）的百分比，所以缩放窗口、换屏幕都不走样。
   ============================================================ */
(function (global) {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  const COLORS = ['#ff4d4f', '#ffd43b', '#4dabf7', '#51cf66', '#ffffff', '#111111'];
  const PEN_WIDTH = { pen: 4, highlighter: 18 }; // thousandths of the slide width

  function svgNode(tag, attrs) {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs || {})) n.setAttribute(k, v);
    return n;
  }
  function smoothPath(pts) {
    if (pts.length === 1) return `M${pts[0][0]},${pts[0][1]} l0.01,0`;
    let d = `M${pts[0][0]},${pts[0][1]}`;
    for (let i = 1; i < pts.length - 1; i++) {
      const [x, y] = pts[i], [nx, ny] = pts[i + 1];
      d += ` Q${x},${y} ${(x + nx) / 2},${(y + ny) / 2}`;
    }
    const last = pts[pts.length - 1];
    return d + ` L${last[0]},${last[1]}`;
  }
  // Distance from point p to segment a–b (all in the same units).
  function segDist(p, a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const t = dx || dy ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy))) : 0;
    return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
  }

  function SlideKitInk(deck, options = {}) {
    const host = options.host || document.body;
    const strokes = new Map(); // slide index → [{ points, color, width, highlighter }]
    let tool = 'none';         // none | pen | highlighter | eraser | laser
    let color = COLORS[0];
    let drawing = null;
    const channel = options.channel && global.BroadcastChannel ? new BroadcastChannel(options.channel) : null;

    /* ---------- Layer over the current slide ---------- */
    // The drawing surface matches the slide's canvas box when there is one, else the whole slide.
    function surfaceOf(index) {
      const slide = deck.slides[index]?.element;
      if (!slide) return null;
      let layer = slide.querySelector(':scope > .sk-ink-layer');
      if (!layer) {
        layer = document.createElement('div');
        layer.className = 'sk-ink-layer';
        const svg = svgNode('svg', { class: 'sk-ink-live', viewBox: '0 0 1000 1000', preserveAspectRatio: 'none' });
        layer.append(svg);
        slide.append(layer);
      }
      // Align with the canvas (centred, aspect-locked) so ink lands where it was drawn. Measured
      // whenever the page is shown or resized; until it has a size, cover the whole slide.
      const canvas = slide.querySelector('.sk-canvas:not(.sk-template-objects)');
      const s = slide.getBoundingClientRect(), c = canvas?.getBoundingClientRect();
      if (c && c.width > 0 && c.height > 0) {
        Object.assign(layer.style, { left: `${c.left - s.left}px`, top: `${c.top - s.top}px`, width: `${c.width}px`, height: `${c.height}px` });
      } else Object.assign(layer.style, { left: '0', top: '0', width: '100%', height: '100%' });
      if (!layer.dataset.watched && global.ResizeObserver) {
        layer.dataset.watched = '1';
        new ResizeObserver(() => { if (index === current()) paint(index); }).observe(canvas || slide);
      }
      return layer;
    }
    // The SVG's viewBox is the layer's own size in pixels: points (percent) and widths
    // (thousandths of the width) convert directly, so nothing is stretched.
    let size = [1000, 562.5];
    function paint(index) {
      const layer = surfaceOf(index);
      if (!layer) return;
      const svg = layer.firstChild;
      size = [Math.max(1, layer.clientWidth), Math.max(1, layer.clientHeight)];
      svg.setAttribute('viewBox', `0 0 ${size[0]} ${size[1]}`);
      svg.replaceChildren();
      for (const s of strokes.get(index) || []) svg.append(strokePath(s));
      layer.classList.toggle('is-active', tool !== 'none');
    }
    const toPx = pts => pts.map(([x, y]) => [x * size[0] / 100, y * size[1] / 100]);
    function strokePath(s) {
      const path = svgNode('path', {
        d: smoothPath(toPx(s.points)), fill: 'none', stroke: s.color,
        'stroke-width': s.width * size[0] / 1000, 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
      });
      if (s.highlighter) path.setAttribute('opacity', '.4');
      return path;
    }
    const current = () => deck.presentationState().index;
    const pointOf = (layer, event) => {
      const r = layer.getBoundingClientRect();
      return [+((event.clientX - r.left) / r.width * 100).toFixed(2), +((event.clientY - r.top) / r.height * 100).toFixed(2)];
    };

    /* ---------- Drawing ---------- */
    function onDown(event) {
      if (tool === 'none' || event.button > 0) return;
      const layer = event.currentTarget;
      event.preventDefault();
      event.stopPropagation();
      try { layer.setPointerCapture(event.pointerId); } catch (_) { }
      const p = pointOf(layer, event);
      if (tool === 'laser') { drawing = { laser: true, layer }; moveLaser(layer, p); return; }
      if (tool === 'eraser') { drawing = { eraser: true, layer }; eraseAt(p); return; }
      const stroke = { points: [p], color, width: PEN_WIDTH[tool], highlighter: tool === 'highlighter' || undefined };
      if (!stroke.highlighter) delete stroke.highlighter;
      const index = current();
      if (!strokes.has(index)) strokes.set(index, []);
      strokes.get(index).push(stroke);
      drawing = { stroke, layer, index, path: strokePath(stroke) };
      layer.firstChild.append(drawing.path);
    }
    function onMove(event) {
      if (!drawing) {
        if (tool === 'laser' && event.pointerType === 'mouse') moveLaser(event.currentTarget, pointOf(event.currentTarget, event));
        return;
      }
      event.preventDefault();
      const p = pointOf(drawing.layer, event);
      if (drawing.laser) { moveLaser(drawing.layer, p); return; }
      if (drawing.eraser) { eraseAt(p); return; }
      const pts = drawing.stroke.points, last = pts[pts.length - 1];
      if (Math.hypot(p[0] - last[0], p[1] - last[1]) < .15) return; // skip jitter
      pts.push(p);
      drawing.path.setAttribute('d', smoothPath(toPx(pts)));
    }
    function onUp() {
      if (!drawing) return;
      if (drawing.laser) { if (lastPointer !== 'mouse') hideLaser(); }
      else if (drawing.stroke) send({ type: 'set', index: drawing.index, strokes: strokes.get(drawing.index) });
      drawing = null;
    }
    let lastPointer = 'mouse';
    function eraseAt(p) {
      const index = current();
      const list = strokes.get(index);
      if (!list?.length) return;
      const keep = list.filter(s => !s.points.some((q, i) => segDist(p, q, s.points[i + 1] || q) < 2.2));
      if (keep.length === list.length) return;
      strokes.set(index, keep);
      paint(index);
      send({ type: 'set', index, strokes: keep });
    }

    /* ---------- Laser pointer ---------- */
    function moveLaser(layer, [x, y]) {
      let dot = layer.querySelector('.sk-laser');
      if (!dot) { dot = document.createElement('i'); dot.className = 'sk-laser'; layer.append(dot); }
      dot.style.left = x + '%';
      dot.style.top = y + '%';
      dot.hidden = false;
      send({ type: 'laser', index: current(), at: [x, y] });
    }
    function hideLaser() {
      document.querySelectorAll('.sk-laser').forEach(n => { n.hidden = true; });
      send({ type: 'laser', index: current(), at: null });
    }

    /* ---------- Toolbar ---------- */
    const bar = document.createElement('div');
    bar.className = 'sk-ink-bar';
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', '批注工具');
    const toolButtons = {};
    const button = (label, title, run) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'sk-ink-btn';
      b.textContent = label;
      b.title = title;
      b.setAttribute('aria-label', title);
      b.addEventListener('click', event => { event.stopPropagation(); run(); });
      bar.append(b);
      return b;
    };
    for (const [key, label, title] of [['pen', '✎', '画笔 (P)'], ['highlighter', '▍', '荧光笔 (H)'], ['eraser', '⌫', '橡皮 (E)'], ['laser', '●', '激光笔 (L)']]) {
      toolButtons[key] = button(label, title, () => setTool(tool === key ? 'none' : key));
      toolButtons[key].setAttribute('aria-pressed', 'false');
    }
    const swatches = document.createElement('div');
    swatches.className = 'sk-ink-colors';
    for (const c of COLORS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'sk-ink-color';
      b.style.background = c;
      b.title = '颜色 ' + c;
      b.setAttribute('aria-label', '颜色 ' + c);
      b.setAttribute('aria-pressed', String(c === color));
      b.addEventListener('click', event => {
        event.stopPropagation();
        color = c;
        swatches.querySelectorAll('button').forEach(n => n.setAttribute('aria-pressed', String(n === b)));
        if (tool === 'none' || tool === 'eraser' || tool === 'laser') setTool('pen');
      });
      swatches.append(b);
    }
    bar.append(swatches);
    button('✕', '清除本页批注 (Del)', () => clearPage(current()));
    bar.addEventListener('pointerdown', e => e.stopPropagation());
    bar.addEventListener('click', e => e.stopPropagation());
    host.append(bar);

    function setTool(next) {
      tool = next;
      for (const [key, b] of Object.entries(toolButtons)) b.setAttribute('aria-pressed', String(key === tool));
      host.classList.toggle('sk-inking', tool !== 'none');
      host.dataset.inkTool = tool;
      if (tool !== 'laser') hideLaser();
      deck.slides.forEach((_, i) => { const l = deck.slides[i].element.querySelector(':scope > .sk-ink-layer'); if (l) l.classList.toggle('is-active', tool !== 'none'); });
      paint(current());
    }
    function clearPage(index) {
      if (!strokes.get(index)?.length) return;
      strokes.set(index, []);
      paint(index);
      send({ type: 'set', index, strokes: [] });
    }

    /* ---------- Wiring ---------- */
    function bind(index) {
      const layer = surfaceOf(index);
      if (!layer || layer.dataset.bound) return layer;
      layer.dataset.bound = '1';
      layer.addEventListener('pointerdown', event => { lastPointer = event.pointerType; onDown(event); });
      layer.addEventListener('pointermove', onMove);
      layer.addEventListener('pointerup', onUp);
      layer.addEventListener('pointercancel', onUp);
      layer.addEventListener('pointerleave', () => { if (tool === 'laser' && !drawing) hideLaser(); });
      // While a tool is active, a click must not also advance the slide.
      layer.addEventListener('click', event => { if (tool !== 'none') event.stopPropagation(); });
      return layer;
    }
    function refresh() {
      const index = current();
      bind(index);
      paint(index);
    }
    deck.element.addEventListener('slidekit:slide', () => { hideLaser(); refresh(); });
    global.addEventListener('resize', () => requestAnimationFrame(refresh));
    requestAnimationFrame(refresh);

    global.addEventListener('keydown', event => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const key = event.key.toLowerCase();
      const map = { p: 'pen', h: 'highlighter', e: 'eraser', l: 'laser' };
      if (map[key]) { event.preventDefault(); setTool(tool === map[key] ? 'none' : map[key]); }
      else if (event.key === 'Escape' && tool !== 'none') { event.preventDefault(); event.stopImmediatePropagation(); setTool('none'); }
      else if (event.key === 'Delete' || (key === 'c' && event.shiftKey)) clearPage(current());
    }, true);

    /* ---------- Presenter ⇄ audience sync ---------- */
    function send(message) { channel?.postMessage(message); }
    if (channel) channel.onmessage = ({ data }) => {
      if (data?.type === 'set' && Number.isInteger(data.index)) {
        strokes.set(data.index, Array.isArray(data.strokes) ? data.strokes : []);
        if (data.index === current()) paint(data.index);
      } else if (data?.type === 'laser') {
        const layer = surfaceOf(current());
        if (!layer || data.index !== current()) return;
        if (data.at) { let dot = layer.querySelector('.sk-laser'); if (!dot) { dot = document.createElement('i'); dot.className = 'sk-laser'; layer.append(dot); } dot.style.left = data.at[0] + '%'; dot.style.top = data.at[1] + '%'; dot.hidden = false; }
        else layer.querySelectorAll('.sk-laser').forEach(n => { n.hidden = true; });
      } else if (data?.type === 'hello') send({ type: 'all', strokes: [...strokes] });
      else if (data?.type === 'all' && Array.isArray(data.strokes)) {
        for (const [i, list] of data.strokes) if (!strokes.get(i)?.length) strokes.set(i, list);
        paint(current());
      }
    };
    send({ type: 'hello' });

    /* ---------- Keeping the ink ---------- */
    // The strokes on each page, as type:'ink' objects ready to add to the project.
    function inkObjects() {
      const out = {};
      for (const [index, list] of strokes) {
        const clean = list.filter(s => s.points?.length).map(s => ({ ...s, points: s.points.map(p => [+p[0].toFixed(2), +p[1].toFixed(2)]) }));
        if (clean.length) out[index] = { type: 'ink', x: 0, y: 0, w: 100, h: 100, strokes: clean, locked: false, layerName: '放映批注' };
      }
      return out;
    }
    const hasInk = () => [...strokes.values()].some(list => list.length);

    return { setTool, get tool() { return tool; }, clearPage, inkObjects, hasInk, element: bar };
  }

  global.SlideKitInk = SlideKitInk;
})(typeof window !== 'undefined' ? window : globalThis);
