/* Freeform object editing. The runtime renders the same object data without these controls. */
window.createCanvasEditor = function ({ host, activeSlide, refresh, rebuildPanel, saveText, saveLayerName, masterOf, guides }) {
  const types = { text: '文本框', image: '图片', rect: '矩形', ellipse: '椭圆', shape: '形状', line: '线条', table: '表格', chart: '图表', diagram: '图示', media: '音视频', scene3d: '3D 场景', ink: '批注' };
  const lineNames = { straight: '直线', arrow: '箭头线', elbow: '肘形连接线' };
  const chartNames = { bar: '柱状图', stackedBar: '堆积柱状图', line: '折线图', area: '面积图', scatter: '散点图', bubble: '气泡图', radar: '雷达图', pie: '饼图', doughnut: '环形图' };
  const diagramNames = { process: '流程图', hierarchy: '层级图', cycle: '循环图', pyramid: '金字塔', funnel: '漏斗', timeline: '时间线', matrix: '矩阵', radial: '辐射图', venn: '韦恩图' };
  const mediaNames = { video: '视频', audio: '音频' };
  const variants = { line: lineNames, chart: chartNames, diagram: diagramNames, media: mediaNames, shape: null };
  const presetNames = { triangle: '三角形', diamond: '菱形', arrow: '箭头', star: '五角星', hexagon: '六边形',
    parallelogram: '平行四边形', trapezoid: '梯形', pentagon: '五边形', octagon: '八边形', rightTriangle: '直角三角形', chevron: 'V 形箭头',
    homePlate: '五边形箭头', leftArrow: '左箭头', upArrow: '上箭头', downArrow: '下箭头', plus: '十字', star6: '六角星' };
  let selectedSlide, selected = -1, gesture;
  let sceneOrbit = false;
  let selectedNode = null; // { obj, i } — a node inside a diagram
  const sceneEditor = createSceneEditor({ host, changed: () => changed(), refresh: () => refresh(), setOrbit: on => { sceneOrbit = on; } });
  let selectedIndices = new Set();
  let textBrush;
  const textToggles = ['bold', 'italic', 'underline', 'strikethrough'];
  const textToggleOn = (obj, key) => key === 'bold' ? !!obj.bold : obj[key] === true;
  const textChoices = { align: ['left', 'center', 'right'], verticalAlign: ['top', 'middle', 'bottom'], listStyle: ['bullet', 'number'] };
  const textChoiceValue = (obj, key) => obj[key] || (key === 'listStyle' ? '' : textChoices[key][0]);
  const isText = obj => obj?.type === 'text';
  const textFields = {
    fontFamily: { fallback: '', choices: ['', 'sans', 'serif', 'kai', 'mono'], custom: true },
    fontSize: { fallback: 36, min: 8, max: 180 },
    lineHeight: { fallback: 1.2, min: 1, max: 3 },
    letterSpacing: { fallback: 0, min: -8, max: 40 },
    padding: { fallback: 0, min: 0, max: 80 },
    cornerRadius: { fallback: 0, min: 0, max: 80 },
    boxShadow: { fallback: '', choices: ['', 'soft', 'strong'] },
    borderStyle: { fallback: '', choices: ['', 'solid', 'dashed', 'dotted'] },
    borderWidth: { fallback: 8, min: 1, max: 32 },
    borderColor: { fallback: '', color: true },
    color: { fallback: '', color: true },
    fill: { fallback: '', color: true },
  };
  const hasTextBorder = obj => !!textFieldValue(obj, 'borderStyle');
  const borderDetail = key => key === 'borderWidth' || key === 'borderColor';
  const textFieldValue = (obj, key) => {
    const { fallback, choices } = textFields[key];
    return choices ? (choices.includes(obj[key]) || (textFields[key].custom && SlideKit.isCustomFont(obj[key])) ? obj[key] : fallback) : (obj[key] ?? fallback);
  };
  const textAppearanceKeys = ['color', 'fill', 'padding', 'borderStyle', 'borderWidth', 'borderColor', 'cornerRadius', 'boxShadow'];
  const textFormatKeys = ['fontSize', 'fontFamily', ...textToggles, 'align', 'verticalAlign',
    'lineHeight', 'letterSpacing', 'listStyle', ...textAppearanceKeys];
  const textStyles = {
    card: { color: '#12314b', fill: '#e6f3ff', padding: 24, cornerRadius: 22, boxShadow: 'soft' },
    outline: { padding: 18, borderStyle: 'solid', borderWidth: 4, cornerRadius: 28 },
    accent: { color: '#ffffff', fill: '#5342ad', padding: 22, cornerRadius: 18 },
    plain: {},
  };
  function choose(slide, index, toggle = false) {
    const objects = slide.objects || [];
    const group = objects[index]?.group;
    const indices = group ? objects.flatMap((obj, i) => obj.group === group ? [i] : []) : index < 0 ? [] : [index];
    if (!toggle) selectedIndices.clear();
    if (toggle && indices.every(i => selectedIndices.has(i))) indices.forEach(i => selectedIndices.delete(i));
    else indices.forEach(i => selectedIndices.add(i));
    selected = selectedIndices.has(index) ? index : ([...selectedIndices].at(-1) ?? -1);
    if (selectedIndices.size) selectedPart = null;
  }
  const selectedObjects = objects => objects.filter((_, i) => selectedIndices.has(i));
  function lockedIndices(slide) {
    const objects = slide.objects || [];
    const groups = new Set(objects.filter(o => o.locked === true && o.group).map(o => o.group));
    return new Set(objects.flatMap((o, i) => o.locked === true || groups.has(o.group) ? [i] : []));
  }
  function selectionLocked(slide) {
    const locked = lockedIndices(slide);
    return [...selectedIndices].some(i => locked.has(i));
  }
  function lockSelection(slide, locked) {
    for (const obj of selectedObjects(slide.objects)) {
      if (locked) obj.locked = true;
      else delete obj.locked;
    }
    changed();
  }
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  function selection() {
    const slide = activeSlide();
    if (selectedSlide !== slide) { selectedSlide = slide; selected = -1; selectedIndices.clear(); }
    return slide || null;
  }
  function mark() {
    if (!selection()) return;
    const frame = host.querySelector('.is-active .sk-canvas');
    if (!frame) return;
    const locked = lockedIndices(selectedSlide);
    for (const box of frame.querySelectorAll('[data-object]')) {
      const index = Number(box.dataset.object);
      box.classList.toggle('is-locked', locked.has(index));
      box.classList.toggle('is-selected', selectedIndices.has(index));
      // The primary pick is the reference for "match size" when several objects are selected.
      box.classList.toggle('is-primary', selectedIndices.size > 1 && index === selected);
    }
    frame.querySelector('.selection-bounds')?.remove();
    frame.querySelector('.object-resize')?.remove();
    frame.querySelector('.object-rotate')?.remove();
    markParts();
    paintAids(frame);
    markCrop(frame);
    if (sceneOrbit) {
      const box = frame.querySelector(`.sk-object-scene3d[data-object="${selected}"]`);
      if (box && selectedIndices.size === 1) box.classList.add('sk-3d-editing'); else sceneOrbit = false;
    }
    frame.querySelectorAll(':scope > .line-end').forEach(n => n.remove());
    if (isCropping()) return;
    const boxes = [...frame.querySelectorAll('.is-selected[data-object]')];
    if (!boxes.length || boxes.some(box => box.classList.contains('is-locked'))) return;
    // A single line gets a handle on each end instead of the box handles.
    const lineObj = boxes.length === 1 && selectedSlide.objects[selected]?.type === 'line' ? selectedSlide.objects[selected] : null;
    if (lineObj) {
      const g = SlideKit.lineGeometry(lineObj, objectRects(selectedSlide));
      for (const [end, [x, y]] of [['start', g.a], ['end', g.b]]) {
        const h = document.createElement('span');
        h.className = 'line-end';
        h.dataset.lineEnd = end;
        h.title = '拖动端点；放到对象上即连接，按住 Alt 不连接';
        Object.assign(h.style, { left: `${x}%`, top: `${y}%` });
        frame.append(h);
      }
      return;
    }
    const handle = document.createElement('span');
    handle.className = 'object-resize';
    handle.setAttribute('aria-hidden', 'true');
    let anchor = boxes[0];
    if (boxes.length === 1) anchor.append(handle);
    else {
      anchor = document.createElement('div');
      anchor.className = 'selection-bounds';
      position(anchor, boundsOf(boxes.map(coordinates)));
      anchor.append(handle);
      frame.append(anchor);
    }
    const rotate = document.createElement('button');
    rotate.type = 'button';
    rotate.className = 'object-rotate';
    rotate.setAttribute('aria-label', boxes.length === 1 ? '旋转对象' : '旋转选区');
    rotate.title = '拖动旋转；Shift 吸附到 15°；方向键微调';
    rotate.textContent = '↻';
    frame.append(rotate);
    placeRotateHandle(frame, anchor);
  }
  function changed() { refresh(); rebuildPanel(); }
  // Pointer capture can fail (pointer already gone, synthetic events); the gesture still works without it.
  function capturePointer(node, id) { try { node.setPointerCapture(id); } catch (_) { } }
  // Same rectangles the runtime uses to attach connectors (master objects included).
  function objectRects(slide) {
    const rects = new Map();
    const master = slide.type === 'canvas' ? (masterOf?.(slide)?.objects || []) : [];
    for (const o of [...master, ...(slide.objects || [])]) {
      if (!o || typeof o.id !== 'string' || o.type === 'line' || o.hidden === true) continue;
      const w = clamp(o.w ?? 30, 1, 100), h = clamp(o.h ?? 20, 1, 100);
      rects.set(o.id, { x: clamp(o.x ?? 10, 0, 100 - w), y: clamp(o.y ?? 10, 0, 100 - h), w, h });
    }
    return rects;
  }
  function paintAids(frame) {
    frame.querySelectorAll(':scope > .canvas-grid, :scope > .canvas-guide, :scope > .canvas-ruler').forEach(n => n.remove());
    if (frame.classList.contains('sk-template-objects')) return;
    if (view.grid) {
      const grid = document.createElement('div');
      grid.className = 'canvas-grid';
      grid.setAttribute('aria-hidden', 'true');
      grid.style.setProperty('--grid-x', `${view.gridStep}%`);
      const [aw, ah] = SlideKit.aspect();
      grid.style.setProperty('--grid-y', `${view.gridStep * aw / ah}%`);
      frame.append(grid);
    }
    const g = guides?.();
    for (const axis of ['x', 'y']) for (const [i, value] of (g?.[axis] || []).entries()) {
      const line = document.createElement('div');
      line.className = `canvas-guide canvas-guide-${axis}`;
      line.dataset.guideAxis = axis;
      line.dataset.guideIndex = i;
      line.title = `参考线 ${value.toFixed(1)}%（拖出画布即删除）`;
      line.style[axis === 'x' ? 'left' : 'top'] = `${value}%`;
      frame.append(line);
    }
    if (view.rulers) {
      for (const axis of ['x', 'y']) {
        const ruler = document.createElement('div');
        ruler.className = `canvas-ruler canvas-ruler-${axis}`;
        ruler.dataset.rulerAxis = axis;
        ruler.title = '从标尺拖出参考线';
        // Ticks every 100 design px; the page is 1600 px wide and its height follows the aspect.
        const [aw, ah] = SlideKit.aspect();
        const count = axis === 'x' ? 16 : Math.round(16 * ah / aw);
        for (let i = 1; i < count; i++) {
          const tick = document.createElement('span');
          tick.style[axis === 'x' ? 'left' : 'top'] = `${i * 100 / count}%`;
          tick.textContent = String(i * 100);
          ruler.append(tick);
        }
        frame.append(ruler);
      }
    }
  }
  function coordinates(node) {
    return Object.fromEntries([['x', 'left'], ['y', 'top'], ['w', 'width'], ['h', 'height']].map(([key, prop]) => [key, parseFloat(node.style[prop])]));
  }
  function objectCenter(frame, box) {
    const bounds = frame.getBoundingClientRect();
    const { x, y, w, h } = coordinates(box);
    return { x: bounds.left + bounds.width * (x + w / 2) / 100,
      y: bounds.top + bounds.height * (y + h / 2) / 100 };
  }
  function placeRotateHandle(frame, box, displayAngle = null) {
    const handle = frame.querySelector('.object-rotate');
    if (!handle) return;
    const bounds = frame.getBoundingClientRect();
    const center = objectCenter(frame, box);
    const { h } = coordinates(box);
    const degrees = parseFloat(box.style.rotate) || 0;
    const angle = degrees * Math.PI / 180;
    const radius = bounds.height * h / 200 + 21;
    handle.style.left = `${clamp(center.x - bounds.left + Math.sin(angle) * radius, 14, Math.max(14, bounds.width - 14))}px`;
    handle.style.top = `${clamp(center.y - bounds.top - Math.cos(angle) * radius, 14, Math.max(14, bounds.height - 14))}px`;
    handle.dataset.angle = displayAngle == null ? '' : `${displayAngle}°`;
  }
  new ResizeObserver(() => {
    const frame = host.querySelector('.is-active .sk-canvas');
    const anchor = frame?.querySelector('.selection-bounds') || frame?.querySelector('.sk-object.is-selected');
    if (anchor) placeRotateHandle(frame, anchor, gesture?.rotation ? gesture.angle : null);
  }).observe(host);
  function normalizedAngle(value) {
    return Math.round((((value + 180) % 360 + 360) % 360 - 180) * 10) / 10;
  }
  function applyAngle(box, degrees) { box.style.rotate = degrees ? `${degrees}deg` : ''; }
  function rotationEntries(frame, slide) {
    return [...frame.querySelectorAll('.is-selected[data-object]')].map(node => ({
      node, obj: slide.objects[Number(node.dataset.object)], initial: coordinates(node), original: parseFloat(node.style.rotate) || 0,
    }));
  }
  function rotatedPositions(entries, pivot, bounds, delta) {
    const angle = delta * Math.PI / 180, c = Math.cos(angle), s = Math.sin(angle);
    const cx = pivot.x + pivot.w / 2, cy = pivot.y + pivot.h / 2;
    const positions = entries.map(({ initial: r, original }) => {
      const x = (r.x + r.w / 2 - cx) * bounds.width;
      const y = (r.y + r.h / 2 - cy) * bounds.height;
      return { ...r, x: cx + (x * c - y * s) / bounds.width - r.w / 2,
        y: cy + (x * s + y * c) / bounds.height - r.h / 2, rotation: normalizedAngle(original + delta) };
    });
    return positions.every(r => r.x >= -1e-6 && r.y >= -1e-6 && r.x + r.w <= 100 + 1e-6 && r.y + r.h <= 100 + 1e-6) ? positions : null;
  }
  function commitRotation(entries, positions) {
    entries.forEach(({ obj }, i) => {
      const { x, y, w, h, rotation } = positions[i];
      if (entries.length > 1) {
        obj.x = clamp(Math.round(x * 10000) / 10000, 0, 100 - w);
        obj.y = clamp(Math.round(y * 10000) / 10000, 0, 100 - h);
      }
      obj.rotation = rotation;
    });
    changed();
  }
  function boundsOf(rects) {
    const x = Math.min(...rects.map(r => r.x));
    const y = Math.min(...rects.map(r => r.y));
    return { x, y, w: Math.max(...rects.map(r => r.x + r.w)) - x, h: Math.max(...rects.map(r => r.y + r.h)) - y };
  }
  function position(box, obj) {
    Object.assign(box.style, { left: `${obj.x}%`, top: `${obj.y}%`, width: `${obj.w}%`, height: `${obj.h}%` });
  }
  /* ---- On-canvas rich text editing ----
     The editor is a plaintext-only contenteditable holding one span per run, so typing keeps
     each run's style while pasted HTML and browser shortcuts can't inject markup. */
  let textEdit;
  const sameRuns = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  /* The editor shows every paragraph as its own block (one .ed-line per line), so each line's
     alignment, spacing and shading are visible while typing. A line keeps its trailing "\n"
     as text, so reading the editor back is unchanged; an empty last line holds a filler <br>. */
  const editParas = () => textEdit ? (textEdit.paragraphs ?? textEdit.obj.paragraphs ?? null) : null;
  function renderEditorRuns(input, runs, obj, paras = editParas()) {
    input.replaceChildren();
    const decorated = runs.some(r => r.underline != null || r.strikethrough != null);
    const lines = [[]];
    for (const run of runs) {
      const parts = run.text.split('\n');
      parts.forEach((part, i) => {
        if (part) lines[lines.length - 1].push({ ...run, text: part });
        if (i < parts.length - 1) { lines[lines.length - 1].push({ ...run, text: '\n' }); lines.push([]); }
      });
    }
    lines.forEach((line, i) => {
      const block = document.createElement('span');
      block.className = 'ed-line';
      SlideKit.styleParagraph(block, paras?.[i]);
      for (const run of line) {
        const span = document.createElement('span');
        span.textContent = run.text;
        span.dataset.run = JSON.stringify(Object.fromEntries(SlideKit.runKeys.filter(k => run[k] != null).map(k => [k, run[k]])));
        SlideKit.styleRun(span, run, obj, decorated);
        block.append(span);
      }
      if (!line.length) { const br = document.createElement('br'); br.dataset.filler = '1'; block.append(br); }
      input.append(block);
    });
  }
  /* Keep paragraph formats on the right lines when lines are added or removed: unchanged lines
     at the start and end keep theirs, and new/merged lines take the format of the line they came from. */
  function realignParagraphs(oldLines, newLines, paras) {
    let p = 0;
    while (p < oldLines.length && p < newLines.length && oldLines[p] === newLines[p]) p++;
    let s = 0;
    while (s < oldLines.length - p && s < newLines.length - p && oldLines[oldLines.length - 1 - s] === newLines[newLines.length - 1 - s]) s++;
    const source = paras[p] ?? paras[p - 1] ?? {};
    return [...paras.slice(0, p).map(x => ({ ...(x || {}) })),
      ...Array.from({ length: newLines.length - p - s }, () => ({ ...(source || {}) })),
      ...paras.slice(oldLines.length - s, oldLines.length).map(x => ({ ...(x || {}) }))];
  }
  /* Insert typed text through the run model when the caret sits at the start of an empty line,
     where the browser would otherwise type into the neighbouring newline. */
  function insertAtCaret(text) {
    const { input, obj } = textEdit;
    const range = editorSelection(input);
    if (!range) return false;
    const runs = readEditorRuns(input);
    const all = runs.map(r => r.text).join('');
    const before = SlideKit.sliceRuns(runs, 0, range.start);
    const style = { ...(before[before.length - 1]?.text === '\n' ? (SlideKit.sliceRuns(runs, range.end, all.length)[0] || before[before.length - 1]) : before[before.length - 1] || {}), text };
    if (style.text === '\n') style.text = text;
    const updated = SlideKit.mergeRuns([...before, style, ...SlideKit.sliceRuns(runs, range.end, all.length)]);
    textEdit.lineTexts = updated.map(r => r.text).join('').split('\n');
    renderEditorRuns(input, updated, obj);
    const at = range.start + text.length;
    restoreEditorSelection(input, { start: at, end: at });
    textEdit.range = { start: at, end: at };
    return true;
  }
  function splitParagraph() {
    const { input, obj } = textEdit;
    const range = editorSelection(input) || textEdit.range;
    if (!range) return;
    const runs = readEditorRuns(input);
    const text = runs.map(r => r.text).join('');
    const line = text.slice(0, range.start).split('\n').length - 1;
    // New characters on the new line keep the style of the text before the caret.
    const before = SlideKit.sliceRuns(runs, 0, range.start);
    const style = { ...(before[before.length - 1] || {}), text: '\n' };
    const updated = SlideKit.mergeRuns([...before, style, ...SlideKit.sliceRuns(runs, range.end, text.length)]);
    const paras = editParas();
    if (paras) {
      const next = paras.map(p => ({ ...(p || {}) }));
      const removed = text.slice(range.start, range.end).split('\n').length - 1;
      next.splice(line + 1, removed, { ...(next[line] || {}) });
      textEdit.paragraphs = next;
    }
    textEdit.lineTexts = updated.map(r => r.text).join('').split('\n');
    renderEditorRuns(input, updated, obj);
    restoreEditorSelection(input, { start: range.start + 1, end: range.start + 1 });
    textEdit.range = { start: range.start + 1, end: range.start + 1 };
    rebuildRibbon?.();
  }
  /* After typing changes the number of lines, rebuild the blocks so every line is its own paragraph. */
  function relayoutLines() {
    if (!textEdit) return;
    const { input, obj } = textEdit;
    const runs = readEditorRuns(input);
    const lines = runs.map(r => r.text).join('').split('\n');
    const old = textEdit.lineTexts;
    textEdit.lineTexts = lines;
    const blocks = input.querySelectorAll(':scope > .ed-line').length;
    if (old && lines.length === old.length && blocks === lines.length) return;
    const paras = editParas();
    if (paras && old) textEdit.paragraphs = realignParagraphs(old, lines, paras);
    const range = editorSelection(input);
    renderEditorRuns(input, runs, obj);
    if (range) restoreEditorSelection(input, range);
  }
  // Read the editor back into runs: each text node takes the style of its run span.
  function readEditorRuns(input) {
    const runs = [];
    const walk = (node, style) => {
      for (const child of node.childNodes) {
        if (child.nodeType === 3) runs.push({ ...style, text: child.data });
        else if (child.nodeName === 'BR') { if (!child.dataset?.filler) runs.push({ ...style, text: '\n' }); }
        else if (child.nodeType === 1) {
          const own = child.dataset?.run ? { ...style, ...JSON.parse(child.dataset.run) } : style;
          // Block children (browser-made lines, or our .ed-line blocks) start a new line.
          const block = /^(DIV|P)$/.test(child.nodeName) || child.classList?.contains('ed-line');
          if (block && runs.length && !runs[runs.length - 1].text.endsWith('\n')) runs.push({ ...style, text: '\n' });
          walk(child, own);
        }
      }
    };
    walk(input, {});
    return SlideKit.mergeRuns(runs);
  }
  const editorText = input => readEditorRuns(input).map(r => r.text).join('');
  // Selection as plain-text offsets, so it survives re-rendering the editor.
  function editorSelection(input) {
    const sel = window.getSelection();
    if (!sel.rangeCount || !input.contains(sel.anchorNode)) return null;
    const offset = (node, off) => {
      const range = document.createRange();
      range.selectNodeContents(input);
      range.setEnd(node, off);
      const frag = range.cloneContents();
      const probe = document.createElement('div');
      probe.append(frag);
      return readEditorRuns(probe).map(r => r.text).join('').length;
    };
    const a = offset(sel.anchorNode, sel.anchorOffset), f = offset(sel.focusNode, sel.focusOffset);
    return { start: Math.min(a, f), end: Math.max(a, f) };
  }
  function restoreEditorSelection(input, { start, end }) {
    // Locate by line and column: a line's block holds its text and trailing "\n".
    const blocks = [...input.querySelectorAll(':scope > .ed-line')];
    const text = editorText(input);
    const find = target => {
      if (!blocks.length) {
        let pos = 0, last = null, node;
        const walker = document.createTreeWalker(input, NodeFilter.SHOW_TEXT);
        while ((node = walker.nextNode())) { if (pos + node.data.length >= target) return [node, target - pos]; pos += node.data.length; last = node; }
        return last ? [last, last.data.length] : [input, 0];
      }
      const before = text.slice(0, target).split('\n');
      const line = Math.min(before.length - 1, blocks.length - 1);
      let col = before[before.length - 1].length;
      const walker = document.createTreeWalker(blocks[line], NodeFilter.SHOW_TEXT);
      let node, last = null;
      while ((node = walker.nextNode())) {
        const len = node.data.replace(/\n$/, '').length;
        if (col <= len) {
          // A caret before a bare "\n" would type into the newline's node; give it its own node.
          if (len === 0 && node.data === '\n') {
            const holder = node.parentNode.cloneNode(false);
            const empty = document.createTextNode('');
            holder.append(empty);
            node.parentNode.before(holder);
            return [empty, 0];
          }
          return [node, col];
        }
        col -= len; last = node;
      }
      return last ? [last, last.data.replace(/\n$/, '').length] : [blocks[line], 0];
    };
    const range = document.createRange();
    range.setStart(...find(start));
    range.setEnd(...find(end));
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  }
  function finishTextEdit(commit = true) {
    const grid = gridEditor.active(); if (grid && !grid.finishing) { grid.finishing = true; finishGridEdit(commit); }
    if (!textEdit) return;
    const { input, box, slide, index, obj, original, paragraphs } = textEdit;
    textEdit = null;
    const runs = readEditorRuns(input);
    // Paragraph formats: drop empty entries; trailing paragraphs beyond the text are discarded.
    let parasChanged = false;
    if (commit && paragraphs && slide.objects[index] === obj) {
      const count = runs.map(r => r.text).join('').split('\n').length;
      const list = paragraphs.slice(0, count).map(p => Object.keys(p).length ? p : null);
      while (list.length && !list[list.length - 1]) list.pop();
      const next = list.length ? list.map(p => p || {}) : undefined;
      parasChanged = JSON.stringify(next ?? null) !== JSON.stringify(obj.paragraphs ?? null);
      if (next) obj.paragraphs = next; else delete obj.paragraphs;
    }
    input.remove();
    box.classList.remove('is-editing-text');
    const value = runs.map(r => r.text).join('');
    const styled = runs.some(r => SlideKit.runKeys.some(k => r[k] != null));
    const nextRuns = styled ? runs : undefined;
    const before = original;
    if (commit && slide.objects[index] === obj && (parasChanged || value !== (obj.text ?? '') || !sameRuns(nextRuns ?? null, before ?? null))) {
      obj.text = value;
      if (nextRuns) obj.runs = nextRuns; else delete obj.runs;
      SlideKit.renderObjectText(box, obj);
      saveText(slide, index, value);
    } else {
      // Cancelled or unchanged: put back what was there.
      if (before) obj.runs = before; else delete obj.runs;
      if (slide.objects[index] === obj) SlideKit.renderObjectText(box, obj);
    }
    rebuildPanel();
  }
  function startTextEdit(box) {
    const slide = selection();
    const index = Number(box.dataset.object);
    const obj = slide?.objects?.[index];
    if ((textBrush && !textBrush.chars) || obj?.type !== 'text' || lockedIndices(slide).has(index) || box.classList.contains('sk-entrance-pending') || textEdit?.box === box) return;
    finishTextEdit();
    choose(slide, index);
    const input = document.createElement('div');
    input.className = 'canvas-inline-text';
    input.contentEditable = 'plaintext-only';
    if (input.contentEditable !== 'plaintext-only') input.contentEditable = 'true';
    input.setAttribute('role', 'textbox');
    input.setAttribute('aria-multiline', 'true');
    input.setAttribute('aria-label', '画布文字编辑');
    input.setAttribute('aria-description', 'Enter 换行，Ctrl 或 Command 加 Enter 保存，Escape 取消；选中部分文字后可用「文字」工具栏单独设置格式');
    renderEditorRuns(input, SlideKit.textRuns(obj), obj, obj.paragraphs);
    box.classList.add('is-editing-text');
    box.append(input);
    textEdit = { input, box, slide, index, obj, original: obj.runs ? structuredClone(obj.runs) : undefined, range: null, lineTexts: String(obj.text ?? '').split('\n') };
    input.addEventListener('blur', event => {
      // Moving into the 文字 ribbon keeps the edit open so the control can format the selection.
      if (event.relatedTarget?.closest?.('#ribbonText, .ribbon-tabs')) return;
      // Safari doesn't focus clicked buttons, so a recent press inside the 文字 ribbon also keeps the edit open.
      setTimeout(() => { if (textEdit?.input === input && !document.activeElement?.closest?.('#ribbonText, .ribbon-tabs') && document.activeElement !== input && Date.now() - ribbonPress > 400) finishTextEdit(); });
    });
    const remember = event => {
      if (textEdit?.input !== input) return;
      const r = editorSelection(input);
      if (!r) return;
      textEdit.range = r;
      // With a character brush loaded, selecting text paints it.
      if (event?.type === 'mouseup' && textBrush?.chars && r.start !== r.end && applyCharBrush()) return;
      rebuildRibbon?.();
    };
    input.addEventListener('keyup', remember);
    input.addEventListener('mouseup', remember);
    input.addEventListener('input', event => { if (!event.isComposing) relayoutLines(); remember(event); });
    input.addEventListener('compositionend', () => relayoutLines());
    input.addEventListener('beforeinput', event => {
      if (event.inputType !== 'insertText' || !event.data || event.isComposing) return;
      // Only take over on an empty line; elsewhere the browser types into the right run.
      const r = editorSelection(input);
      if (!r || r.start !== r.end) return;
      const all = editorText(input);
      const lineStart = all.lastIndexOf('\n', r.start - 1) + 1;
      const lineEnd = all.indexOf('\n', r.start);
      if ((lineEnd < 0 ? all.length : lineEnd) !== lineStart) return;
      event.preventDefault();
      insertAtCaret(event.data);
      rebuildRibbon?.();
    });
    input.addEventListener('paste', event => {
      event.preventDefault();
      document.execCommand('insertText', false, event.clipboardData.getData('text/plain'));
    });
    input.addEventListener('keydown', event => {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey) {
        // Split the paragraph ourselves: the new line copies the format of the line it was split from.
        event.preventDefault();
        splitParagraph();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && !event.altKey && ['b', 'i', 'u'].includes(event.key.toLowerCase())) {
        event.preventDefault();
        formatText({ b: 'bold', i: 'italic', u: 'underline' }[event.key.toLowerCase()]);
        return;
      }
      if (event.key !== 'Escape' && !(event.key === 'Enter' && (event.ctrlKey || event.metaKey))) return;
      event.preventDefault(); event.stopPropagation();
      finishTextEdit(event.key !== 'Escape');
      host.tabIndex = -1; host.focus({ preventScroll: true });
    });
    input.focus({ preventScroll: true });
    const length = editorText(input).length;
    restoreEditorSelection(input, { start: length, end: length });
    rebuildRibbon?.();
  }
  let rebuildRibbon = null;
  let ribbonPress = 0;
  document.addEventListener('pointerdown', event => { if (event.target.closest?.('#ribbonText, .ribbon-tabs')) ribbonPress = Date.now(); }, true);
  /* Format part of the text being edited. Returns true when it handled the request. */
  function formatSelection(key, value) {
    if (!textEdit || !textEdit.range || textEdit.range.start === textEdit.range.end) return false;
    if (!['bold', 'italic', 'underline', 'strikethrough', 'color', 'fontSize', 'fontFamily', 'link', 'highlight', 'script'].includes(key)) return false;
    const { input, obj, range } = textEdit;
    const runs = readEditorRuns(input);
    const text = runs.map(r => r.text).join('');
    const { start, end } = range;
    const inside = SlideKit.sliceRuns(runs, start, end);
    const effective = (run, k) => run[k] ?? (k === 'bold' ? !!obj.bold : obj[k] === true);
    let next;
    if (['bold', 'italic', 'underline', 'strikethrough'].includes(key)) {
      const on = !inside.every(r => effective(r, key));
      next = run => { const out = { ...run }; if (on === (key === 'bold' ? !!obj.bold : obj[key] === true)) delete out[key]; else out[key] = on; return out; };
    } else if (key === 'script') {
      // Toggle: pressing superscript on superscript text clears it.
      const off = inside.every(r => r.script === value);
      next = run => { const out = { ...run }; if (off) delete out.script; else out.script = value; return out; };
    } else {
      next = run => { const out = { ...run }; if (value === '' || value == null || value === obj[key]) delete out[key]; else out[key] = value; return out; };
    }
    const updated = SlideKit.mergeRuns([...SlideKit.sliceRuns(runs, 0, start), ...inside.map(next), ...SlideKit.sliceRuns(runs, end, text.length)]);
    renderEditorRuns(input, updated, obj);
    input.focus({ preventScroll: true });
    restoreEditorSelection(input, range);
    rebuildRibbon?.();
    return true;
  }
  /* Paragraph formatting while editing: the lines the caret/selection touches get their own
     alignment or line height. The change is committed to obj.paragraphs right away and the
     editor's own text-align previews the first touched line. */
  function formatParagraphs(key, value) {
    if (!textEdit?.range || !['align', 'lineHeight', 'spaceBefore', 'indent', 'paraFill', 'paraBorder', 'paraBorderColor'].includes(key)) return false;
    key = { paraFill: 'fill', paraBorder: 'border', paraBorderColor: 'borderColor' }[key] || key;
    const { input, obj, range } = textEdit;
    const text = editorText(input);
    const lineOf = pos => text.slice(0, pos).split('\n').length - 1;
    const first = lineOf(range.start);
    const last = lineOf(range.end > range.start && text[range.end - 1] === '\n' ? range.end - 1 : range.end);
    const count = text.split('\n').length;
    const paras = Array.from({ length: count }, (_, i) => ({ ...(textEdit.paragraphs?.[i] ?? obj.paragraphs?.[i] ?? {}) }));
    const boxValue = key === 'align' ? (obj.align || 'left') : key === 'lineHeight' ? obj.lineHeight : (['fill', 'border', 'borderColor'].includes(key) ? '' : 0);
    for (let i = first; i <= last; i++) { if (value === '' || value == null || value === boxValue) delete paras[i][key]; else paras[i][key] = value; }
    textEdit.paragraphs = paras;
    renderEditorRuns(input, readEditorRuns(input), obj);
    input.focus({ preventScroll: true });
    restoreEditorSelection(input, range);
    rebuildRibbon?.();
    return true;
  }
  /* What the ribbon should show for the selected characters. */
  function selectionFormat() {
    if (!textEdit?.range || textEdit.range.start === textEdit.range.end) return null;
    const { input, obj, range } = textEdit;
    const inside = SlideKit.sliceRuns(readEditorRuns(input), range.start, range.end);
    const effective = (run, k) => run[k] ?? (k === 'bold' ? !!obj.bold : k === 'fontSize' ? obj.fontSize ?? 36 : ['color', 'fontFamily'].includes(k) ? obj[k] ?? '' : obj[k] === true);
    const state = {};
    for (const k of ['bold', 'italic', 'underline', 'strikethrough']) {
      const on = inside.filter(r => effective(r, k)).length;
      state[k] = on === 0 ? 'false' : on === inside.length ? 'true' : 'mixed';
    }
    state.link = inside.every(r => r.link && r.link === inside[0].link) ? inside[0].link : '';
    state.script = inside.every(r => r.script && r.script === inside[0].script) ? inside[0].script : '';
    state.highlight = inside.every(r => r.highlight && r.highlight === inside[0].highlight) ? inside[0].highlight : '';
    for (const k of ['fontSize', 'color', 'fontFamily']) {
      const values = new Set(inside.map(r => effective(r, k)));
      state[k] = values.size === 1 ? [...values][0] : null;
    }
    return state;
  }
  host.addEventListener('wheel', event => {
    if (event.target.closest('.canvas-inline-text')) event.stopPropagation();
  }, { capture: true, passive: true });
  document.addEventListener('keydown', event => {
    if (event.defaultPrevented || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey ||
      event.target.closest('input,textarea,select,[contenteditable]')) return;
    const key = event.key.toLowerCase();
    if (!host.contains(event.target) && !(key === 'v' && (event.target === document.body || event.target.closest('#thumbs')))) return;
    const action = { c: copySelection, v: pasteSelection, d: duplicateSelection }[key];
    if (action && action()) {
      event.preventDefault();
      if (key === 'c') rebuildPanel();
    }
  });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.defaultPrevented || !clearTextBrush()) return;
    event.preventDefault();
    rebuildPanel();
  });
  host.addEventListener('click', event => {
    if (!textBrush || !event.target.closest('.sk-slide.is-active .sk-canvas')) return;
    // A character brush paints inside text being edited; let those clicks through.
    if (textBrush.chars && event.target.closest('.canvas-inline-text')) return;
    event.preventDefault();
    event.stopPropagation();
    const box = event.target.closest('.sk-slide.is-active .sk-object-text[data-object]');
    const slide = selection();
    if (box && slide) {
      host.tabIndex = -1;
      host.focus({ preventScroll: true });
      applyTextBrush(slide, Number(box.dataset.object));
    }
  }, true);
  host.addEventListener('keydown', event => {
    if (event.key === 'Escape' && gesture) {
      event.preventDefault();
      event.stopPropagation();
      const { capture, id } = gesture;
      finish({ pointerId: id, type: 'pointercancel' });
      if (capture.hasPointerCapture(id)) capture.releasePointerCapture(id);
      return;
    }
    if (event.target.matches('.object-rotate') && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key) && !event.ctrlKey && !event.metaKey && !event.altKey && !gesture) {
      const slide = selection();
      const frame = event.target.closest('.sk-canvas');
      if (!slide || !frame) return;
      const entries = rotationEntries(frame, slide);
      if (!entries.length || entries.some(e => e.node.inert)) return;
      event.preventDefault();
      event.stopPropagation();
      const sign = ['ArrowLeft', 'ArrowDown'].includes(event.key) ? -1 : 1;
      const positions = rotatedPositions(entries, boundsOf(entries.map(e => e.initial)), frame.getBoundingClientRect(), sign * (event.shiftKey ? 15 : 1));
      if (positions) commitRotation(entries, positions);
      host.querySelector('.is-active .object-rotate')?.focus({ preventScroll: true });
      return;
    }
    if (event.key !== 'F2' || textEdit || selectedIndices.size !== 1 || event.altKey || event.ctrlKey || event.metaKey) return;
    const box = host.querySelector(`.is-active .sk-object-text[data-object="${selected}"]`);
    if (box) { event.preventDefault(); startTextEdit(box); }
  });
  /* Tables and chart data are edited in place by grid-editor.js. */
  const gridEditor = createGridEditor({ host, selection: () => selection(), lockedIndices: s => lockedIndices(s), choose: (s, i) => choose(s, i),
    finishTextEdit: () => finishTextEdit(), coordinates: n => coordinates(n), changed: () => changed() });
  const startGridEdit = box => gridEditor.startGridEdit(box);
  const finishGridEdit = commit => gridEditor.finishGridEdit(commit);
  /* Double-tap on touch screens: some browsers (Safari) never send dblclick for touch, so two taps
     on the same object within 350 ms count as a double-click. */
  let lastTap = null, suppressNativeDblclick = 0;
  host.addEventListener('dblclick', event => { if (event.isTrusted && Date.now() - suppressNativeDblclick < 500) event.stopImmediatePropagation(); }, { capture: true });
  host.addEventListener('pointerup', event => {
    if (event.pointerType !== 'touch') return;
    const target = event.target.closest('.sk-object[data-object]');
    const now = Date.now();
    if (target && lastTap && lastTap.target === target && now - lastTap.time < 350 && Math.hypot(event.clientX - lastTap.x, event.clientY - lastTap.y) < 24) {
      lastTap = null;
      // Browsers that do send a native dblclick for this double-tap are ignored right after.
      suppressNativeDblclick = now;
      target.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: event.clientX, clientY: event.clientY }));
    } else lastTap = { target, time: now, x: event.clientX, y: event.clientY };
  });
  host.addEventListener('dblclick', event => {
    const grid = event.target.closest('.is-active .sk-object-table[data-object], .is-active .sk-object-chart[data-object]');
    if (grid) { startGridEdit(grid); return; }
  });
  host.addEventListener('dblclick', event => {
    if (event.target.closest('.canvas-inline-text,.object-resize')) return;
    const box = event.target.closest('.is-active .sk-object-text[data-object]');
    if (box) startTextEdit(box);
  });
  host.addEventListener('pointerdown', event => {
    if (event.target.closest('.sk-3d-editing')) return; // the 3D scene handles its own camera drag
    const partNode = event.button === 0 && !gesture && !textBrush ? event.target.closest('.sk-slide.is-active:not(.sk-canvas-slide) [data-part]') : null;
    if (partNode && !event.target.closest('.sk-object, .sk-template-objects')) {
      const slide = selection();
      const slideNode = partNode.closest('.sk-slide');
      // cqw/cqh resolve against the slide's content box, so measure that.
      const cs = getComputedStyle(slideNode);
      const outer = slideNode.getBoundingClientRect();
      const rect = { width: outer.width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight), height: outer.height - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) };
      if (!slide || !rect.width) return;
      event.preventDefault();
      host.tabIndex = -1;
      host.focus({ preventScroll: true });
      const key = partNode.dataset.part;
      const start = slide.offsets?.[key] || [0, 0];
      gesture = { id: event.pointerId, part: { node: partNode, key, start, rect }, slide, x: event.clientX, y: event.clientY, capture: slideNode };
      selectPart(key);
      capturePointer(slideNode, event.pointerId);
      return;
    }
    if (event.target.closest('.grid-editor')) return;
    if (event.button !== 0 || gesture || textBrush || event.target.closest('.canvas-inline-text')) return;
    const slideNode = event.target.closest('.sk-slide.is-active');
    const frame = event.target.closest('.sk-canvas') || (slideNode === event.target ? slideNode.querySelector('.sk-template-objects') : null);
    const slide = selection();
    if (!frame || !slide || !frame.closest('.sk-slide.is-active')) return;
    const bounds = frame.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const aid = event.target.closest('.canvas-ruler, .canvas-guide');
    if (aid && guides) {
      event.preventDefault();
      // The top ruler pulls out horizontal guides (a y position) and the left ruler vertical ones.
      const axis = aid.dataset.rulerAxis ? (aid.dataset.rulerAxis === 'x' ? 'y' : 'x') : aid.dataset.guideAxis;
      const list = guides(true)[axis];
      let index = aid.dataset.guideIndex != null ? Number(aid.dataset.guideIndex) : list.push(axis === 'x' ? 0 : 0) - 1;
      gesture = { id: event.pointerId, guide: { axis, index, line: aid.matches('.canvas-guide') ? aid : null, list, isNew: aid.dataset.guideIndex == null },
        frame, bounds, slide, capture: frame };
      capturePointer(frame, event.pointerId);
      return;
    }
    // A node inside an already-selected diagram drags on its own.
    const dgNode = event.target.closest('.sk-object-diagram.is-selected[data-object] .sk-dg-node');
    if (dgNode && selectedIndices.size === 1 && !lockedIndices(slide).has(selected)) {
      event.preventDefault();
      host.tabIndex = -1;
      host.focus({ preventScroll: true });
      const diagram = dgNode.closest('.sk-object');
      const obj = slide.objects[Number(diagram.dataset.object)];
      const i = Number(dgNode.dataset.node);
      const r = diagram.getBoundingClientRect();
      gesture = { id: event.pointerId, dgNode: { node: dgNode, obj, i, rect: r, start: obj.nodeOffsets?.[i] || [0, 0] }, slide, x: event.clientX, y: event.clientY, capture: frame };
      selectedNode = { obj, i };
      diagram.querySelectorAll('.is-node-selected').forEach(n => n.classList.remove('is-node-selected'));
      dgNode.classList.add('is-node-selected');
      capturePointer(frame, event.pointerId);
      return;
    }
    const lineEnd = event.target.closest('.line-end');
    if (lineEnd) {
      event.preventDefault();
      host.tabIndex = -1;
      host.focus({ preventScroll: true });
      gesture = { id: event.pointerId, lineEnd: { end: lineEnd.dataset.lineEnd, node: lineEnd, obj: slide.objects[selected] }, frame, bounds, slide, capture: frame };
      capturePointer(frame, event.pointerId);
      return;
    }
    const cropHandle = event.target.closest('.crop-handle');
    if (cropHandle && isCropping()) {
      event.preventDefault();
      const obj = cropping.obj;
      const node = cropHandle.closest('[data-object]');
      gesture = { id: event.pointerId, crop: { edge: cropHandle.dataset.cropEdge, obj, node, img: node.querySelector('img'),
        initial: { ...coordinates(node) }, start: SlideKit.cropValues(obj.crop) }, frame, bounds, slide, x: event.clientX, y: event.clientY, capture: frame };
      capturePointer(frame, event.pointerId);
      return;
    }
    // Dragging inside the image while cropping moves the picture within the crop window.
    const cropBody = isCropping() && event.target.closest('.is-cropping');
    if (cropBody) {
      event.preventDefault();
      const obj = cropping.obj;
      gesture = { id: event.pointerId, cropPan: { obj, node: cropBody, img: cropBody.querySelector('img'), start: SlideKit.cropValues(obj.crop), rect: cropBody.getBoundingClientRect() },
        slide, x: event.clientX, y: event.clientY, capture: frame };
      capturePointer(frame, event.pointerId);
      return;
    }
    if (isCropping() && !event.target.closest('.is-cropping')) { cropping = null; mark(); rebuildPanel(); }
    const box = event.target.closest('.sk-object[data-object]');
    if (box && lockedIndices(slide).has(Number(box.dataset.object))) return;
    const rotate = event.target.closest('.object-rotate');
    if (rotate) {
      const entries = rotationEntries(frame, slide);
      if (!entries.length || entries.some(e => e.node.inert)) return;
      event.preventDefault();
      host.tabIndex = -1;
      host.focus({ preventScroll: true });
      const pivot = boundsOf(entries.map(e => e.initial));
      const center = { x: bounds.left + bounds.width * (pivot.x + pivot.w / 2) / 100,
        y: bounds.top + bounds.height * (pivot.y + pivot.h / 2) / 100 };
      const startAngle = Math.atan2(event.clientY - center.y, event.clientX - center.x);
      gesture = { id: event.pointerId, slide, frame, entries, pivot, bounds, center, startAngle,
        rotation: true, original: entries.length === 1 ? entries[0].original : 0, capture: frame };
      capturePointer(frame, event.pointerId);
      return;
    }
    const groupOutline = event.target.closest('.selection-bounds');
    if (groupOutline && event.target.matches('.object-resize')) {
      event.preventDefault();
      host.tabIndex = -1;
      host.focus({ preventScroll: true });
      const entries = [...frame.querySelectorAll('.is-selected[data-object]')].map(node => ({
        node, obj: slide.objects[Number(node.dataset.object)], initial: coordinates(node),
      }));
      gesture = { id: event.pointerId, slide, frame, bounds, entries, groupOutline, resize: true,
        selectionBounds: boundsOf(entries.map(e => e.initial)), x: event.clientX, y: event.clientY, capture: frame };
      capturePointer(frame, event.pointerId);
      return;
    }
    if (!box) {
      event.preventDefault();
      host.tabIndex = -1;
      host.focus({ preventScroll: true });
      const outline = document.createElement('span');
      outline.className = 'object-marquee';
      outline.setAttribute('aria-hidden', 'true');
      outline.hidden = true;
      frame.append(outline);
      const candidates = [...frame.querySelectorAll('[data-object]:not(.is-locked)')].filter(node => !node.inert).map(node => {
        const r = node.getBoundingClientRect();
        return { index: Number(node.dataset.object), x: r.left - bounds.left, y: r.top - bounds.top, w: r.width, h: r.height };
      });
      gesture = { id: event.pointerId, slide, frame, bounds, x: event.clientX, y: event.clientY, outline, candidates,
        original: new Set(selectedIndices), primary: selected, append: event.shiftKey && !selectionLocked(slide), capture: frame };
      capturePointer(frame, event.pointerId);
      return;
    }
    const resize = event.target.matches('.object-resize');
    const index = box ? Number(box.dataset.object) : -1;
    const toggle = (event.shiftKey || event.ctrlKey || event.metaKey) && !selectionLocked(slide);
    if (toggle || !selectedIndices.has(index)) choose(slide, index, toggle);
    rebuildPanel();
    if (toggle || !selectedIndices.has(index)) return;
    event.preventDefault();
    host.tabIndex = -1;
    host.focus({ preventScroll: true });
    const entries = [...selectedIndices].map(i => {
      const node = frame.querySelector(`[data-object="${i}"]`);
      return { node, obj: slide.objects[i], initial: coordinates(node) };
    });
    const initialRotation = resize ? (parseFloat(box.style.rotate) || 0) : 0;
    gesture = { id: event.pointerId, slide, entries, resize, initialRotation, bounds, frame, x: event.clientX, y: event.clientY, capture: box, clicked: index };
    capturePointer(box, event.pointerId);
  });
  host.addEventListener('pointermove', event => {
    const g = gesture;
    if (!g || event.pointerId !== g.id) return;
    if (g.cropPan) {
      const c = g.cropPan, s = c.start;
      const vw = 100 - s.l - s.r, vh = 100 - s.t - s.b;
      // Screen movement → percent of the full image (the visible window is vw% of it).
      const dx = -(event.clientX - g.x) / c.rect.width * vw, dy = -(event.clientY - g.y) / c.rect.height * vh;
      const mx = clamp(dx, -s.l, s.r), my = clamp(dy, -s.t, s.b);
      c.next = { l: s.l + mx, r: s.r - mx, t: s.t + my, b: s.b - my };
      if (c.img) SlideKit.applyImageCrop(c.img, c.next);
      return;
    }
    if (g.dgNode) {
      const d = g.dgNode;
      if (!d.moved && Math.hypot(event.clientX - g.x, event.clientY - g.y) < 3) return;
      d.moved = true;
      const r1 = v => Math.round(v * 10) / 10;
      d.next = [r1(clamp(d.start[0] + (event.clientX - g.x) * 100 / d.rect.width, -100, 100)), r1(clamp(d.start[1] + (event.clientY - g.y) * 100 / d.rect.height, -100, 100))];
      d.node.style.translate = `${d.next[0]}cqw ${d.next[1]}cqh`;
      return;
    }
    if (g.lineEnd) {
      const L = g.lineEnd;
      const x = clamp((event.clientX - g.bounds.left) * 100 / g.bounds.width, 0, 100);
      const y = clamp((event.clientY - g.bounds.top) * 100 / g.bounds.height, 0, 100);
      // Find an object under the pointer to connect to (never the line itself).
      L.target = null;
      g.frame.querySelectorAll('.line-target').forEach(n => n.classList.remove('line-target'));
      if (!event.altKey) {
        const hit = document.elementsFromPoint(event.clientX, event.clientY)
          .map(n => n.closest?.('.sk-object[data-object]')).find(n => n && n.dataset.object !== String(selected) && !n.classList.contains('sk-object-line'));
        if (hit) { L.target = Number(hit.dataset.object); hit.classList.add('line-target'); }
      }
      L.point = [Math.round(x * 100) / 100, Math.round(y * 100) / 100];
      Object.assign(L.node.style, { left: `${x}%`, top: `${y}%` });
      return;
    }
    if (g.part) {
      const { node, start, rect } = g.part;
      const dx = (event.clientX - g.x) * 100 / rect.width, dy = (event.clientY - g.y) * 100 / rect.height;
      if (!g.part.moved && Math.hypot(event.clientX - g.x, event.clientY - g.y) < 3) return;
      g.part.moved = true;
      const step = v => Math.round(v * 10) / 10;
      g.part.next = [step(clamp(start[0] + dx, -100, 100)), step(clamp(start[1] + dy, -100, 100))];
      node.style.translate = `${g.part.next[0]}cqw ${g.part.next[1]}cqh`;
      return;
    }
    if (g.guide) {
      const { axis } = g.guide;
      const raw = axis === 'x' ? (event.clientX - g.bounds.left) / g.bounds.width : (event.clientY - g.bounds.top) / g.bounds.height;
      g.guide.value = Math.round(raw * 1000) / 10;
      g.guide.outside = raw < -0.02 || raw > 1.02;
      let line = g.guide.line;
      if (!line) {
        line = g.guide.line = document.createElement('div');
        line.className = `canvas-guide canvas-guide-${axis}`;
        g.frame.append(line);
      }
      line.style[axis === 'x' ? 'left' : 'top'] = `${clamp(g.guide.value, 0, 100)}%`;
      line.classList.toggle('is-removing', g.guide.outside);
      return;
    }
    if (g.crop) {
      const c = g.crop;
      const { edge } = c;
      const r = c.initial, s = c.start;
      // Size of the full source image in canvas percent, from the crop at drag start.
      const fullW = r.w * 100 / (100 - s.l - s.r), fullH = r.h * 100 / (100 - s.t - s.b);
      const dx = (event.clientX - g.x) * 100 / g.bounds.width, dy = (event.clientY - g.y) * 100 / g.bounds.height;
      const next = { ...s }, rect = { ...r };
      if (edge === 'l') { const d = clamp(dx, -s.l * fullW / 100, r.w - 1); next.l = s.l + d * 100 / fullW; rect.x = r.x + d; rect.w = r.w - d; }
      if (edge === 'r') { const d = clamp(-dx, -s.r * fullW / 100, r.w - 1); next.r = s.r + d * 100 / fullW; rect.w = r.w - d; }
      if (edge === 't') { const d = clamp(dy, -s.t * fullH / 100, r.h - 1); next.t = s.t + d * 100 / fullH; rect.y = r.y + d; rect.h = r.h - d; }
      if (edge === 'b') { const d = clamp(-dy, -s.b * fullH / 100, r.h - 1); next.b = s.b + d * 100 / fullH; rect.h = r.h - d; }
      if (rect.x < 0 || rect.y < 0 || rect.x + rect.w > 100 || rect.y + rect.h > 100) return;
      c.next = next; c.rect = rect;
      position(c.node, rect);
      if (c.img) SlideKit.applyImageCrop(c.img, next);
      return;
    }
    if (g.rotation) {
      const dx = event.clientX - g.center.x, dy = event.clientY - g.center.y;
      if (Math.hypot(dx, dy) < 3) return;
      const raw = g.original + (Math.atan2(dy, dx) - g.startAngle) * 180 / Math.PI;
      const degrees = normalizedAngle(event.shiftKey ? Math.round(raw / 15) * 15 : raw);
      const positions = rotatedPositions(g.entries, g.pivot, g.bounds, degrees - g.original);
      if (!positions) return;
      g.angle = degrees;
      g.positions = positions;
      g.entries.forEach(({ node }, i) => {
        if (g.entries.length > 1) position(node, positions[i]);
        applyAngle(node, positions[i].rotation);
      });
      const outline = g.frame.querySelector('.selection-bounds');
      if (outline) position(outline, boundsOf(positions));
      placeRotateHandle(g.frame, outline || g.entries[0].node, degrees);
      return;
    }
    if (g.outline) {
      if (g.outline.hidden && Math.hypot(event.clientX - g.x, event.clientY - g.y) < 4) return;
      const x = clamp(event.clientX - g.bounds.left, 0, g.bounds.width);
      const y = clamp(event.clientY - g.bounds.top, 0, g.bounds.height);
      const x0 = g.x - g.bounds.left, y0 = g.y - g.bounds.top;
      const left = Math.min(x, x0), right = Math.max(x, x0);
      const top = Math.min(y, y0), bottom = Math.max(y, y0);
      Object.assign(g.outline.style, { left: `${100 * left / g.bounds.width}%`, top: `${100 * top / g.bounds.height}%`,
        width: `${100 * (right - left) / g.bounds.width}%`, height: `${100 * (bottom - top) / g.bounds.height}%` });
      g.outline.hidden = false;
      const hits = new Set(g.candidates.filter(r => r.x < right && r.x + r.w > left && r.y < bottom && r.y + r.h > top).map(r => r.index));
      const hitGroups = new Set([...hits].map(i => g.slide.objects[i]?.group).filter(Boolean));
      selectedIndices = g.append ? new Set(g.original) : new Set();
      g.slide.objects.forEach((obj, i) => { if (hits.has(i) || hitGroups.has(obj.group)) selectedIndices.add(i); });
      selected = selectedIndices.has(g.primary) ? g.primary : ([...selectedIndices].at(-1) ?? -1);
      mark();
      return;
    }
    const dx = (event.clientX - g.x) * 100 / g.bounds.width;
    const dy = (event.clientY - g.y) * 100 / g.bounds.height;
    if (g.groupOutline) {
      const { x, y, w, h } = g.selectionBounds;
      const minX = Math.max(...g.entries.map(e => 1 / e.initial.w));
      const minY = Math.max(...g.entries.map(e => 1 / e.initial.h));
      const maxX = (100 - x) / w, maxY = (100 - y) / h;
      let sx = clamp(1 + dx / w, minX, maxX), sy = clamp(1 + dy / h, minY, maxY);
      if (event.shiftKey) {
        const diagonalX = g.bounds.width * w / 100, diagonalY = g.bounds.height * h / 100;
        const projection = ((event.clientX - g.x) * diagonalX + (event.clientY - g.y) * diagonalY) / (diagonalX ** 2 + diagonalY ** 2);
        sx = sy = clamp(1 + projection, Math.max(minX, minY), Math.min(maxX, maxY));
      }
      for (const entry of g.entries) {
        const r = entry.initial;
        entry.draft = { x: x + (r.x - x) * sx, y: y + (r.y - y) * sy, w: r.w * sx, h: r.h * sy };
        position(entry.node, entry.draft);
      }
      position(g.groupOutline, { x, y, w: w * sx, h: h * sy });
      return;
    }
    g.frame.querySelectorAll('.object-guide').forEach(node => node.remove());
    function moveAxis(axis, size, delta, pixels) {
      const min = Math.min(...g.entries.map(e => e.initial[axis]));
      const max = Math.max(...g.entries.map(e => e.initial[axis] + e.initial[size]));
      const base = clamp(delta, -min, 100 - max);
      if (g.resize || event.altKey) return base;
      const anchors = [0, 50, 100, ...(guides?.()?.[axis] || [])];
      // Guides the author placed win over nearby page or object edges.
      const guideSet = new Set(guides?.()?.[axis] || []);
      if (view.snapGrid) {
        const [aw, ah] = SlideKit.aspect();
        const step = axis === 'x' ? view.gridStep : view.gridStep * aw / ah;
        for (let v = step; v < 100; v += step) anchors.push(Math.round(v * 1000) / 1000);
      }
      for (const node of g.frame.querySelectorAll('[data-object]')) {
        if (selectedIndices.has(Number(node.dataset.object))) continue;
        const r = coordinates(node);
        anchors.push(r[axis], r[axis] + r[size] / 2, r[axis] + r[size]);
      }
      let match;
      let distance = 6 * 100 / pixels;
      for (const edge of [min, (min + max) / 2, max]) for (const anchor of anchors) {
        const correction = anchor - edge - base;
        const candidate = base + correction;
        // A guide counts as half the distance, so it beats an object edge at almost the same spot.
        const weight = Math.abs(correction) * (guideSet.has(anchor) ? .5 : 1);
        if (Math.abs(correction) < 6 * 100 / pixels && weight < distance && candidate >= -min && candidate <= 100 - max) {
          distance = weight; match = { anchor, candidate };
        }
      }
      if (!match) return base;
      const guide = document.createElement('span');
      guide.className = `object-guide object-guide-${axis}`;
      guide.style[axis === 'x' ? 'left' : 'top'] = `${match.anchor}%`;
      g.frame.append(guide);
      return match.candidate;
    }
    const movedX = moveAxis('x', 'w', dx, g.bounds.width);
    const movedY = moveAxis('y', 'h', dy, g.bounds.height);
    for (const entry of g.entries) {
      const { x, y, w, h } = entry.initial;
      if (g.resize && g.initialRotation) {
        const a = g.initialRotation * Math.PI / 180;
        const c = Math.cos(a), s = Math.sin(a);
        const localX = (c * dx * g.bounds.width + s * dy * g.bounds.height) / g.bounds.width;
        const localY = (-s * dx * g.bounds.width + c * dy * g.bounds.height) / g.bounds.height;
        const width = clamp(w + localX, 1, 100), height = clamp(h + localY, 1, 100);
        const dw = width - w, dh = height - h;
        entry.draft = { w: width, h: height,
          x: clamp(x + ((c - 1) * dw - s * dh * g.bounds.height / g.bounds.width) / 2, 0, 100 - width),
          y: clamp(y + (s * dw * g.bounds.width / g.bounds.height + (c - 1) * dh) / 2, 0, 100 - height),
        };
      } else entry.draft = g.resize
        ? { x, y, w: clamp(w + dx, 1, 100 - x), h: clamp(h + dy, 1, 100 - y) }
        : { x: x + movedX, y: y + movedY, w, h };
      position(entry.node, entry.draft);
    }
    const outline = g.frame.querySelector('.selection-bounds');
    if (outline) position(outline, boundsOf(g.entries.map(e => e.draft)));
    else if (g.entries.length === 1) placeRotateHandle(g.frame, g.entries[0].node);
  });
  function finish(event) {
    const g = gesture;
    if (!g || g.id !== event.pointerId) return;
    gesture = null;
    if (g.cropPan) {
      const { obj, next, img, start } = g.cropPan;
      if (event.type !== 'pointerup' || !next) { if (img) SlideKit.applyImageCrop(img, start); return; }
      const round = v => Math.round(v * 100) / 100;
      const crop = Object.fromEntries(Object.entries(next).map(([k, v]) => [k, round(v)]).filter(([, v]) => v > 0));
      if (Object.keys(crop).length) obj.crop = crop; else delete obj.crop;
      changed();
      return;
    }
    if (g.dgNode) {
      const { obj, i, next, moved } = g.dgNode;
      if (!moved) { rebuildPanel(); return; }
      if (event.type !== 'pointerup' || g.slide !== activeSlide()) { refresh(); return; }
      obj.nodeOffsets = Array.isArray(obj.nodeOffsets) ? obj.nodeOffsets : [];
      obj.nodeOffsets[i] = next;
      for (let k = 0; k < obj.nodeOffsets.length; k++) if (obj.nodeOffsets[k] == null) obj.nodeOffsets[k] = null;
      changed();
      return;
    }
    if (g.lineEnd) {
      g.frame.querySelectorAll('.line-target').forEach(n => n.classList.remove('line-target'));
      const { end, obj, point, target } = g.lineEnd;
      if (event.type !== 'pointerup' || !point || g.slide !== activeSlide()) { mark(); return; }
      const link = end === 'start' ? 'fromId' : 'toId';
      if (target != null) {
        obj[link] = objectId(g.slide, g.slide.objects[target]);
        delete obj[end];
      } else {
        delete obj[link];
        obj[end] = point;
      }
      // Freeze the other end where it is now, so moving one end never moves the other.
      const other = end === 'start' ? 'end' : 'start', otherLink = end === 'start' ? 'toId' : 'fromId';
      if (!obj[otherLink] && !obj[other]) {
        const geo = SlideKit.lineGeometry({ ...obj, [end]: undefined, [link]: undefined }, objectRects(g.slide));
        obj[other] = (end === 'start' ? geo.b : geo.a).map(v => Math.round(v * 100) / 100);
      }
      const geo = SlideKit.lineGeometry(obj, objectRects(g.slide));
      Object.assign(obj, { x: geo.x, y: geo.y, w: geo.w, h: geo.h });
      changed();
      return;
    }
    if (g.part) {
      const { node, key, start, next, moved } = g.part;
      if (!moved) { rebuildPanel(); return; }
      // Swallow the click that follows a drag so it can't advance the slide.
      host.addEventListener('click', e => { e.stopPropagation(); e.preventDefault(); }, { capture: true, once: true });
      if (event.type !== 'pointerup' || g.slide !== activeSlide()) {
        node.style.translate = start[0] || start[1] ? `${start[0]}cqw ${start[1]}cqh` : '';
        return;
      }
      setPartOffset(g.slide, key, next);
      return;
    }
    if (g.guide) {
      const { list, index, value, outside, isNew } = g.guide;
      if (event.type === 'pointerup' && value != null && !outside) list[index] = clamp(value, 0, 100);
      else if (event.type === 'pointerup' || isNew) list.splice(index, 1);
      guides(true, true);
      mark();
      return;
    }
    if (g.crop) {
      const { obj, next, rect, node, img, initial, start } = g.crop;
      if (event.type === 'pointerup' && next) {
        const round = v => Math.round(v * 100) / 100;
        const crop = { l: round(next.l), t: round(next.t), r: round(next.r), b: round(next.b) };
        if (Object.values(crop).some(Boolean)) obj.crop = crop; else delete obj.crop;
        for (const key of ['x', 'y', 'w', 'h']) obj[key] = Math.round(rect[key] * 1000) / 1000;
        changed();
      } else {
        position(node, initial);
        if (img) SlideKit.applyImageCrop(img, start);
      }
      return;
    }
    if (g.rotation) {
      if (g.slide === activeSlide() && event.type === 'pointerup' && g.angle != null && normalizedAngle(g.original) !== g.angle) {
        commitRotation(g.entries, g.positions);
      } else {
        g.entries.forEach(({ node, initial, original }) => { position(node, initial); applyAngle(node, original); });
        if (g.slide === activeSlide()) mark();
      }
      return;
    }
    if (g.outline) {
      const moved = !g.outline.hidden;
      g.outline.remove();
      if (g.slide !== activeSlide()) return;
      if (event.type !== 'pointerup') {
        selectedIndices = g.original;
        selected = g.primary;
      } else if (!moved && !g.append) choose(g.slide, -1);
      rebuildPanel();
      return;
    }
    g.frame.querySelectorAll('.object-guide').forEach(node => node.remove());
    if (g.slide !== activeSlide()) return;
    if (event.type !== 'pointerup') {
      g.entries.forEach(e => position(e.node, e.initial));
      mark();
      return;
    }
    if (!g.entries.some(e => e.draft && Object.keys(e.initial).some(key => e.initial[key] !== e.draft[key]))) {
      // A plain click (no drag) inside a multi-selection narrows it to the clicked object or its group.
      if (!g.resize && g.clicked != null && selectedIndices.size > 1) {
        const before = selectedIndices.size;
        choose(g.slide, g.clicked);
        if (selectedIndices.size !== before) rebuildPanel();
      }
      return;
    }
    for (const { obj, draft, initial } of g.entries) {
      // Lines with explicit endpoints carry them along when the line is moved.
      if (obj.type === 'line' && !g.resize) for (const end of ['start', 'end']) {
        if (Array.isArray(obj[end])) obj[end] = [clamp(obj[end][0] + draft.x - initial.x, 0, 100), clamp(obj[end][1] + draft.y - initial.y, 0, 100)].map(v => Math.round(v * 100) / 100);
      }
      for (const key of ['x', 'y', 'w', 'h']) obj[key] = Math.round(draft[key] * 1000) / 1000;
    }
    changed();
  }
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) host.addEventListener(type, finish);

  // Page alignment moves the whole selection as one block so its internal layout is kept;
  // spacing to the page spreads units edge to edge across the full slide.
  function arrangeToPage(objects, axis, mode) {
    const frame = host.querySelector('.is-active .sk-canvas');
    const size = axis === 'x' ? 'w' : 'h';
    const units = new Map();
    for (const index of selectedIndices) {
      const obj = objects[index];
      const initial = coordinates(frame.querySelector(`[data-object="${index}"]`));
      const key = obj.group || index;
      if (!units.has(key)) units.set(key, { entries: [], start: Infinity, end: -Infinity });
      const unit = units.get(key);
      unit.entries.push({ obj, initial });
      unit.start = Math.min(unit.start, initial[axis]);
      unit.end = Math.max(unit.end, initial[axis] + initial[size]);
    }
    const list = [...units.values()].sort((a, b) => a.start - b.start);
    const extent = unit => unit.end - unit.start;
    const moves = new Map();
    if (mode === 'space') {
      const gap = (100 - list.reduce((total, unit) => total + extent(unit), 0)) / (list.length - 1);
      if (list.length < 2 || gap < 0) return false;
      let cursor = 0;
      for (const unit of list) { moves.set(unit, cursor - unit.start); cursor += extent(unit) + gap; }
    } else {
      const lo = Math.min(...list.map(u => u.start)), hi = Math.max(...list.map(u => u.end));
      const destination = { start: 0, center: (100 - (hi - lo)) / 2, end: 100 - (hi - lo) }[mode];
      for (const unit of list) moves.set(unit, destination - lo);
    }
    let modified = false;
    for (const unit of list) {
      const delta = moves.get(unit);
      for (const { obj, initial } of unit.entries) {
        const next = Math.round(clamp(initial[axis] + delta, 0, 100 - initial[size]) * 1000) / 1000;
        if (next !== obj[axis]) { obj[axis] = next; modified = true; }
      }
    }
    if (modified) changed();
  }
  function arrange(objects, axis, mode) {
    const frame = host.querySelector('.is-active .sk-canvas');
    const size = axis === 'x' ? 'w' : 'h';
    const units = new Map();
    for (const index of selectedIndices) {
      const obj = objects[index];
      const initial = coordinates(frame.querySelector(`[data-object="${index}"]`));
      const key = obj.group || index;
      if (!units.has(key)) units.set(key, { entries: [], start: Infinity, end: -Infinity });
      const unit = units.get(key);
      unit.entries.push({ obj, initial });
      unit.start = Math.min(unit.start, initial[axis]);
      unit.end = Math.max(unit.end, initial[axis] + initial[size]);
    }
    const sorted = [...units.values()].sort((a, b) => a.start - b.start);
    const lo = sorted[0].start, hi = Math.max(...sorted.map(unit => unit.end));
    const extent = unit => unit.end - unit.start;
    const gap = (hi - lo - sorted.reduce((total, unit) => total + extent(unit), 0)) / (sorted.length - 1);
    if (mode === 'space' && (sorted.length < 3 || gap < 0)) {
      return false;
    }
    let cursor = lo;
    for (const unit of sorted) {
      const destination = { start: lo, end: hi - extent(unit), center: (lo + hi - extent(unit)) / 2, space: cursor }[mode];
      for (const { obj, initial } of unit.entries) obj[axis] = Math.round((initial[axis] + destination - unit.start) * 1000) / 1000;
      cursor += extent(unit) + gap;
    }
    changed();
  }

  let layersOpen = false;
  const layerFilters = new WeakMap();
  function ribbonState() {
    const slide = selection();
    const count = selectedIndices.size;
    const locked = !!slide && selectionLocked(slide);
    const length = slide?.objects?.length || 0;
    const indices = [...selectedIndices];
    const items = selectedObjects(slide?.objects || []);
    const units = new Set(items.map(o => o.group || o)).size;
    const texts = items.filter(isText);
    const textCount = texts.length;
    const pressedState = matches => {
      const on = texts.filter(matches).length;
      return on === 0 ? 'false' : on === textCount ? 'true' : 'mixed';
    };
    const textToggleStates = Object.fromEntries(textToggles.map(key => [key, pressedState(obj => textToggleOn(obj, key))]));
    const textChoiceStates = Object.fromEntries(Object.entries(textChoices).map(([key, choices]) => [key,
      Object.fromEntries(choices.map(value => [value, pressedState(obj => textChoiceValue(obj, key) === value)])),
    ]));
    const textFieldValues = Object.fromEntries(Object.keys(textFields).map(key => {
      const candidates = borderDetail(key) ? texts.filter(hasTextBorder) : texts;
      if (!candidates.length) return [key, undefined];
      const first = textFieldValue(candidates[0], key);
      return [key, candidates.every(obj => textFieldValue(obj, key) === first) ? first : null];
    }));
    const textIndex = indices.find(i => isText(slide.objects[i]));
    const borderedIndex = indices.find(i => isText(slide.objects[i]) && hasTextBorder(slide.objects[i]));
    const hasTextFormatting = texts.some(obj => obj.runs || textFormatKeys.some(key => Object.hasOwn(obj, key)));
    return { hasSlide: !!slide, count, locked, units, textCount, textToggleStates, textChoiceStates, textFieldValues, textIndex, borderedIndex, hasTextFormatting, grouped: items.some(o => o.group), moves: {
      up: indices.some(i => i < length - 1 && !selectedIndices.has(i + 1)),
      down: indices.some(i => i > 0 && !selectedIndices.has(i - 1)),
      top: Math.min(...indices) < length - count,
      bottom: Math.max(...indices) >= count,
    } };
  }
  function groupObjects(combine) {
    const slide = selection();
    const { units, locked, grouped } = ribbonState();
    if (!slide || locked || gesture || (combine ? units < 2 : !grouped)) return;
    const items = selectedObjects(slide.objects);
    if (combine) {
      let id = 1;
      while (slide.objects.some(o => o.group === `group-${id}`)) id++;
      items.forEach(o => { o.group = `group-${id}`; });
    } else items.forEach(o => { delete o.group; });
    changed();
  }
  // Match sizes to the primary (most recently picked) object, keeping each top-left corner.
  function matchSize(dimension) {
    const slide = selection();
    if (!slide || gesture || selectedIndices.size < 2 || selectionLocked(slide)) return;
    const reference = slide.objects[selected];
    if (!reference) return;
    const keys = dimension === 'both' ? ['w', 'h'] : [dimension];
    const fallback = { w: 30, h: 20 };
    let modified = false;
    for (const index of selectedIndices) {
      if (index === selected) continue;
      const obj = slide.objects[index];
      for (const key of keys) {
        const pos = key === 'w' ? 'x' : 'y';
        const size = clamp(reference[key] ?? fallback[key], 1, 100);
        if ((obj[key] ?? fallback[key]) === size) continue;
        obj[key] = size;
        obj[pos] = clamp(obj[pos] ?? 10, 0, 100 - size);
        modified = true;
      }
    }
    if (modified) changed();
  }
  function alignObjects(axis, mode, toPage = false) {
    const slide = selection();
    const { units, locked } = ribbonState();
    if (!slide || locked || gesture) return;
    if (toPage) return units >= (mode === 'space' ? 2 : 1) ? arrangeToPage(slide.objects, axis, mode) : undefined;
    if (units < (mode === 'space' ? 3 : 2)) return;
    return arrange(slide.objects, axis, mode);
  }
  function selectedText() {
    const slide = selection();
    if (!slide || selectedIndices.size !== 1 || selectionLocked(slide)) return null;
    const obj = slide.objects?.[selected];
    return obj?.type === 'text' ? obj : null;
  }
  function clearTextBrush() {
    if (!textBrush) return false;
    textBrush = undefined;
    host.classList.remove('is-format-brushing');
    return true;
  }
  function toggleTextBrush(mode) {
    if (textBrush?.mode === mode) clearTextBrush();
    else if (textBrush) textBrush.mode = mode;
    else if (textEdit?.range && textEdit.range.start !== textEdit.range.end) {
      // Character brush: copy the formatting of the selected characters (as they look, box format included).
      const { input, obj, range } = textEdit;
      const first = SlideKit.sliceRuns(readEditorRuns(input), range.start, range.end)[0] || {};
      const effective = k => first[k] ?? (k === 'bold' ? !!obj.bold : ['color', 'fontSize', 'fontFamily'].includes(k) ? obj[k] : obj[k] === true);
      const chars = Object.fromEntries(SlideKit.runKeys.map(k => [k, effective(k)]).filter(([, v]) => v != null && v !== ''));
      textBrush = { mode, chars };
      host.classList.add('is-format-brushing');
    } else {
      const obj = selectedText();
      if (!obj || gesture) return;
      finishTextEdit();
      const format = Object.fromEntries(textFormatKeys.filter(key => Object.hasOwn(obj, key)).map(key => [key, obj[key]]));
      // Carry the box's mixed formatting too, so a brushed box looks like the source.
      textBrush = { mode, format, runs: obj.runs ? structuredClone(obj.runs) : null };
      host.classList.add('is-format-brushing');
    }
    rebuildPanel();
  }
  /* Character brush into text being edited: apply to the current selection. */
  function applyCharBrush() {
    if (!textBrush?.chars || !textEdit?.range || textEdit.range.start === textEdit.range.end) return false;
    const { input, obj, range } = textEdit;
    const runs = readEditorRuns(input);
    const text = runs.map(r => r.text).join('');
    const boxValue = k => k === 'bold' ? !!obj.bold : ['color', 'fontSize', 'fontFamily'].includes(k) ? obj[k] : obj[k] === true;
    const restyle = run => {
      const out = { text: run.text };
      for (const k of SlideKit.runKeys) {
        const want = textBrush.chars[k] ?? (['bold', 'italic', 'underline', 'strikethrough'].includes(k) ? false : undefined);
        if (want !== undefined && want !== boxValue(k)) out[k] = want;
      }
      return out;
    };
    const updated = SlideKit.mergeRuns([...SlideKit.sliceRuns(runs, 0, range.start), ...SlideKit.sliceRuns(runs, range.start, range.end).map(restyle), ...SlideKit.sliceRuns(runs, range.end, text.length)]);
    renderEditorRuns(input, updated, obj);
    restoreEditorSelection(input, range);
    if (textBrush.mode === 'single') clearTextBrush();
    rebuildRibbon?.();
    return true;
  }
  function applyTextBrush(slide, index) {
    const obj = slide.objects?.[index];
    if (!textBrush || obj?.type !== 'text' || lockedIndices(slide).has(index)) return;
    const { mode, format, chars, runs } = textBrush;
    let modified;
    if (chars) {
      // Character brush on a whole box: every character gets that formatting.
      const box = { ...obj };
      for (const k of SlideKit.runKeys) {
        const v = chars[k];
        if (v === undefined || v === false || v === '') delete obj[k]; else obj[k] = v;
      }
      modified = JSON.stringify(box) !== JSON.stringify(obj) || !!obj.runs;
      delete obj.runs;
    } else {
      modified = replaceTextFormat(obj, textFormatKeys, format);
      // Mixed formatting follows only when the text is the same length (e.g. brushing between copies);
      // otherwise positions wouldn't line up, so the target becomes uniform.
      const fits = runs && runs.map(r => r.text).join('').length === String(obj.text ?? '').length;
      if (fits) {
        let pos = 0;
        const textNow = String(obj.text ?? '');
        obj.runs = runs.map(r => { const t = textNow.slice(pos, pos + r.text.length); pos += r.text.length; return { ...r, text: t }; });
        modified = true;
      } else if (obj.runs) { delete obj.runs; modified = true; }
    }
    if (mode === 'single') clearTextBrush();
    choose(slide, index);
    if (modified) changed(); else rebuildPanel();
  }
  function replaceTextFormat(obj, keys, format) {
    let modified = false;
    for (const key of keys) {
      const has = Object.hasOwn(format, key);
      if (has === Object.hasOwn(obj, key) && Object.is(obj[key], format[key])) continue;
      if (has) obj[key] = format[key]; else delete obj[key];
      modified = true;
    }
    return modified;
  }
  function editableTextBatch() {
    const slide = selection();
    if (!slide || gesture || textBrush || selectionLocked(slide)) return [];
    return selectedObjects(slide.objects || []).filter(isText);
  }
  function applyTextStyle(style) {
    if (Object.hasOwn(textStyles, style)) applyTextFormatBatch(textAppearanceKeys, textStyles[style]);
  }
  function clearTextFormatting() {
    const texts = editableTextBatch();
    let cleared = false;
    for (const obj of texts) { if (obj.runs) { delete obj.runs; cleared = true; } if (obj.paragraphs) { delete obj.paragraphs; cleared = true; } }
    applyTextFormatBatch(textFormatKeys, {});
    if (cleared) changed();
  }
  function applyTextFormatBatch(keys, format) {
    const texts = editableTextBatch();
    if (!texts.length) return;
    finishTextEdit();
    let modified = false;
    for (const obj of texts) {
      if (replaceTextFormat(obj, keys, format)) modified = true;
    }
    if (modified) changed();
  }
  function toggleTextFormat(key) {
    const texts = editableTextBatch();
    if (!texts.length) return;
    finishTextEdit();
    const enable = texts.some(obj => !textToggleOn(obj, key));
    for (const obj of texts) {
      if (!enable) delete obj[key];
      else if (!textToggleOn(obj, key)) obj[key] = true;
      dropRunKey(obj, key);
    }
    changed();
  }
  function applyTextChoice(key, value) {
    if (!textChoices[key].includes(value)) return;
    const texts = editableTextBatch();
    if (!texts.length) return;
    if (key === 'listStyle' && texts.every(obj => textChoiceValue(obj, key) === value)) value = '';
    const targets = texts.filter(obj => textChoiceValue(obj, key) !== value);
    if (!targets.length) return;
    finishTextEdit();
    for (const obj of targets) {
      if (!value || (key === 'verticalAlign' && value === 'top')) delete obj[key];
      else obj[key] = value;
      dropRunKey(obj, key);
    }
    changed();
  }
  function applyTextField(key, value) {
    const { fallback, choices, min, max, color } = textFields[key];
    const valid = choices ? (choices.includes(value) || (textFields[key].custom && SlideKit.isCustomFont(value)))
      : color ? value === '' || /^#[0-9a-f]{6}$/i.test(value)
        : Number.isFinite(value) && value >= min && value <= max;
    if (!valid) return;
    const targets = editableTextBatch().filter(obj => (!borderDetail(key) || hasTextBorder(obj)) && textFieldValue(obj, key) !== value);
    if (!targets.length) return;
    finishTextEdit();
    for (const obj of targets) {
      if ((value === '' || value === 0) && value === fallback) delete obj[key];
      else obj[key] = value;
      dropRunKey(obj, key);
    }
    changed();
  }
  // Setting a format on the whole box overrides the same format on parts of it.
  function dropRunKey(obj, key) {
    if ((key === 'align' || key === 'lineHeight') && Array.isArray(obj.paragraphs)) {
      obj.paragraphs = obj.paragraphs.map(p => { const q = { ...(p || {}) }; delete q[key]; return q; });
      if (obj.paragraphs.every(p => !Object.keys(p).length)) delete obj.paragraphs;
    }
    if (!Array.isArray(obj.runs) || !['bold', 'italic', 'underline', 'strikethrough', 'color', 'fontSize', 'fontFamily'].includes(key)) return;
    const runs = SlideKit.mergeRuns(SlideKit.textRuns(obj).map(r => { const out = { ...r }; delete out[key]; return out; }));
    if (runs.some(r => SlideKit.runKeys.some(k => r[k] != null))) obj.runs = runs; else delete obj.runs;
  }
  function formatText(key, value) {
    if (formatSelection(key, value)) return;
    if (formatParagraphs(key, value)) return;
    if (textToggles.includes(key)) return toggleTextFormat(key);
    if (Object.hasOwn(textChoices, key)) return applyTextChoice(key, value);
    if (Object.hasOwn(textFields, key)) return applyTextField(key, value);
  }
  function openLayers() { layersOpen = true; }
  // Hiding follows groups like locking does, so a group never ends up half visible.
  function setHidden(slide, indices, hide) {
    const objects = slide.objects || [];
    const groups = new Set(indices.map(i => objects[i]?.group).filter(Boolean));
    const locked = lockedIndices(slide);
    const targets = objects.flatMap((o, i) => indices.includes(i) || groups.has(o.group) ? [i] : []);
    if (!targets.length || gesture || targets.some(i => locked.has(i))) return;
    for (const i of targets) { if (hide) objects[i].hidden = true; else delete objects[i].hidden; }
    changed();
  }
  const isShape = obj => obj?.type === 'rect' || obj?.type === 'ellipse' || obj?.type === 'shape';
  const shapeFields = {
    fill: { fallback: '', color: true, allowNone: true },
    strokeStyle: { fallback: '', choices: ['', 'solid', 'dashed', 'dotted'] },
    strokeWidth: { fallback: 6, min: 1, max: 40 },
    strokeColor: { fallback: '', color: true },
    cornerRadius: { fallback: 0, min: 0, max: 80, rectOnly: true },
    boxShadow: { fallback: '', choices: ['', 'soft', 'strong'] },
  };
  const shapeValue = (obj, key) => {
    const { fallback, choices } = shapeFields[key];
    return choices ? (choices.includes(obj[key]) ? obj[key] : fallback) : (obj[key] ?? fallback);
  };
  const strokeDetail = key => key === 'strokeWidth' || key === 'strokeColor';
  // Stroke details need an active stroke; corner radius means nothing on an ellipse.
  const shapeApplies = (obj, key) => (!strokeDetail(key) || !!shapeValue(obj, 'strokeStyle'))
    && (!shapeFields[key].rectOnly || obj.type === 'rect');
  function shapeBatch() {
    const slide = selection();
    if (!slide || gesture || selectionLocked(slide)) return [];
    return selectedObjects(slide.objects || []).filter(isShape);
  }
  function shapeState() {
    const shapes = shapeBatch();
    const values = Object.fromEntries(Object.keys(shapeFields).map(key => {
      const pool = shapes.filter(o => shapeApplies(o, key));
      if (!pool.length) return [key, undefined];
      const first = shapeValue(pool[0], key);
      return [key, pool.every(o => shapeValue(o, key) === first) ? first : null];
    }));
    return { count: shapes.length, values };
  }
  function setShapeField(key, value) {
    const field = shapeFields[key];
    if (!field) return;
    const valid = field.choices ? field.choices.includes(value)
      : field.color ? value === '' || (field.allowNone && value === 'none') || /^#[0-9a-f]{6}$/i.test(value)
        : Number.isFinite(value) && value >= field.min && value <= field.max;
    if (!valid) return;
    const targets = shapeBatch().filter(o => shapeApplies(o, key) && shapeValue(o, key) !== value);
    if (!targets.length) return;
    for (const obj of targets) { if (value === field.fallback) delete obj[key]; else obj[key] = value; }
    changed();
  }
  const imageFields = {
    fit: { fallback: 'contain', choices: ['contain', 'cover', 'fill'] },
    focus: { fallback: 'center', choices: ['center', 'top', 'bottom', 'left', 'right'] },
    cornerRadius: { fallback: 0, min: 0, max: 80 },
    strokeStyle: { fallback: '', choices: ['', 'solid', 'dashed', 'dotted'] },
    strokeWidth: { fallback: 6, min: 1, max: 40 },
    strokeColor: { fallback: '', color: true },
    brightness: { fallback: 100, min: 0, max: 200 },
    contrast: { fallback: 100, min: 0, max: 200 },
    filter: { fallback: '', choices: ['', 'grayscale', 'sepia', 'blur', 'saturate'] },
    mask: { fallback: '', choices: ['', 'ellipse'] },
  };
  const imageValue = (obj, key) => {
    const { fallback, choices } = imageFields[key];
    return choices ? (choices.includes(obj[key]) ? obj[key] : fallback) : (obj[key] ?? fallback);
  };
  // Border details need a border; the crop position only exists while the image is cropped.
  const imageApplies = (obj, key) => (!strokeDetail(key) || !!imageValue(obj, 'strokeStyle'))
    && (key !== 'focus' || imageValue(obj, 'fit') === 'cover');
  function imageBatch() {
    const slide = selection();
    if (!slide || gesture || selectionLocked(slide)) return [];
    return selectedObjects(slide.objects || []).filter(o => o?.type === 'image');
  }
  function imageState() {
    const images = imageBatch();
    const values = Object.fromEntries(Object.keys(imageFields).map(key => {
      const pool = images.filter(o => imageApplies(o, key));
      if (!pool.length) return [key, undefined];
      const first = imageValue(pool[0], key);
      return [key, pool.every(o => imageValue(o, key) === first) ? first : null];
    }));
    return { count: images.length, values };
  }
  function setImageField(key, value) {
    const field = imageFields[key];
    if (!field) return;
    const valid = field.choices ? field.choices.includes(value)
      : field.color ? value === '' || /^#[0-9a-f]{6}$/i.test(value)
        : Number.isFinite(value) && value >= field.min && value <= field.max;
    if (!valid) return;
    const targets = imageBatch().filter(o => imageApplies(o, key) && imageValue(o, key) !== value);
    if (!targets.length) return;
    for (const obj of targets) { if (value === field.fallback) delete obj[key]; else obj[key] = value; }
    changed();
  }
  function gradientTargets() {
    const slide = selection();
    if (!slide || gesture || selectionLocked(slide)) return [];
    return selectedObjects(slide.objects || []).filter(o => isShape(o) || isText(o));
  }
  function gradientState() {
    const targets = gradientTargets();
    const first = targets[0]?.gradient;
    const same = targets.every(o => JSON.stringify(o.gradient ?? null) === JSON.stringify(first ?? null));
    return { count: targets.length, gradient: same ? (first ?? null) : undefined };
  }
  function setGradient(gradient) {
    const targets = gradientTargets();
    if (!targets.length) return;
    const valid = gradient && ['from', 'to'].every(k => /^#[0-9a-f]{6}$/i.test(gradient[k])) && Number.isFinite(gradient.angle);
    for (const obj of targets) { if (valid) obj.gradient = { from: gradient.from, to: gradient.to, angle: gradient.angle, ...(gradient.type === 'radial' ? { type: 'radial' } : {}) }; else delete obj.gradient; }
    changed();
  }
  function resetImageAdjustments() {
    const targets = imageBatch().filter(o => ['brightness', 'contrast', 'filter', 'crop'].some(k => Object.hasOwn(o, k)));
    if (!targets.length) return;
    for (const obj of targets) for (const k of ['brightness', 'contrast', 'filter', 'crop']) delete obj[k];
    changed();
  }

  /* Drag-crop: handles on each edge trim the image while the visible part stays in place. */
  let cropping = null; // { slide, index }
  function toggleCrop() {
    const slide = selection();
    if (cropping) { cropping = null; mark(); rebuildPanel(); return; }
    const obj = slide?.objects?.[selected];
    if (!slide || selectedIndices.size !== 1 || obj?.type !== 'image' || selectionLocked(slide)) return;
    finishTextEdit();
    cropping = { slide, obj };
    mark();
    rebuildPanel();
  }
  const isCropping = () => !!cropping && cropping.slide === activeSlide() && cropping.slide.objects[selected] === cropping.obj;
  function markCrop(frame) {
    frame.querySelectorAll('.crop-handle').forEach(n => n.remove());
    frame.querySelectorAll('.is-cropping').forEach(n => n.classList.remove('is-cropping'));
    if (!isCropping()) return;
    const box = frame.querySelector(`[data-object="${selected}"]`);
    if (!box) return;
    box.classList.add('is-cropping');
    for (const edge of ['l', 't', 'r', 'b']) {
      const handle = document.createElement('span');
      handle.className = `crop-handle crop-${edge}`;
      handle.dataset.cropEdge = edge;
      handle.setAttribute('aria-hidden', 'true');
      box.append(handle);
    }
  }

  /* Guides and grid. Guides live in the project (editor-only) as { x: [...], y: [...] } in percent. */
  let view = { grid: false, snapGrid: false, rulers: false, gridStep: 5 };
  function setView(next) { view = { ...view, ...next }; mark(); }
  function viewState() { return { ...view }; }

  // Flips skip text boxes (mirrored glyphs) so a mixed selection still flips its shapes.
  function flipSelection(axis) {
    const slide = selection();
    if (!slide || !selectedIndices.size || gesture || selectionLocked(slide)) return;
    const key = axis === 'x' ? 'flipX' : 'flipY';
    const targets = selectedObjects(slide.objects).filter(o => o.type !== 'text');
    if (!targets.length) return;
    for (const obj of targets) { if (obj[key] === true) delete obj[key]; else obj[key] = true; }
    changed();
  }
  function opacityTargets() {
    const slide = selection();
    if (!slide || !selectedIndices.size || gesture || selectionLocked(slide)) return [];
    return [...selectedIndices].map(i => ({ obj: slide.objects[i], node: host.querySelector(`.is-active [data-object="${i}"]`) }));
  }
  // Live preview only: no history entry until the value is committed.
  function previewOpacity(value) {
    for (const { node } of opacityTargets()) if (node) node.style.filter = value < 100 ? `opacity(${value}%)` : '';
  }
  function setOpacity(value) {
    if (!Number.isFinite(value) || value < 0 || value > 100) return;
    const targets = opacityTargets().filter(({ obj }) => (obj.opacity ?? 100) !== value);
    if (!targets.length) return;
    for (const { obj } of targets) { if (value === 100) delete obj.opacity; else obj.opacity = value; }
    changed();
  }
  function selectionOpacity() {
    const slide = selection();
    if (!slide || !selectedIndices.size) return undefined;
    const values = [...selectedIndices].map(i => slide.objects[i]?.opacity ?? 100);
    return values.every(v => v === values[0]) ? values[0] : null;
  }
  function toggleHidden() {
    const slide = selection();
    if (!slide || !selectedIndices.size) return;
    const indices = [...selectedIndices];
    setHidden(slide, indices, indices.some(i => slide.objects[i]?.hidden !== true));
  }
  function toggleLock() {
    const slide = selection();
    if (slide && selectedIndices.size && !gesture) lockSelection(slide, !selectionLocked(slide));
  }
  function moveLayers(slide, direction) {
    if (!selectedIndices.size || selectionLocked(slide) || gesture) return;
    const original = slide.objects;
    const picked = selectedObjects(original);
    const active = original[selected];
    const wanted = new Set(picked);
    const ordered = [...original];
    if (direction === 'top' || direction === 'bottom') {
      const rest = ordered.filter(obj => !wanted.has(obj));
      ordered.splice(0, ordered.length, ...(direction === 'top' ? [...rest, ...picked] : [...picked, ...rest]));
    } else {
      const step = direction === 'up' ? 1 : -1;
      for (let i = step > 0 ? ordered.length - 2 : 1; i >= 0 && i < ordered.length; i -= step) {
        const j = i + step;
        if (wanted.has(ordered[i]) && !wanted.has(ordered[j])) [ordered[i], ordered[j]] = [ordered[j], ordered[i]];
      }
    }
    if (ordered.every((obj, i) => obj === original[i])) return;
    // Freeze the existing tie-break order before changing the paint stack.
    const rank = obj => Number.isFinite(obj.animationOrder) ? obj.animationOrder : Infinity;
    [...original].sort((a, b) => rank(a) - rank(b)).forEach((obj, index) => { obj.animationOrder = index; });
    slide.objects = ordered;
    selectedIndices = new Set(ordered.flatMap((obj, i) => wanted.has(obj) ? [i] : []));
    selected = ordered.indexOf(active);
    changed();
    const control = host.ownerDocument.querySelector(`.layer-actions [data-layer-move="${direction}"]`);
    if (control && !control.disabled) control.focus({ preventScroll: true });
  }

  // Place new objects where they cover the least of what's already on the slide,
  // scanning a grid in reading order so ties land top-left and placement stays predictable.
  function freeSpot(slide, w, h) {
    const master = slide.type === 'canvas' ? (masterOf?.(slide)?.objects || []) : [];
    const occupied = [...master, ...(slide.objects || [])]
      .filter(o => o && o.hidden !== true)
      .map(o => ({ x: o.x ?? 10, y: o.y ?? 10, w: o.w ?? 30, h: o.h ?? 20 }));
    const overlap = (x, y) => occupied.reduce((sum, r) =>
      sum + Math.max(0, Math.min(x + w, r.x + r.w) - Math.max(x, r.x)) * Math.max(0, Math.min(y + h, r.y + r.h) - Math.max(y, r.y)), 0);
    let best = null;
    for (let y = 8; y + h <= 96; y += 4) {
      for (let x = 6; x + w <= 96; x += 4) {
        const score = overlap(x, y);
        if (!best || score < best.score) best = { x, y, score };
        if (score === 0) return { x, y };
      }
    }
    // Fully covered slide: cascade so a new object is never hidden exactly under the last one.
    if (!best || best.score >= w * h * 0.9) {
      const offset = 12 + ((slide.objects || []).length % 7) * 3;
      return { x: Math.min(offset, 100 - w), y: Math.min(offset, 100 - h) };
    }
    return { x: best.x, y: best.y };
  }
  function insertObject(type, preset) {
    const slide = selection();
    if (!slide || !Object.hasOwn(types, type) || gesture) return;
    if (type === 'shape' && !Object.hasOwn(presetNames, preset)) return;
    if (variants[type] && !Object.hasOwn(variants[type], preset)) preset = Object.keys(variants[type])[0];
    finishTextEdit();
    const objects = slide.objects ?? (slide.objects = []);
    const obj = { type, w: 32, h: 22 };
    if (type === 'text') Object.assign(obj, { text: '输入文字', fontSize: 36 });
    if (type === 'image') Object.assign(obj, { src: '', alt: '' });
    if (type === 'shape') Object.assign(obj, { preset, w: 22, h: 30 });
    if (type === 'line') Object.assign(obj, { w: 30, h: 1, direction: 'h', strokeWidth: 4 },
      preset === 'arrow' ? { arrowEnd: true } : preset === 'elbow' ? { lineShape: 'elbow', arrowEnd: true, direction: 'down', h: 20 } : {});
    if (type === 'table') Object.assign(obj, { w: 48, h: 28, rows: [['项目', '数值', '备注'], ['A', '12', ''], ['B', '20', '']] });
    if (type === 'chart') Object.assign(obj, { chartType: preset, w: 44, h: 36, labels: ['一月', '二月', '三月', '四月'],
      series: [{ name: '系列 1', values: [12, 19, 15, 24] }, ...(['pie', 'doughnut'].includes(preset) ? [] : [{ name: '系列 2', values: [8, 11, 18, 14] }])] });
    if (type === 'diagram') Object.assign(obj, { layout: preset, w: 56, h: 30,
      text: preset === 'hierarchy' ? '总负责人\n  部门 A\n    小组 1\n  部门 B' : preset === 'radial' ? '核心\n要素一\n要素二\n要素三\n要素四' : preset === 'venn' ? '集合 A\n集合 B\n集合 C' : preset === 'timeline' ? '2021 起步\n2022 成长\n2023 扩展\n2024 成熟' : '计划\n执行\n检查\n改进' });
    if (type === 'scene3d') Object.assign(obj, { w: 44, h: 52, lights: 'lab', autoRotate: .4, camera: { dist: 9, rx: 15, ry: -20 },
      nodes: [{ id: 'molecule-1', kind: 'molecule', preset: 'glucose', label: '葡萄糖', labelOffset: 2.4 }] });
    if (type === 'media') Object.assign(obj, { kind: preset, src: '', w: preset === 'audio' ? 30 : 40, h: preset === 'audio' ? 8 : 34 });
    Object.assign(obj, freeSpot(slide, obj.w, obj.h));
    objects.push(obj);
    choose(slide, objects.length - 1);
    changed();
  }

  /* The property panel lives in object-panel.js. */
  const objectPanel = createObjectPanel({
    activeSlide: (...a) => activeSlide(...a), alignObjects: (...a) => alignObjects(...a), applyTextBrush: (...a) => applyTextBrush(...a), changed: (...a) => changed(...a), chartNames, choose: (...a) => choose(...a), clamp, copySelection: (...a) => copySelection(...a), diagramNames, duplicateSelection: (...a) => duplicateSelection(...a), flipSelection: (...a) => flipSelection(...a), groupObjects: (...a) => groupObjects(...a), host, insertObject: (...a) => insertObject(...a), layerFilters, lockSelection: (...a) => lockSelection(...a), lockedIndices: (...a) => lockedIndices(...a), mark: (...a) => mark(...a), mediaNames, moveLayers: (...a) => moveLayers(...a), pasteSelection: (...a) => pasteSelection(...a), presetNames, rebuildPanel: (...a) => rebuildPanel(...a), refresh: (...a) => refresh(...a), removeSelection: (...a) => removeSelection(...a), ribbonState: (...a) => ribbonState(...a), saveLayerName: (...a) => saveLayerName(...a), sceneEditor, selectedObjects: (...a) => selectedObjects(...a), selection: (...a) => selection(...a), selectionLocked: (...a) => selectionLocked(...a), setHidden: (...a) => setHidden(...a), toggleHidden: (...a) => toggleHidden(...a), types, variants,
    selected: () => selected, selectedIndices: () => selectedIndices, textBrush: () => textBrush, clipboard: () => clipboard, selectedNode: () => selectedNode,
    layersOpen: () => layersOpen, setLayersOpen: v => { layersOpen = v; },
  });
  const panel = options => objectPanel.panel(options);
  const objectId = (slide, obj) => objectPanel.objectId(slide, obj);

  let clipboard;
  function snapshotSelection() {
    const slide = selection();
    const frame = host.querySelector('.is-active .sk-canvas');
    if (!slide || !frame || !selectedIndices.size || gesture || textEdit || selectionLocked(slide)) return null;
    const objects = [...frame.querySelectorAll('[data-object]')].filter(node => selectedIndices.has(Number(node.dataset.object)));
    return objects.length ? objects.map(node => ({ ...slide.objects[Number(node.dataset.object)], ...coordinates(node) })) : null;
  }
  function copySelection() {
    const snapshot = snapshotSelection();
    if (!snapshot) return false;
    clipboard = structuredClone(snapshot);
    return true;
  }
  function insertCopies(source) {
    const slide = selection();
    if (!slide || !source?.length || gesture || textEdit) return false;
    const copies = structuredClone(source);
    const objects = slide.objects || (slide.objects = []);
    const usedGroups = new Set(objects.map(o => o.group).filter(Boolean));
    const groups = new Map();
    let next = 1;
    const { x, y, w, h } = boundsOf(copies);
    const offset = (start, length) => 100 - start - length >= 2 ? 2 : start >= 2 ? -2 : 0;
    const dx = offset(x, w), dy = offset(y, h);
    // Copies get fresh IDs; connectors copied with their targets follow the copies.
    const usedIds = new Set(objects.map(o => o.id).filter(Boolean));
    const ids = new Map();
    let nextId = 1;
    for (const obj of copies) {
      if (!obj.id) continue;
      while (usedIds.has(`obj-${nextId}`)) nextId++;
      ids.set(obj.id, `obj-${nextId}`);
      usedIds.add(obj.id = `obj-${nextId}`);
    }
    for (const obj of copies) {
      for (const key of ['fromId', 'toId']) if (ids.has(obj[key])) obj[key] = ids.get(obj[key]);
      delete obj.animationOrder;
      obj.x = clamp(Math.round((obj.x + dx) * 10000) / 10000, 0, 100 - obj.w);
      obj.y = clamp(Math.round((obj.y + dy) * 10000) / 10000, 0, 100 - obj.h);
      if (obj.group) {
        if (!groups.has(obj.group)) {
          while (usedGroups.has(`group-${next}`)) next++;
          const id = `group-${next++}`;
          groups.set(obj.group, id);
          usedGroups.add(id);
        }
        obj.group = groups.get(obj.group);
      }
    }
    const start = objects.length;
    objects.push(...copies);
    selectedIndices = new Set(copies.map((_, index) => start + index));
    selected = start;
    changed();
    return true;
  }
  function pasteSelection() { return insertCopies(clipboard); }
  function duplicateSelection() { return insertCopies(snapshotSelection()); }

  function removeSelection() {
    const slide = selection();
    if (!slide) return false;
    if (slide.objects?.[selected] && !selectionLocked(slide)) {
      slide.objects = slide.objects.filter((_, i) => !selectedIndices.has(i));
      choose(slide, -1);
      changed();
      return true;
    }
    return slide.type === 'canvas' || selected >= 0;
  }
  function nudge(key, fast) {
    if (!selectedIndices.size && nudgePart(key, fast)) return true;
    const slide = selection();
    const frame = host.querySelector('.is-active .sk-canvas');
    if (!slide || !frame || !selectedIndices.size || gesture) return false;
    if (selectionLocked(slide)) return true;
    const axis = key === 'ArrowLeft' || key === 'ArrowRight' ? 'x' : 'y';
    const size = axis === 'x' ? 'w' : 'h';
    const entries = [...selectedIndices].map(i => ({ obj: slide.objects[i], rect: coordinates(frame.querySelector(`[data-object="${i}"]`)) }));
    const [aw, ah] = SlideKit.aspect();
    const step = (fast ? 10 : 1) * 100 / (axis === 'x' ? 1600 : 1600 * ah / aw);
    const delta = clamp(key === 'ArrowLeft' || key === 'ArrowUp' ? -step : step,
      -Math.min(...entries.map(e => e.rect[axis])), 100 - Math.max(...entries.map(e => e.rect[axis] + e.rect[size])));
    if (delta) {
      entries.forEach(({ obj, rect }) => { obj[axis] = Math.round((rect[axis] + delta) * 10000) / 10000; });
      changed();
    }
    return true;
  }
  /* Keyboard-only editing, like PowerPoint:
       Tab / Shift+Tab   select the next / previous object (groups count as one)
       Alt+arrows        resize (Alt+Shift: 10 px steps); Alt+←/→ narrower/wider, Alt+↑/↓ shorter/taller
       Ctrl+[ / Ctrl+]   rotate 15° left / right (with Shift: 1°)
       Enter             edit the selected text box, or the data of a table or chart
       Escape            clear the selection
     The selection is announced to screen readers. */
  function cycleSelection(back) {
    const slide = selection();
    const objects = slide?.objects || [];
    if (!objects.length) return false;
    // One stop per group, in layer order; hidden objects are skipped.
    const stops = [];
    objects.forEach((o, i) => { if (o.hidden === true) return; if (o.group && stops.some(j => objects[j].group === o.group)) return; stops.push(i); });
    if (!stops.length) return false;
    const at = stops.findIndex(i => selectedIndices.has(i));
    const next = at < 0 ? (back ? stops.length - 1 : 0) : (at + (back ? -1 : 1) + stops.length) % stops.length;
    choose(slide, stops[next]);
    mark();
    rebuildPanel();
    announce(slide.objects[stops[next]], stops[next]);
    return true;
  }
  function resizeSelection(key, fast) {
    const slide = selection();
    const frame = host.querySelector('.is-active .sk-canvas');
    if (!slide || !frame || !selectedIndices.size || selectionLocked(slide)) return !!selectedIndices.size;
    const axis = key === 'ArrowLeft' || key === 'ArrowRight' ? 'w' : 'h';
    const [aw, ah] = SlideKit.aspect();
    const step = (fast ? 10 : 1) * 100 / (axis === 'w' ? 1600 : 1600 * ah / aw);
    const grow = key === 'ArrowRight' || key === 'ArrowDown' ? step : -step;
    let modified = false;
    for (const i of selectedIndices) {
      const obj = slide.objects[i];
      if (!obj || obj.type === 'line') continue;
      const pos = axis === 'w' ? 'x' : 'y';
      const rect = coordinates(frame.querySelector(`[data-object="${i}"]`));
      const next = clamp(rect[axis] + grow, 1, 100 - rect[pos]);
      if (Math.abs(next - rect[axis]) > 1e-6) { obj[axis] = Math.round(next * 10000) / 10000; modified = true; }
    }
    if (modified) changed();
    return true;
  }
  function rotateSelection(delta) {
    const slide = selection();
    if (!slide || !selectedIndices.size || selectionLocked(slide)) return !!selectedIndices.size;
    for (const i of selectedIndices) {
      const obj = slide.objects[i];
      if (!obj || obj.type === 'line') continue;
      const angle = ((((obj.rotation || 0) + delta) % 360) + 360) % 360;
      if (angle) obj.rotation = angle; else delete obj.rotation;
    }
    changed();
    return true;
  }
  function editSelection() {
    const box = host.querySelector(`.is-active .sk-canvas [data-object="${selected}"]`);
    if (!box || selectedIndices.size !== 1) return false;
    if (box.classList.contains('sk-object-text')) { startTextEdit(box); return true; }
    if (box.matches('.sk-object-table, .sk-object-chart')) { startGridEdit(box); return true; }
    return false;
  }
  // A polite live region says what got selected.
  let live;
  function announce(obj, index) {
    if (!live) {
      live = document.createElement('div');
      live.className = 'sr-only';
      live.setAttribute('aria-live', 'polite');
      document.body.append(live);
    }
    const name = obj?.layerName || (obj?.type === 'text' ? String(obj.text || '').slice(0, 20) : '') || types[obj?.type] || '对象';
    live.textContent = `已选中第 ${index + 1} 个对象：${name}。方向键移动，Alt+方向键调整大小，Ctrl+[ 或 ] 旋转，回车编辑。`;
  }
  function keyboard(event) {
    if (event.defaultPrevented || textEdit || gridEditor.active()) return false;
    const slide = selection();
    if (!slide || (slide.type !== 'canvas' && !slide.objects?.length)) return false;
    const arrow = /^Arrow(Left|Right|Up|Down)$/.test(event.key);
    if (event.key === 'Tab' && !event.ctrlKey && !event.altKey && !event.metaKey) return cycleSelection(event.shiftKey);
    if (arrow && event.altKey && !event.ctrlKey && !event.metaKey) return resizeSelection(event.key, event.shiftKey);
    if ((event.ctrlKey || event.metaKey) && !event.altKey && (event.code === 'BracketLeft' || event.code === 'BracketRight')) {
      return rotateSelection((event.code === 'BracketLeft' ? -1 : 1) * (event.shiftKey ? 1 : 15));
    }
    if (event.key === 'Enter' && !event.ctrlKey && !event.altKey && !event.metaKey) return editSelection();
    if (event.key === 'Escape' && selectedIndices.size) { choose(slide, -1); mark(); rebuildPanel(); return true; }
    return false;
  }

  /* Template parts: drag offsets stored as slide.offsets[key] = [dx%, dy%]. */
  let selectedPart = null;
  function selectPart(key) {
    selectedPart = key;
    if (key) { selectedIndices.clear(); selected = -1; }
    markParts();
  }
  function markParts() {
    const slideNode = host.querySelector('.sk-slide.is-active');
    slideNode?.querySelectorAll('[data-part]').forEach(n => n.classList.toggle('is-part-selected', n.dataset.part === selectedPart));
  }
  function setPartOffset(slide, key, value) {
    const zero = !value || (!value[0] && !value[1]);
    if (zero) { if (slide.offsets) delete slide.offsets[key]; }
    else (slide.offsets ||= {})[key] = value;
    if (slide.offsets && !Object.keys(slide.offsets).length) delete slide.offsets;
    changed();
    markParts();
  }
  function nudgePart(key, fast) {
    const slide = selection();
    if (!slide || !selectedPart || slide.type === 'canvas') return false;
    const [x, y] = slide.offsets?.[selectedPart] || [0, 0];
    const step = fast ? 1 : .1;
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[key];
    setPartOffset(slide, selectedPart, [Math.round((x + d[0]) * 10) / 10, Math.round((y + d[1]) * 10) / 10]);
    return true;
  }
  function resetParts(all) {
    const slide = selection();
    if (!slide?.offsets) return;
    if (all) { delete slide.offsets; changed(); markParts(); }
    else if (selectedPart) setPartOffset(slide, selectedPart, null);
  }

  // Undo/redo keep the selection: indices are saved with each history entry and restored when still valid.
  function getSelection() { selection(); return { indices: [...selectedIndices], primary: selected }; }
  function restoreSelection(saved) {
    const slide = selection();
    const n = slide?.objects?.length || 0;
    const valid = (saved?.indices || []).filter(i => Number.isInteger(i) && i >= 0 && i < n);
    selectedIndices = new Set(valid);
    selected = valid.includes(saved?.primary) ? saved.primary : (valid.at(-1) ?? -1);
    cropping = null;
  }
  function paragraphState() {
    if (!textEdit?.range) return null;
    const paras = editParas();
    const line = editorText(textEdit.input).slice(0, textEdit.range.start).split('\n').length - 1;
    return { ...(paras?.[line] || {}), line };
  }
  function paragraphAlign() {
    if (!textEdit?.range) return null;
    const paras = textEdit.paragraphs ?? textEdit.obj.paragraphs;
    const line = editorText(textEdit.input).slice(0, textEdit.range.start).split('\n').length - 1;
    return paras?.[line]?.align || textEdit.obj.align || 'left';
  }
  return { keyboard, paragraphState, paragraphAlign, finishGridEdit, selectedPart: () => selectedPart, resetParts, selectPart, selectionFormat, setRibbonRefresh: fn => { rebuildRibbon = fn; }, editingText: () => !!textEdit, mark, panel, removeSelection, getSelection, restoreSelection, toggleCrop, isCropping, resetImageAdjustments, gradientState, setGradient, setView, viewState, nudge, finishTextEdit, lockedIndices,
    toggleTextBrush, clearTextBrush, textBrushMode: () => textBrush?.mode, textBrushChars: () => !!textBrush?.chars, applyTextStyle, clearTextFormatting,
    insertObject, ribbonState, selectedText, formatText, openLayers, toggleLock, toggleHidden, flipSelection, matchSize, shapeState, setShapeField, imageState, setImageField, previewOpacity, setOpacity, selectionOpacity, selectedIndexList: () => { selection(); return [...selectedIndices]; }, groupObjects, alignObjects, moveSelectedLayers: direction => { const slide = selection(); if (slide) moveLayers(slide, direction); },
    isSelected: (slide, index) => selectedSlide === slide && selectedIndices.size === 1 && selected === index };
};
