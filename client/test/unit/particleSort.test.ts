import { expect } from 'chai';
import * as fs from 'fs';
import * as path from 'path';
import { sortModeOf } from '../../webview/particleRenderer';
import type { Subsystem } from '../../webview/particleTypes';

function subsystem(sort?: string): Subsystem {
    return { name: 's', sort } as unknown as Subsystem;
}

describe('particle sort semantics', () => {
    const root = path.resolve(__dirname, '../../..');
    const renderer = fs.readFileSync(path.join(root, 'client/webview/particleRenderer.ts'), 'utf8');
    const simulation = fs.readFileSync(path.join(root, 'client/webview/particleSimulation.ts'), 'utf8');

    it('maps the three engine cases and leaves the default unsorted', () => {
        expect(sortModeOf(subsystem('depth'))).to.equal('depth');
        expect(sortModeOf(subsystem('distance'))).to.equal('distance');
        expect(sortModeOf(subsystem('age'))).to.equal('age');
        expect(sortModeOf(subsystem())).to.equal(null);
        expect(sortModeOf(subsystem('none'))).to.equal(null);
    });

    it('does not force a sort for non-additive systems', () => {
        expect(renderer).not.to.include('!isAdditive(subsystem)');
        expect(renderer).to.include('batch.invertSort ? da - db : db - da');
        expect(renderer).to.include("batch.sortMode === 'age'");
        expect(simulation).to.include('this.buffer.ages[count] = ageSeconds;');
    });
});
