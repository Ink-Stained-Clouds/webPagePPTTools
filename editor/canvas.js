/* Freeform object editing. The runtime renders the same object data without these controls. */
window.createCanvasEditor = function ({ host, activeSlide, refresh, rebuildPanel, saveText, saveLayerName, masterOf, guides }) {
  const types = { text: '文本框', image: '图片', rect: '矩形', ellipse: '椭圆', shape: '形状', line: '线条', table: '表格', chart: '图表', diagram: '图示', media: '音视频', scene3d: '3D 场景' };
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
    if (gridEdit && !gridEdit.finishing) { gridEdit.finishing = true; finishGridEdit(commit); }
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
  /* ---- In-place grid editing for tables and chart data ----
     Both are edited as a grid of cells: a table edits its rows; a chart edits a sheet whose
     first row is [ '', ...labels ] and each further row is [ seriesName, ...values ]. */
  let gridEdit = null;
  function chartSheet(obj) {
    const labels = obj.labels || [];
    return [['', ...labels], ...(obj.series || []).map(s => [s.name || '', ...labels.map((_, i) => String(s.values?.[i] ?? ''))])];
  }
  function sheetToChart(obj, rows) {
    const [head = [''], ...rest] = rows;
    obj.labels = head.slice(1).map(v => v.trim());
    obj.series = rest.slice(0, 10).map(r => ({ name: r[0].trim(), values: obj.labels.map((_, i) => { const n = Number(r[i + 1]); return Number.isFinite(n) ? n : 0; }) }));
  }
  function startGridEdit(box) {
    const slide = selection();
    const index = Number(box.dataset.object);
    const obj = slide?.objects?.[index];
    if (!obj || !['table', 'chart'].includes(obj.type) || lockedIndices(slide).has(index) || gridEdit?.box === box) return;
    finishTextEdit();
    finishGridEdit();
    choose(slide, index);
    const rows = obj.type === 'table' ? (obj.rows || []).map(r => r.map(String)) : chartSheet(obj);
    if (!rows.length) rows.push(['']);
    // Table cell formats (merges, fill, alignment) are edited on a copy and saved with the rows.
    let cells = obj.type === 'table' ? structuredClone(obj.cells || {}) : null;
    let sel = null; // { r0, c0, r1, c1 } cell range for table formatting
    const fmtOf = (r, c) => cells?.[`${r},${c}`] || {};
    const covered = () => {
      const out = new Set();
      for (const key of Object.keys(cells || {})) {
        const [r, c] = key.split(',').map(Number);
        const { rowspan = 1, colspan = 1 } = cells[key];
        for (let i = 0; i < rowspan; i++) for (let j = 0; j < colspan; j++) if (i || j) out.add(`${r + i},${c + j}`);
      }
      return out;
    };
    // Inserting or removing rows/columns moves the formats with their cells.
    const shiftCells = (axis, at, delta) => {
      if (!cells) return;
      const next = {};
      for (const [key, f] of Object.entries(cells)) {
        let [r, c] = key.split(',').map(Number);
        const v = axis === 'r' ? r : c;
        if (delta < 0 && v === at) continue;
        if (v >= at + (delta < 0 ? 1 : 0)) { if (axis === 'r') r += delta; else c += delta; }
        next[`${r},${c}`] = f;
      }
      cells = next;
    };
    const panel = document.createElement('div');
    panel.className = `grid-editor grid-editor-${obj.type}`;
    panel.setAttribute('role', 'group');
    panel.setAttribute('aria-label', obj.type === 'table' ? '表格编辑' : '图表数据编辑');
    const table = document.createElement('table');
    const tools = document.createElement('div');
    tools.className = 'grid-tools';
    const render = focus => {
      table.replaceChildren();
      const width = Math.max(...rows.map(r => r.length));
      const hidden = cells ? covered() : new Set();
      rows.forEach((row, r) => {
        const tr = document.createElement('tr');
        for (let c = 0; c < width; c++) {
          if (hidden.has(`${r},${c}`)) continue;
          const td = document.createElement('td');
          if (cells) {
            const f = fmtOf(r, c);
            if (f.rowspan > 1) td.rowSpan = f.rowspan;
            if (f.colspan > 1) td.colSpan = f.colspan;
            if (f.fill) td.style.backgroundColor = f.fill;
            const inSel = sel && r >= Math.min(sel.r0, sel.r1) && r <= Math.max(sel.r0, sel.r1) && c >= Math.min(sel.c0, sel.c1) && c <= Math.max(sel.c0, sel.c1);
            td.classList.toggle('is-cell-selected', !!inSel);
          }
          const input = document.createElement('input');
          input.value = row[c] ?? '';
          input.dataset.r = r; input.dataset.c = c;
          input.setAttribute('aria-label', obj.type === 'chart'
            ? (r === 0 ? (c === 0 ? '左上角（不使用）' : `分类 ${c}`) : c === 0 ? `系列 ${r} 名称` : `系列 ${r} · 分类 ${c} 数值`)
            : `第 ${r + 1} 行第 ${c + 1} 列`);
          if (obj.type === 'chart' && r === 0 && c === 0) input.disabled = true;
          if (obj.type === 'chart' && r > 0 && c > 0) input.inputMode = 'decimal';
          if (cells) {
            const f = fmtOf(r, c);
            if (f.align) input.style.textAlign = f.align;
            if (f.bold) input.style.fontWeight = '700';
            if (f.color) input.style.color = f.color;
          }
          input.addEventListener('input', () => { rows[r][c] = input.value; });
          // Shift+click extends the cell selection; a plain focus starts a new one.
          input.addEventListener('mousedown', e => { if (cells && e.shiftKey && sel) { e.preventDefault(); sel = { ...sel, r1: r, c1: c }; render([r, c]); } });
          input.addEventListener('focus', () => { if (cells && !(sel && sel.r1 === r && sel.c1 === c && (sel.r0 !== r || sel.c0 !== c))) { sel = { r0: r, c0: c, r1: r, c1: c }; table.querySelectorAll('.is-cell-selected').forEach(n => n.classList.remove('is-cell-selected')); td.classList.add('is-cell-selected'); } });
          td.append(input);
          tr.append(td);
        }
        table.append(tr);
      });
      if (focus) table.querySelector(`input[data-r="${focus[0]}"][data-c="${focus[1]}"]`)?.focus();
    };
    const btn = (label, run) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.addEventListener('click', run); tools.append(b); return b; };
    const current = () => { const a = document.activeElement; return a?.dataset?.r != null ? [Number(a.dataset.r), Number(a.dataset.c)] : [rows.length - 1, 0]; };
    btn(obj.type === 'chart' ? '＋系列' : '＋行', () => { const [r] = current(); rows.splice(r + 1, 0, Array(rows[0].length).fill('')); shiftCells('r', r + 1, 1); render([r + 1, 0]); });
    // Charts append categories at the end (the first column holds series names).
    btn(obj.type === 'chart' ? '＋分类' : '＋列', () => { const [, cur] = current(); const c = obj.type === 'chart' ? rows[0].length - 1 : cur; rows.forEach(row => row.splice(c + 1, 0, '')); shiftCells('c', c + 1, 1); render([0, c + 1]); });
    btn(obj.type === 'chart' ? '删系列' : '删行', () => { const [r] = current(); if (rows.length > (obj.type === 'chart' ? 2 : 1) && !(obj.type === 'chart' && r === 0)) { rows.splice(r, 1); shiftCells('r', r, -1); render([Math.max(0, r - 1), 0]); } });
    btn(obj.type === 'chart' ? '删分类' : '删列', () => { const [, c] = current(); if (rows[0].length > (obj.type === 'chart' ? 2 : 1) && !(obj.type === 'chart' && c === 0)) { rows.forEach(row => row.splice(c, 1)); shiftCells('c', c, -1); render([0, Math.max(0, c - 1)]); } });
    if (cells) {
      const range = () => sel ? { r0: Math.min(sel.r0, sel.r1), r1: Math.max(sel.r0, sel.r1), c0: Math.min(sel.c0, sel.c1), c1: Math.max(sel.c0, sel.c1) } : null;
      const eachSel = fn => { const g = range(); if (!g) return; for (let r = g.r0; r <= g.r1; r++) for (let c = g.c0; c <= g.c1; c++) fn(r, c); };
      const setFmt = (r, c, patch) => {
        const key = `${r},${c}`;
        const f = { ...(cells[key] || {}), ...patch };
        for (const k of Object.keys(f)) if (f[k] === '' || f[k] == null || f[k] === false) delete f[k];
        if (Object.keys(f).length) cells[key] = f; else delete cells[key];
      };
      btn('合并单元格', () => {
        const g = range();
        if (!g || (g.r0 === g.r1 && g.c0 === g.c1)) return;
        // Unmerge anything inside first, keep the text of the other cells by joining it into the first.
        eachSel((r, c) => { setFmt(r, c, { rowspan: null, colspan: null }); });
        const texts = [];
        eachSel((r, c) => { if (rows[r]?.[c]) texts.push(rows[r][c]); if (r !== g.r0 || c !== g.c0) rows[r][c] = ''; });
        rows[g.r0][g.c0] = texts.join(' ');
        setFmt(g.r0, g.c0, { rowspan: g.r1 - g.r0 + 1 > 1 ? g.r1 - g.r0 + 1 : null, colspan: g.c1 - g.c0 + 1 > 1 ? g.c1 - g.c0 + 1 : null });
        sel = { r0: g.r0, c0: g.c0, r1: g.r0, c1: g.c0 };
        render([g.r0, g.c0]);
      });
      btn('拆分', () => { eachSel((r, c) => setFmt(r, c, { rowspan: null, colspan: null })); render(); });
      for (const [label, align] of [['居左', 'left'], ['居中', 'center'], ['居右', 'right']]) btn(label, () => { eachSel((r, c) => setFmt(r, c, { align: align === 'left' ? null : align })); render(); });
      btn('加粗', () => { let on = false; eachSel((r, c) => { if (!fmtOf(r, c).bold) on = true; }); eachSel((r, c) => setFmt(r, c, { bold: on || null })); render(); });
      const fill = document.createElement('input');
      Object.assign(fill, { type: 'color', value: '#1d3a52', title: '单元格底色' });
      fill.setAttribute('aria-label', '单元格底色');
      fill.addEventListener('change', () => { eachSel((r, c) => setFmt(r, c, { fill: fill.value })); render(); });
      tools.append(fill);
      btn('清除底色', () => { eachSel((r, c) => setFmt(r, c, { fill: null })); render(); });
      // Borders for the selected cells.
      const border = document.createElement('select');
      border.setAttribute('aria-label', '单元格边框');
      for (const [v, t] of [['', '边框…'], ['all', '四边框'], ['bottom', '下框线'], ['top bottom', '上下框线'], ['left right', '左右框线'], ['none', '无边框'], ['clear', '跟随表格']]) border.append(Object.assign(document.createElement('option'), { value: v, textContent: t }));
      border.addEventListener('change', () => { const v = border.value; border.value = ''; if (!v) return; eachSel((r, c) => setFmt(r, c, { border: v === 'clear' ? null : v })); render(); });
      tools.append(border);
      const borderColor = document.createElement('input');
      Object.assign(borderColor, { type: 'color', value: '#75e6ff', title: '边框颜色' });
      borderColor.setAttribute('aria-label', '单元格边框颜色');
      borderColor.addEventListener('change', () => { eachSel((r, c) => setFmt(r, c, { borderColor: borderColor.value, border: fmtOf(r, c).border || 'all' })); render(); });
      tools.append(borderColor);
      // Width of the selected column and height of the selected row, as relative weights.
      const sizeField = (label, read, write) => {
        const input = document.createElement('input');
        Object.assign(input, { type: 'number', min: 1, max: 1000, step: 1, placeholder: '自动', title: label });
        input.setAttribute('aria-label', label);
        input.style.width = '5em';
        input.addEventListener('focus', () => { input.value = read() ?? ''; });
        input.addEventListener('change', () => { write(input.value === '' ? null : Math.max(1, Math.min(1000, input.valueAsNumber))); render(); });
        tools.append(input);
      };
      sizeField('所选列宽（相对值）', () => { const g = range(); return g && gridEdit?.colWidths?.[g.c0]; }, v => {
        const g = range(); if (!g) return;
        const width = Math.max(...rows.map(r => r.length));
        const list = Array.from({ length: width }, (_, i) => gridEdit.colWidths?.[i] ?? null);
        for (let c = g.c0; c <= g.c1; c++) list[c] = v;
        gridEdit.colWidths = list.some(x => x != null) ? list.map(x => x ?? Math.round(100 / width)) : null;
      });
      sizeField('所选行高（相对值）', () => { const g = range(); return g && gridEdit?.rowHeights?.[g.r0]; }, v => {
        const g = range(); if (!g) return;
        const list = Array.from({ length: rows.length }, (_, i) => gridEdit.rowHeights?.[i] ?? null);
        for (let r = g.r0; r <= g.r1; r++) list[r] = v;
        gridEdit.rowHeights = list.some(x => x != null) ? list.map(x => x ?? 1) : null;
      });
    }
    btn('完成', () => finishGridEdit(true)).className = 'grid-done';
    panel.addEventListener('keydown', event => {
      if (event.isComposing || event.keyCode === 229) return;
      const t = event.target;
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); finishGridEdit(false); return; }
      if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); finishGridEdit(true); return; }
      if (t.dataset?.r == null) return;
      const r = Number(t.dataset.r), c = Number(t.dataset.c);
      if (event.key === 'Enter') { event.preventDefault(); if (r + 1 >= rows.length) rows.push(Array(rows[0].length).fill('')); render([r + 1, c]); }
      event.stopPropagation();
    });
    panel.addEventListener('pointerdown', e => e.stopPropagation());
    // Leaving the editor (not re-rendering inside it) saves it.
    // Leaving the editor saves it. Safari doesn't focus clicked buttons, so a press inside the panel
    // also counts as staying.
    let pressedInside = 0;
    panel.addEventListener('pointerdown', () => { pressedInside = Date.now(); }, { capture: true });
    panel.addEventListener('focusout', event => {
      if (event.relatedTarget && panel.contains(event.relatedTarget)) return;
      setTimeout(() => {
        if (gridEdit?.panel !== panel || panel.contains(document.activeElement) || Date.now() - pressedInside < 400) return;
        if (document.activeElement !== document.body) finishGridEdit(true);
      });
    });
    // Clicking anywhere else on the page closes and saves.
    const outside = event => { if (gridEdit?.panel !== panel) { document.removeEventListener('pointerdown', outside, true); return; } if (!panel.contains(event.target)) { document.removeEventListener('pointerdown', outside, true); finishGridEdit(true); } };
    document.addEventListener('pointerdown', outside, true);
    panel.append(table, tools);
    box.classList.add('is-editing-grid');
    host.querySelector('.is-active .sk-canvas')?.append(panel);
    // Sit over the object, inside the canvas.
    const r = coordinates(box);
    Object.assign(panel.style, { left: `${r.x}%`, top: `${r.y}%`, minWidth: `${r.w}%` });
    gridEdit = { panel, box, slide, index, obj, rows, getCells: () => cells, colWidths: obj.colWidths ? [...obj.colWidths] : null, rowHeights: obj.rowHeights ? [...obj.rowHeights] : null };
    render([obj.type === 'chart' ? 1 : 0, 0]);
  }
  function finishGridEdit(commit = true) {
    if (!gridEdit) return;
    const { panel, box, slide, index, obj, rows, getCells, colWidths, rowHeights } = gridEdit;
    gridEdit = null;
    panel.remove();
    box.classList.remove('is-editing-grid');
    if (!commit || slide.objects[index] !== obj) return;
    const snapshot = () => JSON.stringify(obj.type === 'table' ? [obj.rows, obj.cells ?? null, obj.colWidths ?? null, obj.rowHeights ?? null] : [obj.labels, obj.series]);
    const before = snapshot();
    if (obj.type === 'table') {
      obj.rows = rows.map(r => r.map(v => v.trim()));
      const cells = getCells();
      if (cells && Object.keys(cells).length) obj.cells = cells; else delete obj.cells;
      if (colWidths) obj.colWidths = colWidths; else delete obj.colWidths;
      if (rowHeights) obj.rowHeights = rowHeights; else delete obj.rowHeights;
    } else sheetToChart(obj, rows);
    if (snapshot() !== before) changed();
  }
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

  function panel({ el, fieldRow, textInput, textArea, selectInput, entranceFields, masterFields }) {
    const slide = selection();
    const section = el('div', 'canvas-tools');
    const objects = slide.objects ?? [];
    function button(text, action) {
      const btn = el('button', 'btn-mini', text);
      btn.type = 'button';
      btn.addEventListener('click', action);
      return btn;
    }
    section.append(el('p', 'canvas-help', '拖动移动，拖右下角缩放。Shift 或 Ctrl 单击可多选；拖动任一选中对象可一起移动。'));
    const inserts = el('div', 'canvas-buttons');
    for (const [type, name] of Object.entries(types)) {
      if (!Object.hasOwn(variants, type)) inserts.append(button('＋' + name, () => insertObject(type)));
    }
    for (const [type, names] of Object.entries(variants)) {
      for (const [preset, name] of Object.entries(names || presetNames).slice(0, names ? 99 : 5)) inserts.append(button('＋' + name, () => insertObject(type, preset)));
    }
    section.append(inserts);
    if (slide.type === 'canvas') {
      section.append(masterFields(slide));
      section.append(fieldRow('画布背景色', textInput(slide.fill, '跟随主题', value => { slide.fill = value; refresh(); })));
    }
    const keys = ['', ...objects.map((_, i) => String(i))];
    const locked = lockedIndices(slide);
    const layerName = obj => typeof obj.layerName === 'string' ? obj.layerName.trim() : '';
    const layerTitle = obj => (obj.type === 'shape' && presetNames[obj.preset]) || (obj.type === 'chart' && chartNames[obj.chartType])
      || (obj.type === 'diagram' && diagramNames[obj.layout]) || (obj.type === 'media' && mediaNames[obj.kind]) || types[obj.type] || obj.type;
    const optionLabel = (obj, i) => `${i + 1} · ${layerTitle(obj)}${layerName(obj) ? ' · ' + layerName(obj) : ''}${locked.has(i) ? '（已锁定）' : ''}`;
    const rowLabel = (obj, i) => {
      const label = layerName(obj) || String(obj.text || obj.alt || obj.label || '').trim().replace(/\s+/g, ' ').slice(0, 28);
      return `${layerTitle(obj)}${label ? ' · ' + label : ''}${obj.hidden === true ? ' · 已隐藏' : ''}${locked.has(i) ? ' · 已锁定' : ''}`;
    };
    const names = Object.fromEntries(objects.map((o, i) => [String(i), optionLabel(o, i)]));
    names[''] = '未选择';
    const objectPicker = selectInput(selected < 0 ? '' : String(selected), keys, names, v => {
      choose(slide, v === '' ? -1 : Number(v));
      rebuildPanel(); mark();
    });
    section.append(fieldRow('对象', objectPicker));
    const layers = el('details', 'canvas-layers');
    layers.open = layersOpen;
    layers.addEventListener('toggle', () => { if (layers.isConnected) layersOpen = layers.open; });
    const summary = el('summary');
    layers.append(summary);
    const filters = layerFilters.get(slide) || {};
    const search = el('input', 'sk-input layer-search');
    Object.assign(search, { type: 'search', value: filters.query || '', placeholder: '搜索名称、类型或内容' });
    search.setAttribute('aria-label', '搜索图层');
    const lockFilter = selectInput(filters.lock || '', ['', 'locked', 'unlocked'], {
      '': '全部图层', locked: '已锁定', unlocked: '未锁定',
    }, updateSearch);
    const status = el('p', 'canvas-help');
    status.setAttribute('role', 'status');
    const list = el('div', 'layer-list');
    list.setAttribute('role', 'group');
    list.setAttribute('aria-label', '图层列表（从上到下）');
    const clearSearch = button('清空搜索', () => {
      search.value = '';
      updateSearch();
      search.focus();
    });
    const renderList = () => {
      const query = search.value.trim().toLowerCase();
      const lockMode = lockFilter.value;
      const filtered = !!(query || lockMode);
      list.replaceChildren();
      let shown = 0;
      for (let i = objects.length - 1; i >= 0; i--) {
        const obj = objects[i];
        if (lockMode && (lockMode === 'locked') !== locked.has(i)) continue;
        if (query && ![layerName(obj), layerTitle(obj), obj.type, obj.text, obj.alt, obj.label]
          .some(value => typeof value === 'string' && value.toLowerCase().includes(query))) continue;
        shown++;
        const row = button(rowLabel(obj, i), event => {
          if (textBrush) applyTextBrush(slide, i);
          else {
            choose(slide, i, (event.shiftKey || event.ctrlKey || event.metaKey) && !locked.has(i) && !selectionLocked(slide));
            rebuildPanel();
          }
          const result = host.ownerDocument.querySelector(`[data-layer-index="${i}"]`);
          result?.focus({ preventScroll: true });
          result?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        });
        row.classList.add('layer-row');
        row.dataset.layerIndex = i;
        row.setAttribute('aria-pressed', String(selectedIndices.has(i)));
        const shownState = obj.hidden !== true;
        const eye = button(shownState ? '显示' : '隐藏', () => {
          setHidden(slide, [i], shownState);
          host.ownerDocument.querySelector(`[data-layer-eye="${i}"]`)?.focus({ preventScroll: true });
        });
        eye.classList.add('layer-eye');
        eye.dataset.layerEye = i;
        eye.setAttribute('aria-label', `${shownState ? '隐藏' : '显示'}第 ${i + 1} 层`);
        eye.setAttribute('aria-pressed', String(!shownState));
        eye.disabled = locked.has(i);
        const item = el('div', 'layer-item');
        item.append(row, eye);
        list.append(item);
      }
      summary.textContent = `图层 · ${filtered ? `${shown}/` : ''}${objects.length} 个对象`;
      status.textContent = filtered ? (shown ? `匹配 ${shown} 个图层` : '没有匹配的图层。')
        : objects.length ? '' : '本页还没有可编辑图层。';
      status.hidden = !status.textContent;
      clearSearch.disabled = !search.value;
    };
    function updateSearch() {
      if (search.value || lockFilter.value) layerFilters.set(slide, { query: search.value, lock: lockFilter.value });
      else layerFilters.delete(slide);
      renderList();
    }
    search.addEventListener('input', updateSearch);
    function handleLayerKeys(event) {
      if (event.isComposing || event.keyCode === 229 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      const rows = [...list.querySelectorAll('.layer-row')];
      const fromSearch = event.target === search;
      const index = rows.indexOf(event.target);
      if (!fromSearch && index < 0) return;
      let next;
      if (event.key === 'Escape') {
        if (!fromSearch) next = search;
        else if (search.value) {
          search.value = '';
          updateSearch();
        } else return;
      } else if (!rows.length) return;
      else if (fromSearch && event.key === 'Enter') rows[0].click();
      else if (event.key === 'ArrowDown') next = rows[Math.min(index + 1, rows.length - 1)];
      else if (event.key === 'ArrowUp') next = fromSearch ? rows.at(-1) : rows[index - 1] || search;
      else if (!fromSearch && event.key === 'Home') next = rows[0];
      else if (!fromSearch && event.key === 'End') next = rows.at(-1);
      else return;
      event.preventDefault();
      event.stopPropagation();
      next?.focus();
    }
    search.addEventListener('keydown', handleLayerKeys);
    list.addEventListener('keydown', handleLayerKeys);
    const searchTools = el('div', 'layer-search-tools');
    searchTools.append(search, clearSearch);
    layers.append(searchTools, fieldRow('锁定状态', lockFilter), status, list);
    renderList();
    section.append(layers);
    if (selectedIndices.size) {
      const buttons = el('div', 'canvas-buttons layer-actions');
      const { moves, locked: lockedSelection } = ribbonState();
      for (const [direction, label] of [['up', '上移一层'], ['down', '下移一层'], ['top', '置于顶层'], ['bottom', '置于底层']]) {
        const control = button(label, () => moveLayers(slide, direction));
        control.dataset.layerMove = direction;
        control.disabled = lockedSelection || !moves[direction];
        buttons.append(control);
      }
      section.append(buttons);
    }
    const clipboardActions = el('div', 'canvas-buttons');
    const copy = button('复制对象', () => { if (copySelection()) rebuildPanel(); });
    const paste = button('粘贴对象', pasteSelection);
    const duplicate = button('创建副本', duplicateSelection);
    const obj = objects[selected];
    const isLocked = selectionLocked(slide);
    copy.disabled = duplicate.disabled = !obj || isLocked;
    paste.disabled = !clipboard;
    clipboardActions.append(copy, paste, duplicate);
    if (obj) clipboardActions.append(button(isLocked ? '解锁选中对象' : '锁定选中对象', () => lockSelection(slide, !isLocked)));
    if (obj && !isLocked) {
      const hide = selectedObjects(objects).some(o => o.hidden !== true);
      clipboardActions.append(button(hide ? '隐藏选中对象' : '显示选中对象', toggleHidden));
    }
    section.append(clipboardActions);
    if (isLocked) section.append(el('p', 'canvas-help', '对象已锁定。解锁后可移动、编辑或删除。'));
    if (!obj || isLocked) return section;
    if (selectedIndices.size > 1) {
      const items = selectedObjects(objects);
      const units = new Set(items.map(o => o.group || o)).size;
      const controls = el('div', 'canvas-buttons');
      const note = el('p', 'canvas-help');
      note.setAttribute('role', 'status');
      section.append(el('p', 'canvas-help', `已选 ${items.length} 个对象 · ${units} 个对齐单位`), controls, note);
      const action = (text, run, enabled = true) => {
        const btn = button(text, run);
        btn.disabled = !enabled;
        controls.append(btn);
      };
      action('组合', () => groupObjects(true), units > 1);
      action('取消组合', () => groupObjects(false), items.some(o => o.group));
      for (const [axis, start, center, end, space] of [['x', '左对齐', '水平居中对齐', '右对齐', '横向等距'], ['y', '顶端对齐', '垂直居中对齐', '底端对齐', '纵向等距']]) {
        action(start, () => alignObjects(axis, 'start'), units >= 2);
        action(center, () => alignObjects(axis, 'center'), units >= 2);
        action(end, () => alignObjects(axis, 'end'), units >= 2);
        action(space, () => {
          if (alignObjects(axis, 'space') === false) note.textContent = '空间不足：请拉开最外侧对象后再等距分布。';
        }, units >= 3);
      }
      action('删除选中对象', removeSelection);
      return section;
    }
    const nameInput = el('input', 'sk-input');
    Object.assign(nameInput, { type: 'text', value: layerName(obj), maxLength: 80, placeholder: '留空使用自动名称' });
    const objectIndex = selected;
    nameInput.addEventListener('change', () => {
      if (activeSlide() !== slide || slide.objects[objectIndex] !== obj || lockedIndices(slide).has(objectIndex) || nameInput.value.length > 80) return;
      const name = nameInput.value.trim();
      nameInput.value = name;
      if (name === layerName(obj)) return;
      if (name) obj.layerName = name; else delete obj.layerName;
      objectPicker.options[objectIndex + 1].textContent = optionLabel(obj, objectIndex);
      renderList();
      saveLayerName();
    });
    nameInput.addEventListener('keydown', event => {
      if (event.key === 'Enter' && !event.isComposing && event.keyCode !== 229) {
        event.preventDefault();
        nameInput.blur();
      }
    });
    section.append(fieldRow('图层名称', nameInput), entranceFields(obj, refresh));
    const geometry = el('div', 'canvas-geometry');
    for (const [key, label] of [['x', '左（%）'], ['y', '上（%）'], ['w', '宽（%）'], ['h', '高（%）']]) {
      const input = el('input', 'sk-input');
      const min = ['w', 'h'].includes(key) ? 1 : 0;
      Object.assign(input, { type: 'number', value: obj[key] ?? ({ x: 10, y: 10, w: 30, h: 20 })[key], min, max: 100, step: 'any' });
      input.addEventListener('change', () => {
        if (input.value === '' || !input.validity.valid) return;
        obj[key] = input.valueAsNumber;
        obj.x = clamp(obj.x ?? 10, 0, 100 - (obj.w ?? 30));
        obj.y = clamp(obj.y ?? 10, 0, 100 - (obj.h ?? 20));
        changed();
      });
      geometry.append(fieldRow(label, input));
    }
    section.append(geometry);
    const angle = el('input', 'sk-input');
    Object.assign(angle, { type: 'number', min: -360, max: 360, step: 'any', value: obj.rotation ?? 0 });
    angle.addEventListener('input', () => {
      if (!angle.validity.valid || angle.value === '') return;
      obj.rotation = angle.valueAsNumber;
      refresh();
    });
    const rotation = el('div', 'canvas-buttons');
    function turn(delta) {
      obj.rotation = ((obj.rotation || 0) + delta) % 360;
      changed();
    }
    rotation.append(button('左转 90°', () => turn(-90)), button('右转 90°', () => turn(90)));
    if (obj.type !== 'text') {
      const flipH = button('水平翻转', () => flipSelection('x'));
      const flipV = button('垂直翻转', () => flipSelection('y'));
      flipH.setAttribute('aria-pressed', String(obj.flipX === true));
      flipV.setAttribute('aria-pressed', String(obj.flipY === true));
      rotation.append(flipH, flipV);
    }
    section.append(fieldRow('画布旋转（度）', angle), rotation);
    // Hyperlink / action button: works while presenting, never while editing.
    const scenes = objects.filter(o => o.type === 'scene3d' && o !== obj);
    const sceneMatch = /^scene(?:@([\w-]+))?:(\w+)(?::(\d+))?$/.exec(obj.link || '');
    const linkKind = !obj.link ? '' : /^(next|prev|first|last)$/.test(obj.link) ? obj.link : obj.link.startsWith('slide:') ? 'slide'
      : sceneMatch ? `scene-${sceneMatch[2]}` : 'url';
    const linkNames = { '': '无', next: '下一页', prev: '上一页', first: '第一页', last: '最后一页', slide: '指定页', url: '网址',
      ...(scenes.length ? { 'scene-toggle': '3D · 播放/暂停', 'scene-play': '3D · 播放', 'scene-pause': '3D · 暂停', 'scene-next': '3D · 下一章节',
        'scene-prev': '3D · 上一章节', 'scene-chapter': '3D · 跳到指定章节', 'scene-reset': '3D · 重新开始' } : {}) };
    const sceneScope = () => scenes.length > 1 ? `@${objectId(slide, scenes.find(s => s.id === sceneMatch?.[1]) || scenes[0])}` : '';
    section.append(fieldRow('点击动作', selectInput(linkNames[linkKind] ? linkKind : '', Object.keys(linkNames), linkNames, v => {
      if (!v) delete obj.link;
      else if (v.startsWith('scene-')) obj.link = `scene${sceneScope()}:${v.slice(6)}${v === 'scene-chapter' ? ':1' : ''}`;
      else obj.link = v === 'slide' ? 'slide:1' : v === 'url' ? 'https://' : v;
      changed();
    })));
    if (sceneMatch?.[2] === 'chapter') {
      const n = el('input', 'sk-input');
      Object.assign(n, { type: 'number', min: 1, max: 999, step: 1, value: Number(sceneMatch[3]) || 1 });
      n.addEventListener('change', () => { if (n.validity.valid && n.value) { obj.link = obj.link.replace(/:\d+$/, `:${n.valueAsNumber}`); refresh(); } });
      section.append(fieldRow('章节序号', n));
    }
    if (sceneMatch && obj.type === 'text' && sceneMatch[2] === 'toggle') {
      section.append(fieldRow('按钮文字（播放中|暂停时）', textInput(obj.toggleLabels, '暂停|播放', v => { if (v.includes('|')) obj.toggleLabels = v; else delete obj.toggleLabels; refresh(); })));
    }
    if (scenes.length && obj.type !== 'scene3d') section.append(sceneFollowFields(obj, slide, scenes, { el, fieldRow, textInput, selectInput }));
    if (linkKind === 'slide') {
      const page = el('input', 'sk-input');
      Object.assign(page, { type: 'number', min: 1, max: 9999, step: 1, value: Number(obj.link.slice(6)) || 1 });
      page.addEventListener('change', () => { if (page.validity.valid && page.value) { obj.link = `slide:${page.valueAsNumber}`; refresh(); } });
      section.append(fieldRow('跳转到第几页', page));
    }
    if (linkKind === 'url') {
      section.append(fieldRow('链接地址', textInput(obj.link, 'https://example.com', v => { obj.link = v.trim(); refresh(); })));
    }
    if (obj.type === 'text') {
      section.append(fieldRow('文字', textArea(obj.text, '', v => { obj.text = v; refresh(); })));
      section.append(fieldRow('文字颜色', textInput(obj.color, '跟随主题', v => { obj.color = v; refresh(); })));
      const font = el('input', 'sk-input');
      Object.assign(font, { type: 'number', value: obj.fontSize ?? 36, min: 8, max: 180 });
      font.addEventListener('input', () => { if (font.validity.valid && font.value) { obj.fontSize = font.valueAsNumber; refresh(); } });
      section.append(fieldRow('字号（设计像素）', font));
      const effectNames = { '': '无', shadow: '阴影', glow: '发光', outline: '描边', reflection: '倒影', neon: '霓虹（发光 + 描边）' };
      const effectOf = fx => !fx ? '' : fx.glow && fx.outline ? 'neon' : fx.shadow ? 'shadow' : fx.glow ? 'glow' : fx.outline ? 'outline' : fx.reflection ? 'reflection' : '';
      const effectPresets = { shadow: { shadow: { x: 3, y: 4, blur: 8, color: '#000000', alpha: .55 } }, glow: { glow: { size: 12, color: '#75e6ff', alpha: .8 } },
        outline: { outline: { width: 1.5, color: '#000000' } }, reflection: { reflection: true }, neon: { glow: { size: 14, color: '#ff4fa3', alpha: .9 }, outline: { width: 1, color: '#ffffff' } } };
      section.append(fieldRow('艺术字效果', selectInput(effectOf(obj.textEffects), Object.keys(effectNames), effectNames, v => { if (v) obj.textEffects = structuredClone(effectPresets[v]); else delete obj.textEffects; changed(); })));
      section.append(fieldRow('分栏', selectInput(String(obj.columns || 1), ['1', '2', '3', '4'], { 1: '不分栏', 2: '两栏', 3: '三栏', 4: '四栏' }, v => { if (v === '1') delete obj.columns; else obj.columns = Number(v); changed(); })));
      section.append(fieldRow('文字过多时自动缩小', selectInput(obj.autofit === true ? 'yes' : 'no', ['no', 'yes'], { no: '否', yes: '是' }, v => { if (v === 'yes') obj.autofit = true; else delete obj.autofit; changed(); })));
      section.append(fieldRow('文字对齐', selectInput(obj.align || 'left', ['left', 'center', 'right'], { left: '左', center: '居中', right: '右' }, v => { obj.align = v; refresh(); })));
    } else if (obj.type === 'image') {
      section.append(fieldRow('图片地址', textInput(obj.src, 'HTTPS 地址、相对路径或图片 data URL', v => { obj.src = v; refresh(); })));
      section.append(fieldRow('替代文字', textInput(obj.alt, '', v => { obj.alt = v; refresh(); })));
      const upload = el('input', 'sk-input');
      upload.type = 'file';
      upload.accept = 'image/png,image/jpeg,image/gif,image/webp,image/avif';
      const message = el('p', 'canvas-help');
      message.setAttribute('role', 'status');
      upload.addEventListener('change', () => {
        const file = upload.files[0];
        if (!file) return;
        if (!upload.accept.split(',').includes(file.type) || file.size > 5 * 1024 * 1024) {
          message.textContent = '请选择不超过 5 MB 的 PNG、JPEG、GIF、WebP 或 AVIF 图片。';
          return;
        }
        const reader = new FileReader();
        reader.onload = () => {
          if (!upload.isConnected || slide !== activeSlide() || objects[selected] !== obj) return;
          obj.src = reader.result;
          if (!obj.alt) obj.alt = file.name;
          changed();
        };
        reader.onerror = () => { message.textContent = '无法读取该图片。'; };
        reader.readAsDataURL(file);
      });
      section.append(fieldRow('嵌入本地图片', upload), message);
    } else if (obj.type === 'line') {
      lineFields(obj, slide, { el, fieldRow, selectInput, textInput, button, section });
    } else if (obj.type === 'table') {
      const rows = Array.isArray(obj.rows) ? obj.rows : [];
      section.append(el('p', 'canvas-help', '每行一行表格，单元格用 | 或 Tab 分隔；第一行作表头。'));
      section.append(fieldRow('表格内容', textArea(rows.map(r => r.join(' | ')).join('\n'), '', v => {
        obj.rows = v.split(/\r\n?|\n/).filter(line => line.trim()).map(line => line.split(/\t|\|/).map(cell => cell.trim()));
        refresh();
      }, 6)));
      section.append(fieldRow('首行表头', selectInput(obj.header === false ? 'no' : 'yes', ['yes', 'no'], { yes: '是', no: '否' }, v => {
        if (v === 'no') obj.header = false; else delete obj.header; refresh();
      })));
      section.append(numberField('字号', obj, 'fontSize', 22, 8, 80, fieldRow, el));
    } else if (obj.type === 'chart') {
      section.append(fieldRow('图表类型', selectInput(obj.chartType || 'bar', Object.keys(chartNames), chartNames, v => { obj.chartType = v; changed(); })));
      section.append(fieldRow('分类（逗号分隔）', textInput((obj.labels || []).join(', '), '一月, 二月', v => {
        obj.labels = v.split(/[,，]/).map(s => s.trim()).filter(Boolean); refresh();
      })));
      section.append(el('p', 'canvas-help', '每行一个系列：名称: 数值, 数值, …（最多 10 个系列；第 6 个起用斜线纹理区分）'));
      section.append(fieldRow('数据系列', textArea((obj.series || []).map(s => `${s.name}: ${(s.values || []).join(', ')}${s.sizes ? ' | ' + s.sizes.join(', ') : ''}`).join('\n'), '', v => {
        obj.series = v.split(/\r\n?|\n/).filter(line => line.trim()).slice(0, 10).map(line => {
          const [name, rest = ''] = line.includes(':') || line.includes('：') ? line.split(/[:：]/, 2) : ['', line];
          const [values, sizes] = rest.split('|');
          const nums = t => t.split(/[,，\s]+/).filter(Boolean).map(Number).map(n => Number.isFinite(n) ? n : 0);
          return { name: name.trim(), values: nums(values), ...(sizes != null ? { sizes: nums(sizes) } : {}) };
        });
        refresh();
      }, 4)));
      section.append(fieldRow('图表标题（读屏）', textInput(obj.title, '', v => { obj.title = v; refresh(); })));
      if (!['pie', 'doughnut', 'radar'].includes(obj.chartType)) {
        section.append(fieldRow('横轴标题', textInput(obj.xTitle, '', v => { if (v.trim()) obj.xTitle = v; else delete obj.xTitle; refresh(); })));
        section.append(fieldRow('纵轴标题', textInput(obj.yTitle, '', v => { if (v.trim()) obj.yTitle = v; else delete obj.yTitle; refresh(); })));
      }
      const labelModes = ['pie', 'doughnut'].includes(obj.chartType) ? { '': '百分比', value: '数值', off: '不显示' } : { '': '不显示', value: '显示数值' };
      section.append(fieldRow('数据标签', selectInput(obj.dataLabels === true ? 'value' : obj.dataLabels === false ? 'off' : '', Object.keys(labelModes), labelModes, v => {
        if (v === 'value') obj.dataLabels = true; else if (v === 'off') obj.dataLabels = false; else delete obj.dataLabels; changed();
      })));
      if (obj.chartType === 'bubble') section.append(el('p', 'canvas-help', '气泡大小：在每个系列后写「| 大小, 大小, …」，如「销量: 3, 5 | 10, 40」。'));
      section.append(numberField('字号', obj, 'fontSize', 20, 8, 80, fieldRow, el));
    } else if (obj.type === 'diagram') {
      section.append(fieldRow('图示类型', selectInput(obj.layout || 'process', Object.keys(diagramNames), diagramNames, v => { obj.layout = v; changed(); })));
      section.append(el('p', 'canvas-help', obj.layout === 'hierarchy' ? '每行一个节点，行首每两个空格缩进一级。' : '每行一个步骤。'));
      section.append(fieldRow('图示内容', textArea(obj.text, '', v => { obj.text = v; refresh(); }, 6)));
      section.append(fieldRow('节点填充色', textInput(obj.fill, '跟随主题', v => { obj.fill = v; refresh(); })));
      section.append(el('p', 'canvas-help', '选中图示后，可直接拖动其中的单个节点。'));
      const k = selectedNode?.obj === obj ? selectedNode.i : -1;
      if (k >= 0) {
        const color = el('input', 'sk-input');
        Object.assign(color, { type: 'color', value: /^#[0-9a-f]{6}$/i.test(obj.nodeColors?.[k] || '') ? obj.nodeColors[k] : '#1b3a4f' });
        color.addEventListener('change', () => { (obj.nodeColors ||= [])[k] = color.value; changed(); });
        section.append(fieldRow(`节点 ${k + 1} 颜色`, color));
        const ops = el('div', 'canvas-buttons');
        ops.append(
          button(`节点 ${k + 1} 复位位置`, () => { if (obj.nodeOffsets) { obj.nodeOffsets[k] = null; if (obj.nodeOffsets.every(v => !v)) delete obj.nodeOffsets; } changed(); }),
          button(`节点 ${k + 1} 恢复颜色`, () => { if (obj.nodeColors) { obj.nodeColors[k] = null; if (obj.nodeColors.every(v => !v)) delete obj.nodeColors; } changed(); }),
        );
        section.append(ops);
      }
      if (obj.nodeOffsets) section.append(button('复位全部节点位置', () => { delete obj.nodeOffsets; changed(); }));
      section.append(numberField('字号', obj, 'fontSize', 24, 8, 80, fieldRow, el));
    } else if (obj.type === 'media') {
      section.append(fieldRow('类型', selectInput(obj.kind || 'video', Object.keys(mediaNames), mediaNames, v => { obj.kind = v; changed(); })));
      section.append(fieldRow('媒体地址', textInput(obj.src, 'HTTPS 地址、相对路径或 data URL', v => { obj.src = v; refresh(); })));
      const upload = el('input', 'sk-input');
      upload.type = 'file';
      upload.accept = obj.kind === 'audio' ? 'audio/*' : 'video/*';
      const message = el('p', 'canvas-help');
      message.setAttribute('role', 'status');
      upload.addEventListener('change', () => {
        const file = upload.files[0];
        if (!file) return;
        if (!/^(audio|video)\//.test(file.type) || file.size > 200 * 1024 * 1024) {
          message.textContent = '请选择不超过 200 MB 的音频或视频文件。';
          return;
        }
        const reader = new FileReader();
        if (file.size > 30 * 1024 * 1024) message.textContent = `文件约 ${Math.round(file.size / 1048576)} MB，嵌入后导出的 HTML 会相应变大。`;
        reader.onload = () => {
          if (!upload.isConnected || slide !== activeSlide() || objects[selected] !== obj) return;
          obj.src = reader.result;
          obj.kind = file.type.startsWith('audio/') ? 'audio' : 'video';
          changed();
        };
        reader.onerror = () => { message.textContent = '无法读取该文件。'; };
        reader.readAsDataURL(file);
      });
      section.append(fieldRow('嵌入本地文件', upload), message);
      section.append(fieldRow('循环播放', selectInput(obj.loop === true ? 'yes' : 'no', ['no', 'yes'], { no: '否', yes: '是' }, v => {
        if (v === 'yes') obj.loop = true; else delete obj.loop; refresh();
      })));
      section.append(fieldRow('播放控件', selectInput(obj.controls === false ? 'no' : 'yes', ['yes', 'no'], { yes: '显示', no: '隐藏' }, v => {
        if (v === 'no') obj.controls = false; else delete obj.controls; refresh();
      })));
    } else if (obj.type === 'scene3d') {
      section.append(sceneEditor.panel(obj, slide, { el, fieldRow, textInput, textArea, selectInput, button }));
    } else {
      section.append(fieldRow('填充色', textInput(obj.fill, '如 #4f73e8', v => { obj.fill = v; refresh(); })));
    }
    const actions = el('div', 'canvas-buttons');
    actions.append(
      button('水平居中', () => { obj.x = (100 - (obj.w ?? 30)) / 2; changed(); }),
      button('垂直居中', () => { obj.y = (100 - (obj.h ?? 20)) / 2; changed(); }),
      button('删除对象', removeSelection),
    );
    section.append(actions);
    return section;
  }
  function numberField(label, obj, key, fallback, min, max, fieldRow, el) {
    const input = el('input', 'sk-input');
    Object.assign(input, { type: 'number', value: obj[key] ?? fallback, min, max, step: 'any' });
    input.addEventListener('change', () => { if (input.value && input.validity.valid) { obj[key] = input.valueAsNumber; refresh(); } });
    return fieldRow(label, input);
  }
  function objectId(slide, obj) {
    if (typeof obj.id === 'string' && obj.id) return obj.id;
    const used = new Set((slide.objects || []).map(o => o.id));
    let n = 1;
    while (used.has(`obj-${n}`)) n++;
    return (obj.id = `obj-${n}`);
  }
  /* Page objects following a 3D scene: show the chapter name, or appear only in some chapters. */
  function sceneFollowFields(obj, slide, scenes, { el, fieldRow, textInput, selectInput }) {
    const box = el('details', 'canvas-masters scene-follow');
    box.open = !!(obj.sceneText || obj.sceneChapters || obj.sceneTarget);
    box.append(el('summary', null, '跟随 3D 场景'));
    if (scenes.length > 1) {
      const names = { '': '本页第一个 3D 场景', ...Object.fromEntries(scenes.map((s, i) => [s.id || `__${i}`, `${objects3dLabel(s, i)}`])) };
      box.append(fieldRow('对应场景', selectInput(obj.sceneTarget || '', Object.keys(names), names, v => {
        if (v.startsWith('__')) obj.sceneTarget = objectId(slide, scenes[Number(v.slice(2))]);
        else if (v) obj.sceneTarget = v; else delete obj.sceneTarget;
        changed();
      })));
    }
    const target = scenes.find(s => s.id === obj.sceneTarget) || scenes[0];
    const chapters = Array.isArray(target.chapters) ? target.chapters : [];
    if (obj.type === 'text') {
      box.append(fieldRow('显示章节名', textInput(obj.sceneText, '如：当前：{scene}（{n}）', v => { if (v.trim()) obj.sceneText = v; else delete obj.sceneText; refresh(); })));
      box.append(el('p', 'canvas-help', '{scene} 替换为当前章节名，{n} 替换为章节序号；放映时随 3D 动画实时更新。'));
    }
    if (!chapters.length) {
      box.append(el('p', 'canvas-help', '该 3D 场景还没有章节。在 3D 场景的「章节」里添加后，可让本对象只在某些章节出现或高亮。'));
      return box;
    }
    const picks = el('div', 'canvas-buttons');
    const current = new Set(obj.sceneChapters || []);
    chapters.forEach((c, i) => {
      const label = el('label', 'ribbon-check');
      const check = el('input');
      check.type = 'checkbox';
      check.checked = current.has(i + 1);
      check.addEventListener('change', () => {
        if (check.checked) current.add(i + 1); else current.delete(i + 1);
        if (current.size) obj.sceneChapters = [...current].sort((a, b) => a - b); else { delete obj.sceneChapters; delete obj.sceneMode; }
        changed();
      });
      label.append(check, `${i + 1}. ${c.name || '未命名'}`);
      picks.append(label);
    });
    box.append(el('p', 'field-label', '在这些章节显示'), picks);
    if (obj.sceneChapters) {
      box.append(fieldRow('其他章节', selectInput(obj.sceneMode === 'dim' ? 'dim' : 'hide', ['hide', 'dim'], { hide: '隐藏', dim: '变暗（当前章节高亮）' }, v => {
        if (v === 'dim') obj.sceneMode = 'dim'; else delete obj.sceneMode; refresh();
      })));
    }
    return box;
  }
  const objects3dLabel = (s, i) => `3D 场景 ${i + 1}${s.layerName ? ' · ' + s.layerName : ''}`;
  const connectable = o => o && o.type !== 'line' && o.hidden !== true;
  function lineFields(obj, slide, { el, fieldRow, selectInput, button, section }) {
    section.append(fieldRow('线型', selectInput(obj.lineShape === 'elbow' ? 'elbow' : 'straight', ['straight', 'elbow'], { straight: '直线', elbow: '肘形' }, v => {
      if (v === 'elbow') obj.lineShape = 'elbow'; else delete obj.lineShape; changed();
    })));
    const dirs = { h: '水平', v: '垂直', down: '左上→右下', up: '左下→右上' };
    section.append(fieldRow('方向（未连接时）', selectInput(obj.direction || 'down', Object.keys(dirs), dirs, v => { obj.direction = v; changed(); })));
    const ends = { none: '无', end: '终点', start: '起点', both: '两端' };
    const endValue = obj.arrowStart === true ? (obj.arrowEnd === true ? 'both' : 'start') : obj.arrowEnd === true ? 'end' : 'none';
    section.append(fieldRow('箭头', selectInput(endValue, Object.keys(ends), ends, v => {
      if (v === 'start' || v === 'both') obj.arrowStart = true; else delete obj.arrowStart;
      if (v === 'end' || v === 'both') obj.arrowEnd = true; else delete obj.arrowEnd;
      changed();
    })));
    const styles = { '': '实线', dashed: '虚线', dotted: '点线' };
    section.append(fieldRow('线条样式', selectInput(obj.strokeStyle || '', Object.keys(styles), styles, v => {
      if (v) obj.strokeStyle = v; else delete obj.strokeStyle; changed();
    })));
    section.append(numberField('线条粗细', obj, 'strokeWidth', 4, 1, 40, fieldRow, el));
    const color = el('input', 'sk-input');
    Object.assign(color, { type: 'color', value: /^#[0-9a-f]{6}$/i.test(obj.strokeColor || '') ? obj.strokeColor : '#75e6ff' });
    color.addEventListener('change', () => { obj.strokeColor = color.value; changed(); });
    section.append(fieldRow('线条颜色', color));
    const others = (slide.objects || []).filter(o => o !== obj && connectable(o));
    const keys = ['', ...others.map((_, i) => String(i))];
    const names = { '': '不连接', ...Object.fromEntries(others.map((o, i) => [String(i),
      `${(slide.objects.indexOf(o)) + 1} · ${o.layerName || types[o.type] || o.type}${o.text ? ' · ' + String(o.text).slice(0, 12) : ''}`])) };
    for (const [key, label] of [['fromId', '起点连接到'], ['toId', '终点连接到']]) {
      const current = others.findIndex(o => o.id && o.id === obj[key]);
      section.append(fieldRow(label, selectInput(current < 0 ? '' : String(current), keys, names, v => {
        if (v === '') delete obj[key]; else obj[key] = objectId(slide, others[Number(v)]);
        changed();
      })));
    }
    if (obj.fromId || obj.toId) section.append(el('p', 'canvas-help', '连接线会跟随所连对象移动。'));
  }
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
  return { paragraphState, paragraphAlign, finishGridEdit, selectedPart: () => selectedPart, resetParts, selectPart, selectionFormat, setRibbonRefresh: fn => { rebuildRibbon = fn; }, editingText: () => !!textEdit, mark, panel, removeSelection, getSelection, restoreSelection, toggleCrop, isCropping, resetImageAdjustments, gradientState, setGradient, setView, viewState, nudge, finishTextEdit, lockedIndices,
    toggleTextBrush, clearTextBrush, textBrushMode: () => textBrush?.mode, textBrushChars: () => !!textBrush?.chars, applyTextStyle, clearTextFormatting,
    insertObject, ribbonState, selectedText, formatText, openLayers, toggleLock, toggleHidden, flipSelection, matchSize, shapeState, setShapeField, imageState, setImageField, previewOpacity, setOpacity, selectionOpacity, selectedIndexList: () => { selection(); return [...selectedIndices]; }, groupObjects, alignObjects, moveSelectedLayers: direction => { const slide = selection(); if (slide) moveLayers(slide, direction); },
    isSelected: (slide, index) => selectedSlide === slide && selectedIndices.size === 1 && selected === index };
};
