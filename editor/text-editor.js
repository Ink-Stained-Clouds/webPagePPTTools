/* On-canvas rich text editing (split out of canvas.js): the contenteditable that opens over a
   text box, character and paragraph formatting inside it, and committing the result. */
window.createTextEditor = function (ctx) {
  const { host, rebuildPanel, saveText, types, choose, lockedIndices, selection, finishGridEdit, applyCharBrush, formatText } = ctx;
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
    const grid = ctx.gridEditor.active(); if (grid && !grid.finishing) { grid.finishing = true; finishGridEdit(commit); }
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
    if ((ctx.textBrush() && !ctx.textBrush().chars) || obj?.type !== 'text' || lockedIndices(slide).has(index) || box.classList.contains('sk-entrance-pending') || textEdit?.box === box) return;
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
      if (event?.type === 'mouseup' && ctx.textBrush()?.chars && r.start !== r.end && applyCharBrush()) return;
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
  /* What the ribbon should show for the ctx.selected() characters. */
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
  return {
    editParas, renderEditorRuns, readEditorRuns, editorText, restoreEditorSelection, finishTextEdit, startTextEdit, formatSelection, formatParagraphs, selectionFormat,
    get textEdit() { return textEdit; }, set textEdit(v) { textEdit = v; },
    get rebuildRibbon() { return rebuildRibbon; }, set rebuildRibbon(v) { rebuildRibbon = v; },
  };
};
