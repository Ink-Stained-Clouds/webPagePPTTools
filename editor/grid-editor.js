/* In-place grid editing for tables and chart data (split out of canvas.js). */
window.createGridEditor = function ({ host, selection, lockedIndices, choose, finishTextEdit, coordinates, changed }) {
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
  return { startGridEdit, finishGridEdit, active: () => gridEdit };
};
