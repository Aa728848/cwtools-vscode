import { expect } from 'chai';
import * as fs from 'fs';
import * as path from 'path';

describe('animation scale tracks', () => {
    const root = path.resolve(__dirname, '../../..');
    const preview = fs.readFileSync(path.join(root, 'client/webview/entityPreview.ts'), 'utf8');

    it('keys scale only when the bone sa mask samples it', () => {
        expect(preview).to.include("const sampledScale = (bone.animatedChannels ?? '').includes('s');");
        expect(preview).to.include('if (sampledScale && bone.scales && sCount > 0)');
        expect(preview).not.to.include('if (bone.scales && sCount > 0) {\n            const scaleData');
    });
});
