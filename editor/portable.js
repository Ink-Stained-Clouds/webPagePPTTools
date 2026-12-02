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

  function build(config, assets, { edit = false, start = 0 } = {}) {
    const data = `<script type="application/json" id="${dataId}">${encode(config)}</script>`;
    const resources = `<script type="application/json" id="slidekit-assets">${encode(assets)}</script>`;
    const initAssets = code('window.SlideKitAssets = JSON.parse(document.getElementById("slidekit-assets").textContent); document.getElementById("slidekit-assets").remove();');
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
      document.getElementById('sk-edit-project').addEventListener('click', () => {
        const html = SlideKitPortable.build(config, SlideKitAssets, { edit: true });
        document.open(); document.write(html); document.close();
      });
    })();`;
    const editButton = '<button type="button" id="sk-edit-project">编辑工程</button>';
    const editStyle = '#sk-edit-project{position:fixed;right:16px;bottom:16px;z-index:115;padding:8px 12px;border:1px solid var(--sk-line);border-radius:8px;background:var(--sk-bg);color:var(--sk-fg);cursor:pointer}@media print{#sk-edit-project{display:none}}';
    return makeDocument(style(assets.css + '\n' + editStyle), editButton + data + resources + bootstrap() + initAssets +
      (config.background === 'fluid' && assets.ink && assets.fluid ? code(assets.ink) + code(assets.fluid) : '') + sceneRuntime + code(assets.core) + code(init));
  }

  function readHTML(source) {
    const match = /<script type="application\/json" id="slidekit-project-v1">([^<]*)<\/script>/.exec(source);
    if (!match) throw new Error('不是包含工程数据的 SlideKit HTML 文件');
    return JSON.parse(match[1]);
  }
  const api = { build, getProject, readHTML };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SlideKitPortable = api;
})(typeof window !== 'undefined' ? window : null);
