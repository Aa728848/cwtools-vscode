import { expect } from 'chai';
import * as THREE from 'three';
import { billboardAxis } from '../../webview/particleSimulation';
import { composeParticleAttachmentMatrix } from '../../webview/particleAttachmentTransform';

/**
 * The arkship catapult's `laser` subsystem is `billboard = no` and uses a one-sided texture
 * (`dyson_cannon_charging_beam.dds` is lit over U 512..1017 only). Its visible side is the
 * attached U axis, so this is the axis that must not flip when pitch changes.
 */
function attachedRight(yawDeg: number, pitchDeg: number): THREE.Vector3 {
    const axis = billboardAxis(yawDeg, pitchDeg, 0);
    return new THREE.Vector3(...axis.right)
        .transformDirection(composeParticleAttachmentMatrix(new THREE.Matrix4()));
}

describe('particle billboard axis', () => {
    it('keeps the simulation basis at pitch 45', () => {
        const axis = billboardAxis(0, 45, 0);
        const half = Math.SQRT1_2;
        expect(axis.right[0]).to.be.closeTo(1, 1e-9);
        expect(axis.right[1]).to.be.closeTo(0, 1e-9);
        expect(axis.right[2]).to.be.closeTo(0, 1e-9);
        expect(axis.up[1]).to.be.closeTo(half, 1e-9);
        expect(axis.up[2]).to.be.closeTo(half, 1e-9);
        expect(axis.normal[1]).to.be.closeTo(-half, 1e-9);
        expect(axis.normal[2]).to.be.closeTo(half, 1e-9);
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
