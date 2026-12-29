import { expect } from 'chai';
import * as fs from 'fs';
import * as path from 'path';
import { classifyShader, buildGeometry } from '../../webview/entityModelRuntime';
import { ParticleSystemSim, TRAIL_HISTORY_POINTS } from '../../webview/particleSimulation';
import { parseSolarSystemFile } from '../../extension/solarSystemParser';
import { parseAssetFile } from '../../extension/entityAssetParser';

function loadWorldgfxPresets() {
    const moduleLoader = require('module') as { _load: (id: string, parent: unknown, isMain: boolean) => unknown };
    const orig = moduleLoader._load;
    const vscodeStub = {
        window: {
            createOutputChannel: () => ({ appendLine: () => undefined, show: () => undefined, dispose: () => undefined }),
            showErrorMessage: () => undefined,
        },
    };
    moduleLoader._load = (id, parent, isMain) => id === 'vscode' ? vscodeStub : orig(id, parent, isMain);
    try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        return require('../../extension/worldgfxPresets') as typeof import('../../extension/worldgfxPresets');
    } finally {
        moduleLoader._load = orig;
    }
}

describe('3D shaders, bloom, particles, and solar parity extensions', () => {
    const root = path.resolve(__dirname, '../../..');

    it('fixes AstralRift uniform casing and wires uv1 and emissive lerp', () => {
        const src = fs.readFileSync(path.join(root, 'client/webview/pdxShaderInjections/astralRift.ts'), 'utf8');
        expect(src).to.include('uniform float uSparkleUVAnimationSpeed;');
        expect(src).to.include('shader.uniforms.uSparkleUVAnimationSpeed = uniforms.sparkleUvAnimationSpeed');
        expect(src).to.not.include('shader.uniforms.uSparkleUvAnimationSpeed');
        expect(src).to.include('USE_UV1');
        expect(src).to.include('astralEmissive');
    });

    it('classifies gravity snare, ship FX, planet FX, WPO, and erosion shaders', () => {
        expect(classifyShader('PdxMeshGravitySnare')).to.equal('gravitySnare');
        expect(classifyShader('PdxMeshShipFlow')).to.equal('shipFx');
        expect(classifyShader('PdxMeshShipFlowCloakedSkinned')).to.equal('shipFx');
        expect(classifyShader('PdxMeshShipDiffuseEmissiveNoise')).to.equal('shipFx');
        expect(classifyShader('PdxMeshGasGiant')).to.equal('planetFx');
        expect(classifyShader('PdxMeshMoltenPlanet')).to.equal('planetFx');
        expect(classifyShader('PdxMeshClouds')).to.equal('planetFx');
        expect(classifyShader('PdxMeshRingworldClouds')).to.equal('planetFx');
        expect(classifyShader('PdxMeshPlanet')).to.equal('planetFx');
        expect(classifyShader('PdxMeshTerra')).to.equal('planetFx');
        expect(classifyShader('PdxMeshAsteroid')).to.equal('planetFx');
        expect(classifyShader('PdxMeshWPO')).to.equal('wpo');
        expect(classifyShader('PdxMeshHologramWPO')).to.equal('wpo');
        expect(classifyShader('PdxMeshAlphaAnimateUVErosion')).to.equal('erosion');
        expect(classifyShader('PdxMeshTerraAlphaTest')).to.equal('erosion');
    });

    it('uploads uv1 and uv2 attributes in buildGeometry', () => {
        const geo = buildGeometry({
            name: 'test',
            positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
            normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
            uvs: [
                new Float32Array([0, 0, 1, 0, 0, 1]),
                new Float32Array([0.1, 0.2, 0.3, 0.4, 0.5, 0.6]),
                new Float32Array([0.9, 0.8, 0.7, 0.6, 0.5, 0.4]),
            ],
            indices: new Uint16Array([0, 1, 2]),
            material: { shader: 'PdxMeshAstralRift' },
        });
        expect(geo.getAttribute('uv')).to.exist;
        expect(geo.getAttribute('uv1')).to.exist;
        expect(geo.getAttribute('uv2')).to.exist;
        expect((geo.getAttribute('uv1').array as Float32Array)[2]).to.be.closeTo(0.3, 1e-5);
        geo.dispose();
    });

    it('parses worldgfx bloom and HDR parameters and clamps bloom pass values', () => {
        const { parseWorldGfxFile } = loadWorldgfxPresets();
        const preset = parseWorldGfxFile(`
            gfx_settings = {
                world = test_star
                bright_threshold = 0.95
                bloom_width = 2.0
                bloom_scale = 0.95
                emissive_bloom_strength = 0.6
                hdr_min_adjustment = 0.08
                hdr_max_adjustment = 0.2
                hdr_adjustment_speed = 4
            }
        `, 'test.txt');
        expect(preset).to.not.equal(null);
        expect(preset!.brightThreshold).to.equal(0.95);
        expect(preset!.bloomWidth).to.equal(2.0);
        expect(preset!.bloomScale).to.equal(0.95);
        expect(preset!.emissiveBloomStrength).to.equal(0.6);
        expect(preset!.hdrMinAdjustment).to.equal(0.08);
        expect(preset!.hdrMaxAdjustment).to.equal(0.2);
        expect(preset!.hdrAdjustmentSpeed).to.equal(4);

        const skyboxSrc = fs.readFileSync(path.join(root, 'client/webview/skyboxEnvironment.ts'), 'utf8');
        expect(skyboxSrc).to.include('export function computeWorldBloomParams');
        expect(skyboxSrc).to.include('new UnrealBloomPass(');
        expect(skyboxSrc).to.include('new RenderPass(');
        expect(skyboxSrc).to.include('new OutputPass()');
        // LutGradeShader 必须兼容 ShaderPass 默认 GLSL 1.00，禁止使用 GLSL 3.00 sampler3D/texture()
        const lutBlock = skyboxSrc.slice(skyboxSrc.indexOf('const LutGradeShader'), skyboxSrc.indexOf('function lruSet'));
        expect(lutBlock).to.include('uniform sampler2D lutMap;');
        expect(lutBlock).not.to.include('sampler3D');
        expect(lutBlock).not.to.match(/\btexture\s*\(/);

        // 粒子顶点着色器 attribute 数（含 Three.js 内建 position / uv）不得超过 WebGL 下限 MAX_VERTEX_ATTRIBS=16
        const particleSrc = fs.readFileSync(path.join(root, 'client/webview/particleRenderer.ts'), 'utf8');
        for (const shaderName of ['QUAD_VERTEX_SHADER', 'TRAIL_VERTEX_SHADER']) {
            const match = particleSrc.match(new RegExp(`const ${shaderName} = \`([\\s\\S]*?)\`;`));
            expect(match, `${shaderName} should exist`).to.not.equal(null);
            const declaredAttrs = (match![1]!.match(/^\s*attribute\s+/gm) ?? []).length;
            expect(declaredAttrs + 2, `${shaderName} total attributes must fit MAX_VERTEX_ATTRIBS=16`).to.be.at.most(16);
        }

        // 星系 3D 视图必须保留无自身网格但含 attach 子实体或默认粒子的空根实体
        const solar3DSrc = fs.readFileSync(path.join(root, 'client/webview/solarSystem3D.ts'), 'utf8');
        expect(solar3DSrc).to.include('if (!hasMesh && !hasAttach && !hasParticles) return null;');
        expect(solar3DSrc).to.include('if (!hasRenderedMesh && addedParticles === 0)');

        // 行星与恒星着色器不得出现裸 pow(0.0, ...) NaN 炸弹或在 USE_ROUGHNESSMAP 中裸引用 vMapUv
        const starSrc = fs.readFileSync(path.join(root, 'client/webview/pdxShaderInjections/star.ts'), 'utf8');
        expect(starSrc).to.include('pow(max(lavaMask, 1e-6), 0.7)');
        expect(starSrc).to.include('pow(max(invertedAnimatedNoiseRescaled2, 1e-6), 0.5)');
        const planetSrc = fs.readFileSync(path.join(root, 'client/webview/pdxShaderInjections/planetEffects.ts'), 'utf8');
        expect(planetSrc).to.include('pow(max(1.0 - ndotv, 1e-6), 2.2)');
        expect(planetSrc).not.to.include('floor(vMapUv * 128.0)');
        expect(particleSrc).to.include('pow(max(instanceColor.rgb, vec3(1e-6)), vec3(2.2))');
        const panelSrc = fs.readFileSync(path.join(root, 'client/extension/solarSystemPanel.ts'), 'utf8');
        expect(panelSrc).to.include('if (body.ringGroup)');
        // 原版环世界分段网格以 R=450 局部中心导出，必须按 ringR / 450 缩放并置于 segOff
        expect(solar3DSrc).to.include('const scaleFit = ringR / 450;');
        expect(solar3DSrc).not.to.include('if (center.length() > 1.0)');
    });

    it('evaluates particle curve suffixes sequentially, samples Range extras, and fills trail history', () => {
        const sim = new ParticleSystemSim(
            {
                name: 'trail_sub',
                maxAmount: 4,
                duration: { value: 0 },
                emission: { value: 2 },
                life: { value: 2 },
                velocity: { value: 5 },
                trail: true,
                size: {
                    a: { value: 10, curve: 'add_curve', suffixes: ['mul_curve'] },
                    b: { value: 10, curve: 'add_curve', suffixes: ['mul_curve'] },
                    extras: [{ value: 10, curve: 'add_curve', suffixes: ['mul_curve'] }],
                },
                force: 'turb',
            },
            [
                {
                    name: 'add_curve',
                    start: 0,
                    duration: 1,
                    minValue: 2,
                    maxValue: 2,
                    points: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
                    op: 'ADD',
                    time: 'life',
                },
                {
                    name: 'mul_curve',
                    start: 0,
                    duration: 1,
                    minValue: 0.5,
                    maxValue: 0.5,
                    points: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
                    op: 'MUL',
                    time: 'life',
                },
            ],
            [
                {
                    name: 'turb',
                    type: 'turbulence',
                    division: 32,
                    amount: { value: 2 },
                },
            ],
        );

        sim.update(0.05);
        sim.update(0.05);
        expect(sim.buffer.count).to.equal(2);
        // (10 + 2) * 0.5 = 6
        expect(sim.buffer.sizes[0]).to.be.closeTo(6, 1e-3);
        expect(sim.buffer.trailHistory.length).to.equal(4 * TRAIL_HISTORY_POINTS * 3);
        expect(Number.isFinite(sim.buffer.positions[0]!)).to.equal(true);
    });

    it('extracts @[ expr ] variables, starbases, fleets, and effect hints in solarSystemParser', () => {
        const systems = parseSolarSystemFile(`
            @base = 40
            @outer = @[ @base * 2 + 10 ]
            test_sys = {
                class = sc_g
                planet = {
                    class = pc_g_star
                    orbit_distance = 0
                    init_effect = {
                        save_event_target_as = center_star
                        create_starbase = {
                            size = starbase_starport
                            owner = root
                            module = shipyard
                            building = crew_quarters
                        }
                    }
                }
                planet = {
                    class = pc_continental
                    orbit_distance = @outer
                }
                init_effect = {
                    create_fleet = {
                        name = "Guard Fleet"
                        effect = {
                            owner = root
                            location = event_target:center_star
                            distance = 25
                            create_ship = { design = "Corvette A" }
                            while = {
                                count = 2
                                create_ship = { design = "Corvette B" }
                            }
                        }
                    }
                    every_system_planet = {
                        if = {
                            limit = { is_moon = no }
                            random_list = {
                                60 = { }
                                40 = { }
                            }
                        }
                    }
                }
            }
        `);
        expect(systems).to.have.length(1);
        const sys = systems[0]!;
        expect(sys.bodies[1]!.resolvedOrbitRadius).to.equal(90);
        expect(sys.starbases).to.have.length(1);
        expect(sys.starbases![0]!.size).to.equal('starbase_starport');
        expect(sys.starbases![0]!.modules).to.deep.equal(['shipyard']);
        expect(sys.fleets).to.have.length(1);
        expect(sys.fleets![0]!.shipCount).to.equal(3);
        expect(sys.fleets![0]!.shipDesigns).to.deep.equal(['Corvette A', 'Corvette B']);
        expect(sys.effectHints?.map(h => h.kind)).to.include.members(['every_system_planet', 'if', 'random_list']);
    });

    it('后处理管线包含 HDR NaN/Inf 消毒、强制 alpha=1.0 与零法线/dt=0 防护', () => {
        const skybox = fs.readFileSync(path.join(root, 'client', 'webview', 'skyboxEnvironment.ts'), 'utf8');
        expect(skybox).to.include('export const SanitizeHdrShader');
        expect(skybox).to.include('if (!(x >= 0.0)) return 0.0;');
        expect(skybox).to.include('if (!(x <= 16.0)) return 16.0;');
        expect(skybox).to.include('sanitizeUnitChannel');
        expect(skybox).to.include('gl_FragColor = vec4(mix(c0, c1, bFrac), 1.0);');
        expect(skybox).to.include('composer.addPass(sanitize);');

        const viewCompat = fs.readFileSync(path.join(root, 'client', 'webview', 'pdxShaderInjections', 'viewCompat.ts'), 'utf8');
        expect(viewCompat).to.include('length(pdxNormalView) > 1e-6');

        const particleSim = fs.readFileSync(path.join(root, 'client', 'webview', 'particleSimulation.ts'), 'utf8');
        expect(particleSim).to.include('drag > 0.000001 && dt > 1e-6');

        const particleRenderer = fs.readFileSync(path.join(root, 'client', 'webview', 'particleRenderer.ts'), 'utf8');
        expect(particleRenderer).to.include('if (blendCfg.blendSrc !== undefined) materialParams.blendSrc = blendCfg.blendSrc;');
    });

    it('解析宇宙风暴 WPO/erosion 参数、环世界分段实体覆写并支持子挂点粒子与核心包围球', () => {
        const parsed = parseAssetFile(`
entity = {
    name = "Magnetic_entity_1"
    pdxmesh = "Magnetic_Storm_mesh1"
    erosion_in = 2
    erosion_out = 3
    game_data = {
        shader_type = VFX
        bloom_factor = 0.7
        uv_animation_speed = 0.01
        uv_animation_direction = { 1 0 }
        wpo_animation_speed = 0.04
        wpo_animation_direction = { 0.2 1.0 }
        wpo_animation_scale = 1.5
        wpo_animation_big_scale = 2.0
        wpo_animation_offset_strength = 3.0
    }
}
`, 'test_storm.asset');
        expect(parsed.entities).to.have.length(1);
        expect(parsed.entities[0]!.erosionIn).to.equal(2);
        expect(parsed.entities[0]!.erosionOut).to.equal(3);
        expect(parsed.entities[0]!.gameData).to.deep.equal({
            shaderType: 'VFX',
            bloomFactor: 0.7,
            uvAnimationSpeed: 0.01,
            uvAnimationDirection: [1, 0],
            wpoAnimationSpeed: 0.04,
            wpoAnimationDirection: [0.2, 1.0],
            wpoAnimationScale: 1.5,
            wpoAnimationBigScale: 2.0,
            wpoAnimationOffsetStrength: 3.0,
        });

        const ringSystems = parseSolarSystemFile(`
ring_override_test = {
    class = sc_g
    planet = { class = star orbit_distance = 0 }
    change_orbit = 45
    planet = {
        class = pc_ringworld_tech
        orbit_angle = 30
        orbit_distance = 0
        init_effect = {
            set_planet_entity = { entity = "custom_ring_tech_entity" }
        }
    }
    planet = {
        class = pc_ringworld_seam
        orbit_angle = 30
        orbit_distance = 0
    }
}
`, new Set(['pc_ringworld_tech', 'pc_ringworld_seam']));
        const segs = ringSystems[0]!.bodies[1]!.ringGroup!.segments;
        expect(segs[0]!.entity).to.equal('custom_ring_tech_entity');
        expect(segs[1]!.entity).to.equal(undefined);

        const runtimeSrc = fs.readFileSync(path.join(root, 'client/webview/entityModelRuntime.ts'), 'utf8');
        expect(runtimeSrc).to.include('isWpo && !s.includes(\'alphablend\') && !isAlphaTest');
        expect(runtimeSrc).to.include('uPdxAddUvDir');
        expect(runtimeSrc).to.include('side: THREE.BackSide');
        expect(runtimeSrc).to.include('uIsStarAtmo');

        const planetFxSrc = fs.readFileSync(path.join(root, 'client/webview/pdxShaderInjections/planetEffects.ts'), 'utf8');
        expect(planetFxSrc).to.include('PDX_WPO_BASIC');
        expect(planetFxSrc).to.include('PDX_WPO_HAS_NORMAL_ATTR');
        expect(planetFxSrc).to.not.match(/^\s*attribute vec3 normal;/m);

        const panelSrc = fs.readFileSync(path.join(root, 'client/extension/solarSystemPanel.ts'), 'utf8');
        expect(panelSrc).to.include('MAX_SINGLE_MESH_BYTES = 64 * 1024 * 1024');
        expect(panelSrc).to.include('collectParticleEvents(base)');
        expect(panelSrc).to.include('resolvePrefixedEntityName(');

        const solar3DSrc = fs.readFileSync(path.join(root, 'client/webview/solarSystem3D.ts'), 'utf8');
        expect(solar3DSrc).to.include('if (textures.shaderCategory === \'invisible\') continue;');
        expect(solar3DSrc).to.include('computeCoreBoundingRadius(loadedGroup, true)');
        expect(solar3DSrc).to.include('isSystemScaleStormEntity');
    });
});
