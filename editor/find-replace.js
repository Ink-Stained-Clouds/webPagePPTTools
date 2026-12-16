/* Find and replace across every slide (split out of editor.js). */
window.createFindReplace = function ({ $, state, selectSlide, canvasEditor, buildPanel, refreshAll, renderSorter, toggleSorter }) {
  const findBar = $('#findBar');
  let findCursor = { slide: 0, path: -1 };
  // Visit every user-visible string in a slide, with a setter for replacing it.
  function textSlots(spec) {
    const slots = [];
    const visit = (owner, key, label) => {
      if (typeof owner?.[key] === 'string' && owner[key]) slots.push({ get: () => owner[key], set: v => { owner[key] = v; }, label });
    };
    for (const key of ['cn', 'en', 'ghost', 'tagline', 'kicker', 'title', 'subtitle', 'source', 'notes']) visit(spec, key, key);
    if (spec.grad) for (const key of ['before', 'text', 'after']) visit(spec.grad, key, 'title');
    for (const list of [spec.items, spec.paragraphs]) (list || []).forEach(item => {
      for (const key of ['title', 'text', 'ico', 'no', 'claim', 'line', 'for', 'cap']) visit(item, key, key);
      if (item?.detail) for (const key of ['label', 'title', 'more', 'note']) visit(item.detail, key, 'detail');
    });
    for (const side of ['pro', 'con']) if (spec[side]) { visit(spec[side], 'tag', side); visit(spec[side], 'text', side); }
    (spec.meta || []).forEach((_, i) => visit(spec.meta, i, 'meta'));
    (spec.columns || []).forEach((_, i) => visit(spec.columns, i, 'columns'));
    (spec.rows || []).forEach(row => (Array.isArray(row) ? row : []).forEach((_, i) => visit(row, i, 'rows')));
    (spec.objects || []).forEach((obj, index) => {
      for (const key of ['text', 'alt', 'title', 'layerName']) if (typeof obj?.[key] === 'string' && obj[key]) {
        slots.push({ get: () => obj[key], set: v => { obj[key] = v; }, object: index });
      }
      (obj?.rows || []).forEach(row => (Array.isArray(row) ? row : []).forEach((_, i) => {
        if (typeof row[i] === 'string') slots.push({ get: () => row[i], set: v => { row[i] = v; }, object: index });
      }));
      (obj?.labels || []).forEach((_, i) => { if (typeof obj.labels[i] === 'string') slots.push({ get: () => obj.labels[i], set: v => { obj.labels[i] = v; }, object: index }); });
      (obj?.series || []).forEach(s => { if (typeof s?.name === 'string') slots.push({ get: () => s.name, set: v => { s.name = v; }, object: index }); });
    });
    return slots;
  }
  function findPattern() {
    const text = $('#findText').value;
    if (!text) return null;
    return new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $('#findCase').checked ? 'g' : 'gi');
  }
  function countMatches(pattern) {
    return state.config.slides.reduce((sum, spec) => sum + textSlots(spec).reduce((n, s) => n + (s.get().match(pattern)?.length || 0), 0), 0);
  }
  function findNext() {
    const pattern = findPattern();
    const status = $('#findStatus');
    if (!pattern) { status.textContent = ''; return null; }
    const total = state.config.slides.length;
    const start = findCursor.slide === state.selected ? findCursor : { slide: state.selected, path: -1 };
    for (let step = 0; step <= total; step++) {
      const page = (start.slide + step) % total;
      const slots = textSlots(state.config.slides[page]);
      const from = step === 0 ? start.path + 1 : 0;
      for (let k = from; k < slots.length; k++) {
        pattern.lastIndex = 0;
        if (!pattern.test(slots[k].get())) continue;
        findCursor = { slide: page, path: k };
        if (page !== state.selected) selectSlide(page);
        if (slots[k].object != null) { canvasEditor.restoreSelection({ indices: [slots[k].object], primary: slots[k].object }); buildPanel(); }
        status.textContent = `第 ${page + 1} 页 · 共 ${countMatches(pattern)} 处`;
        return { page, slot: slots[k] };
      }
    }
    findCursor = { slide: 0, path: -1 };
    status.textContent = '未找到';
    return null;
  }
  findBar.addEventListener('submit', e => { e.preventDefault(); findNext(); });
  $('#findText').addEventListener('input', () => { findCursor = { slide: state.selected, path: -1 }; const p = findPattern(); $('#findStatus').textContent = p ? `共 ${countMatches(p)} 处` : ''; });
  $('#replaceOne').addEventListener('click', () => {
    const pattern = findPattern();
    if (!pattern) return;
    const slot = textSlots(state.config.slides[findCursor.slide] || {})[findCursor.path];
    pattern.lastIndex = 0;
    if (findCursor.slide === state.selected && slot && pattern.test(slot.get())) {
      const once = new RegExp(pattern.source, pattern.flags.replace('g', ''));
      slot.set(slot.get().replace(once, () => $('#replaceText').value));
      refreshAll();
      buildPanel();
    }
    findNext();
  });
  $('#replaceAll').addEventListener('click', () => {
    const pattern = findPattern();
    if (!pattern) return;
    let count = 0;
    for (const spec of state.config.slides) for (const slot of textSlots(spec)) {
      const value = slot.get();
      const next = value.replace(pattern, () => { count++; return $('#replaceText').value; });
      if (next !== value) slot.set(next);
    }
    if (count) { refreshAll(); buildPanel(); renderSorter(); }
    $('#findStatus').textContent = count ? `已替换 ${count} 处` : '未找到';
  });
  function openFind(replace) {
    findBar.hidden = false;
    const target = replace && $('#findText').value ? $('#replaceText') : $('#findText');
    target.focus();
    target.select();
  }
  $('#findClose').addEventListener('click', () => { findBar.hidden = true; });
  findBar.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); findBar.hidden = true; } });
  $('#ribbonFind').addEventListener('click', () => openFind(false));
  document.addEventListener('keydown', e => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const key = e.key.toLowerCase();
    if (!e.shiftKey && (key === 'f' || key === 'h')) { e.preventDefault(); openFind(key === 'h'); }
    if (e.shiftKey && key === 's') { e.preventDefault(); toggleSorter(); }
  });
  return { openFind };
};
