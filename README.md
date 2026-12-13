# SlideKit · 模块化 HTML 幻灯片框架

用纯 HTML/CSS/JS 做演示文稿的轻量框架，**类 WPS 的"版式直接调用"体验**：写一份配置数组，就能生成整套可放映的网页 PPT。三种用法：**可视化编辑器**（拖拽排版、即改即见）、**代码调用**、**CLI**（给 AI 与脚本用的无界面构建）。

从 [AI IMAGE 演示页](https://github.com/Ink-Stained-Clouds/webPagePPTTools)（`ai-image-beta.html` 单文件 PPT）提取、模块化而来。

## 三种用法

**① 可视化编辑器（推荐上手）** — 打开 [`editor/editor.html`](editor/editor.html)：

- 左栏：幻灯片缩略图，新建 / 复制 / 删除 / 拖拽排序
- 中栏：实时预览，滚轮 / 方向键翻页，所见即所得
- 右栏：属性面板，改文案、增删条目、逐条目入场动画、放大阅读（detail）、每页切换动画
- 顶栏：▶ 放映、导出可编辑 HTML；「工程」菜单中可打开 SlideKit HTML / JSON，或导出 JSON。「页面」「属性」按钮可收起对应侧栏，窄屏上改为按需展开。

### 本地草稿与恢复

编辑时自动保存一份草稿到当前浏览器。重新打开同一个编辑器地址，可在顶栏下选择「恢复草稿」或「丢弃草稿」；未选择前，旧草稿不会被覆盖。未导出时离开页面会尝试触发浏览器确认。发起导出后保留最近的恢复副本，以防下载取消。草稿不是云端备份，浏览器清理数据、禁用存储或文件太大时，请以导出 HTML 为准。

### 用同一个 HTML 放映和编辑

1. 点击「导出 HTML」。导出的文件内含播放器、编辑器和完整的工程数据，不需要一起复制 `css/` 或 `js/`。
2. 双击 HTML 默认放映。点击右下角「编辑工程」，即可在同一标签页进入可视化编辑器，不需要安装 SlideKit 或联网。
3. 编辑后再次「导出 HTML」保存新文件。浏览器不会直接覆盖原文件；也可以从编辑器使用「工程 → 打开工程」读取此 HTML。

画布、母版、动画和已嵌入的图片都保留。外链或相对路径素材不会自动嵌入；要离线分发，请在画布中选择「嵌入本地图片」。撤销历史只在当前编辑会话保留，不写入文件。旧版演示 HTML 没有工程数据；请用原 JSON 重新导出。自定义 HTML 可包含活动内容，只应打开可信来源的文件。

**② 代码调用** — 把 `css/` 与 `js/` 复制进项目：

```html
<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>我的演示</title>
  <link rel="stylesheet" href="css/slidekit.css">
</head>
<body>
  <script src="js/slidekit.js"></script>
  <script>
    SlideKit.render({
      brand: '我的演示',
      theme: 'dark',                  // 'dark' | 'light'
      slides: [
        { type: 'cover',  cn: '标题', en: 'TITLE', tagline: '副标题' },
        { type: 'cards',  kicker: '要点', title: '三件事', items: [
          { ico: '01', title: '第一件', text: '说明文字……' },
          { ico: '02', title: '第二件', text: '说明文字……' },
          { ico: '03', title: '第三件', text: '说明文字……' },
        ]},
        { type: 'thankyou', cn: '感谢观看' },
      ]
    });
  </script>
</body>
</html>
```

浏览器打开即放映。完整示例见 [`examples/demo.html`](examples/demo.html)。

**③ CLI（给 AI / 脚本用）** — 零依赖，Node ≥ 16，不需要 npm install：

```bash
node cli/slidekit.js schema                 # 版式与字段参考（AI 先读这个再生成配置）
node cli/slidekit.js init deck.slidekit.json  # 生成起始配置
node cli/slidekit.js validate deck.slidekit.json  # 校验（错误退出码 1）
node cli/slidekit.js build deck.slidekit.json -o deck.html  # 产出自包含单文件 HTML
node cli/slidekit.js build deck.slidekit.json --fluid       # 内联 WebGL 流体背景
cat config.json | node cli/slidekit.js build --stdout > deck.html  # stdin/stdout 管道
```

`build` 生成与编辑器相同的可放映、可编辑单文件 HTML。`validate` / `build` 也能读取新版 SlideKit HTML 中的工程数据。也可 `require('./cli/slidekit.js')` 拿到 `buildStandaloneHTML(config)` / `validateConfig(config)` 作为库用。

**AI 工作流**：`schema` → 生成 config JSON → `validate`（退出码判断）→ `build`。

## 翻页切换动画（类 WPS）

全局配置 `transition`，或每页用 `transition` 字段覆盖：

| 值 | 效果 |
|---|---|
| `fade` | 淡入（默认） |
| `rise` | 升起 |
| `slideLeft` / `slideRight` | 左/右滑入 |
| `zoom` | 缩放 |
| `flip` | 3D 翻转 |
| `wipe` | 擦除 |
| `none` | 无 |

编辑器右侧可以设置「本页切换」及「切换时长」，然后用「试播本页动画」和「下一步」检查顺序。平时编辑预览会显示全部内容。

卡片、对比栏、步骤、引文段落和图库条目支持 `anim`、`trigger`、`durationMs`、`delayMs`。例如：

```js
items: [
  { title: '单击出现', anim: 'fade', trigger: 'click', durationMs: 400 },
  { title: '同时入场', anim: 'left', trigger: 'with' },
  { title: '等上一项结束再出现', anim: 'zoom', trigger: 'after', delayMs: 200 },
]
```

每个 `click` 开启新的一组；`with` / `after` 相对于上一项的开始 / 结束。首组若不是 `click`，进入本页即开始。时长和延迟单位为毫秒，默认 `500` / `0`。仅设置 `anim` 保留旧版随页入场行为；`anim: 'none'` 不参与计时。放映时前进键先播放下一组，再翻页；导航圆点直接跳页。`advance()` / `retreat()` 按播放步骤走，`next()` / `prev()` 直接翻页。

## 顶部分类工具栏

打开编辑器后，顶部默认是「插入」，可在「文字与媒体」「形状」「三维」分组中直接添加组件，不必展开右栏「页面对象」。切换到「排列」可调整层级、打开图层列表、锁定对象、多选后组合或取消组合，并从「对齐与分布」选择边缘、居中对齐或等距分布（至少三个对象或组）；「文字」可调整单个未锁定文本框的字体、字号、颜色、行距、粗体、斜体、下划线和对齐，格式应用于整个文本框。水平方向支持左／中／右对齐，垂直方向支持靠上／居中／靠下（文本框有剩余空间时生效）。可将非空行显示为项目符号或编号，再点同一按钮恢复普通文本，原始换行保留。字体使用系统字体及回退，不会把字体文件嵌入工程；「动画」可进入时间轴、设置选中对象或试播；「放映」可从当前页开始放映，或直达自动放映和本页备注。选中分类后可用左右方向键切换，窄屏可横向滚动工具组。右栏保留精确属性和原有编辑入口。

单选未锁定对象后，可在右侧属性栏填写「图层名称」，按 Enter 或离开输入框保存，留空恢复自动名称。名称显示在对象选择器、图层列表和动画时间轴，随工程保存但不显示在放映画面中。CLI 可用 `objects[].layerName` 指定单行名称（最长 80 个字符）。在「排列 → 图层」中可按图层名称、类型、文字或图片替代文本筛选当前页图层。搜索可与「锁定状态」筛选叠加，查看全部、已锁定或未锁定图层；「清空搜索」只清除关键词。筛选不改变对象、选区或层级，也不会写入工程或撤销历史。按 `↑` / `↓` 可浏览结果而不改变选区；在结果上按 `Enter` 选中对象，在搜索框按 `Enter` 则直接选中第一条。结果中按 `Esc` 返回搜索框，再按一次清空搜索。

选中对象后，可点「排列 → 隐藏对象」或右栏的「隐藏选中对象」；图层列表每行右侧的「显示／隐藏」按钮可直接切换，不改变当前选区。组合中的对象会一起隐藏，锁定对象需先解锁。隐藏的对象仍保存在工程里，编辑器中以半透明虚线框显示，图层列表标记为「已隐藏」；放映时不显示，也不参与动画。CLI 对应 `objects[].hidden: true`。

「排列 → 对齐与分布」也可相对页面对齐：只选一个对象或一个组合时，自动对齐到页面左、中、右或上、中、下。多选时勾选「相对页面」，选区会作为整体移动，保留内部间距；「横向／纵向等距」则把各对象从页面一侧铺到另一侧。不勾选时仍是对象之间互相对齐。

多选后，「排列 → 统一尺寸」可把所选对象设为与参照对象等宽、等高或同尺寸。参照对象是最后选中的那个，画布上以双线框标出。各对象保持左上角不动；放大后若超出画布，会自动移回画布内。选区含锁定对象时不可用，每次操作可一步撤销。

插入的新对象会自动放到页面上最空的位置，避开已有对象和母版内容（已隐藏对象不占位）；页面已满时会错开放置，不会完全叠在上一个对象下面。

顶部「图片」分类可设置图片填充方式：「完整显示」（默认，可能留白）、「填满裁切」（铺满对象框，超出部分裁掉）或「拉伸」（铺满但可能变形）。选择「填满裁切」后，可用「裁切位置」指定保留图片的中间、上方、下方、左侧或右侧，避免裁掉人物头部或主体；切回其他填充方式时，这项设置会保留，再次裁切时继续生效。还可设置 `0–80` 设计像素的圆角，以及边框线型、粗细和颜色。支持多选，混选的其他对象不受影响。CLI 对应 `fit`（`contain` / `cover` / `fill`）、`focus`（`center` / `top` / `bottom` / `left` / `right`，仅 `cover` 时生效）、`cornerRadius`、`strokeStyle`、`strokeWidth` 和 `strokeColor`。

「插入 → 形状」除矩形和椭圆外，还提供三角形、菱形、箭头、五角星和六边形，CLI 中写作 `{ type: 'shape', preset: 'triangle' | 'diamond' | 'arrow' | 'star' | 'hexagon' }`。这些形状同样支持下面的填充、描边、阴影，以及翻转、透明度和动画；圆角只用于矩形。

顶部「形状」分类可设置矩形和椭圆的填充色（含「无填充」和恢复主题色），以及描边线型、`1–40` 设计像素的粗细和颜色。支持多选：混选的文本框等对象不受影响，粗细和颜色只作用于已启用描边的形状，关闭描边后会保留原粗细和颜色。「形状 → 圆角与阴影」可给矩形设置 `0–80` 设计像素的圆角，并给矩形和椭圆添加轻阴影或深阴影；圆角只作用于矩形。为避免阴影被裁切，带阴影的形状会在对象框内略微内缩。CLI 对应 `fill`（CSS 色值或 `none`）、`strokeStyle`、`strokeWidth`、`strokeColor`、`cornerRadius` 和 `boxShadow`。

「插入」还提供以下对象，选中后在右栏「页面对象」中编辑：

- **线条与连接线**：直线、箭头线、肘形连接线。可设起点／终点箭头、实线／虚线／点线、粗细和颜色。「起点连接到」「终点连接到」可选本页其他对象，连接后线条贴住对象边缘，并随对象移动。CLI：`{ type: 'line', direction, lineShape: 'elbow', arrowStart, arrowEnd, fromId, toId }`，被连接对象需带 `id`。
- **表格**：每行一行，单元格用 `|` 或 Tab 分隔，首行可作表头。CLI：`{ type: 'table', rows: [[...], ...], header }`。
- **图表**：柱状图或折线图，最多 5 个系列，颜色按主题强调色固定顺序；悬停数据点可看数值。CLI：`{ type: 'chart', chartType: 'bar' | 'line', labels, series: [{ name, values }] }`。
- **图示（SmartArt 类）**：流程图、层级图（行首两个空格缩进一级）、循环图，内容按行填写。CLI：`{ type: 'diagram', layout: 'process' | 'hierarchy' | 'cycle', text }`。
- **音频与视频**：填写地址，或嵌入不超过 20 MB 的本地文件（会显著增大导出的 HTML）。可设循环和是否显示控件。CLI：`{ type: 'media', kind: 'video' | 'audio', src, loop, controls }`。
- **超链接与动作按钮**：任意对象都可在「点击动作」中设为下一页、上一页、第一页、最后一页、指定页或网址。只在放映时生效，编辑时点击仍为选中。CLI：`link: 'next' | 'prev' | 'first' | 'last' | 'slide:3' | 'https://…'`。

**3D 场景**（插入 → 3D 场景）是一个多节点 Three.js 场景，随导出的 HTML 离线运行：

- 节点：基础几何体（立方体、球体、圆锥、圆柱、圆环、环结、平面、胶囊、二十面体、圆盘环）、分子（球棍／比例／棍状，内置水、二氧化碳、甲烷、氨、乙醇、苯、葡萄糖、丙氨酸，或自填原子坐标与化学键）、DNA 双螺旋、螺旋、曲线管（可显示节点球）、虚线段（如氢键）、3D 文字，以及导入的 GLB/GLTF 模型（嵌入文件，自带动画自动播放）。
- 每个节点可设颜色、材质（标准、金属、玻璃、自发光、辉光、无光照、线框）、不透明度、位置、旋转、缩放、持续自转、上下浮动、跟随父节点，以及放映时跟随节点的标注。
- 关键帧：在某一时刻记录位置、旋转、缩放、不透明度和颜色，帧间平滑过渡；曲线管和虚线段还可在关键帧之间变形。放映时显示播放／暂停和进度条。
- 放映交互：左键旋转、右键或 Shift 拖动平移、滚轮缩放、双击复位。编辑时点「进入 3D 视角调整」可在画布上调好角度，再「保存当前视角为初始视角」。
- 模板：蛋白质二级结构（α-螺旋、β-片层、β-转角、卷曲之间变换并显示氢键）、分子结构、DNA 双螺旋、行星轨道、产品展示台。

CLI 字段见 `node cli/slidekit.js schema`；旧的单模型写法（`shape`、`color`、`rx`、`ry`、数值 `camera`、`wireframe`）仍兼容。

编辑效率工具：

- **撤销／重做保留选区**：撤销或重做后回到改动所在页，并重新选中当时的对象。
- **图片裁剪与调整**：「图片 → 裁剪」后拖动四边黄色手柄裁剪，Esc 或点画布空白处结束；可调亮度、对比度（0–200%），并套用黑白、怀旧、鲜艳、模糊滤镜。「重设图片」清除这些设置。CLI：`crop: { l, t, r, b }`（各边裁掉的百分比）、`brightness`、`contrast`、`filter`。
- **渐变填充**：「形状 → 渐变填充」适用于形状和文本框，可选两种颜色和六个方向。CLI：`gradient: { from, to, angle }`。
- **视图**：标尺、网格、吸附网格（三档间距）。从上方标尺向下拖出横向参考线，从左侧标尺拖出竖向参考线；拖动参考线可移动，拖出画布即删除。移动对象时会吸附到参考线。参考线随工程保存，但不会出现在放映中。
- **查找替换**（Ctrl+F / Ctrl+H）：范围包括所有页的标题、条目、备注、表格和画布对象中的文字，支持区分大小写、逐个替换和全部替换。
- **幻灯片浏览**（Ctrl+Shift+S）：以缩略图网格显示全部页面，可拖动排序；按住 Ctrl 或 Shift 多选后可一起拖动，双击或按 Enter 打开该页，Alt+方向键移动，Delete 删除。
- **页眉页脚与章节**：「全局设置 → 页眉页脚与页码」可设页眉、页脚文字、自动页码（`n / 总页数`）、日期、页脚章节名，以及封面不显示。右栏「所属章节」从该页开始新章节，缩略图栏和浏览视图会按章节分组；「本页隐藏页眉页脚」可单独关闭某一页。CLI：`footer: { header, footer, pageNumber, date, showSection, skipFirst }`，页面字段 `section`、`hideFooter`。

「排列 → 翻转」可水平或垂直镜像图片、形状和 3D 对象，再点一次即可恢复。翻转可与旋转、透明度和动画叠加。文本框不翻转，以免文字变成镜像；多选时只翻转其中的非文本对象。CLI 对应 `objects[].flipX` / `flipY`（布尔值）。

「排列 → 透明度」可调整选中对象的不透明度（`0–100%`），支持多选；拖动滑块时实时预览，松开后才记一步撤销。透明度与入场、退出动画叠加，不影响动画效果。锁定对象不可调整。CLI 对应 `objects[].opacity`（百分比，省略即 `100`）。

在「文字 → 字形」中可开关删除线，和下划线可以同时使用。「文字 → 字色与间距」中的字间距为 `-8` 至 `40` 设计像素，`0` 恢复默认；负值收紧、正值拉开，实际距离随画布缩放。CLI 文本对象对应 `strikethrough`（布尔值）和 `letterSpacing`（数值）。

在「文字 → 填充与内边距」中，可给文本框加底色，点击「无填充」恢复透明；内边距为四边统一的 `0–80` 设计像素。实际间距按画布缩放，极小的文本框会自动限制间距以保持原尺寸。CLI 工程中分别用 `objects[].fill`（CSS 色值）和 `objects[].padding`（数值）设置；省略时无填充、无内边距。

多选文本框时可分别统一文字颜色和底色，不影响混选的形状。原色不一致时显示「颜色混合」，可选新色，也可用「统一文字颜色」或「统一填充色」应用当前色块。「默认色」恢复主题字色，「无填充」清除所选文本框的底色；每次操作均可一步撤销。

在「文字 → 边框」中，可选择实线、虚线或点线，调整 `1–32` 设计像素的线宽和颜色。选择「无边框」即隐藏描边，保留颜色和线宽以便再次启用。多选时可批量设置线型；线宽和颜色只作用于选区中已启用边框的文本框，不会为其他对象新增边框。所选边框颜色不一致时，可选择新色或用「统一边框色」应用当前色块。CLI 文本对象使用 `borderStyle`（`solid` / `dashed` / `dotted`，省略则不绘制）、`borderWidth`（默认 `8`）和 `borderColor`（CSS 色值，默认跟随主题）。

在「文字 → 圆角与阴影」中，可设置 `0–80` 设计像素的圆角半径，以及无阴影、轻阴影或深阴影。圆角和阴影不改变对象的排版尺寸；阴影超出画布的部分会被裁切。CLI 文本对象对应 `cornerRadius`（数值，`0` 为直角）和 `boxShadow`（`soft` / `strong`，省略即无阴影）。

在「文字 → 快速样式」中，可一键套用淡蓝提示卡、描边标签或紫色强调。预设只替换文字颜色、底色、内边距、边框、圆角和阴影，保留字号、列表、对齐、内容、对象位置和动画。按住 `Shift` 多选后可批量套用（仅修改其中的文本框；选区含锁定对象时不可用），整批一步撤销。套用后可单选文本框逐项调整；「清除外观样式」将这些外观属性恢复默认。导出保存的是实际属性值，不依赖预设名称。

同一区域的「清除全部格式」还会恢复默认字体、字号、字形和排版。它保留文字内容、对象位置、尺寸、组合和动画，不影响混选的形状；整批可一步撤销。

「文字 → 字形」的粗体、斜体、下划线和删除线也可批量设置。按钮边框为虚线表示选中的文本框格式不一致；点一次全部开启，已全部开启时再点则全部关闭。混选的形状不受影响，选区含锁定对象时不可用，每次操作可一步撤销。

「文字」中的水平对齐、垂直对齐、项目符号和编号同样支持多选。虚线表示只有部分选中的文本框使用该设置。对齐按钮只在设置不同时更新；列表按钮在全部使用同一种列表时再点一次，可一起恢复为普通文本，原始内容和换行不变。

字体、字号、行距、字间距、内边距、圆角和阴影也支持批量设置。若选中的文本框已有不同值，控件显示「混合」；只有选定选项或提交有效数字才会统一该项，空白或超出范围的输入不会覆盖原值。批量调整内边距、圆角或阴影不会替换底色、边框或其他样式。

需要统一文本框样式时，选中源文本框，点击「文字 → 格式刷」，再点击目标文本框（也可在图层列表中选择）。单次格式刷应用后自动退出；选择旁边的「连续刷」则可把同一套样式跨页应用到多个文本框。再点当前启用的按钮或按 `Esc` 即可结束。格式刷复制字体、列表、对齐、填充、内边距、边框、圆角和阴影，不改内容、尺寸、位置或动画。每个有变化的目标单独记入撤销历史。

## 模板页上的自由对象

封面、卡片、图库等模板页也可展开右栏「页面对象」，添加并自由拖放文本框、图片、矩形、椭圆和 3D 对象。自由对象覆盖在模板内容上方，支持旋转、动画、锁定和跨页复制，随 HTML、JSON 和 CLI 导出保存。模板原有标题、卡片等仍按版式排版，并在对应的属性表单中编辑，暂不能像自由对象那样直接拖动。需要从空白开始排版时，可选择自由画布。

## 自由画布

打开编辑器，选择「新建页面 → 自由画布」。可以插入文本框、图片、矩形和椭圆，直接拖动对象，或拖动选框右下角调整大小。右侧面板支持精确输入坐标、相对画布水平/垂直居中、设置置顶/置底。图片可通过地址引用，也可选择不超过 5 MB 的本地图片，将其嵌入工程及导出文件。

CLI 和浏览器 API 都接受同一份画布配置：

```json
{
  "type": "canvas",
  "title": "自由排版示例",
  "objects": [
    { "type": "rect", "x": 8, "y": 10, "w": 84, "h": 28, "fill": "#2447a8" },
    { "type": "text", "x": 12, "y": 16, "w": 76, "h": 18, "text": "自定义布局", "fontSize": 42, "color": "#ffffff", "align": "center" }
  ]
}
```

画布固定为 16:9，坐标和宽高均为画布百分比；数组中的对象从底到顶绘制。

- **撤销／重做**：顶栏按钮，或在输入框外使用 `Ctrl/Cmd+Z`、`Ctrl/Cmd+Shift+Z`（也可用 `Ctrl+Y`）。最多回退 200 次编辑。内嵌大图较多时，会按历史体积提前清理最旧记录，并至少保留最近一次回退。拖动和缩放各按一次操作记录；输入框内保留浏览器原生撤销。
- **图层管理**：展开右栏「图层」，列表按从上到下的叠放顺序排列，可直接选中被遮挡或锁定的对象。按住 `Shift` / `Ctrl/Cmd` 可增减未锁定对象的选择。用「上移一层」「下移一层」「置于顶层」「置于底层」调整单个对象、多选对象或组合的叠放顺序；选中对象之间的相对顺序和原有动画播放顺序不变。调整可撤销，且随工程保存。
- **锁定对象**：选中对象或组合后，点右栏「锁定选中对象」。锁定后不会被画布点击或框选选中，也不能移动、编辑或删除；从右栏「对象」下拉框选回再解锁。锁定支持撤销，以 `locked: true` 随工程保存，仅限制编辑，不影响放映和动画播放。
- **复制对象**：画布获得焦点时按 `Ctrl/Cmd+D` 创建错开的副本，或 `Ctrl/Cmd+C` 复制，再到另一张自由画布按 `Ctrl/Cmd+V` 粘贴。右栏也有同样的按钮。副本保留样式、动画和内部组合，但不会与已有对象并组；粘贴与创建副本各占一步撤销。对象剪贴板只在当前编辑器标签页内有效，不覆盖系统剪贴板。
- **对象旋转**：单选画布对象后拖动圆形旋转手柄，`Shift` 吸附到 15°，`Esc` 取消。聚焦手柄后可用方向键微调 1°，按 `Shift` 微调 15°。也可在右栏输入「画布旋转（度）」或点击「左转 / 右转 90°」。多选或选中组合时，拖动选区的旋转手柄可绕选区中心一起转动，保留对象尺寸与分组。为保持相对位置，若转到某个角度会使任一对象的布局框越过画布，则停在最近一次有效预览位置。动画回退不影响静态角度，路径位移仍按画布方向计算。工程字段为 `rotation`，正值表示顺时针。旋转对象的拖动边界与整组缩放仍以原始布局框计算，超出画布的部分会裁切。
- **直接编辑画布文字**：双击文本框，或点选文本框后按 `F2`。`Enter` 换行，`Ctrl/Cmd+Enter` 或点到别处提交，`Esc` 取消；一次提交对应一步撤销。输入按纯文本保存。
- **吸附与微移**：拖动物件靠近画布或其他对象的边缘、中心时，会吸附并显示参考线；按住 `Alt` 可临时关闭。点选画布对象后，方向键按 1600×900 设计坐标微移 1 像素，`Shift` 加速到 10 像素，多选也适用。
- **多选、组合、对齐**：从画布空白处拖出选框，与选框相交的对象都会选中，框到组内任一对象会选中整组。按住 `Shift` 拖框可追加，或按住 `Shift` / `Ctrl/Cmd` 单击对象增减选择。拖动其中一个选中对象可一起移动；拖外框右下角可一起缩放位置和尺寸，按住 `Shift` 保持比例，`Esc` 取消。组缩放不会修改字号或路径动画的像素参数。右栏可组合／取消组合、按选区边界对齐。等距分布需要至少 3 个对象或组，保持选区外沿不变，空间不足时提示。工程中同页共享 `group` 字符串的对象视为一组。
- **画布对象动画**：单选一个未组合的对象后，在「入场动画与计时」设置效果和触发方式；与模板条目共用放映顺序。画布中有计时的对象按 `objects` 数组顺序编排。组合成员保留各自已有的动画，没有独立的整组动画。
- **画布母版**：在「画布母版」中从当前页对象新建一份母版，再在其他自由画布页选择应用。可将母版打开成工作页，编辑后点「保存母版并关闭工作页」，所有引用页随之更新。母版是静态底层，页面自己的背景色可覆盖母版背景。工程结构为 `masters: [{ id, name, fill, objects }]`，画布页以 `masterId` 引用；CLI 能校验并渲染。

**新增对象效果**：入场（出现、从上进入、擦入）、强调（脉冲、旋转、摇动）、退出（淡出、飞出、缩小、擦除）和直线移动。直线移动使用 `anim: "path"` 及 `pathX` / `pathY`（像素）；放映时可以逐步前进和回退。画布对象可在「入场动画与计时 → 添加动画效果」配置多个效果，逐项调整顺序、触发和时长。用「全页播放序号」可以把不同对象的效果交错排列；未编号的效果按对象和列表顺序排在编号效果之后。同一对象的效果不重叠。路径支持直线和三次贝塞尔曲线。选「路径形状 → 贝塞尔曲线」后，可在右栏示意图上拖动控制点和终点，或直接输入像素坐标。工程用 `pathControls: [x1, y1, x2, y2]` 保存控制点；控制点和终点均相对于对象在画布上的原始位置，放映从上一步停留的位置开始。右栏示意图以原始位置为起点。

**全页动画时间轴**：点击编辑器顶栏「动画时间轴」。不同颜色区分入场、强调、退出和路径，可按页查看实际播放顺序。拖动画布对象的色条调整延迟、拖右边缘调整时长；也可以聚焦相应控件后按左右方向键，每次调整 50 毫秒。调整支持撤销并随工程保存。时间轴把逐次单击组连续排布，不包含用户等待点击的时间；关联效果会随前序时长重新计算。模板条目的编排效果可查看，仍在右栏修改。可在时间轴上试播和逐组前进。点击或拖动顶部刻度可暂停在指定时刻，检查曲线路径、透明度和可见状态。聚焦播放头后用方向键每次微调 50 毫秒，`Home` / `End` 跳到首尾，`Esc` 或「结束」恢复编辑画布。拖动播放头不会修改工程或产生撤销记录。

### Three.js 画布对象

在自由画布选择「＋3D 场景」，可切换立方体、球体、圆锥、圆环，设置颜色、实体／线框、X/Y 旋转及相机距离。放映时可直接拖动旋转模型，不触发翻页。工程 HTML 内嵌 Three.js，可离线编辑和放映；设备仍需支持 WebGL。CLI 可通过 `type: "scene3d"` 创建对象，例如：

```json
{ "type": "scene3d", "shape": "torus", "x": 10, "y": 10, "w": 45, "h": 75, "color": "#4b92ff", "ry": 45 }
```

这是基础 3D 对象编辑，尚不支持导入 GLB/GLTF、节点树、多个网格组合或 3D 关键帧。WPS 式占位符、嵌套组合及 `.pptx` 导入导出也尚未实现。

## 放映操作

### 自动放映

在编辑器左侧「全局设置 → 自动放映」启用。默认单击动画组间隔是 700 毫秒，每页播完最后一组动画后再停留 3500 毫秒；可在右栏为单页覆盖停留时长。启用循环后，末页回到首页并重播动画；不循环时停在末页。放映工具栏可暂停或继续自动推进（正在播放的动画会播完），后台标签页暂停自动推进。编辑器画布不会自动跳页。

全局配置使用 `autoplay: { slideDelayMs: 3500, stepDelayMs: 700, loop: true }`，单页可设 `advanceMs`。设置会写入工程 JSON 和离线 HTML。

### 演讲者视图

在编辑器右侧「演讲者备注」填写提词。放映时点右下角「演讲者视图」，在独立窗口查看当前页和下一页标题、动画进度、备注与计时。用该窗口的按钮或方向键可以控制放映，计时可单独重置。将放映窗口放到观众屏幕，将演讲者窗口留在自己的屏幕；浏览器需允许弹窗。

备注不会显示在放映画面，但会保存在工程 JSON 和单文件 HTML 的 `notes` 字段中。分享时用「工程 → 导出无备注 HTML」，或用 `node cli/slidekit.js build deck.slidekit.json --strip-notes -o audience.html`。这会从副本工程数据中删除每页的 `notes` 字段，不修改原工程，也不会移除幻灯片正文中的内容。普通导出仍保留备注；演讲者窗口不提供访问控制。

### 手动操作

| 操作 | 方式 |
|---|---|
| 翻页 | 滚轮 / 方向键 / 空格 / PageUp·Down |
| 跳转 | Home / End / 右侧导航点 |
| 全屏 | `F` 或左下角按钮 |
| 导出 PDF | `Ctrl+P`（打印时浏览器选择"横向"） |
| 关闭放大卡片 | `Esc` / 点击背景 / 移开鼠标 |

## 版式一览（类 WPS 母版）

| type | 用途 | 关键字段 |
|---|---|---|
| `cover` | 封面 | `cn` `en` `ghost` `tagline` `meta[]` |
| `section` | 章节过渡 | `kicker` `grad{before,text,after}` `subtitle` |
| `cards` | 多卡片要点（2–4 列） | `cols` `items[{ico,title,text}]` |
| `split` | 正反对比 | `pro{tag,text}` `con{tag,text}` |
| `angles` | 三栏立意 | `items[{title,claim,line,for}]` |
| `steps` | 流程步骤 | `items[{no,text}]` |
| `quote` | 引文/段落示范 | `paragraphs[{text}]` |
| `gallery` | 图片/视频图库 | `items[{src,cap,type,poster}]` |
| `table` | 数据表（滚动+吸顶表头） | `columns[]` `rows[[]]` |
| `thankyou` | 谢幕 | `cn` `en` `tagline` |
| `canvas` | 16:9 自由画布 | `title` `fill` `objects[]` |
| `custom` | 自定义 | `html` 或 `node` |

所有版式通用字段：`kicker`（顶部小标题）、`title`、`grad`（渐变高亮）、`source`（底部来源行）。

## 卡片放大阅读（detail）

任何 `items` 条目都可以带 `detail` 字段——鼠标悬浮时自动放大成可滚动的大卡片，长文不必挤在幻灯片里：

```js
{
  ico: '01', title: '核心引擎', text: '一句话摘要……',
  detail: {
    label: '特性 · 核心',        // 顶部标签
    title: '放大后的标题',
    more: '第一段||第二段||第三段', // 段落用 || 分隔
    note: '底部注释',
    srcUrl: 'https://…',          // 可点击的来源链接
    srcLabel: '核对原文'
  }
}
```

图库条目悬浮放大查看大图/视频。

## 编程式 API

```js
const deck = SlideKit.create(el, { brand: 'X', embedded: true });
deck.add({ type: 'cover', ... });       // 尾部追加
deck.addAt(spec, 2);                    // 插入到第 3 页
deck.removeAt(1); deck.replaceAt(0, spec);
deck.moveAt(0, 3); deck.rebuild(list);  // 排序 / 整体重建
deck.next(); deck.prev(); deck.goTo(3); deck.show(0);
deck.current; deck.count;
deck.setOption('transition', 'flip'); deck.setBrand('新名称');
deck.setClickAdvance(false);            // 关闭"点击空白下一页"
```

自定义版式直接注册进 `SlideKit.layouts`（返回 `{ element }` 即可）。

## 可选背景插件

```html
<script src="js/vendor/fluid-ink.js"></script>
<script src="js/slidekit-background.js"></script>
```

引入后自动获得 WebGL 流体背景（潮汐流体 → 极光 → 水中滴墨，自动轮换）与鼠标光圈；不引入则使用内置 CSS 渐变背景。`fluid-ink.js` 基于 [PavelDoGreat/WebGL-Fluid-Simulation](https://github.com/PavelDoGreat/WebGL-Fluid-Simulation)（MIT，见 `js/vendor/FLUID-INK-LICENSE`）。

## 主题

切换 `theme: 'light' | 'dark'`，或运行时改 `<html data-slidekit-theme="light">`。所有颜色都是 CSS 变量（`--sk-*`），可在你的 CSS 里覆盖。

## 目录结构

```
webPagePPTTools/
├── css/slidekit.css           # 全部样式 + 深浅两套主题 + 切换动画
├── js/slidekit.js             # 核心引擎 + 12 种版式（零依赖）
├── js/slidekit-background.js  # 可选 WebGL 背景插件
├── js/vendor/fluid-ink.js     # 流体求解器（MIT）
├── cli/slidekit.js            # CLI：build / validate / schema / init（零依赖）
├── editor/                    # 可视化编辑器（缩略图/预览/属性三栏）
├── examples/demo.html         # 全版式演示
└── test/smoke.js              # Playwright 冒烟测试
```

## 测试

```bash
npm i playwright-core
node test/smoke.js   # 需要本机装有 Chrome
node test/animation.js
node test/canvas.js
node test/canvas-workflow.js
node test/portable.js
node test/editor-layout.js
node test/scene-effects.js
node test/multi-effects.js
node test/motion-path.js
node test/timeline.js
node test/draft-and-snap.js
node test/playhead.js
node test/autoplay.js
node test/presenter.js
node test/inline-text.js
node test/marquee.js
node test/group-resize.js
node test/rotation.js
node test/group-rotation.js
node test/object-copy.js
node test/object-lock.js
node test/layers.js
node test/template-objects.js
node test/ribbon.js
node test/ribbon-text.js
node test/format-brush.js
node test/batch-text-style.js
node test/object-hide.js
node test/object-opacity.js
node test/object-flip.js
node test/shape-style.js
node test/shape-presets.js
node test/insert-placement.js
node test/align-page.js
node test/match-size.js
node test/image-style.js
node test/image-focus.js
```

修改播放器或编辑器源码后，运行 `node cli/pack-editor.js` 更新浏览器用的 `editor/assets.generated.js`。`node cli/pack-editor.js --check` 可检查生成文件是否同步。

## License

MIT
