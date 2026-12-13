import { expect } from 'chai';
import {
    childStateTarget, chooseStateVariant, mappedChildState, stateChanceWeight,
    stateSpeed, stateStartTime,
} from '../../webview/attachState';

describe('attach state helpers', () => {
    it('reads animation_speed and defaults to 1', () => {
        expect(stateSpeed({ name: 'idle', animationSpeed: 0 })).to.equal(0);
        expect(stateSpeed({ name: 'idle', animationSpeed: -1 })).to.equal(-1);
        expect(stateSpeed({ name: 'idle' })).to.equal(1);
        expect(stateSpeed(null)).to.equal(1);
    });

    it('weights same-named state blocks by the previous state', () => {
        const idle = { name: 'idle', chanceByPrevious: { move: 0 }, chanceDefault: 5 };
        expect(stateChanceWeight(idle, 'move')).to.equal(0);
        expect(stateChanceWeight(idle, 'idle')).to.equal(5);
        expect(stateChanceWeight({ name: 'idle', chance: 2 }, null)).to.equal(2);
        expect(stateChanceWeight({ name: 'idle' }, null)).to.equal(1);
    });

    it('picks the only non-zero variant deterministically', () => {
        const states = [
            { name: 'idle', chanceByPrevious: { idle: 0 }, chanceDefault: 1 },
            { name: 'idle', chanceByPrevious: { idle: 1 }, chanceDefault: 1 },
        ];
        const picked = chooseStateVariant(states, 'idle', 'idle');
        expect(picked).to.equal(states[1]);
    });

    it('maps parent states by attach group and falls back to inheritance', () => {
        const parent = { name: 'idle', propagateState: { effects: 'idle_closing' } };
        expect(mappedChildState(parent, 'effects', false, 'idle')).to.equal('idle_closing');
        expect(mappedChildState(parent, 'main', true, 'idle')).to.equal('idle');
        expect(mappedChildState(parent, 'main', false, 'idle')).to.equal(undefined);
        expect(childStateTarget(parent, 'main', false, 'idle', 'default_child')).to.equal('default_child');
    });

    it('applies time_offset as a start inside the span', () => {
        expect(stateStartTime(2, { name: 'idle', timeOffset: [0.25, 0.25] })).to.equal(0.25);
        expect(stateStartTime(2, { name: 'idle', timeOffset: [2.5, 2.5] })).to.be.closeTo(0.5, 1e-9);
        expect(stateStartTime(2, { name: 'idle' })).to.equal(0);
    });
});
