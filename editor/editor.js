/* ============================================================
   SlideKit · 可视化编辑器
   左：幻灯片缩略图（新建/复制/删除/拖拽排序）
   中：实时预览（SlideKit 嵌入模式）
   右：属性面板（版式选择 + 各字段表单，即改即见）
   顶：放映 / 导出 HTML / 导出 JSON / 导入 JSON
   ============================================================ */
(function () {
  'use strict';

  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const el = (t, c, t2) => { const n = document.createElement(t); if (c) n.className = c; if (t2 != null) n.textContent = t2; return n; };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  /* ---------------- 状态 ---------------- */
  const state = {
    config: {
      brand: '未命名演示',
      theme: 'dark',
      transition: 'fade',
      slides: [],
    },
    selected: 0,
    selectedField: null, // 'pro' | 'con' | items index…
  };

  /* ---------------- 版式元数据（生成表单用） ---------------- */
  const LAYOUT_META = {
    cover:    { name: '封面',   icon: '▭',  desc: '标题页' },
    section:  { name: '章节',   icon: '≡',  desc: '过渡页' },
    cards:    { name: '卡片',   icon: '▤',  desc: '多卡片要点' },
    split:    { name: '对比',   icon: '⇆',  desc: '正反对比' },
    angles:   { name: '立意',   icon: '▥',  desc: '三栏观点' },
    steps:    { name: '步骤',   icon: '↓',  desc: '流程步骤' },
    quote:    { name: '引文',   icon: '❝',  desc: '引文/段落' },
    gallery:  { name: '图库',   icon: '▦',  desc: '图片/视频' },
    table:    { name: '表格',   icon: '▦',  desc: '数据表' },
    thankyou: { name: '谢幕',   icon: '✓',  desc: '结束页' },
    canvas:   { name: '自由画布', icon: '◇', desc: '自由摆放对象' },
    custom:   { name: '自定义', icon: '</>', desc: 'HTML 片段' },
  };

  const TRANSITIONS = ['fade', 'rise', 'slideLeft', 'slideRight', 'zoom', 'flip', 'wipe', 'none'];
  const TRANS_NAMES = { fade: '淡入', rise: '升起', slideLeft: '左滑入', slideRight: '右滑入', zoom: '缩放', flip: '翻转', wipe: '擦除', none: '无' };
  const ANIM_NAMES = { '': '跟随版式', up: '入场 · 上浮', fade: '入场 · 淡入', left: '入场 · 右进', right: '入场 · 左进', zoom: '入场 · 缩放', appear: '入场 · 出现', fromTop: '入场 · 从上进入', wipeIn: '入场 · 擦入', pulse: '强调 · 脉冲', spin: '强调 · 旋转', shake: '强调 · 摇动', fadeOut: '退出 · 淡出', flyOut: '退出 · 飞出', zoomOut: '退出 · 缩小', wipeOut: '退出 · 擦除', path: '路径 · 直线移动', none: '无' };
  const ANIMS = Object.keys(ANIM_NAMES);

  const TYPE_FIELDS = {
    cover:    ['cn', 'en', 'ghost', 'tagline', 'meta[]'],
    section:  ['kicker', 'title/grad', 'subtitle'],
    cards:    ['kicker', 'title/grad', 'items[]'],
    split:    ['kicker', 'title/grad', 'pro', 'con'],
    angles:   ['kicker', 'title/grad', 'items[]'],
    steps:    ['kicker', 'title/grad', 'items[]'],
    quote:    ['kicker', 'title/grad', 'paragraphs[]'],
    gallery:  ['kicker', 'title/grad', 'items[]'],
    table:    ['kicker', 'title/grad', 'columns[]', 'rows[]'],
    thankyou: ['cn', 'en', 'ghost', 'tagline'],
    custom:   ['kicker', 'title/grad', 'html'],
  };

  /* ---------------- 初始化预览引擎 ---------------- */
  const deck = SlideKit.create($('#skEditorPreview'), {
    embedded: true,
    background: 'none',
    brand: state.config.brand,
    onSlideChange(i) {
      if (!editorSyncing && i !== state.selected) selectSlide(i, true);
    },
  });

  let editorSyncing = false;
  let sorterReady = false;

  /* ---------------- 工具 ---------------- */
  function deepClone(o) { return JSON.parse(JSON.stringify(o)); }
  function slugTitle(s) {
    if (!s) return '';
    return String(s).replace(/<[^>]*>/g, '').slice(0, 14);
  }
  function download(name, text, mime) {
    const blob = new Blob([text], { type: mime || 'text/plain' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  /* ---------------- 缩略图栏 ---------------- */
  const thumbsEl = $('#thumbs');

  function renderThumbs() {
    editorSyncing = true;
    thumbsEl.replaceChildren();
    state.config.slides.forEach((spec, i) => {
      if (typeof spec.section === 'string' && spec.section.trim()) thumbsEl.append(el('div', 'thumb-section', spec.section.trim()));
      const item = el('div', 'thumb-item' + (i === state.selected ? ' active' : ''));
      item.draggable = true;
      item.dataset.index = i;

      const head = el('div', 'thumb-head');
      head.append(el('span', 'thumb-no', String(i + 1).padStart(2, '0')));
      head.append(el('span', 'thumb-type', LAYOUT_META[spec.type] ? LAYOUT_META[spec.type].name : spec.type));
      const del = el('button', 'thumb-btn', '×');
      del.type = 'button';
      del.title = '删除';
      del.addEventListener('click', e => { e.stopPropagation(); removeSlide(i); });
      head.append(del);
      item.append(head);

      const label = el('div', 'thumb-label', slideLabel(spec));
      item.append(label);

      item.addEventListener('click', () => selectSlide(i));
      item.addEventListener('dragstart', e => {
        e.dataTransfer.setData('text/plain', String(i));
        item.classList.add('dragging');
      });
      item.addEventListener('dragend', () => item.classList.remove('dragging'));
      item.addEventListener('dragover', e => { e.preventDefault(); item.classList.add('drag-over'); });
      item.addEventListener('dragleave', () => item.classList.remove('drag-over'));
      item.addEventListener('drop', e => {
        e.preventDefault();
        item.classList.remove('drag-over');
        const from = Number(e.dataTransfer.getData('text/plain'));
        const to = i;
        if (!Number.isInteger(from) || from === to) return;
        moveSlide(from, to);
      });

      thumbsEl.append(item);
    });
    editorSyncing = false;
  }

  function slideLabel(spec) {
    if (spec.cn) return spec.cn;
    if (spec.title) return spec.title;
    if (spec.grad) return (spec.grad.before || '') + spec.grad.text + (spec.grad.after || '');
    if (spec.items && spec.items[0]) return spec.items[0].title || spec.items[0].no || '(条目)';
    if (spec.paragraphs && spec.paragraphs[0]) return slugTitle(spec.paragraphs[0].text);
    if (spec.pro) return spec.pro.text || '对比页';
    return LAYOUT_META[spec.type] ? LAYOUT_META[spec.type].desc : '—';
  }

  /* ---------------- 属性面板 ---------------- */
  const panelEl = $('#panel');
  const panelTitleEl = $('#panelTitle');

  function fieldRow(labelText, inputNode) {
    const row = el('div', 'field');
    const label = el('label', 'field-label', labelText);
    const box = el('div', 'field-ctrl');
    inputNode.setAttribute('aria-label', labelText);
    box.append(inputNode);
    row.append(label, box);
    return row;
  }
  function textInput(value, placeholder, oninput) {
    const input = el('input', 'sk-input');
    input.type = 'text';
    input.value = value || '';
    input.placeholder = placeholder || '';
    input.addEventListener('input', () => oninput(input.value));
    return input;
  }
  function textArea(value, placeholder, oninput, rows) {
    const ta = el('textarea', 'sk-input');
    ta.rows = rows || 3;
    ta.value = value || '';
    ta.placeholder = placeholder || '';
    ta.addEventListener('input', () => oninput(ta.value));
    return ta;
  }
  function selectInput(value, options, names, oninput) {
    const sel = el('select', 'sk-input');
    options.forEach(opt => {
      const o = el('option', null, (names && names[opt]) || opt);
      o.value = opt;
      sel.append(o);
    });
    sel.value = value || options[0];
    sel.addEventListener('change', () => oninput(sel.value));
    return sel;
  }

  function gradEditor(cfg, onchange) {
    const box = el('div', 'grad-editor');
    const before = textInput(cfg.grad && cfg.grad.before, '渐变前文字', v => { cfg.grad = cfg.grad || {}; cfg.grad.before = v; onchange(); });
    const text = textInput(cfg.grad && cfg.grad.text, '渐变文字', v => { cfg.grad = cfg.grad || {}; cfg.grad.text = v; onchange(); });
    const after = textInput(cfg.grad && cfg.grad.after, '渐变后文字', v => { cfg.grad = cfg.grad || {}; cfg.grad.after = v; onchange(); });
    const clear = el('button', 'btn-mini', '清除渐变');
    clear.type = 'button';
    clear.addEventListener('click', () => { delete cfg.grad; box.replaceWith(buildPanel()); onchange(); });
    box.append(
      fieldRow('前', before), fieldRow('渐变', text), fieldRow('后', after), clear
    );
    return box;
  }

  function timing(item, key, label, placeholder, onchange, min = 0, max = 60000) {
    const input = el('input', 'sk-input');
    Object.assign(input, { type: 'number', min, max, step: 'any', value: item[key] ?? '', placeholder });
    input.addEventListener('input', () => {
      if (!input.validity.valid) return;
      if (input.value === '') delete item[key]; else item[key] = input.valueAsNumber;
      onchange();
    });
    return fieldRow(label, input);
  }

  const effectKeys = ['anim', 'trigger', 'durationMs', 'delayMs', 'pathX', 'pathY', 'pathControls'];
  function objectAnimations(obj, refresh) {
    const panel = el('details', 'animation-fields');
    panel.append(el('summary', null, '入场动画与计时'));
    function render() {
      panel.replaceChildren(panel.firstElementChild);
      function action(label, run, disabled = false) {
        const btn = el('button', 'btn-mini', label);
        btn.type = 'button';
        btn.disabled = disabled;
        btn.addEventListener('click', () => { run(); refresh(); render(); });
        return btn;
      }
      if (!Array.isArray(obj.effects)) panel.append(effectFields(obj, refresh));
      else {
        panel.append(el('p', 'canvas-help', '效果从上到下播放。同一对象的效果不会重叠。'));
        obj.effects.forEach((effect, i) => {
          const row = el('fieldset', 'canvas-masters');
          row.append(el('legend', null, `效果 ${i + 1}`), effectFields(effect, refresh, true));
          const swap = j => {
            const other = obj.effects[j];
            const rank = effect.order;
            if (other.order == null) delete effect.order; else effect.order = other.order;
            if (rank == null) delete other.order; else other.order = rank;
            [obj.effects[i], obj.effects[j]] = [other, effect];
          };
          row.append(action(`上移效果 ${i + 1}`, () => swap(i - 1), i === 0),
            action(`下移效果 ${i + 1}`, () => swap(i + 1), i === obj.effects.length - 1),
            action(`删除效果 ${i + 1}`, () => obj.effects.splice(i, 1)));
          panel.append(row);
        });
      }
      panel.append(action('＋ 添加动画效果', () => {
        if (!Array.isArray(obj.effects)) {
          const legacy = Object.fromEntries(effectKeys.filter(key => obj[key] != null).map(key => [key, obj[key]]));
          const active = legacy.anim !== 'none' && Object.keys(legacy).length > 0;
          if (active && !legacy.anim) legacy.anim = 'up';
          obj.effects = active ? [legacy] : [];
          effectKeys.forEach(key => { delete obj[key]; });
        }
        obj.effects.push({ anim: obj.effects.length ? 'pulse' : 'fade', trigger: 'click' });
      }));
    }
    render();
    return panel;
  }

  function entranceFields(item, onchange) {
    const details = el('details', 'animation-fields');
    details.append(el('summary', null, '入场动画与计时'), effectFields(item, onchange));
    return details;
  }

  function effectFields(item, onchange, listed = false) {
    const details = el('div');
    const names = { '': '默认', click: '单击时', with: '与上一动画同时', after: '在上一动画之后' };
    const choices = ['', 'click', 'with', 'after'];
    const pathFields = el('div');
    pathFields.hidden = item.anim !== 'path';
    const controls = el('div', 'canvas-geometry');
    const svg = tag => document.createElementNS('http://www.w3.org/2000/svg', tag);
    const diagram = svg('svg');
    diagram.classList.add('motion-path-preview');
    diagram.setAttribute('viewBox', '0 0 240 100');
    diagram.setAttribute('role', 'img');
    diagram.setAttribute('aria-label', '从初始位置到终点的路径示意');
    const line = svg('path');
    const dots = Array.from({ length: 4 }, () => svg('circle'));
    diagram.append(line, ...dots);
    let mapping;
    let drag;
    function drawPath() {
      const end = [item.pathX ?? 0, item.pathY ?? 0];
      const points = [[0, 0], ...(Array.isArray(item.pathControls) && item.pathControls.length === 4 ? [item.pathControls.slice(0, 2), item.pathControls.slice(2, 4)] : []), end];
      const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
      const left = Math.min(...xs), top = Math.min(...ys);
      const w = Math.max(...xs) - left, h = Math.max(...ys) - top;
      const scale = Math.min(214 / Math.max(w, 1), 76 / Math.max(h, 1));
      mapping = drag?.mapping || { scale, x: 120 - (left + w / 2) * scale, y: 50 - (top + h / 2) * scale };
      const placed = points.map(([x, y]) => [mapping.x + x * mapping.scale, mapping.y + y * mapping.scale]);
      line.setAttribute('d', `M ${placed[0]} ${placed.length === 4 ? 'C' : 'L'} ${placed.slice(1).join(' ')}`);
      dots.forEach((dot, i) => {
        dot.style.display = placed[i] ? '' : 'none';
        if (!placed[i]) return;
        dot.setAttribute('cx', placed[i][0]); dot.setAttribute('cy', placed[i][1]);
        dot.setAttribute('r', i === 0 ? '3' : '5');
        dot.dataset.point = i;
      });
    }
    function coordinate(value, label, save, key) {
      const input = el('input', 'sk-input');
      Object.assign(input, { type: 'number', min: '-2000', max: '2000', step: 'any', value });
      input.dataset.pathCoordinate = key;
      input.addEventListener('input', () => {
        if (!input.validity.valid) return;
        save(input.valueAsNumber || 0);
        drawPath();
        onchange();
      });
      return fieldRow(label, input);
    }
    function renderControls() {
      controls.replaceChildren();
      if (Array.isArray(item.pathControls) && item.pathControls.length === 4) ['控制点 1 X', '控制点 1 Y', '控制点 2 X', '控制点 2 Y'].forEach((label, i) => {
        controls.append(coordinate(item.pathControls[i], label, value => { item.pathControls[i] = value; }, i));
      });
      drawPath();
    }
    pathFields.append(fieldRow('路径形状', selectInput(item.pathControls ? 'curve' : 'line', ['line', 'curve'], { line: '直线', curve: '贝塞尔曲线' }, v => {
      if (v === 'line') delete item.pathControls;
      else item.pathControls = [Math.round((item.pathX || 0) / 3), Math.max(-2000, (item.pathY || 0) - 80), Math.round(2 * (item.pathX || 0) / 3), Math.max(-2000, (item.pathY || 0) - 80)];
      renderControls(); onchange();
    })));
    for (const [key, label] of [['pathX', '横向位移（px）'], ['pathY', '纵向位移（px）']]) {
      pathFields.append(coordinate(item[key] ?? 0, label, value => { item[key] = value; }, key));
    }
    pathFields.append(controls, diagram);
    diagram.addEventListener('pointerdown', e => {
      const i = Number(e.target.dataset.point);
      if (e.button !== 0 || !i || drag) return;
      drag = { i, pointer: e.pointerId, mapping, original: effectKeys.reduce((result, key) => {
        if (key.startsWith('path') && item[key] != null) result[key] = Array.isArray(item[key]) ? [...item[key]] : item[key];
        return result;
      }, {}) };
      diagram.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    diagram.addEventListener('pointermove', e => {
      if (drag?.pointer !== e.pointerId) return;
      const matrix = diagram.getScreenCTM();
      if (!matrix) return;
      const point = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse());
      const value = n => Math.round(clamp(n, -2000, 2000));
      const x = value((point.x - mapping.x) / mapping.scale), y = value((point.y - mapping.y) / mapping.scale);
      if (item.pathControls && drag.i < 3) item.pathControls.splice((drag.i - 1) * 2, 2, x, y);
      else { item.pathX = x; item.pathY = y; }
      drag.moved = true;
      drawPath();
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) diagram.addEventListener(type, e => {
      if (drag?.pointer !== e.pointerId) return;
      const { moved, original } = drag;
      drag = null;
      if (!moved) return;
      if (type === 'pointerup') {
        pathFields.querySelectorAll('[data-path-coordinate]').forEach(input => {
          const key = input.dataset.pathCoordinate;
          input.value = item[key] ?? item.pathControls?.[key] ?? 0;
        });
        drawPath(); onchange();
      } else {
        for (const key of ['pathX', 'pathY', 'pathControls']) delete item[key];
        Object.assign(item, original);
        drawPath();
      }
    });
    renderControls();
    details.append(
      fieldRow('动画效果', selectInput(item.anim || '', listed ? ANIMS.filter(Boolean) : ANIMS, ANIM_NAMES, v => { if (!v) delete item.anim; else item.anim = v; pathFields.hidden = v !== 'path'; onchange(); })),
      fieldRow('开始方式', selectInput(item.trigger ?? '', choices, names, v => { if (v) item.trigger = v; else delete item.trigger; onchange(); })),
      timing(item, 'durationMs', '时长（毫秒）', '500', onchange), timing(item, 'delayMs', '延迟（毫秒）', '0', onchange), pathFields,
    );
    if (listed) {
      const order = el('input', 'sk-input');
      Object.assign(order, { type: 'number', min: '1', max: '9999', step: '1', value: item.order ?? '', placeholder: '默认按对象排列' });
      order.addEventListener('input', () => {
        if (!order.validity.valid) return;
        if (order.value === '') delete item.order; else item.order = order.valueAsNumber;
        onchange();
      });
      details.append(fieldRow('全页播放序号', order));
    }
    return details;
  }

  /* 条目编辑器（items / paragraphs 共用） */
  function itemEditor(list, index, onchange, kind) {
    const item = list[index];
    const spec = state.config.slides[state.selected];
    const box = el('div', 'item-editor');

    const head = el('div', 'item-head');
    head.append(el('span', 'item-no', '#' + (index + 1)));
    const btns = el('div', 'item-btns');
    const up = el('button', 'btn-mini', '↑');
    up.type = 'button'; up.title = '上移';
    up.addEventListener('click', () => { if (index > 0) { [list[index - 1], list[index]] = [list[index], list[index - 1]]; onchange(); buildPanel(); } });
    const down = el('button', 'btn-mini', '↓');
    down.type = 'button'; down.title = '下移';
    down.addEventListener('click', () => { if (index < list.length - 1) { [list[index + 1], list[index]] = [list[index], list[index + 1]]; onchange(); buildPanel(); } });
    const del = el('button', 'btn-mini danger', '×');
    del.type = 'button'; del.title = '删除条目';
    del.addEventListener('click', () => { list.splice(index, 1); onchange(); buildPanel(); });
    btns.append(up, down, del);
    head.append(btns);
    box.append(head);

    box.append(entranceFields(item, onchange));

    if (kind === 'paragraph') {
      box.append(fieldRow('正文', textArea(item.text, '段落内容', v => { item.text = v; onchange(); }, 4)));
      box.append(el('div', 'field-sep'));
      box.append(fieldRow('放大·标签', textInput(item.detail && item.detail.label, '', v => { ensureDetail(item).label = v; onchange(); })));
      box.append(fieldRow('放大·标题', textInput(item.detail && item.detail.title, '', v => { ensureDetail(item).title = v; onchange(); })));
      box.append(fieldRow('放大·正文', textArea(item.detail && item.detail.more, '多段用 || 分隔', v => { ensureDetail(item).more = v; onchange(); }, 3)));
      box.append(fieldRow('放大·注释', textInput(item.detail && item.detail.note, '', v => { ensureDetail(item).note = v; onchange(); })));
      return box;
    }

    /* 通用条目字段 */
    box.append(fieldRow('标题', textInput(item.title, '', v => { item.title = v; onchange(); })));

    if (spec && spec.type === 'cards') {
      box.append(fieldRow('角标 (ico)', textInput(item.ico, '01', v => { item.ico = v; onchange(); })));
      box.append(fieldRow('正文', textArea(item.text, '', v => { item.text = v; onchange(); }, 2)));
    } else if (spec && spec.type === 'angles') {
      box.append(fieldRow('主张', textArea(item.claim, '', v => { item.claim = v; onchange(); }, 2)));
      box.append(fieldRow('金句', textArea(item.line, '', v => { item.line = v; onchange(); }, 2)));
      box.append(fieldRow('适合', textInput(item.for, '逗号分隔', v => { item.for = v; onchange(); })));
    } else if (spec && spec.type === 'steps') {
      box.append(fieldRow('步骤名', textInput(item.no, '', v => { item.no = v; onchange(); })));
      box.append(fieldRow('正文', textArea(item.text, '', v => { item.text = v; onchange(); }, 2)));
    } else if (spec && spec.type === 'gallery') {
      box.append(fieldRow('图片地址', textInput(item.src, 'images/a.jpg 或 https://…', v => { item.src = v; onchange(); })));
      box.append(fieldRow('说明', textInput(item.cap, '', v => { item.cap = v; onchange(); })));
      box.append(fieldRow('类型', selectInput(item.type || 'image', ['image', 'video'], null, v => { item.type = v; onchange(); })));
    }

    /* detail 放大阅读 */
    box.append(el('div', 'field-sep'));
    box.append(fieldRow('放大·标签', textInput(item.detail && item.detail.label, '', v => { ensureDetail(item).label = v; onchange(); })));
    box.append(fieldRow('放大·标题', textInput(item.detail && item.detail.title, '', v => { ensureDetail(item).title = v; onchange(); })));
    box.append(fieldRow('放大·正文', textArea(item.detail && item.detail.more, '多段用 || 分隔', v => { ensureDetail(item).more = v; onchange(); }, 3)));
    box.append(fieldRow('放大·注释', textInput(item.detail && item.detail.note, '', v => { ensureDetail(item).note = v; onchange(); })));
    box.append(fieldRow('放大·来源链接', textInput(item.detail && item.detail.srcUrl, 'https://…', v => { ensureDetail(item).srcUrl = v; onchange(); })));
    box.append(fieldRow('放大·来源文字', textInput(item.detail && item.detail.srcLabel, '', v => { ensureDetail(item).srcLabel = v; onchange(); })));
    return box;
  }

  function ensureDetail(item) {
    if (!item.detail) item.detail = {};
    return item.detail;
  }

  function masterFields(slide) {
    const fieldset = el('fieldset', 'canvas-masters');
    fieldset.append(el('legend', null, '画布母版'));
    const masters = Array.isArray(state.config.masters) ? state.config.masters : [];
    const master = masters.find(m => m.id === slide.masterId);
    const names = Object.fromEntries(masters.map(m => [m.id, m.name || m.id]));
    names[''] = '无母版';
    const update = () => { refreshAll(); buildPanel(); };
    fieldset.append(fieldRow('应用母版', selectInput(master?.id ?? '', ['', ...masters.map(m => m.id)], names, v => {
      if (v) slide.masterId = v; else delete slide.masterId;
      delete slide.masterDraft;
      update();
    })));
    function action(name, run) {
      const btn = el('button', 'btn-mini', name);
      btn.type = 'button';
      btn.addEventListener('click', run);
      fieldset.append(btn);
    }
    function copyLayer(target) {
      target.objects = deepClone(slide.objects || []).map(o => {
        for (const key of [...effectKeys, 'effects', 'group']) delete o[key];
        return o;
      });
      target.fill = slide.fill || '';
    }
    action('使用本页内容新建母版', () => {
      let n = 1;
      while (masters.some(m => m.id === `master-${n}`)) n++;
      const created = { id: `master-${n}`, name: `母版 ${n}` };
      copyLayer(created);
      state.config.masters = [...masters, created];
      update();
    });
    if (master) {
      fieldset.append(fieldRow('母版名称', textInput(master.name, '', v => { master.name = v; checkpoint(); })));
      action('在新页面编辑母版副本', () => {
        const draft = { type: 'canvas', title: `母版编辑：${master.name || master.id}`, masterId: master.id, objects: deepClone(master.objects || []), fill: master.fill || '', masterDraft: true };
        state.config.slides.splice(state.selected + 1, 0, draft);
        refreshAll(); selectSlide(state.selected + 1);
      });
      action(slide.masterDraft ? '保存母版并关闭工作页' : '用本页对象更新母版', () => {
        if (!confirm('将替换母版底层，并更新所有引用该母版的页面。继续？')) return;
        copyLayer(master);
        if (slide.masterDraft && state.config.slides.length > 1) removeSlide(state.selected);
        else update();
      });
      action('删除母版', () => {
        if (!confirm('删除该母版，并解除所有页面的引用。继续？')) return;
        state.config.masters = masters.filter(m => m !== master);
        state.config.slides.forEach(s => { if (s.masterId === master.id) { delete s.masterId; delete s.masterDraft; } });
        update();
      });
    }
    if (slide.masterDraft) fieldset.append(el('p', 'canvas-help', '此页编辑的是母版副本。更新母版后，可删除此工作页。'));
    return fieldset;
  }

  const canvasEditor = createCanvasEditor({
    host: $('#skEditorPreview'),
    activeSlide: () => state.config.slides[state.selected],
    masterOf: slide => (state.config.masters || []).find(m => m.id === slide.masterId),
    refresh: refreshPreviewOnly,
    rebuildPanel: buildPanel,
    guides: (create, commit) => editorGuides(create, commit),
    saveLayerName() {
      checkpoint();
      renderAnimationTimeline();
    },
    saveText(slide, index, value) {
      const page = state.config.slides.indexOf(slide);
      const preview = deck.slides[page]?.config.objects?.[index];
      if (preview) preview.text = value;
      checkpoint();
      if (page === state.selected) {
        const field = panelEl.querySelector('textarea[aria-label="文字"]');
        if (field && canvasEditor.isSelected(slide, index)) field.value = value;
        renderAnimationTimeline();
      }
    },
  });

  // Guides are shared by all pages and saved with the project; the player ignores them.
  function editorGuides(create, commit) {
    if (create && !state.config.guides) state.config.guides = { x: [], y: [] };
    const g = state.config.guides;
    if (g) for (const axis of ['x', 'y']) if (!Array.isArray(g[axis])) g[axis] = [];
    if (commit) {
      if (g && !g.x.length && !g.y.length) delete state.config.guides;
      checkpoint();
    }
    return state.config.guides;
  }

  canvasEditor.setRibbonRefresh(() => updateRibbon());
  let overlayPanelOpen = false;
  function buildPanel() {
    const spec = state.config.slides[state.selected];
    panelEl.replaceChildren();
    updateRibbon();
    if (!spec) { panelTitleEl.textContent = '属性'; return; }
    panelTitleEl.textContent = (LAYOUT_META[spec.type] ? LAYOUT_META[spec.type].name : spec.type) + ' · 第 ' + (state.selected + 1) + ' 页';

    /* 版式切换 */
    panelEl.append(fieldRow('版式', selectInput(spec.type, Object.keys(LAYOUT_META), null, v => {
      const old = state.config.slides[state.selected];
      const fresh = blankSlide(v);
      if (old.kicker) fresh.kicker = old.kicker;
      for (const key of ['objects', 'notes', 'advanceMs', 'transition', 'transitionMs', 'section', 'hideFooter']) {
        if (old[key] != null) fresh[key] = old[key];
      }
      state.config.slides[state.selected] = fresh;
      refreshAll();
      buildPanel();
    })));

    /* 每页切换动画 */
    panelEl.append(fieldRow('本页切换', selectInput(spec.transition ?? '', ['', ...TRANSITIONS], { ...TRANS_NAMES, '': '跟随全局' },
      v => { if (!v) delete spec.transition; else spec.transition = v; refreshPreviewOnly(); })));
    panelEl.append(timing(spec, 'transitionMs', '切换时长（毫秒）', '跟随效果默认时长', refreshPreviewOnly));
    if (state.config.autoplay) panelEl.append(timing(spec, 'advanceMs', '自动换页停留（毫秒）', '跟随全局', refreshPreviewOnly, 100, 600000));
    const speaking = el('details', 'canvas-masters speaker-notes');
    speaking.append(el('summary', null, '演讲者备注'));
    speaking.append(fieldRow('本页备注', textArea(spec.notes, '提词、讲解重点或时间提示', value => {
      if (value) spec.notes = value; else delete spec.notes;
      checkpoint();
    }, 4)));
    panelEl.append(speaking);
    panelEl.append(fieldRow('所属章节', textInput(spec.section, '从本页开始的新章节名', v => {
      if (v.trim()) spec.section = v; else delete spec.section;
      refreshAll();
    })));
    const hideFoot = el('input');
    hideFoot.type = 'checkbox';
    hideFoot.checked = spec.hideFooter === true;
    hideFoot.addEventListener('change', () => { if (hideFoot.checked) spec.hideFooter = true; else delete spec.hideFooter; refreshPreviewOnly(); });
    panelEl.append(fieldRow('本页隐藏页眉页脚', hideFoot));
    const tryMotion = el('button', 'btn-mini', '试播本页动画');
    const stepMotion = el('button', 'btn-mini', '下一步');
    const endMotion = el('button', 'btn-mini', '结束试播');
    tryMotion.type = stepMotion.type = endMotion.type = 'button';
    tryMotion.addEventListener('click', () => deck.replay());
    stepMotion.addEventListener('click', () => deck.stepPreview());
    endMotion.addEventListener('click', () => deck.stopPreview());
    panelEl.append(tryMotion, stepMotion, endMotion, el('div', 'field-sep'));

    if (spec.type === 'canvas') {
      panelEl.append(fieldRow('页面名称', textInput(spec.title, '自由画布', v => { spec.title = v; refreshAll(); })));
      panelEl.append(canvasEditor.panel({ el, fieldRow, textInput, textArea, selectInput, entranceFields: objectAnimations, masterFields }));
      canvasEditor.mark();
      return; // The page itself can be removed from the slide list.
    }

    const objects = el('details', 'canvas-masters');
    objects.open = overlayPanelOpen;
    objects.addEventListener('toggle', () => { if (objects.isConnected) overlayPanelOpen = objects.open; });
    objects.append(el('summary', null, '页面对象'), canvasEditor.panel({ el, fieldRow, textInput, textArea, selectInput, entranceFields: objectAnimations, masterFields }));
    panelEl.append(objects);
    canvasEditor.mark();

    /* Template parts: drag on the canvas, reset here. */
    const parts = el('div', 'canvas-buttons');
    const partKey = canvasEditor.selectedPart();
    const partHelp = el('p', 'canvas-help', partKey
      ? `已选中版式内容「${partKey}」：拖动或用方向键（Shift 加速）移动。`
      : '可直接在画布上拖动标题、卡片等版式内容。');
    const resetOne = el('button', 'btn-mini', '复位选中内容');
    const resetAll = el('button', 'btn-mini', '复位本页全部版式内容');
    resetOne.type = resetAll.type = 'button';
    resetOne.disabled = !partKey || !spec.offsets?.[partKey];
    resetAll.disabled = !spec.offsets;
    resetOne.addEventListener('click', () => canvasEditor.resetParts(false));
    resetAll.addEventListener('click', () => canvasEditor.resetParts(true));
    parts.append(resetOne, resetAll);
    panelEl.append(partHelp, parts);

    /* kicker */
    panelEl.append(fieldRow('眉题 (kicker)', textInput(spec.kicker, '如：第一章 · 简介', v => { spec.kicker = v; refreshAll(); })));

    /* 标题/渐变 */
    const titleMode = spec.grad ? 'grad' : 'plain';
    const titleSel = selectInput(titleMode, ['plain', 'grad'], { plain: '普通标题', grad: '渐变标题' }, v => {
      if (v === 'grad') spec.grad = { before: '', text: spec.title || '', after: '' };
      else { spec.title = spec.grad ? spec.grad.text : ''; delete spec.grad; }
      refreshAll(); buildPanel();
    });
    panelEl.append(fieldRow('标题模式', titleSel));
    if (spec.grad) {
      panelEl.append(gradEditor(spec, () => refreshAll()));
    } else {
      panelEl.append(fieldRow('标题', textInput(spec.title, '', v => { spec.title = v; refreshAll(); })));
    }

    /* 版式专属字段 */
    if (spec.type === 'cover' || spec.type === 'thankyou') {
      panelEl.append(fieldRow('中文主标题', textInput(spec.cn, '', v => { spec.cn = v; refreshAll(); })));
      panelEl.append(fieldRow('英文主标题', textInput(spec.en, '', v => { spec.en = v; refreshAll(); })));
      panelEl.append(fieldRow('描边字 (ghost)', textInput(spec.ghost, '', v => { spec.ghost = v; refreshAll(); })));
      panelEl.append(fieldRow('标语', textInput(spec.tagline, '', v => { spec.tagline = v; refreshAll(); })));
      if (spec.type === 'cover' && spec.meta) {
        const meta = el('div', 'item-editor');
        meta.append(fieldRow('元信息（逗号分隔）', textInput(spec.meta.join(', '), '', v => {
          spec.meta = v.split(/[,，]/).map(s => s.trim()).filter(Boolean);
          refreshAll();
        })));
        panelEl.append(meta);
      }
    }

    if (spec.type === 'section') {
      panelEl.append(fieldRow('副标题', textArea(spec.subtitle, '', v => { spec.subtitle = v; refreshAll(); }, 2)));
    }

    if (spec.type === 'split') {
      ['pro', 'con'].forEach(kind => {
        const item = spec[kind] || (spec[kind] = { tag: kind === 'pro' ? '优势' : '劣势', text: '' });
        const box = el('div', 'item-editor');
        box.append(el('div', 'item-head item-no', kind === 'pro' ? '正方' : '反方'), entranceFields(item, refreshAll));
        box.append(fieldRow('标签', textInput(item.tag, '', v => { item.tag = v; refreshAll(); })));
        box.append(fieldRow('正文', textArea(item.text, '', v => { item.text = v; refreshAll(); }, 2)));
        box.append(fieldRow('放大·标签', textInput(item.detail && item.detail.label, '', v => { ensureDetail(item).label = v; refreshAll(); })));
        box.append(fieldRow('放大·标题', textInput(item.detail && item.detail.title, '', v => { ensureDetail(item).title = v; refreshAll(); })));
        box.append(fieldRow('放大·正文', textArea(item.detail && item.detail.more, '多段用 || 分隔', v => { ensureDetail(item).more = v; refreshAll(); }, 3)));
        panelEl.append(box);
      });
    }

    if (spec.type === 'cards' || spec.type === 'angles' || spec.type === 'steps' || spec.type === 'gallery') {
      if (spec.type === 'cards') {
        panelEl.append(fieldRow('列数', selectInput(String(spec.cols || 'auto'), ['auto', '2', '3', '4'], { auto: '自动' }, v => {
          spec.cols = v === 'auto' ? undefined : Number(v);
          if (spec.cols === undefined) delete spec.cols;
          refreshAll();
        })));
      }
      if (!spec.items) spec.items = [];
      const listBox = el('div', 'items-list');
      spec.items.forEach((item, i) => listBox.append(itemEditor(spec.items, i, () => { refreshAll(); renderThumbs(); }, 'item')));
      const addBtn = el('button', 'btn-mini add-item', '＋ 添加条目');
      addBtn.type = 'button';
      addBtn.addEventListener('click', () => {
        const blank = spec.type === 'gallery' ? { src: '', cap: '' } : { title: '', text: '' };
        spec.items.push(blank);
        refreshAll(); buildPanel();
      });
      panelEl.append(el('div', 'field-sep'), listBox, addBtn);
    }

    if (spec.type === 'quote') {
      if (!spec.paragraphs) spec.paragraphs = [];
      const listBox = el('div', 'items-list');
      spec.paragraphs.forEach((item, i) => listBox.append(itemEditor(spec.paragraphs, i, () => { refreshAll(); renderThumbs(); }, 'paragraph')));
      const addBtn = el('button', 'btn-mini add-item', '＋ 添加段落');
      addBtn.type = 'button';
      addBtn.addEventListener('click', () => { spec.paragraphs.push({ text: '' }); refreshAll(); buildPanel(); });
      panelEl.append(el('div', 'field-sep'), listBox, addBtn);
    }

    if (spec.type === 'table') {
      panelEl.append(fieldRow('列（逗号分隔）', textInput((spec.columns || []).join(', '), '排名, 模型, 分数', v => {
        spec.columns = v.split(/[,，]/).map(s => s.trim()).filter(Boolean);
        refreshAll();
      })));
      const ta = textArea((spec.rows || []).map(r => (Array.isArray(r) ? r : []).join(', ')).join('\n'), '每行一条：值1, 值2, …', v => {
        spec.rows = v.split('\n').filter(l => l.trim()).map(line => line.split(/[,，]/).map(s => s.trim()));
        refreshAll();
      }, 6);
      panelEl.append(fieldRow('数据行', ta));
    }

    if (spec.type === 'custom') {
      panelEl.append(fieldRow('HTML', textArea(spec.html, '<div>…</div>', v => { spec.html = v; refreshAll(); }, 6)));
    }

    /* 来源行 */
    panelEl.append(fieldRow('底部来源行', textInput(spec.source, '', v => { spec.source = v; refreshAll(); })));

    /* 删除页 */
    const danger = el('button', 'btn-mini danger del-slide', '删除本页');
    danger.type = 'button';
    danger.addEventListener('click', () => removeSlide(state.selected));
    panelEl.append(el('div', 'field-sep'), danger);
  }

  /* ---------------- 同步 ---------------- */
  const history = [];
  let historyIndex = -1;
  let restoring = false;
  const HISTORY_LIMIT = 200;
  const HISTORY_CHAR_BUDGET = 32 * 1024 * 1024; // At most ~64 MiB of UTF-16 snapshot text.
  function trimHistory() {
    let chars = history.reduce((sum, entry) => sum + entry.json.length, 0);
    while (history.length > 2 && (history.length > HISTORY_LIMIT + 1 || chars > HISTORY_CHAR_BUDGET)) {
      chars -= history.shift().json.length;
    }
    historyIndex = history.length - 1;
  }
  function updateHistoryButtons() {
    $('#btnUndo').disabled = historyIndex <= 0;
    $('#btnRedo').disabled = historyIndex >= history.length - 1;
  }
  const draftMessage = $('#draftMessage');
  const restoreDraft = $('#btnRestoreDraft');
  const discardDraft = $('#btnDiscardDraft');
  // Drafts live in IndexedDB (hundreds of MB) with embedded files stored once as Blobs.
  const draftKey = 'slidekit-draft-v2:' + location.pathname;
  let draftReady = false, cleanJSON, pendingDraft, storedRev = null, draftTimer, dirty = false;
  let draftChain = Promise.resolve(), draftFailed = false;
  function warnBeforeExit(event) {
    canvasEditor.finishTextEdit();
    flushDraft();
    event.preventDefault();
    event.returnValue = '';
  }
  function updateDirty(json) {
    dirty = json !== cleanJSON;
    window[dirty ? 'addEventListener' : 'removeEventListener']('beforeunload', warnBeforeExit);
  }
  function showDraftFailure(text) {
    draftFailed = true;
    draftMessage.textContent = text;
    draftMessage.classList.add('is-warning');
  }
  function flushDraft() {
    clearTimeout(draftTimer);
    if (!draftReady || pendingDraft) return draftChain;
    const json = JSON.stringify(state.config), selected = state.selected, wantSave = dirty;
    draftChain = draftChain.then(async () => {
      try {
        // Do not silently overwrite a draft changed in another tab.
        if (await SlideKitDrafts.rev(draftKey) !== storedRev) {
          showDraftFailure('另一标签页已更新草稿；请导出当前工程。');
          return;
        }
        if (!wantSave) {
          if (storedRev !== null) await SlideKitDrafts.remove(draftKey);
          storedRev = null;
          draftMessage.textContent = '无未导出改动';
        } else {
          const rev = Date.now() + '-' + Math.random().toString(36).slice(2, 8);
          await SlideKitDrafts.save(draftKey, { rev, json, selected, savedAt: Date.now() }, SlideKitMedia.entries(json));
          storedRev = rev;
          draftMessage.textContent = '草稿已保存到此浏览器 · 尚未导出';
        }
        draftFailed = false;
        draftMessage.classList.remove('is-warning');
      } catch (_) {
        showDraftFailure('本地草稿保存失败（空间不足或存储受限）· 请导出工程');
      }
    });
    return draftChain;
  }
  function queueDraft(json) {
    if (cleanJSON !== undefined) updateDirty(json);
    if (!draftReady) return;
    clearTimeout(draftTimer);
    if (pendingDraft) return;
    draftMessage.textContent = dirty ? '正在保存草稿…' : '无未导出改动';
    draftTimer = setTimeout(flushDraft, 650);
  }
  function markExported() {
    // A browser download may be cancelled; keep the recovery copy.
    const saved = dirty ? flushDraft() : draftChain;
    cleanJSON = JSON.stringify(state.config);
    updateDirty(cleanJSON);
    if (!pendingDraft) saved.then(() => { if (!draftFailed) draftMessage.textContent = '已发起导出 · 请确认下载完成'; });
  }
  async function prepareDraft() {
    cleanJSON = JSON.stringify(state.config);
    pendingDraft = true; // Hold saves until the stored draft has been checked.
    try {
      // Drafts from the old localStorage format move into IndexedDB once.
      const legacyKey = 'slidekit-draft-v1:' + location.pathname;
      let legacy = null;
      try { legacy = localStorage.getItem(legacyKey); } catch (_) { }
      if (legacy && await SlideKitDrafts.rev(draftKey) === null) {
        const old = JSON.parse(legacy);
        const project = SlideKitMedia.intern(old.project);
        const json = JSON.stringify(project);
        await SlideKitDrafts.save(draftKey, { rev: 'legacy', json, selected: old.selected, savedAt: old.savedAt }, SlideKitMedia.entries(json));
      }
      if (legacy) try { localStorage.removeItem(legacyKey); } catch (_) { }
      const candidate = await SlideKitDrafts.load(draftKey);
      storedRev = candidate?.rev ?? null;
      draftReady = true;
      if (candidate) {
        if (!Array.isArray(candidate?.project?.slides) || !candidate.project.slides.length ||
          candidate.project.slides.some(s => !s || !Object.hasOwn(LAYOUT_META, s.type))) throw new Error('Invalid draft');
        pendingDraft = candidate;
        restoreDraft.hidden = discardDraft.hidden = false;
        draftMessage.textContent = '有上次编辑的本地草稿。恢复或丢弃前，不会覆盖它。';
        return;
      }
      pendingDraft = null;
      draftMessage.textContent = '自动保存已开启';
      if (dirty) queueDraft(JSON.stringify(state.config));
    } catch (_) {
      pendingDraft = null;
      draftReady = false;
      showDraftFailure('不能读取本地草稿 · 请使用导出保存');
    }
  }
  function closeDraftOffer() {
    pendingDraft = null;
    restoreDraft.hidden = discardDraft.hidden = true;
  }
  restoreDraft.addEventListener('click', () => {
    if (!pendingDraft || (dirty && !confirm('恢复草稿会替换当前编辑内容。继续？'))) return;
    const record = pendingDraft;
    closeDraftOffer();
    canvasEditor.clearTextBrush();
    state.config = record.project;
    state.selected = clamp(Number.isInteger(record.selected) ? record.selected : 0, 0, state.config.slides.length - 1);
    applyGlobalSettings();
    refreshAll();
    selectSlide(state.selected);
    queueDraft(JSON.stringify(state.config));
  });
  discardDraft.addEventListener('click', () => {
    if (!pendingDraft || !confirm('永久丢弃上次保存的本地草稿？')) return;
    closeDraftOffer();
    flushDraft();
  });
  function saveOnHide() {
    canvasEditor.finishTextEdit();
    if (dirty) flushDraft();
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) saveOnHide(); });
  window.addEventListener('pagehide', saveOnHide);

  function checkpoint() {
    if (restoring) return;
    SlideKitMedia.intern(state.config); // Big embedded files become short blob: references.
    const json = JSON.stringify(state.config);
    if (history[historyIndex]?.json === json) return;
    const focus = document.activeElement;
    const field = focus?.matches('input:not([type=file]),textarea') ? focus : null;
    history.splice(historyIndex + 1);
    const sel = canvasEditor.getSelection();
    if (field && history[historyIndex]?.field === field) {
      history[historyIndex] = { json, selected: state.selected, field, sel };
    } else {
      history.push({ json, selected: state.selected, field, sel });
    }
    trimHistory();
    updateHistoryButtons();
    queueDraft(json);
  }
  document.addEventListener('focusout', e => {
    if (history[historyIndex]?.field === e.target) history[historyIndex].field = null;
  });
  function stepHistory(delta) {
    const index = historyIndex + delta;
    if (!history[index]) return;
    // Undo returns to the page and objects the undone step touched; redo to the redone step's.
    const touched = history[delta < 0 ? historyIndex : index];
    historyIndex = index;
    const entry = history[index];
    entry.field = null;
    canvasEditor.clearTextBrush();
    state.config = JSON.parse(entry.json);
    state.selected = clamp(touched.selected, 0, state.config.slides.length - 1);
    restoring = true;
    try {
      applyGlobalSettings();
      refreshAll();
      selectSlide(state.selected);
      canvasEditor.restoreSelection(touched.sel);
      buildPanel();
    } finally { restoring = false; updateHistoryButtons(); queueDraft(JSON.stringify(state.config)); }
  }
  $('#btnUndo').addEventListener('click', () => stepHistory(-1));
  $('#btnRedo').addEventListener('click', () => stepHistory(1));

  const timeline = $('#animationTimeline');
  let timelineZoom = 120;
  let timelineDrag;
  let timelineTime = null;
  let updatePlayhead;
  deck.element.addEventListener('slidekit:seek', event => {
    timelineTime = event.detail;
    updatePlayhead?.();
  });
  function renderAnimationTimeline() {
    if (timeline.hidden) return;
    timelineDrag = null;
    updatePlayhead = null;
    const offset = timeline.querySelector('.timeline-scroll')?.scrollLeft || 0;
    const rows = deck.animationSchedule();
    const slide = state.config.slides[state.selected];
    const header = el('div', 'timeline-header');
    const title = el('strong', null, '全页动画时间轴');
    const zoom = selectInput(String(timelineZoom), ['60', '120', '240'], { 60: '缩小', 120: '正常', 240: '放大' }, v => { timelineZoom = Number(v); renderAnimationTimeline(); });
    zoom.setAttribute('aria-label', '时间轴缩放');
    const controls = el('div', 'timeline-controls');
    for (const [label, run] of [['试播', () => deck.replay()], ['下一组', () => deck.stepPreview()], ['结束', () => deck.stopPreview()]]) {
      const btn = el('button', 'btn-mini', label);
      btn.type = 'button'; btn.addEventListener('click', run); controls.append(btn);
    }
    controls.append(zoom);
    header.append(title, controls);
    const help = el('p', 'canvas-help', rows.length ? '拖动顶部刻度查看该时刻；拖动色条调延迟、右边缘调时长。单击组之间不计等待时间。' : '本页还没有可编排的效果。选中画布对象后，可在右栏添加动画。');
    timeline.replaceChildren(header, help);
    if (!rows.length) return;
    const scroller = el('div', 'timeline-scroll');
    const grid = el('div', 'timeline-grid');
    const end = rows.reduce((max, row) => Math.max(max, row.start + row.duration), 0);
    const endSeconds = Math.max(4, Math.ceil(end / 1000));
    // Bound the scrollable width for unusually long imported presentations.
    const scale = Math.min(timelineZoom, 100000 / endSeconds) / 1000;
    const tickStep = Math.max(1, Math.ceil(endSeconds / 120));
    grid.style.setProperty('--timeline-width', `${endSeconds * 1000 * scale + 28}px`);
    const ruler = el('div', 'timeline-ruler');
    for (let sec = 0; sec <= endSeconds; sec += tickStep) {
      const tick = el('span', null, `${sec}s`);
      tick.style.left = `${sec * 1000 * scale}px`; ruler.append(tick);
    }
    const seeker = el('input', 'timeline-seeker');
    Object.assign(seeker, { type: 'range', min: '0', max: String(Math.max(1, end)), step: 'any', value: '0' });
    seeker.setAttribute('aria-label', '动画播放头');
    seeker.style.width = `${endSeconds * 1000 * scale}px`;
    const head = el('div', 'timeline-playhead');
    head.setAttribute('aria-hidden', 'true');
    const time = el('output', 'timeline-time');
    function seek(value) { deck.seekPreview(clamp(value, 0, end)); }
    updatePlayhead = () => {
      const value = timelineTime ?? 0;
      head.hidden = timelineTime === null;
      head.style.left = `calc(var(--timeline-label-width) + ${value * scale}px)`;
      seeker.value = String(value);
      const label = `${(value / 1000).toFixed(2)} 秒`;
      seeker.setAttribute('aria-valuetext', label);
      time.textContent = timelineTime === null ? '效果 / 触发' : label;
    };
    seeker.addEventListener('input', () => seek(seeker.valueAsNumber));
    seeker.addEventListener('pointerdown', event => {
      if (event.button !== 0) return;
      event.preventDefault();
      seeker.focus({ preventScroll: true });
      seeker.setPointerCapture(event.pointerId);
      seek((event.clientX - ruler.getBoundingClientRect().left) / scale);
    });
    seeker.addEventListener('pointermove', event => {
      if (seeker.hasPointerCapture(event.pointerId)) seek((event.clientX - ruler.getBoundingClientRect().left) / scale);
    });
    seeker.addEventListener('keydown', event => {
      if (!['ArrowLeft', 'ArrowRight', 'ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const value = timelineTime ?? 0;
      seek(event.key === 'Home' ? 0 : event.key === 'End' ? end : value + (['ArrowLeft', 'ArrowDown'].includes(event.key) ? -50 : 50));
    });
    ruler.append(seeker);
    const heading = el('div', 'timeline-name');
    heading.append(time);
    grid.append(heading, ruler, head);
    updatePlayhead();
    const locked = slide ? canvasEditor.lockedIndices(slide) : new Set();
    rows.forEach((row, index) => {
      const object = row.objectIndex == null ? null : slide?.objects?.[row.objectIndex];
      const spec = object && !locked.has(row.objectIndex)
        ? (row.effectIndex == null ? object : object.effects?.[row.effectIndex]) : null;
      const name = ANIM_NAMES[row.anim] || row.anim;
      const label = el('div', 'timeline-name', `${index + 1}. ${(typeof object?.layerName === 'string' && object.layerName.trim() || String(row.label || '').trim()).slice(0, 20) || (object ? `对象 ${row.objectIndex + 1}` : '版式条目')} · ${name}`);
      label.append(el('small', null, row.click ? `单击 ${row.click}` : '进入页面'));
      const track = el('div', 'timeline-track');
      const bar = el('div', `timeline-bar timeline-${row.kind}`);
      bar.style.left = `${row.start * scale}px`;
      bar.style.width = `${Math.max(22, row.duration * scale)}px`;
      const body = el(spec ? 'button' : 'span', 'timeline-move', name.split(' · ').at(-1));
      bar.append(body);
      track.append(bar);
      grid.append(label, track);
      if (!spec) return;
      const edge = el('button', 'timeline-edge');
      bar.append(edge);
      function wire(handle, key, original, action) {
        handle.type = 'button';
        handle.setAttribute('aria-label', `效果 ${index + 1} ${action}`);
        handle.title = `${action}：${original} 毫秒`;
        function commit(value, refocus = false) {
          if (value !== original) {
            spec[key] = value;
            refreshPreviewOnly();
            buildPanel();
            if (refocus) timeline.querySelector(`[aria-label="效果 ${index + 1} ${action}"]`)?.focus({ preventScroll: true });
          }
        }
        handle.addEventListener('keydown', event => {
          if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
          event.preventDefault();
          commit(clamp(original + (event.key === 'ArrowRight' ? 50 : -50), 0, 60000), true);
        });
        handle.addEventListener('pointerdown', event => {
          if (event.button !== 0 || timelineDrag) return;
          timelineDrag = { handle, id: event.pointerId, x: event.clientX, value: original };
          handle.setPointerCapture(event.pointerId);
        });
        handle.addEventListener('pointermove', event => {
          if (timelineDrag?.handle !== handle || timelineDrag.id !== event.pointerId) return;
          const delta = event.clientX - timelineDrag.x;
          timelineDrag.value = clamp(original + Math.round(delta / scale / 50) * 50, 0, 60000);
          if (key === 'delayMs') bar.style.left = `${(row.start + timelineDrag.value - original) * scale}px`;
          else bar.style.width = `${Math.max(22, timelineDrag.value * scale)}px`;
          help.textContent = `${action}：${timelineDrag.value} 毫秒`;
        });
        for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) handle.addEventListener(type, event => {
          if (timelineDrag?.handle !== handle || timelineDrag.id !== event.pointerId) return;
          const { value } = timelineDrag;
          timelineDrag = null;
          if (type === 'pointerup' && value !== original) commit(value);
          else renderAnimationTimeline();
        });
      }
      wire(body, 'delayMs', row.delay, '延迟');
      wire(edge, 'durationMs', row.duration, '时长');
    });
    scroller.append(grid);
    timeline.append(scroller);
    scroller.scrollLeft = offset;
  }
  $('#btnTimeline').addEventListener('click', event => {
    timeline.hidden = !timeline.hidden;
    if (timeline.hidden && timelineTime !== null) deck.stopPreview();
    timelineDrag = null;
    event.currentTarget.setAttribute('aria-expanded', String(!timeline.hidden));
    renderAnimationTimeline();
  });

  function refreshPreviewOnly() {
    canvasEditor.finishTextEdit();
    checkpoint();
    editorSyncing = true;
    deck.setOption('masters', state.config.masters);
    deck.rebuild(deepClone(state.config.slides), state.selected);
    deck.setOption('transition', state.config.transition);
    canvasEditor.mark();
    editorSyncing = false;
    updateRibbon();
    renderAnimationTimeline();
  }
  function refreshAll() {
    refreshPreviewOnly();
    renderThumbs();
    updateExportCounts();
    if (sorterReady) renderSorter();
  }

  function selectSlide(i, fromPreview) {
    canvasEditor.finishTextEdit();
    state.selected = clamp(i, 0, Math.max(0, state.config.slides.length - 1));
    if (!fromPreview) deck.show(state.selected);
    renderThumbs();
    buildPanel();
    renderAnimationTimeline();
    $$('#thumbs .thumb-item').forEach(t => t.classList.toggle('active', Number(t.dataset.index) === state.selected));
  }

  function addSlide(type) {
    const blank = blankSlide(type);
    state.config.slides.splice(state.selected + 1, 0, blank);
    refreshAll();
    selectSlide(state.selected + 1);
  }
  function blankSlide(type) {
    const base = { type, kicker: '' };
    switch (type) {
      case 'cover': return { type, cn: '新封面', en: 'TITLE', tagline: '' };
      case 'section': return { type, kicker: '', title: '新的章节' };
      case 'cards': return { type, kicker: '', title: '', items: [{ ico: '01', title: '要点一', text: '' }] };
      case 'split': return { type, kicker: '', title: '', pro: { tag: '支持', text: '' }, con: { tag: '反对', text: '' } };
      case 'angles': return { type, kicker: '', title: '', items: [{ title: '观点', claim: '', line: '' }] };
      case 'steps': return { type, kicker: '', title: '', items: [{ no: '第一步', text: '' }] };
      case 'quote': return { type, kicker: '', title: '', paragraphs: [{ text: '段落内容…' }] };
      case 'gallery': return { type, kicker: '', title: '', items: [{ src: '', cap: '' }] };
      case 'table': return { type, kicker: '', title: '', columns: ['A', 'B'], rows: [['1', '2']] };
      case 'thankyou': return { type, cn: '感谢观看', en: 'THANKS' };
      case 'canvas': return { type, title: '自由画布', objects: [] };
      case 'custom': return { type, kicker: '', title: '', html: '<p style="color:#8fa1b8">自定义 HTML 内容</p>' };
      default: return { type };
    }
  }
  function removeSlide(i) {
    if (state.config.slides.length <= 1) return;
    state.config.slides.splice(i, 1);
    state.selected = clamp(i, 0, state.config.slides.length - 1);
    refreshAll();
    selectSlide(state.selected);
  }
  function moveSlide(from, to) {
    const [s] = state.config.slides.splice(from, 1);
    state.config.slides.splice(to, 0, s);
    state.selected = to;
    refreshAll();
    selectSlide(to);
  }
  function duplicateSlide() {
    const copy = deepClone(state.config.slides[state.selected]);
    state.config.slides.splice(state.selected + 1, 0, copy);
    refreshAll();
    selectSlide(state.selected + 1);
  }

  /* ---------------- 全局设置 ---------------- */
  function applyGlobalSettings() {
    document.documentElement.setAttribute('data-slidekit-theme', state.config.theme === 'light' ? 'light' : 'dark');
    deck.setBrand(state.config.brand || '');
    deck.setOption('transition', state.config.transition || 'fade');
    deck.setOption('footer', state.config.footer);
    deck.setOption('aspect', state.config.aspect);
    SlideKit.installFonts(state.config.fonts);
    renderFontOptions();
    const [aw, ah] = SlideKit.parseAspect(state.config.aspect);
    document.documentElement.style.setProperty('--sk-aspect-w', aw);
    document.documentElement.style.setProperty('--sk-aspect-h', ah);
    buildGlobalPanel();
  }
  /* Changing the page shape stretches percent-based objects. To keep circles round and squares
     square, every object keeps its real proportions around its own center: it is narrowed or
     shortened (never enlarged) and nudged back inside the page. Lines with explicit end points
     keep their points; template part offsets are already relative to the slide and are left alone. */
  function keepProportions([w0, h0], [w1, h1]) {
    // A box of w% × h% has real aspect (w*w0)/(h*h0) before, (w*w1)/(h*h1) after.
    const k = (w0 / h0) / (w1 / h1); // factor to apply to w (or 1/k to h) to restore the old aspect
    if (Math.abs(k - 1) < 1e-6) return;
    const fix = obj => {
      if (!obj || obj.type === 'line' || !Number.isFinite(obj.w ?? 30)) return;
      const w = obj.w ?? 30, h = obj.h ?? 20, x = obj.x ?? 10, y = obj.y ?? 10;
      const cx = x + w / 2, cy = y + h / 2;
      let nw = w, nh = h;
      if (k < 1) nw = w * k; else nh = h / k;
      const round = v => Math.round(v * 1000) / 1000;
      obj.w = round(Math.max(1, nw)); obj.h = round(Math.max(1, nh));
      obj.x = round(Math.min(Math.max(0, cx - obj.w / 2), 100 - obj.w));
      obj.y = round(Math.min(Math.max(0, cy - obj.h / 2), 100 - obj.h));
    };
    for (const s of state.config.slides) (s.objects || []).forEach(fix);
    for (const m of state.config.masters || []) (m.objects || []).forEach(fix);
  }
  function buildGlobalPanel() {
    const g = $('#globalPanel');
    g.replaceChildren();
    g.append(fieldRow('演示名称', textInput(state.config.brand, '', v => { state.config.brand = v; deck.setBrand(v); checkpoint(); })));
    g.append(fieldRow('主题', selectInput(state.config.theme, ['dark', 'light'], { dark: '深色', light: '浅色' }, v => {
      state.config.theme = v;
      document.documentElement.setAttribute('data-slidekit-theme', v);
      updateRibbon();
      checkpoint();
    })));
    g.append(fieldRow('页面比例', selectInput(typeof state.config.aspect === 'string' ? state.config.aspect : '16:9', ['16:9', '16:10', '4:3', 'a4', '1:1', '9:16'],
      { '16:9': '宽屏 16:9', '16:10': '16:10', '4:3': '标准 4:3', a4: 'A4 横向', '1:1': '方形 1:1', '9:16': '竖屏 9:16' }, v => {
        const before = SlideKit.parseAspect(state.config.aspect);
        if (v === '16:9') delete state.config.aspect; else state.config.aspect = v;
        if (keepShapes.checked) keepProportions(before, SlideKit.parseAspect(state.config.aspect));
        applyGlobalSettings();
        refreshAll();
      })));
    const keepShapes = el('input');
    keepShapes.type = 'checkbox';
    keepShapes.checked = true;
    g.append(fieldRow('切换比例时保持对象形状', keepShapes));
    g.append(fieldRow('全局切换', selectInput(state.config.transition, TRANSITIONS, TRANS_NAMES, v => {
      state.config.transition = v;
      deck.setOption('transition', v);
      checkpoint();
    })));
    const auto = el('details', 'ed-autoplay');
    auto.append(el('summary', null, '自动放映'));
    const enabled = el('input');
    enabled.type = 'checkbox';
    enabled.checked = !!state.config.autoplay;
    const settings = el('div');
    function renderAutoOptions() {
      settings.replaceChildren();
      const config = state.config.autoplay;
      if (!config) return;
      settings.append(timing(config, 'slideDelayMs', '默认每页停留（毫秒）', '3500', checkpoint, 100, 600000),
        timing(config, 'stepDelayMs', '单击动画组间隔（毫秒）', '700', checkpoint, 100, 600000));
      const loop = el('input');
      loop.type = 'checkbox';
      loop.checked = config.loop === true;
      loop.addEventListener('change', () => { config.loop = loop.checked; checkpoint(); });
      settings.append(fieldRow('循环放映', loop));
    }
    enabled.addEventListener('change', () => {
      if (enabled.checked) state.config.autoplay = {};
      else delete state.config.autoplay;
      renderAutoOptions(); checkpoint(); buildPanel();
    });
    auto.append(fieldRow('启用自动放映', enabled), settings);
    renderAutoOptions();
    g.append(auto);
    const foot = el('details', 'ed-footer-settings');
    foot.append(el('summary', null, '页眉页脚与页码'));
    const footer = () => state.config.footer || (state.config.footer = {});
    const saveFooter = () => {
      const f = state.config.footer;
      if (f) for (const key of Object.keys(f)) if (f[key] === '' || f[key] === false) delete f[key];
      if (f && !Object.keys(f).length) delete state.config.footer;
      deck.setOption('footer', state.config.footer);
      checkpoint();
    };
    const check = (label, key) => {
      const box = el('input');
      box.type = 'checkbox';
      box.checked = state.config.footer?.[key] === true;
      box.addEventListener('change', () => { footer()[key] = box.checked; saveFooter(); });
      return fieldRow(label, box);
    };
    foot.append(
      fieldRow('页眉文字', textInput(state.config.footer?.header, '留空不显示', v => { footer().header = v; saveFooter(); })),
      fieldRow('页脚文字', textInput(state.config.footer?.footer, '留空不显示', v => { footer().footer = v; saveFooter(); })),
      check('显示页码', 'pageNumber'),
      fieldRow('页码格式', selectInput(state.config.footer?.numberFormat || 'total', ['total', 'plain', 'pad', 'cn', 'en'],
        { total: '3 / 12', plain: '3', pad: '03', cn: '第 3 页', en: 'Page 3' }, v => { footer().numberFormat = v === 'total' ? '' : v; saveFooter(); })),
      fieldRow('页码位置', selectInput(state.config.footer?.numberPosition || 'br', ['br', 'bc', 'bl', 'tr', 'tl'],
        { br: '右下', bc: '底部居中', bl: '左下（与页脚文字同侧时请改位置）', tr: '右上', tl: '左上' }, v => { footer().numberPosition = v === 'br' ? '' : v; saveFooter(); })),
      fieldRow('页码样式', selectInput(state.config.footer?.numberStyle || 'plain', ['plain', 'badge'], { plain: '文字', badge: '圆角标签' }, v => { footer().numberStyle = v === 'plain' ? '' : v; saveFooter(); })),
      fieldRow('页码字号（设计像素，留空默认）', textInput(state.config.footer?.numberSize ?? '', '默认', v => { const n = Number(v); if (v.trim() && Number.isFinite(n)) footer().numberSize = Math.min(60, Math.max(8, n)); else delete footer().numberSize; saveFooter(); })),
      fieldRow('页码颜色', textInput(state.config.footer?.numberColor, '跟随主题，如 #75e6ff', v => { footer().numberColor = v.trim(); saveFooter(); })),
      check('显示今天日期', 'date'), check('页脚显示章节名', 'showSection'), check('封面页不显示', 'skipFirst'),
      el('p', 'canvas-help', '单页可在右栏勾选「本页隐藏页眉页脚」。章节在右栏「所属章节」设置。'),
    );
    g.append(foot);
  }

  /* ---------------- 导入导出 ---------------- */
  function updateExportCounts() {
    $('#slideCount').textContent = state.config.slides.length + ' 页';
  }

  function exportJSON() {
    canvasEditor.finishTextEdit();
    download((state.config.brand || 'deck') + '.slidekit.json', SlideKitMedia.externalJSON(state.config, 2), 'application/json');
    markExported();
  }

  /* Local references (relative paths, file:) are embedded on export; web addresses stay as links.
     First try to load each one relative to this page; whatever is left can come from a folder the
     author picks. Successfully embedded files also replace the reference in the open project. */
  const blobToDataURL = blob => new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = reject; r.readAsDataURL(blob); });
  const MEDIA_MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', svg: 'image/svg+xml',
    mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', m4v: 'video/mp4', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg', glb: 'model/gltf-binary', gltf: 'model/gltf+json' };
  const typedBlob = (blob, ref) => {
    const mime = MEDIA_MIME[ref.split(/[?#]/)[0].split('.').pop().toLowerCase()];
    return mime && blob.type !== mime ? new Blob([blob], { type: mime }) : blob;
  };
  async function fetchRef(ref) {
    try {
      const res = await fetch(new URL(ref, location.href));
      if (!res.ok) return null;
      return blobToDataURL(typedBlob(await res.blob(), ref));
    } catch (_) { return null; }
  }
  /* Asks for the folder holding missing files. The browser only opens a file picker from a
     direct click, so this is a dialog with its own button rather than a confirm(). */
  function pickFolder(missing) {
    return new Promise(resolve => {
      const dialog = el('dialog', 'import-report');
      dialog.setAttribute('aria-labelledby', 'bundleTitle');
      const title = el('h2', null, `${missing.length} 个引用文件需要定位`);
      title.id = 'bundleTitle';
      const list = el('ul');
      missing.slice(0, 8).forEach(ref => list.append(el('li', null, ref)));
      if (missing.length > 8) list.append(el('li', null, `…另 ${missing.length - 8} 个`));
      const input = el('input');
      Object.assign(input, { type: 'file', multiple: true, webkitdirectory: true });
      input.setAttribute('aria-label', '选择引用文件所在的文件夹');
      const choose = el('label', 'ed-btn primary');
      choose.append('选择所在文件夹', input);
      input.style.display = 'none';
      const skip = el('button', 'ed-btn', '保留原引用继续导出');
      skip.type = 'button';
      let files = [];
      input.addEventListener('change', () => { files = [...input.files]; dialog.close(); });
      skip.addEventListener('click', () => dialog.close());
      dialog.addEventListener('close', () => { dialog.remove(); resolve(files); });
      const actions = el('div', 'canvas-buttons');
      actions.append(choose, skip);
      dialog.append(title, el('p', 'canvas-help', '浏览器不能直接读取电脑上的文件。选择这些文件所在的文件夹（通常是工程所在的文件夹），即可把它们嵌入导出的 HTML。'), list, actions);
      document.body.append(dialog);
      dialog.showModal();
    });
  }
  // Match a reference against picked files by the longest matching path tail.
  function fileFor(files, ref) {
    const parts = decodeURI(ref.replace(/^file:\/\/\/?/i, '').split(/[?#]/)[0]).replace(/\\/g, '/').split('/').filter(p => p && p !== '.' && p !== '..');
    let best = null, score = 0;
    for (const f of files) {
      const path = (f.webkitRelativePath || f.name).split('/');
      let k = 0;
      while (k < parts.length && k < path.length && parts[parts.length - 1 - k] === path[path.length - 1 - k]) k++;
      if (k > score) { score = k; best = f; }
    }
    return best;
  }
  async function embedLocalRefs() {
    const refs = SlideKitPortable.localRefs(state.config);
    if (!refs.length) return true;
    draftMessage.textContent = `正在打包 ${refs.length} 个引用文件…`;
    let { config, missing } = await SlideKitPortable.bundle(state.config, fetchRef);
    if (missing.length) {
      const files = await pickFolder(missing);
      if (files.length) ({ config, missing } = await SlideKitPortable.bundle(config, async ref => {
        const f = fileFor(files, ref);
        return f ? blobToDataURL(typedBlob(f, ref)) : null;
      }));
    }
    // Keep the embedded copies in the project, so the next export doesn't ask again.
    state.config = config;
    refreshAll();
    buildPanel();
    draftMessage.textContent = missing.length ? `已打包引用文件，${missing.length} 个未找到，保留原引用` : '引用文件已全部嵌入';
    return true;
  }

  /* Before sharing a file that has speaker notes, ask how to handle them: keep them readable,
     protect them with a password, or leave them out. The choice can be remembered per project. */
  function askNotes() {
    const hasNotes = state.config.slides.some(s => s.notes);
    if (!hasNotes) return Promise.resolve({ mode: 'keep' });
    if (state.config.notesExport === 'keep') return Promise.resolve({ mode: 'keep' });
    return new Promise(resolve => {
      const dialog = el('dialog', 'import-report notes-dialog');
      dialog.setAttribute('aria-labelledby', 'notesTitle');
      const title = el('h2', null, '演讲者备注怎么处理？');
      title.id = 'notesTitle';
      const pass = el('input', 'sk-input');
      Object.assign(pass, { type: 'password', placeholder: '设置备注密码', autocomplete: 'new-password' });
      pass.setAttribute('aria-label', '备注密码');
      const status = el('p', 'canvas-help');
      status.setAttribute('role', 'status');
      const remember = el('input');
      remember.type = 'checkbox';
      const btn = (label, run, primary) => { const b = el('button', 'ed-btn' + (primary ? ' primary' : ''), label); b.type = 'button'; b.addEventListener('click', run); return b; };
      let result = null;
      const done = value => { result = value; dialog.close(); };
      const actions = el('div', 'canvas-buttons');
      actions.append(
        btn('加密备注后导出', () => { if (pass.value.length < 4) { status.textContent = '密码至少 4 个字符。'; pass.focus(); return; } done({ mode: 'lock', password: pass.value }); }, true),
        btn('不带备注导出', () => done({ mode: 'strip' })),
        btn('保留备注（可读）', () => { if (remember.checked) { state.config.notesExport = 'keep'; checkpoint(); } done({ mode: 'keep' }); }),
        btn('取消', () => done(null)),
      );
      const rememberRow = el('label', 'ribbon-check');
      rememberRow.append(remember, '保留备注时，本工程以后不再询问');
      dialog.append(title,
        el('p', 'canvas-help', '导出的 HTML 会分享给别人。备注可以加密：放映和编辑时输入密码才能看到；密码不会保存在文件里，忘记后无法恢复。'),
        fieldRow('备注密码', pass), status, rememberRow, actions);
      dialog.addEventListener('close', () => { dialog.remove(); resolve(result); });
      document.body.append(dialog);
      dialog.showModal();
      pass.focus();
    });
  }
  async function exportHTML() {
    canvasEditor.finishTextEdit();
    const notes = await askNotes();
    if (!notes) return;
    await embedLocalRefs();
    let config = state.config;
    if (notes.mode === 'lock') {
      try { config = await SlideKitPortable.lockNotes(config, notes.password); }
      catch (err) { alert('加密失败：' + err.message); return; }
    }
    download((state.config.brand || 'deck') + '.html', SlideKitPortable.build(SlideKitMedia.externalize(config), SlideKitAssets, { stripNotes: notes.mode === 'strip' }), 'text/html');
    // A copy without readable notes can't restore the full project; keep the draft marked unexported.
    if (notes.mode === 'keep') markExported();
  }

  async function importPPTX(file) {
    if (dirty && !confirm('打开 PPTX 会替换当前编辑内容（可撤销）。继续？')) return;
    draftMessage.textContent = `正在读取 ${file.name}…`;
    try {
      const { config, warnings } = await SlideKitPPTX.read(await file.arrayBuffer(), { name: file.name });
      canvasEditor.clearTextBrush();
      state.config = config;
      state.selected = 0;
      applyGlobalSettings();
      refreshAll();
      selectSlide(0);
      draftMessage.textContent = `已导入 ${config.slides.length} 页 · ${file.name}`;
      showImportReport(file.name, config.slides.length, warnings);
    } catch (err) {
      draftMessage.textContent = '';
      alert('PPTX 导入失败：' + err.message);
    }
  }
  function showImportReport(name, count, warnings) {
    const dialog = el('dialog', 'import-report');
    dialog.setAttribute('aria-labelledby', 'importReportTitle');
    const title = el('h2', null, `已导入 ${count} 页`);
    title.id = 'importReportTitle';
    dialog.append(title, el('p', 'canvas-help', `${name} 的每一页都转换为自由画布，可直接拖动和编辑。`));
    if (warnings.length) {
      dialog.append(el('p', 'field-label', '需要留意：'));
      const list = el('ul');
      for (const w of warnings) list.append(el('li', null, w));
      dialog.append(list);
    }
    const ok = el('button', 'ed-btn primary', '知道了');
    ok.type = 'button';
    ok.addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => dialog.remove());
    dialog.append(ok);
    document.body.append(dialog);
    dialog.showModal();
    ok.focus();
  }

  /* A file with encrypted notes: ask for the password; without it the notes stay out of the editor. */
  async function openLockedNotes(data) {
    if (!data?.lockedNotes) return data;
    for (;;) {
      const pass = prompt('此工程的演讲者备注已加密。输入密码以编辑备注（取消则不带备注打开）：');
      if (!pass) { const { lockedNotes: _l, ...rest } = data; return rest; }
      try { return await SlideKitPortable.unlockNotes(data, pass); }
      catch (err) { alert(err.message); }
    }
  }
  function importProject(file) {
    if (/\.pptx$/i.test(file.name)) { importPPTX(file); return; }
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        let data = /\.html?$/i.test(file.name) ? SlideKitPortable.readHTML(reader.result) : JSON.parse(reader.result);
        data = await openLockedNotes(data);
        if (!Array.isArray(data?.slides) || !data.slides.length) throw new Error('缺少非空 slides 数组');
        if (data.masters != null && (!Array.isArray(data.masters) || data.masters.some(m => !m || typeof m.id !== 'string' || !Array.isArray(m.objects)))) {
          throw new Error('母版必须包含 ID 和对象数组');
        }
        if (data.slides.some(s => !s || !Object.hasOwn(LAYOUT_META, s.type) ||
          ((s.type === 'canvas' || s.objects != null) && (!Array.isArray(s.objects) || s.objects.some(o => !o || typeof o !== 'object' ||
            (o.effects != null && (!Array.isArray(o.effects) || o.effects.some(effect => !effect || typeof effect.anim !== 'string')))))))) {
          throw new Error('存在未知版式或无效的画布对象');
        }
        if (data.slides.some(s => s.type === 'custom' && s.html) &&
          !confirm('此工程包含自定义 HTML，可能执行网页代码。仅在信任来源时继续打开。')) return;
        canvasEditor.clearTextBrush();
        state.config = data;
        state.selected = 0;
        applyGlobalSettings();
        refreshAll();
        selectSlide(0);
      } catch (err) { alert('导入失败：' + err.message); }
    };
    reader.readAsText(file);
  }

  /* ---------------- 顶栏按钮 ---------------- */
  $('#btnAdd').addEventListener('click', () => {
    // 打开版式选择菜单
    const menu = $('#layoutMenu');
    menu.classList.toggle('open');
  });
  $$('#layoutMenu [data-layout]').forEach(btn => {
    btn.addEventListener('click', () => {
      addSlide(btn.dataset.layout);
      $('#layoutMenu').classList.remove('open');
    });
  });
  document.addEventListener('click', e => {
    if (!e.target.closest('#btnAdd') && !e.target.closest('#layoutMenu')) $('#layoutMenu').classList.remove('open');
  });
  $('#btnDup').addEventListener('click', duplicateSlide);
  $('#btnPresent').addEventListener('click', () => openPresent());
  $('#btnExportHTML').addEventListener('click', exportHTML);
  const fileMenu = $('.ed-file-menu');
  $('#btnOpenProject').addEventListener('click', () => { fileMenu.open = false; $('#importFile').click(); });
  $('#btnExportViewOnly').addEventListener('click', async () => {
    fileMenu.open = false;
    canvasEditor.finishTextEdit();
    await embedLocalRefs();
    const html = SlideKitPortable.build(SlideKitMedia.externalize(state.config), SlideKitAssets, { stripNotes: true, viewOnly: true });
    download((state.config.brand || 'deck') + '-仅放映.html', html, 'text/html');
  });
  $('#btnExportAudience').addEventListener('click', async () => {
    fileMenu.open = false;
    canvasEditor.finishTextEdit();
    await embedLocalRefs();
    const html = SlideKitPortable.build(SlideKitMedia.externalize(state.config), SlideKitAssets, { stripNotes: true });
    download((state.config.brand || 'deck') + '-无备注.html', html, 'text/html');
    // This copy cannot recover the full project, so keep its dirty state.
  });
  $('#btnExportPDF').addEventListener('click', () => {
    fileMenu.open = false;
    canvasEditor.finishTextEdit();
    const dialog = el('dialog', 'import-report pdf-dialog');
    dialog.setAttribute('aria-labelledby', 'pdfTitle');
    const title = el('h2', null, '导出 PDF / 打印讲义');
    title.id = 'pdfTitle';
    const layout = selectInput('slides', ['slides', 'handout2', 'handout3', 'handout6', 'notes'], {
      slides: '整页幻灯片（横向，每页一张）', handout2: '讲义 · 每页 2 张', handout3: '讲义 · 每页 3 张（带笔记线）', handout6: '讲义 · 每页 6 张', notes: '备注页（幻灯片 + 演讲者备注）',
    }, () => { });
    const range = selectInput('all', ['all', 'current', 'custom'], { all: '全部页面', current: `当前页（第 ${state.selected + 1} 页）`, custom: '指定页码' }, v => { custom.hidden = v !== 'custom'; });
    const custom = el('input', 'sk-input');
    Object.assign(custom, { type: 'text', placeholder: '如 1-3,5', hidden: true });
    custom.setAttribute('aria-label', '页码范围');
    const status = el('p', 'canvas-help');
    status.setAttribute('role', 'status');
    const save = el('button', 'ed-btn primary', '下载 PDF 文件');
    save.type = 'button';
    save.addEventListener('click', async () => {
      save.disabled = true;
      try {
        const { blob, pages } = await SlideKitPDF.download({ config: state.config, layout: layout.value,
          range: range.value === 'custom' ? custom.value : range.value, current: state.selected, onStatus: text => { status.textContent = text; } });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = (state.config.brand || 'deck') + '.pdf';
        dialog.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
        status.textContent = `已生成 ${pages} 页 PDF。`;
        setTimeout(() => dialog.close(), 600);
      } catch (err) { status.textContent = '生成失败：' + err.message; }
      finally { save.disabled = false; }
    });
    const go = el('button', 'ed-btn', '用打印窗口输出');
    const cancel = el('button', 'ed-btn', '取消');
    go.type = cancel.type = 'button';
    cancel.addEventListener('click', () => dialog.close());
    go.addEventListener('click', async () => {
      go.disabled = true;
      try {
        const result = await SlideKitPDF.open({ config: state.config, layout: layout.value,
          range: range.value === 'custom' ? custom.value : range.value, current: state.selected, onStatus: text => { status.textContent = text; } });
        status.textContent = `已生成 ${result.pages} 页。在打印窗口中选择「另存为 PDF」即可保存。`;
        dialog.close();
      } catch (err) { status.textContent = '生成失败：' + err.message; }
      finally { go.disabled = false; }
    });
    const actions = el('div', 'canvas-buttons');
    actions.append(save, go, cancel);
    dialog.append(title, fieldRow('输出版式', layout), fieldRow('页面范围', range), custom,
      el('p', 'canvas-help', '「下载 PDF 文件」直接生成 PDF，无需打印设置，文字可搜索、可复制。「用打印窗口输出」由浏览器排版，需在打印窗口里把边距设为「无」并勾选「背景图形」。动画按播放完成后的样子输出，3D 场景按初始视角截图，视频显示封面。'), status, actions);
    dialog.addEventListener('close', () => dialog.remove());
    document.body.append(dialog);
    dialog.showModal();
  });
  $('#btnExportJSON').addEventListener('click', () => { fileMenu.open = false; exportJSON(); });
  document.addEventListener('click', e => { if (!fileMenu.contains(e.target)) fileMenu.open = false; });
  const narrow = matchMedia('(max-width: 760px)');
  const paneButtons = { slides: $('#btnToggleSlides'), properties: $('#btnToggleProperties') };
  function togglePane(name, open) {
    $('.ed-main').classList.toggle('hide-' + name, !open);
    paneButtons[name].setAttribute('aria-expanded', String(open));
  }
  function resetPanes() { Object.keys(paneButtons).forEach(name => togglePane(name, !narrow.matches)); }
  for (const [name, button] of Object.entries(paneButtons)) button.addEventListener('click', () => {
    const open = button.getAttribute('aria-expanded') !== 'true';
    if (open && narrow.matches) Object.keys(paneButtons).forEach(other => { if (other !== name) togglePane(other, false); });
    togglePane(name, open);
  });
  narrow.addEventListener('change', resetPanes);
  resetPanes();
  $('#importFile').addEventListener('change', e => {
    if (e.target.files && e.target.files[0]) importProject(e.target.files[0]);
    e.target.value = '';
  });

  const ribbonTabs = $$('.ribbon-tabs [role="tab"]');
  function selectRibbon(tab, focus = false) {
    for (const button of ribbonTabs) {
      const active = button === tab;
      button.setAttribute('aria-selected', String(active));
      button.tabIndex = active ? 0 : -1;
      document.getElementById(button.getAttribute('aria-controls')).hidden = !active;
    }
    // The tab strip scrolls sideways on narrow screens; keep the active tab visible.
    tab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    if (focus) tab.focus();
  }
  ribbonTabs.forEach((tab, index) => {
    tab.addEventListener('click', () => selectRibbon(tab));
    tab.addEventListener('keydown', event => {
      const last = ribbonTabs.length - 1;
      const next = { ArrowLeft: (index + last) % (last + 1), ArrowRight: (index + 1) % (last + 1), Home: 0, End: last }[event.key];
      if (next == null) return;
      event.preventDefault(); selectRibbon(ribbonTabs[next], true);
    });
  });
  function updateRibbon() {
    const { hasSlide, count, locked, moves, units, grouped, textCount, textToggleStates, textChoiceStates, textFieldValues, textIndex, borderedIndex, hasTextFormatting } = canvasEditor.ribbonState();
    $('#ribbonGroup').disabled = locked || units < 2;
    $('#ribbonUngroup').disabled = locked || !grouped;
    const align = $('#ribbonAlign');
    const alignPage = $('#ribbonAlignPage');
    // One unit has nothing to align against, so it always aligns to the page.
    const toPage = units === 1 || alignPage.checked;
    alignPage.disabled = locked || units < 2;
    $$('[data-match-size]').forEach(button => { button.disabled = locked || count < 2; });
    align.disabled = locked || units < 1;
    align.querySelectorAll('option[value$=":space"]').forEach(option => { option.disabled = units < (toPage ? 2 : 3); });
    $('#ribbonAlignStatus').textContent = '';
    const text = canvasEditor.selectedText();
    const brushMode = canvasEditor.textBrushMode();
    const quickStyle = $('#ribbonTextQuickStyle');
    quickStyle.disabled = !textCount || locked || !!brushMode;
    $('#ribbonClearTextFormatting').disabled = quickStyle.disabled || !hasTextFormatting;
    $('#ribbonTextQuickStyleHint').textContent = count > 1 && !quickStyle.disabled ? `${textCount} 个文本框` : '';
    $$('[data-brush-mode]').forEach(button => {
      button.disabled = !text && !brushMode;
      button.setAttribute('aria-pressed', String(brushMode === button.dataset.brushMode));
    });
    const charBrush = canvasEditor.textBrushChars();
    $('#ribbonTextBrushHint').textContent = charBrush ? '已复制文字格式：双击文本框后选中文字即可刷上 · Esc 结束'
      : brushMode === 'continuous' ? '可选多个目标 · Esc 结束'
      : brushMode ? '选目标文本框 · Esc 取消' : '';
    for (const [id, key] of [['ribbonFontFamily', 'fontFamily'], ['ribbonTextBoxShadow', 'boxShadow'], ['ribbonTextBorderStyle', 'borderStyle']]) {
      const select = document.getElementById(id);
      const value = locked ? undefined : textFieldValues[key];
      select.disabled = quickStyle.disabled;
      select.value = value === null ? 'mixed' : (value ?? '');
    }
    for (const [id, key] of [
      ['ribbonFontSize', 'fontSize'], ['ribbonLineHeight', 'lineHeight'], ['ribbonLetterSpacing', 'letterSpacing'],
      ['ribbonTextPadding', 'padding'], ['ribbonTextCornerRadius', 'cornerRadius'], ['ribbonTextBorderWidth', 'borderWidth'],
    ]) {
      const input = document.getElementById(id);
      const value = locked ? undefined : textFieldValues[key];
      input.disabled = quickStyle.disabled || value === undefined;
      input.value = value ?? '';
      input.placeholder = value === null ? '混合' : '';
    }
    const objectStyle = index => {
      const node = index === undefined ? null : $(`#skEditorPreview .is-active .sk-object-text[data-object="${index}"]`);
      return node && getComputedStyle(node);
    };
    const style = !quickStyle.disabled && objectStyle(textIndex);
    const borderStyleComputed = !quickStyle.disabled && objectStyle(borderedIndex);
    for (const [suffix, key, computed, fallback] of [
      ['Color', 'color', style?.color, '#000000'],
      ['Fill', 'fill', textFieldValues.fill && style?.backgroundColor, '#ffffff'],
      ['BorderColor', 'borderColor', borderStyleComputed?.borderTopColor, '#000000'],
    ]) {
      const current = textFieldValues[key];
      const picker = $(`#ribbonText${suffix}`);
      picker.disabled = quickStyle.disabled || current === undefined;
      const mixed = !picker.disabled && current === null;
      const value = picker.disabled || mixed ? '' : computed || current;
      const rgb = value && /^rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)/.exec(value);
      picker.value = /^#[0-9a-f]{6}$/i.test(value) ? value
        : rgb ? '#' + rgb.slice(1, 4).map(channel => Number(channel).toString(16).padStart(2, '0')).join('') : fallback;
      $(`#ribbonApplyText${suffix}`).hidden = !mixed;
      $(`#ribbonText${suffix}Hint`).textContent = mixed ? '颜色混合' : '';
      if (key !== 'fill') $(`#ribbonResetText${suffix}`).disabled = picker.disabled || current === '';
    }
    const fillToggle = $('#ribbonToggleTextFill');
    const clearFill = textFieldValues.fill !== '' && textFieldValues.fill !== undefined;
    fillToggle.disabled = quickStyle.disabled;
    fillToggle.dataset.clear = String(clearFill);
    fillToggle.textContent = clearFill ? '无填充' : '应用填充';
    fillToggle.title = clearFill ? '移除文本框填充色' : '应用当前色块作为填充色';
    const textHint = $('#ribbonTextHint');
    textHint.hidden = !!text || !quickStyle.disabled || !!brushMode;
    // While characters are selected on the canvas, the character controls show and set only those.
    const part = canvasEditor.selectionFormat();
    $('#ribbonTextScope').textContent = part ? '仅设置选中的文字' : canvasEditor.editingText() ? '选中部分文字可单独设置格式' : '';
    if (part) {
      $$('[data-text-style]').forEach(button => { button.disabled = false; button.setAttribute('aria-pressed', part[button.dataset.textStyle]); });
      const size = $('#ribbonFontSize');
      size.disabled = false; size.value = part.fontSize ?? ''; size.placeholder = part.fontSize === null ? '混合' : '';
      const family = $('#ribbonFontFamily');
      family.disabled = false; family.value = part.fontFamily === null ? 'mixed' : part.fontFamily;
      const picker = $('#ribbonTextColor');
      picker.disabled = false;
      if (/^#[0-9a-f]{6}$/i.test(part.color || '')) picker.value = part.color;
      $('#ribbonTextColorHint').textContent = part.color === null ? '颜色混合' : '';
      $('#ribbonResetTextColor').disabled = false;
      $$('[data-text-script]').forEach(b => b.setAttribute('aria-pressed', String(part.script === b.dataset.textScript)));
      if (part.highlight) $('#ribbonHighlight').value = part.highlight;
    } else $$('[data-text-script]').forEach(b => b.setAttribute('aria-pressed', 'false'));
    $$('[data-text-style]').forEach(button => {
      button.disabled = quickStyle.disabled;
      button.setAttribute('aria-pressed', part ? part[button.dataset.textStyle] : locked ? 'false' : textToggleStates[button.dataset.textStyle]);
    });
    $$('[data-text-align], [data-text-list], [data-text-vertical]').forEach(button => {
      button.disabled = quickStyle.disabled;
      const { textAlign, textList, textVertical } = button.dataset;
      const paraAlign = canvasEditor.paragraphAlign();
      const pressed = textList ? textChoiceStates.listStyle[textList]
        : textVertical ? textChoiceStates.verticalAlign[textVertical]
        : paraAlign ? String(paraAlign === textAlign) : textChoiceStates.align[textAlign];
      button.setAttribute('aria-pressed', locked ? 'false' : pressed);
    });
    // Paragraph controls follow the caret's paragraph while editing.
    const para = canvasEditor.paragraphState();
    for (const [id, key] of [['ribbonParaSpace', 'spaceBefore'], ['ribbonParaIndent', 'indent']]) {
      const input = document.getElementById(id);
      input.disabled = !para;
      if (document.activeElement !== input) input.value = para?.[key] ?? '';
    }
    $('#ribbonParaFill').disabled = $('#ribbonParaFillClear').disabled = $('#ribbonParaBorder').disabled = $('#ribbonParaBorderColor').disabled = !para;
    $('#ribbonParaBorder').value = para?.border || '';
    if (para?.borderColor) $('#ribbonParaBorderColor').value = para.borderColor;
    if (para?.fill) $('#ribbonParaFill').value = para.fill;
    if (para?.lineHeight && document.activeElement !== $('#ribbonLineHeight')) { $('#ribbonLineHeight').disabled = false; $('#ribbonLineHeight').value = para.lineHeight; }
    // While editing, alignment applies to the current paragraph(s) only.
    if (canvasEditor.editingText() && !part) $('#ribbonTextScope').textContent = '选中部分文字可单独设置格式；对齐只作用于光标所在段落';
    $$('[data-insert]').forEach(button => { button.disabled = !hasSlide; });
    $$('[data-arrange]').forEach(button => { button.disabled = locked || !count || !moves[button.dataset.arrange]; });
    $('#ribbonLayers').disabled = !hasSlide;
    $('#ribbonLock').disabled = !count;
    $('#ribbonLock').textContent = locked ? '解锁对象' : '锁定对象';
    const slideObjects = state.config.slides[state.selected]?.objects || [];
    const anyShown = canvasEditor.selectedIndexList().some(i => slideObjects[i]?.hidden !== true);
    $('#ribbonHide').disabled = !count || locked;
    $('#ribbonHide').textContent = count && !anyShown ? '显示对象' : '隐藏对象';
    const shape = canvasEditor.shapeState();
    const shapeOff = !shape.count;
    const { fill, strokeStyle, strokeWidth, strokeColor } = shape.values;
    const shapeFill = $('#ribbonShapeFill');
    shapeFill.disabled = shapeOff;
    if (/^#[0-9a-f]{6}$/i.test(fill)) shapeFill.value = fill;
    $('#ribbonShapeNoFill').disabled = shapeOff || fill === 'none';
    $('#ribbonShapeThemeFill').disabled = shapeOff || fill === '';
    $('#ribbonShapeFillHint').textContent = !shapeOff && fill === null ? '颜色混合' : '';
    const strokeSelect = $('#ribbonShapeStrokeStyle');
    strokeSelect.disabled = shapeOff;
    strokeSelect.value = strokeStyle === null ? 'mixed' : strokeStyle ?? '';
    const strokeWidthInput = $('#ribbonShapeStrokeWidth');
    strokeWidthInput.disabled = strokeWidth === undefined;
    strokeWidthInput.value = strokeWidth ?? '';
    strokeWidthInput.placeholder = strokeWidth === null ? '混合' : '';
    const strokeColorInput = $('#ribbonShapeStrokeColor');
    strokeColorInput.disabled = strokeColor === undefined;
    if (/^#[0-9a-f]{6}$/i.test(strokeColor)) strokeColorInput.value = strokeColor;
    $('#ribbonShapeResetStroke').disabled = strokeColor === undefined || strokeColor === '';
    const { cornerRadius, boxShadow } = shape.values;
    const radiusInput = $('#ribbonShapeCornerRadius');
    radiusInput.disabled = cornerRadius === undefined;
    radiusInput.value = cornerRadius ?? '';
    radiusInput.placeholder = cornerRadius === null ? '混合' : '';
    const shadowSelect = $('#ribbonShapeShadow');
    shadowSelect.disabled = shapeOff;
    shadowSelect.value = boxShadow === null ? 'mixed' : boxShadow ?? '';
    $('#ribbonShapeHint').hidden = !shapeOff;
    const image = canvasEditor.imageState();
    const iv = image.values;
    $$('[data-image-fit]').forEach(button => {
      button.disabled = !image.count;
      button.setAttribute('aria-pressed', !image.count ? 'false' : iv.fit === null ? 'mixed' : String(iv.fit === button.dataset.imageFit));
    });
    for (const [id, key] of [['ribbonImageCornerRadius', 'cornerRadius'], ['ribbonImageStrokeWidth', 'strokeWidth']]) {
      const input = document.getElementById(id);
      input.disabled = iv[key] === undefined;
      input.value = iv[key] ?? '';
      input.placeholder = iv[key] === null ? '混合' : '';
    }
    const imageFocus = $('#ribbonImageFocus');
    imageFocus.disabled = iv.focus === undefined;
    imageFocus.value = iv.focus === null ? 'mixed' : iv.focus ?? 'center';
    const imageStroke = $('#ribbonImageStrokeStyle');
    imageStroke.disabled = !image.count;
    imageStroke.value = iv.strokeStyle === null ? 'mixed' : iv.strokeStyle ?? '';
    const imageStrokeColor = $('#ribbonImageStrokeColor');
    imageStrokeColor.disabled = iv.strokeColor === undefined;
    if (/^#[0-9a-f]{6}$/i.test(iv.strokeColor)) imageStrokeColor.value = iv.strokeColor;
    $('#ribbonImageHint').hidden = !!image.count;
    for (const [id, key] of [['ribbonImageBrightness', 'brightness'], ['ribbonImageContrast', 'contrast']]) {
      const input = document.getElementById(id);
      input.disabled = !image.count;
      input.value = iv[key] ?? '';
      input.placeholder = iv[key] === null ? '混合' : '';
    }
    const imageFilter = $('#ribbonImageFilter');
    imageFilter.disabled = !image.count;
    imageFilter.value = iv.filter === null ? 'mixed' : iv.filter ?? '';
    $('#ribbonImageReset').disabled = !image.count;
    const imageMask = $('#ribbonImageMask');
    imageMask.disabled = !image.count;
    imageMask.value = iv.mask === null ? 'mixed' : iv.mask ?? '';
    const crop = $('#ribbonImageCrop');
    crop.disabled = image.count !== 1 || count !== 1;
    crop.setAttribute('aria-pressed', String(canvasEditor.isCropping()));
    const grad = canvasEditor.gradientState();
    const gradButton = $('#ribbonGradient');
    gradButton.disabled = !grad.count;
    gradButton.setAttribute('aria-pressed', grad.gradient === undefined ? 'mixed' : String(!!grad.gradient));
    for (const id of ['ribbonGradientFrom', 'ribbonGradientTo', 'ribbonGradientAngle']) document.getElementById(id).disabled = !grad.count;
    if (grad.gradient) {
      $('#ribbonGradientFrom').value = grad.gradient.from;
      $('#ribbonGradientTo').value = grad.gradient.to;
      $('#ribbonGradientAngle').value = grad.gradient.type === 'radial' ? 'radial' : String(grad.gradient.angle);
    }
    const flippable = canvasEditor.selectedIndexList().some(i => slideObjects[i] && slideObjects[i].type !== 'text');
    $$('[data-flip]').forEach(button => { button.disabled = locked || !flippable; });
    const opacity = canvasEditor.selectionOpacity();
    const opacitySlider = $('#ribbonOpacity');
    const opacityValue = $('#ribbonOpacityValue');
    opacitySlider.disabled = opacityValue.disabled = !count || locked;
    opacitySlider.value = opacity ?? 100;
    opacityValue.value = opacity ?? '';
    opacityValue.placeholder = opacity === null ? '混合' : '';
    $('#ribbonAnimationSettings').disabled = count !== 1 || locked;
    for (const id of ['ribbonReplay', 'ribbonNotes', 'ribbonPresent']) document.getElementById(id).disabled = !hasSlide;
  }
  function revealPanel(name, target) {
    if (narrow.matches) togglePane(name === 'slides' ? 'properties' : 'slides', false);
    togglePane(name, true);
    if (!target) return;
    for (let node = target; node && !node.classList.contains('ed-main'); node = node.parentElement) {
      if (node.tagName === 'DETAILS') node.open = true;
    }
    target.scrollIntoView({ block: 'nearest' });
    (target.matches('details') ? target.querySelector('summary') : target)?.focus({ preventScroll: true });
  }
  $$('[data-insert]').forEach(button => button.addEventListener('click', () => {
    const type = button.dataset.insert;
    overlayPanelOpen = true;
    canvasEditor.insertObject(type, button.dataset.preset);
    if (type === 'image') revealPanel('properties', panelEl.querySelector('input[type="file"]'));
    else if (!narrow.matches) togglePane('properties', true);
  }));
  /* ---- Fonts beyond the four built-in stacks ---- */
  function customFontNames() {
    const names = new Set((state.config.fonts || []).map(f => f.name));
    const scan = obj => { if (SlideKit.isCustomFont(obj?.fontFamily)) names.add(obj.fontFamily); for (const r of obj?.runs || []) if (SlideKit.isCustomFont(r.fontFamily)) names.add(r.fontFamily); };
    for (const s of state.config.slides) (s.objects || []).forEach(scan);
    for (const m of state.config.masters || []) (m.objects || []).forEach(scan);
    return [...names].sort();
  }
  function renderFontOptions() {
    const group = $('#ribbonCustomFonts');
    group.replaceChildren(...customFontNames().map(name => Object.assign(el('option', null, name + ((state.config.fonts || []).some(f => f.name === name) ? ' · 已嵌入' : '')), { value: name })));
    group.hidden = !group.children.length;
  }
  function addFontDialog() {
    return new Promise(resolve => {
      const dialog = el('dialog', 'import-report');
      dialog.setAttribute('aria-labelledby', 'fontTitle');
      const title = el('h2', null, '添加字体');
      title.id = 'fontTitle';
      const name = el('input', 'sk-input');
      Object.assign(name, { type: 'text', placeholder: '如：思源宋体、Microsoft YaHei' });
      const file = el('input');
      Object.assign(file, { type: 'file', accept: '.woff2,.woff,.ttf,.otf,font/woff2,font/woff,font/ttf,font/otf' });
      const status = el('p', 'canvas-help');
      status.setAttribute('role', 'status');
      let result = null;
      const ok = el('button', 'ed-btn primary', '添加'), cancel = el('button', 'ed-btn', '取消');
      ok.type = cancel.type = 'button';
      cancel.addEventListener('click', () => dialog.close());
      ok.addEventListener('click', async () => {
        const n = name.value.trim() || (file.files[0]?.name || '').replace(/\.[^.]+$/, '');
        if (!SlideKit.isCustomFont(n)) { status.textContent = '请填写字体名称（不超过 60 个字符）。'; return; }
        const f = file.files[0];
        if (f) {
          if (f.size > 15 * 1024 * 1024) { status.textContent = '字体文件需小于 15 MB（中文字体可先精简字符或转为 woff2）。'; return; }
          const type = { woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf', otf: 'font/otf' }[f.name.split('.').pop().toLowerCase()] || 'font/ttf';
          const data = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(String(fr.result).replace(/^data:[^;]*;/, `data:${type};`)); fr.readAsDataURL(f); });
          state.config.fonts = [...(state.config.fonts || []).filter(x => x.name !== n), { name: n, data }];
          SlideKit.installFonts(state.config.fonts);
        }
        result = n;
        dialog.close();
      });
      const actions = el('div', 'canvas-buttons');
      actions.append(ok, cancel);
      dialog.append(title, el('p', 'canvas-help', '可填写电脑上已安装的字体名称；若要别人打开时也能看到，请同时选择字体文件，它会嵌入导出的 HTML（会增大文件）。'),
        fieldRow('字体名称', name), fieldRow('字体文件（可选）', file), status, actions);
      dialog.addEventListener('close', () => { dialog.remove(); resolve(result); });
      document.body.append(dialog);
      dialog.showModal();
      name.focus();
    });
  }
  $('#ribbonFontFamily').addEventListener('change', async e => {
    const select = e.currentTarget;
    if (select.value !== '__add') return;
    e.stopImmediatePropagation();
    const name = await addFontDialog();
    renderFontOptions();
    if (name) canvasEditor.formatText('fontFamily', name);
    updateRibbon();
  }, { capture: true });
  $$('[data-text-script]').forEach(button => button.addEventListener('click', () => {
    if (!canvasEditor.selectionFormat()) { alert('请先双击文本框，并选中要设为上标或下标的文字。'); return; }
    canvasEditor.formatText('script', button.dataset.textScript);
  }));
  $('#ribbonHighlight').addEventListener('change', e => { if (canvasEditor.selectionFormat()) canvasEditor.formatText('highlight', e.currentTarget.value); else alert('请先双击文本框，并选中要高亮的文字。'); });
  $('#ribbonHighlightClear').addEventListener('click', () => canvasEditor.formatText('highlight', ''));
  $('#ribbonTextLink').addEventListener('click', () => {
    const part = canvasEditor.selectionFormat();
    if (!part) { alert('请先双击文本框，并选中要加链接的文字。'); return; }
    const value = prompt('链接到：网址（https://…），或 slide:页码（如 slide:3），或 next / prev。留空则移除链接。', part.link || 'https://');
    if (value === null) return;
    const v = value.trim();
    if (v && !/^(https?:\/\/\S+|mailto:\S+|slide:\d{1,4}|next|prev|first|last)$/i.test(v)) { alert('链接格式不正确。'); return; }
    canvasEditor.formatText('link', v);
  });
  $('#ribbonMoreDiagrams').addEventListener('change', e => {
    const preset = e.currentTarget.value;
    e.currentTarget.value = '';
    if (!preset) return;
    overlayPanelOpen = true;
    canvasEditor.insertObject('diagram', preset);
  });
  $('#ribbonMoreShapes').addEventListener('change', e => {
    const preset = e.currentTarget.value;
    e.currentTarget.value = '';
    if (!preset) return;
    overlayPanelOpen = true;
    canvasEditor.insertObject('shape', preset);
  });
  $$('[data-arrange]').forEach(button => button.addEventListener('click', () => canvasEditor.moveSelectedLayers(button.dataset.arrange)));
  $('#ribbonLayers').addEventListener('click', () => {
    overlayPanelOpen = true;
    canvasEditor.openLayers(); buildPanel();
    revealPanel('properties', $('.canvas-layers', panelEl));
  });
  $('#ribbonLock').addEventListener('click', () => canvasEditor.toggleLock());
  $('#ribbonHide').addEventListener('click', () => canvasEditor.toggleHidden());
  $('#ribbonShapeFill').addEventListener('change', e => canvasEditor.setShapeField('fill', e.currentTarget.value));
  $('#ribbonShapeNoFill').addEventListener('click', () => canvasEditor.setShapeField('fill', 'none'));
  $('#ribbonShapeThemeFill').addEventListener('click', () => canvasEditor.setShapeField('fill', ''));
  $('#ribbonShapeStrokeStyle').addEventListener('change', e => canvasEditor.setShapeField('strokeStyle', e.currentTarget.value));
  $('#ribbonShapeStrokeColor').addEventListener('change', e => canvasEditor.setShapeField('strokeColor', e.currentTarget.value));
  $('#ribbonShapeResetStroke').addEventListener('click', () => canvasEditor.setShapeField('strokeColor', ''));
  $('#ribbonShapeStrokeWidth').addEventListener('change', e => {
    const input = e.currentTarget;
    if (input.value !== '' && input.validity.valid) canvasEditor.setShapeField('strokeWidth', input.valueAsNumber);
    updateRibbon();
  });
  $('#ribbonShapeStrokeWidth').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } });
  $('#ribbonShapeShadow').addEventListener('change', e => canvasEditor.setShapeField('boxShadow', e.currentTarget.value));
  $('#ribbonShapeCornerRadius').addEventListener('change', e => {
    const input = e.currentTarget;
    if (input.value !== '' && input.validity.valid) canvasEditor.setShapeField('cornerRadius', input.valueAsNumber);
    updateRibbon();
  });
  $('#ribbonShapeCornerRadius').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } });
  $$('[data-flip]').forEach(button => button.addEventListener('click', () => canvasEditor.flipSelection(button.dataset.flip)));
  $('#ribbonOpacity').addEventListener('input', e => {
    canvasEditor.previewOpacity(e.currentTarget.valueAsNumber);
    $('#ribbonOpacityValue').value = e.currentTarget.value;
  });
  $('#ribbonOpacity').addEventListener('change', e => { canvasEditor.setOpacity(e.currentTarget.valueAsNumber); updateRibbon(); });
  $('#ribbonOpacityValue').addEventListener('change', e => {
    const input = e.currentTarget;
    if (input.value !== '' && input.validity.valid) canvasEditor.setOpacity(input.valueAsNumber);
    updateRibbon();
  });
  $('#ribbonOpacityValue').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } });
  $('#ribbonGroup').addEventListener('click', () => canvasEditor.groupObjects(true));
  $('#ribbonUngroup').addEventListener('click', () => canvasEditor.groupObjects(false));
  $('#ribbonAlign').addEventListener('change', event => {
    const input = event.currentTarget;
    if (!input.value) return;
    const [axis, mode] = input.value.split(':');
    input.value = '';
    const toPage = canvasEditor.ribbonState().units === 1 || $('#ribbonAlignPage').checked;
    const result = canvasEditor.alignObjects(axis, mode, toPage);
    $('#ribbonAlignStatus').textContent = result !== false ? ''
      : toPage ? '对象总尺寸超过页面，无法等距分布。' : '空间不足，请拉开最外侧对象。';
  });
  $('#ribbonAlignPage').addEventListener('change', () => updateRibbon());
  $$('[data-image-fit]').forEach(button => button.addEventListener('click', () => canvasEditor.setImageField('fit', button.dataset.imageFit)));
  $('#ribbonImageFocus').addEventListener('change', e => canvasEditor.setImageField('focus', e.currentTarget.value));
  $('#ribbonImageStrokeStyle').addEventListener('change', e => canvasEditor.setImageField('strokeStyle', e.currentTarget.value));
  $('#ribbonImageStrokeColor').addEventListener('change', e => canvasEditor.setImageField('strokeColor', e.currentTarget.value));
  for (const [id, key] of [['ribbonImageCornerRadius', 'cornerRadius'], ['ribbonImageStrokeWidth', 'strokeWidth']]) {
    const input = document.getElementById(id);
    input.addEventListener('change', () => {
      if (input.value !== '' && input.validity.valid) canvasEditor.setImageField(key, input.valueAsNumber);
      updateRibbon();
    });
    input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); input.blur(); } });
  }
  $$('[data-match-size]').forEach(button => button.addEventListener('click', () => canvasEditor.matchSize(button.dataset.matchSize)));
  $('#ribbonTextQuickStyle').addEventListener('change', event => {
    const input = event.currentTarget;
    const style = input.value;
    input.value = '';
    canvasEditor.applyTextStyle(style);
  });
  $('#ribbonClearTextFormatting').addEventListener('click', canvasEditor.clearTextFormatting);
  $$('[data-brush-mode]').forEach(button => button.addEventListener('click', () => canvasEditor.toggleTextBrush(button.dataset.brushMode)));
  $$('[data-text-style]').forEach(button => button.addEventListener('click', () => canvasEditor.formatText(button.dataset.textStyle)));
  $$('[data-text-align]').forEach(button => button.addEventListener('click', () => canvasEditor.formatText('align', button.dataset.textAlign)));
  $$('[data-text-vertical]').forEach(button => button.addEventListener('click', () => canvasEditor.formatText('verticalAlign', button.dataset.textVertical)));
  $$('[data-text-list]').forEach(button => button.addEventListener('click', () => canvasEditor.formatText('listStyle', button.dataset.textList)));
  for (const [id, key] of [
    ['ribbonFontSize', 'fontSize'], ['ribbonLineHeight', 'lineHeight'], ['ribbonLetterSpacing', 'letterSpacing'],
    ['ribbonTextPadding', 'padding'], ['ribbonTextBorderWidth', 'borderWidth'], ['ribbonTextCornerRadius', 'cornerRadius'],
  ]) {
    const input = document.getElementById(id);
    input.addEventListener('change', () => {
      if (input.validity.valid && input.value) canvasEditor.formatText(key, input.valueAsNumber);
      updateRibbon();
    });
    input.addEventListener('keydown', event => {
      if (event.key === 'Enter') { event.preventDefault(); input.blur(); }
    });
  }
  $('#ribbonFontFamily').addEventListener('change', e => { if (e.currentTarget.value !== '__add') canvasEditor.formatText('fontFamily', e.currentTarget.value); });
  for (const [suffix, key] of [['Color', 'color'], ['Fill', 'fill'], ['BorderColor', 'borderColor']]) {
    const picker = $(`#ribbonText${suffix}`);
    const apply = () => canvasEditor.formatText(key, picker.value);
    picker.addEventListener('change', apply);
    $(`#ribbonApplyText${suffix}`).addEventListener('click', apply);
  }
  $('#ribbonResetTextColor').addEventListener('click', () => canvasEditor.formatText('color', ''));
  $('#ribbonToggleTextFill').addEventListener('click', e => canvasEditor.formatText('fill', e.currentTarget.dataset.clear === 'true' ? '' : $('#ribbonTextFill').value));
  $('#ribbonTextBorderStyle').addEventListener('change', e => canvasEditor.formatText('borderStyle', e.currentTarget.value));
  $('#ribbonResetTextBorderColor').addEventListener('click', () => canvasEditor.formatText('borderColor', ''));
  $('#ribbonTextBoxShadow').addEventListener('change', e => canvasEditor.formatText('boxShadow', e.currentTarget.value));
  for (const [id, key] of [['ribbonParaSpace', 'spaceBefore'], ['ribbonParaIndent', 'indent']]) {
    const input = document.getElementById(id);
    input.addEventListener('change', () => { if (input.validity.valid) canvasEditor.formatText(key, input.value === '' ? '' : input.valueAsNumber); });
    input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); canvasEditor.formatText(key, input.value === '' ? '' : input.valueAsNumber); } });
  }
  $('#ribbonParaFill').addEventListener('change', e => canvasEditor.formatText('paraFill', e.currentTarget.value));
  $('#ribbonParaFillClear').addEventListener('click', () => canvasEditor.formatText('paraFill', ''));
  $('#ribbonParaBorder').addEventListener('change', e => canvasEditor.formatText('paraBorder', e.currentTarget.value));
  $('#ribbonParaBorderColor').addEventListener('change', e => canvasEditor.formatText('paraBorderColor', e.currentTarget.value));
  $('#ribbonTimeline').addEventListener('click', () => $('#btnTimeline').click());
  $('#ribbonAnimationSettings').addEventListener('click', () => revealPanel('properties', $('.canvas-tools .animation-fields', panelEl)));
  $('#ribbonReplay').addEventListener('click', () => { if (timeline.hidden) $('#btnTimeline').click(); deck.replay(); });
  $('#ribbonPresent').addEventListener('click', () => openPresent());
  $('#ribbonAutoplay').addEventListener('click', () => revealPanel('slides', $('.ed-autoplay')));
  $('#ribbonNotes').addEventListener('click', () => revealPanel('properties', $('#panel .speaker-notes textarea')));

  /* ---- 图片裁剪与调整 ---- */
  $('#ribbonImageCrop').addEventListener('click', () => canvasEditor.toggleCrop());
  $('#ribbonImageReset').addEventListener('click', () => canvasEditor.resetImageAdjustments());
  $('#ribbonImageFilter').addEventListener('change', e => canvasEditor.setImageField('filter', e.currentTarget.value));
  $('#ribbonImageMask').addEventListener('change', e => canvasEditor.setImageField('mask', e.currentTarget.value));
  for (const [id, key] of [['ribbonImageBrightness', 'brightness'], ['ribbonImageContrast', 'contrast']]) {
    const input = document.getElementById(id);
    input.addEventListener('change', () => {
      if (input.value !== '' && input.validity.valid) canvasEditor.setImageField(key, input.valueAsNumber);
      updateRibbon();
    });
    input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); input.blur(); } });
  }
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && canvasEditor.isCropping()) { e.preventDefault(); canvasEditor.toggleCrop(); }
  });

  /* ---- 渐变 ---- */
  function readGradient() {
    const dir = $('#ribbonGradientAngle').value;
    return { from: $('#ribbonGradientFrom').value, to: $('#ribbonGradientTo').value, angle: dir === 'radial' ? 0 : Number(dir), ...(dir === 'radial' ? { type: 'radial' } : {}) };
  }
  $('#ribbonGradient').addEventListener('click', () => {
    const { gradient } = canvasEditor.gradientState();
    canvasEditor.setGradient(gradient ? null : readGradient());
  });
  for (const id of ['ribbonGradientFrom', 'ribbonGradientTo', 'ribbonGradientAngle']) {
    document.getElementById(id).addEventListener('change', () => canvasEditor.setGradient(readGradient()));
  }

  /* ---- 视图：标尺、网格、参考线 ---- */
  function syncView() {
    canvasEditor.setView({ rulers: $('#viewRulers').checked, grid: $('#viewGrid').checked, snapGrid: $('#viewSnapGrid').checked, gridStep: Number($('#viewGridStep').value) });
  }
  for (const id of ['viewRulers', 'viewGrid', 'viewSnapGrid', 'viewGridStep']) document.getElementById(id).addEventListener('change', syncView);
  for (const [id, axis] of [['viewAddGuideX', 'x'], ['viewAddGuideY', 'y']]) $('#' + id).addEventListener('click', () => {
    const g = editorGuides(true);
    if (!g[axis].includes(50)) g[axis].push(50);
    editorGuides(true, true);
    canvasEditor.mark();
  });
  $('#viewClearGuides').addEventListener('click', () => {
    if (!state.config.guides) return;
    delete state.config.guides;
    checkpoint();
    canvasEditor.mark();
  });

  /* ---- 页眉页脚 ---- */
  $('#ribbonFooter').addEventListener('click', () => revealPanel('slides', $('.ed-footer-settings')));

  /* ---- 幻灯片浏览（缩略图网格） ---- */
  const sorter = $('#slideSorter');
  const sorterButton = $('#ribbonSorter');
  let sorterPick = new Set();
  sorterReady = true;
  function renderSorter() {
    if (sorter.hidden) return;
    sorter.replaceChildren();
    const help = el('p', 'canvas-help', '拖动缩略图排序；Ctrl/Shift 单击多选后可一起拖动；双击打开该页。');
    const grid = el('div', 'sorter-grid');
    let section = '';
    state.config.slides.forEach((spec, i) => {
      if (spec.section && spec.section !== section) {
        section = spec.section;
        grid.append(el('div', 'sorter-section', section));
      }
      const card = el('button', 'sorter-card' + (i === state.selected ? ' active' : '') + (sorterPick.has(i) ? ' picked' : ''));
      card.type = 'button';
      card.draggable = true;
      card.dataset.index = i;
      card.setAttribute('aria-pressed', String(sorterPick.has(i) || i === state.selected));
      card.setAttribute('aria-label', `第 ${i + 1} 页 · ${slideLabel(spec)}`);
      const shot = el('div', 'sorter-shot');
      const source = deck.slides[i]?.element;
      if (source) {
        const clone = source.cloneNode(true);
        clone.classList.add('is-active');
        clone.removeAttribute('id');
        // Live media can't be cloned: copy what's on screen, else show a labeled stand-in.
        const liveCanvases = [...source.querySelectorAll('canvas')];
        clone.querySelectorAll('canvas').forEach((canvas, k) => {
          const live = liveCanvases[k];
          const img = document.createElement('img');
          img.className = canvas.className;
          Object.assign(img.style, { position: 'absolute', inset: '0', width: '100%', height: '100%' });
          try { if (live?.width) img.src = live.toDataURL(); } catch (_) { /* unreadable canvas */ }
          canvas.replaceWith(img);
        });
        for (const box of clone.querySelectorAll('.sk-object-scene3d')) {
          if (box.querySelector('img[src]')) continue;
          box.querySelectorAll('.sk-3d-fallback').forEach(n => { n.hidden = false; n.textContent = '◆ 3D 场景'; });
          const obj = spec.objects?.[Number(box.dataset.object)];
          if (obj) sceneSnapshot(obj).then(url => {
            if (!url || !box.isConnected) return;
            const img = document.createElement('img');
            img.src = url;
            Object.assign(img.style, { position: 'absolute', inset: '0', width: '100%', height: '100%' });
            box.querySelectorAll('.sk-3d-fallback').forEach(n => n.remove());
            box.append(img);
          });
        }
        const liveVideos = [...source.querySelectorAll('video')];
        clone.querySelectorAll('video').forEach((video, k) => {
          const still = document.createElement('div');
          still.className = 'sorter-media';
          const live = liveVideos[k];
          if (video.poster) still.style.backgroundImage = `url("${video.poster}")`;
          else if (live?.readyState >= 2) {
            try {
              const c = document.createElement('canvas');
              c.width = live.videoWidth; c.height = live.videoHeight;
              c.getContext('2d').drawImage(live, 0, 0);
              still.style.backgroundImage = `url("${c.toDataURL('image/jpeg', .7)}")`;
            } catch (_) { still.textContent = '▶ 视频'; }
          } else still.textContent = '▶ 视频';
          video.replaceWith(still);
        });
        clone.querySelectorAll('audio').forEach(a => { const s = document.createElement('div'); s.className = 'sorter-media sorter-audio'; s.textContent = '♪ 音频'; a.replaceWith(s); });
        clone.querySelectorAll('.canvas-grid,.canvas-guide,.canvas-ruler,.object-resize,.object-rotate,.selection-bounds,.crop-handle,.line-end,.sk-3d-bar').forEach(n => n.remove());
        clone.querySelectorAll('.is-selected').forEach(n => n.classList.remove('is-selected'));
        clone.inert = true;
        shot.append(clone);
      }
      card.append(shot, el('span', 'sorter-label', `${i + 1}. ${slideLabel(spec)}`));
      card.addEventListener('click', e => {
        if (e.ctrlKey || e.metaKey) { sorterPick.has(i) ? sorterPick.delete(i) : sorterPick.add(i); }
        else if (e.shiftKey) {
          const [a, b] = [Math.min(state.selected, i), Math.max(state.selected, i)];
          for (let k = a; k <= b; k++) sorterPick.add(k);
        } else { sorterPick = new Set([i]); selectSlide(i); }
        renderSorter();
      });
      card.addEventListener('dblclick', () => { selectSlide(i); toggleSorter(false); });
      card.addEventListener('dragstart', e => {
        if (!sorterPick.has(i)) sorterPick = new Set([i]);
        e.dataTransfer.setData('text/plain', 'sorter');
        card.classList.add('dragging');
      });
      card.addEventListener('dragover', e => { e.preventDefault(); card.classList.add('drag-over'); });
      card.addEventListener('dragleave', () => card.classList.remove('drag-over'));
      card.addEventListener('drop', e => {
        e.preventDefault();
        moveSlides([...sorterPick], i);
      });
      grid.append(card);
    });
    sorter.append(help, grid);
    // Scale each clone to its thumbnail.
    requestAnimationFrame(() => {
      // The live preview is hidden while browsing, so render clones at a fixed 16:9 stage size.
      const [aw, ah] = SlideKit.aspect();
      const host = { width: 1280, height: Math.round(1280 * ah / aw) };
      for (const shot of sorter.querySelectorAll('.sorter-shot')) {
        const slide = shot.firstElementChild;
        if (!slide) continue;
        const scale = shot.clientWidth / host.width;
        Object.assign(slide.style, { width: `${host.width}px`, height: `${host.height}px`, transform: `scale(${scale})` });
        shot.style.height = `${host.height * scale}px`;
      }
    });
  }
  /* One still frame of a 3D scene object, cached by its JSON. Scenes render one at a time
     off-screen so the browser never holds many WebGL contexts at once. */
  const snapshotCache = new Map();
  let snapshotQueue = Promise.resolve();
  function sceneSnapshot(obj) {
    const key = JSON.stringify(obj);
    if (snapshotCache.has(key)) return snapshotCache.get(key);
    const job = snapshotQueue = snapshotQueue.then(() => new Promise(resolve => {
      if (!window.SlideKitScene) { resolve(null); return; }
      const holder = document.createElement('div');
      Object.assign(holder.style, { position: 'fixed', left: '-2000px', top: '0', width: '480px', height: `${480 * (obj.h || 20) * SlideKit.aspect()[1] / ((obj.w || 30) * SlideKit.aspect()[0])}px` });
      document.body.append(holder);
      const api = window.SlideKitScene(holder, { ...obj, playbar: false }, { always: true, capture: true });
      setTimeout(() => {
        let url = null;
        try { api?.render(); url = holder.querySelector('canvas')?.toDataURL('image/png') || null; } catch (_) { }
        api?.unmount();
        holder.remove();
        resolve(url);
      }, 400);
    }));
    snapshotCache.set(key, job);
    if (snapshotCache.size > 40) snapshotCache.delete(snapshotCache.keys().next().value);
    return job;
  }
  function moveSlides(indices, target) {
    indices = [...new Set(indices)].filter(i => state.config.slides[i]).sort((a, b) => a - b);
    if (!indices.length || indices.includes(target)) return;
    const moving = indices.map(i => state.config.slides[i]);
    const anchor = state.config.slides[target];
    const rest = state.config.slides.filter((_, i) => !indices.includes(i));
    let at = rest.indexOf(anchor);
    if (target > indices[0]) at += 1;
    rest.splice(at, 0, ...moving);
    state.config.slides = rest;
    sorterPick = new Set(moving.map(s => rest.indexOf(s)));
    state.selected = rest.indexOf(moving[0]);
    refreshAll();
    selectSlide(state.selected);
    renderSorter();
  }
  function toggleSorter(open = sorter.hidden) {
    sorter.hidden = !open;
    $('#skEditorPreview').hidden = open;
    sorterButton.setAttribute('aria-pressed', String(open));
    sorterPick = new Set([state.selected]);
    renderSorter();
  }
  sorterButton.addEventListener('click', () => toggleSorter());
  sorter.addEventListener('keydown', e => {
    const card = e.target.closest('.sorter-card');
    if (!card) return;
    const i = Number(card.dataset.index);
    if (e.key === 'Delete') { e.preventDefault(); removeSlide(i); renderSorter(); return; }
    if (e.key === 'Enter') { e.preventDefault(); selectSlide(i); toggleSorter(false); return; }
    if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault();
      const to = i + (e.key === 'ArrowRight' ? 1 : -1);
      if (to < 0 || to >= state.config.slides.length) return;
      moveSlides([i], to);
      sorter.querySelector(`.sorter-card[data-index="${to}"]`)?.focus();
    }
  });

  /* ---- 查找与替换 ---- */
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

  /* 放映：全屏新窗口（自包含导出 HTML 的方式太重，直接用 blob） */
  function openPresent() {
    canvasEditor.finishTextEdit();
    // The show window can reopen the editor on its own, so give it real data, not this page's blob: URLs.
    const html = SlideKitPortable.build(SlideKitMedia.externalize(state.config), SlideKitAssets, { start: state.selected });
    const w = window.open('', '_blank');
    if (!w) { alert('浏览器拦截了弹出窗口，请允许弹出窗口后重试。'); return; }
    w.document.write(html);
    w.document.close();
    try { w.document.documentElement.requestFullscreen().catch(() => { }); } catch (_) { }
  }

  /* ---------------- 启动：加载示例或上次内容 ---------------- */
  function boot() {
    // Notes in an opened file were unlocked before the editor was built (see portable.js).
    if ($('#slidekit-project-v1')) state.config = SlideKitPortable.getProject(document);
    if (state.config.lockedNotes) { const { lockedNotes: _l, ...rest } = state.config; state.config = rest; }
    applyGlobalSettings();
    if (state.config.slides.length === 0) {
      state.config.slides = [
        blankSlide('cover'),
        { type: 'cards', kicker: '示例', title: '欢迎使用 SlideKit 编辑器', items: [
          { ico: '01', title: '左边', text: '缩略图：新建、拖拽排序、复制、删除页面。' },
          { ico: '02', title: '中间', text: '实时预览：每次修改立即生效，可直接滚轮翻页。' },
          { ico: '03', title: '右边', text: '属性面板：改文案、增删条目、设动画与放大阅读。' },
        ]},
        blankSlide('thankyou'),
      ];
    }
    refreshAll();
    selectSlide(0);
    prepareDraft();
  }
  boot();

  /* 键盘：Delete 删除选中页 */
  document.addEventListener('keydown', e => {
    if (e.target.matches('input,textarea,select') || e.target.isContentEditable) return;
    if ((e.ctrlKey || e.metaKey) && !e.altKey && ['z', 'y'].includes(e.key.toLowerCase())) {
      e.preventDefault();
      stepHistory(e.key.toLowerCase() === 'y' || e.shiftKey ? 1 : -1);
      return;
    }
    if (!e.defaultPrevented && !e.altKey && !e.ctrlKey && !e.metaKey &&
      /^Arrow(Left|Right|Up|Down)$/.test(e.key) && (e.target === document.body || e.target.closest('#skEditorPreview')) &&
      canvasEditor.nudge(e.key, e.shiftKey)) e.preventDefault();
    if (e.key === 'Delete' && !canvasEditor.removeSelection()) removeSlide(state.selected);
  });
})();
