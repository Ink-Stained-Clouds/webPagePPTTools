/* Optional Three.js scene renderer for the freeform canvas. */
(function (global) {
  const T = global.THREE;
  const clamp = (value, fallback, min, max) => Math.max(min, Math.min(max, Number.isFinite(value) ? value : fallback));
  global.SlideKitScene = function (box, config) {
    const caption = document.createElement('span');
    caption.className = 'sk-3d-fallback';
    caption.textContent = config.label || '3D 场景';
    box.append(caption);
    if (!T) return;
    let renderer, scene, camera, model, observer, removal, active, previousX, previousY, hasFailed;
    function unmount() {
      observer?.disconnect();
      if (!renderer) return;
      model.geometry.dispose(); model.material.dispose();
      renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove();
      renderer = model = null;
      caption.hidden = false;
    }
    let stage;
    function render() {
      if (!renderer || !box.clientWidth || !box.clientHeight) return;
      camera.aspect = box.clientWidth / box.clientHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(box.clientWidth, box.clientHeight, false);
      renderer.render(scene, camera);
    }
    function mount() {
      if (!stage.classList.contains('is-active')) { unmount(); return; }
      if (renderer || hasFailed || !box.isConnected) return;
      try { renderer = new T.WebGLRenderer({ alpha: true, antialias: true }); }
      catch (_) { hasFailed = true; caption.textContent += '（WebGL 不可用）'; return; }
      scene = new T.Scene();
      camera = new T.PerspectiveCamera(38, 1, .1, 100);
      camera.position.z = clamp(config.camera, 5.5, 3.5, 14);
      const geometries = { box: () => new T.BoxGeometry(1.5, 1.5, 1.5), sphere: () => new T.SphereGeometry(.95, 32, 20), cone: () => new T.ConeGeometry(.95, 1.8, 32), torus: () => new T.TorusGeometry(.75, .3, 20, 48) };
      const geometry = (Object.hasOwn(geometries, config.shape) ? geometries[config.shape] : geometries.box)();
      const material = new T.MeshStandardMaterial({ color: /^#[0-9a-f]{6}$/i.test(config.color || '') ? config.color : '#4b92ff', roughness: .48, wireframe: !!config.wireframe });
      model = new T.Mesh(geometry, material);
      model.rotation.set(T.MathUtils.degToRad(clamp(config.rx, 25, -360, 360)), T.MathUtils.degToRad(clamp(config.ry, 35, -360, 360)), 0);
      const light = new T.DirectionalLight(0xffffff, 3);
      light.position.set(3, 5, 6);
      scene.add(model, light, new T.HemisphereLight(0xffffff, 0x465576, 1.5));
      renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
      caption.hidden = true;
      box.append(renderer.domElement);
      observer = new ResizeObserver(render);
      observer.observe(box);
      render();
    }
    // At call time the box may still be inside a detached slide being built.
    queueMicrotask(() => {
      stage = box.closest('.sk-slide');
      if (!box.isConnected || !stage) return;
      active = new MutationObserver(mount);
      active.observe(stage, { attributes: true, attributeFilter: ['class'] });
      removal = new MutationObserver(() => {
        if (box.isConnected) return;
        active.disconnect(); removal.disconnect(); unmount();
      });
      removal.observe(document.body, { childList: true, subtree: true });
      mount();
    });
    {
      box.addEventListener('pointerdown', e => {
        if (!model || e.button !== 0 || box.closest('.sk-embedded')) return;
        previousX = e.clientX; previousY = e.clientY;
        box.setPointerCapture(e.pointerId);
      });
      box.addEventListener('pointermove', e => {
        if (!model || !box.hasPointerCapture(e.pointerId)) return;
        model.rotation.y += (e.clientX - previousX) * .012;
        model.rotation.x += (e.clientY - previousY) * .012;
        previousX = e.clientX; previousY = e.clientY;
        render();
      });
    }
  };
})(window);
