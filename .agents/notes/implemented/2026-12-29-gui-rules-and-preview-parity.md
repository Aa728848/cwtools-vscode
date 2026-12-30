# GUI 规则与预览器对齐 Stellaris 4.6 审查修复

- **日期**：2026-12-29
- **范围**：
  - 子模块 `cwtools-stellaris-config`：`config/interface/{gui_types,sprites,bitmapfonts}.cwt`
  - 子模块 `cwtools-mcp`：`packages/cwtools-shared/src/editors/{guiParser,entityAssetParser}.ts`、`packages/cwtools-node/src/hosts/shipDesignSprites.ts`
  - 主仓 `cwtools-vscode`：`client/webview/{guiVisuals,guiLayout,guiPreview}.ts`、`client/extension/{guiPreviewLoader,solarSystemPanel,graphicsFeatures}.ts`、`client/extension/indexing/workspaceSymbolParser.ts`、`client/test/unit/guiRulesAndPreviewParity.test.ts`

## 对照原版（181 `.gui` / 132 `.gfx`）与 4.6 反编译源码发现并修复的问题

### 1. GUI CWT 规则（`cwtools-stellaris-config`）
- **`gui_types.cwt`**：
  - 清理 `enum[gui_fade_types]` 重复项 `smoothstep`；
  - 7 处 `if_scaled_resolution` 内写死的 `show_sound = "select_click"` 改为 `show_sound = <sound_effect>`（原版实际使用 `interface`、`planet_view_menu_slide`、`select_starbase` 等音效）；
  - 补全 `enum[direction]` 缺失方向（`LOWER_CENTER`、`TOP_RIGHT`、`RIGHT_UP`、`LEFT_DOWN`、`CENTERED_DOWN`、`BOTTOM_LEFT`、`BOTTOM_RIGHT`）；
  - 统一 `if_scaled_resolution` 的 `animation_time` 与 `positionType.position`、`gridBoxType.slotSize` 支持 `float`；
  - `containerWindowType.if_resolution` 补充 `gui_button`；`containerWindowType.horizontalScrollbar` 补充滚动条枚举匹配；
  - `checkboxType` 与 `effectButtonType` 补齐 `if_resolution` / `if_scaled_resolution`、`alpha`、`centerPosition`；`scrollbarType` 与 `extendedScrollbarType` 显式支持 `horizontal`；
  - `expandedWindow` 的 `show_animation_type` / `hide_animation_type` 改用完整 `enum[gui_fade_types]`；
  - `alias[gui_localisation]` 补充 `pdx_disabled_tooltip` 与 `pdx_disabled_tooltip_delayed`。
- **`sprites.cwt`**：
  - `type[sprite]` 新增 `subtype[portrait]`（对应原版 21 个 `portraitType`）；
  - 修复 `piechart.colors` 漏支持原版 `government_view.gfx` 使用的无等号 `rgb { r g b }`（新增 `colour[rgb]`）；
  - `progressbartype` 的 `color` / `colortwo` 放宽为可选；`animation.animationframes` 放宽为 `1..inf`。
- **`bitmapfonts.cwt`**：
  - `bitmapfont_override.languages` 从 `1..3` 放宽至 `1..inf`（匹配 10 种语言枚举）；
  - `textcolors` 从 `14..inf` 放宽至 `1..inf`（避免 mod 单独追加颜色误报）。

### 2. GUI 解析、加载与缓存
- **`guiParser.ts`**：
  - `parseGuiGfxFile` 改为大小写不敏感匹配，修复漏掉原版 `SpriteType`（77）、`progressbarType`（103）、`progressBarType`（1）与 `PieChartType`/`pieChartType`（4）的问题，并补齐 `progressbartype` 的 `textureFile1`/`textureFile2`/`horizontal` 与 `pieChartType.size` 提取；
  - `PdxTokenParser` 变量定义行支持 `@VAR = @[ expr ]` 求值，并转义 `evaluateExpression` 中变量名的正则特殊字符；
  - `numProp` / `strProp` 支持大小写回退；`frame` 缺失时回退至精灵的 `default_frame`；
  - 保留 `extendedScrollbarType` 子块（`track`/`slider`/`decreaseButton`/`increaseButton`）；
  - `injectScrollbars` 补齐 `verticalScrollbar` 与 `horizontalScrollbar`（原版 71 处）；
  - `injectOptionTemplates` 优先注入名称含 `option` 的列表，避免污染无关列表。
