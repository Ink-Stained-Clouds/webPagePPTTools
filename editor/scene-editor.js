/* 3D scene editor: node list, per-node transform/material, keyframes, camera capture,
   templates and GLB/GLTF import. Data lives on the canvas object (type "scene3d"). */
window.createSceneEditor = function ({ host, changed, refresh, setOrbit }) {
  const KIND_NAMES = {
    box: '立方体', sphere: '球体', cone: '圆锥', cylinder: '圆柱', torus: '圆环', torusKnot: '环结', plane: '平面', capsule: '胶囊',
    icosahedron: '二十面体', ring: '圆盘环', molecule: '分子', helix: '螺旋', dna: 'DNA 双螺旋', trace: '蛋白主链虚影（PDB）', tube: '曲线管', dashed: '虚线段', text: '3D 文字', gltf: '导入模型',
  };
  const MATERIALS = { standard: '标准', metal: '金属', glass: '玻璃', emissive: '自发光', glow: '辉光', basic: '无光照', wireframe: '线框' };
  const MOLECULE_NAMES = { water: '水 H₂O', co2: '二氧化碳', methane: '甲烷', ammonia: '氨', ethanol: '乙醇', benzene: '苯', glucose: '葡萄糖（示意）', aminoAcid: '氨基酸（丙氨酸）' };
  const LIGHT_NAMES = { studio: '演播室', soft: '柔光', night: '夜景', lab: '实验室' };

  /* Protein secondary-structure morph, using the same Cα layouts as a classroom molecule deck:
     24 beads morph helix → sheet → turn → coil, each held 6 s with its hydrogen bonds. */
  function secondaryStructure() {
    const N = 24, s = .3;
    const center = p => { const c = [0, 1, 2].map(k => p.reduce((a, v) => a + v[k], 0) / p.length); return p.map(v => v.map((x, k) => +((x - c[k]) * s).toFixed(3))); };
    const helix = [], hbHelix = [];
    for (let i = 0; i < N; i++) { const a = i * 100 * Math.PI / 180; helix.push([Math.cos(a) * 2.6, i * 1.5, -Math.sin(a) * 2.6]); if (i + 4 < N) hbHelix.push([i, i + 4]); }
    const sheet = [], hbSheet = [];
    for (let i = 0; i < 12; i++) sheet.push([i * 3.3, 0, i % 2 ? -1.4 : 1.4]);
    for (let i = 0; i < 12; i++) { sheet.push([(11 - i) * 3.3, 5.2, i % 2 ? -1.4 : 1.4]); if (i % 2 === 0) hbSheet.push([11 - i, 12 + i]); }
    const turn = [];
    for (let i = 0; i < 10; i++) turn.push([(i - 10) * 2.1, 2.65, i % 2 ? .9 : -.9]);
    for (let k = 0; k < 4; k++) { const a = Math.PI * k / 3; turn.push([2.65 * Math.sin(a), 2.65 * Math.cos(a), 0]); }
    for (let i = 0; i < 10; i++) turn.push([-(i + 1) * 2.1, -2.65, i % 2 ? -.9 : .9]);
    const coil = [];
    let seed = 42, prev = [0, 0, 0], dir = [1, 0, 0];
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < N; i++) {
      // Random walk with bounded turns, deterministic from the seed.
      const [ax, ay, az] = [(rnd() - .5) * 1.5, (rnd() - .5) * 2.2, (rnd() - .5) * 1.5];
      let [x, y, z] = dir;
      [y, z] = [y * Math.cos(ax) - z * Math.sin(ax), y * Math.sin(ax) + z * Math.cos(ax)];
      [x, z] = [x * Math.cos(ay) + z * Math.sin(ay), -x * Math.sin(ay) + z * Math.cos(ay)];
      [x, y] = [x * Math.cos(az) - y * Math.sin(az), x * Math.sin(az) + y * Math.cos(az)];
      const l = Math.hypot(x, y, z); dir = [x / l, y / l, z / l];
      prev = prev.map((v, k) => v + dir[k] * 3); coil.push(prev);
    }
    const states = [helix, sheet, turn, coil].map(center);
    const bonds = [hbHelix, hbSheet, [[10, 13]], []].map((pairs, i) => pairs.flatMap(([a, b]) => [states[i][a], states[i][b]]));
    const HOLD = 6, MORPH = 1.4, SEG = HOLD + MORPH;
    const backbone = [], hb = [], labels = [[], [], [], []];
    states.forEach((p, i) => {
      backbone.push({ t: i * SEG, points: p }, { t: i * SEG + HOLD, points: p });
      const shown = bonds[i].length ? bonds[i] : [[0, 0, 0], [0, 0, 0]];
      hb.push({ t: i * SEG, points: shown, opacity: bonds[i].length ? 1 : 0 }, { t: i * SEG + HOLD - .01, points: shown, opacity: bonds[i].length ? 1 : 0 }, { t: i * SEG + HOLD, opacity: 0 });
      labels.forEach((list, k) => list.push({ t: i * SEG, opacity: k === i ? 1 : 0 }, { t: i * SEG + HOLD - .3, opacity: k === i ? 1 : 0 }, { t: i * SEG + HOLD, opacity: 0 }));
    });
    backbone.push({ t: 4 * SEG, points: states[0] });
    hb.push({ t: 4 * SEG - .01, opacity: 0 }, { t: 4 * SEG, points: bonds[0], opacity: 1 });
    labels.forEach((list, k) => list.push({ t: 4 * SEG, opacity: k === 0 ? 1 : 0 }));
    const names = ['α-螺旋 · i → i+4 链内氢键', 'β-片层 · 相邻链段间氢键', 'β-转角 · 第 1 与第 4 残基', '卷曲 · 无周期性氢键'];
    return { lights: 'lab', duration: 4 * SEG, camera: { dist: 17, rx: 20, ry: -35 }, autoRotate: .3,
      chapters: names.map((name, i) => ({ t: i * SEG, name })),
      nodes: [
        { id: 'backbone', kind: 'tube', beads: true, points: states[0], radius: .07, color: '#bfe9ff', beadColor: '#75e6ff', keyframes: backbone },
        { id: 'hbonds', kind: 'dashed', points: bonds[0], color: '#ff8db3', dash: .18, gap: .1, keyframes: hb },
        ...names.map((name, k) => ({ id: `label-${k}`, kind: 'text', text: name, size: .6, position: [0, 0, 0], color: '#f2f7ff', screen: [0, .82], keyframes: labels[k] })),
      ] };
  }

  /* Ready-made scenes that show what the engine can do. */
  const TEMPLATES = {
    secondary: { name: '蛋白质二级结构（构象变换）', get config() { return secondaryStructure(); } },
    secondaryPage: { name: '蛋白质二级结构 + 页面卡片与按钮', get config() { return secondaryStructure(); }, page: true },
    molecule: { name: '分子结构', config: { lights: 'lab', autoRotate: .4, camera: { dist: 9, rx: 15, ry: -20 },
      nodes: [{ id: 'm', kind: 'molecule', preset: 'glucose', label: '葡萄糖（吡喃环）', labelOffset: 2.4 }] } },
    dna: { name: 'DNA 双螺旋', config: { lights: 'lab', autoRotate: .5, camera: { dist: 11, rx: 8, ry: 0 },
      nodes: [{ id: 'dna', kind: 'dna', turns: 2.5, radius: 1.1, pitch: 2.4, label: '双螺旋 · 碱基互补配对', labelOffset: 3.4 }] } },
    folding: { name: '螺旋 → 伸展（关键帧）', config: { lights: 'lab', duration: 8, camera: { dist: 10, rx: 15, ry: -25 },
      nodes: [
        { id: 'helix', kind: 'helix', turns: 4, radius: .9, pitch: .9, color: '#73f0ed', label: 'α-螺旋', labelOffset: 2.4,
          keyframes: [{ t: 0, scale: [1, 1, 1], opacity: 1 }, { t: 3, scale: [1, 1, 1], opacity: 1 }, { t: 4, scale: [.2, 1.8, .2], opacity: 0 }, { t: 7, opacity: 0 }, { t: 8, scale: [1, 1, 1], opacity: 1 }] },
        { id: 'sheet', kind: 'tube', points: [[-3, 0, 0], [-2, .4, 0], [-1, 0, 0], [0, .4, 0], [1, 0, 0], [2, .4, 0], [3, 0, 0]], radius: .14, color: '#afb6ff', label: 'β-链', labelOffset: 1,
          keyframes: [{ t: 0, opacity: 0 }, { t: 3.5, opacity: 0, rotation: [0, 0, 0] }, { t: 4.5, opacity: 1 }, { t: 7, opacity: 1, rotation: [0, 90, 0] }, { t: 7.6, opacity: 0 }] },
      ] } },
    solar: { name: '行星轨道', config: { lights: 'night', grid: false, camera: { dist: 14, rx: 35, ry: 0 },
      nodes: [
        { id: 'sun', kind: 'sphere', material: 'emissive', color: '#ffc66d', scale: 1.4, label: '恒星' },
        { id: 'orbit', kind: 'ring', color: '#3a5a7a', scale: 4, rotation: [90, 0, 0], material: 'basic', opacity: .5 },
        { id: 'arm', kind: 'box', scale: .001, spin: [0, 45, 0] },
        { id: 'planet', kind: 'sphere', parent: 'arm', color: '#4b92ff', position: [4, 0, 0], scale: .45, spin: [0, 120, 0], label: '行星', labelOffset: .7 },
      ] } },
    product: { name: '产品展示台', config: { lights: 'studio', autoRotate: .35, grid: true, camera: { dist: 7, rx: 20, ry: -30 },
      nodes: [
        { id: 'base', kind: 'cylinder', color: '#1d2d3d', material: 'metal', scale: [1.6, .08, 1.6], position: [0, -1.1, 0] },
        { id: 'hero', kind: 'torusKnot', color: '#b5a3ff', material: 'metal', bob: .12, label: '产品', labelOffset: 1.4 },
      ] } },
  };

  let selectedNode = 0;
  let keysOpen = false, sceneOpen = false, chaptersOpen = false;
  let stamp = null; // remember which scene object the node index belongs to
  const live = () => host.querySelector('.is-active .sk-object-scene3d.is-selected')?.slidekitScene;

  function ensureNodes(obj) {
    if (Array.isArray(obj.nodes)) return;
    // Convert the legacy single-model fields into a one-node scene.
    obj.nodes = [{ id: 'model', kind: obj.shape || 'box', color: obj.color, material: obj.wireframe ? 'wireframe' : undefined,
      rotation: [obj.rx ?? 25, obj.ry ?? 35, 0] }];
    obj.camera = { dist: Number.isFinite(obj.camera) ? obj.camera : 5.5, rx: 0, ry: 0 };
    for (const k of ['shape', 'color', 'wireframe', 'rx', 'ry']) delete obj[k];
  }
  const clean = node => { for (const k of Object.keys(node)) if (node[k] === undefined || node[k] === '') delete node[k]; return node; };
  function uniqueId(obj, base) {
    const used = new Set(obj.nodes.map(n => n.id));
    let i = 1;
    while (used.has(`${base}-${i}`)) i++;
    return `${base}-${i}`;
  }

  function vector3(el, fieldRow, label, value, fallback, step, onchange) {
    const row = el('div', 'scene-vec');
    const current = Array.isArray(value) ? value : (typeof value === 'number' ? [value, value, value] : fallback);
    ['X', 'Y', 'Z'].forEach((axis, i) => {
      const input = el('input', 'sk-input');
      Object.assign(input, { type: 'number', step, value: current[i] ?? fallback[i] });
      input.setAttribute('aria-label', `${label} ${axis}`);
      input.addEventListener('change', () => {
        if (input.value === '' || !Number.isFinite(input.valueAsNumber)) return;
        const next = [...current];
        next[i] = input.valueAsNumber;
        onchange(next);
      });
      row.append(input);
    });
    const wrap = fieldRow(label, row);
    row.removeAttribute('aria-label');
    return wrap;
  }

  function panel(obj, slide, { el, fieldRow, textInput, textArea, selectInput, button }) {
    ensureNodes(obj);
    if (stamp !== obj) { stamp = obj; selectedNode = 0; }
    selectedNode = Math.min(selectedNode, obj.nodes.length - 1);
    const root = el('div', 'scene-editor');

    /* Templates & import */
    const head = el('div', 'canvas-buttons');
    const template = selectInput('', ['', ...Object.keys(TEMPLATES)], { '': '套用场景模板…', ...Object.fromEntries(Object.entries(TEMPLATES).map(([k, v]) => [k, v.name])) }, v => {
      if (!v || (obj.nodes.length > 1 && !confirm('套用模板会替换当前 3D 场景的全部内容。继续？'))) return;
      const keep = { x: obj.x, y: obj.y, w: obj.w, h: obj.h };
      for (const k of Object.keys(obj)) if (!['type', 'x', 'y', 'w', 'h', 'id', 'layerName', 'group', 'effects', 'anim', 'locked', 'hidden', 'rotation', 'opacity'].includes(k)) delete obj[k];
      Object.assign(obj, structuredClone(TEMPLATES[v].config), keep);
      selectedNode = 0;
      if (TEMPLATES[v].page) addPageControls(obj, slide);
      changed();
    });
    template.setAttribute('aria-label', '套用场景模板');
    head.append(template);
    const upload = el('input');
    upload.type = 'file';
    upload.accept = '.glb,.gltf,model/gltf-binary,model/gltf+json';
    upload.hidden = true;
    const status = el('p', 'canvas-help');
    status.setAttribute('role', 'status');
    upload.addEventListener('change', () => {
      const file = upload.files[0];
      if (!file) return;
      if (file.size > 25 * 1024 * 1024) { status.textContent = '模型文件需小于 25 MB。'; return; }
      if (/\.gltf$/i.test(file.name)) status.textContent = '.gltf 若引用外部 .bin 或贴图将无法嵌入，建议导出为单文件 .glb。';
      const reader = new FileReader();
      reader.onload = () => {
        const mime = /\.glb$/i.test(file.name) ? 'model/gltf-binary' : 'model/gltf+json';
        const data = String(reader.result).replace(/^data:[^;]*;/, `data:${mime};`);
        obj.nodes.push({ id: uniqueId(obj, 'model'), kind: 'gltf', src: data, name: file.name.replace(/\.(glb|gltf)$/i, '') });
        selectedNode = obj.nodes.length - 1;
        changed();
      };
      reader.onerror = () => { status.textContent = '无法读取该文件。'; };
      reader.readAsDataURL(file);
    });
    head.append(button('导入 GLB / GLTF', () => upload.click()), upload);
    root.append(head, status);

    /* Scene settings */
    const scene = el('details', 'canvas-masters');
    scene.append(el('summary', null, '场景与相机'));
    scene.open = sceneOpen;
    scene.addEventListener('toggle', () => { if (scene.isConnected) sceneOpen = scene.open; });
    scene.append(
      fieldRow('灯光', selectInput(obj.lights || 'studio', Object.keys(LIGHT_NAMES), LIGHT_NAMES, v => { obj.lights = v; refresh(); })),
      fieldRow('背景色', textInput(obj.background, '透明', v => { if (/^#[0-9a-f]{6}$/i.test(v)) obj.background = v; else delete obj.background; refresh(); })),
      fieldRow('地面网格', selectInput(obj.grid === true ? 'on' : 'off', ['off', 'on'], { off: '关', on: '开' }, v => { if (v === 'on') obj.grid = true; else delete obj.grid; refresh(); })),
      fieldRow('自动旋转（弧度/秒）', numberInput(el, obj.autoRotate ?? 0, -3, 3, .05, v => { if (v) obj.autoRotate = v; else delete obj.autoRotate; refresh(); })),
      fieldRow('动画时长（秒，0=按关键帧）', numberInput(el, obj.duration ?? 0, 0, 600, .5, v => { if (v) obj.duration = v; else delete obj.duration; refresh(); })),
      fieldRow('循环播放', selectInput(obj.loop === false ? 'no' : 'yes', ['yes', 'no'], { yes: '是', no: '播放一次' }, v => { if (v === 'no') obj.loop = false; else delete obj.loop; refresh(); })),
      fieldRow('放映时可交互', selectInput(obj.controls === false ? 'no' : 'yes', ['yes', 'no'], { yes: '可旋转缩放', no: '固定视角' }, v => { if (v === 'no') obj.controls = false; else delete obj.controls; refresh(); })),
      fieldRow('播放控制条', selectInput(obj.playbar === false ? 'no' : 'yes', ['yes', 'no'], { yes: '显示', no: '隐藏' }, v => { if (v === 'no') obj.playbar = false; else delete obj.playbar; refresh(); })),
      fieldRow('场景说明（读屏）', textInput(obj.label, '3D 场景', v => { obj.label = v; refresh(); })),
    );
    const camRow = el('div', 'canvas-buttons');
    camRow.append(
      button('进入 3D 视角调整', () => toggleOrbit(true)),
      button('保存当前视角为初始视角', () => {
        const api = live();
        if (!api) return;
        obj.camera = { ...(typeof obj.camera === 'object' ? obj.camera : {}), ...api.camera() };
        toggleOrbit(false);
        changed();
      }),
    );
    scene.append(el('p', 'canvas-help', '进入视角调整后，在画布上左键拖动旋转、右键或 Shift 拖动平移、滚轮缩放；保存后放映从此视角开始。'), camRow);
    root.append(scene);

    /* Chapters: named time points that page objects can follow or jump to. */
    const chap = el('details', 'canvas-masters scene-chapters');
    chap.open = chaptersOpen;
    chap.addEventListener('toggle', () => { if (chap.isConnected) chaptersOpen = chap.open; });
    const chapters = Array.isArray(obj.chapters) ? obj.chapters : [];
    chap.append(el('summary', null, `章节（${chapters.length}）`));
    chap.append(el('p', 'canvas-help', '给动画的时间段命名。页面上的文本框、按钮可以显示当前章节名、跳到某一章节，或只在某些章节出现。'));
    chapters.forEach((c, k) => {
      const row = el('div', 'scene-key');
      const t = numberInput(el, c.t, 0, 600, .1, v => { c.t = v; obj.chapters.sort((a, b) => a.t - b.t); changed(); });
      t.setAttribute('aria-label', `章节 ${k + 1} 开始时刻`);
      const name = el('input', 'sk-input');
      Object.assign(name, { type: 'text', value: c.name || '', placeholder: '章节名称' });
      name.setAttribute('aria-label', `章节 ${k + 1} 名称`);
      name.addEventListener('change', () => { c.name = name.value; refresh(); });
      row.append(el('span', null, `${k + 1}.`), t, name,
        button('预览', () => { const api = live(); if (api) { api.playing = false; api.time = c.t + 1e-3; } }),
        button('删除', () => { obj.chapters.splice(k, 1); if (!obj.chapters.length) delete obj.chapters; changed(); }));
      chap.append(row);
    });
    chap.append(button('＋ 在当前时刻添加章节', () => {
      const t = Math.round((live()?.time || 0) * 10) / 10;
      obj.chapters = [...chapters.filter(c => Math.abs(c.t - t) > 1e-3), { t, name: `章节 ${chapters.length + 1}` }].sort((a, b) => a.t - b.t);
      changed();
    }));
    root.append(chap);

    /* Node list */
    const list = el('div', 'layer-list scene-nodes');
    list.setAttribute('role', 'group');
    list.setAttribute('aria-label', '3D 场景节点');
    obj.nodes.forEach((node, i) => {
      const row = button(`${i + 1}. ${node.name || node.label || KIND_NAMES[node.kind] || node.kind}${node.parent ? ' ↳ ' + node.parent : ''}`, () => { selectedNode = i; changed(); });
      row.classList.add('layer-row');
      row.setAttribute('aria-pressed', String(i === selectedNode));
      list.append(row);
    });
    const add = selectInput('', ['', ...Object.keys(KIND_NAMES).filter(k => k !== 'gltf')], { '': '＋ 添加节点…', ...KIND_NAMES }, v => {
      if (!v) return;
      const node = { id: uniqueId(obj, v), kind: v };
      if (v === 'molecule') node.preset = 'water';
      if (v === 'text') node.text = '标签';
      if (v === 'tube') node.points = [[-2, 0, 0], [-1, 1, 0], [1, -1, 0], [2, 0, 0]];
      // Offset new nodes so they don't hide inside existing ones.
      node.position = [obj.nodes.length * 1.2 % 4 - 2, 0, 0];
      obj.nodes.push(node);
      selectedNode = obj.nodes.length - 1;
      changed();
    });
    add.setAttribute('aria-label', '添加 3D 节点');
    root.append(el('p', 'field-label', '场景节点'), list, add);

    const node = obj.nodes[selectedNode];
    if (!node) return root;
    const nodeBox = el('fieldset', 'canvas-masters');
    nodeBox.append(el('legend', null, `节点 ${selectedNode + 1} · ${KIND_NAMES[node.kind] || node.kind}`));
    const update = mutate => { mutate(); clean(node); changed(); };
    nodeBox.append(
      fieldRow('名称', textInput(node.name, '', v => { node.name = v; clean(node); refresh(); })),
      fieldRow('悬浮标注', textInput(node.label, '放映时跟随节点显示', v => { node.label = v; clean(node); refresh(); })),
    );
    if (node.kind !== 'gltf') {
      nodeBox.append(fieldRow('类型', selectInput(node.kind, Object.keys(KIND_NAMES).filter(k => k !== 'gltf'), KIND_NAMES, v => update(() => { node.kind = v; }))));
    }
    if (node.kind === 'molecule') {
      nodeBox.append(
        fieldRow('分子', selectInput(node.atoms ? 'custom' : node.preset || 'water', [...Object.keys(MOLECULE_NAMES), 'custom'], { ...MOLECULE_NAMES, custom: '自定义坐标' }, v => update(() => {
          if (v === 'custom') { node.atoms = [{ el: 'O', p: [0, 0, 0] }, { el: 'H', p: [.76, .59, 0] }, { el: 'H', p: [-.76, .59, 0] }]; node.bonds = [[0, 1], [0, 2]]; delete node.preset; }
          else { node.preset = v; delete node.atoms; delete node.bonds; }
        }))),
        fieldRow('显示方式', selectInput(node.style || 'ballstick', ['ballstick', 'spacefill', 'stick'], { ballstick: '球棍模型', spacefill: '比例模型', stick: '棍状模型' }, v => update(() => { node.style = v === 'ballstick' ? undefined : v; }))),
      );
      if (node.atoms) {
        nodeBox.append(el('p', 'canvas-help', '原子：每行「元素 x y z」；化学键：每行「序号1 序号2 [键级]」，序号从 0 开始。'));
        nodeBox.append(fieldRow('原子坐标', textArea(node.atoms.map(a => `${a.el} ${a.p.join(' ')}`).join('\n'), '', v => {
          node.atoms = v.split(/\n/).map(l => l.trim().split(/[\s,]+/)).filter(p => p.length >= 4 && [1, 2, 3].every(i => Number.isFinite(+p[i]))).map(p => ({ el: p[0], p: [+p[1], +p[2], +p[3]] }));
          refresh();
        }, 5)));
        nodeBox.append(fieldRow('化学键', textArea((node.bonds || []).map(b => b.join(' ')).join('\n'), '', v => {
          node.bonds = v.split(/\n/).map(l => l.trim().split(/[\s,]+/).map(Number)).filter(b => b.length >= 2 && b.every(Number.isInteger));
          refresh();
        }, 4)));
      }
    }
    if (node.kind === 'helix' || node.kind === 'dna') {
      for (const [key, label, fb, min, max, step] of [['turns', '圈数', node.kind === 'dna' ? 2.5 : 3, .5, 20, .5], ['radius', '半径', node.kind === 'dna' ? 1 : .8, .1, 5, .1], ['pitch', '螺距', node.kind === 'dna' ? 1.6 : .9, .1, 6, .1]]) {
        nodeBox.append(fieldRow(label, numberInput(el, node[key] ?? fb, min, max, step, v => update(() => { node[key] = v; }))));
      }
      if (node.kind === 'dna') nodeBox.append(fieldRow('第二条链颜色', colorInput(el, node.color2 || '#ff8db3', v => update(() => { node.color2 = v; }))));
    }
    if (node.kind === 'trace') {
      nodeBox.append(el('p', 'canvas-help', '粘贴 PDB 文件内容（只读取 CA 原子），或每行「残基号 x y z」。也可以载入本地 .pdb 文件。高亮的残基范围画成粗亮线，其余为半透明细线。'));
      const pdbFile = el('input');
      Object.assign(pdbFile, { type: 'file', accept: '.pdb,.ent,.txt' });
      pdbFile.addEventListener('change', async () => { const f = pdbFile.files[0]; if (!f) return; node.pdb = (await f.text()).split(/\r?\n/).filter(l => /^(ATOM|HETATM)/.test(l) && l.slice(12, 16).trim() === 'CA').join('\n'); changed(); });
      nodeBox.append(fieldRow('载入 .pdb 文件', pdbFile));
      nodeBox.append(fieldRow('坐标（PDB 或 残基 x y z）', textArea(node.pdb, '', v => { node.pdb = v; refresh(); }, 5)));
      nodeBox.append(fieldRow('链', textInput(node.chain, '默认第一条链', v => { node.chain = v.trim(); clean(node); refresh(); })));
      nodeBox.append(fieldRow('高亮残基（如 125-148, 160-170）', textInput((node.highlight || []).map(r => r.join('-')).join(', '), '', v => {
        node.highlight = v.split(/[,，\s]+/).map(s => s.split('-').map(Number)).filter(r => r.length === 2 && r.every(Number.isFinite));
        if (!node.highlight.length) delete node.highlight;
        refresh();
      })));
      nodeBox.append(fieldRow('高亮颜色', colorInput(el, node.highlightColor || '#73f0ed', v => update(() => { node.highlightColor = v; }))));
    }
    if (node.kind === 'dashed') {
      nodeBox.append(fieldRow('端点对（每行 x y z，两行一段）', textArea((node.points || []).map(p => p.join(' ')).join('\n'), '', v => {
        node.points = v.split(/\n/).map(l => l.trim().split(/[\s,]+/).map(Number)).filter(p => p.length === 3 && p.every(Number.isFinite));
        refresh();
      }, 4)));
    }
    if (node.kind === 'tube') {
      nodeBox.append(fieldRow('节点球', selectInput(node.beads ? 'yes' : 'no', ['no', 'yes'], { no: '不显示', yes: '每个路径点显示小球' }, v => update(() => { node.beads = v === 'yes' || undefined; }))));
      nodeBox.append(fieldRow('路径点（每行 x y z）', textArea((node.points || []).map(p => p.join(' ')).join('\n'), '', v => {
        node.points = v.split(/\n/).map(l => l.trim().split(/[\s,]+/).map(Number)).filter(p => p.length === 3 && p.every(Number.isFinite));
        refresh();
      }, 4)));
      nodeBox.append(fieldRow('管径', numberInput(el, node.radius ?? .12, .01, 2, .02, v => update(() => { node.radius = v; }))));
      nodeBox.append(fieldRow('闭合', selectInput(node.closed ? 'yes' : 'no', ['no', 'yes'], { no: '否', yes: '是' }, v => update(() => { node.closed = v === 'yes' || undefined; }))));
    }
    if (node.kind === 'text') {
      nodeBox.append(fieldRow('文字', textInput(node.text, '', v => { node.text = v; refresh(); })));
      nodeBox.append(fieldRow('字高', numberInput(el, node.size ?? .5, .05, 5, .05, v => update(() => { node.size = v; }))));
    }
    if (node.kind === 'gltf') {
      nodeBox.append(el('p', 'canvas-help', `已嵌入模型（约 ${Math.round((window.SlideKitMedia?.size(node.src) ?? (node.src || '').length * .75) / 1024)} KB）。模型自带动画会自动播放。`));
      nodeBox.append(fieldRow('动画片段名', textInput(node.clip, '留空播放第一段', v => { node.clip = v; clean(node); refresh(); })));
      nodeBox.append(fieldRow('统一着色', selectInput(node.tint ? 'yes' : 'no', ['no', 'yes'], { no: '保留原材质', yes: '使用下方颜色' }, v => update(() => { node.tint = v === 'yes' || undefined; }))));
    }
    if (node.kind !== 'gltf' || node.tint) nodeBox.append(fieldRow('颜色', colorInput(el, node.color || '#4b92ff', v => update(() => { node.color = v; }))));
    if (!['text', 'gltf'].includes(node.kind)) nodeBox.append(fieldRow('材质', selectInput(node.material || 'standard', Object.keys(MATERIALS), MATERIALS, v => update(() => { node.material = v === 'standard' ? undefined : v; }))));
    nodeBox.append(fieldRow('不透明度', numberInput(el, node.opacity ?? 1, 0, 1, .05, v => update(() => { node.opacity = v === 1 ? undefined : v; }))));
    nodeBox.append(
      vector3(el, fieldRow, '位置', node.position, [0, 0, 0], .1, v => update(() => { node.position = v; })),
      vector3(el, fieldRow, '旋转（度）', node.rotation, [0, 0, 0], 5, v => update(() => { node.rotation = v; })),
      vector3(el, fieldRow, '缩放', node.scale, [1, 1, 1], .1, v => update(() => { node.scale = v; })),
      vector3(el, fieldRow, '持续自转（度/秒）', node.spin, [0, 0, 0], 5, v => update(() => { node.spin = v.some(Boolean) ? v : undefined; })),
      fieldRow('上下浮动幅度', numberInput(el, node.bob ?? 0, 0, 3, .05, v => update(() => { node.bob = v || undefined; }))),
    );
    const parents = obj.nodes.filter(n => n !== node && n.id);
    nodeBox.append(fieldRow('跟随父节点', selectInput(node.parent || '', ['', ...parents.map(n => n.id)], { '': '无（独立）', ...Object.fromEntries(parents.map(n => [n.id, n.name || n.id])) }, v => update(() => {
      // Refuse cycles: a node may not follow its own descendant.
      let p = v;
      while (p) { if (p === node.id) return; p = obj.nodes.find(n => n.id === p)?.parent; }
      node.parent = v || undefined;
    }))));

    /* Keyframes */
    const keys = el('details', 'canvas-masters scene-keys');
    keys.open = keysOpen || (Array.isArray(node.keyframes) && node.keyframes.length > 0);
    keys.addEventListener('toggle', () => { if (keys.isConnected) keysOpen = keys.open; });
    keys.append(el('summary', null, `关键帧动画（${node.keyframes?.length || 0}）`));
    keys.append(el('p', 'canvas-help', '在某一时刻记录位置、旋转、缩放、不透明度和颜色；两帧之间平滑过渡。先用上方字段摆好姿态，再点「在此时刻记录」。'));
    const timeInput = numberInput(el, Number(live()?.time?.toFixed?.(2)) || 0, 0, 600, .1, () => { });
    const record = button('在此时刻记录', () => update(() => {
      const t = Math.max(0, timeInput.valueAsNumber || 0);
      const frame = { t, position: node.position || [0, 0, 0], rotation: node.rotation || [0, 0, 0], scale: node.scale ?? [1, 1, 1], opacity: node.opacity ?? 1 };
      if (node.color) frame.color = node.color;
      node.keyframes = (node.keyframes || []).filter(k => Math.abs(k.t - t) > 1e-3);
      node.keyframes.push(structuredClone(frame));
      node.keyframes.sort((a, b) => a.t - b.t);
    }));
    keys.append(fieldRow('时刻（秒）', timeInput), record);
    (node.keyframes || []).forEach((frame, k) => {
      const row = el('div', 'scene-key');
      row.append(el('span', null, `${frame.t.toFixed(2)} 秒`));
      row.append(button('预览', () => { const api = live(); if (api) { api.playing = false; api.time = frame.t; } timeInput.value = frame.t; }));
      row.append(button('套用到上方字段', () => update(() => {
        for (const key of ['position', 'rotation', 'scale', 'opacity', 'color']) if (frame[key] != null) node[key] = structuredClone(frame[key]);
      })));
      row.append(button('删除', () => update(() => { node.keyframes.splice(k, 1); if (!node.keyframes.length) delete node.keyframes; })));
      keys.append(row);
    });
    const play = el('div', 'canvas-buttons');
    play.append(button('试播 3D 动画', () => { const api = live(); if (api) { api.time = 0; api.playing = true; toggleOrbit(true); } }),
      button('停止试播', () => { toggleOrbit(false); }));
    keys.append(play);
    nodeBox.append(keys);

    const ops = el('div', 'canvas-buttons');
    ops.append(
      button('复制节点', () => { const copy = structuredClone(node); copy.id = uniqueId(obj, node.kind); copy.position = (node.position || [0, 0, 0]).map((v, i) => i === 0 ? v + 1 : v); obj.nodes.splice(selectedNode + 1, 0, copy); selectedNode++; changed(); }),
      button('上移', () => { if (selectedNode > 0) { [obj.nodes[selectedNode - 1], obj.nodes[selectedNode]] = [obj.nodes[selectedNode], obj.nodes[selectedNode - 1]]; selectedNode--; changed(); } }),
      button('删除节点', () => {
        if (obj.nodes.length <= 1) return;
        const [gone] = obj.nodes.splice(selectedNode, 1);
        obj.nodes.forEach(n => { if (n.parent === gone.id) delete n.parent; });
        selectedNode = Math.max(0, selectedNode - 1);
        changed();
      }),
    );
    nodeBox.append(ops);
    root.append(nodeBox);
    return root;
  }

  /* Lays out the reference slide's left column: one card per chapter, a live caption, and buttons. */
  function addPageControls(obj, slide) {
    const objects = slide.objects;
    const used = new Set(objects.map(o => o.id));
    let n = 1;
    while (used.has(`scene-${n}`)) n++;
    obj.id = obj.id || `scene-${n}`;
    Object.assign(obj, { x: 46, y: 6, w: 52, h: 82, playbar: false });
    const cards = [
      ['α-螺旋', '链内 i → i+4 氢键：残基 i 的 C=O 与 i+4 的 N–H 配对，每圈约 3.6 个残基。'],
      ['β-片层', '伸展链段之间的主链氢键；相邻链段可平行或反平行。'],
      ['β-转角', '四残基链段局部转向，第 1 与第 4 个残基常形成氢键。'],
      ['卷曲', '缺少周期性氢键配对，但仍可形成有序的环区。'],
    ];
    const group = `scene-cards-${obj.id}`;
    const add = o => objects.push({ sceneTarget: obj.id, ...o });
    add({ type: 'text', text: '四种常见局部构象', x: 3, y: 6, w: 40, h: 8, fontSize: 44, bold: true });
    cards.forEach(([title, body], i) => add({ type: 'text', text: `${title}\n${body}`, x: 3 + (i % 2) * 20.5, y: 17 + Math.floor(i / 2) * 27, w: 19.5, h: 25,
      fontSize: 18, autofit: true, lineHeight: 1.35, padding: 14, cornerRadius: 16, fill: '#0e2233', borderStyle: 'solid', borderWidth: 2, borderColor: '#2b4a63', group,
      sceneChapters: [i + 1], sceneMode: 'dim', link: `scene@${obj.id}:chapter:${i + 1}` }));
    add({ type: 'text', text: '', sceneText: '当前：{scene}', x: 46, y: 89, w: 36, h: 7, fontSize: 24, color: '#75e6ff' });
    add({ type: 'text', text: '暂停', toggleLabels: '暂停|播放', link: `scene@${obj.id}:toggle`, x: 3, y: 74, w: 9, h: 7, fontSize: 22, align: 'center', verticalAlign: 'middle', padding: 6, cornerRadius: 30, borderStyle: 'solid', borderWidth: 2 });
    add({ type: 'text', text: '下一种', link: `scene@${obj.id}:next`, x: 13, y: 74, w: 10, h: 7, fontSize: 22, align: 'center', verticalAlign: 'middle', padding: 6, cornerRadius: 30, borderStyle: 'solid', borderWidth: 2 });
    // Hide the in-scene captions: the page caption replaces them.
    obj.nodes = obj.nodes.filter(nd => nd.kind !== 'text');
  }

  function numberInput(el, value, min, max, step, onchange) {
    const input = el('input', 'sk-input');
    Object.assign(input, { type: 'number', value, min, max, step });
    input.addEventListener('change', () => { if (input.value !== '' && input.validity.valid) onchange(input.valueAsNumber); });
    return input;
  }
  function colorInput(el, value, onchange) {
    const input = el('input', 'sk-input');
    Object.assign(input, { type: 'color', value: /^#[0-9a-f]{6}$/i.test(value) ? value : '#4b92ff' });
    input.addEventListener('change', () => onchange(input.value));
    return input;
  }

  /* Orbit mode lets the author use the scene's own camera controls inside the editor. */
  function toggleOrbit(on) {
    const box = host.querySelector('.is-active .sk-object-scene3d.is-selected');
    host.querySelectorAll('.sk-3d-editing').forEach(n => { if (n !== box || !on) n.classList.remove('sk-3d-editing'); });
    if (box && on) box.classList.add('sk-3d-editing');
    setOrbit?.(!!(box && on));
    const api = box?.slidekitScene;
    if (api && !on) { api.playing = false; api.time = 0; }
  }
  const orbiting = () => !!host.querySelector('.sk-3d-editing');
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && orbiting()) toggleOrbit(false); });
  return { panel, toggleOrbit, orbiting };
};
