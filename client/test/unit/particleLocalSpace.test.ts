import { expect } from 'chai';
import * as THREE from 'three';
import { ParticleEffectSimulation } from '../../webview/particleSimulation';
import type { ParticleEffect, Subsystem } from '../../webview/particleTypes';

function subsystem(fields: Partial<Subsystem>): Subsystem {
    return {
        name: 's',
        maxAmount: 4,
        emitterType: 'point',
        life: { value: 1 },
        emission: { value: 20 },
        velocity: { value: 0 },
        ...fields,
    } as unknown as Subsystem;
}

describe('particle local_space and parent anchors', () => {
    it('builds child systems and emits them from live parent particles', () => {
        const child = subsystem({ name: 'child', localSpace: true, emission: { value: 80 } });
        const parent = subsystem({ name: 'parent', childsystems: [child] });
        const effect: ParticleEffect = { name: 'tree', subsystems: [parent], animations: [], forces: [] };
        const sim = new ParticleEffectSimulation(effect);
        for (let i = 0; i < 8; i++) sim.update(0.05);
        expect(sim.renderSystems).to.have.length(2);
        const childSim = sim.renderSystems[1]!;
        expect(childSim.parentAnchors).not.to.equal(null);
        expect(childSim.buffer.count).to.be.greaterThan(0);
    });

    it('bakes non-local particles into world space at spawn', () => {
        const parent = subsystem({ name: 'parent' });
        const effect: ParticleEffect = { name: 'baked', subsystems: [parent], animations: [], forces: [] };
        const sim = new ParticleEffectSimulation(effect);
        sim.spawnTransform = new THREE.Matrix4().makeTranslation(10, 0, 0);
        sim.update(0.05);
        const buffer = sim.renderSystems[0]!.buffer;
        expect(buffer.count).to.be.greaterThan(0);
        expect(buffer.positions[0]).to.be.closeTo(10, 0.001);
    });

    it('does not hand a baked parent world position to a local-space child', () => {
        const child = subsystem({ name: 'child', localSpace: true, emission: { value: 80 } });
        const parent = subsystem({ name: 'parent', position: { x: { value: 2 } }, childsystems: [child] });
        const effect: ParticleEffect = { name: 'tree', subsystems: [parent], animations: [], forces: [] };
        const sim = new ParticleEffectSimulation(effect);
        sim.spawnTransform = new THREE.Matrix4().makeTranslation(10, 0, 0);
        for (let i = 0; i < 8; i++) sim.update(0.05);
        const parentBuffer = sim.renderSystems[0]!.buffer;
        const childBuffer = sim.renderSystems[1]!.buffer;
        expect(parentBuffer.positions[0]).to.be.closeTo(10, 0.001);
        expect(childBuffer.count).to.be.greaterThan(0);
        // The child buffer is effect-local; the renderer applies the attachment exactly once.
        expect(childBuffer.positions[0]).to.be.closeTo(0, 0.001);
        expect(childBuffer.positions[2]).to.be.closeTo(-2, 0.001);
    });

    it('writes child trail tails in the same anchor frame as their heads', () => {
        const child = subsystem({ name: 'child', localSpace: true, trail: true, emission: { value: 80 } });
        const parent = subsystem({ name: 'parent', position: { x: { value: 2 } }, childsystems: [child] });
        const effect: ParticleEffect = { name: 'tree', subsystems: [parent], animations: [], forces: [] };
        const sim = new ParticleEffectSimulation(effect);
        sim.spawnTransform = new THREE.Matrix4().makeTranslation(10, 0, 0);
        for (let i = 0; i < 8; i++) sim.update(0.05);
        const childBuffer = sim.renderSystems[1]!.buffer;
        expect(childBuffer.count).to.be.greaterThan(0);
        expect(childBuffer.trailTails[0]).to.be.closeTo(childBuffer.positions[0]!, 0.001);
    });
});
