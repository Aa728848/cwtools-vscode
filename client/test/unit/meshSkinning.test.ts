import { expect } from 'chai';
import * as fs from 'fs';
import * as path from 'path';
import { submeshIsSkinned } from '../../webview/meshSkinning';

describe('per-object mesh skinning', () => {
    const root = path.resolve(__dirname, '../../..');
    const preview = fs.readFileSync(path.join(root, 'client/webview/entityPreview.ts'), 'utf8');

    it('skins only objects that declared their own skeleton', () => {
        expect(submeshIsSkinned(false, false)).to.equal(false);
        expect(submeshIsSkinned(false, true)).to.equal(false);
        expect(submeshIsSkinned(true, false)).to.equal(false);
        expect(submeshIsSkinned(true, true)).to.equal(true);
    });

    it('keeps a static object rigid beside an animated object', () => {
        // `dmct_2.mesh`: the ring object has a skeleton, the outer frame has none.
        const modelHasSkeleton = true;
        expect(submeshIsSkinned(modelHasSkeleton, true)).to.equal(true);
        expect(submeshIsSkinned(modelHasSkeleton, false)).to.equal(false);
    });

    it('wires the decision into geometry scale and binding', () => {
        expect(preview).to.include('submeshIsSkinned(sharedSkeleton !== null, shape.skeleton.length > 0)');
        expect(preview).to.include('shapeIsSkinned ? meshScale / sharedBindScale : meshScale');
        expect(preview).to.include('if (shapeIsSkinned && sharedSkeleton)');
    });
});
