import { expect } from 'chai';
import * as fs from 'fs';
import * as path from 'path';
import { parseGuiFile, parseGuiGfxFile, buildEntityGraph, parseGfxFile } from 'cwtools-shared/editors';
import { computeGridSlotOffset, computeTopLeft, DEFAULT_GUI_TEXT_COLORS } from '../../webview/guiLayout';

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
        const guiCwt = fs.readFileSync(path.join(root, 'submodules/cwtools-stellaris-config/config/interface/gui_types.cwt'), 'utf8');
        const sprCwt = fs.readFileSync(path.join(root, 'submodules/cwtools-stellaris-config/config/interface/sprites.cwt'), 'utf8');
        const bmpCwt = fs.readFileSync(path.join(root, 'submodules/cwtools-stellaris-config/config/interface/bitmapfonts.cwt'), 'utf8');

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
        expect(gfxFeatSrc).to.include('(?:texturefile[12]?|masking_texture)');

        const symSrc = fs.readFileSync(path.join(root, 'client/extension/indexing/workspaceSymbolParser.ts'), 'utf8');
        expect(symSrc).to.include("case 'piecharttype':");
        expect(symSrc).to.include('texture_wpo');
    });
});
