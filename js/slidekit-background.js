/* ============================================================
   SlideKit · WebGL 流体背景插件（可选）
   提取自 ai-image-beta.html 的 createFluidBackground，
   依赖 js/vendor/fluid-ink.js（PavelDoGreat/WebGL-Fluid-Simulation, MIT）。
   不引入此文件时，deck 自动退化为 CSS 渐变背景。
   ============================================================ */
(function (global) {
  'use strict';

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const reducedMotion = global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* 鼠标光晕（可选，纯 CSS + 单 rAF） */
  function createCursorHalo() {
    if (!global.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    const halo = document.createElement('div');
    halo.className = 'sk-cursor-halo';
    halo.setAttribute('aria-hidden', 'true');
    document.body.appendChild(halo);
    let x = innerWidth / 2, y = innerHeight / 2, tx = x, ty = y, seen = false, raf = 0;
    function tick() {
      raf = 0;
      x += (tx - x) * .2; y += (ty - y) * .2;
      halo.style.transform = 'translate3d(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px,0)';
      if (Math.abs(tx - x) + Math.abs(ty - y) > .1) raf = requestAnimationFrame(tick);
    }
    const INTERACTIVE = '.sk-expand-card,.sk-thumb,button,a,[tabindex="0"]';
    global.addEventListener('pointermove', e => {
      if (e.pointerType === 'touch') return;
      tx = e.clientX; ty = e.clientY;
      if (!seen) { seen = true; x = tx; y = ty; }
      halo.classList.add('is-on');
      halo.classList.toggle('is-active', !!(e.target instanceof Element && e.target.closest(INTERACTIVE)));
      if (!raf) raf = requestAnimationFrame(tick);
    }, { passive: true });
    const hide = () => halo.classList.remove('is-on', 'is-active', 'is-down');
    document.addEventListener('pointerleave', hide);
    global.addEventListener('blur', hide);
    global.addEventListener('pointerdown', e => {
      if (e.pointerType === 'touch') return;
      tx = e.clientX; ty = e.clientY;
      if (!seen) { seen = true; x = tx; y = ty; }
      halo.classList.add('is-on', 'is-down');
      if (!raf) raf = requestAnimationFrame(tick);
    }, { passive: true });
    const release = () => halo.classList.remove('is-down');
    global.addEventListener('pointerup', release, { passive: true });
    global.addEventListener('pointercancel', release, { passive: true });
  }

  const style = document.createElement('style');
  style.textContent = `
.sk-cursor-halo{position:fixed;left:0;top:0;z-index:60;width:120px;height:120px;margin:-60px 0 0 -60px;border-radius:50%;pointer-events:none;opacity:0;will-change:transform;border:1.5px solid rgba(190,238,255,.55);background:radial-gradient(circle,rgba(190,238,255,0) 0%,rgba(190,238,255,0) 52%,rgba(160,228,255,.10) 78%,rgba(160,228,255,0) 100%);box-shadow:0 0 14px 1px rgba(150,226,255,.30),0 0 46px 6px rgba(117,230,255,.12),inset 0 0 18px 1px rgba(150,226,255,.16);transition:opacity .4s ease,width .22s cubic-bezier(.2,.72,.22,1),height .22s cubic-bezier(.2,.72,.22,1),margin .22s cubic-bezier(.2,.72,.22,1),border-color .22s ease,box-shadow .22s ease}
.sk-cursor-halo.is-on{opacity:1}
.sk-cursor-halo.is-active{width:84px;height:84px;margin:-42px 0 0 -42px;border-color:rgba(205,246,255,.8)}
.sk-cursor-halo.is-down{width:64px;height:64px;margin:-32px 0 0 -32px;border-color:rgba(225,250,255,.95);box-shadow:0 0 20px 3px rgba(170,236,255,.5),0 0 60px 10px rgba(117,230,255,.2),inset 0 0 22px 2px rgba(170,236,255,.28)}
@media(prefers-reduced-motion:reduce){.sk-cursor-halo{transition:opacity .2s ease}}
`;
  document.head.append(style);

  function SlideKitBackground(stage, options) {
    options = options || {};
    const canvas = document.createElement('canvas');
    stage.prepend(canvas);
    createCursorHalo();

    const gl = canvas.getContext('webgl', { alpha: false, antialias: false, powerPreference: 'low-power' });
    if (!gl) return { resize() { }, setScroll() { }, destroy() { } };

    /* 流场着色器（相位积分 → 持续流动） */
    const flowFragSource = `
      precision highp float;
      uniform sampler2D uPrev;
      uniform vec2 uTexel;
      uniform vec2 uAspect;
      uniform vec2 uPointer;
      uniform vec2 uPointerPrev;
      uniform vec2 uPointerVel;
      uniform float uDecay;
      uniform float uInject;
      uniform vec3 uClick;
      const float PH_RANGE=.5;
      const float PH_STEP=PH_RANGE/127.0;
      const float V_RANGE=.08;
      const float V_STEP=V_RANGE/127.0;
      float decPh(float c){return (c*255.0-127.0)*PH_STEP;}
      float encPh(float d){return (clamp(floor(d/PH_STEP+.5),-127.0,127.0)+127.0)/255.0;}
      float decV(float c){return (c*255.0-127.0)*V_STEP;}
      float encV(float d){return (clamp(floor(d/V_STEP+.5),-127.0,127.0)+127.0)/255.0;}
      void main(){
        vec2 uv=gl_FragCoord.xy*uTexel;
        vec4 c0=texture2D(uPrev,uv);
        vec2 ph=vec2(decPh(c0.r),decPh(c0.g));
        vec2 v=vec2(decV(c0.b),decV(c0.a));
        vec4 cl=texture2D(uPrev,uv-vec2(uTexel.x,0.0));
        vec4 cr=texture2D(uPrev,uv+vec2(uTexel.x,0.0));
        vec4 cu=texture2D(uPrev,uv+vec2(0.0,uTexel.y));
        vec4 cd=texture2D(uPrev,uv-vec2(0.0,uTexel.y));
        vec2 vAvg=(v+vec2(decV(cl.b),decV(cl.a))+vec2(decV(cr.b),decV(cr.a))+vec2(decV(cu.b),decV(cu.a))+vec2(decV(cd.b),decV(cd.a)))*.2;
        vec2 nv=mix(v,vAvg,.35)*uDecay;
        vec2 av=abs(v);
        vec2 stuckV=step(av-vec2(V_STEP*.5),abs(nv))*step(vec2(1e-7),av);
        nv=mix(nv,sign(v)*max(av-vec2(V_STEP),vec2(0.0)),stuckV);
        vec2 pa=(uv-uPointerPrev)*uAspect;
        vec2 ba=(uPointer-uPointerPrev)*uAspect;
        float segLen2=dot(ba,ba);
        float segT=segLen2>1e-10?clamp(dot(pa,ba)/segLen2,0.0,1.0):0.0;
        float dist=length(pa-ba*segT);
        float w=(1.0-smoothstep(0.0,.11,dist))*uInject;
        nv+=uPointerVel*w*1.6;
        if(uClick.z>0.0){
          vec2 cd2=(uv-uClick.xy)*uAspect;
          float cr2=length(cd2);
          vec2 cdir=cr2>1e-6?cd2/cr2:vec2(0.0);
          float ring=smoothstep(0.0,.077,cr2)*(1.0-smoothstep(.077,.22,cr2));
          nv+=cdir*ring*uClick.z;
        }
        vec2 nph=ph*.95+nv;
        vec2 aph=abs(ph);
        vec2 still=step(abs(nv),vec2(V_STEP*.5))*step(vec2(1e-6),aph);
        vec2 descent=sign(ph)*min(aph*.95,max(aph-vec2(PH_STEP),vec2(0.0)));
        nph=mix(nph,descent,still);
        gl_FragColor=vec4(encPh(nph.x),encPh(nph.y),encV(nv.x),encV(nv.y));
      }
    `;
    const vertexSource = `
      attribute vec2 aPosition;
      void main(){ gl_Position=vec4(aPosition,0.0,1.0); }
    `;
    const fragmentSource = `
      precision highp float;
      uniform vec2 uResolution;
      uniform vec2 uPointer;
      uniform float uPointerPower;
      uniform sampler2D uFlow;
      uniform float uTime;
      uniform float uScroll;
      uniform float uStyle;
      uniform float uNextStyle;
      uniform float uBlend;
      float hash(vec2 p){p=fract(p*vec2(123.34,345.45));p+=dot(p,p+34.345);return fract(p.x*p.y);}
      float noise(vec2 p){
        vec2 i=floor(p);vec2 f=fract(p);f=f*f*(3.0-2.0*f);
        return mix(mix(hash(i),hash(i+vec2(1.0,0.0)),f.x),mix(hash(i+vec2(0.0,1.0)),hash(i+vec2(1.0,1.0)),f.x),f.y);
      }
      float fbm(vec2 p){
        float value=0.0;float amp=0.52;mat2 rot=mat2(0.82,-0.57,0.57,0.82);
        for(int i=0;i<5;i++){value+=amp*noise(p);p=rot*p*2.03+7.13;amp*=0.5;}
        return value;
      }
      vec3 shade(float style){
        vec2 frag=gl_FragCoord.xy;
        vec2 uv0=(frag-0.5*uResolution.xy)/uResolution.y;
        uv0.y+=sin(uScroll*1.5707963)*.34;
        vec2 pointer=(uPointer-.5)*vec2(uResolution.x/uResolution.y,1.0);
        pointer.y+=sin(uScroll*1.5707963)*.34;
        vec2 flowUV=clamp(frag/uResolution.xy,vec2(.004),vec2(.996));
        vec4 fl=texture2D(uFlow,flowUV);
        vec2 disp=(fl.rg*255.0-127.0)*(.5/127.0);
        float field=clamp(length(vec2((fl.b*255.0-127.0),(fl.a*255.0-127.0)))/24.0,0.0,1.0);
        float near=0.0;
        vec2 uv=uv0;
        vec2 dispS=disp*.7;
        vec2 dispC=vec2(.2)*dispS/(vec2(.2)+abs(dispS));
        uv-=dispC*1.8;
        if(style>.5){
          float t=uTime;
          vec3 c=vec3(.012,.025,.055);
          if(style<1.5){
            for(int i=0;i<4;i++){
              float fi=float(i);
              float axis=sin(uv.x*2.2+t*.19+fi*.8)*.23+sin(uv.x*5.1-t*.13+fi)*.075+(fi-1.5)*.14;
              float y=uv.y-axis;
              float edge=exp(-abs(y)*38.0);
              float veil=exp(-max(y,0.0)*6.0)*smoothstep(-.045,.035,y);
              float strands=.65+.35*sin(uv.x*105.0+fbm(uv*3.0+t*.04)*12.0+fi);
              vec3 tint=mix(vec3(.06,.95,.58),vec3(.55,.22,.92),fi/3.0);
              c+=tint*(edge*.20+veil*strands*.16);
            }
          }else{
            vec2 water=uv;
            float caustic=fbm(water*2.2+vec2(t*.018,-t*.012));
            float deepWater=fbm(water*1.1-vec2(t*.01,t*.007)+caustic*.6);
            vec3 waterColor=mix(vec3(.010,.024,.050),vec3(.020,.056,.095),smoothstep(.25,.8,deepWater));
            waterColor+=vec3(.010,.028,.040)*smoothstep(.55,.9,caustic);
            c=waterColor;
          }
          c*=.72+.28*(1.0-smoothstep(.3,1.1,length(uv0)));
          return c;
        }
        float phase=mod(uTime*.105,6.2831853);
        vec2 driftA=vec2(0.0,sin(phase)*.92);
        vec2 driftB=vec2(0.0,cos(phase)*.76);
        vec2 q=vec2(fbm(uv*1.12+driftA),fbm(uv*1.16+vec2(5.2,1.7)+driftB));
        vec2 r=vec2(fbm(uv*1.82+q*2.35+vec2(1.7,9.2)+driftB*.48),fbm(uv*1.68+q*2.05+vec2(8.3,2.8)-driftA*.42));
        float f=fbm(uv*1.48+r*2.65);
        float verticalWave=sin(phase)*.22;
        float ribbons=sin((uv.x*1.05+(uv.y+verticalWave)*.62+f*2.35)*5.4)*.5+.5;
        float tide=smoothstep(.44,.9,f+ribbons*.24);
        float ambientWave=sin(uv.x*2.1-(uv.y+verticalWave*.8)*1.45)*.5+.5;
        vec3 base=vec3(.012,.033,.068);
        vec3 deep=vec3(.022,.21,.375);
        vec3 cyan=vec3(.14,.69,.90);
        vec3 steel=vec3(.24,.36,.54);
        vec3 ice=vec3(.46,.62,.78);
        vec3 color=mix(base,deep,smoothstep(.16,.76,f)*.92);
        color=mix(color,cyan,smoothstep(.48,.88,f)*.46);
        color=mix(color,steel,smoothstep(.54,.94,q.x)*.26);
        color=mix(color,ice,smoothstep(.5,.96,r.y)*ribbons*.20);
        color+=cyan*smoothstep(.66,.96,ribbons)*tide*.12;
        color+=vec3(.02,.10,.17)*(.62+ambientWave*.38);
        color+=vec3(.10,.30,.42)*(field*.20+near*.05);
        float vignette=1.0-smoothstep(.32,1.08,length(uv0*vec2(.78,1.0)));
        color*=.60+vignette*.30;
        color=min(color,vec3(.30,.46,.62));
        color=max(color,vec3(.012,.03,.05));
        color+=(hash(frag+uTime)-.5)/255.0;
        return color;
      }
      void main(){
        vec3 current=shade(uStyle);
        if(uBlend<=.0001){gl_FragColor=vec4(current,1.0);return;}
        vec3 next=shade(uNextStyle);
        gl_FragColor=vec4(mix(current,next,smoothstep(0.0,1.0,uBlend)),1.0);
      }
    `;

    function shader(type, source) {
      const value = gl.createShader(type);
      gl.shaderSource(value, source);
      gl.compileShader(value);
      if (!gl.getShaderParameter(value, gl.COMPILE_STATUS)) {
        console.warn(gl.getShaderInfoLog(value));
        gl.deleteShader(value);
        return null;
      }
      return value;
    }
    const vertexShader = shader(gl.VERTEX_SHADER, vertexSource);
    const fragmentShader = shader(gl.FRAGMENT_SHADER, fragmentSource);
    if (!vertexShader || !fragmentShader) return { resize() { }, setScroll() { }, destroy() { } };

    function link(vs, fs) {
      const prog = gl.createProgram();
      gl.attachShader(prog, vs); gl.attachShader(prog, fs);
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { console.warn(gl.getProgramInfoLog(prog)); return null; }
      return prog;
    }
    const program = link(vertexShader, fragmentShader);
    const flowFragShader = shader(gl.FRAGMENT_SHADER, flowFragSource);
    const flowProgram = flowFragShader ? link(vertexShader, flowFragShader) : null;
    if (!program) return { resize() { }, setScroll() { }, destroy() { } };
    gl.useProgram(program);

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
    const position = gl.getAttribLocation(program, 'aPosition');
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

    const resolutionLoc = gl.getUniformLocation(program, 'uResolution');
    const pointerLoc = gl.getUniformLocation(program, 'uPointer');
    const pointerPowerLoc = gl.getUniformLocation(program, 'uPointerPower');
    const flowLoc = gl.getUniformLocation(program, 'uFlow');
    const timeLoc = gl.getUniformLocation(program, 'uTime');
    const scrollLoc = gl.getUniformLocation(program, 'uScroll');
    const styleLoc = gl.getUniformLocation(program, 'uStyle');
    const nextStyleLoc = gl.getUniformLocation(program, 'uNextStyle');
    const blendLoc = gl.getUniformLocation(program, 'uBlend');

    /* 可选墨水层 */
    const inkEnabled = options.fluidInk !== false && global.FluidInk;
    let ink = null, inkCanvas = null, inkOpacity = 0;
    if (inkEnabled) {
      inkCanvas = document.createElement('canvas');
      Object.assign(inkCanvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', opacity: '0', pointerEvents: 'none' });
      stage.append(inkCanvas);
      try { ink = global.FluidInk.create(inkCanvas); } catch (err) { ink = null; }
      if (ink) {
        ink.onContextLost(() => { ink = null; inkCanvas.style.opacity = '0'; });
        ink.warm(reducedMotion ? 10 : 4);
      } else inkCanvas.style.display = 'none';
    }
    const INK_STYLE = 2;
    function inkWeight(blend) {
      const s = blend * blend * (3 - 2 * blend);
      const cur = backgroundStyle === INK_STYLE ? 1 : 0;
      const nxt = nextBackgroundStyle === INK_STYLE ? 1 : 0;
      return cur + (nxt - cur) * (transitionStart === null ? 0 : s);
    }
    function inkActive() { return !!ink && (backgroundStyle === INK_STYLE || nextBackgroundStyle === INK_STYLE); }

    let backgroundStyle = options.backgroundStyle || 0, nextBackgroundStyle = backgroundStyle;
    let transitionStart = null;
    let nextSwitchAt = performance.now() + 16000;
    function switchBackground(value) {
      if (transitionStart !== null) return;
      nextBackgroundStyle = value;
      nextSwitchAt = performance.now() + 16000;
      if (value !== backgroundStyle) transitionStart = performance.now();
      if (reducedMotion) { backgroundStyle = value; transitionStart = null; requestAnimationFrame(render); }
    }

    if (ink) {
      global.addEventListener('pointermove', event => {
        if (!ink || reducedMotion || event.pointerType === 'touch' || !inkActive()) return;
        ink.setPointer(event.clientX / Math.max(1, innerWidth), 1 - event.clientY / Math.max(1, innerHeight));
      }, { passive: true });
      document.addEventListener('pointerleave', () => { ink && ink.leavePointer(); });
      global.addEventListener('blur', () => { ink && ink.leavePointer(); });
    }

    /* 流场 */
    const fl = flowProgram ? {
      prev: gl.getUniformLocation(flowProgram, 'uPrev'),
      texel: gl.getUniformLocation(flowProgram, 'uTexel'),
      aspect: gl.getUniformLocation(flowProgram, 'uAspect'),
      pointer: gl.getUniformLocation(flowProgram, 'uPointer'),
      pointerPrev: gl.getUniformLocation(flowProgram, 'uPointerPrev'),
      vel: gl.getUniformLocation(flowProgram, 'uPointerVel'),
      decay: gl.getUniformLocation(flowProgram, 'uDecay'),
      inject: gl.getUniformLocation(flowProgram, 'uInject'),
      click: gl.getUniformLocation(flowProgram, 'uClick'),
      pos: gl.getAttribLocation(flowProgram, 'aPosition')
    } : null;

    const FLOW_W = 128;
    let FLOW_H = 72;
    const flowTex = [null, null], flowFbo = [null, null];
    let flowIdx = 0;
    function makeFlowTarget(i) {
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, FLOW_W, FLOW_H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      gl.clearColor(127 / 255, 127 / 255, 127 / 255, 127 / 255);
      gl.clear(gl.COLOR_BUFFER_BIT);
      flowTex[i] = tex; flowFbo[i] = fbo;
    }
    function initFlowTargets() {
      for (let i = 0; i < 2; i++) {
        if (flowTex[i]) { gl.deleteTexture(flowTex[i]); gl.deleteFramebuffer(flowFbo[i]); }
        makeFlowTarget(i);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    const flowSupported = !!fl;
    if (flowSupported) initFlowTargets();
    const emptyFlowTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, emptyFlowTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([127, 127, 127, 127]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);

    let scroll = 0;
    let pointerX = .5, pointerY = .5;
    let targetX = .5, targetY = .5;
    let prevPointerX = .5, prevPointerY = .5;
    let velX = 0, velY = 0;
    let moveGain = 0;
    let clickX = .5, clickY = .5, clickPower = 0;
    let power = 0, powerTarget = 0;
    let raf = 0;

    const RENDER_SCALE = 0.6;
    const FRAME_MS = 1000 / 40;
    let lastFrame = 0;

    function resize() {
      const dpr = Math.min(global.devicePixelRatio || 1, 1.5) * RENDER_SCALE;
      const width = Math.max(1, Math.round(innerWidth * dpr));
      const height = Math.max(1, Math.round(innerHeight * dpr));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
        gl.viewport(0, 0, width, height);
        const nh = clamp(Math.round(FLOW_W * height / width), 36, 160);
        if (flowSupported && nh !== FLOW_H) { FLOW_H = nh; initFlowTargets(); }
      }
    }

    function stepFlow() {
      if (!flowSupported) return;
      const src = flowIdx, dst = 1 - flowIdx;
      gl.bindFramebuffer(gl.FRAMEBUFFER, flowFbo[dst]);
      gl.viewport(0, 0, FLOW_W, FLOW_H);
      gl.useProgram(flowProgram);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.enableVertexAttribArray(fl.pos);
      gl.vertexAttribPointer(fl.pos, 2, gl.FLOAT, false, 0, 0);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, flowTex[src]);
      gl.uniform1i(fl.prev, 0);
      gl.uniform2f(fl.texel, 1 / FLOW_W, 1 / FLOW_H);
      gl.uniform2f(fl.aspect, canvas.width / canvas.height, 1);
      gl.uniform2f(fl.pointer, pointerX, pointerY);
      gl.uniform2f(fl.pointerPrev, prevPointerX, prevPointerY);
      gl.uniform2f(fl.vel, velX, velY);
      gl.uniform1f(fl.decay, .90);
      gl.uniform1f(fl.inject, moveGain > .01 && power > .05 ? 1 : 0);
      gl.uniform3f(fl.click, clickX, clickY, clickPower);
      clickPower = 0;
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.enableVertexAttribArray(position);
      gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
      flowIdx = dst;
    }

    function render(now) {
      raf = 0;
      if (document.hidden) return;
      if (!reducedMotion && now - lastFrame < FRAME_MS - 1) { raf = requestAnimationFrame(render); return; }
      lastFrame = now;
      resize();

      const px = pointerX, py = pointerY;
      prevPointerX = px; prevPointerY = py;
      pointerX += (targetX - pointerX) * .18;
      pointerY += (targetY - pointerY) * .18;
      const aspect = canvas.width / Math.max(1, canvas.height);
      velX = (pointerX - px) * aspect;
      velY = (pointerY - py);
      const vm = Math.hypot(velX, velY);
      const VMAX = .045;
      if (vm > VMAX) { velX *= VMAX / vm; velY *= VMAX / vm; }
      moveGain = vm > 1e-5 ? 1 : moveGain * .6;
      power += (powerTarget - power) * .06;
      stepFlow();

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, flowSupported ? flowTex[flowIdx] : emptyFlowTex);
      gl.uniform1i(flowLoc, 0);
      gl.uniform2f(resolutionLoc, canvas.width, canvas.height);
      gl.uniform2f(pointerLoc, pointerX, pointerY);
      gl.uniform1f(pointerPowerLoc, power);
      gl.uniform1f(timeLoc, reducedMotion ? 0 : now * .001);
      gl.uniform1f(scrollLoc, scroll);
      if (!reducedMotion && options.autoBackground !== false && transitionStart === null && now >= nextSwitchAt) {
        switchBackground((backgroundStyle + 1) % 3);
      }
      let blend = transitionStart === null ? 0 : Math.min(1, Math.max(0, (now - transitionStart) / 1000));
      if (blend >= 1) { backgroundStyle = nextBackgroundStyle; transitionStart = null; blend = 0; nextSwitchAt = now + 15000; }
      gl.uniform1f(styleLoc, backgroundStyle);
      gl.uniform1f(nextStyleLoc, nextBackgroundStyle);
      gl.uniform1f(blendLoc, blend);
      gl.drawArrays(gl.TRIANGLES, 0, 6);

      if (ink) {
        try {
          const w = inkWeight(blend);
          if (Math.abs(w - inkOpacity) > .002 || (w === 0) !== (inkOpacity === 0)) {
            inkOpacity = w; inkCanvas.style.opacity = String(w);
          }
          if (inkActive()) ink.frame(now); else ink.resetClock();
        } catch (err) { console.warn('[ink]', err); ink = null; inkCanvas.style.display = 'none'; }
      }
      if (!reducedMotion) raf = requestAnimationFrame(render);
    }

    global.addEventListener('pointermove', e => {
      targetX = e.clientX / Math.max(1, innerWidth);
      targetY = 1 - e.clientY / Math.max(1, innerHeight);
      powerTarget = 1;
    }, { passive: true });

    function pulseAt(clientX, clientY) {
      if (reducedMotion) return;
      clickX = clientX / Math.max(1, innerWidth);
      clickY = 1 - clientY / Math.max(1, innerHeight);
      clickPower = .05;
      if (!raf && !document.hidden) { lastFrame = 0; raf = requestAnimationFrame(render); }
    }
    global.addEventListener('pointerdown', e => pulseAt(e.clientX, e.clientY), { passive: true });
    document.addEventListener('pointerleave', () => { powerTarget = 0; });
    global.addEventListener('blur', () => { powerTarget = 0; });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { ink && ink.resetClock(); ink && ink.leavePointer(); }
      if (!document.hidden && !raf && !reducedMotion) { lastFrame = 0; raf = requestAnimationFrame(render); }
    });
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); cancelAnimationFrame(raf); raf = 0; });

    resize();
    raf = requestAnimationFrame(render);

    return {
      resize() { resize(); ink && ink.resize(); },
      setScroll(value) { scroll = value; if (reducedMotion) requestAnimationFrame(render); },
      switchBackground,
      destroy() { cancelAnimationFrame(raf); ink && ink.destroy(); },
    };
  }

  global.SlideKitBackground = SlideKitBackground;
})(window);
