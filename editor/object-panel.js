/* The object property panel for canvas slides (split out of canvas.js). */
window.createObjectPanel = function (ctx) {
  const { activeSlide, alignObjects, applyTextBrush, changed, chartNames, choose, clamp, copySelection, diagramNames, duplicateSelection, flipSelection, groupObjects, host, insertObject, layerFilters, lockSelection, lockedIndices, mark, mediaNames, moveLayers, pasteSelection, presetNames, rebuildPanel, refresh, removeSelection, ribbonState, saveLayerName, sceneEditor, selectedObjects, selection, selectionLocked, setHidden, toggleHidden, types, variants } = ctx;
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
    const objectPicker = selectInput(ctx.selected() < 0 ? '' : String(ctx.selected()), keys, names, v => {
      choose(slide, v === '' ? -1 : Number(v));
      rebuildPanel(); mark();
    });
    section.append(fieldRow('对象', objectPicker));
    const layers = el('details', 'canvas-layers');
    layers.open = ctx.layersOpen();
    layers.addEventListener('toggle', () => { if (layers.isConnected) ctx.setLayersOpen(layers.open); });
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
          if (ctx.textBrush()) applyTextBrush(slide, i);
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
        row.setAttribute('aria-pressed', String(ctx.selectedIndices().has(i)));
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
    if (ctx.selectedIndices().size) {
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
    const obj = objects[ctx.selected()];
    const isLocked = selectionLocked(slide);
    copy.disabled = duplicate.disabled = !obj || isLocked;
    paste.disabled = !ctx.clipboard();
    clipboardActions.append(copy, paste, duplicate);
    if (obj) clipboardActions.append(button(isLocked ? '解锁选中对象' : '锁定选中对象', () => lockSelection(slide, !isLocked)));
    if (obj && !isLocked) {
      const hide = selectedObjects(objects).some(o => o.hidden !== true);
      clipboardActions.append(button(hide ? '隐藏选中对象' : '显示选中对象', toggleHidden));
    }
    section.append(clipboardActions);
    if (isLocked) section.append(el('p', 'canvas-help', '对象已锁定。解锁后可移动、编辑或删除。'));
    if (!obj || isLocked) return section;
    if (ctx.selectedIndices().size > 1) {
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
    const objectIndex = ctx.selected();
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
          if (!upload.isConnected || slide !== activeSlide() || objects[ctx.selected()] !== obj) return;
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
      const k = ctx.selectedNode()?.obj === obj ? ctx.selectedNode().i : -1;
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
          if (!upload.isConnected || slide !== activeSlide() || objects[ctx.selected()] !== obj) return;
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
  return { panel, objectId };
};
