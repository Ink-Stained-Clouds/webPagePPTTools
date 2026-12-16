/* Slide sorter: a grid of page thumbnails for reordering (split out of editor.js). */
window.createSlideSorter = function ({ $, el, state, deck, slideLabel, selectSlide, refreshAll, removeSlide }) {
  const sorter = $('#slideSorter');
  const sorterButton = $('#ribbonSorter');
  let sorterPick = new Set();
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
  return { renderSorter, toggleSorter };
};
