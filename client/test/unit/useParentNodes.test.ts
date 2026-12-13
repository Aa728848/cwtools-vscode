import { expect } from 'chai';
import * as fs from 'fs';
import * as path from 'path';

describe('particle use_parent_nodes', () => {
    const root = path.resolve(__dirname, '../../..');
    const preview = fs.readFileSync(path.join(root, 'client/webview/entityPreview.ts'), 'utf8');

    it('keeps the event field on the webview contract', () => {
        expect(preview).to.include('useParentNodes?: boolean;');
    });

    it('walks the parent entity chain before falling back to the local origin', () => {
        expect(preview).to.include('event.useParentNodes === true');
        expect(preview).to.include('runtime.entityRoot.parent');
        expect(preview).to.include('findParticleAnchor(event.node, parent)');
        expect(preview).to.include("it plays at the entity\\'s own origin");
    });
});
