import { expect } from 'chai';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
    classesForEntity, clearCelestialClassCache, loadCelestialClasses, starWorldFor,
} from '../../extension/planetClasses';

describe('planet/star class payload', () => {
    let root: string;

    beforeEach(() => {
        root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdx-classes-'));
        fs.mkdirSync(path.join(root, 'common', 'planet_classes'), { recursive: true });
        fs.mkdirSync(path.join(root, 'common', 'star_classes'), { recursive: true });
        fs.writeFileSync(path.join(root, 'common', 'planet_classes', 'test.txt'), `
@scale = 2.0
pc_test = {
    entity = test_entity
    entity_scale = @scale
    atmosphere_color = hsv { 0.55 0.3 0.75 }
    atmosphere_intensity = 1.0
    atmosphere_width = 0.5
    planet_size = { 10 20 }
}
`, 'utf8');
        fs.writeFileSync(path.join(root, 'common', 'star_classes', 'test.txt'), `
sc_test = {
    class = g_star
    planet = { key = pc_test }
    planet = { key = pc_other }
}
`, 'utf8');
        clearCelestialClassCache();
    });

    afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

    it('reads the fields the model preview needs', async () => {
        const index = await loadCelestialClasses([root]);
        const info = index.planetClasses.find(item => item.key === 'pc_test')!;
        expect(info.entity).to.equal('test_entity');
        expect(info.entityScale).to.equal(2);
        expect(info.atmosphereIntensity).to.equal(1);
        expect(info.atmosphereWidth).to.equal(0.5);
        expect(info.planetSizeMin).to.equal(10);
        expect(info.planetSizeMax).to.equal(20);
        expect(info.atmosphereColor).not.to.equal(undefined);
    });

    it('finds the class by entity prefix and the star world by planet key', async () => {
        const index = await loadCelestialClasses([root]);
        expect(classesForEntity('test_entity_01', index).map(info => info.key)).to.deep.equal(['pc_test']);
        expect(starWorldFor('pc_test', index)).to.equal('g_star');
        expect(starWorldFor(null, index)).to.equal(undefined);
    });
});
