import { expect } from 'chai';
import * as fs from 'fs';
import * as path from 'path';

describe('script locator parent_joint', () => {
    const root = path.resolve(__dirname, '../../..');
    const host = fs.readFileSync(path.join(root, 'client/extension/entityPanel.ts'), 'utf8');
    const webview = fs.readFileSync(path.join(root, 'client/webview/entityPreview.ts'), 'utf8');

    it('keeps the joint name in the root and attach payloads', () => {
        expect(host.match(/parentJoint: l\.parentJoint/g)?.length).to.equal(2);
    });

    it('mounts the locator on that bone instead of the locator helper group', () => {
        expect(webview).to.include('function mountScriptLocatorOnJoint(');
        expect(webview).to.include('mountScriptLocatorOnJoint(group, modelGroup, loc.parentJoint)');
        expect(webview).to.include('mountScriptLocatorOnJoint(group, childGroup, loc.parentJoint, `${child.entityName}__`)');
    });
});
