/* ============================================================
   SlideKit v1.0 · 模块化 HTML 幻灯片框架
   提取并模块化自 ai-image-beta.html（AI IMAGE · 媒体评述与作文素材）
   ============================================================
   用法（声明式）：

     SlideKit.render({
       theme: 'dark',          // 'dark' | 'light'
       brand: 'MY DECK',
       background: 'gradient', // 'gradient' | 'none'（可选 WebGL 插件）
       slides: [ {type:'cover', ...}, {type:'cards', ...} ]
     });

   用法（编程式）：

     const deck = SlideKit.create(document.body);
     deck.add(SlideKit.layouts.cover({...}));
     deck.add(SlideKit.layouts.cards({...}));
     deck.show(0);

   版式（类 WPS 的"母版"）：
     cover     封面
     section   章节过渡页
     cards     多卡片（2/3/4 列）
     split     左右对比（支持 / 反对）
     angles    三栏立意
     steps     流程步骤
     quote     引文段落
     gallery   图片/视频图库
     table     表格
     thankyou  谢幕
     custom    自定义 HTML/节点

   任何卡片可带 detail 字段 → 悬浮自动放大阅读（＋角标）。
   ============================================================ */
(function (global) {
  'use strict';

  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const reducedMotion = global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const SVGNS = 'http://www.w3.org/2000/svg';

  /* ---------------- 小工具 ---------------- */
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }
  function isHttpUrl(s) { return /^https?:\/\//.test(s); }

  /* 把 detail 字段映射为 expand-card 的 data-* 属性 */
  const DETAIL_KEYS = [
    ['label', 'data-label'],
    ['title', 'data-title'],
    ['more', 'data-more'],
    ['note', 'data-note'],
    ['srcUrl', 'data-src-url'],
    ['srcLabel', 'data-src-label'],
  ];
  function applyDetail(node, item) {
    const d = (item && item.detail) || item;
    const has = DETAIL_KEYS.some(([k]) => d && d[k] != null);
    if (!has) return node;
    node.classList.add('sk-expand-card');
    node.tabIndex = 0;
    DETAIL_KEYS.forEach(([k, attr]) => {
      if (d[k] != null) node.setAttribute(attr, d[k]);
    });
    return node;
  }

  /* ============================================================
     版式渲染器：每个返回 {element, config}
     element: <section class="sk-slide ..."> 节点
     ============================================================ */
  const layouts = {

    /* ---------- 封面 ---------- */
    cover(cfg) {
      const sec = el('section', 'sk-slide sk-hero');
      const wrap = el('div', 'sk-wrap');
      const mark = el('div', 'sk-hero-mark sk-reveal');
      mark.append(
        el('span', 'sk-hero-orbit'),
        el('span', 'sk-hero-orbit two'),
        (() => { const f = el('span', 'sk-hero-frame'); f.append(el('i'), el('i')); return f; })(),
        (() => { const c = el('span', 'sk-hero-corners'); c.append(el('em'), el('em')); return c; })()
      );
      const title = el('h1', 'sk-title');
      if (cfg.ghost) title.append(el('b', null, cfg.ghost));
      const en = el('span', 'en', cfg.en || cfg.title || '');
      title.append(el('span', 'cn', cfg.cn || cfg.title || ''), en);
      mark.append(title);
      if (cfg.tagline) mark.append(el('p', 'sk-hero-tagline', cfg.tagline));
      wrap.append(mark);
      if (cfg.meta) {
        const meta = el('div', 'sk-hero-meta');
        (Array.isArray(cfg.meta) ? cfg.meta : [cfg.meta]).forEach((m, i) => {
          if (i) { const sep = el('span', null, m); meta.append(sep); } else meta.append(el('span', null, m));
        });
        wrap.append(meta);
      }
      sec.append(wrap);
      return { element: sec, config: cfg };
    },

    /* ---------- 章节过渡 ---------- */
    section(cfg) {
      const sec = el('section', 'sk-slide');
      const wrap = el('div', 'sk-wrap');
      if (cfg.kicker) wrap.append(el('p', 'sk-kicker sk-reveal', cfg.kicker));
      const h2 = el('h2', 'sk-h2 sk-reveal');
      if (cfg.grad) {
        const pre = document.createTextNode(cfg.grad.before || '');
        const g = el('span', 'sk-grad', cfg.grad.text);
        const post = document.createTextNode(cfg.grad.after || '');
        h2.append(pre, g, post);
      } else h2.textContent = cfg.title || '';
      wrap.append(h2);
      if (cfg.subtitle) wrap.append(el('p', 'sk-subtitle sk-reveal', cfg.subtitle));
      sec.append(wrap);
      return { element: sec, config: cfg };
    },

    /* ---------- 多卡片 ---------- */
    cards(cfg) {
      const sec = el('section', 'sk-slide');
      sec.dataset.size = 'compact';
      const wrap = el('div', 'sk-wrap');
      if (cfg.kicker) wrap.append(el('p', 'sk-kicker sk-reveal', cfg.kicker));
      const h2 = el('h2', 'sk-h2 sk-reveal');
      appendTitle(h2, cfg);
      wrap.append(h2);
      const items = cfg.items || [];
      const grid = el('div', 'sk-cards sk-reveal');
      const cols = cfg.cols || (items.length <= 2 ? 2 : items.length <= 3 ? 3 : 4);
      grid.classList.add('sk-cards-' + clamp(cols, 2, 4));
      items.forEach(item => {
        const card = el('article', 'sk-card');
        applyDetail(card, item);
        if (item.ico) card.append(el('span', 'sk-ico', item.ico));
        if (item.title) card.append(el('h3', null, item.title));
        if (item.text) card.append(el('p', null, item.text));
        grid.append(card);
      });
      wrap.append(grid);
      if (cfg.source) wrap.append(el('p', 'sk-source sk-reveal', cfg.source));
      sec.append(wrap);
      return { element: sec, config: cfg };
    },

    /* ---------- 正反对比 ---------- */
    split(cfg) {
      const sec = el('section', 'sk-slide');
      sec.dataset.size = 'compact';
      const wrap = el('div', 'sk-wrap');
      if (cfg.kicker) wrap.append(el('p', 'sk-kicker sk-reveal', cfg.kicker));
      const h2 = el('h2', 'sk-h2 sk-reveal');
      appendTitle(h2, cfg);
      wrap.append(h2);
      const box = el('div', 'sk-split sk-reveal');
      [['pro', cfg.pro, '支持的声音'], ['con', cfg.con, '反对的声音']].forEach(([kind, item, fallback]) => {
        if (!item) return;
        const card = el('div', 'sk-card sk-expand-card');
        applyDetail(card, item);
        card.append(el('span', 'sk-tag ' + kind, item.tag || fallback));
        card.append(el('p', null, item.text));
        card.tabIndex = 0;
        box.append(card);
      });
      wrap.append(box);
      if (cfg.source) wrap.append(el('p', 'sk-source sk-reveal', cfg.source));
      sec.append(wrap);
      return { element: sec, config: cfg };
    },

    /* ---------- 三栏立意 ---------- */
    angles(cfg) {
      const sec = el('section', 'sk-slide');
      sec.dataset.size = 'compact';
      const wrap = el('div', 'sk-wrap');
      if (cfg.kicker) wrap.append(el('p', 'sk-kicker sk-reveal', cfg.kicker));
      const h2 = el('h2', 'sk-h2 sk-reveal');
      appendTitle(h2, cfg);
      wrap.append(h2);
      const box = el('div', 'sk-angles sk-reveal');
      (cfg.items || []).forEach(item => {
        const card = el('article', 'sk-angle sk-expand-card');
        applyDetail(card, item);
        card.tabIndex = 0;
        card.append(el('h3', null, item.title));
        if (item.claim) card.append(el('p', 'sk-angle-claim', item.claim));
        if (item.line) card.append(el('p', 'sk-angle-line', item.line));
        if (item.for) card.append(el('p', 'sk-angle-for', '适合：' + item.for));
        box.append(card);
      });
      wrap.append(box);
      if (cfg.source) wrap.append(el('p', 'sk-source sk-reveal', cfg.source));
      sec.append(wrap);
      return { element: sec, config: cfg };
    },

    /* ---------- 流程步骤 ---------- */
    steps(cfg) {
      const sec = el('section', 'sk-slide');
      sec.dataset.size = 'compact';
      const wrap = el('div', 'sk-wrap');
      if (cfg.kicker) wrap.append(el('p', 'sk-kicker sk-reveal', cfg.kicker));
      const h2 = el('h2', 'sk-h2 sk-reveal');
      appendTitle(h2, cfg);
      wrap.append(h2);
      const box = el('div', 'sk-steps sk-reveal');
      (cfg.items || []).forEach(item => {
        const row = el('div', 'sk-step sk-expand-card');
        applyDetail(row, item);
        row.tabIndex = 0;
        if (item.no != null) row.append(el('span', 'sk-step-no', item.no));
        row.append(el('p', null, item.text));
        box.append(row);
      });
      wrap.append(box);
      if (cfg.source) wrap.append(el('p', 'sk-source sk-reveal', cfg.source));
      sec.append(wrap);
      return { element: sec, config: cfg };
    },

    /* ---------- 引文 / 段落 ---------- */
    quote(cfg) {
      const sec = el('section', 'sk-slide');
      sec.dataset.size = 'compact';
      const wrap = el('div', 'sk-wrap');
      if (cfg.kicker) wrap.append(el('p', 'sk-kicker sk-reveal', cfg.kicker));
      const h2 = el('h2', 'sk-h2 sk-reveal');
      appendTitle(h2, cfg);
      wrap.append(h2);
      const block = el('blockquote', 'sk-quote sk-reveal');
      (cfg.paragraphs || []).forEach(item => {
        const p = el('p', null, item.text);
        applyDetail(p, item);
        p.tabIndex = 0;
        block.append(p);
      });
      wrap.append(block);
      if (cfg.source) wrap.append(el('p', 'sk-source sk-reveal', cfg.source));
      sec.append(wrap);
      return { element: sec, config: cfg };
    },

    /* ---------- 图库 ---------- */
    gallery(cfg) {
      const sec = el('section', 'sk-slide');
      const wrap = el('div', 'sk-wrap');
      if (cfg.kicker) wrap.append(el('p', 'sk-kicker sk-reveal', cfg.kicker));
      const h2 = el('h2', 'sk-h2 sk-reveal');
      appendTitle(h2, cfg);
      wrap.append(h2);
      if (cfg.intro) wrap.append(el('p', 'sk-subtitle sk-reveal', cfg.intro));
      const grid = el('div', 'sk-gallery sk-reveal');
      (cfg.items || []).forEach(item => {
        const fig = el('figure', 'sk-thumb sk-expand-card');
        fig.tabIndex = 0;
        fig.dataset.img = item.src;
        fig.dataset.cap = item.cap || '';
        fig.dataset.type = item.type || 'image';
        if (item.poster) fig.dataset.poster = item.poster;
        const media = el(item.type === 'video' ? 'video' : 'img');
        media.alt = item.cap || '';
        if (item.type === 'video') {
          media.muted = true; media.loop = true; media.autoplay = true;
          media.setAttribute('playsinline', '');
          media.setAttribute('preload', 'metadata');
          if (item.poster) media.poster = item.poster;
        }
        const size = (nw, nh) => {
          const maxW = 158, maxH = 210;
          const scale = Math.min(maxW / Math.max(1, nw), maxH / Math.max(1, nh));
          media.style.width = Math.max(1, Math.round(nw * scale)) + 'px';
          media.style.height = Math.max(1, Math.round(nh * scale)) + 'px';
        };
        if (item.type === 'video') {
          media.addEventListener('loadedmetadata', () => size(media.videoWidth, media.videoHeight));
        } else {
          media.addEventListener('load', () => size(media.naturalWidth, media.naturalHeight));
        }
        media.src = item.src;
        if (item.type === 'video') media.play().catch(() => { });
        fig.append(media, el('span', null, item.cap || ''));
        grid.append(fig);
      });
      wrap.append(grid);
      if (cfg.source) wrap.append(el('p', 'sk-source sk-reveal', cfg.source));
      sec.append(wrap);
      return { element: sec, config: cfg };
    },

    /* ---------- 表格 ---------- */
    table(cfg) {
      const sec = el('section', 'sk-slide');
      const wrap = el('div', 'sk-wrap');
      if (cfg.kicker) wrap.append(el('p', 'sk-kicker sk-reveal', cfg.kicker));
      const h2 = el('h2', 'sk-h2 sk-reveal');
      appendTitle(h2, cfg);
      wrap.append(h2);
      if (cfg.caption) wrap.append(el('p', 'sk-caption sk-reveal', cfg.caption));
      const scroll = el('div', 'sk-table-scroll sk-reveal');
      scroll.tabIndex = 0;
      scroll.setAttribute('aria-label', cfg.ariaLabel || '数据表，可上下滚动');
      const table = el('table', 'sk-table');
      const thead = el('thead');
      const headRow = el('tr');
      (cfg.columns || []).forEach(name => headRow.append(el('th', null, name)));
      thead.append(headRow);
      table.append(thead);
      const tbody = el('tbody');
      (cfg.rows || []).forEach(row => {
        const tr = el('tr');
        (Array.isArray(row) ? row : (cfg.columns || []).map(c => row[c])).forEach(value => {
          const td = el('td', null, String(value ?? '—'));
          tr.append(td);
        });
        tbody.append(tr);
      });
      table.append(tbody);
      scroll.append(table);
      if (cfg.fallback) scroll.append(el('p', null, cfg.fallback));
      wrap.append(scroll);
      if (cfg.source) wrap.append(el('p', 'sk-caption sk-reveal', cfg.source));
      sec.append(wrap);
      return { element: sec, config: cfg };
    },

    /* ---------- 谢幕 ---------- */
    thankyou(cfg) {
      cfg = cfg || {};
      const sec = el('section', 'sk-slide sk-hero sk-thanks');
      const wrap = el('div', 'sk-wrap');
      const mark = el('div', 'sk-hero-mark sk-reveal');
      mark.append(
        el('span', 'sk-hero-orbit'),
        el('span', 'sk-hero-orbit two'),
        (() => { const f = el('span', 'sk-hero-frame'); f.append(el('i'), el('i')); return f; })(),
        (() => { const c = el('span', 'sk-hero-corners'); c.append(el('em'), el('em')); return c; })()
      );
      const title = el('h2', 'sk-title');
      if (cfg.ghost) title.append(el('b', null, cfg.ghost));
      title.append(
        el('span', 'cn', cfg.cn || '感谢观看'),
        el('span', 'en', cfg.en || cfg.cn || '感谢观看')
      );
      mark.append(title);
      if (cfg.tagline) mark.append(el('p', 'sk-hero-tagline', cfg.tagline));
      wrap.append(mark);
      sec.append(wrap);
      return { element: sec, config: cfg };
    },

    /* ---------- 自定义 ---------- */
    custom(cfg) {
      const sec = el('section', 'sk-slide');
      const wrap = el('div', 'sk-wrap');
      if (cfg.kicker) wrap.append(el('p', 'sk-kicker sk-reveal', cfg.kicker));
      const h2 = el('h2', 'sk-h2 sk-reveal');
      appendTitle(h2, cfg);
      wrap.append(h2);
      const body = el('div', 'sk-reveal');
      if (typeof cfg.html === 'string') body.innerHTML = cfg.html;
      else if (cfg.node) body.append(cfg.node);
      wrap.append(body);
      if (cfg.source) wrap.append(el('p', 'sk-source sk-reveal', cfg.source));
      sec.append(wrap);
      return { element: sec, config: cfg };
    },
  };

  /* 标题支持 {title, grad:{before,text,after}} */
  function appendTitle(h2, cfg) {
    if (cfg.grad) {
      h2.append(
        document.createTextNode(cfg.grad.before || ''),
        el('span', 'sk-grad', cfg.grad.text),
        document.createTextNode(cfg.grad.after || '')
      );
    } else {
      h2.textContent = cfg.title || '';
    }
  }

  /* ============================================================
     Deck：装配 + 导航 + 预览 + 工具条
     ============================================================ */
  function create(root, options) {
    options = options || {};
    const host = typeof root === 'string' ? $(root) : (root || document.body);
    host.dataset.slidekit = '';

    /* ---- 主题 ---- */
    const theme = options.theme || 'dark';
    document.documentElement.setAttribute('data-slidekit-theme', theme);

    /* ---- 结构 ---- */
    const stage = el('div', 'sk-stage');
    stage.setAttribute('aria-hidden', 'true');
    const deck = el('div', 'sk-deck');
    const topbar = el('header', 'sk-topbar');
    const brand = el('div', 'sk-brand', options.brand || 'SLIDEKIT');
    const track = el('div', 'sk-progress-track');
    track.append(el('i'));
    const readout = el('div', 'sk-page-readout');
    const pageNow = el('b', null, '01');
    readout.append(pageNow, ' / ', el('span', null, '00'));
    topbar.append(brand, track, readout);

    const dotsNav = el('nav', 'sk-dots');

    /* 背景插件挂载点 */
    const backgroundTarget = options.background !== 'none' ? stage : null;

    host.append(stage, topbar, deck, dotsNav);

    /* ---- 工具条：全屏 / 打印 ---- */
    const toolbar = el('div', 'sk-toolbar');
    const fsBtn = el('button', 'sk-tool-btn', '⛶ 全屏');
    fsBtn.type = 'button';
    fsBtn.title = '全屏放映 (F)';
    fsBtn.addEventListener('click', () => toggleFullscreen());
    const printBtn = el('button', 'sk-tool-btn', '⎙ 打印');
    printBtn.type = 'button';
    printBtn.title = '打印 / 导出 PDF (Ctrl+P)';
    printBtn.addEventListener('click', () => global.print());
    toolbar.append(fsBtn, printBtn);
    host.append(toolbar);

    function toggleFullscreen() {
      if (document.fullscreenElement) document.exitFullscreen().catch(() => { });
      else document.documentElement.requestFullscreen().catch(() => { });
    }

    /* ---- 状态 ---- */
    const slides = [];
    const dots = [];
    let current = 0;
    let lockUntil = 0;
    let wheelAccumulator = 0;

    const pageTotal = readout.lastElementChild;

    function nearestSlide() {
      const scrollTop = deck.scrollTop;
      let nearest = 0, distance = Infinity;
      slides.forEach((slide, index) => {
        const value = Math.abs(slide.element.offsetTop - scrollTop);
        if (value < distance) { distance = value; nearest = index; }
      });
      return nearest;
    }

    function goTo(index) {
      const next = clamp(index, 0, slides.length - 1);
      if (next === current && Math.abs(deck.scrollTop - slides[next].element.offsetTop) < 2) return;
      current = next;
      deck.scrollTo({ top: slides[next].element.offsetTop, behavior: reducedMotion ? 'auto' : 'smooth' });
      syncUI();
    }

    function syncUI() {
      const progress = slides.length > 1 ? current / (slides.length - 1) : 1;
      document.documentElement.style.setProperty('--sk-scroll-progress', progress.toFixed(3));
      pageNow.textContent = String(current + 1).padStart(2, '0');
      dots.forEach((dot, index) => dot.classList.toggle('active', index === current));
      slides.forEach((slide, index) => slide.element.classList.toggle('is-active', index === current));
      const last = slides[slides.length - 1];
      document.body.classList.toggle('sk-is-thanks', !!(last && last.config.type === 'thankyou' && current === slides.length - 1));
      dismissPreview();
      if (options.onSlideChange) options.onSlideChange(current, slides[current]);
    }

    /* ---- 添加幻灯片 ---- */
    function add(spec) {
      const layout = layouts[spec.type];
      if (!layout) throw new Error('SlideKit: unknown layout "' + spec.type + '"');
      const built = layout(spec);
      built.element.dataset.page = String(slides.length + 1).padStart(2, '0');
      deck.append(built.element);
      slides.push(built);
      const button = el('button', 'sk-dot');
      button.type = 'button';
      button.setAttribute('aria-label', '第 ' + slides.length + ' 页' + (spec.label ? ' · ' + spec.label : ''));
      button.addEventListener('click', () => goTo(slides.indexOf(built)));
      dotsNav.append(button);
      dots.push(button);
      pageTotal.textContent = String(slides.length).padStart(2, '0');
      bindExpandCards(built.element);
      return built;
    }

    function addAll(list) { return (list || []).map(add); }

    /* ---- 滚轮 / 滚动 / 键盘 ---- */
    let scrollTimer = 0;
    let scrollPending = false;
    let previousScrollTop = 0;

    deck.addEventListener('wheel', event => {
      const list = event.target instanceof Element ? event.target.closest('.sk-table-scroll, .sk-gallery') : null;
      if (list && list.scrollHeight > list.clientHeight + 1) {
        wheelAccumulator = 0;
        return;
      }
      event.preventDefault();
      dismissPreview();
      const now = performance.now();
      if (now < lockUntil) return;
      let delta = event.deltaY;
      if (event.deltaMode === 1) delta *= 16;
      else if (event.deltaMode === 2) delta *= 100;
      wheelAccumulator += delta;
      if (Math.abs(wheelAccumulator) < 44) return;
      const direction = wheelAccumulator > 0 ? 1 : -1;
      wheelAccumulator = 0;
      lockUntil = now + 600;
      goTo(current + direction);
    }, { passive: false });

    deck.addEventListener('scroll', () => {
      const delta = deck.scrollTop - previousScrollTop;
      previousScrollTop = deck.scrollTop;
      deck.style.setProperty('--sk-scroll-shift', clamp(delta * .16, -8, 8) + 'px');
      deck.classList.add('is-scrolling');
      clearTimeout(scrollTimer);
      scrollTimer = setTimeout(() => {
        deck.classList.remove('is-scrolling');
        deck.style.setProperty('--sk-scroll-shift', '0px');
      }, 150);
      if (backgroundApi && backgroundApi.setScroll) backgroundApi.setScroll(deck.scrollTop / Math.max(1, innerHeight));
      if (scrollPending) return;
      scrollPending = true;
      requestAnimationFrame(() => {
        scrollPending = false;
        const index = nearestSlide();
        if (index !== current) { current = index; syncUI(); }
      });
    }, { passive: true });

    global.addEventListener('keydown', event => {
      const tag = (document.activeElement && document.activeElement.tagName) || '';
      if (tag === 'SELECT' || (document.activeElement && document.activeElement.closest && document.activeElement.closest('.sk-table-scroll'))) return;
      if ((tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'BUTTON') && (event.key === ' ' || event.key === 'Spacebar')) return;
      switch (event.key) {
        case 'ArrowDown': case 'PageDown': case 'ArrowRight': case ' ':
          event.preventDefault(); goTo(current + 1); break;
        case 'ArrowUp': case 'PageUp': case 'ArrowLeft':
          event.preventDefault(); goTo(current - 1); break;
        case 'Home': event.preventDefault(); goTo(0); break;
        case 'End': event.preventDefault(); goTo(slides.length - 1); break;
        case 'f': case 'F': toggleFullscreen(); break;
        default: break;
      }
    });

    /* ============================================================
       卡片悬浮放大预览（提取自原 card-preview 系统，简化）
       ============================================================ */
    const previewBackdrop = el('div', 'sk-preview-backdrop');
    previewBackdrop.setAttribute('aria-hidden', 'true');
    const cardPreview = el('article', 'sk-preview');
    cardPreview.setAttribute('aria-hidden', 'true');
    host.append(previewBackdrop, cardPreview);
    let previewSource = null;
    let previewInteractiveTimer = 0;
    let previewWasEntered = false;

    function showCardPreview(card) {
      if (innerWidth <= 720) return;
      const hostSlide = card.closest('.sk-slide');
      if (hostSlide && !hostSlide.classList.contains('is-active')) return;
      if (previewSource === card && document.body.classList.contains('sk-has-preview')) return;
      clearTimeout(previewInteractiveTimer);
      hideCardPreview(previewSource, false);
      previewSource = card;
      previewWasEntered = false;
      document.body.classList.remove('sk-preview-active');
      cardPreview.style.width = '';
      cardPreview.style.height = '';

      const isThumb = card.classList.contains('sk-thumb');
      if (isThumb) {
        cardPreview.classList.add('is-image');
        const isVideo = card.dataset.type === 'video';
        const media = el(isVideo ? 'video' : 'img');
        if (isVideo) {
          media.muted = true; media.loop = true; media.autoplay = true;
          media.setAttribute('playsinline', '');
          if (card.dataset.poster) media.poster = card.dataset.poster;
        }
        media.alt = card.dataset.cap || '';
        const cap = el('div', 'pv-cap', card.dataset.cap || '');
        cardPreview.replaceChildren(media, cap);
        const place = () => {
          if (previewSource !== card) return;
          const w = innerWidth * .72, h = innerHeight * .78;
          cardPreview.style.width = w + 'px';
          cardPreview.style.height = h + 'px';
          finishPreviewLayout(card, { x: (innerWidth - w) / 2, y: (innerHeight - h) / 2 });
        };
        if (isVideo) {
          media.addEventListener('loadedmetadata', place, { once: true });
          media.src = card.dataset.img || '';
          media.play().catch(() => { });
          if (media.readyState >= 1) place();
        } else {
          media.addEventListener('load', place, { once: true });
          media.src = card.dataset.img || '';
          if (media.complete && media.naturalWidth) place();
        }
      } else if (card.dataset.more !== undefined) {
        cardPreview.classList.remove('is-image');
        cardPreview.classList.add('is-article');
        const nodes = [];
        if (card.dataset.label) nodes.push(el('span', 'pv-tag', card.dataset.label));
        if (card.dataset.title) nodes.push(el('h3', null, card.dataset.title));
        card.dataset.more.split('||').map(s => s.trim()).filter(Boolean)
          .forEach(text => nodes.push(el('p', null, text)));
        if (card.dataset.note) nodes.push(el('div', 'pv-note', card.dataset.note));
        const srcUrl = card.dataset.srcUrl || '';
        if (isHttpUrl(srcUrl)) {
          const a = el('a', 'pv-src-link', (card.dataset.srcLabel || '核对来源') + ' ↗');
          a.href = srcUrl; a.target = '_blank'; a.rel = 'noopener noreferrer';
          nodes.push(a);
        }
        cardPreview.replaceChildren(...nodes);
        finishPreviewLayout(card, null);
      } else {
        cardPreview.classList.remove('is-image', 'is-article');
        const icon = card.querySelector('.sk-ico');
        const heading = card.querySelector('h3');
        const detail = card.querySelector('p');
        cardPreview.replaceChildren(...[icon, heading, detail].filter(Boolean).map(n => n.cloneNode(true)));
        finishPreviewLayout(card, null);
      }
    }

    function finishPreviewLayout(card, target) {
      if (previewSource !== card) return;
      const sourceRect = card.getBoundingClientRect();
      const previewWidth = cardPreview.offsetWidth;
      const previewHeight = cardPreview.offsetHeight;
      const targetX = target ? target.x : (innerWidth - previewWidth) / 2;
      const targetY = target ? target.y : (innerHeight - previewHeight) / 2;
      cardPreview.classList.add('is-resetting');
      cardPreview.style.setProperty('--pv-from-x', sourceRect.left.toFixed(1) + 'px');
      cardPreview.style.setProperty('--pv-from-y', sourceRect.top.toFixed(1) + 'px');
      cardPreview.style.setProperty('--pv-target-x', targetX.toFixed(1) + 'px');
      cardPreview.style.setProperty('--pv-target-y', targetY.toFixed(1) + 'px');
      cardPreview.style.setProperty('--pv-scale-x', (sourceRect.width / Math.max(1, previewWidth)).toFixed(4));
      cardPreview.style.setProperty('--pv-scale-y', (sourceRect.height / Math.max(1, previewHeight)).toFixed(4));
      card.classList.add('is-preview-source');
      void cardPreview.offsetWidth;
      cardPreview.classList.remove('is-resetting');
      requestAnimationFrame(() => {
        if (previewSource !== card) return;
        document.body.classList.add('sk-has-preview');
        previewInteractiveTimer = setTimeout(() => {
          if (previewSource !== card) return;
          if (card.classList.contains('sk-thumb')) return;
          document.body.classList.add('sk-preview-active');
          if (cardPreview.matches(':hover')) previewWasEntered = true;
        }, 540);
      });
    }

    function hideCardPreview(card) {
      if (!card || previewSource !== card) return;
      clearTimeout(previewInteractiveTimer);
      previewSource = null;
      previewWasEntered = false;
      card.classList.remove('is-preview-source');
      document.body.classList.remove('sk-preview-active', 'sk-has-preview');
    }

    function dismissPreview() {
      clearTimeout(previewInteractiveTimer);
      if (previewSource) previewSource.classList.remove('is-preview-source');
      previewSource = null;
      document.body.classList.remove('sk-preview-active', 'sk-has-preview');
    }

    cardPreview.addEventListener('pointerleave', () => {
      if (!previewWasEntered || !previewSource) return;
      hideCardPreview(previewSource);
    });
    previewBackdrop.addEventListener('click', () => hideCardPreview(previewSource));
    global.addEventListener('keydown', event => {
      if (event.key === 'Escape') hideCardPreview(previewSource);
    });

    function bindExpandCards(scope) {
      $$('.sk-expand-card', scope).forEach(card => {
        card.addEventListener('pointerenter', () => showCardPreview(card));
        card.addEventListener('focus', () => showCardPreview(card));
        card.addEventListener('blur', () => { if (!card.matches(':hover')) hideCardPreview(card); });
        /* 鼠标离开卡片：若未进入放大面板，稍候自动收起（hover-union 简化版） */
        card.addEventListener('pointerleave', () => {
          setTimeout(() => {
            if (previewSource !== card) return;
            if (cardPreview.matches(':hover') || card.matches(':hover')) return;
            hideCardPreview(card);
          }, 140);
        });
        card.addEventListener('pointermove', event => {
          const rect = card.getBoundingClientRect();
          card.style.setProperty('--sk-mx', ((event.clientX - rect.left) / rect.width * 100).toFixed(1) + '%');
          card.style.setProperty('--sk-my', ((event.clientY - rect.top) / rect.height * 100).toFixed(1) + '%');
        });
      });
    }

    /* ---- 背景插件 ---- */
    let backgroundApi = null;
    if (backgroundTarget && global.SlideKitBackground) {
      try {
        backgroundApi = global.SlideKitBackground(backgroundTarget, options);
      } catch (err) { console.warn('[SlideKit] background plugin failed:', err); }
    }

    /* ---- resize ---- */
    let resizeTimer = 0;
    function handleResize() {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (backgroundApi && backgroundApi.resize) backgroundApi.resize();
        if (slides[current]) deck.scrollTo({ top: slides[current].element.offsetTop, behavior: 'auto' });
        if (innerWidth <= 720) dismissPreview();
      }, 100);
    }
    global.addEventListener('resize', handleResize);
    global.addEventListener('orientationchange', handleResize);

    /* ---- 对外 API ---- */
    const api = {
      add, addAll, goTo, next: () => goTo(current + 1), prev: () => goTo(current - 1),
      get current() { return current; },
      get count() { return slides.length; },
      slides,
      element: deck,
      show(index) { goTo(index); },
      refresh() {
        slides.forEach((s, i) => { s.element.dataset.page = String(i + 1).padStart(2, '0'); });
        syncUI();
      },
      syncUI,
    };

    function boot() {
      current = nearestSlide();
      syncUI();
    }
    if (document.readyState === 'complete') requestAnimationFrame(boot);
    else global.addEventListener('load', () => requestAnimationFrame(boot), { once: true });

    return api;
  }

  /* ---------------- 声明式入口 ---------------- */
  function render(config) {
    const deck = create(document.body, config);
    deck.addAll(config.slides || []);
    return deck;
  }

  global.SlideKit = { create, render, layouts, version: '1.0.0' };
})(window);
