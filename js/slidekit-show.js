/* ============================================================
   SlideKit · 放映辅助（WPS / PowerPoint 放映时的常用功能）
   SlideKitShow(deck, { host, config, ink })
     缩放：Ctrl+滚轮、双指捏合、+ / -（= 也可）放大缩小，拖动平移，0 复原
     放大镜：Z 开关，跟随鼠标或手指
     黑屏 B（或 .）、白屏 W（或 ,），再按一次或任意键回来
     跳页：输入页码后回车
     页面总览：G 开关（也可在右键菜单），点缩略图跳过去
     右键菜单：翻页、定位、总览、画笔工具、黑白屏、计时、字幕、全屏、结束放映
     计时 T：放映用时 + 当前时间；字幕 S：把本页演讲者备注显示为底部字幕
     鼠标静止 2 秒自动隐藏
   Esc 依次关闭：菜单 → 总览 → 黑白屏 → 放大镜 → 缩放。
   ============================================================ */
(function (global) {
  'use strict';
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const pad2 = n => String(n).padStart(2, '0');

  function SlideKitShow(deck, options = {}) {
    const host = options.host || document.body;
    const config = options.config || {};
    const ink = () => options.ink?.() || null;
    const state = () => deck.presentationState();
    const slideEl = () => deck.slides[state().index]?.element;

    /* ---------------- Zoom and pan ---------------- */
    let zoom = 1, panX = 0, panY = 0;
    function applyZoom() {
      const node = slideEl();
      deck.slides.forEach(s => { if (s.element !== node) { s.element.style.transform = ''; s.element.classList.remove('sk-zoomed'); } });
      if (!node) return;
      node.classList.toggle('sk-zoomed', zoom > 1);
      node.style.transformOrigin = '0 0';
      node.style.transform = zoom > 1 ? `translate(${panX}px, ${panY}px) scale(${zoom})` : '';
      host.classList.toggle('sk-show-zoomed', zoom > 1);
      badge('zoom', zoom > 1 ? `${Math.round(zoom * 100)}%` : '');
    }
    // Zoom around a point (client coords), keeping that point still on screen.
    function zoomAt(factor, cx, cy) {
      const node = slideEl();
      if (!node) return;
      const r = node.getBoundingClientRect();
      const base = { left: r.left - panX, top: r.top - panY }; // untransformed origin
      const next = Math.min(6, Math.max(1, zoom * factor));
      if (next === zoom) return;
      // Content point under the cursor stays fixed: p = base + pan + c*zoom.
      const contentX = (cx - base.left - panX) / zoom, contentY = (cy - base.top - panY) / zoom;
      panX = cx - base.left - contentX * next;
      panY = cy - base.top - contentY * next;
      zoom = next;
      clampPan();
      applyZoom();
    }
    function clampPan() {
      const node = slideEl();
      if (!node || zoom <= 1) { panX = panY = 0; zoom = Math.max(1, zoom); return; }
      const w = node.offsetWidth, h = node.offsetHeight;
      panX = Math.min(0, Math.max(w - w * zoom, panX));
      panY = Math.min(0, Math.max(h - h * zoom, panY));
    }
    function resetZoom() { zoom = 1; panX = panY = 0; applyZoom(); }
    const center = () => { const r = slideEl()?.getBoundingClientRect() || { left: 0, top: 0, width: innerWidth, height: innerHeight }; return [r.left + r.width / 2, r.top + r.height / 2]; };

    host.addEventListener('wheel', event => {
      if (!(event.ctrlKey || event.metaKey) || overlayOpen()) return;
      event.preventDefault();
      event.stopPropagation();
      zoomAt(event.deltaY < 0 ? 1.2 : 1 / 1.2, event.clientX, event.clientY);
    }, { passive: false, capture: true });

    // Drag to pan while zoomed (not while a pen tool is in use).
    let drag = null;
    host.addEventListener('pointerdown', event => {
      if (zoom <= 1 || event.button !== 0 || ink()?.tool !== 'none' && ink()?.tool != null) return;
      if (event.target.closest('button,a,input,select,textarea,video,audio,.sk-show-ui')) return;
      drag = { id: event.pointerId, x: event.clientX - panX, y: event.clientY - panY, moved: false };
    }, true);
    host.addEventListener('pointermove', event => {
      if (!drag || event.pointerId !== drag.id || pinch) return;
      const nx = event.clientX - drag.x, ny = event.clientY - drag.y;
      if (!drag.moved && Math.hypot(nx - panX, ny - panY) < 4) return;
      drag.moved = true;
      panX = nx; panY = ny;
      clampPan();
      applyZoom();
    }, true);
    host.addEventListener('pointerup', () => { if (drag?.moved) suppressClick = Date.now(); drag = null; }, true);
    // A drag that panned must not also count as a click that turns the page.
    let suppressClick = 0;
    host.addEventListener('click', event => { if (Date.now() - suppressClick < 300) { event.stopPropagation(); event.preventDefault(); } }, true);

    // Two-finger pinch.
    const touches = new Map();
    let pinch = null;
    host.addEventListener('pointerdown', event => {
      if (event.pointerType !== 'touch') return;
      touches.set(event.pointerId, [event.clientX, event.clientY]);
      if (touches.size === 2) {
        const [a, b] = [...touches.values()];
        pinch = { dist: Math.hypot(a[0] - b[0], a[1] - b[1]), zoom };
        drag = null;
      }
    }, true);
    host.addEventListener('pointermove', event => {
      if (!touches.has(event.pointerId)) return;
      touches.set(event.pointerId, [event.clientX, event.clientY]);
      if (!pinch || touches.size < 2) return;
      event.preventDefault();
      const [a, b] = [...touches.values()];
      const dist = Math.hypot(a[0] - b[0], a[1] - b[1]);
      zoomAt(pinch.zoom * dist / pinch.dist / zoom, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    }, true);
    const lift = event => { touches.delete(event.pointerId); if (touches.size < 2) pinch = null; };
    host.addEventListener('pointerup', lift, true);
    host.addEventListener('pointercancel', lift, true);

    /* ---------------- Magnifier ---------------- */
    let lens = null;
    const LENS = 220, LENS_ZOOM = 2.2;
    function toggleLens(on = !lens) {
      if (!on) { lens?.remove(); lens = null; host.classList.remove('sk-show-lens'); return; }
      lens = el('div', 'sk-lens sk-show-ui');
      lens.setAttribute('aria-hidden', 'true');
      lens.hidden = true;
      host.append(lens);
      host.classList.add('sk-show-lens');
    }
    function moveLens(x, y) {
      if (!lens) return;
      const node = slideEl();
      if (!node) return;
      // A live clone of the page, scaled up and offset so (x, y) sits in the middle of the lens.
      if (lens.dataset.page !== String(state().index) || !lens.firstChild) {
        lens.replaceChildren();
        const r = node.getBoundingClientRect();
        const copy = node.cloneNode(true);
        copy.removeAttribute('id');
        copy.querySelectorAll('video,audio,iframe,canvas').forEach(n => n.replaceWith(el('span')));
        copy.classList.add('is-active');
        Object.assign(copy.style, { position: 'absolute', margin: '0', width: r.width + 'px', height: r.height + 'px', transform: 'none', transformOrigin: '0 0', pointerEvents: 'none' });
        const frame = el('div', 'sk-lens-frame');
        frame.setAttribute('data-slidekit', '');
        frame.append(copy);
        lens.append(frame);
        lens.dataset.page = String(state().index);
      }
      const r = node.getBoundingClientRect();
      const copy = lens.querySelector('.sk-slide');
      copy.style.transform = `scale(${LENS_ZOOM})`;
      copy.style.left = `${LENS / 2 - (x - r.left) * LENS_ZOOM}px`;
      copy.style.top = `${LENS / 2 - (y - r.top) * LENS_ZOOM}px`;
      Object.assign(lens.style, { left: `${x - LENS / 2}px`, top: `${y - LENS / 2}px` });
      lens.hidden = false;
    }
    host.addEventListener('pointermove', event => { if (lens) moveLens(event.clientX, event.clientY); });
    host.addEventListener('pointerleave', () => { if (lens) lens.hidden = true; });

    /* ---------------- Black / white screen ---------------- */
    const curtain = el('div', 'sk-curtain sk-show-ui');
    curtain.hidden = true;
    curtain.setAttribute('role', 'presentation');
    curtain.addEventListener('click', event => { event.stopPropagation(); setCurtain(null); });
    host.append(curtain);
    function setCurtain(kind) {
      const same = curtain.dataset.kind === kind;
      curtain.hidden = !kind || same;
      curtain.dataset.kind = curtain.hidden ? '' : kind;
      // Media pauses under the curtain, like PowerPoint.
      if (!curtain.hidden) slideEl()?.querySelectorAll('video,audio').forEach(m => { if (!m.paused) { m.pause(); m.dataset.skResume = '1'; } });
      else slideEl()?.querySelectorAll('video[data-sk-resume],audio[data-sk-resume]').forEach(m => { delete m.dataset.skResume; m.play().catch(() => { }); });
    }

    /* ---------------- Jump to page ---------------- */
    let typed = '', typedTimer = 0;
    const jumpBox = el('div', 'sk-jump sk-show-ui');
    jumpBox.hidden = true;
    jumpBox.setAttribute('role', 'status');
    host.append(jumpBox);
    function typeDigit(d) {
      typed = (typed + d).slice(-4);
      jumpBox.textContent = `跳到第 ${typed} 页（回车确定）`;
      jumpBox.hidden = false;
      clearTimeout(typedTimer);
      typedTimer = setTimeout(clearTyped, 3000);
    }
    function clearTyped() { typed = ''; jumpBox.hidden = true; }
    function go(index) { resetZoom(); deck.goTo(index); }

    /* ---------------- Overview (all pages) ---------------- */
    let overview = null;
    function toggleOverview(on = !overview) {
      if (!on) { overview?.remove(); overview = null; return; }
      overview = el('div', 'sk-overview sk-show-ui');
      overview.setAttribute('role', 'dialog');
      overview.setAttribute('aria-label', '全部页面');
      const grid = el('div', 'sk-overview-grid');
      const { index: now } = state();
      deck.slides.forEach((slide, i) => {
        const card = el('button', 'sk-overview-card' + (i === now ? ' is-current' : ''));
        card.type = 'button';
        card.setAttribute('aria-label', `第 ${i + 1} 页`);
        const shot = el('div', 'sk-overview-shot');
        shot.setAttribute('data-slidekit', '');
        // Full size from the start (aspect-ratio), so a quick click never meets a collapsed card.
        shot.style.aspectRatio = `${innerWidth} / ${innerHeight}`;
        const copy = slide.element.cloneNode(true);
        copy.removeAttribute('id');
        copy.classList.add('is-active');
        copy.querySelectorAll('video,audio,iframe,canvas,.sk-ink-layer').forEach(n => n.replaceWith(el('span')));
        copy.querySelectorAll('.sk-reveal,.sk-entrance,.sk-entrance-pending').forEach(n => { n.style.opacity = '1'; n.style.transform = 'none'; });
        Object.assign(copy.style, { position: 'absolute', left: '0', top: '0', width: '1280px', height: `${1280 * innerHeight / innerWidth}px`, transformOrigin: '0 0', transform: 'none', pointerEvents: 'none' });
        shot.append(copy);
        card.dataset.index = i;
        card.append(shot, el('span', 'sk-overview-num', String(i + 1)));
        grid.append(card);
      });
      overview.append(grid);
      // One handler on the overview, on pointerup (a click can be swallowed by the copies of the
      // pages inside the cards or by the deck's own click handling on some engines).
      const pick = event => {
        const card = event.target.closest?.('.sk-overview-card');
        if (card) { event.preventDefault(); event.stopPropagation(); toggleOverview(false); go(Number(card.dataset.index)); }
        else if (event.target === overview) toggleOverview(false);
      };
      overview.addEventListener('pointerup', event => { if (event.button === 0) pick(event); });
      overview.addEventListener('click', event => { event.stopPropagation(); if (event.detail === 0) pick(event); }); // keyboard Enter/Space
      host.append(overview);
      // Scroll to the current page right away, not a frame later: a click that lands while the grid
      // is still moving would hit the gap between cards.
      const currentCard = overview.querySelector('.is-current');
      currentCard?.scrollIntoView({ block: 'center' });
      currentCard?.focus({ preventScroll: true });
      for (const shot of overview.querySelectorAll('.sk-overview-shot')) shot.firstChild.style.transform = `scale(${shot.clientWidth / 1280})`;
    }

    /* ---------------- Timer and clock ---------------- */
    const started = Date.now();
    const timer = el('div', 'sk-show-timer sk-show-ui');
    timer.setAttribute('aria-label', '放映计时');
    timer.hidden = true;
    host.append(timer);
    let paused = 0, pausedAt = 0;
    function tick() {
      if (timer.hidden) return;
      const s = Math.floor(((pausedAt || Date.now()) - started - paused) / 1000);
      const d = new Date();
      timer.textContent = `${pad2(Math.floor(s / 3600))}:${pad2(Math.floor(s / 60) % 60)}:${pad2(s % 60)}  ·  ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
    }
    setInterval(tick, 1000);
    function toggleTimer(on = timer.hidden) { timer.hidden = !on; tick(); }

    /* ---------------- Notes as subtitles ---------------- */
    const subtitle = el('div', 'sk-subtitle sk-show-ui');
    subtitle.hidden = true;
    subtitle.setAttribute('aria-live', 'polite');
    host.append(subtitle);
    let subtitlesOn = false;
    function paintSubtitle() {
      const notes = config.slides?.[state().index]?.notes;
      subtitle.textContent = notes || '';
      subtitle.hidden = !subtitlesOn || !notes;
    }
    function toggleSubtitles(on = !subtitlesOn) {
      if (on && config.lockedNotes && !config.slides?.some(s => s.notes)) { flash('备注已加密，无法显示字幕'); return; }
      subtitlesOn = on;
      paintSubtitle();
      if (on && !config.slides?.some(s => s.notes)) flash('这个演示没有演讲者备注');
    }

    /* ---------------- Auto-hide cursor ---------------- */
    let idle = 0;
    function wake() {
      host.classList.remove('sk-cursor-idle');
      clearTimeout(idle);
      idle = setTimeout(() => { if (!menu && !overview && (ink()?.tool ?? 'none') === 'none') host.classList.add('sk-cursor-idle'); }, 2000);
    }
    host.addEventListener('pointermove', wake, { passive: true });
    wake();

    /* ---------------- Context menu ---------------- */
    let menu = null;
    function closeMenu() { menu?.remove(); menu = null; }
    function openMenu(x, y) {
      closeMenu();
      menu = el('div', 'sk-show-menu sk-show-ui');
      menu.setAttribute('role', 'menu');
      const item = (label, key, run, opts = {}) => {
        const b = el('button', 'sk-show-menu-item');
        b.type = 'button';
        b.setAttribute('role', opts.check != null ? 'menuitemcheckbox' : 'menuitem');
        if (opts.check != null) b.setAttribute('aria-checked', String(!!opts.check));
        b.disabled = !!opts.disabled;
        b.append(el('span', null, (opts.check ? '✓ ' : '') + label), el('kbd', null, key || ''));
        // Act on pointerup, like the overview: on Linux Chrome the click on a freshly shown menu
        // never reached the button's handler. Keyboard activation still arrives as a click.
        const act = event => { event.preventDefault(); event.stopPropagation(); if (b.disabled) return; closeMenu(); run(); };
        b.addEventListener('pointerup', event => { if (event.button === 0) act(event); });
        b.addEventListener('click', event => { event.stopPropagation(); if (event.detail === 0) act(event); });
        menu.append(b);
      };
      const sep = () => menu.append(el('hr'));
      const { index, count } = state();
      const pen = ink();
      item('下一页', '→', () => deck.advance(), { disabled: index >= count - 1 && false });
      item('上一页', '←', () => deck.retreat(), { disabled: index === 0 && false });
      item('第一页', 'Home', () => go(0));
      item('最后一页', 'End', () => go(count - 1));
      item('全部页面…', 'G', () => toggleOverview(true));
      sep();
      if (pen) {
        item('画笔', 'P', () => pen.setTool('pen'), { check: pen.tool === 'pen' });
        item('荧光笔', 'H', () => pen.setTool('highlighter'), { check: pen.tool === 'highlighter' });
        item('激光笔', 'L', () => pen.setTool('laser'), { check: pen.tool === 'laser' });
        item('橡皮', 'E', () => pen.setTool('eraser'), { check: pen.tool === 'eraser' });
        item('收起画笔', 'Esc', () => pen.setTool('none'), { disabled: pen.tool === 'none' });
        sep();
      }
      item('放大镜', 'Z', () => toggleLens(), { check: !!lens });
      item('复原缩放', '0', resetZoom, { disabled: zoom <= 1 });
      item('黑屏', 'B', () => setCurtain('black'));
      item('白屏', 'W', () => setCurtain('white'));
      sep();
      item('计时', 'T', () => toggleTimer(), { check: !timer.hidden });
      item('备注字幕', 'S', () => toggleSubtitles(), { check: subtitlesOn });
      item(document.fullscreenElement ? '退出全屏' : '全屏', 'F', () => toggleFullscreen());
      sep();
      item('结束放映', 'Esc', endShow);
      host.append(menu);
      // Keep the menu on screen.
      const r = menu.getBoundingClientRect();
      menu.style.left = `${Math.min(x, innerWidth - r.width - 8)}px`;
      menu.style.top = `${Math.min(y, innerHeight - r.height - 8)}px`;
      menu.querySelector('button:not(:disabled)')?.focus();
    }
    host.addEventListener('contextmenu', event => {
      if (event.target.closest('input,textarea,a[href]')) return;
      event.preventDefault();
      openMenu(event.clientX, event.clientY);
    });
    document.addEventListener('pointerdown', event => { if (menu && !menu.contains(event.target)) closeMenu(); }, true);
    // Arrow keys move through the menu.
    function menuKey(event) {
      const items = [...menu.querySelectorAll('button:not(:disabled)')];
      const at = items.indexOf(document.activeElement);
      if (event.key === 'ArrowDown') items[(at + 1) % items.length]?.focus();
      else if (event.key === 'ArrowUp') items[(at - 1 + items.length) % items.length]?.focus();
      else if (event.key === 'Escape') closeMenu();
      else if (event.key === 'Enter' || event.key === ' ') return false;
      else return true;
      event.preventDefault();
      return true;
    }

    function toggleFullscreen() {
      if (document.fullscreenElement) document.exitFullscreen().catch(() => { });
      else document.documentElement.requestFullscreen().catch(() => { });
    }
    // Leave fullscreen; a window that was opened just for the show closes.
    function endShow() {
      if (document.fullscreenElement) document.exitFullscreen().catch(() => { });
      if (global.opener && !global.opener.closed) global.close();
      else flash('已退出全屏');
    }

    /* ---------------- Small status badges ---------------- */
    const badges = el('div', 'sk-show-badges sk-show-ui');
    host.append(badges);
    function badge(key, text) {
      let b = badges.querySelector(`[data-key="${key}"]`);
      if (!text) { b?.remove(); return; }
      if (!b) { b = el('span'); b.dataset.key = key; badges.append(b); }
      b.textContent = text;
    }
    let flashTimer = 0;
    function flash(text) {
      badge('flash', text);
      clearTimeout(flashTimer);
      flashTimer = setTimeout(() => badge('flash', ''), 2200);
    }

    const overlayOpen = () => !!(menu || overview || !curtain.hidden);

    /* ---------------- Keyboard (runs before the deck's own keys) ---------------- */
    global.addEventListener('keydown', event => {
      if (event.defaultPrevented) return;
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (menu && menuKey(event)) return;
      const key = event.key;
      const stop = () => { event.preventDefault(); event.stopImmediatePropagation(); };
      // Zoom keys with Ctrl as well, like a browser, but scoped to the slide.
      if ((event.ctrlKey || event.metaKey) && (key === '=' || key === '+' || key === '-' || key === '0')) {
        stop();
        if (key === '0') resetZoom(); else zoomAt(key === '-' ? 1 / 1.25 : 1.25, ...center());
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      // Any key brings the slide back from a black or white screen (keys that set it toggle).
      if (!curtain.hidden && !['b', 'B', 'w', 'W', '.', ','].includes(key)) { stop(); setCurtain(null); return; }
      if (overview) {
        if (key === 'Escape' || key === 'g' || key === 'G' || key === '-') { stop(); toggleOverview(false); }
        else if (key.startsWith('Arrow')) {
          stop();
          const cards = [...overview.querySelectorAll('.sk-overview-card')];
          const at = Math.max(0, cards.indexOf(document.activeElement));
          const cols = Math.max(1, Math.round(overview.querySelector('.sk-overview-grid').clientWidth / cards[0].offsetWidth));
          const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols }[key];
          cards[Math.min(cards.length - 1, Math.max(0, at + step))]?.focus();
        }
        return;
      }
      if (/^\d$/.test(key) && !(key === '0' && !typed && zoom > 1)) { stop(); typeDigit(key); return; }
      if (key === '0' && zoom > 1) { stop(); resetZoom(); return; }
      if (key === 'Enter' && typed) {
        stop();
        const n = Number(typed);
        clearTyped();
        if (n >= 1 && n <= state().count) go(n - 1); else flash(`没有第 ${n} 页`);
        return;
      }
      if (key === 'Backspace' && typed) { stop(); typed = typed.slice(0, -1); if (typed) typeDigit(''); else clearTyped(); return; }
      switch (key) {
        case 'b': case 'B': case '.': stop(); setCurtain('black'); break;
        case 'w': case 'W': case ',': stop(); setCurtain('white'); break;
        case 'g': case 'G': case '-': stop(); toggleOverview(true); break;
        case 'z': case 'Z': stop(); toggleLens(); break;
        case '+': case '=': stop(); zoomAt(1.25, ...center()); break;
        case 't': case 'T': stop(); toggleTimer(); break;
        case 's': case 'S': stop(); toggleSubtitles(); break;
        case 'Escape':
          if (lens) { stop(); toggleLens(false); }
          else if (zoom > 1) { stop(); resetZoom(); }
          else if (typed) { stop(); clearTyped(); }
          break;
        default: break;
      }
    }, true);

    // Turning the page resets zoom and refreshes the lens and subtitles.
    deck.element.addEventListener('slidekit:slide', () => {
      zoom = 1; panX = panY = 0; applyZoom();
      if (lens) { lens.dataset.page = ''; lens.hidden = true; }
      paintSubtitle();
    });
    global.addEventListener('resize', () => { clampPan(); applyZoom(); });

    return {
      zoomAt, resetZoom, get zoom() { return zoom; }, toggleLens, setCurtain, toggleOverview, toggleTimer, toggleSubtitles, openMenu, closeMenu,
      get curtain() { return curtain.hidden ? null : curtain.dataset.kind; },
    };
  }

  global.SlideKitShow = SlideKitShow;
})(typeof window !== 'undefined' ? window : globalThis);
