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
    # ringworld = yes
}
pc_ring_fixed = {
    entity = ring_entity
    entity_scale = 1.0
    fixed_entity_scale = yes
    ringworld = yes
}
pc_ast = {
    entity = asteroid_entity
    entity_scale = 1.5
    asteroid = yes
}
pc_star_flag = {
    entity = star_entity
    entity_scale = 20.0
    star = yes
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
        // 注释中的 `# ringworld = yes` 不得被误判
        expect(info.isRingWorld).to.equal(undefined);

        const ring = index.planetClasses.find(item => item.key === 'pc_ring_fixed')!;
        expect(ring.fixedEntityScale).to.equal(true);
        expect(ring.isRingWorld).to.equal(true);

        const ast = index.planetClasses.find(item => item.key === 'pc_ast')!;
        expect(ast.isAsteroid).to.equal(true);

        const star = index.planetClasses.find(item => item.key === 'pc_star_flag')!;
        expect(star.isStar).to.equal(true);
    });

    it('finds the class by entity prefix and the star world by planet key', async () => {
        const index = await loadCelestialClasses([root]);
        expect(classesForEntity('test_entity_01', index).map(info => info.key)).to.deep.equal(['pc_test']);
        expect(starWorldFor('pc_test', index)).to.equal('g_star');
        expect(starWorldFor(null, index)).to.equal(undefined);
    });
});