- **`guiPreviewLoader.ts`**：
  - 修复 `invalidateGfx` 按文件路径前缀过滤精灵名缓存键导致永远无法失效的 bug（改为直接清空索引触发重载）；
  - 修复 `buildSpriteIndex` 原版反向覆盖 mod 同名精灵的问题（反转传入顺序以保证 mod 优先覆盖原版）；
  - 贴图路径解析接入 `resolveCaseInsensitivePath`。

### 3. GUI 九宫格、布局与预览渲染
- **`guiVisuals.ts`**：修复 `corneredTileSpriteType` 九宫格**右中切片**绘制坐标误写为右下角（`dw - dr, dh - db, dr, db` → `dw - dr, dt, dr, dch`）的缺陷。
- **`guiLayout.ts`**：补全 `CENTERED_UP_BY_LINE` 锚点、导出 `computeGridSlotOffset()` 与 `DEFAULT_GUI_TEXT_COLORS`。
- **`guiPreview.ts`**：
  - 修复 `margin` 误偏移容器自身位置的问题（改为留白作用于内部子元素）；
  - `background` 复用九宫格与多帧切分逻辑；
  - 支持大写 `format`（如 `CENTER` / `RIGHT`）、`vertical_alignment`、`text_color_code`、按钮 `buttonText` 渲染与 `iconType.mirror = yes` 水平镜像；
  - 补充 `progressbartype` 双层进度条预览、`pieChartType` 饼图扇区预览、`gridBoxType` 网格排布与 `OverlappingElementsBoxType` 间距排布；
  - 复用 `computeGuiCanvasSize()` 消除重复画布尺寸逻辑。

### 4. 全仓库 `interface/*.gfx`（及顺带模型 `pdxmesh` `.gfx`）解析修复
- **`solarSystemPanel.ts`**：`_buildSpriteIndex` 反转传入顺序（`gfxContents.reverse()`），修复原版反向覆盖 mod 同名精灵的问题。
- **`shipDesignSprites.ts`**：补齐 `piecharttype` 精灵块与 `textureFile2`/`textureFile1` 进度条贴图回退。
- **`graphicsFeatures.ts`**：`ImageHoverProvider` 与 `parseGfxFile` 统一剥离引号外行内 `#` 注释；支持 `textureFile1/2`、`masking_texture` 与含空格引号路径；仅在精灵顶层读取名称与主贴图，防止 `animation` 子块覆写；大括号计数跳过引号内字符。
- **`workspaceSymbolParser.ts`**：`inferAssetKind` 改为大小写不敏感并覆盖全部 8 类精灵；`toAssetPropertyReference` 补齐 `textureFile1/2`、`masking_texture`、`texture_diffuse/normal/specular/wpo`。
- **`entityAssetParser.ts`**：支持大小写不敏感解析 `pdxmesh`/`meshsettings`/`animation`，补读 `texture_wpo`（原版 79 处）与 `cull_distance`（原版 105 处），并将 `clone` 继承升级为带环路检测的多层递归继承。

## 未覆盖与实机边界
- 尚未进入 VS Code 实机打开 `.gui` 预览验证九宫格、网格、进度条及滚动条显示效果；
- `if_resolution` / `if_scaled_resolution` 的规则层与 Webview 动态分辨率覆写均已实现；每次渲染使用 `resolveElementForResolution` 解析当前逻辑／缩放分辨率，切换分辨率不会改写源文件；
- 复杂动态运行期内容（如脚本化 `text` 本地化插值、真实 `progressbartype` shader 渲染及 3D `portraitType` 肖像合成）不在静态 GUI 预览器范围内。
