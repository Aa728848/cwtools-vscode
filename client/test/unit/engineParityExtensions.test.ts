import { expect } from 'chai';
import * as fs from 'fs';
import * as path from 'path';
import { classifyShader, buildGeometry } from '../../webview/entityModelRuntime';
import { ParticleSystemSim, TRAIL_HISTORY_POINTS } from '../../webview/particleSimulation';
import { parseSolarSystemFile } from '../../extension/solarSystemParser';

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
});
