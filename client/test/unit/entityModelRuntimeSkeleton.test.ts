import { expect } from 'chai';
import { buildSkeletonFromParsedBones } from '../../webview/entityModelRuntime';
import type { ParsedBone } from '../../webview/pdxMeshParser';

/**
 * A two-bone rig authored at 1/5: the root bind is a uniform 0.2 scale and the child sits one
 * (raw) unit above it, so its inverse bind is `S(0.2)` translated by `-0.2` on Y.
 */
function scaledRig(): ParsedBone[] {
    return [
        {
            name: 'root',
            index: 0,
            parentIndex: -1,
            inverseBindMatrix: new Float32Array([
                0.2, 0, 0,
                0, 0.2, 0,
                0, 0, 0.2,
                0, 0, 0,
            ]),
        },
        {
            name: 'child',
            index: 1,
            parentIndex: 0,
            inverseBindMatrix: new Float32Array([
                0.2, 0, 0,
                0, 0.2, 0,
                0, 0, 0.2,
                0, -0.2, 0,
            ]),
        },
    ];
}

describe('entity model skeleton bind scale', () => {
    it('keeps the authored scale on the bones when normalization is off', () => {
        const built = buildSkeletonFromParsedBones(scaledRig());
        expect(built).not.to.equal(null);

        expect(built!.bindScale).to.equal(1);
        expect(built!.root.scale.x).to.be.closeTo(5, 1e-6);
        expect(built!.orderedBones[1]!.position.y).to.be.closeTo(0.2, 1e-6);
    });

    it('removes the authored scale from the bones when normalization is on', () => {
        const built = buildSkeletonFromParsedBones(scaledRig(), 1, true);
        expect(built).not.to.equal(null);

        expect(built!.bindScale).to.be.closeTo(5, 1e-6);
        expect(built!.root.scale.x).to.be.closeTo(1, 1e-6);
        expect(built!.orderedBones[1]!.position.y).to.be.closeTo(0.2, 1e-6);
    });

    it('applies the position scale after removing the authored scale', () => {
        const built = buildSkeletonFromParsedBones(scaledRig(), 2, true);
        expect(built).not.to.equal(null);

        expect(built!.orderedBones[1]!.position.y).to.be.closeTo(0.4, 1e-6);
    });
});
