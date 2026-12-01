import { expect } from 'chai';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { shouldAutoRefreshProjectKnowledge } from '../../extension/projectKnowledgePolicy';

describe('project knowledge auto-refresh policy', () => {
    let root = '';

    beforeEach(() => {
        root = fs.mkdtempSync(path.join(os.tmpdir(), 'cwtools-knowledge-policy-'));
    });

    afterEach(() => {
        const profile = path.join(root, '.cwtools', 'project', 'profile.json');
        try { fs.unlinkSync(profile); } catch { /* absent */ }
        for (const dir of ['.cwtools/project', '.cwtools', '']) {
            try { fs.rmdirSync(path.join(root, dir)); } catch { /* non-empty or absent */ }
        }
    });

    it('does not auto-create project knowledge before explicit initialization', () => {
        expect(shouldAutoRefreshProjectKnowledge({ workspaceRoot: root, projectSupported: true })).to.equal(false);
    });

    it('allows refresh after an explicit profile exists', () => {
        const profile = path.join(root, '.cwtools', 'project', 'profile.json');
        fs.mkdirSync(path.dirname(profile), { recursive: true });
        fs.writeFileSync(profile, '{}\n', 'utf8');

        expect(shouldAutoRefreshProjectKnowledge({ workspaceRoot: root, projectSupported: true })).to.equal(true);
    });

    it('never refreshes an unsupported workspace even if a profile was left behind', () => {
        const profile = path.join(root, '.cwtools', 'project', 'profile.json');
        fs.mkdirSync(path.dirname(profile), { recursive: true });
        fs.writeFileSync(profile, '{}\n', 'utf8');

        expect(shouldAutoRefreshProjectKnowledge({ workspaceRoot: root, projectSupported: false })).to.equal(false);
    });
});
