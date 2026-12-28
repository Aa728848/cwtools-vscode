import { expect } from 'chai';
import * as THREE from 'three';
import { buildEngineCurveLut, evalCurve, sampleEngineCurve } from '../../webview/curveEditor';
import { particleBlendConfig } from '../../webview/particleRenderer';
import { ParticleEffectSimulation } from '../../webview/particleSimulation';
import type { ParticleEffect } from '../../webview/particleTypes';

describe('particle curve and simulation', () => {
    it('evaluates monotone cubic curves through endpoints without overshoot', () => {
        const points = [{ x: 0, y: 0 }, { x: 0.35, y: 0.8 }, { x: 1, y: 1 }];
        expect(evalCurve(points, 0)).to.equal(0);
        expect(evalCurve(points, 1)).to.equal(1);
        for (let i = 0; i <= 20; i++) {
            const value = evalCurve(points, i / 20);
            expect(value).to.be.at.least(0);
            expect(value).to.be.at.most(1);
        }
    });

    it('spawns, moves, fades, and retires particles', () => {
        const effect: ParticleEffect = {
            name: 'test_effect',
            subsystems: [{
                name: 'spark',
                maxAmount: 16,
                emitterType: 'point',
                duration: { value: -1 },
                life: { value: 0.2 },
                emission: { value: 20 },
                velocity: { value: 1 },
                size: { value: 1, curve: 'grow' },
                color: {
                    r: { value: 255 },
                    g: { value: 200 },
                    b: { value: 100 },
                    alpha: { value: 255, curve: 'fade' },
                },
            }],
            animations: [
                { name: 'grow', start: 0, duration: 1, minValue: 0, maxValue: 1, points: [{ x: 0, y: 0 }, { x: 1, y: 1 }], op: 'MUL', time: 'life' },
                { name: 'fade', start: 0, duration: 1, minValue: 0, maxValue: 1, points: [{ x: 0, y: 1 }, { x: 1, y: 0 }], op: 'MUL', time: 'life' },
            ],
            forces: [],
        };
        const sim = new ParticleEffectSimulation(effect);
        for (let i = 0; i < 10; i++) sim.update(0.05);
        const buffer = sim.systems[0]!.buffer;
        expect(buffer.count).to.be.greaterThan(0);
        expect(buffer.positions[2]).to.be.greaterThan(0);
        expect(buffer.colors[3]).to.be.within(0, 1);
    });

    it('chooses stable random frames for non-animated texture grids', () => {
        const effect: ParticleEffect = {
            name: 'flipbook_grid',
            subsystems: [{
                name: 'shards',
                maxAmount: 16,
                emitterType: 'point',
                life: { value: 1 },
                emission: { value: 80 },
                texture: { file: 'gfx/particles/shards.dds', x: 2, y: 2 },
                spritesheetAnimation: false,
            }],
            animations: [],
            forces: [],
        };
        const sim = new ParticleEffectSimulation(effect);
        for (let i = 0; i < 5; i++) sim.update(0.05);
        const buffer = sim.systems[0]!.buffer;
        const frames = Array.from(buffer.frames.slice(0, buffer.count));
        expect(buffer.count).to.be.greaterThan(1);
        expect(new Set(frames).size).to.be.greaterThan(1);
    });

    it('holds one tile when spritesheet_animation is omitted', () => {
        const effect: ParticleEffect = {
            name: 'default_flipbook_grid',
            subsystems: [{
                name: 'shards',
                maxAmount: 4,
                emitterType: 'point',
                life: { value: 1 },
                emission: { value: 20 },
                texture: { file: 'gfx/particles/shards.dds', x: 2, y: 2 },
            }],
            animations: [],
            forces: [],
        };
        const sim = new ParticleEffectSimulation(effect);
        sim.update(0.05);
        const buffer = sim.systems[0]!.buffer;
        expect(buffer.count).to.be.greaterThan(0);
        const first = buffer.frames[0];
        const firstBlend = buffer.frameBlends[0];
        sim.update(0.2);
        expect(buffer.frames[0]).to.equal(first);
        expect(buffer.frameBlends[0]).to.equal(firstBlend);
    });

    it('animates texture grids when spritesheet_animation is on', () => {
        const effect: ParticleEffect = {
            name: 'explicit_flipbook_grid',
            subsystems: [{
                name: 'fire',
                maxAmount: 1,
                emitterType: 'point',
                duration: { value: -1 },
                life: { value: 0.16 },
                emission: { value: 200 },
                velocity: { value: 0 },
                texture: { file: 'gfx/particles/fire05.dds', x: 2, y: 2 },
                spritesheetAnimation: true,
            }],
            animations: [],
            forces: [],
        };
        const sim = new ParticleEffectSimulation(effect);
        sim.update(0.04);
        const firstFrame = sim.systems[0]!.buffer.frames[0];
        sim.update(0.08);
        expect(sim.systems[0]!.buffer.frames[0]).to.be.greaterThan(firstFrame ?? -1);
    });

    it('treats range scalars as base plus variance for color and emitter radius', () => {
        const effect: ParticleEffect = {
            name: 'range_semantics',
            subsystems: [{
                name: 'ring',
                maxAmount: 4,
                emitterType: 'sphere',
                sphereEmitterRadius: { a: { value: 40 }, b: { value: 8 } },
                sphereEmitterYaw: { value: 0 },
                sphereEmitterPitch: { value: 0 },
                duration: { value: -1 },
                life: { value: 1 },
                emission: { value: 80 },
                velocity: { value: 0 },
                color: {
                    r: { a: { value: 255 }, b: { value: 15 } },
                    g: { value: 255 },
                    b: { value: 255 },
                    alpha: { value: 255 },
                },
            }],
            animations: [],
            forces: [],
        };
        const sim = new ParticleEffectSimulation(effect);
        sim.update(0.05);
        const buffer = sim.systems[0]!.buffer;
        expect(buffer.count).to.be.greaterThan(0);
        expect(Math.abs(buffer.positions[0] ?? 0)).to.be.lessThan(0.001);
        expect(Math.abs(buffer.positions[1] ?? 0)).to.be.lessThan(0.001);
        expect(buffer.positions[2]).to.be.within(32, 48);
        expect(buffer.colors[0]).to.be.greaterThan(0.9);
    });

    it('keeps per-particle non-billboard orientation ranges', () => {
        const effect: ParticleEffect = {
            name: 'muzzle_orientation',
            subsystems: [{
                name: 'flash',
                maxAmount: 16,
                emitterType: 'point',
                billboard: false,
                duration: { value: -1 },
                life: { value: 1 },
                emission: { value: 160 },
                velocity: { value: 0 },
                size: { value: 1 },
                particleYaw: { value: -90 },
                particlePitch: { a: { value: 0 }, b: { value: 90 } },
            }],
            animations: [],
            forces: [],
        };
        const sim = new ParticleEffectSimulation(effect);
        sim.update(0.05);
        const buffer = sim.systems[0]!.buffer;
        expect(buffer.count).to.be.greaterThan(2);
        const firstUp = Array.from(buffer.ups.slice(0, 3)).map(value => value.toFixed(3)).join(',');
        const uniqueUps = new Set<string>();
        for (let index = 0; index < buffer.count; index++) {
            uniqueUps.add(Array.from(buffer.ups.slice(index * 3, index * 3 + 3)).map(value => value.toFixed(3)).join(','));
        }
        expect(uniqueUps.size).to.be.greaterThan(1);
        expect(firstUp).not.to.equal('0.000,1.000,0.000');
    });

    it('aligns yaw zero velocity and muzzle quads to the Stellaris Z axis', () => {
        const effect: ParticleEffect = {
            name: 'muzzle_axis',
            subsystems: [{
                name: 'flash',
                maxAmount: 4,
                emitterType: 'point',
                billboard: false,
                duration: { value: -1 },
                life: { value: 1 },
                emission: { value: 80 },
                velocityYaw: { value: 0 },
                velocityPitch: { value: 0 },
                velocity: { value: 5 },
                size: { value: 1 },
                particleYaw: { value: -90 },
            }],
            animations: [],
            forces: [],
        };
        const sim = new ParticleEffectSimulation(effect);
        sim.update(0.05);
        const buffer = sim.systems[0]!.buffer;
        expect(buffer.count).to.be.greaterThan(0);
        expect(Math.abs(buffer.positions[0] ?? 0)).to.be.lessThan(0.001);
        expect(buffer.positions[2]).to.be.greaterThan(0);
        expect(Math.abs(buffer.rights[0] ?? 0)).to.be.lessThan(0.001);
        expect(buffer.rights[2]).to.be.closeTo(1, 0.001);
    });

    it('maps negative particle position x to the Stellaris muzzle-forward axis', () => {
        const effect: ParticleEffect = {
            name: 'muzzle_position_axis',
            subsystems: [{
                name: 'flash',
                maxAmount: 4,
                emitterType: 'point',
                duration: { value: -1 },
                life: { value: 1 },
                emission: { value: 80 },
                velocity: { value: 0 },
                position: { x: { value: -0.75 }, y: { value: 0 }, z: { value: 0 } },
                size: { value: 1 },
            }],
            animations: [],
            forces: [],
        };
        const sim = new ParticleEffectSimulation(effect);
        sim.update(0.05);
        const buffer = sim.systems[0]!.buffer;
        expect(buffer.count).to.be.greaterThan(0);
        expect(Math.abs(buffer.positions[0] ?? 0)).to.be.lessThan(0.001);
        expect(buffer.positions[2]).to.be.closeTo(0.75, 0.001);
    });

    it('spreads non-billboard pitch around the muzzle long axis', () => {
        const effect: ParticleEffect = {
            name: 'muzzle_pitch_axis',
            subsystems: [{
                name: 'flash',
                maxAmount: 4,
                emitterType: 'point',
                billboard: false,
                duration: { value: -1 },
                life: { value: 1 },
                emission: { value: 80 },
                velocity: { value: 0 },
                size: { value: 1 },
                particleYaw: { value: -90 },
                particlePitch: { value: 90 },
            }],
            animations: [],
            forces: [],
        };
        const sim = new ParticleEffectSimulation(effect);
        sim.update(0.05);
        const buffer = sim.systems[0]!.buffer;
        expect(buffer.count).to.be.greaterThan(0);
        expect(Math.abs(buffer.rights[0] ?? 0)).to.be.lessThan(0.001);
        expect(Math.abs(buffer.rights[1] ?? 0)).to.be.lessThan(0.001);
        expect(buffer.rights[2]).to.be.closeTo(1, 0.001);
        expect(buffer.ups[0]).to.be.closeTo(-1, 0.001);
        expect(Math.abs(buffer.ups[1] ?? 0)).to.be.lessThan(0.001);
        expect(Math.abs(buffer.ups[2] ?? 0)).to.be.lessThan(0.001);
    });

    it('applies non-billboard rotation speed ranges per particle', () => {
        const effect: ParticleEffect = {
            name: 'muzzle_orientation_speed',
            subsystems: [{
                name: 'flash',
                maxAmount: 16,
                emitterType: 'point',
                billboard: false,
                duration: { value: -1 },
                life: { value: 1 },
                emission: { value: 160 },
                velocity: { value: 0 },
                size: { value: 1 },
                rotationSpeedPitch: { a: { value: 0 }, b: { value: 180 } },
            }],
            animations: [],
            forces: [],
        };
        const sim = new ParticleEffectSimulation(effect);
        sim.update(0.05);
        const buffer = sim.systems[0]!.buffer;
        const uniqueUps = new Set<string>();
        for (let index = 0; index < buffer.count; index++) {
            uniqueUps.add(Array.from(buffer.ups.slice(index * 3, index * 3 + 3)).map(value => value.toFixed(4)).join(','));
        }
        expect(buffer.count).to.be.greaterThan(2);
        expect(uniqueUps.size).to.be.greaterThan(1);
    });

    it('adds fast deterministic flutter to short-lived non-billboard range orientations', () => {
        const effect: ParticleEffect = {
            name: 'muzzle_flutter',
            subsystems: [{
                name: 'flash',
                maxAmount: 1,
                emitterType: 'point',
                billboard: false,
                duration: { value: -1 },
                life: { value: 0.18 },
                emission: { value: 200 },
                velocity: { value: 0 },
                size: { value: 1 },
                particleYaw: { value: -90 },
                particlePitch: { a: { value: 0 }, b: { value: 90 } },
            }],
            animations: [],
            forces: [],
        };
        const sim = new ParticleEffectSimulation(effect);
        sim.update(0.02);
        const firstUp = Array.from(sim.systems[0]!.buffer.ups.slice(0, 3));
        sim.update(0.04);
        const secondUp = Array.from(sim.systems[0]!.buffer.ups.slice(0, 3));
        const delta = Math.hypot(
            (secondUp[0] ?? 0) - (firstUp[0] ?? 0),
            (secondUp[1] ?? 0) - (firstUp[1] ?? 0),
            (secondUp[2] ?? 0) - (firstUp[2] ?? 0),
        );
        expect(delta).to.be.greaterThan(0.05);
    });

    it('applies effect scale to spatial particle properties', () => {
        const effect: ParticleEffect = {
            name: 'scaled_effect',
            scale: 2,
            subsystems: [{
                name: 'spark',
                maxAmount: 4,
                emitterType: 'point',
                duration: { value: -1 },
                life: { value: 1 },
                emission: { value: 80 },
                velocity: { value: 1 },
                size: { value: 1 },
            }],
            animations: [],
            forces: [],
        };
        const sim = new ParticleEffectSimulation(effect);
        sim.update(0.05);
        const buffer = sim.systems[0]!.buffer;
        expect(buffer.count).to.be.greaterThan(0);
        expect(buffer.positions[2]).to.be.closeTo(0.1, 0.001);
        expect(buffer.sizes[0]).to.equal(2);
    });

    it('uses force yaw for planar forces', () => {
        const effect: ParticleEffect = {
            name: 'force_yaw',
            subsystems: [{
                name: 'spark',
                maxAmount: 4,
                emitterType: 'point',
                duration: { value: -1 },
                life: { value: 1 },
                emission: { value: 80 },
                velocity: { value: 0 },
                size: { value: 1 },
                force: 'push',
            }],
            animations: [],
            forces: [{
                name: 'push',
                type: 'planar',
                direction: [1, 0, 0],
                localForce: true,
                yaw: 90,
                amount: { value: 10 },
            }],
        };
        const sim = new ParticleEffectSimulation(effect);
        sim.update(0.05);
        const buffer = sim.systems[0]!.buffer;
        expect(buffer.count).to.be.greaterThan(0);
        expect(buffer.positions[0]).to.be.lessThan(0);
        expect(Math.abs(buffer.positions[2] ?? 0)).to.be.lessThan(0.001);
    });

    it('simulates point and spin forces', () => {
        const pointEffect: ParticleEffect = {
            name: 'point_force',
            subsystems: [{
                name: 'spark',
                maxAmount: 4,
                emitterType: 'point',
                position: { x: { value: 1 }, y: { value: 0 }, z: { value: 0 } },
                duration: { value: -1 },
                life: { value: 1 },
                emission: { value: 80 },
                velocity: { value: 0 },
                size: { value: 1 },
                force: 'point',
            }],
            animations: [],
            forces: [{
                name: 'point',
                type: 'point',
                position: [0, 0, 0],
                direction: [1, 0, 0],
                amount: { value: 10 },
            }],
        };
        const pointSim = new ParticleEffectSimulation(pointEffect);
        pointSim.update(0.05);
        expect(pointSim.systems[0]!.buffer.positions[2]).to.be.lessThan(-1);

        const spinEffect: ParticleEffect = {
            ...pointEffect,
            name: 'spin_force',
            forces: [{
                name: 'point',
                type: 'spin',
                position: [0, 0, 0],
                direction: [0, 1, 0],
                amount: { value: 10 },
            }],
        };
        const spinSim = new ParticleEffectSimulation(spinEffect);
        spinSim.update(0.05);
        expect(spinSim.systems[0]!.buffer.positions[0]).to.be.lessThan(0);
    });

    it('keeps friction forces compact and stable across frame steps', () => {
        const makeEffect = (withFriction: boolean): ParticleEffect => ({
            name: withFriction ? 'friction_force' : 'no_force',
            subsystems: [{
                name: 'spark',
                maxAmount: 1,
                emitterType: 'point',
                duration: { value: 0 },
                life: { value: 2 },
                emission: { value: 1 },
                velocity: { value: 10 },
                size: { value: 1 },
                force: withFriction ? 'friction' : undefined,
            }],
            animations: [],
            forces: withFriction ? [{
                name: 'friction',
                type: 'friction',
                amount: { value: 4.5 },
            }] : [],
        });

        const noForce = new ParticleEffectSimulation(makeEffect(false));
        const coarseFriction = new ParticleEffectSimulation(makeEffect(true));
        const fineFriction = new ParticleEffectSimulation(makeEffect(true));
        for (let i = 0; i < 20; i++) {
            noForce.update(0.05);
            coarseFriction.update(0.05);
        }
        for (let i = 0; i < 60; i++) fineFriction.update(1 / 60);

        const noForceZ = noForce.systems[0]!.buffer.positions[2] ?? 0;
        const coarseZ = coarseFriction.systems[0]!.buffer.positions[2] ?? 0;
        const fineZ = fineFriction.systems[0]!.buffer.positions[2] ?? 0;
        // 对齐 4.6 ApplyForces case 3（系数 1.0）：x(1) = v0 * (1 - e^-k) / k ≈ 2.1975
        const expectedZ = 10 * (1 - Math.exp(-4.5)) / 4.5;
        expect(noForceZ).to.be.greaterThan(9);
        expect(coarseZ).to.be.closeTo(expectedZ, 0.01);
        expect(coarseZ).to.be.lessThan(noForceZ * 0.25);
        expect(coarseZ).to.be.closeTo(fineZ, 0.001);
    });

    it('applies comma-separated subsystem force references together', () => {
        const effect: ParticleEffect = {
            name: 'combined_forces',
            subsystems: [{
                name: 'shards',
                maxAmount: 1,
                emitterType: 'point',
                duration: { value: 0 },
                life: { value: 2 },
                emission: { value: 1 },
                velocity: { value: 10 },
                size: { value: 1 },
                force: 'gravity,friction',
            }],
            animations: [],
            forces: [{
                name: 'gravity',
                type: 'planar',
                direction: [0, -1, 0],
                amount: { value: 30 },
            }, {
                name: 'friction',
                type: 'friction',
                amount: { value: 4.5 },
            }],
        };

        const sim = new ParticleEffectSimulation(effect);
        for (let i = 0; i < 20; i++) sim.update(0.05);
        const buffer = sim.systems[0]!.buffer;
        expect(buffer.positions[1]).to.be.lessThan(-1);
        expect(buffer.positions[2]).to.be.lessThan(4);
    });

    it('samples animation curve start and duration against system time', () => {
        const effect: ParticleEffect = {
            name: 'system_time_curve',
            subsystems: [{
                name: 'spark',
                maxAmount: 1,
                emitterType: 'point',
                duration: { value: 0 },
                life: { value: 2 },
                emission: { value: 1 },
                velocity: { value: 0 },
                size: { value: 1, curve: 'system_grow' },
            }],
            animations: [{
                name: 'system_grow',
                start: 0.5,
                duration: 0.5,
                minValue: 0,
                maxValue: 1,
                points: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
                op: 'MUL',
                time: 'system',
            }],
            forces: [],
        };

        const sim = new ParticleEffectSimulation(effect);
        for (let i = 0; i < 5; i++) sim.update(0.05);
        const beforeStart = sim.systems[0]!.buffer.sizes[0] ?? 0;
        for (let i = 0; i < 10; i++) sim.update(0.05);
        const duringCurve = sim.systems[0]!.buffer.sizes[0] ?? 0;
        expect(beforeStart).to.be.lessThan(0.01);
        expect(duringCurve).to.be.closeTo(0.5, 0.001);
    });

    it('writes trail tails behind moving particles', () => {
        const effect: ParticleEffect = {
            name: 'trail_effect',
            subsystems: [{
                name: 'spark',
                maxAmount: 4,
                emitterType: 'point',
                trail: true,
                duration: { value: -1 },
                life: { value: 1 },
                emission: { value: 80 },
                velocity: { value: 10 },
                size: { value: 1 },
            }],
            animations: [],
            forces: [],
        };
        const sim = new ParticleEffectSimulation(effect);
        sim.update(0.05);
        const buffer = sim.systems[0]!.buffer;
        expect(buffer.count).to.be.greaterThan(0);
        expect(buffer.trailTails[2]).to.be.lessThan(buffer.positions[2] ?? 0);
    });

    it('samples engine 64-point Catmull-Rom LUT with mirrored endpoints', () => {
        const points = [{ x: 0, y: 0 }, { x: 0.5, y: 1 }, { x: 1, y: 0 }];
        const lut = buildEngineCurveLut(points);
        expect(lut).to.have.length(64);
        expect(sampleEngineCurve(points, 0)).to.be.closeTo(0, 0.01);
        expect(sampleEngineCurve(points, 0.5)).to.be.closeTo(1, 0.05);
        expect(sampleEngineCurve(points, 1)).to.be.closeTo(0, 0.01);
    });

    it('supports ADD, MUL, ABS curve ops and repeats by end = start + duration', () => {
        const makeEffect = (op: 'ADD' | 'MUL' | 'ABS', repeat: boolean): ParticleEffect => ({
            name: `op_${op}`,
            subsystems: [{
                name: 's',
                maxAmount: 1,
                emitterType: 'point',
                duration: { value: 0 },
                life: { value: 2 },
                emission: { value: 1 },
                velocity: { value: 0 },
                size: { value: 3, curve: 'c' },
            }],
            animations: [{
                name: 'c',
                start: 0.5,
                duration: 0.5,
                minValue: 0,
                maxValue: 2,
                points: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
                op,
                time: 'system',
                repeat,
            }],
            forces: [],
        });

        const addSim = new ParticleEffectSimulation(makeEffect('ADD', false));
        const mulSim = new ParticleEffectSimulation(makeEffect('MUL', false));
        const absSim = new ParticleEffectSimulation(makeEffect('ABS', false));
        const repSim = new ParticleEffectSimulation(makeEffect('ABS', true));
        for (let i = 0; i < 15; i++) {
            addSim.update(0.05);
            mulSim.update(0.05);
            absSim.update(0.05);
            repSim.update(0.05);
        }
        // systemAge = 0.75 -> localT = 0.5 -> mapped = 1.0
        expect(addSim.systems[0]!.buffer.sizes[0]).to.be.closeTo(4, 0.02);
        expect(mulSim.systems[0]!.buffer.sizes[0]).to.be.closeTo(3, 0.02);
        expect(absSim.systems[0]!.buffer.sizes[0]).to.be.closeTo(1, 0.02);

        // 再推进 1.0s 至 systemAge = 1.75 -> repeat 按 end = 1.0 取模为 0.75 -> mapped = 1.0
        for (let i = 0; i < 20; i++) {
            absSim.update(0.05);
            repSim.update(0.05);
        }
        expect(absSim.systems[0]!.buffer.sizes[0]).to.be.closeTo(2, 0.02);
        expect(repSim.systems[0]!.buffer.sizes[0]).to.be.closeTo(1, 0.02);
    });

    it('applies point force without distance falloff and handles vortex yaw=0 vs nonzero', () => {
        const pointAt = (xDist: number): number => {
            const sim = new ParticleEffectSimulation({
                name: 'pt',
                subsystems: [{
                    name: 's',
                    maxAmount: 1,
                    emitterType: 'point',
                    position: { x: { value: xDist }, y: { value: 0 }, z: { value: 0 } },
                    duration: { value: 0 },
                    life: { value: 1 },
                    emission: { value: 1 },
                    velocity: { value: 0 },
                    force: 'f',
                }],
                animations: [],
                forces: [{ name: 'f', type: 'point', position: [0, 0, 0], amount: { value: 10 } }],
            });
            sim.update(0.05);
            return (sim.systems[0]!.buffer.positions[2] ?? 0) - (-xDist);
        };
        // 距离 2 与距离 20 施加完全相同的单位径向加速度（无 1/r 衰减）
        expect(pointAt(2)).to.be.closeTo(pointAt(20), 0.001);

        const vortexTest = (yaw: number): [number, number] => {
            const sim = new ParticleEffectSimulation({
                name: 'vx',
                subsystems: [{
                    name: 's',
                    maxAmount: 1,
                    emitterType: 'point',
                    position: { x: { value: 2 }, y: { value: 0 }, z: { value: 0 } },
                    duration: { value: 0 },
                    life: { value: 1 },
                    emission: { value: 1 },
                    velocity: { value: 0 },
                    force: 'v',
                }],
                animations: [],
                forces: [{ name: 'v', type: 'vortex', position: [0, 0, 0], direction: [0, 1, 0], yaw, amount: { value: 10 } }],
            });
            sim.update(0.05);
            return [sim.systems[0]!.buffer.positions[0] ?? 0, (sim.systems[0]!.buffer.positions[2] ?? 0) + 2];
        };
        const [radX, radZ] = vortexTest(0);
        expect(Math.abs(radX)).to.be.lessThan(0.0001);
        expect(radZ).to.be.lessThan(0);

        const [swirlX, swirlZ] = vortexTest(90);
        expect(Math.abs(swirlX)).to.be.greaterThan(0.01);
        expect(Math.abs(swirlZ)).to.be.lessThan(0.0001);
    });

    it('keeps spin radius bounded across multiple steps and turbulence deterministic', () => {
        const spinSim = new ParticleEffectSimulation({
            name: 'spin_stable',
            subsystems: [{
                name: 's',
                maxAmount: 1,
                emitterType: 'point',
                position: { x: { value: 2 }, y: { value: 0 }, z: { value: 0 } },
                duration: { value: 0 },
                life: { value: 2 },
                emission: { value: 1 },
                velocity: { value: 0 },
                force: 'sp',
            }],
            animations: [],
            forces: [{ name: 'sp', type: 'spin', position: [0, 0, 0], direction: [0, 1, 0], amount: { value: 2 } }],
        });
        for (let i = 0; i < 20; i++) spinSim.update(0.05);
        const sx = spinSim.systems[0]!.buffer.positions[0] ?? 0;
        const sz = spinSim.systems[0]!.buffer.positions[2] ?? 0;
        expect(Math.hypot(sx, sz)).to.be.closeTo(2, 0.25);

        const makeTurb = () => new ParticleEffectSimulation({
            name: 'turb',
            subsystems: [{
                name: 's',
                maxAmount: 1,
                emitterType: 'point',
                position: { x: { value: 1.2 }, y: { value: 0.4 }, z: { value: -0.7 } },
                duration: { value: 0 },
                life: { value: 1 },
                emission: { value: 1 },
                velocity: { value: 0 },
                force: 't',
            }],
            animations: [],
            forces: [{ name: 't', type: 'turbulence', amount: { value: 5 } }],
        });
        const t1 = makeTurb();
        const t2 = makeTurb();
        for (let i = 0; i < 5; i++) {
            t1.update(0.05);
            t2.update(0.05);
        }
        expect(Array.from(t1.systems[0]!.buffer.positions.slice(0, 3)))
            .to.deep.equal(Array.from(t2.systems[0]!.buffer.positions.slice(0, 3)));
    });

    it('supports emitter_yaw, pulse gating, local_force=false, and nested childsystems', () => {
        const yawSim = new ParticleEffectSimulation({
            name: 'emit_yaw',
            subsystems: [{
                name: 's',
                maxAmount: 1,
                emitterType: 'point',
                emitterYaw: { value: 90 },
                duration: { value: 0 },
                life: { value: 1 },
                emission: { value: 1 },
                velocity: { value: 10 },
            }],
            animations: [],
            forces: [],
        });
        yawSim.update(0.05);
        expect(yawSim.systems[0]!.buffer.positions[0]).to.be.closeTo(0.5, 0.01);
        expect(Math.abs(yawSim.systems[0]!.buffer.positions[2] ?? 0)).to.be.lessThan(0.01);

        const pulseSim = new ParticleEffectSimulation({
            name: 'pulse',
            subsystems: [{
                name: 's',
                maxAmount: 20,
                emitterType: 'point',
                duration: { value: -1 },
                emissionPulseDuration: { value: 0.1 },
                emissionPulseSilence: { value: 0.2 },
                life: { value: 5 },
                emission: { value: 20 },
                velocity: { value: 0 },
            }],
            animations: [],
            forces: [],
        });
        pulseSim.update(0.05);
        pulseSim.update(0.05);
        pulseSim.update(0.05);
        const countAtSilenceStart = pulseSim.systems[0]!.buffer.count;
        pulseSim.update(0.05);
        pulseSim.update(0.05);
        expect(pulseSim.systems[0]!.buffer.count).to.equal(countAtSilenceStart);

        const worldForceSim = new ParticleEffectSimulation({
            name: 'world_force',
            subsystems: [{
                name: 's',
                maxAmount: 1,
                emitterType: 'point',
                localSpace: false,
                duration: { value: 0 },
                life: { value: 1 },
                emission: { value: 1 },
                velocity: { value: 0 },
                force: 'pt',
            }],
            animations: [],
            forces: [{ name: 'pt', type: 'point', position: [0, 0, 0], localForce: false, amount: { value: 10 } }],
        });
        worldForceSim.spawnTransform = new THREE.Matrix4().makeTranslation(5, 0, 0);
        worldForceSim.update(0.05);
        // 力场固定在世界原点，粒子在 x=+5 应沿 +X 被排斥
        expect(worldForceSim.systems[0]!.buffer.positions[0]).to.be.greaterThan(5);

        const nestedSim = new ParticleEffectSimulation({
            name: 'nested',
            subsystems: [{
                name: 'root',
                maxAmount: 1,
                emitterType: 'point',
                duration: { value: 0 },
                life: { value: 2 },
                emission: { value: 1 },
                childsystems: [{
                    name: 'mid',
                    maxAmount: 1,
                    emitterType: 'point',
                    duration: { value: 0 },
                    life: { value: 2 },
                    emission: { value: 1 },
                    childsystems: [{
                        name: 'leaf',
                        maxAmount: 1,
                        emitterType: 'point',
                        duration: { value: 0 },
                        life: { value: 2 },
                        emission: { value: 1 },
                    }],
                }],
            }],
            animations: [],
            forces: [],
        });
        expect(nestedSim.renderSystems).to.have.length(3);
    });

    it('maps particle shader names to engine blend states', () => {
        const preAlpha = particleBlendConfig('ParticlePreAlphaBlend');
        expect(preAlpha.blending).to.equal(THREE.CustomBlending);
        expect(preAlpha.blendSrc).to.equal(THREE.OneFactor);
        expect(preAlpha.blendDst).to.equal(THREE.OneMinusSrcAlphaFactor);
        expect(preAlpha.premultiplied).to.equal(true);

        const trailAlpha = particleBlendConfig('ParticleAlphaBlendTrail');
        expect(trailAlpha.blending).to.equal(THREE.AdditiveBlending);

        const normalAlpha = particleBlendConfig('ParticleAlphaBlend');
        expect(normalAlpha.blending).to.equal(THREE.NormalBlending);

        const additive = particleBlendConfig('ParticleAdditive');
        expect(additive.blending).to.equal(THREE.AdditiveBlending);
    });
});
