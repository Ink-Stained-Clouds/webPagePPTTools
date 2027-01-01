#!/usr/bin/env node
/* ============================================================
   SlideKit CLI · 面向 AI 与脚本的无界面构建工具（零依赖，Node ≥ 16）

   用法：
     node cli/slidekit.js build   <config.json> [-o out.html] [--fluid] [--strip-notes] [--stdout]
     node cli/slidekit.js validate <config.json | ->          # stdin 用 -
     node cli/slidekit.js schema                                            # 版式与字段参考
     node cli/slidekit.js init    [out.json]                                # 生成起始配置

   AI 提示：先 `schema` 拿到字段参考 → 生成 config JSON → `validate` 校验
   → `build` 产出可直接分享的单文件 HTML。
   退出码：0 成功；1 配置错误/校验失败；2 用法错误。
   ============================================================ */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const VERSION = '1.1.0';

const LAYOUTS = {
  cover: '封面：{cn,en,ghost,tagline,meta:[..]}',
  section: '章节过渡：{title|grad, subtitle}',
  cards: '多卡片要点：{cols:2..4, items:[{ico,title,text}]}',
  split: '正反对比：{pro:{tag,text}, con:{tag,text}}',
  angles: '三栏观点：{items:[{title,claim,line,for}]}',
  steps: '流程步骤：{items:[{no,text}]}',
  quote: '引文段落：{paragraphs:[{text}]}',
  gallery: '图片/视频：{items:[{src,cap,type,poster}]}',
  table: '数据表：{columns:[..], rows:[[..],..]}',
  thankyou: '谢幕：{cn,en,tagline}',
  canvas: '自由画布：{title,fill,objects:[{type:"text"|"image"|"rect"|"ellipse"|"shape"|"scene3d",x,y,w,h,...}]}；坐标为百分比，数组顺序从底到顶；layerName 为可选的编辑器图层名称。text: text/fontSize/fontFamily/lineHeight/letterSpacing（-8 至 40 设计像素）/color/fill（CSS 色值）/padding（0–80 设计像素）/borderStyle（solid|dashed|dotted）/borderWidth（1–32 设计像素）/borderColor（CSS 色值）/cornerRadius（0–80 设计像素）/boxShadow（soft|strong）/align/verticalAlign（top|middle|bottom）/bold/italic/underline/strikethrough/listStyle（bullet|number）/paragraphs（按行的段落格式：[{align,lineHeight,spaceBefore,indent}]）/autofit（true 时文字过多自动缩小）/columns（2–4 分栏）/columnGap/textEffects（{shadow:{x,y,blur,color,alpha},glow:{size,color,alpha},outline:{width,color},reflection:true}）/runs（段内混排：[{text,bold,italic,underline,strikethrough,color,fontSize,fontFamily,link}]，拼接等于 text）；image: src/alt/fit（contain|cover|fill）/focus（cover 时保留的部分：center|top|bottom|left|right）/cornerRadius/strokeStyle/strokeWidth/strokeColor；shape: preset（triangle|diamond|arrow|star|hexagon|parallelogram|trapezoid|pentagon|octagon|rightTriangle|chevron|homePlate|leftArrow|upArrow|downArrow|plus|star6），其余同 rect/ellipse；rect/ellipse: fill（CSS 色值或 none）/strokeStyle（solid|dashed|dotted）/strokeWidth（1–40 设计像素）/strokeColor/cornerRadius（仅 rect，0–80）/boxShadow（soft|strong）；line: direction（h|v|down|up）/lineShape（elbow）/arrowStart/arrowEnd/strokeStyle/strokeWidth/strokeColor/fromId/toId（连接到带 id 的对象，随对象移动）；table: rows（二维数组，首行为表头）/header（false 取消表头）/fontSize/colWidths、rowHeights（相对比例数组）/cells（{"行,列": {fill,color,align,valign,bold,rowspan,colspan,border:all|none|top right bottom left 组合,borderColor}}，行列从 0 开始，合并单元格用 rowspan/colspan）；chart: chartType（bar|stackedBar|line|area|scatter|bubble|radar|pie|doughnut；系列最多 10 个；饼图多个系列画成同心环，超过 5 项合并为「其他」；bubble 的系列可带 sizes）/xTitle/yTitle（坐标轴标题）/dataLabels（true 显示数值，饼图 false 不显示）/labels/series:[{name,values}]（≤5）/title；diagram: layout（process|hierarchy|cycle|pyramid|funnel|timeline|matrix|radial|venn；radial 首行为中心，venn 最多 6 项）/text（每行一项，hierarchy 用两空格缩进）/fill；media: kind（video|audio）/src/loop/controls；image 另有 crop:{l,t,r,b}（各边裁掉的百分比）/brightness/contrast（0–200）/filter（grayscale|sepia|blur|saturate）；rect/ellipse/shape/text 可设 gradient:{from,to,angle,type:"radial",stops:[{pos,color}]}；image 可设 mask:"ellipse"；任意对象 link: next|prev|first|last|slide:N|URL（放映时点击执行）',
  custom: '自定义 HTML：{html:"<div>..</div>"}',
};

const TRANSITIONS = ['fade', 'rise', 'slideLeft', 'slideRight', 'zoom', 'flip', 'wipe', 'none'];
const SHAPE_PRESETS = ['triangle', 'diamond', 'arrow', 'star', 'hexagon', 'parallelogram', 'trapezoid', 'pentagon', 'octagon', 'rightTriangle', 'chevron', 'homePlate', 'leftArrow', 'upArrow', 'downArrow', 'plus', 'star6'];
const ANIMS = ['up', 'fade', 'left', 'right', 'zoom', 'appear', 'fromTop', 'wipeIn', 'pulse', 'spin', 'shake', 'fadeOut', 'flyOut', 'zoomOut', 'wipeOut', 'path', 'none'];

/* ---------------- 工具 ---------------- */
function read(p) { return fs.readFileSync(p, 'utf8'); }

function readConfig(input) {
  if (!input || input === '-') return fs.readFileSync(0, 'utf8'); // stdin
  return read(path.resolve(input));
}

const { build, readHTML, bundle } = require('../editor/portable');
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', svg: 'image/svg+xml',
  mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', m4v: 'video/mp4', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg',
  glb: 'model/gltf-binary', gltf: 'model/gltf+json' };
