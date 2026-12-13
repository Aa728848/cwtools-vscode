import { expect } from 'chai';
import * as fs from 'fs';
import * as path from 'path';
import { classifyShader } from '../../webview/entityModelRuntime';

describe('star and atmosphere materials', () => {
    const root = path.resolve(__dirname, '../../..');
    const host = fs.readFileSync(path.join(root, 'client/extension/entityPanel.ts'), 'utf8');
    const webview = fs.readFileSync(path.join(root, 'client/webview/entityModelRuntime.ts'), 'utf8');

    it('routes star and atmosphere shaders before the generic PBR fallback', () => {
        expect(classifyShader('PdxMeshStar')).to.equal('star');
        expect(classifyShader('PdxMeshNeutronStarShell')).to.equal('star');
        expect(classifyShader('PdxMeshAtmosphere')).to.equal('atmosphere');
        expect(classifyShader('PdxMeshAtmosphereStar')).to.equal('atmosphere');
    });

    it('has a star surface and an additive shell path', () => {
        expect(webview).to.include('installStarMaterial');
        expect(webview).to.include('upgradeAtmosphereMaterial');
        expect(webview).to.include('THREE.AdditiveBlending');
    });

    it('carries the class and star-world payload', () => {
        expect(host).to.include('planetClasses: planetClasses.map');
        expect(host).to.include('planetClassKey,');
        expect(host).to.include('starClassWorld: starClassWorld ?? null');
    });
});
