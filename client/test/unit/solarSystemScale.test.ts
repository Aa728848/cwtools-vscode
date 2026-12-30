import { expect } from 'chai';
import { planetScaleForSystemZoom } from '../../webview/solarSystemScale';

describe('solar-system planet scale interpolation', () => {
    it('uses every PLANET_SCALE_SYSTEM stop at the matching camera zoom threshold', () => {
        expect([0.025, 0.1, 0.25, 0.5, 1, 1.5, 3].map(planetScaleForSystemZoom))
            .to.deep.equal([0.425, 0.325, 0.35, 0.5, 0.5, 0.5, 0.75]);
    });

    it('linearly interpolates between thresholds and clamps outside the camera range', () => {
        expect(planetScaleForSystemZoom(1.6)).to.be.closeTo(0.5166666667, 1e-9);
        expect(planetScaleForSystemZoom(0.001)).to.equal(0.425);
        expect(planetScaleForSystemZoom(4)).to.equal(0.75);
        expect(planetScaleForSystemZoom(Number.NaN)).to.equal(0.5);
    });
});
