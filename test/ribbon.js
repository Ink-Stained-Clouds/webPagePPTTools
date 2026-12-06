const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', offline: true });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(pathToFileURL(path.resolve(__dirname, '../editor/editor.html')).href);
    const tab = name => page.getByRole('tab', { name, exact: true });
    const toolbar = name => page.getByRole('tabpanel', { name, exact: true });
    const buttons = (panel, name) => toolbar(panel).getByRole('button', { name, exact: true });
    const objects = page.locator('.is-active .sk-template-objects [data-object]');
    await buttons('插入', '文本框').click();
    await buttons('插入', '矩形').click();
    assert.deepEqual(await objects.evaluateAll(nodes => nodes.map(n => n.classList[1])), ['sk-object-text', 'sk-object-rect']);
    await tab('插入').press('ArrowRight');
    assert.equal(await tab('排列').getAttribute('aria-selected'), 'true');
    await buttons('排列', '向下移').click();
    assert.deepEqual(await objects.evaluateAll(nodes => nodes.map(n => n.classList[1])), ['sk-object-rect', 'sk-object-text']);
    await buttons('排列', '锁定对象').click();
    assert.equal(await buttons('排列', '向上移').isDisabled(), true);
    await buttons('排列', '图层列表').click();
    await page.getByRole('group', { name: '图层列表（从上到下）' }).waitFor();
    await buttons('排列', '解锁对象').click();
    await tab('动画').click();
    await buttons('动画', '对象动画设置').click();
    assert.ok(await page.getByLabel('动画效果').first().isVisible());
    await buttons('动画', '显示时间轴').click();
    await page.locator('#animationTimeline').waitFor();
    await tab('放映').click();
    await buttons('放映', '编辑本页备注').click();
    await page.getByLabel('本页备注').fill('Ribbon notes');
    await buttons('放映', '自动放映设置').click();
    assert.ok(await page.getByLabel('启用自动放映').isVisible());
    await tab('插入').click();
    await page.setViewportSize({ width: 390, height: 780 });
    await buttons('插入', '图片').click();
    assert.ok(await page.getByLabel('嵌入本地图片').isVisible());
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.deepEqual(errors, []);
    console.log('Ribbon tabs, direct insertion, contextual arrange/animation controls and narrow layout passed');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
