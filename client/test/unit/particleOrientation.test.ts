import { expect } from 'chai';
import * as THREE from 'three';
import { writeBillboardAxis } from '../../webview/particleSimulation';
import { composeParticleAttachmentMatrix } from '../../webview/particleAttachmentTransform';

interface Basis {
    right: THREE.Vector3;
    up: THREE.Vector3;
    normal: THREE.Vector3;
}

function newBasis(): Basis {
    return { right: new THREE.Vector3(), up: new THREE.Vector3(), normal: new THREE.Vector3() };
}

function basis(yawDeg: number, pitchDeg: number, rollDeg: number, target = newBasis()): Basis {
    writeBillboardAxis(yawDeg, pitchDeg, rollDeg, target.right, target.up, target.normal);
    return target;
}

/** The exact inline sequence used before the helper was extracted. */
function previousBasis(yawDeg: number, pitchDeg: number, rollDeg: number): Basis {
    const yaw = THREE.MathUtils.degToRad(yawDeg);
    const pitch = THREE.MathUtils.degToRad(pitchDeg);
    const roll = THREE.MathUtils.degToRad(rollDeg);
    const axis = newBasis();
    axis.right.set(Math.cos(yaw), 0, -Math.sin(yaw)).normalize();
    axis.up.set(0, 1, 0).applyAxisAngle(axis.right, pitch).normalize();
    axis.normal.crossVectors(axis.right, axis.up).normalize();
    if (Math.abs(roll) > 0.00001) {
        axis.right.applyAxisAngle(axis.normal, roll).normalize();
        axis.up.applyAxisAngle(axis.normal, roll).normalize();
    }
    return axis;
}

function expectSameBasis(actual: Basis, expected: Basis): void {
    for (const key of ['right', 'up', 'normal'] as const) {
        expect(actual[key].x, `${key}.x`).to.be.closeTo(expected[key].x, 1e-12);
        expect(actual[key].y, `${key}.y`).to.be.closeTo(expected[key].y, 1e-12);
        expect(actual[key].z, `${key}.z`).to.be.closeTo(expected[key].z, 1e-12);
    }
    expect(actual.right.dot(actual.up)).to.be.closeTo(0, 1e-12);
    expect(actual.right.dot(actual.normal)).to.be.closeTo(0, 1e-12);
    expect(actual.up.dot(actual.normal)).to.be.closeTo(0, 1e-12);
}

/**
 * The arkship catapult's `laser` subsystem is `billboard = no` and uses a one-sided texture
 * (`dyson_cannon_charging_beam.dds` is lit over U 512..1017 only). Its visible side is the
 * attached U axis, so this is the axis that must not flip when pitch changes.
 */
function attachedRight(yawDeg: number, pitchDeg: number): THREE.Vector3 {
    return basis(yawDeg, pitchDeg, 0).right.clone()
        .transformDirection(composeParticleAttachmentMatrix(new THREE.Matrix4()));
}

describe('particle billboard axis', () => {
    it('keeps the simulation basis at pitch 45', () => {
        const axis = basis(0, 45, 0);
        const half = Math.SQRT1_2;
        expect(axis.right.x).to.be.closeTo(1, 1e-9);
        expect(axis.right.y).to.be.closeTo(0, 1e-9);
        expect(axis.right.z).to.be.closeTo(0, 1e-9);
        expect(axis.up.y).to.be.closeTo(half, 1e-9);
        expect(axis.up.z).to.be.closeTo(half, 1e-9);
        expect(axis.normal.y).to.be.closeTo(-half, 1e-9);
        expect(axis.normal.z).to.be.closeTo(half, 1e-9);
    });

    it('matches the previous inline basis across mixed angles and roll', () => {
        const cases = [
            [0, 45, 0],
            [30, -45, 25],
            [-120, 89.999, -35],
            [75, -89.999, 180],
            [-30, 90, 0.00002],
            [15, 10, -0.00002],
        ];

        for (const [yaw, pitch, roll] of cases) {
            expectSameBasis(basis(yaw!, pitch!, roll!), previousBasis(yaw!, pitch!, roll!));
        }
    });

    it('reuses caller-owned vectors without leaking roll into the next basis', () => {
        const reused = basis(40, 20, 75);
        basis(0, 45, 0, reused);
        expectSameBasis(reused, previousBasis(0, 45, 0));
    });

    it('maps the attached U axis to -X at zero yaw, independent of pitch', () => {
        for (const pitch of [-90, -45, 0, 45, 90]) {
            const right = attachedRight(0, pitch);
            expect(right.x).to.be.closeTo(-1, 1e-9);
            expect(right.y).to.be.closeTo(0, 1e-9);
            expect(right.z).to.be.closeTo(0, 1e-9);
        }
    });

    it('keeps yaw on the attached U axis without a pitch-dependent flip', () => {
        for (const pitch of [-45, 0, 45]) {
            const right = attachedRight(30, pitch);
            expect(right.x).to.be.closeTo(-Math.cos(Math.PI / 6), 1e-9);
            expect(right.y).to.be.closeTo(0, 1e-9);
            expect(right.z).to.be.closeTo(Math.sin(Math.PI / 6), 1e-9);
        }
    });
});
