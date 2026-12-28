# LSP 与编码系统核对及修复（2026-12-29）

## 子模块 `submodules/cwtools`

1. **`CWTools/Game/FileManager.fs`、`CWTools/Game/Game.fs`**
   - 给 `FileManager` 增加可选参数 `?fallbackEncoding` 并在 `Game.fs` 传入 `fallbackencoding`，使启动全量扫描与增量读盘（`readTextWithDeclaredEncoding`）保持一致：优先严格按 UTF-8 读取，失败再回退 Windows-1252，避免老 mod 含 1252 字节的文件在启动时被静默替换为乱码。
2. **`CWTools/Parser/CKParser.fs`**
   - `parseFile` 与 `parseEventFile` 改为优先按严格 UTF-8 读取（同时兼容带/不带 BOM），遇非法 UTF-8 字节再回退 Windows-1252，解决 UTF-8 脚本（含中文注释或 BOM）被错按 1252 解码的问题。
3. **`CWTools/Validation/Stellaris/STLLocalisationString.fs`**
   - `checkFileEncoding` 确认完整读出 3 字节 UTF-8 BOM 并校验正文为合法 UTF-8，且将错误定位行号从 `0` 修正为 1 基行号 `1`。
   - `checkLocFileName` 改为文件名后缀匹配语言标签（避免 `my_l_english_patch_l_simp_chinese.yml` 先命中子串误报不匹配），剥离文件头行内注释与 BOM，并补齐 `l_default` 支持。
4. **`CWTools/Localisation/YAMLLocalisationParser.fs`**
   - `YAMLLocalisationService` 目录加载器改为递归扫描 `SearchOption.AllDirectories`、仅读取 `.yml` 文件，并按普通文件在前、`replace/` 在后的顺序排序，保证 `replace/` 覆盖语义正确。
5. **`CWToolsTests/LocalisationValidationTests.fs`**
   - 新增 4 项回归测试：BOM 后非法 UTF-8 拦截与行号校验、后缀语言匹配与 `l_default` 头、`CKParser.parseFile` 读取带 BOM 中文注释脚本、本地化目录递归加载过滤 `.yml` 与 `replace/` 覆盖顺序。

## 主仓 `cwtools-vscode`

1. **`src/LSP/Ser.fs`**
   - `Uri` 反序列化保留百分号编码（不再先调用 `Uri.UnescapeDataString`），避免路径中 `%23` / `%25` / `%3F` 被提前解码后误截断为 fragment/query。
   - 公开 `escapeStr` 供错误响应复用。
2. **`src/LSP/LanguageServer.fs`**
   - `respondRequestError` 对错误消息进行 JSON 字符串转义，防止消息中的 Windows 路径反斜杠、引号或换行破坏 JSON-RPC 帧。
3. **`src/LSP/DocumentStore.fs`**
   - 修复 `getTextAtPosition` 在第 0 列单字符词（如 `x = 1`）上误返回空串的缺陷。
4. **`src/LSP/Tokenizer.fs`**
   - `parseHeader` 改为大小写不敏感匹配 `Content-Length:` 并允许冒号后任意空白。
5. **`src/Main/InlineScriptExpansion.fs`、`src/Main/Program.fs`**
   - `templateLookupFromEntities` 支持可选 `tryReadOpenDocument`，在两处调用点接入 `docs.GetTextByPath`，优先使用编辑器中未保存的 `inline_script` 内容，回退时显式使用 UTF-8 读取。

## 验证结果

- `dotnet build src/Main/Main.fsproj -c Debug --nologo`：0 警告 0 错误（含 `LSP.fsproj`、`CWTools.fsproj`）。
- `CWToolsTests` 全量测试通过：412 通过、2 跳过（vanilla 4.4.6 shader 基线）、0 失败。
- 未覆盖边界：尚未重新打包发布版 `release/bin/server` 二进制，亦未在 VS Code 实机扩展宿主与《群星》本体中联调验证。
