import { expect } from 'chai';
import * as fs from 'fs';
import * as path from 'path';

describe('solar system 3D animation, attachment and ambient scale parity', () => {
    const root = path.resolve(__dirname, '../../..');
    const protocol = fs.readFileSync(path.join(root, 'client/shared/solarSystemSceneProtocol.ts'), 'utf8');
    const host = fs.readFileSync(path.join(root, 'client/extension/solarSystemPanel.ts'), 'utf8');
    const webview = fs.readFileSync(path.join(root, 'client/webview/solarSystem3D.ts'), 'utf8');
    const preview = fs.readFileSync(path.join(root, 'client/webview/solarSystemPreview.ts'), 'utf8');

    it('forwards locator parentJoint and resolves two-step .anim files relative to mesh directory', () => {
        expect(protocol).to.match(/parentJoint\?:\s*string;/);
        expect(host).to.include('parentJoint: l.parentJoint,');
        expect(host).to.include('lookupGraphAnim(mappedType)');
        expect(host).to.include('resolveCaseInsensitivePath(path.join(meshFileDir, fileName))');
        expect(host).to.include('const suffix = `_${fileName}`.toLowerCase();');
    });

    it('uses normalized Skeleton + SkinnedMesh with leaf-bone fallback for rigged entities', () => {
        expect(webview).to.include("import { submeshIsSkinned } from './meshSkinning';");
        expect(webview).to.include('buildSkeletonFromParsedBones(skeleton, 1.0, true)');
        expect(webview).to.include('new THREE.Skeleton(builtSkel.orderedBones)');
        expect(webview).to.include('const shapeIsSkinned = submeshIsSkinned(sharedSkeleton !== null, shape.skeleton.length > 0);');
        expect(webview).to.include('new THREE.SkinnedMesh(geo, placeholder)');
        expect(webview).to.include('skinned.bind(sharedSkeleton, new THREE.Matrix4());');
        expect(webview).to.include('1.0 / sharedBindScale');
    });

    it('attaches particles and child entities to bones/parentJoint using composeParticleAttachmentMatrix', () => {
        expect(webview).to.include("import { composeParticleAttachmentMatrix } from './particleAttachmentTransform';");
        expect(webview).to.include('const parentBone = scriptLoc.parentJoint ? findBoneByName(scriptLoc.parentJoint) : undefined;');
        expect(webview).to.include('const parentBone = meshLoc.parentBone ? findBoneByName(meshLoc.parentBone) : undefined;');
        expect(webview).to.include('const directBone = findBoneByName(nodeName);');
        expect(webview).to.include('composeParticleAttachmentMatrix(anchor.matrixWorld, new THREE.Matrix4())');
        expect(webview).to.include('composeParticleAttachmentMatrix(entry.anchor.matrixWorld, entry.attachment);');
    });

    it('applies scripted_scale override and full bounding sphere displaySize for entity_scale_to_size ambients', () => {
        expect(webview).to.include('computeFullEntityMeshRadius');
        expect(webview).to.include('const parsedScriptedScale = amb.scriptedScale !== undefined ? Number(amb.scriptedScale) : NaN;');
        expect(webview).to.include('const isScaledToHost = Boolean(amb.entityScaleToSize && hostMeta && hostMeta.displaySize > 0);');
        expect(webview).to.include('if (this.readableScale && !isStorm && !isScaledToHost)');
    });

    it('skips placeholder spheres for explicit empty locator entities and omits starbase/fleet placeholders', () => {
        expect(webview).to.include('isExplicitEmptyEntity');
        expect(webview).to.include("meshLower === 'locator_mesh' || nameLower === 'empty_section_entity'");
        expect(webview).to.not.include('tacticalGroup');
        expect(webview).to.not.include('sys.starbases');
        expect(webview).to.not.include('sys.fleets');
    });

    it('computes real vertex bounding sphere radius and preserves place_entity_on_planet_plane=no height in readable mode', () => {
        expect(webview).to.include('v.fromBufferAttribute(pos, i).applyMatrix4(mat);');
        expect(webview).to.include('const invFrame = root.parent');
        expect(webview).to.not.include('box.getBoundingSphere(new THREE.Sphere())');
        expect(webview).to.include('const basePlaneY = def?.placeOnPlanetPlane === false');
    });

    it('defaults to game scale and migrates legacy implicit readable state once', () => {
        expect(preview).to.include('const SCALE_MODE_VERSION = 2;');
        expect(preview).to.include('persistedViewState.scaleModeVersion === SCALE_MODE_VERSION');
        expect(preview).to.include("? (persistedViewState.scaleMode ?? 'true')");
        expect(preview).to.include(": 'true';");
        expect(preview).to.include('scaleModeVersion: SCALE_MODE_VERSION,');
    });

    it('uses the game noise generator and seed for unoriented ambient yaw', () => {
        expect(webview).to.include("import { SolarSystemNoiseRandom } from './solarSystemNoiseRandom';");
        expect(webview).to.include('const ambientYawRandom = new SolarSystemNoiseRandom(1234);');
        expect(webview).to.include(': ambientYawRandom.nextYawRadians();');
        expect(webview).to.not.include('yawRand() * Math.PI * 2');
    });

    it('recomputes planet and host-following scales when the camera zoom settles', () => {
        expect(webview).to.include("from './solarSystemScale';");
        expect(webview).to.include("this.controls.addEventListener('end', () => this.schedulePlanetScaleRefresh());");
        expect(webview).to.include('return planetSize * 0.1 * entityScale * moonFactor * this.planetScaleFactor;');
        expect(webview).to.include('this.planetScaleFactor = this.gamePlanetScaleForCurrentCamera();');
    });

    it('propagates planet class size ranges and uses them when initializer size is absent', () => {
        expect(host).to.include('planetSizeMin: info.planetSizeMin,');
        expect(host).to.include('planetSizeMax: info.planetSizeMax,');
        expect(protocol).to.include('planetSizeMin?: number;');
        expect(webview).to.include("import { planetScaleForSystemZoom, resolvePreviewPlanetSize } from './solarSystemScale';");
        expect(webview).to.include('body.sizeUsesClassDefault,');
    });

    it('applies both entity_offset components in the system plane', () => {
        expect(webview).to.include('const mx = mega.resolvedX * s + off[0] * offsetScale * s;');
        expect(webview).to.include('const mz = mega.resolvedY * s + off[1] * offsetScale * s;');
        expect(webview).to.not.include('不使用 entity_offset.y');
    });

    it('does not use orbit_angle as orientation at the system origin', () => {
        expect(webview).to.include('holder.rotation.y = -Math.atan2(mega.resolvedY, mega.resolvedX);');
        expect(webview).to.include('holder.rotation.y = 0;');
        expect(webview).to.not.include('holder.rotation.y = -(mega.resolvedAngleDeg * Math.PI) / 180;');
    });
});
