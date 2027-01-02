/* Shared HTML project format: the browser and CLI use this same serializer. */
(function installPortable(root) {
  'use strict';
  const dataId = 'slidekit-project-v1';
  const encode = value => JSON.stringify(value).replace(/</g, '\\u003c');
  const title = value => String(value || 'SlideKit 演示').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  const code = value => `<script>${value.replace(/<\/script/gi, '<\\/script')}</script>`;
  const style = value => `<style>${value.replace(/<\/style/gi, '<\\/style')}</style>`;
  const bootstrap = () => code(`(${installPortable.toString()})(window);`);
  const getProject = doc => JSON.parse(doc.getElementById(dataId).textContent);

  /* Speaker notes protection. With a password, every slide's notes are encrypted together
     (PBKDF2 → AES-GCM) into config.lockedNotes and removed from the slides, so the shared HTML
     shows no notes until the password is entered in the presenter view or editor. */
  // Web Crypto when available; otherwise (plain http pages) the bundled pure-JS fallback.
  const subtle = () => root.crypto?.subtle || root.SlideKitCryptoLite?.subtle;
  const b64 = bytes => { let s = ''; for (const b of bytes) s += String.fromCharCode(b); return root.btoa ? root.btoa(s) : Buffer.from(bytes).toString('base64'); };
  const unb64 = text => Uint8Array.from(root.atob ? root.atob(text) : Buffer.from(text, 'base64').toString('binary'), c => c.charCodeAt(0));
  async function noteKey(password, salt) {
    if (!subtle()) throw new Error('此浏览器环境不支持加密');
    const base = await subtle().importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
    return subtle().deriveKey({ name: 'PBKDF2', salt, iterations: 200000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  async function lockNotes(config, password) {
    const notes = (config.slides || []).map(s => s.notes || '');
    if (!password || !notes.some(Boolean)) return config;
    const salt = root.crypto.getRandomValues(new Uint8Array(16)), iv = root.crypto.getRandomValues(new Uint8Array(12));
    const data = await subtle().encrypt({ name: 'AES-GCM', iv }, await noteKey(password, salt), new TextEncoder().encode(JSON.stringify(notes)));
    return { ...config, lockedNotes: { v: 1, salt: b64(salt), iv: b64(iv), data: b64(new Uint8Array(data)) },
      slides: config.slides.map(({ notes: _n, ...slide }) => slide) };
  }
  /* Returns a config with notes restored, or throws when the password is wrong. */
  async function unlockNotes(config, password) {
    const box = config.lockedNotes;
    if (!box) return config;
    let text;
    try {
      const plain = await subtle().decrypt({ name: 'AES-GCM', iv: unb64(box.iv) }, await noteKey(password, unb64(box.salt)), unb64(box.data));
      text = new TextDecoder().decode(plain);
    } catch (err) { throw subtle() ? new Error('密码不正确') : err; }
    const notes = JSON.parse(text);
    const { lockedNotes: _l, ...rest } = config;
    return { ...rest, slides: rest.slides.map((s, i) => notes[i] ? { ...s, notes: notes[i] } : s) };
  }

  /* Every place a project refers to a media file. Web addresses (http/https) and data: URLs
     are left alone; anything else is a local reference to bundle. */
  function mediaSlots(config) {
    const slots = [];
    const add = (owner, key, kind) => { if (typeof owner?.[key] === 'string' && owner[key].trim()) slots.push({ owner, key, kind }); };
    const objects = list => (Array.isArray(list) ? list : []).forEach(o => {
      if (o?.type === 'image') add(o, 'src', 'image');
      if (o?.type === 'media') add(o, 'src', 'media');
      if (o?.type === 'scene3d') (o.nodes || []).forEach(n => { if (n?.kind === 'gltf') add(n, 'src', 'model'); });
    });
    for (const s of config.slides || []) {
      objects(s.objects);
      if (s.type === 'gallery') (s.items || []).forEach(item => { add(item, 'src', item?.type === 'video' ? 'media' : 'image'); add(item, 'poster', 'image'); });
    }
    for (const m of config.masters || []) objects(m.objects);
    return slots;
  }
  const isLocalRef = src => !/^(https?:|data:|blob:|mailto:)/i.test(src.trim()) && !/^\/\//.test(src.trim());
  const localRefs = config => mediaSlots(config).filter(s => isLocalRef(s.owner[s.key]));
  /* Replace local references using a loader(path) → data URL | null; returns what was missing. */
  async function bundle(config, load) {
    const copy = JSON.parse(JSON.stringify(config));
    const missing = new Set();
    const cache = new Map();
    for (const { owner, key } of localRefs(copy)) {
      const ref = owner[key].trim();
      if (!cache.has(ref)) cache.set(ref, Promise.resolve().then(() => load(ref)).catch(() => null));
      const data = await cache.get(ref);
      if (data) owner[key] = data; else missing.add(ref);
    }
    return { config: copy, missing: [...missing] };
  }

  /* Drawing pad in the presenter view: a still copy of the current page with a pen surface over
     it. Strokes go to the show window over a BroadcastChannel, so the audience sees them live. */
  function inkPad(view, deck, channelName) {
    const doc = view.document;
    const bus = new view.BroadcastChannel(channelName);
    const strokes = new Map();
    let shown = -1, tool = 'pen', color = '#ff4d4f', drawing = null;
    const wrap = doc.createElement('section');
    wrap.className = 'ink-pad';
    const style = doc.createElement('style');
    style.textContent = `.ink-pad{margin:16px 0;padding:12px}.ink-stage{position:relative;width:100%;aspect-ratio:var(--ar,16/9);border-radius:8px;overflow:hidden;background:#060b14}
      .ink-stage>.shot{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}.ink-stage svg{position:absolute;inset:0;width:100%;height:100%;touch-action:none;cursor:crosshair}
      .ink-tools{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;align-items:center}.ink-tools button[aria-pressed=true]{background:#8bddff;color:#04121c}
      .ink-tools .sw{width:26px;height:26px;padding:0;border-radius:50%}`;
    doc.head.append(style);
    const stage = doc.createElement('div');
    stage.className = 'ink-stage';
    const shot = doc.createElement('div');
    shot.className = 'shot';
    const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
    stage.append(shot, svg);
    const tools = doc.createElement('div');
    tools.className = 'ink-tools';
    const pressed = {};
    const btn = (label, key, run) => {
      const b = doc.createElement('button');
      b.type = 'button'; b.textContent = label;
      if (key) { pressed[key] = b; b.setAttribute('aria-pressed', String(tool === key)); }
      b.addEventListener('click', run);
      tools.append(b);
      return b;
    };
    const setTool = t => { tool = t; for (const [k, b] of Object.entries(pressed)) b.setAttribute('aria-pressed', String(k === t)); };
    btn('画笔', 'pen', () => setTool('pen'));
    btn('荧光笔', 'highlighter', () => setTool('highlighter'));
    btn('橡皮', 'eraser', () => setTool('eraser'));
    btn('激光笔', 'laser', () => setTool('laser'));
    for (const c of ['#ff4d4f', '#ffd43b', '#4dabf7', '#51cf66', '#ffffff']) {
      const b = btn('', null, () => { color = c; if (tool === 'eraser' || tool === 'laser') setTool('pen'); });
      b.className = 'sw'; b.style.background = c; b.setAttribute('aria-label', '颜色 ' + c);
    }
    btn('清除本页', null, () => { strokes.set(shown, []); paint(); bus.postMessage({ type: 'set', index: shown, strokes: [] }); });
    const head = doc.createElement('h2');
    head.textContent = '在此批注（观众同步看到）';
    wrap.append(head, stage, tools);

    const size = () => [stage.clientWidth || 1, stage.clientHeight || 1];
    const smooth = pts => pts.length === 1 ? `M${pts[0][0]},${pts[0][1]} l0.01,0`
      : pts.slice(1).reduce((d, p, i) => d + (i < pts.length - 2 ? ` Q${p[0]},${p[1]} ${(p[0] + pts[i + 2][0]) / 2},${(p[1] + pts[i + 2][1]) / 2}` : ` L${p[0]},${p[1]}`), `M${pts[0][0]},${pts[0][1]}`);
    function pathFor(s) {
      const [w, h] = size();
      const p = doc.createElementNS('http://www.w3.org/2000/svg', 'path');
      p.setAttribute('d', smooth(s.points.map(([x, y]) => [x * w / 100, y * h / 100])));
      Object.entries({ fill: 'none', stroke: s.color, 'stroke-width': s.width * w / 1000, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', opacity: s.highlighter ? .4 : 1 })
        .forEach(([k, v]) => p.setAttribute(k, v));
      return p;
    }
    function paint() {
      const [w, h] = size();
      svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
      svg.replaceChildren(...(strokes.get(shown) || []).map(pathFor));
    }
    const at = e => { const r = stage.getBoundingClientRect(); return [+((e.clientX - r.left) / r.width * 100).toFixed(2), +((e.clientY - r.top) / r.height * 100).toFixed(2)]; };
    const near = (p, s) => s.points.some(q => Math.hypot(p[0] - q[0], p[1] - q[1]) < 2.5);
    svg.addEventListener('pointerdown', e => {
      e.preventDefault();
      try { svg.setPointerCapture(e.pointerId); } catch (_) { }
      const p = at(e);
      if (tool === 'laser') { drawing = { laser: true }; bus.postMessage({ type: 'laser', index: shown, at: p }); return; }
      if (tool === 'eraser') { drawing = { eraser: true }; erase(p); return; }
      const s = { points: [p], color, width: tool === 'highlighter' ? 18 : 4 };
      if (tool === 'highlighter') s.highlighter = true;
      if (!strokes.has(shown)) strokes.set(shown, []);
      strokes.get(shown).push(s);
      drawing = { s, path: pathFor(s) };
      svg.append(drawing.path);
    });
    function erase(p) {
      const list = strokes.get(shown) || [];
      const keep = list.filter(s => !near(p, s));
      if (keep.length === list.length) return;
      strokes.set(shown, keep); paint();
      bus.postMessage({ type: 'set', index: shown, strokes: keep });
    }
    svg.addEventListener('pointermove', e => {
      if (!drawing) return;
      const p = at(e);
      if (drawing.laser) { bus.postMessage({ type: 'laser', index: shown, at: p }); return; }
      if (drawing.eraser) { erase(p); return; }
      const pts = drawing.s.points, last = pts[pts.length - 1];
      if (Math.hypot(p[0] - last[0], p[1] - last[1]) < .15) return;
      pts.push(p);
      const [w, h] = size();
      drawing.path.setAttribute('d', smooth(pts.map(([x, y]) => [x * w / 100, y * h / 100])));
    });
    const up = () => {
      if (!drawing) return;
      if (drawing.laser) bus.postMessage({ type: 'laser', index: shown, at: null });
      else if (drawing.s) bus.postMessage({ type: 'set', index: shown, strokes: strokes.get(shown) });
      drawing = null;
    };
    svg.addEventListener('pointerup', up);
    svg.addEventListener('pointercancel', up);
    bus.onmessage = ({ data }) => {
      if (data?.type === 'set' && Number.isInteger(data.index)) { strokes.set(data.index, data.strokes || []); if (data.index === shown) paint(); }
      else if (data?.type === 'all') { for (const [i, list] of data.strokes || []) strokes.set(i, list); paint(); }
    };
    bus.postMessage({ type: 'hello' });
    view.addEventListener('resize', paint);

    // A still copy of the page as the show window draws it (cloned; live media become stills).
    function show(index) {
      if (index === shown) return;
      shown = index;
      const source = deck.slides[index]?.element;
      shot.replaceChildren();
      if (source) {
        const canvas = source.querySelector('.sk-canvas:not(.sk-template-objects)') || source;
        const r = canvas.getBoundingClientRect();
        stage.style.setProperty('--ar', `${r.width || 16}/${r.height || 9}`);
        const clone = canvas.cloneNode(true);
        clone.querySelectorAll('video,audio,canvas,iframe,script').forEach(n => n.replaceWith(doc.createElement('span')));
        clone.querySelectorAll('.sk-ink-layer').forEach(n => n.remove());
        // Same CSS as the show, scaled to the pad's width.
        if (!doc.getElementById('sk-pad-css')) {
          const css = doc.createElement('style');
          css.id = 'sk-pad-css';
          css.textContent = [...root.document.querySelectorAll('style')].map(s => s.textContent).join('\n');
          doc.head.append(css);
          doc.documentElement.setAttribute('data-slidekit-theme', root.document.documentElement.getAttribute('data-slidekit-theme') || 'dark');
        }
        Object.assign(clone.style, { position: 'absolute', left: '0', top: '0', width: r.width + 'px', height: r.height + 'px', transformOrigin: '0 0', margin: '0' });
        clone.classList.add('is-active');
        clone.querySelectorAll('.sk-reveal,.sk-entrance,.sk-entrance-pending').forEach(n => { n.style.opacity = '1'; n.style.transform = 'none'; });
        const holder = doc.createElement('div');
        holder.setAttribute('data-slidekit', '');
        holder.style.cssText = 'position:absolute;inset:0;overflow:hidden';
        holder.append(clone);
        shot.append(holder);
        requestAnimationFrame(() => { clone.style.transform = `scale(${stage.clientWidth / (r.width || 1)})`; });
      }
      paint();
    }
    return { element: wrap, show };
  }

  let popup;
  function closePresenter() {
    if (popup && !popup.closed) popup.close();
    popup = null;
  }
  function presenter(deck, config, { channel } = {}) {
    root.addEventListener('pagehide', closePresenter);
    return function openPresenter() {
      if (popup && !popup.closed) { popup.focus(); return; }
      popup = root.open('', '_blank', 'popup,width=920,height=680');
      if (!popup) { root.alert('无法打开演讲者视图，请允许弹窗后重试。'); return; }
      const view = popup;
      const doc = view.document;
      doc.title = 'SlideKit · 演讲者视图';
      doc.documentElement.lang = 'zh-CN';
      const css = doc.createElement('style');
      css.textContent = `*{box-sizing:border-box}body{margin:0;padding:clamp(16px,4vw,36px);font:16px/1.55 system-ui,sans-serif;background:#101825;color:#edf4ff}main{max-width:960px;margin:auto}header,nav{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px}h1{margin:0;font-size:1.4rem}h2{margin:0 0 8px;font-size:.85rem;color:#9fb6d2}p{margin:0;white-space:pre-wrap;overflow-wrap:anywhere}.pages{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:18px 0}section{padding:16px;border-radius:12px;border:1px solid #38506c;background:#19283a}.page-title{font-size:1.15rem;font-weight:700}.notes{min-height:180px;margin-bottom:16px;font-size:1.1rem}button{font:inherit;padding:8px 14px;border-radius:8px;border:1px solid #53759c;background:#243a53;color:inherit;cursor:pointer}button:focus-visible{outline:2px solid #8bddff}time{font:700 1.2rem ui-monospace,monospace;color:#8bddff}@media(max-width:480px){.pages{grid-template-columns:1fr}}`;
      doc.head.append(css);
      function el(tag, text, className) {
        const node = doc.createElement(tag);
        if (text) node.textContent = text;
        if (className) node.className = className;
        return node;
      }
      const main = el('main');
      const header = el('header');
      const clock = el('time', '00:00:00');
      clock.setAttribute('aria-label', '演讲用时');
      header.append(el('h1', '演讲者视图'), clock);
      const pages = el('div', null, 'pages');
      const currentBox = el('section'); const nextBox = el('section');
      const current = el('p', null, 'page-title'); const next = el('p', null, 'page-title');
      const steps = el('p');
      currentBox.append(el('h2', '当前页'), current, steps);
      nextBox.append(el('h2', '下一页'), next);
      pages.append(currentBox, nextBox);
      const notesBox = el('section', null, 'notes');
      const notes = el('p');
      notesBox.append(el('h2', '演讲者备注'), notes);
      // Locked notes: ask for the password here, then show them for the rest of the session.
      let unlocked = config.lockedNotes ? null : config;
      if (!unlocked) {
        const form = el('form');
        const pass = el('input');
        Object.assign(pass, { type: 'password', placeholder: '输入备注密码', autocomplete: 'off' });
        pass.setAttribute('aria-label', '备注密码');
        const go = el('button', '解锁备注');
        go.type = 'submit';
        const msg = el('p');
        msg.setAttribute('role', 'status');
        form.append(pass, go, msg);
        form.addEventListener('submit', async event => {
          event.preventDefault();
          try { unlocked = await unlockNotes(config, pass.value); form.remove(); update(); }
          catch (err) { msg.textContent = err.message; pass.select(); }
        });
        notesBox.append(form);
      }
      const actions = el('nav');
      actions.setAttribute('aria-label', '放映控制');
      function action(text, run) {
        const btn = el('button', text);
        btn.type = 'button';
        btn.addEventListener('click', () => { run(); update(); });
        actions.append(btn);
      }
      let started = Date.now();
      action('上一步', deck.retreat); action('下一步', deck.advance);
      action('重置计时', () => { started = Date.now(); });
      const pad = channel ? inkPad(view, deck, channel) : null;
      main.append(header, ...(pad ? [pad.element] : []), pages, notesBox, actions);
      doc.body.replaceChildren(main);
      function label(slide, index) {
        const heading = slide.title || slide.cn || slide.en || (slide.grad && [slide.grad.before, slide.grad.text, slide.grad.after].join('')) || slide.kicker || '未命名';
        return `${index + 1} · ${heading}`;
      }
      function update() {
        const { index, count, group, groups } = deck.presentationState();
        const slide = config.slides[index];
        if (!slide) return;
        pad?.show(index);
        current.textContent = label(slide, index);
        next.textContent = index + 1 < count ? label(config.slides[index + 1], index + 1) : '已到末页';
        steps.textContent = `${index + 1} / ${count} 页 · 动画 ${group} / ${groups} 组`;
        notes.textContent = !unlocked ? '备注已加密，输入密码后显示。' : unlocked.slides[index]?.notes || '本页没有备注。';
        const seconds = Math.max(0, Math.floor((Date.now() - started) / 1000));
        clock.textContent = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map(n => String(n).padStart(2, '0')).join(':');
      }
      doc.addEventListener('keydown', event => {
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        if (['ArrowRight', 'ArrowDown', 'PageDown'].includes(event.key) || (event.key === ' ' && event.target === doc.body)) deck.advance();
        else if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(event.key)) deck.retreat();
        else return;
        event.preventDefault(); update();
      });
      view.setInterval(update, 250);
      update(); view.focus();
    };
  }

  /* One file, fast to open, light on memory.
     Big files are not written into the project JSON. The project refers to each by id
     (sk-media:N), and the files sit at the very end of the HTML, one octet-stream script
     element per file (id sk-media-N, data-type = MIME type, base64 text inside), so the page
     (styles, scripts, project, first slide) arrives and renders before the media
     text is even parsed. Each file becomes a Blob only when it's needed, and its base64 text is
     dropped from the page right after. Files written before this (data: URLs inline) still open.

     media: (blobUrl) => Blob | null. When given, build() returns parts for
     SlideKitMedia.toBlob: strings, and { base64Of: Blob } that are encoded in chunks as the file
     is written, so a 400 MB export never exists as one string. Without it, build() returns the
     HTML string (command-line tools, or projects without blob: URLs). */
  const MEDIA_REF = 'sk-media:';
  function build(config, assets, { edit = false, start = 0, stripNotes = false, viewOnly = false, media = null } = {}) {
    if (stripNotes) config = { ...config, slides: config.slides.map(({ notes, ...slide }) => slide) };
    let projectJSON = encode(config);
    const files = [];
    if (media) {
      const ids = new Map();
      projectJSON = projectJSON.replace(/"(blob:[^"\\]+)"/g, (m, url) => {
        const blob = media(url);
        if (!blob) return m;
        if (!ids.has(url)) { ids.set(url, files.length); files.push(blob); }
        return `"${MEDIA_REF}${ids.get(url)}"`;
      });
    }
    const data = `<script type="application/json" id="${dataId}">${projectJSON}</script>`;
    // Placed last in <body>: after the scripts that render the show.
    const mediaParts = files.flatMap((blob, i) => [`<script type="application/octet-stream" id="sk-media-${i}" data-type="${String(blob.type || 'application/octet-stream').replace(/[^\w.+\/-]/g, '')}">`, { base64Of: blob }, '</script>']);
    const finish = html => {
      if (!media) return html;
      const at = html.lastIndexOf('</body>');
      return [html.slice(0, at), ...mediaParts, html.slice(at)];
    };
    // A play-only file leaves out the editor (and its re-open button); only the runtime ships.
    // A full export carries the editor gzip-packed (see packedAssets in cli/slidekit.js).
    const shipped = viewOnly ? {} : assets.packed
      ? Object.fromEntries(Object.entries(assets).filter(([k]) => !assets.packedKeys.includes(k)))
      : assets;
    const resources = `<script type="application/json" id="slidekit-assets">${encode(shipped)}</script>`;
    const initAssets = code('window.SlideKitAssets = JSON.parse(document.getElementById("slidekit-assets").textContent); document.getElementById("slidekit-assets").remove();')
      + (assets.cryptoLite && (!viewOnly || config.lockedNotes) ? code(assets.cryptoLite) : '');
    const theme = config.theme === 'light' ? 'light' : 'dark';
    const makeDocument = (css, body, className = '') => `<!doctype html><html lang="zh-CN" data-slidekit-theme="${theme}"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title(config.brand)}</title>${css}</head><body class="${className}">${body}</body></html>`;
    const has3d = (config.slides || []).some(s => s.objects?.some(o => o?.type === 'scene3d')) ||
      (config.masters || []).some(m => m.objects?.some(o => o?.type === 'scene3d'));
    const sceneRuntime = assets.three && assets.scene && (edit || has3d) ? code(assets.three) + code(assets.scene) : '';
    if (edit) {
      return finish(makeDocument(style(assets.css + '\n' + assets.editorCss), assets.editorBody + data + resources + bootstrap() + initAssets + sceneRuntime + code(assets.core) + code(assets.canvas) + code(assets.editor), 'ed-body'));
    }
    const init = `(() => {
      const config = SlideKitPortable.getProject(document);
      // Big files at the end of this file decode when a page first needs them.
      // The blocks come after this script: until the document has loaded they are not parsed
      // yet, and elements that asked for them are filled in as soon as it has.
      const resolveMedia = SlideKitPortable.pageMedia(document);
      SlideKit.setMediaResolver(resolveMedia);
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => SlideKit.retryMedia(), { once: true });
      const deck = SlideKit.render(config);
      const start = ${Number.isSafeInteger(start) ? start : 0};
      if (start > 0) deck.goTo(start);
      // Pen annotations; the presenter view draws on the same pages through a shared channel.
      const channel = 'slidekit-ink-' + Math.random().toString(36).slice(2);
      const ink = window.SlideKitInk ? SlideKitInk(deck, { host: document.body, channel }) : null;
      window.SlideKitInkApi = ink;
      // WPS-style show tools: zoom, magnifier, black/white screen, jump, overview, menu, timer, subtitles.
      window.SlideKitShowApi = window.SlideKitShow ? SlideKitShow(deck, { host: document.body, config, ink: () => ink }) : null;
      document.getElementById('sk-presenter').addEventListener('click', SlideKitPortable.presenter(deck, config, { channel }));
      const editButton = document.getElementById('sk-edit-project');
      // Opened by the SlideKit launcher (file.html#sk-edit): go straight into the editor.
      if (editButton && location.hash === '#sk-edit') {
        history.replaceState(null, '', location.pathname + location.search);
        setTimeout(() => editButton.click());
      }
      editButton?.addEventListener('click', async () => {
        SlideKitPortable.closePresenter();
        let project = config;
        // Editing needs the notes back; without the password the editor opens with notes removed.
        if (config.lockedNotes) {
          const pass = prompt('此文件的演讲者备注已加密。输入密码以编辑备注（取消则不带备注编辑）：');
          if (pass) { try { project = await SlideKitPortable.unlockNotes(config, pass); } catch (err) { alert(err.message + '，将不带备注打开编辑器。'); } }
        }
        // Ink drawn during the show can come along into the editor as page objects.
        if (ink?.hasInk() && confirm('保留放映时画的批注？\\n确定：作为对象加到对应页面，可在编辑器里修改或删除\\n取消：丢弃批注')) {
          project = SlideKitPortable.withInk(project, ink.inkObjects());
        }
        let assets;
        try { assets = await SlideKitPortable.unpackAssets(SlideKitAssets); }
        catch (err) { alert('这个浏览器无法解压编辑器（需要较新的 Chrome、Edge、Firefox 或 Safari 16.4+）：' + err.message); return; }
        // Every media ref becomes a blob: URL; the editor adopts the same Blobs (window.__skMedia
        // survives document.write), so nothing is decoded or copied twice.
        project = SlideKitPortable.resolveMedia(JSON.parse(JSON.stringify(project)), resolveMedia);
        const html = SlideKitPortable.build(project, assets, { edit: true });
        document.open(); document.write(html); document.close();
      });
    })();`;
    const editButton = '<div class="sk-project-actions"><button type="button" id="sk-presenter">演讲者视图</button>' + (viewOnly ? '' : '<button type="button" id="sk-edit-project">编辑工程</button>') + '</div>';
    const editStyle = '.sk-project-actions{position:fixed;right:16px;bottom:16px;z-index:115;display:flex;gap:6px}.sk-project-actions button{padding:8px 12px;border:1px solid var(--sk-line);border-radius:8px;background:var(--sk-bg);color:var(--sk-fg);cursor:pointer}@media(max-width:700px){.sk-project-actions{bottom:63px}}@media print{.sk-project-actions{display:none}}';
    return finish(makeDocument(style(assets.css + '\n' + editStyle), editButton + data + resources + bootstrap() + initAssets +
      (config.background === 'fluid' && assets.ink && assets.fluid ? code(assets.ink) + code(assets.fluid) : '') + sceneRuntime + code(assets.core) +
      (assets.annotate ? code(assets.annotate) : '') + (assets.show ? code(assets.show) : '') + code(init)));
  }

  /* Media blocks at the end of the file: id → { type, text or start/end }.
     In a page: the <script> nodes (decoded lazily, then removed). From text (opening a file in
     the editor, or the command line): positions, so nothing is copied until a file is used. */
  function mediaIndex(source) {
    const index = new Map();
    // A real block holds only base64 up to its </script>. The same tag text also appears inside
    // the bundled editor code (in this very function), so anything else is skipped.
    const re = /<script type="application\/octet-stream" id="sk-media-(\d+)" data-type="([^"]*)">/g;
    const base64 = /[^A-Za-z0-9+/=]/g;
    let m;
    while ((m = re.exec(source))) {
      const start = m.index + m[0].length;
      const end = source.indexOf('</script>', start);
      if (end < 0) break;
      base64.lastIndex = start;
      const stray = base64.exec(source);
      if (stray && stray.index < end) continue;
      index.set(MEDIA_REF + m[1], { type: m[2], start, end });
      re.lastIndex = end;
    }
    return index;
  }
  // Swap sk-media:N refs in a project for what resolve(ref) returns (blob: URL or data: URL).
  function resolveMedia(config, resolve) {
    const walk = node => {
      if (Array.isArray(node)) node.forEach((v, i) => { if (typeof v === 'string' && v.startsWith(MEDIA_REF)) node[i] = resolve(v) ?? v; else if (v && typeof v === 'object') walk(v); });
      else if (node && typeof node === 'object') for (const k of Object.keys(node)) { const v = node[k]; if (typeof v === 'string' && v.startsWith(MEDIA_REF)) node[k] = resolve(v) ?? v; else if (v && typeof v === 'object') walk(v); }
    };
    walk(config);
    return config;
  }
  /* The project from an exported HTML text. Media come back as data: URLs (command line), or —
     in the editor, with SlideKitMedia — as blob: URLs decoded straight from the text. */
  function readHTML(source) {
    const match = /<script type="application\/json" id="slidekit-project-v1">([^<]*)<\/script>/.exec(source);
    if (!match) throw new Error('不是包含工程数据的 SlideKit HTML 文件');
    const config = JSON.parse(match[1]);
    if (!match[1].includes(MEDIA_REF)) return config;
    const index = mediaIndex(source);
    const media = root?.SlideKitMedia;
    return resolveMedia(config, ref => {
      const at = index.get(ref);
      if (!at) return null;
      const text = source.slice(at.start, at.end);
      return media ? media.fromBlob(new Blob([media.bytesFromBase64(text)], { type: at.type })) : `data:${at.type};base64,${text}`;
    });
  }
  /* In an opened export: turn each media block into a Blob the first time a page needs it.
     Returns resolve(ref) → blob: URL, and keeps a Map of URL → Blob in window.__skMedia so the
     editor (opened from this page) can adopt them without another copy. */
  function pageMedia(doc) {
    const made = root.__skMedia instanceof Map ? root.__skMedia : (root.__skMedia = new Map());
    const urls = new Map();
    const bytesFrom = text => {
      if (Uint8Array.fromBase64) { try { return Uint8Array.fromBase64(text); } catch (_) { } }
      const bin = root.atob(text); const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    };
    const decode = ref => {
      if (urls.has(ref)) return urls.get(ref);
      const node = doc.getElementById('sk-media-' + ref.slice(MEDIA_REF.length));
      if (!node) return null;
      const blob = new Blob([bytesFrom(node.textContent)], { type: node.dataset.type || '' });
      node.remove(); // drop the base64 text once the bytes exist
      const url = URL.createObjectURL(blob);
      made.set(url, blob);
      urls.set(ref, url);
      return url;
    };
    return decode;
  }
  /* Add kept show annotations ({ pageIndex: inkObject }) to a copy of the project. */
  function withInk(config, objectsByPage) {
    const slides = config.slides.map((slide, i) => {
      const obj = objectsByPage[i];
      return obj ? { ...slide, objects: [...(slide.objects || []), obj] } : slide;
    });
    return { ...config, slides };
  }
  /* Restore the gzip-packed editor parts into the assets object (kept packed as well, so the
     editor can export again). */
  async function unpackAssets(assets) {
    if (!assets.packed || assets.editor) return assets;
    if (!root.DecompressionStream) throw new Error('不支持 DecompressionStream');
    const bin = Uint8Array.from(root.atob(assets.packed), c => c.charCodeAt(0));
    const text = await new Response(new Blob([bin]).stream().pipeThrough(new root.DecompressionStream('gzip'))).text();
    return Object.assign(assets, JSON.parse(text));
  }
  const api = { build, getProject, readHTML, presenter, closePresenter, mediaSlots, localRefs, bundle, lockNotes, unlockNotes, withInk, unpackAssets, pageMedia, resolveMedia, mediaIndex, MEDIA_REF };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SlideKitPortable = api;
})(typeof window !== 'undefined' ? window : null);
