import { expect } from 'chai';
import { SolarSystemNoiseRandom } from '../../webview/solarSystemNoiseRandom';

describe('solar-system ambient noise random', () => {
    it('matches the game CNoiseRandom fixed-point sequence seeded with 1234', () => {
        const random = new SolarSystemNoiseRandom();
        const values = Array.from({ length: 8 }, () => random.nextFixedPoint());
        expect(values).to.deep.equal([58823, 61266, 17244, 36413, 67756, 93730, 16828, 47345]);
    });
});