const mimeOf = file => MIME[path.extname(file).slice(1).toLowerCase()] || 'application/octet-stream';
const parseProject = raw => /^\s*</.test(raw) ? readHTML(raw) : JSON.parse(raw.replace(/^﻿/, ''));

function projectAssets() {
  const asset = name => read(path.join(ROOT, name)).replace(/\r\n/g, '\n');
  const editorBody = asset('editor/editor.html').split('<body class="ed-body">')[1].split('<!-- portable scripts -->')[0];
  return {
    css: asset('css/slidekit.css'), core: asset('js/slidekit.js'),
    editorCss: asset('editor/editor.css'), editorBody,
    canvas: asset('editor/media-store.js') + '\n' + asset('editor/pptx.js') + '\n' + asset('editor/pdf.js') + '\n' + asset('editor/scene-editor.js') + '\n' + asset('editor/grid-editor.js') + '\n' + asset('editor/text-editor.js') + '\n' + asset('editor/object-panel.js') + '\n' + asset('editor/canvas.js'), editor: asset('editor/find-replace.js') + '\n' + asset('editor/slide-sorter.js') + '\n' + asset('editor/editor.js'),
    ink: asset('js/vendor/fluid-ink.js'), fluid: asset('js/slidekit-background.js'), annotate: asset('js/slidekit-ink.js'), show: asset('js/slidekit-show.js'),
    three: asset('js/vendor/three-0.160.1.min.js') + '\n/*\n' + asset('js/vendor/THREE-LICENSE') + '\n*/\n' + asset('js/vendor/three-gltf-loader-0.160.1.js'),
    scene: asset('js/slidekit-3d.js'),
    cryptoLite: asset('editor/crypto-lite.js'),
  };
}
/* The parts only needed to edit (editor code, its CSS and markup, and three.js when there is no
   3D on the pages) are stored gzip-compressed as base64 in exported files and unpacked with the
   browser's DecompressionStream when someone clicks 编辑工程. Cuts a typical export by more than half. */
const EDIT_ONLY = ['editorCss', 'editorBody', 'canvas', 'editor', 'three', 'scene', 'cryptoLite'];
function packedAssets(assets = projectAssets()) {
  const zlib = require('zlib');
  const raw = JSON.stringify(Object.fromEntries(EDIT_ONLY.map(k => [k, assets[k]])));
  return { ...assets, packed: zlib.gzipSync(Buffer.from(raw), { level: 9 }).toString('base64'), packedKeys: EDIT_ONLY };
}

function buildStandaloneHTML(config, opts) {
  return build(opts?.fluid ? { ...config, background: 'fluid' } : config, packedAssets(), { stripNotes: opts?.stripNotes });
}

