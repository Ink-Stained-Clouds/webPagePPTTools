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

  let popup;
  function closePresenter() {
    if (popup && !popup.closed) popup.close();
    popup = null;
  }
  function presenter(deck, config) {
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
      main.append(header, pages, notesBox, actions);
      doc.body.replaceChildren(main);
      function label(slide, index) {
        const heading = slide.title || slide.cn || slide.en || (slide.grad && [slide.grad.before, slide.grad.text, slide.grad.after].join('')) || slide.kicker || '未命名';
        return `${index + 1} · ${heading}`;
      }
      function update() {
        const { index, count, group, groups } = deck.presentationState();
        const slide = config.slides[index];
        if (!slide) return;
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

  function build(config, assets, { edit = false, start = 0, stripNotes = false, viewOnly = false } = {}) {
    if (stripNotes) config = { ...config, slides: config.slides.map(({ notes, ...slide }) => slide) };
    const data = `<script type="application/json" id="${dataId}">${encode(config)}</script>`;
    // A play-only file leaves out the editor (and its re-open button); only the runtime ships.
    const shipped = viewOnly ? {} : assets;
    const resources = `<script type="application/json" id="slidekit-assets">${encode(shipped)}</script>`;
    const initAssets = code('window.SlideKitAssets = JSON.parse(document.getElementById("slidekit-assets").textContent); document.getElementById("slidekit-assets").remove();')
      + (assets.cryptoLite && (!viewOnly || config.lockedNotes) ? code(assets.cryptoLite) : '');
    const theme = config.theme === 'light' ? 'light' : 'dark';
    const makeDocument = (css, body, className = '') => `<!doctype html><html lang="zh-CN" data-slidekit-theme="${theme}"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title(config.brand)}</title>${css}</head><body class="${className}">${body}</body></html>`;
    const has3d = (config.slides || []).some(s => s.objects?.some(o => o?.type === 'scene3d')) ||
      (config.masters || []).some(m => m.objects?.some(o => o?.type === 'scene3d'));
    const sceneRuntime = assets.three && assets.scene && (edit || has3d) ? code(assets.three) + code(assets.scene) : '';
    if (edit) {
      return makeDocument(style(assets.css + '\n' + assets.editorCss), assets.editorBody + data + resources + bootstrap() + initAssets + sceneRuntime + code(assets.core) + code(assets.canvas) + code(assets.editor), 'ed-body');
    }
    const init = `(() => {
      const config = SlideKitPortable.getProject(document);
      const deck = SlideKit.render(config);
      const start = ${Number.isSafeInteger(start) ? start : 0};
      if (start > 0) deck.goTo(start);
      document.getElementById('sk-presenter').addEventListener('click', SlideKitPortable.presenter(deck, config));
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
        const html = SlideKitPortable.build(project, SlideKitAssets, { edit: true });
        document.open(); document.write(html); document.close();
      });
    })();`;
    const editButton = '<div class="sk-project-actions"><button type="button" id="sk-presenter">演讲者视图</button>' + (viewOnly ? '' : '<button type="button" id="sk-edit-project">编辑工程</button>') + '</div>';
    const editStyle = '.sk-project-actions{position:fixed;right:16px;bottom:16px;z-index:115;display:flex;gap:6px}.sk-project-actions button{padding:8px 12px;border:1px solid var(--sk-line);border-radius:8px;background:var(--sk-bg);color:var(--sk-fg);cursor:pointer}@media(max-width:700px){.sk-project-actions{bottom:63px}}@media print{.sk-project-actions{display:none}}';
    return makeDocument(style(assets.css + '\n' + editStyle), editButton + data + resources + bootstrap() + initAssets +
      (config.background === 'fluid' && assets.ink && assets.fluid ? code(assets.ink) + code(assets.fluid) : '') + sceneRuntime + code(assets.core) + code(init));
  }

  function readHTML(source) {
    const match = /<script type="application\/json" id="slidekit-project-v1">([^<]*)<\/script>/.exec(source);
    if (!match) throw new Error('不是包含工程数据的 SlideKit HTML 文件');
    return JSON.parse(match[1]);
  }
  const api = { build, getProject, readHTML, presenter, closePresenter, mediaSlots, localRefs, bundle, lockNotes, unlockNotes };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SlideKitPortable = api;
})(typeof window !== 'undefined' ? window : null);
