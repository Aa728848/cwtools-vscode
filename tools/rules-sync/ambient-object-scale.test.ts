import { expect } from 'chai';
import * as fs from 'fs';
import * as path from 'path';

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const EFFECTS_CWT = path.join(REPO_ROOT, 'submodules', 'cwtools-stellaris-config', 'config', 'effects.cwt');

describe('Stellaris create_ambient_object scripted_scale rule', () => {
    it('accepts literal and variable scale expressions', () => {
        const text = fs.readFileSync(EFFECTS_CWT, 'utf8');
        const start = text.indexOf('alias[effect:create_ambient_object] = {');
        expect(start, 'create_ambient_object alias').to.be.greaterThan(-1);
        const end = text.indexOf('\n}', start);
        expect(end, 'create_ambient_object alias end').to.be.greaterThan(start);
        const block = text.slice(start, end);

        // The engine reads a numeric literal or a scripted variable here; the
        // old two-value enum rejected valid uses such as scripted_scale = 0.0125.
        expect(block).to.contain('scripted_scale = variable_field');
        expect(block).not.to.contain('scripted_scale = enum[scripted_scale_type]');
        expect(text).not.to.contain('enum[scripted_scale_type]');
    });
});
