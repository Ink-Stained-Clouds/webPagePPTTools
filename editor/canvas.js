/* Freeform object editing. The runtime renders the same object data without these controls. */
window.createCanvasEditor = function ({ host, activeSlide, refresh, rebuildPanel }) {
  const types = { text: '文本框', image: '图片', rect: '矩形', ellipse: '椭圆' };
  let selectedSlide, selected = -1, gesture;
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  function selection() {
    const slide = activeSlide();
    if (selectedSlide !== slide) { selectedSlide = slide; selected = -1; }
    return slide?.type === 'canvas' ? slide : null;
  }
  function mark() {
    if (!selection()) return;
    const frame = host.querySelector('.is-active .sk-canvas');
    if (!frame) return;
    frame.querySelector('.is-selected')?.classList.remove('is-selected');
    frame.querySelector('.object-resize')?.remove();
    const box = frame.querySelector(`[data-object="${selected}"]`);
    if (!box) return;
    box.classList.add('is-selected');
    const handle = document.createElement('span');
    handle.className = 'object-resize';
    handle.setAttribute('aria-hidden', 'true');
    box.append(handle);
  }
  function changed() { refresh(); rebuildPanel(); }
  function position(box, obj) {
    Object.assign(box.style, { left: `${obj.x}%`, top: `${obj.y}%`, width: `${obj.w}%`, height: `${obj.h}%` });
  }
  host.addEventListener('pointerdown', event => {
    if (event.button !== 0 || gesture) return;
    const frame = event.target.closest('.is-active .sk-canvas');
    const slide = selection();
    if (!frame || !slide) return;
    const box = event.target.closest('.sk-object');
    const resize = event.target.matches('.object-resize');
    selected = box ? Number(box.dataset.object) : -1;
    rebuildPanel();
    mark();
    if (!box || !slide.objects[selected]) return;
    event.preventDefault();
    const bounds = frame.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const initial = Object.fromEntries([['x', 'left'], ['y', 'top'], ['w', 'width'], ['h', 'height']].map(([key, prop]) => [key, parseFloat(box.style[prop])]));
    gesture = { id: event.pointerId, slide, obj: slide.objects[selected], box, resize, initial, bounds, x: event.clientX, y: event.clientY, draft: initial };
    host.setPointerCapture(event.pointerId);
  });
  host.addEventListener('pointermove', event => {
    const g = gesture;
    if (!g || event.pointerId !== g.id) return;
    const dx = (event.clientX - g.x) * 100 / g.bounds.width;
    const dy = (event.clientY - g.y) * 100 / g.bounds.height;
    const { x, y, w, h } = g.initial;
    g.draft = g.resize
      ? { x, y, w: clamp(w + dx, 1, 100 - x), h: clamp(h + dy, 1, 100 - y) }
      : { x: clamp(x + dx, 0, 100 - w), y: clamp(y + dy, 0, 100 - h), w, h };
    position(g.box, g.draft);
  });
  function finish(event) {
    const g = gesture;
    if (!g || g.id !== event.pointerId) return;
    gesture = null;
    if (g.slide !== activeSlide()) return;
    if (event.type !== 'pointerup') { position(g.box, g.initial); return; }
    if (g.initial !== g.draft) {
      for (const key of ['x', 'y', 'w', 'h']) g.obj[key] = Math.round(g.draft[key] * 1000) / 1000;
      changed();
    }
  }
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) host.addEventListener(type, finish);

  function panel({ el, fieldRow, textInput, textArea, selectInput }) {
    const slide = selection();
    const section = el('div', 'canvas-tools');
    const objects = slide.objects ?? (slide.objects = []);
    function button(text, action) {
      const btn = el('button', 'btn-mini', text);
      btn.type = 'button';
      btn.addEventListener('click', action);
      return btn;
    }
    section.append(el('p', 'canvas-help', '拖动对象移动，拖右下角调整大小。后添加的对象位于上层。'));
    const inserts = el('div', 'canvas-buttons');
    for (const [type, name] of Object.entries(types)) inserts.append(button('＋' + name, () => {
      const offset = 12 + (objects.length % 7) * 3;
      const obj = { type, x: offset, y: offset, w: 32, h: 22 };
      if (type === 'text') Object.assign(obj, { text: '输入文字', fontSize: 36 });
      if (type === 'image') Object.assign(obj, { src: '', alt: '' });
      objects.push(obj);
      selected = objects.length - 1;
      changed();
    }));
    section.append(inserts);
    section.append(fieldRow('画布背景色', textInput(slide.fill, '跟随主题', value => { slide.fill = value; refresh(); })));
    const keys = ['', ...objects.map((_, i) => String(i))];
    const names = Object.fromEntries(objects.map((o, i) => [String(i), `${i + 1} · ${types[o.type] || o.type}`]));
    names[''] = '未选择';
    section.append(fieldRow('对象', selectInput(selected < 0 ? '' : String(selected), keys, names, v => {
      selected = v === '' ? -1 : Number(v);
      rebuildPanel(); mark();
    })));
    const obj = objects[selected];
    if (!obj) return section;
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
    if (obj.type === 'text') {
      section.append(fieldRow('文字', textArea(obj.text, '', v => { obj.text = v; refresh(); })));
      section.append(fieldRow('文字颜色', textInput(obj.color, '跟随主题', v => { obj.color = v; refresh(); })));
      const font = el('input', 'sk-input');
      Object.assign(font, { type: 'number', value: obj.fontSize ?? 36, min: 8, max: 180 });
      font.addEventListener('input', () => { if (font.validity.valid && font.value) { obj.fontSize = font.valueAsNumber; refresh(); } });
      section.append(fieldRow('字号（设计像素）', font));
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
    } else {
      section.append(fieldRow('填充色', textInput(obj.fill, '如 #4f73e8', v => { obj.fill = v; refresh(); })));
    }
    const actions = el('div', 'canvas-buttons');
    function move(to) {
      if (selected === to) return;
      objects.splice(selected, 1);
      objects.splice(to, 0, obj);
      selected = to;
      changed();
    }
    actions.append(
      button('水平居中', () => { obj.x = (100 - (obj.w ?? 30)) / 2; changed(); }),
      button('垂直居中', () => { obj.y = (100 - (obj.h ?? 20)) / 2; changed(); }),
      button('置于顶层', () => move(objects.length - 1)),
      button('置于底层', () => move(0)),
      button('删除对象', removeSelection),
    );
    section.append(actions);
    return section;
  }
  function removeSelection() {
    const slide = selection();
    if (!slide) return false;
    if (slide.objects?.[selected]) {
      slide.objects.splice(selected, 1);
      selected = -1;
      changed();
    }
    return true;
  }
  return { mark, panel, removeSelection };
};
