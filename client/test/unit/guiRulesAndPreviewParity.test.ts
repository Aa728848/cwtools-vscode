import { expect } from 'chai';
import * as fs from 'fs';
import * as path from 'path';
import { parseGuiFile, parseGuiGfxFile, buildEntityGraph, parseGfxFile } from 'cwtools-shared/editors';
import {
    computeGridSlotOffset,
    computeInnerBounds,
    computeOverlapSlotOffsets,
    computeTopLeft,
    DEFAULT_GUI_TEXT_COLORS,
    effectiveSize,
    resolveElementForResolution,
    resolvePosition,
} from '../../webview/guiLayout';

describe('GUI rules, parser, layout, and preview parity', () => {
    const root = path.resolve(__dirname, '../../..');

    it('fixes nine-slice right-middle slice destination coordinates in guiVisuals.ts', () => {
        const src = fs.readFileSync(path.join(root, 'client/webview/guiVisuals.ts'), 'utf8');
        expect(src).to.include('ctx.drawImage(img, sw - sr, st, sr, sch, dw - dr, dt, dr, dch);');
        expect(src).to.not.include('ctx.drawImage(img, sw - sr, st, sr, sch, dw - dr, dh - db, dr, db);');
    });

    it('fixes invalidateGfx and mod-over-vanilla sprite precedence in guiPreviewLoader.ts', () => {
        const src = fs.readFileSync(path.join(root, 'client/extension/guiPreviewLoader.ts'), 'utf8');
        expect(src).to.include('this.spriteIndexCache = null;');
        expect(src).to.include('buildSpriteIndex(contents.reverse())');
        expect(src).to.include('resolveCaseInsensitivePath');
    });

    it('fixes gui_types.cwt, sprites.cwt, and bitmapfonts.cwt rule bugs', () => {
        const guiCwt = fs.readFileSync(path.join(root, 'submodules/cwtools-stellaris-config/config/interface/gui_types.cwt'), 'utf8').replace(/\r\n/g, '\n');
        const sprCwt = fs.readFileSync(path.join(root, 'submodules/cwtools-stellaris-config/config/interface/sprites.cwt'), 'utf8').replace(/\r\n/g, '\n');
        const bmpCwt = fs.readFileSync(path.join(root, 'submodules/cwtools-stellaris-config/config/interface/bitmapfonts.cwt'), 'utf8').replace(/\r\n/g, '\n');

        expect(guiCwt).to.not.include('show_sound = "select_click"');
        expect(guiCwt).to.include('show_sound = <sound_effect>');
        expect(guiCwt).to.include('alias[gui_localisation:pdx_disabled_tooltip] = scalar');
        expect(guiCwt).to.include('LOWER_CENTER');

        const smoothMatches = guiCwt.match(/^\s*smoothstep\s*$/gm) ?? [];
        expect(smoothMatches).to.have.length(1);

        expect(sprCwt).to.include('subtype[portrait]');
        expect(sprCwt).to.include('colour[rgb]');
        expect(sprCwt).to.include('## cardinality = 1..inf\n\t\t\tint');

        expect(bmpCwt).to.include('## cardinality = 1..inf\n\t\tenum[font_languages]');
        expect(bmpCwt).to.include('textcolors = {\n\t## cardinality = 1..inf');
    });

    it('parses mixed-case sprite/progressbar/piechart definitions and progress texture fallbacks', () => {
        const sprites = parseGuiGfxFile(`
            spriteTypes = {
                SpriteType = { name = "GFX_mixed" texturefile = "gfx/a.dds" default_frame = 2 }
                progressbarType = {
                    name = "GFX_bar"
                    textureFile1 = "gfx/bar_empty.dds"
                    textureFile2 = "gfx/bar_full.dds"
                    horizontal = yes
                    effectFile = "gfx/FX/progress.shader"
                }
                pieChartType = { name = "GFX_pie" size = 122 }
            }
        `);
        expect(sprites).to.have.length(3);
        expect(sprites[0]!.spriteDefType).to.equal('spriteType');
        expect(sprites[0]!.default_frame).to.equal(2);
        expect(sprites[1]!.spriteDefType).to.equal('progressbartype');
        expect(sprites[1]!.texturefile).to.equal('gfx/bar_full.dds');
        expect(sprites[1]!.horizontal).to.equal(true);
        expect(sprites[2]!.spriteDefType).to.equal('pieChartType');
        expect(sprites[2]!.pieSize).to.equal(122);
    });

    it('evaluates @var = @[ expr ], keeps extendedScrollbarType children, and injects verticalScrollbar', () => {
        const spriteIndex = new Map([
            ['GFX_mixed', { name: 'GFX_mixed', texturefile: 'gfx/a.dds', spriteDefType: 'spriteType', default_frame: 2 }],
        ]);
        const els = parseGuiFile(`
            @base = 20
            @off = @[ @base + 15 ]
            guiTypes = {
                extendedScrollbarType = {
                    name = "my_vscroll"
                    position = { x = 0 y = 0 }
                    size = { width = 18 height = 18 }
                    track = { name = "Track" quadTextureSprite = "GFX_mixed" }
                    slider = { name = "Slider" quadTextureSprite = "GFX_mixed" }
                }
                containerWindowType = {
                    name = "root"
                    position = { x = @off y = 10 }
                    size = { width = 300 height = 200 }
                    verticalScrollbar = "my_vscroll"
                    iconType = { name = "ic" spriteType = "GFX_mixed" }
                }
            }
        `, spriteIndex);
        expect(els).to.have.length(1);
        const rootEl = els[0]!;
        expect(rootEl.position.x).to.equal(35);
        const icon = rootEl.children.find(c => c.name === 'ic');
        expect(icon?.frame).to.equal(2);
        const sb = rootEl.children.find(c => c.type === 'extendedScrollbarType');
        expect(sb).to.exist;
        expect(sb!.children.map(c => c.type)).to.include.members(['track', 'slider']);
    });

    it('computes grid slot offsets, CENTERED_UP_BY_LINE anchor, and exposes text color codes', () => {
        const tl = computeTopLeft(1000, 500, 100, 40, 'CENTERED_UP_BY_LINE', 'CENTER', 0, 0, false);
        expect(tl.x).to.equal(450);
        expect(tl.y).to.equal(-20);

        expect(computeGridSlotOffset(3, 50, 40, 2, 0, true)).to.deep.equal({ x: 50, y: 40 });
        expect(computeGridSlotOffset(3, 50, 40, 0, 2, false)).to.deep.equal({ x: 50, y: 40 });
        expect(DEFAULT_GUI_TEXT_COLORS['H']).to.equal('#fbaa29');
    });

    it('parses texture_wpo, cull_distance, mixed-case pdxmesh, and multi-level clone inheritance', () => {
        const meshes = parseGfxFile(`
            objectTypes = {
                PdxMesh = {
                    name = "test_mesh"
                    file = "gfx/models/test.mesh"
                    cull_distance = 9999
                    MeshSettings = {
                        name = "hull"
                        texture_wpo = "gfx/models/wpo.dds"
                        shader = "PdxMeshWPO"
                    }
                }
            }
        `);
        expect(meshes).to.have.length(1);
        expect(meshes[0]!.cullDistance).to.equal(9999);
        expect(meshes[0]!.meshSettings[0]!.textureWpo).to.equal('gfx/models/wpo.dds');

        const graph = buildEntityGraph(
            [{
                path: 'a.asset',
                content: `
                    entity = { name = "base_ent" pdxmesh = "test_mesh" scale = 2.5 }
                    entity = { name = "mid_ent" clone = "base_ent" }
                    entity = { name = "leaf_ent" clone = "mid_ent" }
                `,
            }],
            [{
                path: 'a.gfx',
                content: 'objectTypes = { pdxmesh = { name = "test_mesh" file = "gfx/models/test.mesh" } }',
            }],
        );
        expect(graph.entities.get('leaf_ent')?.pdxmesh).to.equal('test_mesh');
        expect(graph.entities.get('leaf_ent')?.scale).to.equal(2.5);
    });

    it('guards interface .gfx parsing across solarSystemPanel, shipDesignSprites, graphicsFeatures, and workspaceSymbolParser', () => {
        const solarSrc = fs.readFileSync(path.join(root, 'client/extension/solarSystemPanel.ts'), 'utf8');
        expect(solarSrc).to.include('buildSpriteIndex(gfxContents.reverse())');

        const shipSpritesSrc = fs.readFileSync(
            path.join(root, 'submodules/cwtools-mcp/packages/cwtools-node/src/hosts/shipDesignSprites.ts'),
            'utf8',
        );
        expect(shipSpritesSrc).to.include("'piecharttype'");
        expect(shipSpritesSrc).to.include("definitionString(block.fields, 'textureFile2')");

        const gfxFeatSrc = fs.readFileSync(path.join(root, 'client/extension/graphicsFeatures.ts'), 'utf8');
        expect(gfxFeatSrc).to.include('const searchable = lineText.slice(0, findCommentStartOutsideQuotes(lineText));');
        expect(gfxFeatSrc).to.include('\\btexturefile[12]?\\s*=');
        expect(gfxFeatSrc).to.not.include('(?:texturefile[12]?|masking_texture)');

        const symSrc = fs.readFileSync(path.join(root, 'client/extension/indexing/workspaceSymbolParser.ts'), 'utf8');
        expect(symSrc).to.include("case 'piecharttype':");
        expect(symSrc).to.include('texture_wpo');
    });

    it('matches 4.6 engine layout semantics for nested CENTER anchors, truncation, margin, and percentage position', () => {
        // 不再使用错误的屏幕中心投射：传入旧第 10 参数也被忽略，严格以直接父内框为准
        const nested = computeTopLeft(400, 300, 100, 50, 'CENTER', 'CENTER', 0, 0, false, { x: 999, y: 999 });
        expect(nested).to.deep.equal({ x: 150, y: 125 });

        // 半值向零取整（对齐 C++ `(int)(size * 0.5)`）
        const odd = computeTopLeft(101, 51, 21, 11, 'CENTER', 'CENTER', 0, 0, false);
        expect(odd).to.deep.equal({ x: 40, y: 20 });

        // 解析百分比 position / margin 与控件级 borderSize
        const parsed = parseGuiFile(`
            guiTypes = {
                containerWindowType = {
                    name = "panel"
                    size = { width = 400 height = 200 }
                    margin = { top = 10% bottom = 10 left = 20 right = 5% }
                    position = { x = 50% y = -25% }
                    instantTextBoxType = {
                        name = "label"
                        size = { width = 999 height = 999 }
                        maxWidth = 180
                        maxHeight = 40
                        borderSize = { x = 6 y = 4 }
                    }
                }
            }
        `, new Map());
        const panel = parsed[0]!;
        expect(panel.positionPercentX).to.equal(true);
        expect(panel.positionPercentY).to.equal(true);
        expect(resolvePosition(panel, 1000, 500)).to.deep.equal({ x: 500, y: -125 });

        // margin 不缩减容器自身外框尺寸
        expect(effectiveSize(panel)).to.deep.equal({ w: 400, h: 200 });
        expect(computeInnerBounds(400, 200, panel.margin, panel.marginPercent)).to.deep.equal({
            left: 20, top: 20, right: 20, bottom: 10, width: 360, height: 170,
        });

        // instantTextBoxType 忽略 size，仅使用 maxWidth / maxHeight，并保留控件级 textBorderSize
        const label = panel.children[0]!;
        expect(label.textBorderSize).to.deep.equal({ x: 6, y: 4 });
        expect(effectiveSize(label)).to.deep.equal({ w: 180, h: 40 });
    });

    it('applies if_resolution / if_scaled_resolution overrides in source order, sprite SetSize rules, vertical frames, and overlap compression', () => {
        const spriteIndex = new Map([
            ['GFX_btn_1080', { name: 'GFX_btn_1080', texturefile: 'gfx/btn1080.dds', spriteDefType: 'spriteType' }],
            ['GFX_btn_1440', { name: 'GFX_btn_1440', texturefile: 'gfx/btn1440.dds', spriteDefType: 'spriteType' }],
            ['GFX_tile_btn', { name: 'GFX_tile_btn', texturefile: 'gfx/tile.dds', spriteDefType: 'corneredTileSpriteType', borderSize: { x: 8, y: 8 } }],
            ['GFX_vert', { name: 'GFX_vert', texturefile: 'gfx/vert.dds', spriteDefType: 'spriteType', noOfFrames: 4, horizontal: false }],
        ]);
        const els = parseGuiFile(`
            guiTypes = {
                buttonType = {
                    name = "btn_plain"
                    position = { x = 10 y = 20 }
                    size = { width = 575 height = 203 }
                    quadTextureSprite = "GFX_btn_1080"
                    if_scaled_resolution = {
                        min_height = 1440
                        position = { x = 25 y = 30 }
                        size = { width = 200 height = 50 }
                        quadTextureSprite = "GFX_btn_1440"
                    }
                }
                buttonType = {
                    name = "btn_tile"
                    size = { width = 240 height = 64 }
                    quadTextureSprite = "GFX_tile_btn"
                }
                buttonType = {
                    name = "btn_shadowed"
                    size = { x = 462 y = 140 }
                    position = { x = 13 y = 220 }
                    if_scaled_resolution = {
                        min_height = 1440
                        position = { x = 17 y = 255 }
                        size = { width = 575 height = 203 }
                        spriteType = "GFX_btn_1440"
                    }
                    spriteType = "GFX_btn_1080"
                }
                iconType = {
                    name = "ic_vert"
                    size = { width = 999 height = 999 }
                    spriteType = "GFX_vert"
                }
            }
        `, spriteIndex);
        const btn = els[0]!;
        btn.textureWidth = 462;
        btn.textureHeight = 140;
        // 4.6 源码（CSprite 继承空操作 CGraphicalObject::SetSize）：普通 spriteType 按钮保持单帧贴图尺寸，不被 size 拉伸
        expect(effectiveSize(btn)).to.deep.equal({ w: 462, h: 140 });
        const btn1080 = resolveElementForResolution(btn, 1920, 1080);
        expect(btn1080.position).to.deep.equal({ x: 10, y: 20 });
        expect(btn1080.spriteKey).to.equal('GFX_btn_1080');
        const btn1440 = resolveElementForResolution(btn, 2560, 1440);
        expect(btn1440.position).to.deep.equal({ x: 25, y: 30 });
        expect(btn1440.size).to.deep.equal({ width: 200, height: 50 });
        expect(btn1440.spriteKey).to.equal('GFX_btn_1440');

        // corneredTileSpriteType（CCorneredTileSprite::SetSize）响应按钮显式正 size
        const tileBtn = els[1]!;
        tileBtn.textureWidth = 64;
        tileBtn.textureHeight = 64;
        expect(effectiveSize(tileBtn)).to.deep.equal({ w: 240, h: 64 });

        // 条件块后方的同名普通 spriteType 在 1440p 下同样覆写回小图，且小图不被 575x203 size 拉伸
        const shadowedBtn = els[2]!;
        shadowedBtn.textureWidth = 462;
        shadowedBtn.textureHeight = 140;
        const shadowed1440 = resolveElementForResolution(shadowedBtn, 2560, 1440);
        expect(shadowed1440.position).to.deep.equal({ x: 17, y: 255 });
        expect(shadowed1440.spriteKey).to.equal('GFX_btn_1080');
        expect(effectiveSize(shadowed1440)).to.deep.equal({ w: 462, h: 140 });
        expect(shadowedBtn.resolutionRules![0]!.shadowedKeys).to.deep.equal(['sprite']);

        // iconType 忽略 size，且垂直多帧贴图按高度除以 noOfFrames
        const ic = els[3]!;
        ic.textureWidth = 64;
        ic.textureHeight = 256;
        expect(effectiveSize(ic)).to.deep.equal({ w: 64, h: 64 });

        // OverlappingElementsBoxType 压缩步距与 left / center / right 对齐
        const sizes = [{ w: 28, h: 28 }, { w: 28, h: 28 }, { w: 28, h: 28 }];
        expect(computeOverlapSlotOffsets(200, 28, sizes, 'horizontal', 'LEFT', 1)).to.deep.equal([
            { x: 0, y: 0 }, { x: 29, y: 0 }, { x: 58, y: 0 },
        ]);
        expect(computeOverlapSlotOffsets(60, 28, sizes, 'horizontal', 'LEFT', 1)).to.deep.equal([
            { x: 0, y: 0 }, { x: 16, y: 0 }, { x: 32, y: 0 },
        ]);
        expect(computeOverlapSlotOffsets(100, 28, sizes, 'horizontal', 'CENTER', 0)).to.deep.equal([
            { x: 8, y: 0 }, { x: 36, y: 0 }, { x: 64, y: 0 },
        ]);
        expect(computeOverlapSlotOffsets(100, 28, sizes, 'horizontal', 'RIGHT', 0)).to.deep.equal([
            { x: 72, y: 0 }, { x: 44, y: 0 }, { x: 16, y: 0 },
        ]);
    });

    it('property-checks sequential CReader equivalence for interleaved plain properties and resolution branches', () => {
        // 确定性属性测试：任意普通属性与 if_scaled_resolution 块交替出现时，parseGuiFile + resolveElementForResolution
        // 必须与模拟引擎 CReader 逐行顺序求值在 1080p / 1440p / 2160p 下完全一致
        type Step =
            | { kind: 'plain'; x: number; mw?: number }
            | { kind: 'cond'; minH: number; x?: number; mw?: number };
        const programs: Step[][] = [
            [{ kind: 'cond', minH: 1440, x: 45, mw: 515 }, { kind: 'plain', x: 31, mw: 416 }],
            [{ kind: 'plain', x: 10, mw: 100 }, { kind: 'cond', minH: 1440, x: 20, mw: 200 }, { kind: 'plain', x: 30 }, { kind: 'cond', minH: 2160, x: 40 }],
            [{ kind: 'plain', x: 5, mw: 50 }, { kind: 'cond', minH: 1440, x: 15 }, { kind: 'cond', minH: 1440, x: 25, mw: 250 }, { kind: 'plain', x: 35, mw: 350 }, { kind: 'cond', minH: 1440, mw: 450 }],
            [{ kind: 'cond', minH: 1080, x: 12, mw: 120 }, { kind: 'cond', minH: 1440, x: 24 }, { kind: 'plain', x: 18 }],
        ];
        const heights = [1080, 1440, 2160];
        for (const steps of programs) {
            const body = steps.map(s => {
                if (s.kind === 'plain') {
                    return `position = { x = ${s.x} y = 5 }` + (s.mw !== undefined ? `\nmaxWidth = ${s.mw}` : '');
                }
                const lines = [`min_height = ${s.minH}`];
                if (s.x !== undefined) lines.push(`position = { x = ${s.x} y = 5 }`);
                if (s.mw !== undefined) lines.push(`maxWidth = ${s.mw}`);
                return `if_scaled_resolution = {\n${lines.join('\n')}\n}`;
            }).join('\n');
            const parsed = parseGuiFile(`guiTypes = { instantTextBoxType = { name = "t"\n${body}\n} }`, new Map())[0]!;
            for (const h of heights) {
                let expectedX = 0;
                let expectedMw: number | undefined;
                for (const s of steps) {
                    if (s.kind === 'plain') {
                        expectedX = s.x;
                        if (s.mw !== undefined) expectedMw = s.mw;
                    } else if (h >= s.minH) {
                        if (s.x !== undefined) expectedX = s.x;
                        if (s.mw !== undefined) expectedMw = s.mw;
                    }
                }
                const actual = resolveElementForResolution(parsed, 2560, h);
                expect(actual.position.x, `height=${h}`).to.equal(expectedX);
                expect(actual.maxWidth, `height=${h}`).to.equal(expectedMw);
            }
        }
    });

    it('wires masking_texture, portraitType rendering, and resolution-resolved visual capture', () => {
        const visualsSrc = fs.readFileSync(path.join(root, 'client/webview/guiVisuals.ts'), 'utf8');
        expect(visualsSrc).to.include('applyGuiMaskStyles');
        expect(visualsSrc).to.include('applyGuiPortraitPlaceholder');
        expect(visualsSrc).to.include('maskImage');

        const captureSrc = fs.readFileSync(path.join(root, 'client/webview/guiVisualCapture.ts'), 'utf8');
        expect(captureSrc).to.include('captureMaskSource');
        expect(captureSrc).to.include("destination-in");
        expect(captureSrc).to.include('drawPortraitPlaceholder');

        const previewSrc = fs.readFileSync(path.join(root, 'client/webview/guiPreview.ts'), 'utf8');
        expect(previewSrc).to.include('applyGuiPortraitPlaceholder(div, eff)');
        expect(previewSrc).to.include('const eff = resolveElementForResolution(el, currentScreenW, currentScreenH);\n                const position = getElementCanvasPos(el);');
    });

    it('uses non-layout outlines, PNG IHDR dimensions, and unified gfx cache invalidation', () => {
        const css = fs.readFileSync(path.join(root, 'client/webview/guiPreview.css'), 'utf8');
        expect(css).to.match(/\.el\s*\{[^}]*border:\s*0 solid;[^}]*outline:\s*1px solid;/);
        expect(css).to.match(/\.card-body\s*\{[^}]*border:\s*0;[^}]*outline:\s*1px dashed/);
        expect(css).to.not.match(/\.el-text\s*\{[^}]*top:\s*12px;/);

        const loaderSrc = fs.readFileSync(path.join(root, 'client/extension/guiPreviewLoader.ts'), 'utf8');
        expect(loaderSrc).to.include('readPngDimensions');
        expect(loaderSrc).to.include('resolutionRules');

        const panelSrc = fs.readFileSync(path.join(root, 'client/extension/guiPanel.ts'), 'utf8');
        expect(panelSrc).to.include('this._loader.invalidateGfx(uri);');

        const previewSrc = fs.readFileSync(path.join(root, 'client/webview/guiPreview.ts'), 'utf8');
        expect(previewSrc).to.not.include('childAnchorOverride');
        expect(previewSrc).to.not.include('el.position.x + marginLeft');
    });
});
