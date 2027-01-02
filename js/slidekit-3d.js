/* SlideKit 3D: a small scene-graph renderer for canvas objects of type "scene3d".

   Scene config (all optional; old single-model configs still work):
   {
     background: '' | '#rrggbb',  fog: false, grid: false, lights: 'studio'|'soft'|'night'|'lab',
     camera: { dist, rx, ry, panX, panY, fov },   // home view; also accepts the legacy number "camera"
     autoRotate: 0..2 (rad/s around Y),  duration: seconds per loop (keyframes), loop: true,
     controls: true (orbit/pan/zoom in the slideshow),  playbar: true (play/pause + scrubber),
     nodes: [Node]
   }
   Node: { id, name, kind, color, material, opacity, position:[x,y,z], rotation:[deg,deg,deg], scale:[x,y,z]|n,
           label, spin:[degPerSec x,y,z], bob, keyframes:[{ t, position?, rotation?, scale?, opacity?, color? }], parent }
   kinds: box sphere cone cylinder torus torusKnot plane capsule icosahedron ring
          tube (points:[[x,y,z]...], radius, closed)  helix (turns, radius, pitch, tube)
          molecule (atoms:[{el,p:[x,y,z]}], bonds:[[i,j,order]], style:'ballstick'|'spacefill'|'stick')
          dna (turns, radius, pitch)   text (text, size)   gltf (src data URL / URL, clip)
*/
(function (global) {
  'use strict';
  const T = global.THREE;
  const num = (v, fallback, min, max) => Math.max(min, Math.min(max, Number.isFinite(v) ? v : fallback));
  const vec = (v, fallback) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite) ? v : fallback;
  const hex = (v, fallback) => /^#[0-9a-f]{6}$/i.test(v || '') ? v : fallback;
  const RAD = Math.PI / 180;
  const reducedMotion = global.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  /* CPK-like element colors and van der Waals-ish radii (Å, scaled). */
  const ELEMENTS = {
    H: ['#f2f2f2', .31], C: ['#5a5f6b', .76], N: ['#3b6cff', .71], O: ['#ff3b3b', .66], S: ['#ffd23b', 1.05],
    P: ['#ff9d2e', 1.07], Cl: ['#2eea4b', 1.02], F: ['#90e050', .57], Na: ['#ab5cf2', 1.66], Fe: ['#e06633', 1.32],
    Ca: ['#3dff00', 1.76], Mg: ['#8aff00', 1.41], K: ['#8f40d4', 2.03], Br: ['#a62929', 1.2], I: ['#940094', 1.39],
  };

  /* Ready-made molecules so authors don't have to type coordinates. */
  const MOLECULES = {
    water: { atoms: [['O', 0, 0, 0], ['H', .76, .59, 0], ['H', -.76, .59, 0]], bonds: [[0, 1], [0, 2]] },
    co2: { atoms: [['C', 0, 0, 0], ['O', 1.16, 0, 0], ['O', -1.16, 0, 0]], bonds: [[0, 1, 2], [0, 2, 2]] },
    methane: { atoms: [['C', 0, 0, 0], ['H', .63, .63, .63], ['H', -.63, -.63, .63], ['H', -.63, .63, -.63], ['H', .63, -.63, -.63]], bonds: [[0, 1], [0, 2], [0, 3], [0, 4]] },
    ammonia: { atoms: [['N', 0, 0, 0], ['H', .94, -.38, 0], ['H', -.47, -.38, .81], ['H', -.47, -.38, -.81]], bonds: [[0, 1], [0, 2], [0, 3]] },
    ethanol: { atoms: [['C', -1.17, -.4, 0], ['C', .2, .26, 0], ['O', 1.17, -.75, 0], ['H', -1.95, .37, 0], ['H', -1.28, -1.03, .89], ['H', -1.28, -1.03, -.89], ['H', .3, .9, .89], ['H', .3, .9, -.89], ['H', 2.05, -.33, 0]], bonds: [[0, 1], [1, 2], [0, 3], [0, 4], [0, 5], [1, 6], [1, 7], [2, 8]] },
    benzene: (() => {
      const atoms = [], bonds = [];
      for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; atoms.push(['C', Math.cos(a) * 1.39, Math.sin(a) * 1.39, 0]); }
      for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; atoms.push(['H', Math.cos(a) * 2.48, Math.sin(a) * 2.48, 0]); }
      for (let i = 0; i < 6; i++) { bonds.push([i, (i + 1) % 6, i % 2 ? 1 : 2], [i, i + 6]); }
      return { atoms, bonds };
    })(),
    glucose: (() => {
      // Chair-shaped pyranose ring (C1–C5 + O5) with hydroxyls; schematic geometry.
      const ring = [['C', 1.25, .25, .2], ['C', .6, -.25, 1.4], ['C', -.85, .25, 1.4], ['C', -1.45, -.25, .2], ['C', -.8, .25, -1], ['O', .6, -.25, -1]];
      const atoms = [...ring, ['O', 2.6, -.2, .2], ['O', 1.2, .2, 2.5], ['O', -1.45, -.2, 2.6], ['O', -2.8, .2, .2], ['C', -1.4, -.2, -2.2], ['O', -2.8, .2, -2.3]];
      const bonds = [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0], [0, 6], [1, 7], [2, 8], [3, 9], [4, 10], [10, 11]];
      return { atoms, bonds };
    })(),
    aminoAcid: { atoms: [['N', -1.9, -.3, 0], ['C', -.5, .2, 0], ['C', .6, -.8, 0], ['O', .4, -2, 0], ['O', 1.8, -.3, 0], ['C', -.3, 1.2, 1.2], ['H', -2.6, .4, 0], ['H', -.45, .8, -.9]], bonds: [[0, 1], [1, 2], [2, 3, 2], [2, 4], [1, 5], [0, 6], [1, 7]] },
  };

  const LIGHTS = {
    studio: [['hemi', '#ffffff', '#465576', 1.4], ['dir', '#ffffff', 2.6, [3, 5, 6]], ['dir', '#75e6ff', .9, [-6, -3, -5]]],
    soft: [['hemi', '#ffffff', '#8899aa', 2.2], ['dir', '#ffffff', 1.2, [2, 4, 5]]],
    night: [['hemi', '#5577ff', '#050510', .5], ['dir', '#bcd4ff', 1.6, [-3, 6, 4]], ['point', '#ff6aa8', 25, [3, -1, 3]]],
    lab: [['amb', '#aad4ff', .7], ['dir', '#ffffff', 1.1 * Math.PI, [6, 10, 8]], ['dir', '#75e6ff', .55 * Math.PI, [-8, -4, -6]]],
  };

  /* ---------------- geometry builders ---------------- */
  const disposables = obj => {
    const out = [];
    obj.traverse(n => {
      if (n.geometry) out.push(n.geometry);
      const m = n.material;
      if (m) (Array.isArray(m) ? m : [m]).forEach(x => { out.push(x); if (x.map) out.push(x.map); });
    });
    return out;
  };

  function material(node, colorFallback) {
    const color = hex(node.color, colorFallback);
    const opacity = num(node.opacity, 1, 0, 1);
    const kind = node.material || 'standard';
    const common = { color, transparent: opacity < 1 || kind === 'glass', opacity: kind === 'glass' ? Math.min(opacity, .35) : opacity,
      wireframe: kind === 'wireframe', side: node.kind === 'plane' || node.kind === 'ring' ? T.DoubleSide : T.FrontSide };
    if (kind === 'basic' || kind === 'glow') return new T.MeshBasicMaterial({ ...common, ...(kind === 'glow' ? { blending: T.AdditiveBlending, depthWrite: false } : {}) });
    if (kind === 'metal') return new T.MeshStandardMaterial({ ...common, roughness: .22, metalness: .9 });
    if (kind === 'glass') return new T.MeshPhysicalMaterial({ ...common, roughness: .05, metalness: 0, transmission: .6, clearcoat: 1, depthWrite: false });
    if (kind === 'emissive') return new T.MeshStandardMaterial({ ...common, emissive: color, emissiveIntensity: .8, roughness: .5 });
    return new T.MeshStandardMaterial({ ...common, roughness: .45, metalness: .08, emissive: new T.Color(color).multiplyScalar(.12) });
  }

  const PRIMITIVES = {
    box: () => new T.BoxGeometry(1.5, 1.5, 1.5),
    sphere: () => new T.SphereGeometry(.95, 40, 24),
    cone: () => new T.ConeGeometry(.95, 1.8, 40),
    cylinder: () => new T.CylinderGeometry(.8, .8, 1.8, 40),
    torus: () => new T.TorusGeometry(.75, .3, 24, 64),
    torusKnot: () => new T.TorusKnotGeometry(.65, .22, 160, 20),
    plane: () => new T.PlaneGeometry(2, 2),
    capsule: () => new T.CapsuleGeometry(.55, 1, 8, 24),
    icosahedron: () => new T.IcosahedronGeometry(1, 0),
    ring: () => new T.RingGeometry(.6, 1, 48),
  };

  function buildMolecule(node) {
    const preset = MOLECULES[node.preset];
    const atoms = (Array.isArray(node.atoms) ? node.atoms.map(a => [a.el, ...vec(a.p, [0, 0, 0])]) : preset?.atoms) || MOLECULES.water.atoms;
    const bonds = (Array.isArray(node.bonds) ? node.bonds : preset?.bonds) || [];
    const style = node.style || 'ballstick';
    const group = new T.Group();
    const scaleAtom = style === 'spacefill' ? 1.55 : style === 'stick' ? .22 : .42;
    const sphere = new T.SphereGeometry(1, 28, 18);
    const byElement = new Map();
    atoms.forEach(([el, x, y, z]) => {
      const key = ELEMENTS[el] ? el : 'C';
      if (!byElement.has(key)) byElement.set(key, []);
      byElement.get(key).push([x, y, z]);
    });
    const m4 = new T.Matrix4(), q = new T.Quaternion(), s = new T.Vector3(), p = new T.Vector3();
    for (const [el, list] of byElement) {
      const [color, radius] = ELEMENTS[el];
      const mat = material({ ...node, color: node.color && node.colorAll ? node.color : color }, color);
      const mesh = new T.InstancedMesh(sphere, mat, list.length);
      list.forEach(([x, y, z], i) => {
        s.setScalar(radius * scaleAtom);
        mesh.setMatrixAt(i, m4.compose(p.set(x, y, z), q.identity(), s));
      });
      group.add(mesh);
    }
    if (style !== 'spacefill' && bonds.length) {
      const cyl = new T.CylinderGeometry(1, 1, 1, 14);
      const bondMat = material({ ...node, color: node.bondColor || '#c9d6e6' }, '#c9d6e6');
      const pieces = [];
      const up = new T.Vector3(0, 1, 0), a = new T.Vector3(), b = new T.Vector3(), dir = new T.Vector3(), side = new T.Vector3();
      for (const [i, j, order = 1] of bonds) {
        if (!atoms[i] || !atoms[j]) continue;
        a.set(atoms[i][1], atoms[i][2], atoms[i][3]); b.set(atoms[j][1], atoms[j][2], atoms[j][3]);
        dir.subVectors(b, a);
        const length = dir.length();
        dir.normalize();
        side.crossVectors(dir, Math.abs(dir.z) < .9 ? new T.Vector3(0, 0, 1) : new T.Vector3(1, 0, 0)).normalize();
        const n = Math.max(1, Math.min(3, order | 0));
        for (let k = 0; k < n; k++) pieces.push({ mid: a.clone().add(b).multiplyScalar(.5).addScaledVector(side, (k - (n - 1) / 2) * .16), dir: dir.clone(), length });
      }
      const mesh = new T.InstancedMesh(cyl, bondMat, pieces.length);
      pieces.forEach(({ mid, dir: d, length }, k) => {
        q.setFromUnitVectors(up, d);
        s.set(style === 'stick' ? .14 : .07, length, style === 'stick' ? .14 : .07);
        mesh.setMatrixAt(k, m4.compose(mid, q, s));
      });
      group.add(mesh);
    }
    // Center the molecule on its own origin.
    const box = new T.Box3().setFromObject(group);
    const center = box.getCenter(new T.Vector3());
    group.children.forEach(c => c.position.sub(center));
    return group;
  }

  function tubeGeometry(node, points) {
    const pts = (Array.isArray(points) ? points : []).filter(p => vec(p, null)).map(p => new T.Vector3(...p));
    if (pts.length < 2) pts.push(new T.Vector3(-1, 0, 0), new T.Vector3(1, 0, 0));
    const curve = new T.CatmullRomCurve3(pts, node.closed === true, 'centripetal');
    return new T.TubeGeometry(curve, Math.max(48, pts.length * 12), num(node.radius, .12, .01, 2), 12, node.closed === true);
  }
  function buildTube(node) {
    const mesh = new T.Mesh(tubeGeometry(node, node.points), material(node, '#75e6ff'));
    // Beads mark each point (like Cα atoms on a backbone trace).
    if (node.beads === true) {
      const bead = new T.InstancedMesh(new T.SphereGeometry(1, 16, 12), material({ ...node, color: node.beadColor || node.color }, '#75e6ff'), Math.max(2, (node.points || []).length));
      bead.userData.beads = true;
      mesh.add(bead);
      placeBeads(mesh, node, node.points);
    }
    return mesh;
  }
  const beadMatrix = new (T ? T.Matrix4 : Object)();
  function placeBeads(mesh, node, points) {
    const bead = mesh.children.find(c => c.userData.beads);
    if (!bead) return;
    const r = num(node.radius, .12, .01, 2) * 2.4;
    const list = (points || []).filter(p => vec(p, null));
    bead.count = Math.min(bead.instanceMatrix.count, list.length);
    for (let i = 0; i < bead.count; i++) bead.setMatrixAt(i, beadMatrix.makeScale(r, r, r).setPosition(...list[i]));
    bead.instanceMatrix.needsUpdate = true;
  }
  /* Dashed lines: pairs of points, e.g. hydrogen bonds. */
  function dashedGeometry(points) {
    const list = (Array.isArray(points) ? points : []).filter(p => vec(p, null));
    const g = new T.BufferGeometry().setFromPoints(list.map(p => new T.Vector3(...p)));
    return g;
  }
  function buildDashed(node) {
    const line = new T.LineSegments(dashedGeometry(node.points), new T.LineDashedMaterial({
      color: hex(node.color, '#ff8db3'), dashSize: num(node.dash, .25, .01, 5), gapSize: num(node.gap, .15, .01, 5),
      transparent: true, opacity: num(node.opacity, 1, 0, 1) }));
    line.computeLineDistances();
    line.frustumCulled = false;
    return line;
  }

  /* Protein backbone trace from Cα atoms, like the reference slide's experimental "ghost".
     node.pdb: PDB text (ATOM lines with CA) or lines "residue x y z"; node.highlight: [[start,end],…]
     residue ranges drawn thick in node.highlightColor; the rest is a thin translucent tube.
     Gaps (missing residues or >6 Å jumps) break the tube, and the trace is centered and scaled to ~3 units. */
  function parseTrace(text) {
    const pts = [];
    for (const line of String(text || '').split(/\r?\n/)) {
      if (/^(ATOM|HETATM)/.test(line) && line.slice(12, 16).trim() === 'CA') {
        const altLoc = line[16];
        if (altLoc !== ' ' && altLoc !== 'A' && altLoc !== undefined) continue;
        pts.push({ chain: line[21], res: parseInt(line.slice(22, 26), 10), p: [parseFloat(line.slice(30, 38)), parseFloat(line.slice(38, 46)), parseFloat(line.slice(46, 54))] });
      } else {
        const m = line.trim().split(/[\s,]+/).map(Number);
        if (m.length === 4 && m.every(Number.isFinite)) pts.push({ chain: 'A', res: m[0], p: m.slice(1) });
        else if (m.length === 3 && m.every(Number.isFinite)) pts.push({ chain: 'A', res: (pts.at(-1)?.res ?? 0) + 1, p: m });
      }
    }
    return pts.filter(a => a.p.every(Number.isFinite));
  }
  function buildTrace(node) {
    const group = new T.Group();
    const atoms = parseTrace(node.pdb);
    const chain = typeof node.chain === 'string' && node.chain ? node.chain : atoms[0]?.chain;
    const list = atoms.filter(a => a.chain === chain);
    if (list.length < 2) return group;
    const center = list.reduce((c, a) => c.map((v, k) => v + a.p[k] / list.length), [0, 0, 0]);
    const radius = Math.max(...list.map(a => Math.hypot(...a.p.map((v, k) => v - center[k])))) || 1;
    const scale = 3 / radius;
    const V = a => new T.Vector3(...a.p.map((v, k) => (v - center[k]) * scale));
    const ranges = Array.isArray(node.highlight) ? node.highlight.filter(r => Array.isArray(r) && r.length === 2 && r.every(Number.isFinite)) : [];
    const lit = res => ranges.some(([s, e]) => res >= s && res <= e);
    const base = new T.MeshBasicMaterial({ color: hex(node.color, '#9ebbd6'), transparent: true, opacity: num(node.opacity, .3, .05, 1), depthWrite: false });
    const high = new T.MeshStandardMaterial({ color: hex(node.highlightColor, '#73f0ed'), roughness: .4, emissive: new T.Color(hex(node.highlightColor, '#73f0ed')).multiplyScalar(.25) });
    let seg = [], segLit = null;
    const flush = () => {
      if (seg.length >= 2) {
        const curve = new T.CatmullRomCurve3(seg, false, 'centripetal');
        group.add(new T.Mesh(new T.TubeGeometry(curve, (seg.length - 1) * 4, segLit ? .07 : .035, 8, false), segLit ? high : base));
      }
    };
    for (let i = 1; i < list.length; i++) {
      const a = list[i - 1], b = list[i];
      if (b.res !== a.res + 1 || Math.hypot(...a.p.map((v, k) => v - b.p[k])) > 6) { flush(); seg = []; segLit = null; continue; }
      const on = lit(a.res) && lit(b.res);
      if (segLit !== on) { flush(); seg = [V(a)]; segLit = on; }
      seg.push(V(b));
    }
    flush();
    return group;
  }

  function helixCurve(turns, radius, pitch, phase = 0) {
    const pts = [];
    const steps = Math.max(24, Math.round(turns * 48));
    const height = turns * pitch;
    for (let i = 0; i <= steps; i++) {
      const a = i / steps * turns * Math.PI * 2 + phase;
      pts.push(new T.Vector3(Math.cos(a) * radius, i / steps * height - height / 2, Math.sin(a) * radius));
    }
    return new T.CatmullRomCurve3(pts);
  }

  function buildHelix(node) {
    const turns = num(node.turns, 3, .5, 20), radius = num(node.radius, .8, .1, 5), pitch = num(node.pitch, .9, .1, 5);
    const curve = helixCurve(turns, radius, pitch);
    return new T.Mesh(new T.TubeGeometry(curve, Math.round(turns * 96), num(node.tube, .16, .02, 1), 14, false), material(node, '#73f0ed'));
  }

  function buildDNA(node) {
    const turns = num(node.turns, 2.5, .5, 12), radius = num(node.radius, 1, .2, 5), pitch = num(node.pitch, 1.6, .3, 6);
    const group = new T.Group();
    const strandA = helixCurve(turns, radius, pitch, 0), strandB = helixCurve(turns, radius, pitch, Math.PI * .8);
    group.add(new T.Mesh(new T.TubeGeometry(strandA, Math.round(turns * 96), .1, 10, false), material({ ...node, color: node.color || '#5ff2c6' }, '#5ff2c6')));
    group.add(new T.Mesh(new T.TubeGeometry(strandB, Math.round(turns * 96), .1, 10, false), material({ ...node, color: node.color2 || '#ff8db3' }, '#ff8db3')));
    const rungs = Math.round(turns * 10);
    const pairColors = ['#ffc66d', '#75e6ff', '#b5a3ff', '#ff8db3'];
    const cyl = new T.CylinderGeometry(.045, .045, 1, 8);
    const up = new T.Vector3(0, 1, 0), m4 = new T.Matrix4(), q = new T.Quaternion(), s = new T.Vector3();
    const halves = pairColors.map(c => ({ mesh: new T.InstancedMesh(cyl, material({ ...node, color: c, material: node.material }, c), rungs * 2), n: 0 }));
    for (let i = 0; i < rungs; i++) {
      const t = (i + .5) / rungs;
      const a = strandA.getPoint(t), b = strandB.getPoint(t), mid = a.clone().lerp(b, .5);
      const pair = i % 4, other = [1, 0, 3, 2][pair];
      for (const [from, to, color] of [[a, mid, pair], [mid, b, other]]) {
        const dir = to.clone().sub(from);
        q.setFromUnitVectors(up, dir.clone().normalize());
        s.set(1, dir.length(), 1);
        const h = halves[color];
        h.mesh.setMatrixAt(h.n++, m4.compose(from.clone().add(to).multiplyScalar(.5), q, s));
      }
    }
    for (const h of halves) { h.mesh.count = h.n; group.add(h.mesh); }
    return group;
  }

  function buildText(node) {
    // Text is a camera-facing sprite drawn on a canvas, so it needs no font files.
    const text = String(node.text ?? '标签').slice(0, 80);
    const c = document.createElement('canvas');
    const ctx = c.getContext('2d');
    const px = 96;
    ctx.font = `700 ${px}px "Microsoft YaHei", "PingFang SC", sans-serif`;
    const w = Math.ceil(ctx.measureText(text).width) + px * .6;
    c.width = w; c.height = px * 1.5;
    ctx.font = `700 ${px}px "Microsoft YaHei", "PingFang SC", sans-serif`;
    ctx.fillStyle = hex(node.color, '#f2f7ff');
    ctx.textBaseline = 'middle';
    ctx.fillText(text, px * .3, c.height / 2);
    const tex = new T.CanvasTexture(c);
    tex.colorSpace = T.SRGBColorSpace;
    const sprite = new T.Sprite(new T.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, opacity: num(node.opacity, 1, 0, 1) }));
    const size = num(node.size, .5, .05, 5);
    sprite.scale.set(size * c.width / c.height, size, 1);
    sprite.userData.baseScale = [sprite.scale.x, sprite.scale.y, 1];
    return sprite;
  }

  function buildGLTF(node, onReady) {
    const group = new T.Group();
    let src = typeof node.src === 'string' ? node.src.trim() : '';
    if (global.SlideKit?.isMediaRef?.(src)) src = global.SlideKit.resolveSrc(src);
    if (!src || !T.GLTFLoader) return group;
    let ok = false;
    try { const url = new URL(src, document.baseURI); ok = ['http:', 'https:', 'file:', 'blob:'].includes(url.protocol) || /^data:(model\/gltf-binary|model\/gltf\+json|application\/octet-stream|application\/json);base64,/i.test(src); } catch (_) { }
    if (!ok) return group;
    new T.GLTFLoader().load(src, gltf => {
      const model = gltf.scene;
      // Normalize the model into a 2-unit box so any file appears at a sensible size.
      const box = new T.Box3().setFromObject(model);
      const size = box.getSize(new T.Vector3()).length() || 1;
      model.position.sub(box.getCenter(new T.Vector3()));
      const wrap = new T.Group();
      wrap.add(model);
      wrap.scale.setScalar(3 / size);
      if (node.color || node.material || node.opacity != null) model.traverse(m => {
        if (!m.isMesh) return;
        if (node.material === 'wireframe') m.material.wireframe = true;
        if (node.color && node.tint === true) m.material.color?.set(node.color);
        if (node.opacity != null && node.opacity < 1) { m.material.transparent = true; m.material.opacity = node.opacity; }
      });
      group.add(wrap);
      onReady?.(gltf, group);
    }, undefined, () => { group.userData.failed = true; onReady?.(null, group); });
    return group;
  }

  function buildNode(node, onAsync) {
    if (!node || typeof node !== 'object') return null;
    let obj;
    switch (node.kind) {
      case 'molecule': obj = buildMolecule(node); break;
      case 'tube': obj = buildTube(node); break;
      case 'dashed': obj = buildDashed(node); break;
      case 'helix': obj = buildHelix(node); break;
      case 'dna': obj = buildDNA(node); break;
      case 'trace': obj = buildTrace(node); break;
      case 'text': obj = buildText(node); break;
      case 'gltf': obj = buildGLTF(node, onAsync); break;
      default: obj = new T.Mesh((PRIMITIVES[node.kind] || PRIMITIVES.box)(), material(node, '#4b92ff'));
    }
    return obj;
  }

  /* ---------------- keyframes ---------------- */
  const ease = t => t * t * (3 - 2 * t);
  function sampleTrack(frames, key, time, fallback) {
    const list = frames.filter(f => f[key] != null).sort((a, b) => a.t - b.t);
    if (!list.length) return fallback;
    if (time <= list[0].t) return list[0][key];
    const last = list[list.length - 1];
    if (time >= last.t) return last[key];
    for (let i = 1; i < list.length; i++) {
      if (time > list[i].t) continue;
      const a = list[i - 1], b = list[i];
      const u = (b.ease === 'linear' ? (x => x) : ease)((time - a.t) / Math.max(1e-6, b.t - a.t));
      const va = a[key], vb = b[key];
      if (typeof va === 'number') return va + (vb - va) * u;
      if (typeof va === 'string') return new T.Color(va).lerp(new T.Color(vb), u).getStyle();
      // Point lists (tube/dashed paths) morph point by point; extra points snap to the target's last one.
      if (Array.isArray(va) && Array.isArray(va[0])) {
        const n = Math.max(va.length, vb.length);
        return Array.from({ length: n }, (_, k) => {
          const pa = va[Math.min(k, va.length - 1)], pb = vb[Math.min(k, vb.length - 1)];
          return pa.map((x, d) => x + (pb[d] - x) * u);
        });
      }
      if (Array.isArray(va)) return va.map((x, k) => x + ((vb[k] ?? x) - x) * u);
      return va;
    }
    return fallback;
  }

  function sceneDuration(config) {
    if (Number.isFinite(config.duration) && config.duration > 0) return Math.min(600, config.duration);
    let end = 0;
    for (const n of config.nodes || []) for (const f of n.keyframes || []) if (Number.isFinite(f.t)) end = Math.max(end, f.t);
    return end || 0;
  }

  /* Old configs had a single primitive at the top level. */
  function normalize(config) {
    if (Array.isArray(config.nodes)) return config;
    return {
      ...config,
      camera: { dist: num(config.camera, 5.5, 2, 60), rx: 0, ry: 0 },
      nodes: [{ id: 'model', kind: config.shape || 'box', color: config.color, material: config.wireframe ? 'wireframe' : 'standard',
        rotation: [num(config.rx, 25, -360, 360), num(config.ry, 35, -360, 360), 0] }],
    };
  }

  /* ---------------- scene instance ---------------- */
  function createScene(box, rawConfig, options = {}) {
    const config = normalize(rawConfig || {});
    const caption = document.createElement('span');
    caption.className = 'sk-3d-fallback';
    caption.textContent = config.label || '3D 场景';
    box.append(caption);
    if (!T) return null;
    // In the editor the scene stays still and ignores the mouse, except in 3D edit mode.
    const editing = () => !!box.closest('.sk-embedded') && !box.classList.contains('sk-3d-editing');
    let renderer, scene, camera, root, frame = 0, last = 0, observer, labelsLayer, ui;
    const items = []; // { node, obj, base, label, mixer }
    const cam = { ...{ dist: 8, rx: 18, ry: -30, panX: 0, panY: 0, fov: 40 }, ...(typeof config.camera === 'object' ? config.camera : {}) };
    const home = { ...cam };
    const view = { rx: cam.rx * RAD, ry: cam.ry * RAD, vx: 0, vy: 0, dist: cam.dist, target: cam.dist, px: cam.panX, py: cam.panY, tx: cam.panX, ty: cam.panY, drag: null };
    const duration = sceneDuration(config);
    const state = { t: 0, playing: !reducedMotion || options.forcePlay, spin: 0, chapter: -1 };
    // Chapters name time ranges so page objects can follow along: [{ t, name }].
    const chapters = (Array.isArray(config.chapters) ? config.chapters : [])
      .filter(c => c && Number.isFinite(c.t)).map(c => ({ t: Math.max(0, c.t), name: String(c.name ?? '') })).sort((a, b) => a.t - b.t);
    const chapterAt = t => { let k = chapters.length ? 0 : -1; chapters.forEach((c, i) => { if (t >= c.t) k = i; }); return k; };
    function announce(force) {
      const k = chapterAt(state.t);
      if (k === state.chapter && !force) return;
      state.chapter = k;
      box.dispatchEvent(new CustomEvent('slidekit:scene', { bubbles: true, detail: {
        id: config.id || '', chapter: k, name: chapters[k]?.name || '', count: chapters.length, playing: state.playing } }));
    }

    function applyLights() {
      for (const [type, a, b, c, d] of LIGHTS[config.lights] || LIGHTS.studio) {
        let light;
        if (type === 'hemi') light = new T.HemisphereLight(a, b, c);
        else if (type === 'amb') light = new T.AmbientLight(a, b);
        else if (type === 'point') { light = new T.PointLight(a, b, 0, 2); light.position.set(...c); }
        else { light = new T.DirectionalLight(a, b); light.position.set(...c); }
        scene.add(light);
      }
    }

    function build() {
      scene = new T.Scene();
      if (hex(config.background, '')) scene.background = new T.Color(config.background);
      if (config.fog === true) scene.fog = new T.Fog(hex(config.background, '#060b14'), cam.dist * .8, cam.dist * 3);
      camera = new T.PerspectiveCamera(num(cam.fov, 40, 15, 90), 1, .05, 500);
      root = new T.Group();
      scene.add(root);
      applyLights();
      if (config.grid === true) {
        const grid = new T.GridHelper(20, 20, 0x3a5a7a, 0x1d2d3d);
        grid.position.y = -2;
        root.add(grid);
      }
      const byId = new Map();
      for (const node of config.nodes || []) {
        const obj = buildNode(node, (gltf, group) => {
          if (!gltf) return;
          if (gltf.animations?.length) {
            const mixer = new T.AnimationMixer(gltf.scene);
            const clip = gltf.animations.find(c => c.name === node.clip) || gltf.animations[0];
            mixer.clipAction(clip).play();
            const item = items.find(i => i.obj === group);
            if (item) item.mixer = mixer;
          }
          draw();
        });
        if (!obj) continue;
        obj.name = node.name || node.id || '';
        const base = {
          position: vec(node.position, [0, 0, 0]),
          rotation: vec(node.rotation, [0, 0, 0]),
          scale: typeof node.scale === 'number' ? [node.scale, node.scale, node.scale] : vec(node.scale, [1, 1, 1]),
          opacity: num(node.opacity, 1, 0, 1), color: hex(node.color, null),
        };
        const item = { node, obj, base };
        if (typeof node.label === 'string' && node.label.trim()) {
          item.label = document.createElement('span');
          item.label.className = 'sk-3d-label';
          item.label.textContent = node.label.trim();
        }
        items.push(item);
        if (node.id) byId.set(node.id, obj);
      }
      for (const item of items) (byId.get(item.node.parent) || root).add(item.obj);
      if (items.some(i => i.label)) {
        labelsLayer = document.createElement('div');
        labelsLayer.className = 'sk-3d-labels';
        labelsLayer.setAttribute('aria-hidden', 'true');
        for (const item of items) if (item.label) labelsLayer.append(item.label);
        box.append(labelsLayer);
      }
    }

    const tmpColor = new T.Color();
    function pose(dt) {
      const t = state.t;
      for (const item of items) {
        const { node, obj, base } = item;
        const frames = Array.isArray(node.keyframes) ? node.keyframes : [];
        const p = sampleTrack(frames, 'position', t, base.position);
        const r = sampleTrack(frames, 'rotation', t, base.rotation);
        let s = sampleTrack(frames, 'scale', t, base.scale);
        if (typeof s === 'number') s = [s, s, s];
        obj.position.set(...p);
        const spin = vec(node.spin, [0, 0, 0]);
        obj.rotation.set((r[0] + spin[0] * t) * RAD, (r[1] + spin[1] * t) * RAD, (r[2] + spin[2] * t) * RAD);
        if (Number.isFinite(node.bob) && node.bob) obj.position.y += Math.sin(t * 2) * node.bob;
        const intrinsic = obj.userData.baseScale;
        if (intrinsic) obj.scale.set(s[0] * intrinsic[0], s[1] * intrinsic[1], s[2] * intrinsic[2]);
        else obj.scale.set(...s);
        const opacity = sampleTrack(frames, 'opacity', t, base.opacity);
        const color = sampleTrack(frames, 'color', t, base.color);
        if (frames.some(f => f.opacity != null || f.color != null)) obj.traverse(m => {
          const mats = m.material ? (Array.isArray(m.material) ? m.material : [m.material]) : [];
          for (const mat of mats) {
            if (frames.some(f => f.opacity != null)) { mat.transparent = true; mat.opacity = opacity; }
            if (color && mat.color && frames.some(f => f.color != null)) mat.color.copy(tmpColor.set(color));
          }
        });
        obj.visible = opacity > .001;
        // Shape morphs: rebuild path geometry only when the sampled points change.
        if ((node.kind === 'tube' || node.kind === 'dashed') && frames.some(f => Array.isArray(f.points))) {
          const pts = sampleTrack(frames, 'points', t, node.points);
          const key = JSON.stringify(pts);
          if (key !== item.pointsKey) {
            item.pointsKey = key;
            obj.geometry.dispose();
            if (node.kind === 'tube') { obj.geometry = tubeGeometry(node, pts); placeBeads(obj, node, pts); }
            else { obj.geometry = dashedGeometry(pts); obj.computeLineDistances(); }
          }
        }
        if (item.mixer && dt) item.mixer.update(dt);
      }
    }

    const proj = new T.Vector3();
    function placeLabels() {
      if (!labelsLayer) return;
      const w = box.clientWidth, h = box.clientHeight;
      for (const item of items) {
        if (!item.label) continue;
        item.obj.getWorldPosition(proj);
        const off = item.node.labelOffset ?? .9;
        proj.y += off;
        proj.project(camera);
        const visible = proj.z < 1 && item.obj.visible;
        item.label.hidden = !visible;
        item.label.style.transform = `translate(${(proj.x + 1) / 2 * w}px, ${(1 - proj.y) / 2 * h}px) translate(-50%, -100%)`;
      }
    }

    function draw() {
      if (!renderer || !box.clientWidth || !box.clientHeight) return;
      const w = box.clientWidth, h = box.clientHeight;
      if (renderer.domElement.width !== Math.round(w * renderer.getPixelRatio()) || camera.aspect !== w / h) {
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
      }
      camera.position.set(view.px, view.py, view.dist);
      camera.lookAt(view.px, view.py, 0);
      root.rotation.set(view.rx, view.ry + state.spin, 0);
      // Screen-pinned nodes (captions) ignore orbiting: place them in camera space.
      for (const item of items) {
        const sp = item.node.screen;
        if (!Array.isArray(sp) || item.obj.parent !== root) continue;
        if (item.obj.parent === root) { root.remove(item.obj); scene.add(item.obj); }
      }
      for (const item of items) {
        const sp = item.node.screen;
        if (!Array.isArray(sp)) continue;
        const depth = view.dist * .6;
        const halfH = Math.tan(camera.fov * RAD / 2) * depth;
        item.obj.position.set(view.px + sp[0] * halfH * camera.aspect, view.py + sp[1] * halfH, view.dist - depth);
        item.obj.rotation.set(0, 0, 0);
      }
      renderer.render(scene, camera);
      placeLabels();
    }

    function tick(now) {
      frame = 0;
      if (!renderer) return;
      const dt = Math.min(.05, last ? (now - last) / 1000 : 0);
      last = now;
      const moving = !editing() || options.forcePlay;
      if (state.playing && moving) {
        state.t += dt;
        if (duration) state.t = config.loop === false ? Math.min(state.t, duration) : state.t % (duration || 1);
        if (Number.isFinite(config.autoRotate) && !view.drag) state.spin += config.autoRotate * dt;
      }
      if (!view.drag) { view.ry += view.vy; view.rx += view.vx; view.vy *= .92; view.vx *= .92; }
      view.rx = Math.max(-1.45, Math.min(1.45, view.rx));
      view.dist += (view.target - view.dist) * .15;
      view.px += (view.tx - view.px) * .2;
      view.py += (view.ty - view.py) * .2;
      pose(state.playing && moving ? dt : 0);
      draw();
      syncUI();
      announce();
      frame = requestAnimationFrame(tick);
    }

    /* ---- orbit controls (like the reference: left orbit, right pan, wheel zoom, dblclick home) ---- */
    const controlsOn = () => config.controls !== false && !editing();
    function bindControls(dom) {
      dom.addEventListener('contextmenu', e => { if (controlsOn()) e.preventDefault(); });
      dom.addEventListener('pointerdown', e => {
        if (!controlsOn()) return;
        e.stopPropagation();
        view.drag = { pan: e.button === 2 || e.shiftKey, x: e.clientX, y: e.clientY, id: e.pointerId };
        view.vx = view.vy = 0;
        dom.setPointerCapture(e.pointerId);
      });
      dom.addEventListener('pointermove', e => {
        const d = view.drag;
        if (!d || d.id !== e.pointerId) return;
        const dx = e.clientX - d.x, dy = e.clientY - d.y;
        if (d.pan) { const k = view.dist * .0018; view.tx -= dx * k; view.ty += dy * k; }
        else { view.vy = dx * .006; view.vx = dy * .006; view.ry += view.vy * 2; view.rx += view.vx * 2; }
        d.x = e.clientX; d.y = e.clientY; d.moved = true;
      });
      const end = e => { if (view.drag?.id === e.pointerId) view.drag = null; };
      dom.addEventListener('pointerup', end);
      dom.addEventListener('pointercancel', end);
      dom.addEventListener('click', e => { if (controlsOn()) e.stopPropagation(); });
      box.addEventListener('wheel', e => {
        if (!controlsOn() || !e.deltaY) return;
        e.preventDefault(); e.stopPropagation();
        const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? box.clientHeight : 1;
        view.target = Math.max(1.2, Math.min(80, view.target * Math.exp(e.deltaY * unit * .0012)));
      }, { passive: false });
      dom.addEventListener('dblclick', e => {
        if (!controlsOn()) return;
        e.stopPropagation();
        Object.assign(view, { rx: home.rx * RAD, ry: home.ry * RAD, vx: 0, vy: 0, target: home.dist, tx: home.panX || 0, ty: home.panY || 0 });
        state.spin = 0;
      });
    }

    /* ---- play bar ---- */
    function buildUI() {
      if (config.playbar === false || (!duration && !Number.isFinite(config.autoRotate) && !items.some(i => i.mixer || i.node.spin || i.node.bob))) return;
      ui = document.createElement('div');
      ui.className = 'sk-3d-bar';
      const play = document.createElement('button');
      play.type = 'button';
      play.className = 'sk-3d-btn';
      play.addEventListener('click', e => { e.stopPropagation(); state.playing = !state.playing; syncUI(); });
      ui.append(play);
      if (duration) {
        const scrub = document.createElement('input');
        Object.assign(scrub, { type: 'range', min: 0, max: duration, step: .01, value: 0 });
        scrub.setAttribute('aria-label', '3D 动画进度');
        scrub.addEventListener('input', e => { e.stopPropagation(); state.t = scrub.valueAsNumber; });
        scrub.addEventListener('pointerdown', e => e.stopPropagation());
        scrub.addEventListener('click', e => e.stopPropagation());
        ui.append(scrub);
        ui.scrub = scrub;
      }
      ui.play = play;
      box.append(ui);
      syncUI();
    }
    function syncUI() {
      if (!ui) return;
      ui.hidden = editing();
      ui.play.textContent = state.playing ? '暂停' : '播放';
      ui.play.setAttribute('aria-pressed', String(state.playing));
      if (ui.scrub && document.activeElement !== ui.scrub) ui.scrub.value = String(state.t);
    }

    function unmount() {
      cancelAnimationFrame(frame); frame = 0; last = 0;
      observer?.disconnect();
      if (!renderer) return;
      for (const d of new Set(items.flatMap(i => disposables(i.obj)))) d.dispose?.();
      items.length = 0;
      renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove();
      labelsLayer?.remove(); ui?.remove();
      renderer = labelsLayer = ui = null;
      caption.hidden = false;
    }
    let stage;
    function mount() {
      if (!stage.classList.contains('is-active') && !options.always) { unmount(); return; }
      if (renderer || !box.isConnected) return;
      try { renderer = new T.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: !!options.capture }); }
      catch (_) { caption.textContent = (config.label || '3D 场景') + '（WebGL 不可用）'; return; }
      renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
      renderer.outputColorSpace = T.SRGBColorSpace;
      build();
      caption.hidden = true;
      renderer.domElement.className = 'sk-3d-canvas';
      box.append(renderer.domElement);
      bindControls(renderer.domElement);
      buildUI();
      observer = new ResizeObserver(() => draw());
      observer.observe(box);
      pose(0);
      draw();
      announce(true);
      frame = requestAnimationFrame(tick);
    }
    const api = {
      get time() { return state.t; }, set time(v) { state.t = v; pose(0); draw(); },
      get playing() { return state.playing; }, set playing(v) { state.playing = !!v; syncUI(); announce(true); },
      get chapter() { return chapterAt(state.t); }, chapters,
      goChapter(k) {
        if (!chapters.length) return;
        const i = ((k % chapters.length) + chapters.length) % chapters.length;
        // Land just inside the chapter so float error never shows the previous one.
        state.t = chapters[i].t + 1e-3; pose(0); draw(); announce(true);
      },
      command(action, arg) {
        if (action === 'play') api.playing = true;
        else if (action === 'pause') api.playing = false;
        else if (action === 'toggle') api.playing = !state.playing;
        else if (action === 'reset') { state.t = 0; state.spin = 0; pose(0); draw(); announce(true); }
        else if (action === 'next') api.goChapter(chapterAt(state.t) + 1);
        else if (action === 'prev') api.goChapter(chapterAt(state.t) - 1);
        else if (action === 'chapter') api.goChapter(Number(arg) - 1);
        else if (action === 'seek' && Number.isFinite(+arg)) { state.t = Math.max(0, +arg); pose(0); draw(); announce(true); }
      },
      duration, camera: () => ({ dist: +view.target.toFixed(2), rx: +(view.rx / RAD).toFixed(1), ry: +((view.ry) / RAD).toFixed(1), panX: +view.tx.toFixed(2), panY: +view.ty.toFixed(2) }),
      setView(next) { Object.assign(view, { rx: (next.rx ?? 0) * RAD, ry: (next.ry ?? 0) * RAD, target: next.dist ?? view.target, dist: next.dist ?? view.dist, tx: next.panX ?? 0, ty: next.panY ?? 0, px: next.panX ?? 0, py: next.panY ?? 0, vx: 0, vy: 0 }); draw(); },
      orbit(dx, dy) { view.ry += dx * RAD; view.rx += dy * RAD; draw(); },
      zoom(f) { view.target = view.dist = Math.max(1.2, Math.min(80, view.dist * f)); draw(); },
      render: () => draw(),
      unmount,
    };
    box.slidekitScene = api;
    // At call time the box may still be inside a detached slide being built.
    queueMicrotask(() => {
      stage = box.closest('.sk-slide') || box;
      if (!box.isConnected) return;
      const active = new MutationObserver(mount);
      active.observe(stage, { attributes: true, attributeFilter: ['class'] });
      const removal = new MutationObserver(() => {
        if (box.isConnected) return;
        active.disconnect(); removal.disconnect(); unmount();
      });
      removal.observe(document.body, { childList: true, subtree: true });
      mount();
    });
    return api;
  }

  global.SlideKitScene = createScene;
  global.SlideKitScene.molecules = Object.keys(MOLECULES);
  global.SlideKitScene.kinds = [...Object.keys(PRIMITIVES), 'molecule', 'tube', 'dashed', 'helix', 'dna', 'trace', 'text', 'gltf'];
  global.SlideKitScene.sampleTrack = sampleTrack;
})(window);
