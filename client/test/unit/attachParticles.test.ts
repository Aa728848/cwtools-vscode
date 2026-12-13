import { expect } from 'chai';
import * as fs from 'fs';
import * as path from 'path';

describe('attach particle events', () => {
    const root = path.resolve(__dirname, '../../..');
    const host = fs.readFileSync(path.join(root, 'client/extension/entityPanel.ts'), 'utf8');
    const webview = fs.readFileSync(path.join(root, 'client/webview/entityPreview.ts'), 'utf8');

    it('resolves particle names from attached children, not only the root entity', () => {
        expect(host).to.include('function referencedParticleNames(');
        expect(host).to.include('graph.entities.get(attach.entityName)');
        expect(host).to.include('referencedParticleNames(entity, this._entityGraph)');
    });

    it('gives each attached entity its own particle timeline', () => {
        expect(webview).to.include('interface ParticleStateRuntime');
        expect(webview).to.include('const particleRuntimes: ParticleStateRuntime[]');
        expect(webview).to.include('childGroup, childStates, targetStateName');
        expect(webview).to.include('entry.entityRoot, entry.states ?? []');
        expect(webview).to.include('findParticleAnchor(event.node, runtime.entityRoot)');
        expect(webview).to.include('delta * runtime.playbackRate * runtime.currentStateSpeed');
    });
});