/* ---------------- 校验 ---------------- */
function validateConfig(config) {
  const issues = [];
  const err = (at, msg) => issues.push({ level: 'error', at, msg });
  const warn = (at, msg) => issues.push({ level: 'warn', at, msg });

  if (!config || typeof config !== 'object') { err('$', '配置不是对象'); return issues; }
  if (!Array.isArray(config.slides) || config.slides.length === 0) { err('slides', '缺少非空 slides 数组'); return issues; }
  if (config.theme && config.theme !== 'dark' && config.theme !== 'light') warn('theme', `未知主题 "${config.theme}"（dark/light）`);
  if (config.transition && !TRANSITIONS.includes(config.transition)) warn('transition', `未知切换动画 "${config.transition}"（${TRANSITIONS.join('/')}）`);

  function validateEntrance(item, at) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) { err(at, '不是对象'); return false; }
    if (item.anim != null && !ANIMS.includes(item.anim)) warn(`${at}.anim`, '未知入场动画');
    if (item.trigger != null && !['click', 'with', 'after'].includes(item.trigger)) err(`${at}.trigger`, '应为 click、with 或 after');
    for (const key of ['durationMs', 'delayMs']) {
      if (item[key] != null && (!Number.isFinite(item[key]) || item[key] < 0 || item[key] > 60000)) err(`${at}.${key}`, '应为 0–60000 之间的毫秒数');
    }
    for (const key of ['pathX', 'pathY']) {
      if (item[key] != null && (!Number.isFinite(item[key]) || Math.abs(item[key]) > 2000)) err(`${at}.${key}`, '应为 -2000–2000 之间的像素值');
    }
    if (item.pathControls != null && (!Array.isArray(item.pathControls) || item.pathControls.length !== 4 ||
      !item.pathControls.every(value => Number.isFinite(value) && Math.abs(value) <= 2000))) {
      err(`${at}.pathControls`, '应为四个 -2000–2000 的像素坐标：[x1,y1,x2,y2]');
    }
    return true;
  }
  const validAutoDelay = value => Number.isFinite(value) && value >= 100 && value <= 600000;
  if (config.fonts != null && (!Array.isArray(config.fonts) || config.fonts.some(f => !f || typeof f.name !== 'string' || typeof f.data !== 'string' || !/^data:/.test(f.data)))) err('fonts', '应为 [{name, data: 字体文件的 data URL}]');
  if (config.lockedNotes != null && (typeof config.lockedNotes !== 'object' || ['salt', 'iv', 'data'].some(k => typeof config.lockedNotes[k] !== 'string'))) err('lockedNotes', '加密备注数据已损坏');
  if (config.aspect != null && !(['16:9', '16:10', '4:3', 'a4', '1:1', '9:16'].includes(config.aspect) || /^\d+(\.\d+)?:\d+(\.\d+)?$/.test(config.aspect)
    || (Array.isArray(config.aspect) && config.aspect.length === 2 && config.aspect.every(n => Number.isFinite(n) && n > 0)))) {
    err('aspect', '应为 16:9、16:10、4:3、a4、1:1、9:16、"宽:高" 或 [宽, 高]');
  }
  if (config.footer != null) {
    const f = config.footer;
    if (typeof f !== 'object' || Array.isArray(f)) err('footer', '应为对象');
    else {
      for (const key of ['header', 'footer']) if (f[key] != null && typeof f[key] !== 'string') err(`footer.${key}`, '应为字符串');
      for (const key of ['pageNumber', 'showSection', 'skipFirst']) if (f[key] != null && typeof f[key] !== 'boolean') err(`footer.${key}`, '应为布尔值');
      if (f.date != null && typeof f.date !== 'boolean' && typeof f.date !== 'string') err('footer.date', '应为布尔值或字符串');
      if (f.numberFormat != null && !['total', 'plain', 'pad', 'cn', 'en'].includes(f.numberFormat)) err('footer.numberFormat', '应为 total、plain、pad、cn 或 en');
      if (f.numberPosition != null && !['br', 'bc', 'bl', 'tr', 'tl'].includes(f.numberPosition)) err('footer.numberPosition', '应为 br、bc、bl、tr 或 tl');
      if (f.numberStyle != null && !['plain', 'badge'].includes(f.numberStyle)) err('footer.numberStyle', '应为 plain 或 badge');
      if (f.numberSize != null && (!Number.isFinite(f.numberSize) || f.numberSize < 8 || f.numberSize > 60)) err('footer.numberSize', '应为 8–60 之间的数值');
    }
  }
  if (config.guides != null && (typeof config.guides !== 'object' || ['x', 'y'].some(a => config.guides[a] != null && (!Array.isArray(config.guides[a]) || config.guides[a].some(v => !Number.isFinite(v)))))) {
    err('guides', '应为 {x:[百分比], y:[百分比]}（仅编辑器使用）');
  }
  if (config.autoplay != null && config.autoplay !== false) {
    const auto = config.autoplay;
    if (typeof auto !== 'object' || Array.isArray(auto)) err('autoplay', '应为设置对象或 false');
    else {
      for (const key of ['slideDelayMs', 'stepDelayMs']) {
        if (auto[key] != null && !validAutoDelay(auto[key])) err(`autoplay.${key}`, '应为 100–600000 之间的毫秒数');
      }
      if (auto.loop != null && typeof auto.loop !== 'boolean') err('autoplay.loop', '应为布尔值');
    }
  }
  const masterIds = new Set();
  function validateObjects(objects, at, inherited = false) {
    if (!Array.isArray(objects)) { err(at, '应为对象数组（可为空）'); return; }
    objects.forEach((obj, index) => {
      const loc = `${at}[${index}]`;
      const TYPES = ['text', 'image', 'rect', 'ellipse', 'shape', 'scene3d', 'line', 'table', 'chart', 'diagram', 'media', 'ink'];
      if (!obj || !TYPES.includes(obj.type)) { err(loc, `对象类型应为 ${TYPES.join('、')}`); return; }
      if (obj.id != null && (typeof obj.id !== 'string' || !obj.id.trim())) err(`${loc}.id`, '对象 ID 应为非空字符串');
      if (obj.link != null && !(typeof obj.link === 'string' && (/^(next|prev|first|last)$/.test(obj.link) || /^scene(@[\w-]{1,40})?:(play|pause|toggle|reset|next|prev|chapter:\d{1,3})$/.test(obj.link) || /^slide:\d{1,4}$/.test(obj.link) || /^(https?:\/\/|mailto:)\S+$/i.test(obj.link)))) {
        err(`${loc}.link`, '应为 next、prev、first、last、slide:N 或 http(s)/mailto 地址');
      }
      if (obj.sceneChapters != null && (!Array.isArray(obj.sceneChapters) || !obj.sceneChapters.every(n => Number.isInteger(n) && n >= 1))) err(`${loc}.sceneChapters`, '应为章节序号数组（从 1 开始）');
      if (obj.sceneMode != null && !['hide', 'dim'].includes(obj.sceneMode)) err(`${loc}.sceneMode`, '应为 hide 或 dim');
      for (const key of ['sceneText', 'sceneTarget', 'toggleLabels']) if (obj[key] != null && typeof obj[key] !== 'string') err(`${loc}.${key}`, '应为字符串');
      if (obj.type === 'scene3d' && obj.chapters != null && (!Array.isArray(obj.chapters) || obj.chapters.some(ch => !ch || !Number.isFinite(ch.t)))) err(`${loc}.chapters`, '应为 [{t(秒), name}]');
      if (obj.type === 'ink' && (!Array.isArray(obj.strokes) || obj.strokes.some(s => !s || !Array.isArray(s.points) || s.points.some(p => !Array.isArray(p) || !Number.isFinite(p[0]) || !Number.isFinite(p[1]))))) {
        err(`${loc}.strokes`, '应为 [{points:[[x%,y%],…], color, width}]');
      }
      if (obj.type === 'line') {
        if (obj.direction != null && !['h', 'v', 'down', 'up'].includes(obj.direction)) err(`${loc}.direction`, '应为 h、v、down 或 up');
        if (obj.lineShape != null && obj.lineShape !== 'elbow') err(`${loc}.lineShape`, '应为 elbow 或省略');
        for (const key of ['arrowStart', 'arrowEnd']) if (obj[key] != null && typeof obj[key] !== 'boolean') err(`${loc}.${key}`, '应为布尔值');
        for (const key of ['fromId', 'toId']) if (obj[key] != null && typeof obj[key] !== 'string') err(`${loc}.${key}`, '应为对象 ID 字符串');
        for (const key of ['start', 'end']) if (obj[key] != null && !(Array.isArray(obj[key]) && obj[key].length === 2 && obj[key].every(Number.isFinite))) err(`${loc}.${key}`, '应为 [x%, y%]');
      }
      if (obj.gradient != null) {
        const g = obj.gradient;
        if (!g || typeof g.from !== 'string' || typeof g.to !== 'string' || (g.angle != null && !Number.isFinite(g.angle))) err(`${loc}.gradient`, '应为 {from, to, angle}（CSS 颜色与角度）');
      }
      if (obj.type === 'image') {
        for (const key of ['brightness', 'contrast']) if (obj[key] != null && (!Number.isFinite(obj[key]) || obj[key] < 0 || obj[key] > 200)) err(`${loc}.${key}`, '应为 0–200 之间的百分比');
        if (obj.mask != null && obj.mask !== 'ellipse') err(`${loc}.mask`, '应为 ellipse 或省略');
        if (obj.filter != null && !['grayscale', 'sepia', 'blur', 'saturate'].includes(obj.filter)) err(`${loc}.filter`, '应为 grayscale、sepia、blur 或 saturate');
        if (obj.crop != null && (typeof obj.crop !== 'object' || ['l', 't', 'r', 'b'].some(k => obj.crop[k] != null && (!Number.isFinite(obj.crop[k]) || obj.crop[k] < 0 || obj.crop[k] > 95)))) err(`${loc}.crop`, '应为 {l,t,r,b}，每项 0–95 的百分比');
      }
      if (obj.type === 'table' && obj.cells != null && (typeof obj.cells !== 'object' || Object.entries(obj.cells).some(([k, f]) => !/^\d+,\d+$/.test(k) || !f || typeof f !== 'object'))) err(`${loc}.cells`, '应为 {"行,列": {fill,color,align,valign,bold,rowspan,colspan}}');
      for (const key of ['colWidths', 'rowHeights']) if (obj.type === 'table' && obj[key] != null && (!Array.isArray(obj[key]) || obj[key].some(v => !(Number.isFinite(v) && v > 0)))) err(`${loc}.${key}`, '应为正数数组（相对比例）');
      if (obj.type === 'table' && obj.rows != null && (!Array.isArray(obj.rows) || obj.rows.some(r => !Array.isArray(r)))) err(`${loc}.rows`, '应为二维数组');
      if (obj.type === 'chart') {
        if (obj.chartType != null && !['bar', 'stackedBar', 'line', 'area', 'scatter', 'bubble', 'radar', 'pie', 'doughnut'].includes(obj.chartType)) err(`${loc}.chartType`, '应为 bar、stackedBar、line、area、scatter、bubble、radar、pie 或 doughnut');
        if (obj.labels != null && !Array.isArray(obj.labels)) err(`${loc}.labels`, '应为数组');
        if (obj.series != null && (!Array.isArray(obj.series) || obj.series.some(s => !s || !Array.isArray(s.values)))) err(`${loc}.series`, '应为 [{name, values:[数值]}] 数组');
        else if (obj.series?.length > 10) warn(`${loc}.series`, '最多显示 10 个系列');
      }
      if (obj.type === 'diagram' && obj.nodeOffsets != null && (!Array.isArray(obj.nodeOffsets) || obj.nodeOffsets.some(v => v != null && !(Array.isArray(v) && v.length === 2 && v.every(Number.isFinite))))) err(`${loc}.nodeOffsets`, '应为 [[横向%, 纵向%] 或 null, …]');
      if (obj.type === 'diagram' && obj.nodeColors != null && (!Array.isArray(obj.nodeColors) || obj.nodeColors.some(v => v != null && typeof v !== 'string'))) err(`${loc}.nodeColors`, '应为颜色字符串数组');
      if (obj.type === 'diagram' && obj.layout != null && !['process', 'hierarchy', 'cycle', 'pyramid', 'funnel', 'timeline', 'matrix', 'radial', 'venn'].includes(obj.layout)) err(`${loc}.layout`, '应为 process、hierarchy、cycle、pyramid、funnel、timeline、matrix、radial 或 venn');
      if (obj.type === 'media') {
        if (obj.kind != null && !['video', 'audio'].includes(obj.kind)) err(`${loc}.kind`, '应为 video 或 audio');
        if (typeof obj.src !== 'string' || !obj.src.trim()) warn(`${loc}.src`, '未填写媒体地址');
      }
      if (obj.type === 'shape' && obj.preset === 'custom') { if (typeof obj.path !== 'string' || !/^[MmLlHhVvCcSsQqTtAaZz0-9.,\s+-eE]+$/.test(obj.path)) err(`${loc}.path`, '自定义形状需要 SVG 路径（100×100 坐标）'); }
      else if (obj.type === 'shape' && !SHAPE_PRESETS.includes(obj.preset)) err(`${loc}.preset`, `应为 ${SHAPE_PRESETS.join('、')}`);
      for (const [key, min, max] of [['x', 0, 99], ['y', 0, 99], ['w', 1, 100], ['h', 1, 100], ['fontSize', 8, 180], ['rotation', -360, 360]]) {
        if (obj[key] != null && (!Number.isFinite(obj[key]) || obj[key] < min || obj[key] > max)) err(`${loc}.${key}`, `应为 ${min}–${max} 之间的数值`);
      }
      if ((obj.x ?? 10) + (obj.w ?? 30) > 100 || (obj.y ?? 10) + (obj.h ?? 20) > 100) warn(loc, '对象超出画布，将移回画布内');
      if (obj.type === 'image' && (typeof obj.src !== 'string' || !obj.src.trim())) warn(`${loc}.src`, '未填写图片地址');
      if (obj.group != null && (typeof obj.group !== 'string' || !obj.group.trim())) err(`${loc}.group`, '分组 ID 应为非空字符串');
      if (obj.type === 'scene3d') {
        const KINDS = ['box', 'sphere', 'cone', 'cylinder', 'torus', 'torusKnot', 'plane', 'capsule', 'icosahedron', 'ring', 'molecule', 'tube', 'dashed', 'helix', 'dna', 'trace', 'text', 'gltf'];
        if (obj.shape != null && !['box', 'sphere', 'cone', 'torus'].includes(obj.shape)) err(`${loc}.shape`, '未知 3D 模型形状');
        for (const [key, min, max] of [['rx', -360, 360], ['ry', -360, 360]]) {
          if (obj[key] != null && (!Number.isFinite(obj[key]) || obj[key] < min || obj[key] > max)) err(`${loc}.${key}`, `应为 ${min}–${max} 之间的数值`);
        }
        if (obj.camera != null && !(Number.isFinite(obj.camera) || (typeof obj.camera === 'object' && ['dist', 'rx', 'ry', 'panX', 'panY', 'fov'].every(k => obj.camera[k] == null || Number.isFinite(obj.camera[k]))))) {
          err(`${loc}.camera`, '应为数值或 {dist,rx,ry,panX,panY,fov}');
        }
        if (obj.lights != null && !['studio', 'soft', 'night', 'lab'].includes(obj.lights)) err(`${loc}.lights`, '应为 studio、soft、night 或 lab');
        for (const key of ['autoRotate', 'duration']) if (obj[key] != null && !Number.isFinite(obj[key])) err(`${loc}.${key}`, '应为数值');
        if (obj.nodes != null) {
          if (!Array.isArray(obj.nodes)) err(`${loc}.nodes`, '应为节点数组');
          else {
            const ids = new Set(obj.nodes.map(n => n?.id).filter(Boolean));
            obj.nodes.forEach((n, i) => {
              const at = `${loc}.nodes[${i}]`;
              if (!n || typeof n !== 'object') { err(at, '应为对象'); return; }
              if (!KINDS.includes(n.kind)) err(`${at}.kind`, `应为 ${KINDS.join('、')}`);
              for (const key of ['position', 'rotation', 'spin']) if (n[key] != null && !(Array.isArray(n[key]) && n[key].length === 3 && n[key].every(Number.isFinite))) err(`${at}.${key}`, '应为 [x,y,z] 数值数组');
              if (n.scale != null && !Number.isFinite(n.scale) && !(Array.isArray(n.scale) && n.scale.length === 3 && n.scale.every(Number.isFinite))) err(`${at}.scale`, '应为数值或 [x,y,z]');
              if (n.parent != null && !ids.has(n.parent)) err(`${at}.parent`, '引用了不存在的节点 id');
              if (n.keyframes != null && (!Array.isArray(n.keyframes) || n.keyframes.some(k => !k || !Number.isFinite(k.t) || k.t < 0))) err(`${at}.keyframes`, '应为 [{t(秒), position?, rotation?, scale?, opacity?, color?}]');
              if (n.kind === 'gltf' && (typeof n.src !== 'string' || !n.src.trim())) warn(`${at}.src`, '未提供模型地址');
            });
          }
        }
      }
      if (obj.type === 'text') {
        for (const key of ['italic', 'underline', 'strikethrough', 'autofit']) {
          if (obj[key] != null && typeof obj[key] !== 'boolean') err(`${loc}.${key}`, '应为布尔值');
        }
        if (obj.fontFamily != null && !['sans', 'serif', 'kai', 'mono'].includes(obj.fontFamily) && !(typeof obj.fontFamily === 'string' && /^[\w㐀-鿿　-〿＀-￯ .'-]{1,60}$/.test(obj.fontFamily))) err(`${loc}.fontFamily`, '应为 sans、serif、kai、mono 或字体名称');
        if (obj.verticalAlign != null && !['top', 'middle', 'bottom'].includes(obj.verticalAlign)) err(`${loc}.verticalAlign`, '应为 top、middle 或 bottom');
        if (obj.listStyle != null && !['bullet', 'number'].includes(obj.listStyle)) err(`${loc}.listStyle`, '应为 bullet 或 number');
        if (obj.lineHeight != null && (!Number.isFinite(obj.lineHeight) || obj.lineHeight < 1 || obj.lineHeight > 3)) err(`${loc}.lineHeight`, '应为 1–3 的行高倍数');
        if (obj.letterSpacing != null && (!Number.isFinite(obj.letterSpacing) || obj.letterSpacing < -8 || obj.letterSpacing > 40)) err(`${loc}.letterSpacing`, '应为 -8 至 40 之间的数值');
        if (obj.fill != null && (typeof obj.fill !== 'string' || !obj.fill.trim())) err(`${loc}.fill`, '应为非空的 CSS 颜色字符串');
        if (obj.padding != null && (!Number.isFinite(obj.padding) || obj.padding < 0 || obj.padding > 80)) err(`${loc}.padding`, '应为 0–80 之间的数值');
        if (obj.borderStyle != null && !['solid', 'dashed', 'dotted'].includes(obj.borderStyle)) err(`${loc}.borderStyle`, '应为 solid、dashed 或 dotted');
        if (obj.borderWidth != null && (!Number.isFinite(obj.borderWidth) || obj.borderWidth < 1 || obj.borderWidth > 32)) err(`${loc}.borderWidth`, '应为 1–32 之间的数值');
        if (obj.borderColor != null && (typeof obj.borderColor !== 'string' || !obj.borderColor.trim())) err(`${loc}.borderColor`, '应为非空的 CSS 颜色字符串');
        if (obj.cornerRadius != null && (!Number.isFinite(obj.cornerRadius) || obj.cornerRadius < 0 || obj.cornerRadius > 80)) err(`${loc}.cornerRadius`, '应为 0–80 之间的数值');
        if (obj.boxShadow != null && !['soft', 'strong'].includes(obj.boxShadow)) err(`${loc}.boxShadow`, '应为 soft 或 strong');
        if (obj.paragraphs != null && (!Array.isArray(obj.paragraphs) || obj.paragraphs.some(p => p != null && (typeof p !== 'object' || (p.align != null && !['left', 'center', 'right', 'justify'].includes(p.align)) || (p.lineHeight != null && !(Number.isFinite(p.lineHeight) && p.lineHeight >= 1 && p.lineHeight <= 3)) || (p.border != null && !['left', 'box'].includes(p.border)))))) err(`${loc}.paragraphs`, '应为 [{align: left|center|right|justify, lineHeight: 1–3, spaceBefore, indent, fill, border: left|box, borderColor}]，按行对应');
        if (obj.columns != null && !(Number.isInteger(obj.columns) && obj.columns >= 1 && obj.columns <= 4)) err(`${loc}.columns`, '应为 1–4 的整数');
        if (obj.textEffects != null && (typeof obj.textEffects !== 'object' || Object.keys(obj.textEffects).some(k => !['shadow', 'glow', 'outline', 'reflection'].includes(k)))) err(`${loc}.textEffects`, '应为 {shadow, glow, outline, reflection}');
        if (obj.runs != null) {
          if (!Array.isArray(obj.runs) || obj.runs.some(r => !r || typeof r.text !== 'string')) err(`${loc}.runs`, '应为 [{text, bold?, italic?, underline?, strikethrough?, color?, fontSize?, fontFamily?}]');
          else if (obj.runs.map(r => r.text).join('') !== String(obj.text ?? '')) warn(`${loc}.runs`, 'runs 拼接后与 text 不一致，将按 text 对齐');
        }
      }
      if (obj.layerName != null && (typeof obj.layerName !== 'string' || !obj.layerName.trim() || obj.layerName.length > 80 || /[\r\n]/.test(obj.layerName))) err(`${loc}.layerName`, '应为 1–80 个字符的单行名称');
      if (obj.opacity != null && (!Number.isFinite(obj.opacity) || obj.opacity < 0 || obj.opacity > 100)) err(`${loc}.opacity`, '应为 0–100 之间的百分比');
      if (obj.type === 'image' && obj.fit != null && !['contain', 'cover', 'fill'].includes(obj.fit)) err(`${loc}.fit`, '应为 contain、cover 或 fill');
      if (obj.type === 'image' && obj.focus != null) {
        if (!['center', 'top', 'bottom', 'left', 'right'].includes(obj.focus)) err(`${loc}.focus`, '应为 center、top、bottom、left 或 right');
        else if (obj.fit !== 'cover') warn(`${loc}.focus`, '只有 fit: "cover" 会裁切，focus 将被忽略');
      }
      if (['rect', 'ellipse', 'shape', 'image', 'line'].includes(obj.type)) {
        if (obj.strokeStyle != null && !['solid', 'dashed', 'dotted'].includes(obj.strokeStyle)) err(`${loc}.strokeStyle`, '应为 solid、dashed 或 dotted');
        if (obj.strokeWidth != null && (!Number.isFinite(obj.strokeWidth) || obj.strokeWidth < 1 || obj.strokeWidth > 40)) err(`${loc}.strokeWidth`, '应为 1–40 之间的数值');
        if (obj.strokeColor != null && (typeof obj.strokeColor !== 'string' || !obj.strokeColor.trim())) err(`${loc}.strokeColor`, '应为非空的 CSS 颜色字符串');
        if (obj.cornerRadius != null && (!Number.isFinite(obj.cornerRadius) || obj.cornerRadius < 0 || obj.cornerRadius > 80)) err(`${loc}.cornerRadius`, '应为 0–80 之间的数值');
        if (!['rect', 'image'].includes(obj.type) && obj.cornerRadius) warn(loc, '只有矩形和图片使用 cornerRadius，将忽略');
        if (obj.boxShadow != null && !['soft', 'strong'].includes(obj.boxShadow)) err(`${loc}.boxShadow`, '应为 soft 或 strong');
      }
      for (const key of ['flipX', 'flipY']) {
        if (obj[key] != null && typeof obj[key] !== 'boolean') err(`${loc}.${key}`, '应为布尔值');
      }
      if (obj.type === 'text' && (obj.flipX === true || obj.flipY === true)) warn(loc, '文本框不支持翻转，将忽略 flipX / flipY');
      if (obj.hidden != null && typeof obj.hidden !== 'boolean') err(`${loc}.hidden`, '应为布尔值');
      if (obj.locked != null && typeof obj.locked !== 'boolean') err(`${loc}.locked`, '应为布尔值');
      if (obj.animationOrder != null && (!Number.isSafeInteger(obj.animationOrder) || obj.animationOrder < 0)) err(`${loc}.animationOrder`, '应为非负整数');
      if (!inherited) {
        validateEntrance(obj, loc);
        if (obj.effects != null) {
          if (!Array.isArray(obj.effects)) err(`${loc}.effects`, '应为动画效果数组');
          else obj.effects.forEach((effect, i) => {
            const at = `${loc}.effects[${i}]`;
            if (!validateEntrance(effect, at)) return;
            if (!ANIMS.includes(effect.anim)) err(`${at}.anim`, '应为已知动画效果');
            if (effect.order != null && (!Number.isInteger(effect.order) || effect.order < 1 || effect.order > 9999)) err(`${at}.order`, '应为 1–9999 的整数');
          });
        }
      }
    });
  }
  if (config.masters != null && !Array.isArray(config.masters)) err('masters', '应为母版数组');
  if (Array.isArray(config.masters)) config.masters.forEach((master, index) => {
    const at = `masters[${index}]`;
    if (!master || typeof master.id !== 'string' || !master.id.trim() || masterIds.has(master.id)) { err(`${at}.id`, '母版 ID 应为唯一的非空字符串'); return; }
    masterIds.add(master.id);
    validateObjects(master.objects, `${at}.objects`, true);
  });
  config.slides.forEach((s, i) => {
    const at = `slides[${i}]`;
    if (!s || typeof s !== 'object') { err(at, '不是对象'); return; }
    if (!LAYOUTS[s.type]) { err(at, `未知版式 "${s.type}"（可用：${Object.keys(LAYOUTS).join('/')}）`); return; }
    if (s.transition != null && !TRANSITIONS.includes(s.transition)) warn(at + '.transition', `未知切换动画 "${s.transition}"`);
    if (s.transitionMs != null && (!Number.isFinite(s.transitionMs) || s.transitionMs < 0 || s.transitionMs > 60000)) err(`${at}.transitionMs`, '应为 0–60000 之间的毫秒数');

    if (s.notes != null && typeof s.notes !== 'string') err(`${at}.notes`, '演讲者备注应为文字');
    if (s.advanceMs != null && !validAutoDelay(s.advanceMs)) err(`${at}.advanceMs`, '应为 100–600000 之间的毫秒数');
    if (s.type !== 'canvas' && s.objects != null) validateObjects(s.objects, `${at}.objects`);
    if (s.offsets != null && (typeof s.offsets !== 'object' || Object.values(s.offsets).some(v => !Array.isArray(v) || v.length !== 2 || !v.every(Number.isFinite)))) {
      err(`${at}.offsets`, '应为 {部件: [横向%, 纵向%]}');
    }
    const hasTitleish = s.title || s.grad || s.cn || s.en || s.html || (s.items && s.items.length) || s.paragraphs || s.pro || s.type === 'canvas';
    if (!hasTitleish && s.type !== 'thankyou') warn(at, '没有任何标题/内容字段，页面上将只有空白骨架');

    switch (s.type) {
      case 'cover':
      case 'thankyou':
        if (!s.cn && !s.en && !s.title) err(at, '缺少 cn/en 标题');
        break;
      case 'cards':
      case 'angles':
      case 'steps':
      case 'gallery': {
        if (!Array.isArray(s.items) || s.items.length === 0) { err(at, `${s.type} 需要非空 items 数组`); break; }
        if (s.cols != null && (s.cols < 2 || s.cols > 4)) warn(at + '.cols', 'cols 建议为 2–4');
        s.items.forEach((it, j) => {
          if (!validateEntrance(it, `${at}.items[${j}]`)) return;
          if (s.type === 'gallery' && !it.src) err(`${at}.items[${j}]`, '缺少 src（图片/视频地址）');
          if ((s.type === 'cards' || s.type === 'steps') && !it.text && !it.title) warn(`${at}.items[${j}]`, '缺 title/text，条目会是空的');
          if (it.detail && typeof it.detail !== 'object') err(`${at}.items[${j}].detail`, 'detail 应为对象');
        });
        break;
      }
      case 'split':
        validateEntrance(s.pro, `${at}.pro`);
        validateEntrance(s.con, `${at}.con`);
        break;
      case 'quote':
        if (!Array.isArray(s.paragraphs) || s.paragraphs.length === 0) err(at, 'quote 需要非空 paragraphs 数组');
        else s.paragraphs.forEach((item, j) => validateEntrance(item, `${at}.paragraphs[${j}]`));
        break;
      case 'table': {
        if (!Array.isArray(s.columns) || s.columns.length === 0) { err(at, 'table 需要非空 columns 数组'); break; }
        if (!Array.isArray(s.rows) || s.rows.length === 0) { warn(at, 'rows 为空，表格没有数据行'); break; }
        s.rows.forEach((r, j) => {
          if (!Array.isArray(r)) { err(`${at}.rows[${j}]`, '应为数组'); return; }
          if (r.length !== s.columns.length) warn(`${at}.rows[${j}]`, `列数 ${r.length} 与 columns ${s.columns.length} 不一致（缺失显示 —）`);
        });
        break;
      }
      case 'canvas': {
        validateObjects(s.objects, `${at}.objects`);
        if (s.masterId != null && !masterIds.has(s.masterId)) err(`${at}.masterId`, '引用了不存在的母版');
        break;
      }
      case 'custom':
        if (typeof s.html !== 'string' && !s.node) err(at, 'custom 需要 html 字符串');
        break;
      default: break;
    }
  });
  return issues;
}

/* ---------------- schema 参考 ---------------- */
function schemaText() {
  return `SlideKit v${VERSION} · 版式与字段参考（供 AI 生成 config JSON）

全局配置:
  { brand, theme:"dark"|"light", transition:"${TRANSITIONS.join('"|"')}", background:"fluid"(可选,需--fluid), slides:[...] }

自动放映（可选）: autoplay:{slideDelayMs:3500,stepDelayMs:700,loop:false}；单页可用 advanceMs 覆盖停留时长。间隔为 100–600000 毫秒；停留从最后一组动画结束后计算。

任意版式的 objects 可添加自由定位对象；模板页的对象叠加于版式内容上。
字体（可选）: fonts:[{name,data}] 嵌入字体文件；文本的 fontFamily 可写 sans|serif|kai|mono 或任意字体名称。runs 另有 highlight（高亮色）/script（super|sub）。
页面比例（可选）: aspect:"16:9"(默认)|"16:10"|"4:3"|"a4"|"1:1"|"9:16"|"宽:高"|[宽,高]；画布对象坐标为百分比，随比例缩放。
页眉页脚（可选）: footer:{header,footer,pageNumber:true,date:true|"文字",showSection:true,skipFirst:true}；单页 hideFooter:true 隐藏；section:"章节名" 从该页起开始新章节。
每页通用字段: notes(纯文本演讲者备注), kicker(眉题), title 或 grad:{before,text,after}(渐变标题), source(底部来源行), transition(本页覆盖全局), transitionMs(切换时长，0–60000 毫秒)
条目字段: anim:"${ANIMS.join('"|"')}"(入场动画), detail:{label,title,more:"段1||段2",note,srcUrl,srcLabel}(悬浮放大阅读)
  trigger:"click"|"with"|"after"（单击 / 与上一效果同时 / 在上一效果之后），durationMs、delayMs（0–60000 毫秒；默认 500、0）。
  应用于 cards/angles/steps/gallery 的 items、quote 的 paragraphs、split 的 pro/con、canvas 的 objects。anim:"none" 不参与计时。
路径 anim:"path" 使用 pathX/pathY（像素，-2000 到 2000）；可选 pathControls:[x1,y1,x2,y2] 启用三次贝塞尔曲线。坐标相对于对象原始位置。画布 scene3d 是多节点 3D 场景：{lights:"studio"|"soft"|"night"|"lab", background, grid, fog, autoRotate(弧度/秒), duration(秒), loop, controls, playbar,
  camera:{dist,rx,ry,panX,panY,fov}, nodes:[{id,name,kind,color,material:"standard"|"metal"|"glass"|"emissive"|"glow"|"basic"|"wireframe",opacity,
  position:[x,y,z],rotation:[度,度,度],scale:n|[x,y,z],spin:[度/秒×3],bob,label,labelOffset,parent:"节点id",
  keyframes:[{t,position,rotation,scale,opacity,color,ease:"linear"}]}]}。
  kind: box|sphere|cone|cylinder|torus|torusKnot|plane|capsule|icosahedron|ring；molecule（preset:water|co2|methane|ammonia|ethanol|benzene|glucose|aminoAcid，
  或 atoms:[{el,p:[x,y,z]}]+bonds:[[i,j,键级]]，style:ballstick|spacefill|stick）；helix(turns,radius,pitch,tube)；dna(turns,radius,pitch,color2)；trace(pdb 为 PDB 文本或「残基号 x y z」行，chain，highlight:[[起,止]]，highlightColor，蛋白主链虚影)；
  tube(points,radius,closed,beads)；dashed(points 两两成段，dash,gap，如氢键)；关键帧可含 points 让 tube/dashed 变形；text(text,size)；gltf(src 为 .glb 的 data URL 或地址，clip 选择动画片段)。放映时左键旋转、右键平移、滚轮缩放、双击复位。
  chapters:[{t,name}] 为动画章节。页面对象联动：link:"scene:toggle|play|pause|reset|next|prev|chapter:N"（多个场景时写 scene@场景id:...）；text 的 sceneText 含 {scene}/{n} 显示当前章节名/序号；sceneChapters:[章节序号] 让对象只在这些章节显示，sceneMode:"dim" 改为其余章节变暗；sceneTarget 指定场景 id；toggleLabels:"暂停|播放"。
  旧写法 shape/color/rx/ry/camera(数值)/wireframe 仍然兼容。
画布对象可用 effects:[{anim,trigger,durationMs,delayMs,pathX,pathY,order}] 覆盖旧单效果字段。可选 order 为 1–9999 的全页顺序，未编号效果排在后面。
画布对象的 rotation 为绕中心旋转的角度（-360 到 360，正值顺时针）；路径仍按画布坐标移动。画布的 group 为页内分组 ID。全局 masters:[{id,name,fill,objects}] 定义静态底层，画布页通过 masterId 引用。

版式 type 与专属字段:
${Object.values(LAYOUTS).map(l => '  ' + l).join('\n')}

示例(最小可用):
  {"brand":"示例","theme":"dark","transition":"fade","slides":[
    {"type":"cover","cn":"标题","en":"TITLE"},
    {"type":"cards","kicker":"要点","title":"三件事","items":[
      {"ico":"01","title":"第一件","text":"说明"},
      {"ico":"02","title":"第二件","text":"说明","detail":{"title":"放大标题","more":"正文||第二段"}}
    ]},
    {"type":"steps","title":"流程","items":[{"no":"第一步","text":"做啥"}]},
    {"type":"thankyou","cn":"感谢观看"}]}

命令:
  build <config.json|project.html|-> [-o out.html] [--fluid] [--strip-notes] [--no-bundle] [--stdout]   生成可放映、可编辑的单文件 HTML；相对路径引用的图片、音视频、模型自动嵌入（网址保持原样）
  validate <config.json|project.html|->                                 校验配置（错误退出码 1）
  schema                                                   本参考
  init [out.json]                                          写入起始配置`;
}

/* ---------------- init 起始配置 ---------------- */
const STARTER = {
  brand: '我的演示',
  theme: 'dark',
  transition: 'fade',
  slides: [
    { type: 'cover', cn: '演示标题', en: 'TITLE', tagline: '一句话副标题', meta: ['姓名', '日期'] },
    {
      type: 'cards', kicker: '第一章', title: '三个要点',
      items: [
        { ico: '01', title: '要点一', text: '说明文字' },
        { ico: '02', title: '要点二', text: '说明文字', detail: { label: '展开', title: '放大阅读', more: '第一段||第二段' } },
        { ico: '03', title: '要点三', text: '说明文字' },
      ],
    },
    { type: 'steps', kicker: '方案', title: '实施步骤', items: [{ no: '第一步', text: '做什么' }, { no: '第二步', text: '做什么' }] },
    { type: 'thankyou', cn: '感谢观看', en: 'THANKS' },
  ],
};

/* ---------------- 主入口 ---------------- */
async function main(argv) {
  const cmd = argv[0];
  const args = argv.slice(1);
  const flag = name => args.includes(name);
  const optValue = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };

  try {
    switch (cmd) {
      case 'build': {
        const input = args.find(a => !a.startsWith('-') && a !== optValue('-o'));
        let raw;
        try { raw = readConfig(input); }
        catch (e) { console.error('[build] 读不到配置：' + e.message); process.exit(2); }
        let config;
        try { config = parseProject(raw); }
        catch (e) { console.error('[build] 工程解析失败：' + e.message); process.exit(1); }
        const issues = validateConfig(config);
        issues.filter(i => i.level === 'error').forEach(i => console.error(`[validate] ${i.at}: ${i.msg}`));
        if (issues.some(i => i.level === 'error')) process.exit(1);
        issues.filter(i => i.level === 'warn').forEach(i => console.warn(`[warn] ${i.at}: ${i.msg}`));
        const stripNotes = flag('--strip-notes');
        // Bundle local files referenced by relative paths, resolved from the input file's folder.
        if (!flag('--no-bundle')) {
          const base = input && input !== '-' ? path.dirname(path.resolve(input)) : process.cwd();
          const { config: bundled, missing } = await bundle(config, ref => {
            const file = path.resolve(base, decodeURI(ref.replace(/^file:\/\//i, '').split(/[?#]/)[0]));
            if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return null;
            return `data:${mimeOf(file)};base64,${fs.readFileSync(file).toString('base64')}`;
          });
          config = bundled;
          missing.forEach(ref => console.warn(`[bundle] 找不到 ${ref}，保留原引用`));
        }
        const html = buildStandaloneHTML(config, { fluid: flag('--fluid'), stripNotes });
        const defaultOut = (input && input !== '-' ? input.replace(/\.(slidekit\.json|json|html?)$/i, '') + (/\.html?$/i.test(input) ? '.rebuilt' : '') : 'deck') + '.html';
        const out = optValue('-o') || (stripNotes ? defaultOut.replace(/(?:\.rebuilt)?\.html$/, '.audience.html') : defaultOut);
        if (flag('--stdout')) { process.stdout.write(html); }
        else {
          fs.writeFileSync(out, html, 'utf8');
          console.log(`WROTE ${out} (${Buffer.byteLength(html)} bytes, ${config.slides.length} slides)`);
        }
        break;
      }
      case 'validate': {
        const input = args.find(a => !a.startsWith('-'));
        let config;
        try { config = parseProject(readConfig(input)); }
        catch (e) { console.error('[validate] 工程解析失败：' + e.message); process.exit(1); }
        const issues = validateConfig(config);
        issues.forEach(i => (i.level === 'error' ? console.error : console.warn)(`[${i.level}] ${i.at}: ${i.msg}`));
        if (!issues.length) console.log(`OK · ${config.slides.length} slides, 0 errors, 0 warnings`);
        else console.log(`${issues.filter(i => i.level === 'error').length} errors, ${issues.filter(i => i.level === 'warn').length} warnings`);
        process.exit(issues.some(i => i.level === 'error') ? 1 : 0);
        break;
      }
      case 'schema':
        console.log(schemaText());
        break;
      case 'init': {
        const out = args.find(a => !a.startsWith('-')) || 'deck.slidekit.json';
        if (fs.existsSync(out)) { console.error(`[init] ${out} 已存在，先换名字或删掉它`); process.exit(2); }
        fs.writeFileSync(out, JSON.stringify(STARTER, null, 2), 'utf8');
        console.log(`WROTE ${out} · 编辑后 build -o deck.html`);
        break;
      }
      case 'version':
      case '--version':
      case '-v':
        console.log('SlideKit CLI v' + VERSION);
        break;
      case 'help':
      case '--help':
      case '-h':
      case undefined:
        console.log(schemaText());
        break;
      default:
        console.error(`未知命令 "${cmd}"，可用：build / validate / schema / init / help`);
        process.exit(2);
    }
  } catch (e) {
    console.error('[cli] ' + e.message);
    process.exit(2);
  }
}

if (require.main === module) main(process.argv.slice(2)).catch(e => { console.error(e); process.exit(1); });

/* 供 Node 脚本 require：const { buildStandaloneHTML, validateConfig } = require('./cli/slidekit.js') */
module.exports = { buildStandaloneHTML, validateConfig, schemaText, projectAssets, packedAssets, VERSION };
