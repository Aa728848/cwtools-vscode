# Agent Note: Entity Preview 跨目录解析 mesh 内嵌材质贴图

Status: implemented

## Problem

Kuat Ancient Empire 的 `gfx/models/ships/Impellor` 只有光圈贴图 `blue*.dds`、`lighter.dds`，主体材质在 `.mesh` 中却只保存裸文件名，例如 `shang_ke1_Base_color.dds`、`Normal` 与 `_spec`。这些文件实际位于兄弟目录 `Compellor/sourceimages/<零件>/`。

Entity Preview 原先只给模型同目录树登记裸文件名；`_buildTextureMap` 扫描 `gfx/models` 时只登记相对路径。Webview 的 `resolveMeshTextureUri` 虽支持按 basename 回退，映射中没有跨目录的 basename，因此光圈有材质而主体退化为灰色。

## Decision

1. `client/extension/entityTextureIndex.ts` 定义 `TextureBasenameBinding`、`recordTextureBasename`、`claimedTextureKeys` 与 `mergeTextureBasenames`，按折叠大小写的 basename 维护候选；同一搜索根内后扫描到的候选胜出。
2. `entityPanel.ts` 的全局贴图扫描先排序目录项，再在写入根相对路径的同时记录 basename。每个搜索根扫描结束后合并一次，已有本地别名与更早的高优先级根已占用的 key 不覆盖；因此模型同目录优先于跨目录，Mod 根优先于工作区与游戏根。
3. 扫描仍保持原有 `gfx/models` 范围与全局限额；未修改或复制模组资源。

## Alternatives considered

- **把 `_scanMeshDirTextures` 扩大到整个 `gfx` 或 `gfx/models`**：否决。这个递归辅助原本服务模型目录且没有全局限额，每次预览都遍历全部图片会造成无界扫描与歧义覆盖。
- **删除限额以收录所有原版贴图**：否决。预览不应为了裸文件名回退而遍历完整游戏目录；现有 Mod 根扫描在限额内已收录所需贴图。
- **同名 basename 无条件后写覆盖**：否决。会覆盖模型同目录的光圈材质，还可能让后扫描的原版根遮蔽 Mod 根。
- **改写或复制 Mod 贴图到 Impellor**：否决。资源缺失只是探测结果，不应改变用户模组来适配预览器。

## Consequences

- 只写裸文件名的内嵌材质现在能从 `gfx/models` 其他目录解析到贴图；显式根相对路径与模型同目录裸名保持更高优先级。
- 多个不同目录含有同名文件时无法从裸文件名唯一还原作者意图；实现选择排序遍历中同一根内最后一个候选，并让该选择跨根稳定。仓库内回归测试钉住同根先后、大小写、Mod/原版优先与本地保护。
- 只在 Entity Preview 宿主扫描中接线；共享解析器 `resolveMeshTextureUri` 与模组内容无需改动。
