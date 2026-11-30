/*
 * fluid-ink.js - persistent white-ink-in-dark-water background.
 *
 * This module is derived from "WebGL-Fluid-Simulation" by Pavel Dobryakov
 * https://github.com/PavelDoGreat/WebGL-Fluid-Simulation  (script.js, MIT License)
 *
 * Reused from upstream (adapted, not rewritten):
 *   - WebGL1/WebGL2 context + half-float render-target format detection
 *     (getWebGLContext / getSupportedFormat / supportRenderTextureFormat)
 *   - Program / uniform lookup helpers, createFBO / createDoubleFBO / resizeDoubleFBO
 *   - Shaders: base vertex, clear, splat, advection (with MANUAL_FILTERING fallback),
 *     divergence, curl, vorticity confinement, pressure (Jacobi), gradient subtract
 *   - The Navier-Stokes step() order: curl -> vorticity -> divergence -> pressure
 *     (decayed + Jacobi iterations) -> gradient subtract -> advect velocity -> advect dye
 *   - Splat / correctRadius / correctDeltaX / correctDeltaY input scaling
 *
 * Removed from upstream: dat.GUI, Google Analytics, promo popups, screenshot capture,
 * bloom, sunrays, dithering texture (external image) and the colourful display shader.
 *
 * Changed for this page: the display shader renders white ink on transparent dark water,
 * dye is only injected by gentle automatic emitters, and the pointer only injects velocity
 * (it stirs and advects the existing ink instead of painting new colour).
 *
 * ---------------------------------------------------------------------------
 * MIT License
 *
 * Copyright (c) 2017 Pavel Dobryakov
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
(function (global) {
  'use strict';

  function createFluidInk(canvas, options) {
    options = options || {};

    const config = {
      SIM_RESOLUTION: options.simResolution || 128,
      DYE_RESOLUTION: options.dyeResolution || 512,
      DENSITY_DISSIPATION: options.densityDissipation != null ? options.densityDissipation : 0.3, // upstream 1.0; ink lingers ~6s here but never saturates the screen
      VELOCITY_DISSIPATION: options.velocityDissipation != null ? options.velocityDissipation : 0.8,
      PRESSURE: 0.8,
      PRESSURE_ITERATIONS: options.pressureIterations || 20,
      CURL: options.curl != null ? options.curl : 12,
      SPLAT_RADIUS: 0.25,
      SPLAT_FORCE: options.splatForce || 2600,
      POINTER_RADIUS: 0.32
    };

    /* ---------------- context + formats (upstream getWebGLContext) ---------------- */
    const params = { alpha: true, premultipliedAlpha: true, depth: false, stencil: false, antialias: false, preserveDrawingBuffer: false, powerPreference: 'low-power' };
    let gl = canvas.getContext('webgl2', params);
    const isWebGL2 = !!gl;
    if (!isWebGL2) gl = canvas.getContext('webgl', params) || canvas.getContext('experimental-webgl', params);
    if (!gl) return null;

    let halfFloat, supportLinearFiltering;
    if (isWebGL2) {
      gl.getExtension('EXT_color_buffer_float');
      supportLinearFiltering = gl.getExtension('OES_texture_float_linear');
    } else {
      halfFloat = gl.getExtension('OES_texture_half_float');
      supportLinearFiltering = gl.getExtension('OES_texture_half_float_linear');
      if (!halfFloat) return null;
    }
    const halfFloatTexType = isWebGL2 ? gl.HALF_FLOAT : halfFloat.HALF_FLOAT_OES;

    function supportRenderTextureFormat(internalFormat, format, type) {
      const texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, 4, 4, 0, format, type, null);
      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.deleteFramebuffer(fbo);
      gl.deleteTexture(texture);
      return ok;
    }
    function getSupportedFormat(internalFormat, format, type) {
      if (!supportRenderTextureFormat(internalFormat, format, type)) {
        switch (internalFormat) {
          case gl.R16F: return getSupportedFormat(gl.RG16F, gl.RG, type);
          case gl.RG16F: return getSupportedFormat(gl.RGBA16F, gl.RGBA, type);
          default: return null;
        }
      }
      return { internalFormat, format };
    }
    let formatRGBA, formatRG, formatR;
    if (isWebGL2) {
      formatRGBA = getSupportedFormat(gl.RGBA16F, gl.RGBA, halfFloatTexType);
      formatRG = getSupportedFormat(gl.RG16F, gl.RG, halfFloatTexType);
      formatR = getSupportedFormat(gl.R16F, gl.RED, halfFloatTexType);
    } else {
      formatRGBA = getSupportedFormat(gl.RGBA, gl.RGBA, halfFloatTexType);
      formatRG = formatRGBA;
      formatR = formatRGBA;
    }
    if (!formatRGBA || !formatRG || !formatR) return null;
    if (!supportLinearFiltering) config.DYE_RESOLUTION = Math.min(config.DYE_RESOLUTION, 256);
    gl.clearColor(0, 0, 0, 0);

    /* ---------------- programs ---------------- */
    function compileShader(type, source, keywords) {
      if (keywords) source = keywords.map(k => '#define ' + k + '\n').join('') + source;
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        console.warn('[fluid-ink] shader:', gl.getShaderInfoLog(shader));
        return null;
      }
      return shader;
    }
    function createProgram(vs, fs) {
      if (!vs || !fs) return null;
      const program = gl.createProgram();
      gl.attachShader(program, vs);
      gl.attachShader(program, fs);
      gl.bindAttribLocation(program, 0, 'aPosition');
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        console.warn('[fluid-ink] link:', gl.getProgramInfoLog(program));
        return null;
      }
      return program;
    }
    function getUniforms(program) {
      const uniforms = {};
      const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
      for (let i = 0; i < count; i++) {
        const name = gl.getActiveUniform(program, i).name;
        uniforms[name] = gl.getUniformLocation(program, name);
      }
      return uniforms;
    }
    class Program {
      constructor(vs, fsSource, keywords) {
        this.program = createProgram(vs, compileShader(gl.FRAGMENT_SHADER, fsSource, keywords));
        this.uniforms = this.program ? getUniforms(this.program) : {};
      }
      bind() { gl.useProgram(this.program); }
    }

    const baseVertexShader = compileShader(gl.VERTEX_SHADER, `
      precision highp float;
      attribute vec2 aPosition;
      varying vec2 vUv;
      varying vec2 vL;
      varying vec2 vR;
      varying vec2 vT;
      varying vec2 vB;
      uniform vec2 texelSize;
      void main () {
        vUv = aPosition * 0.5 + 0.5;
        vL = vUv - vec2(texelSize.x, 0.0);
        vR = vUv + vec2(texelSize.x, 0.0);
        vT = vUv + vec2(0.0, texelSize.y);
        vB = vUv - vec2(0.0, texelSize.y);
        gl_Position = vec4(aPosition, 0.0, 1.0);
      }
    `);

    const clearShader = `
      precision mediump float;
      precision mediump sampler2D;
      varying highp vec2 vUv;
      uniform sampler2D uTexture;
      uniform float value;
      void main () { gl_FragColor = value * texture2D(uTexture, vUv); }
    `;

    // Upstream splat shader. Dye and velocity both use it; for dye "color.r" is the ink amount.
    const splatShader = `
      precision highp float;
      precision highp sampler2D;
      varying vec2 vUv;
      uniform sampler2D uTarget;
      uniform float aspectRatio;
      uniform vec3 color;
      uniform vec2 point;
      uniform float radius;
      void main () {
        vec2 p = vUv - point.xy;
        p.x *= aspectRatio;
        vec3 splat = exp(-dot(p, p) / radius) * color;
        vec3 base = texture2D(uTarget, vUv).xyz;
        gl_FragColor = vec4(base + splat, 1.0);
      }
    `;

    const advectionShader = `
      precision highp float;
      precision highp sampler2D;
      varying vec2 vUv;
      uniform sampler2D uVelocity;
      uniform sampler2D uSource;
      uniform vec2 texelSize;
      uniform vec2 dyeTexelSize;
      uniform float dt;
      uniform float dissipation;
      vec4 bilerp (sampler2D sam, vec2 uv, vec2 tsize) {
        vec2 st = uv / tsize - 0.5;
        vec2 iuv = floor(st);
        vec2 fuv = fract(st);
        vec4 a = texture2D(sam, (iuv + vec2(0.5, 0.5)) * tsize);
        vec4 b = texture2D(sam, (iuv + vec2(1.5, 0.5)) * tsize);
        vec4 c = texture2D(sam, (iuv + vec2(0.5, 1.5)) * tsize);
        vec4 d = texture2D(sam, (iuv + vec2(1.5, 1.5)) * tsize);
        return mix(mix(a, b, fuv.x), mix(c, d, fuv.x), fuv.y);
      }
      void main () {
      #ifdef MANUAL_FILTERING
        vec2 coord = vUv - dt * bilerp(uVelocity, vUv, texelSize).xy * texelSize;
        vec4 result = bilerp(uSource, coord, dyeTexelSize);
      #else
        vec2 coord = vUv - dt * texture2D(uVelocity, vUv).xy * texelSize;
        vec4 result = texture2D(uSource, coord);
      #endif
        float decay = 1.0 + dissipation * dt;
        gl_FragColor = result / decay;
      }
    `;

    const divergenceShader = `
      precision mediump float;
      precision mediump sampler2D;
      varying highp vec2 vUv;
      varying highp vec2 vL;
      varying highp vec2 vR;
      varying highp vec2 vT;
      varying highp vec2 vB;
      uniform sampler2D uVelocity;
      void main () {
        float L = texture2D(uVelocity, vL).x;
        float R = texture2D(uVelocity, vR).x;
        float T = texture2D(uVelocity, vT).y;
        float B = texture2D(uVelocity, vB).y;
        vec2 C = texture2D(uVelocity, vUv).xy;
        if (vL.x < 0.0) { L = -C.x; }
        if (vR.x > 1.0) { R = -C.x; }
        if (vT.y > 1.0) { T = -C.y; }
        if (vB.y < 0.0) { B = -C.y; }
        float div = 0.5 * (R - L + T - B);
        gl_FragColor = vec4(div, 0.0, 0.0, 1.0);
      }
    `;

    const curlShader = `
      precision mediump float;
      precision mediump sampler2D;
      varying highp vec2 vUv;
      varying highp vec2 vL;
      varying highp vec2 vR;
      varying highp vec2 vT;
      varying highp vec2 vB;
      uniform sampler2D uVelocity;
      void main () {
        float L = texture2D(uVelocity, vL).y;
        float R = texture2D(uVelocity, vR).y;
        float T = texture2D(uVelocity, vT).x;
        float B = texture2D(uVelocity, vB).x;
        float vorticity = R - L - T + B;
        gl_FragColor = vec4(0.5 * vorticity, 0.0, 0.0, 1.0);
      }
    `;

    const vorticityShader = `
      precision highp float;
      precision highp sampler2D;
      varying vec2 vUv;
      varying vec2 vL;
      varying vec2 vR;
      varying vec2 vT;
      varying vec2 vB;
      uniform sampler2D uVelocity;
      uniform sampler2D uCurl;
      uniform float curl;
      uniform float dt;
      void main () {
        float L = texture2D(uCurl, vL).x;
        float R = texture2D(uCurl, vR).x;
        float T = texture2D(uCurl, vT).x;
        float B = texture2D(uCurl, vB).x;
        float C = texture2D(uCurl, vUv).x;
        vec2 force = 0.5 * vec2(abs(T) - abs(B), abs(R) - abs(L));
        force /= length(force) + 0.0001;
        force *= curl * C;
        force.y *= -1.0;
        vec2 velocity = texture2D(uVelocity, vUv).xy;
        velocity += force * dt;
        velocity = min(max(velocity, -1000.0), 1000.0);
        gl_FragColor = vec4(velocity, 0.0, 1.0);
      }
    `;

    const pressureShader = `
      precision mediump float;
      precision mediump sampler2D;
      varying highp vec2 vUv;
      varying highp vec2 vL;
      varying highp vec2 vR;
      varying highp vec2 vT;
      varying highp vec2 vB;
      uniform sampler2D uPressure;
      uniform sampler2D uDivergence;
      void main () {
        float L = texture2D(uPressure, vL).x;
        float R = texture2D(uPressure, vR).x;
        float T = texture2D(uPressure, vT).x;
        float B = texture2D(uPressure, vB).x;
        float C = texture2D(uPressure, vUv).x;
        float divergence = texture2D(uDivergence, vUv).x;
        float pressure = (L + R + B + T - divergence) * 0.25;
        gl_FragColor = vec4(pressure, 0.0, 0.0, 1.0);
      }
    `;

    const gradientSubtractShader = `
      precision mediump float;
      precision mediump sampler2D;
      varying highp vec2 vUv;
      varying highp vec2 vL;
      varying highp vec2 vR;
      varying highp vec2 vT;
      varying highp vec2 vB;
      uniform sampler2D uPressure;
      uniform sampler2D uVelocity;
      void main () {
        float L = texture2D(uPressure, vL).x;
        float R = texture2D(uPressure, vR).x;
        float T = texture2D(uPressure, vT).x;
        float B = texture2D(uPressure, vB).x;
        vec2 velocity = texture2D(uVelocity, vUv).xy;
        velocity.xy -= vec2(R - L, T - B);
        gl_FragColor = vec4(velocity, 0.0, 1.0);
      }
    `;

    // New (not upstream): white ink on transparent dark water. Density is the dye's R channel.
    // Shading uses the same density-gradient normal idea as the upstream display shader.
    const displayShader = `
      precision highp float;
      precision highp sampler2D;
      varying vec2 vUv;
      uniform sampler2D uTexture;
      uniform vec2 texelSize;
      void main () {
        float d = texture2D(uTexture, vUv).r;
        float l = texture2D(uTexture, vUv - vec2(texelSize.x, 0.0)).r;
        float r = texture2D(uTexture, vUv + vec2(texelSize.x, 0.0)).r;
        float t = texture2D(uTexture, vUv + vec2(0.0, texelSize.y)).r;
        float b = texture2D(uTexture, vUv - vec2(0.0, texelSize.y)).r;
        vec3 n = normalize(vec3(r - l, t - b, length(texelSize) * 6.0));
        float rim = clamp(1.0 - n.z, 0.0, 1.0);
        float cover = 1.0 - exp(-d * 1.55);
        vec3 pigment = mix(vec3(0.70, 0.78, 0.86), vec3(0.97, 0.99, 1.0), clamp(d * 0.55, 0.0, 1.0));
        pigment += vec3(0.10, 0.14, 0.16) * rim;
        float a = clamp(cover * 0.92, 0.0, 0.94);
        gl_FragColor = vec4(pigment * a, a);
      }
    `;

    const clearProgram = new Program(baseVertexShader, clearShader);
    const splatProgram = new Program(baseVertexShader, splatShader);
    const advectionProgram = new Program(baseVertexShader, advectionShader, supportLinearFiltering ? null : ['MANUAL_FILTERING']);
    const divergenceProgram = new Program(baseVertexShader, divergenceShader);
    const curlProgram = new Program(baseVertexShader, curlShader);
    const vorticityProgram = new Program(baseVertexShader, vorticityShader);
    const pressureProgram = new Program(baseVertexShader, pressureShader);
    const gradienSubtractProgram = new Program(baseVertexShader, gradientSubtractShader);
    const displayProgram = new Program(baseVertexShader, displayShader);
    const programs = [clearProgram, splatProgram, advectionProgram, divergenceProgram, curlProgram, vorticityProgram, pressureProgram, gradienSubtractProgram, displayProgram];
    if (programs.some(p => !p.program)) return null;

    // Fullscreen quad (attribute 0), same as upstream blit.
    const quadVbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quadVbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, -1, 1, 1, 1, 1, -1]), gl.STATIC_DRAW);
    const quadIbo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, quadIbo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array([0, 1, 2, 0, 2, 3]), gl.STATIC_DRAW);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.enableVertexAttribArray(0);

    function blit(target) {
      if (target == null) {
        gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      } else {
        gl.viewport(0, 0, target.width, target.height);
        gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
      }
      gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
    }

    /* ---------------- framebuffers (upstream createFBO / createDoubleFBO) ---------------- */
    function createFBO(w, h, internalFormat, format, type, param) {
      gl.activeTexture(gl.TEXTURE0);
      const texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, param);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, param);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, w, h, 0, format, type, null);
      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      gl.viewport(0, 0, w, h);
      gl.clear(gl.COLOR_BUFFER_BIT);
      return {
        texture, fbo, width: w, height: h, texelSizeX: 1 / w, texelSizeY: 1 / h,
        attach(id) { gl.activeTexture(gl.TEXTURE0 + id); gl.bindTexture(gl.TEXTURE_2D, texture); return id; },
        dispose() { gl.deleteTexture(texture); gl.deleteFramebuffer(fbo); }
      };
    }
    function createDoubleFBO(w, h, internalFormat, format, type, param) {
      let fbo1 = createFBO(w, h, internalFormat, format, type, param);
      let fbo2 = createFBO(w, h, internalFormat, format, type, param);
      return {
        width: w, height: h, texelSizeX: fbo1.texelSizeX, texelSizeY: fbo1.texelSizeY,
        get read() { return fbo1; }, set read(v) { fbo1 = v; },
        get write() { return fbo2; }, set write(v) { fbo2 = v; },
        swap() { const t = fbo1; fbo1 = fbo2; fbo2 = t; },
        dispose() { fbo1.dispose(); fbo2.dispose(); }
      };
    }
    // Resize while keeping the existing contents (upstream resizeDoubleFBO uses a copy program;
    // here the old texture is resampled through the advection program with zero velocity - equivalent).
    function resizeDoubleFBO(target, w, h, internalFormat, format, type, param) {
      if (target.width === w && target.height === h) return target;
      const fresh = createDoubleFBO(w, h, internalFormat, format, type, param);
      clearProgram.bind();
      gl.uniform2f(clearProgram.uniforms.texelSize, fresh.texelSizeX, fresh.texelSizeY);
      gl.uniform1i(clearProgram.uniforms.uTexture, target.read.attach(0));
      gl.uniform1f(clearProgram.uniforms.value, 1.0);
      blit(fresh.read);
      target.dispose();
      return fresh;
    }

    let dye, velocity, divergence, curl, pressure;
    function getResolution(resolution) {
      let aspectRatio = gl.drawingBufferWidth / gl.drawingBufferHeight;
      if (aspectRatio < 1) aspectRatio = 1.0 / aspectRatio;
      const min = Math.round(resolution);
      const max = Math.round(resolution * aspectRatio);
      return gl.drawingBufferWidth > gl.drawingBufferHeight ? { width: max, height: min } : { width: min, height: max };
    }
    const filtering = supportLinearFiltering ? gl.LINEAR : gl.NEAREST;
    function initFramebuffers() {
      const simRes = getResolution(config.SIM_RESOLUTION);
      const dyeRes = getResolution(config.DYE_RESOLUTION);
      gl.disable(gl.BLEND);
      dye = dye ? resizeDoubleFBO(dye, dyeRes.width, dyeRes.height, formatRGBA.internalFormat, formatRGBA.format, halfFloatTexType, filtering)
                : createDoubleFBO(dyeRes.width, dyeRes.height, formatRGBA.internalFormat, formatRGBA.format, halfFloatTexType, filtering);
      velocity = velocity ? resizeDoubleFBO(velocity, simRes.width, simRes.height, formatRG.internalFormat, formatRG.format, halfFloatTexType, filtering)
                          : createDoubleFBO(simRes.width, simRes.height, formatRG.internalFormat, formatRG.format, halfFloatTexType, filtering);
      if (divergence) divergence.dispose();
      if (curl) curl.dispose();
      if (pressure) pressure.dispose();
      divergence = createFBO(simRes.width, simRes.height, formatR.internalFormat, formatR.format, halfFloatTexType, gl.NEAREST);
      curl = createFBO(simRes.width, simRes.height, formatR.internalFormat, formatR.format, halfFloatTexType, gl.NEAREST);
      pressure = createDoubleFBO(simRes.width, simRes.height, formatR.internalFormat, formatR.format, halfFloatTexType, gl.NEAREST);
    }

    /* ---------------- input scaling (upstream) ---------------- */
    function correctRadius(radius) {
      const aspectRatio = canvas.width / canvas.height;
      if (aspectRatio > 1) radius *= aspectRatio;
      return radius;
    }
    function correctDeltaX(delta) {
      const aspectRatio = canvas.width / canvas.height;
      if (aspectRatio < 1) delta *= aspectRatio;
      return delta;
    }
    function correctDeltaY(delta) {
      const aspectRatio = canvas.width / canvas.height;
      if (aspectRatio > 1) delta /= aspectRatio;
      return delta;
    }

    // Upstream splat(): velocity splat and dye splat. Here the dye amount is a white scalar.
    function splatVelocity(x, y, dx, dy, radius) {
      splatProgram.bind();
      gl.uniform2f(splatProgram.uniforms.texelSize, velocity.texelSizeX, velocity.texelSizeY);
      gl.uniform1i(splatProgram.uniforms.uTarget, velocity.read.attach(0));
      gl.uniform1f(splatProgram.uniforms.aspectRatio, canvas.width / canvas.height);
      gl.uniform2f(splatProgram.uniforms.point, x, y);
      gl.uniform3f(splatProgram.uniforms.color, dx, dy, 0.0);
      gl.uniform1f(splatProgram.uniforms.radius, correctRadius(radius / 100.0));
      blit(velocity.write);
      velocity.swap();
    }
    function splatDye(x, y, amount, radius) {
      splatProgram.bind();
      gl.uniform2f(splatProgram.uniforms.texelSize, dye.texelSizeX, dye.texelSizeY);
      gl.uniform1i(splatProgram.uniforms.uTarget, dye.read.attach(0));
      gl.uniform1f(splatProgram.uniforms.aspectRatio, canvas.width / canvas.height);
      gl.uniform2f(splatProgram.uniforms.point, x, y);
      gl.uniform3f(splatProgram.uniforms.color, amount, amount, amount);
      gl.uniform1f(splatProgram.uniforms.radius, correctRadius(radius / 100.0));
      blit(dye.write);
      dye.swap();
    }
    function splat(x, y, dx, dy, amount, radius) {
      splatVelocity(x, y, dx, dy, radius);
      if (amount > 0) splatDye(x, y, amount, radius);
    }

    /* ---------------- step (upstream step(), same order) ---------------- */
    function step(dt) {
      gl.disable(gl.BLEND);

      curlProgram.bind();
      gl.uniform2f(curlProgram.uniforms.texelSize, velocity.texelSizeX, velocity.texelSizeY);
      gl.uniform1i(curlProgram.uniforms.uVelocity, velocity.read.attach(0));
      blit(curl);

      vorticityProgram.bind();
      gl.uniform2f(vorticityProgram.uniforms.texelSize, velocity.texelSizeX, velocity.texelSizeY);
      gl.uniform1i(vorticityProgram.uniforms.uVelocity, velocity.read.attach(0));
      gl.uniform1i(vorticityProgram.uniforms.uCurl, curl.attach(1));
      gl.uniform1f(vorticityProgram.uniforms.curl, config.CURL);
      gl.uniform1f(vorticityProgram.uniforms.dt, dt);
      blit(velocity.write);
      velocity.swap();

      divergenceProgram.bind();
      gl.uniform2f(divergenceProgram.uniforms.texelSize, velocity.texelSizeX, velocity.texelSizeY);
      gl.uniform1i(divergenceProgram.uniforms.uVelocity, velocity.read.attach(0));
      blit(divergence);

      clearProgram.bind();
      gl.uniform2f(clearProgram.uniforms.texelSize, velocity.texelSizeX, velocity.texelSizeY);
      gl.uniform1i(clearProgram.uniforms.uTexture, pressure.read.attach(0));
      gl.uniform1f(clearProgram.uniforms.value, config.PRESSURE);
      blit(pressure.write);
      pressure.swap();

      pressureProgram.bind();
      gl.uniform2f(pressureProgram.uniforms.texelSize, velocity.texelSizeX, velocity.texelSizeY);
      gl.uniform1i(pressureProgram.uniforms.uDivergence, divergence.attach(0));
      for (let i = 0; i < config.PRESSURE_ITERATIONS; i++) {
        gl.uniform1i(pressureProgram.uniforms.uPressure, pressure.read.attach(1));
        blit(pressure.write);
        pressure.swap();
      }

      gradienSubtractProgram.bind();
      gl.uniform2f(gradienSubtractProgram.uniforms.texelSize, velocity.texelSizeX, velocity.texelSizeY);
      gl.uniform1i(gradienSubtractProgram.uniforms.uPressure, pressure.read.attach(0));
      gl.uniform1i(gradienSubtractProgram.uniforms.uVelocity, velocity.read.attach(1));
      blit(velocity.write);
      velocity.swap();

      advectionProgram.bind();
      gl.uniform2f(advectionProgram.uniforms.texelSize, velocity.texelSizeX, velocity.texelSizeY);
      if (!supportLinearFiltering) gl.uniform2f(advectionProgram.uniforms.dyeTexelSize, velocity.texelSizeX, velocity.texelSizeY);
      const velocityId = velocity.read.attach(0);
      gl.uniform1i(advectionProgram.uniforms.uVelocity, velocityId);
      gl.uniform1i(advectionProgram.uniforms.uSource, velocityId);
      gl.uniform1f(advectionProgram.uniforms.dt, dt);
      gl.uniform1f(advectionProgram.uniforms.dissipation, config.VELOCITY_DISSIPATION);
      blit(velocity.write);
      velocity.swap();

      if (!supportLinearFiltering) gl.uniform2f(advectionProgram.uniforms.dyeTexelSize, dye.texelSizeX, dye.texelSizeY);
      gl.uniform1i(advectionProgram.uniforms.uVelocity, velocity.read.attach(0));
      gl.uniform1i(advectionProgram.uniforms.uSource, dye.read.attach(1));
      gl.uniform1f(advectionProgram.uniforms.dissipation, config.DENSITY_DISSIPATION);
      blit(dye.write);
      dye.swap();
    }

    function drawDisplay() {
      gl.disable(gl.BLEND);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      displayProgram.bind();
      gl.uniform2f(displayProgram.uniforms.texelSize, 1.0 / gl.drawingBufferWidth, 1.0 / gl.drawingBufferHeight);
      gl.uniform1i(displayProgram.uniforms.uTexture, dye.read.attach(0));
      blit(null);
    }

    /* ---------------- page-facing controller ---------------- */
    const pointer = { x: 0.5, y: 0.5, px: 0.5, py: 0.5, has: false, moved: false, dx: 0, dy: 0 };
    let emitters = [];
    let timeSec = 0;
    let lastTime = 0;
    let emitClock = 0;
    let nextEmit = 2.5;
    let destroyed = false;
    let framesRun = 0;   // diagnostics only: how many solver frames have actually been simulated

    function resizeCanvas(pixelRatioCap) {
      const dpr = Math.min(window.devicePixelRatio || 1, pixelRatioCap || 1.25);
      const width = Math.max(2, Math.floor(canvas.clientWidth * dpr * 0.75));
      const height = Math.max(2, Math.floor(canvas.clientHeight * dpr * 0.75));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
        return true;
      }
      return false;
    }

    // Gentle automatic ink: a few white jets that rise/drift from random places so there are always plumes.
    function autoEmit(dt) {
      emitClock += dt;
      if (emitClock < nextEmit) return;
      emitClock = 0;
      nextEmit = 2.5 + Math.random() * 1.5;
      const fromTop = Math.random() < 0.7;
      const x = 0.08 + Math.random() * 0.84;
      const y = fromTop ? 0.78 + Math.random() * 0.2 : 0.05 + Math.random() * 0.9;
      const ang = fromTop ? -Math.PI / 2 + (Math.random() - 0.5) * 1.2 : Math.random() * Math.PI * 2;
      const force = 45 + Math.random() * 65;
      // Sparse, slow droplets: leave breathing room between individual plumes.
      splat(x, y, Math.cos(ang) * force, Math.sin(ang) * force, 0.8 + Math.random() * 0.35, 1.1 + Math.random() * 0.7);
    }

    function applyPointer() {
      if (!pointer.moved) return;
      pointer.moved = false;
      // Velocity only: the pointer stirs whatever ink is already there, it never paints new colour.
      splatVelocity(pointer.x, pointer.y, pointer.dx * config.SPLAT_FORCE, pointer.dy * config.SPLAT_FORCE, config.POINTER_RADIUS);
    }

    function setPointer(nx, ny) {
      // nx, ny in 0..1 with origin at bottom-left (WebGL space)
      if (!pointer.has) { pointer.x = nx; pointer.y = ny; pointer.has = true; return; }
      pointer.px = pointer.x; pointer.py = pointer.y;
      pointer.x = nx; pointer.y = ny;
      pointer.dx = correctDeltaX(pointer.x - pointer.px);
      pointer.dy = correctDeltaY(pointer.y - pointer.py);
      pointer.moved = pointer.moved || Math.abs(pointer.dx) > 0 || Math.abs(pointer.dy) > 0;
    }
    function leavePointer() { pointer.has = false; pointer.moved = false; }

    resizeCanvas();
    initFramebuffers();

    // Seed: a handful of white plumes so the first frames are not empty.
    function seed(count) {
      for (let i = 0; i < count; i++) {
        const x = 0.1 + Math.random() * 0.8, y = 0.2 + Math.random() * 0.75;
        const ang = Math.random() * Math.PI * 2;
        const force = 50 + Math.random() * 70;
        splat(x, y, Math.cos(ang) * force, Math.sin(ang) * force, 0.75 + Math.random() * 0.3, 1.1 + Math.random() * 0.5);
      }
    }
    seed(2);

    // Advance the simulation by `seconds` of simulated time using fixed small steps.
    function advance(seconds, withEmit) {
      let remaining = seconds;
      while (remaining > 1e-6) {
        const dt = Math.min(remaining, 1 / 60);
        if (withEmit) autoEmit(dt);
        applyPointer();
        step(dt);
        remaining -= dt;
      }
    }

    return {
      supported: true,
      config,
      // frameSeconds: real elapsed seconds since last call (clamped by caller); renders one frame.
      frame(nowMs) {
        if (destroyed) return;
        if (resizeCanvas()) initFramebuffers();
        const dt = lastTime ? Math.min((nowMs - lastTime) / 1000, 1 / 30) : 1 / 60;
        lastTime = nowMs;
        framesRun++;
        timeSec += dt;
        autoEmit(dt);
        applyPointer();
        // Upstream clamps dt to 1/60. If the page runs slower (e.g. 30fps) take two sub-steps
        // so the ink still advances at real-time speed instead of in slow motion.
        const sub = dt > 1 / 60 + 1e-4 ? 2 : 1;
        for (let i = 0; i < sub; i++) step(dt / sub);
        drawDisplay();
      },
      // Resume after a pause without a large time jump.
      resetClock() { lastTime = 0; },
      // Pre-simulate so reduced-motion / first paint show developed plumes without animating.
      warm(seconds) { advance(seconds, true); drawDisplay(); },
      resize() { if (resizeCanvas()) initFramebuffers(); },
      setPointer,
      leavePointer,
      stir(nx, ny, dx, dy, strength) { splatVelocity(nx, ny, dx * strength, dy * strength, config.POINTER_RADIUS * 1.4); },
      inject(nx, ny, amount) { splat(nx, ny, 0, 0, amount, 0.18); },
      // Diagnostics for tests: re-render the display pass and read the whole drawing buffer back
      // (call right after frame(), before the browser presents). Returns coverage statistics.
      stats(grid) {
        grid = grid || 8;
        drawDisplay();
        const W = gl.drawingBufferWidth, H = gl.drawingBufferHeight;
        const buf = new Uint8Array(W * H * 4);
        gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, buf);
        let sum = 0, max = 0, covered = 0;
        const cells = new Float32Array(grid * grid);
        for (let y = 0; y < H; y++) {
          for (let x = 0; x < W; x++) {
            const a = buf[(y * W + x) * 4 + 3] / 255;
            sum += a; if (a > max) max = a; if (a > 0.08) covered++;
            cells[Math.min(grid - 1, Math.floor(y / H * grid)) * grid + Math.min(grid - 1, Math.floor(x / W * grid))] += a / (W * H / (grid * grid));
          }
        }
        return { meanAlpha: sum / (W * H), maxAlpha: max, coverage: covered / (W * H), cells: Array.from(cells) };
      },
      get framesRun() { return framesRun; },
      onContextLost(handler) { canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); destroyed = true; handler && handler(); }); },
      destroy() { destroyed = true; }
    };
  }

  global.FluidInk = { create: createFluidInk };
})(window);
