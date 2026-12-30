import { expect } from 'chai';
import { planetScaleForSystemZoom, resolvePreviewPlanetSize } from '../../webview/solarSystemScale';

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

describe('solar-system default planet size', () => {
    it('uses planet_size class ranges for omitted or random initializer sizes', () => {
        expect(resolvePreviewPlanetSize(15, true, { planetSizeMin: 20, planetSizeMax: 30 }, 15)).to.equal(25);
        expect(resolvePreviewPlanetSize(15, true, { planetSizeMin: 12, planetSizeMax: 30 }, 15)).to.equal(21);
    });

    it('preserves explicit initializer sizes and supports single-valued class defaults', () => {
        expect(resolvePreviewPlanetSize(17, false, { planetSizeMin: 20, planetSizeMax: 30 }, 15)).to.equal(17);
        expect(resolvePreviewPlanetSize(1, true, { planetSizeMin: 5, planetSizeMax: 5 }, 15)).to.equal(5);
        expect(resolvePreviewPlanetSize(15, true, undefined, 15)).to.equal(15);
    });
});
