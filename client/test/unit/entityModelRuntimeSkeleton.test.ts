import { expect } from 'chai';
import * as THREE from 'three';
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

function rootRig(inverseBindMatrix: Float32Array): ParsedBone[] {
    return [{ name: 'root', index: 0, parentIndex: -1, inverseBindMatrix }];
}

function expectSameMatrix(actual: THREE.Matrix4, expected: THREE.Matrix4): void {
    for (let i = 0; i < 16; i++) {
        expect(actual.elements[i]).to.be.closeTo(expected.elements[i]!, 1e-6);
    }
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

    it('keeps non-uniform bind scales on the authored path', () => {
        const rigs = [
            new Float32Array([0.5, 0, 0, 0, 0.25, 0, 0, 0, 0.125, 1, -2, 0.5]),
            new Float32Array([100, 0, 0, 0, 100, 0, 0, 0, 99.98, 0, 0, 0]),
        ];

        for (const inverseBindMatrix of rigs) {
            const authored = buildSkeletonFromParsedBones(rootRig(inverseBindMatrix));
            const normalized = buildSkeletonFromParsedBones(rootRig(inverseBindMatrix), 1, true);
            expect(authored).not.to.equal(null);
            expect(normalized).not.to.equal(null);

            expect(normalized!.bindScale).to.equal(1);
            expectSameMatrix(normalized!.root.matrixWorld, authored!.root.matrixWorld);
        }
    });

    it('accepts a near-uniform bind scale within the relative tolerance', () => {
        const built = buildSkeletonFromParsedBones(rootRig(new Float32Array([
            0.5, 0, 0,
            0, 0.5, 0,
            0, 0, 0.499975,
            0, 0, 0,
        ])), 1, true);
        expect(built).not.to.equal(null);

        expect(built!.bindScale).to.be.closeTo(2.0000333, 1e-5);
        expect(built!.root.scale.x).to.be.closeTo(1, 1e-3);
        expect(built!.root.scale.y).to.be.closeTo(1, 1e-3);
        expect(built!.root.scale.z).to.be.closeTo(1, 1e-3);
    });

    it('keeps a sheared bind basis on the authored path', () => {
        const world = new THREE.Matrix4().makeBasis(
            new THREE.Vector3(1, 0, 0),
            new THREE.Vector3(Math.SQRT1_2, Math.SQRT1_2, 0),
            new THREE.Vector3(0, 0, 1),
        );
        const inverseBindMatrix = new Float32Array(world.clone().invert().elements.slice(0, 12));
        const authored = buildSkeletonFromParsedBones(rootRig(inverseBindMatrix));
        const normalized = buildSkeletonFromParsedBones(rootRig(inverseBindMatrix), 1, true);
        expect(authored).not.to.equal(null);
        expect(normalized).not.to.equal(null);

        expect(normalized!.bindScale).to.equal(1);
        expectSameMatrix(normalized!.root.matrixWorld, authored!.root.matrixWorld);
    });
});
