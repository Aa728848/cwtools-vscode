import { expect } from 'chai';
import { queryInterfaceKnowledge } from 'cwtools-shared';

describe('Stellaris Interface knowledge', () => {
    it('returns source-verified crash-risk rules without the stale wiki snapshot', () => {
        const result = queryInterfaceKnowledge({
            topic: 'buttons_and_effects',
            elementType: 'effectButtonType',
        });
        const source = result.source as Record<string, unknown>;
        const engineGuidance = result.engineGuidance as Record<string, unknown>;
        const critical = engineGuidance.criticalSafetyRules as Array<Record<string, unknown>>;

        expect(result.status).to.equal('ready');
        expect(result.scope).to.equal('stellaris_interface');
        expect(result.version).to.equal(2);
        expect(source.engineSource).to.include('4.6');
        expect((source.vanillaCorpus as Record<string, unknown>).guiFiles).to.equal(181);
        expect(source).to.not.have.property('revisionId');
        expect(JSON.stringify(result)).to.not.include('CC BY-SA');
        expect(critical.map(entry => entry.id)).to.include.members([
            'preserve_engine_bound_controls',
            'custom_window_contract',
        ]);
        expect(engineGuidance.instruction).to.include('Never delete');
    });

    it('ranks button and effect relationships for effectButtonType queries', () => {
        const result = queryInterfaceKnowledge({
            topic: 'buttons_and_effects',
            query: 'button action effect',
            elementType: 'effectButtonType',
            limit: 1,
        });
        const engineGuidance = result.engineGuidance as Record<string, unknown>;
        const entries = engineGuidance.entries as Array<Record<string, unknown>>;

        expect(entries).to.have.length(1);
        expect(entries[0]?.id).to.equal('button_types_and_effects');
        expect(entries[0]?.summary).to.include('/common/button_effects/');
    });

    it('returns parser and preview support for element-specific sizing rules', () => {
        const result = queryInterfaceKnowledge({
            topic: 'sizes',
            elementType: 'instantTextBoxType',
            limit: 1,
        });
        const entry = (result.engineGuidance as { entries: Array<Record<string, unknown>> }).entries[0]!;
        const evidence = entry.evidence as { engine: string[]; repository: string[] };

        expect(entry.id).to.equal('size_resolution_rules');
        expect(evidence.engine.join(' ')).to.include('CInstantTextBoxType::ReadMember');
        expect((entry.implementation as Record<string, unknown>).status).to.equal('partial');
    });

    it('bounds malformed limits and falls back to all topics', () => {
        const result = queryInterfaceKnowledge({ topic: 'not-a-topic', limit: 999 });
        const engineGuidance = result.engineGuidance as Record<string, unknown>;
        const entries = engineGuidance.entries as Array<Record<string, unknown>>;

        expect(result.topic).to.equal('all');
        expect(entries.length).to.be.at.most(10);
    });

    it('separates engine guidance, repository implementation, project facts and unresolved checks', () => {
        const result = queryInterfaceKnowledge({ topic: 'all' });
        const projectGraph = result.projectGraph as Record<string, unknown>;
        const vanillaContract = result.vanillaContract as Record<string, unknown>;
        const implementation = result.repoImplementation as Record<string, unknown>;
        const unresolved = result.unresolved as string[];

        expect(projectGraph.available).to.equal(false);
        expect(vanillaContract.available).to.equal(false);
        expect(implementation.status).to.equal('partial');
        expect((implementation.knownLimits as string[]).join(' ')).to.include('runtime');
        expect(Array.isArray(unresolved)).to.equal(true);
        expect(unresolved.length).to.be.greaterThan(0);
        expect(unresolved.some(text => text.includes('in-game'))).to.equal(true);
    });
});
