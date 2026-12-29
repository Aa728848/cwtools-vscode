import { expect } from 'chai';
import { parseAmbientObjectFile, parseMegastructureFile, resolvePrefixedEntityName, resolveSolarEntityName } from '../../extension/solarSystemObjects';

describe('solar system megastructure and ambient object definitions', () => {
    it('parses megastructure entity, construction_entity, offsets, @vars, plane/scale/rotation flags, and build_type', () => {
        const defs = parseMegastructureFile(`
@offset_x = 12
@offset_y = -20
demo_gate = {
    entity = "demo_gate_entity"
    construction_entity = "platform_entity"
    construction_scale = 1.2
    place_entity_on_planet_plane = no
    entity_offset = { x = @offset_x y = @offset_y z = 5 }
    plane_offset = 6
    scale_offset = yes
    scales_with_planet = yes
    rotate_to_center = yes
    build_type = inside_gravity_well
    scale = 1.5
}
legacy_outside_mega = {
    entity = "relay_entity"
    build_outside_gravity_well = yes
}
default_plane_mega = {
    entity = "ring_entity"
}
`);
        expect(defs).to.have.lengthOf(3);
        expect(defs[0]).to.deep.equal({
            key: 'demo_gate',
            entity: 'demo_gate_entity',
            constructionEntity: 'platform_entity',
            placeOnPlanetPlane: false,
            entityOffset: [12, -20],
            planeOffset: 6,
            scaleOffset: true,
            scalesWithPlanet: true,
            rotateToCenter: true,
            constructionScale: 1.2,
            buildType: 'inside_gravity_well',
        });
        expect(defs[1]!.buildType).to.equal('outside_gravity_well');
        expect(defs[2]!.placeOnPlanetPlane).to.equal(true);
        expect(defs[2]!.entityOffset).to.deep.equal([0, 0]);
        expect(defs[2]!.planeOffset).to.equal(0);
        expect(defs[2]!.constructionScale).to.equal(1);
        expect(defs[2]!.buildType).to.equal('around_planet');
    });

    it('parses ambient object entity, selectable, and show_name flags without non-existent scale field', () => {
        const defs = parseAmbientObjectFile(`
demo_debris = {
    entity = "debris_entity"
    scale = 2.5
    selectable = yes
    show_name = no
}
default_ambient = {
    entity = "small_rock_entity"
}
`);
        expect(defs).to.have.lengthOf(2);
        expect(defs[0]).to.deep.equal({
            key: 'demo_debris',
            entity: 'debris_entity',
            selectable: true,
            showName: false,
        });
        expect(defs[1]!.selectable).to.equal(false);
        expect(defs[1]!.showName).to.equal(true);
    });

    it('parses vanilla ambient_object wrapper blocks keyed by name', () => {
        const defs = parseAmbientObjectFile(`
ambient_object = {
    name = "space_storm_1"
    entity = "space_storm_1_entity"
    selectable = no
    show_name = no
}
ambient_object = {
    entity = "missing_name_entity"
}
`);
        expect(defs).to.have.lengthOf(1);
        expect(defs[0]).to.deep.equal({
            key: 'space_storm_1',
            entity: 'space_storm_1_entity',
            selectable: false,
            showName: false,
        });
    });

    it('resolves vanilla planet and star entity naming conventions while skipping random pools', () => {
        const available = new Set([
            'alpine_planet_01_entity',
            'g_star_class_star_entity',
            'a_star_class_star_entity',
            'neutron_star_entity',
            'custom_exact_entity',
        ]);
        const has = (name: string) => available.has(name);

        expect(resolveSolarEntityName('custom_exact_entity', 'pc_alpine', 'planet', 'sc_g', has)).to.equal('custom_exact_entity');
        expect(resolveSolarEntityName('alpine_planet', 'pc_alpine', 'planet', 'sc_g', has)).to.equal('alpine_planet_01_entity');
        expect(resolveSolarEntityName(undefined, 'pc_g_star', 'star', 'sc_g', has)).to.equal('g_star_class_star_entity');
        expect(resolveSolarEntityName(undefined, 'star', 'star', 'sc_a', has)).to.equal('a_star_class_star_entity');
        expect(resolveSolarEntityName('neutron_star', 'pc_neutron_star', 'star', 'sc_neutron_star', has)).to.equal('neutron_star_entity');
        expect(resolveSolarEntityName(undefined, 'rl_unhabitable_planets', 'planet', 'sc_g', has)).to.equal(undefined);
        expect(resolveSolarEntityName(undefined, 'ideal_planet_class', 'planet', 'sc_g', has)).to.equal(undefined);
    });

    it('falls back to graphical culture prefixes for unprefixed construction entities', () => {
        const available = new Set([
            'mammalian_01_construction_platform_entity',
            'avian_01_construction_platform_entity',
            'custom_stage_entity',
        ]);
        const has = (name: string) => available.has(name);

        expect(resolvePrefixedEntityName('custom_stage_entity', 'avian_01', has)).to.equal('custom_stage_entity');
        expect(resolvePrefixedEntityName('construction_platform_entity', 'avian_01', has)).to.equal('avian_01_construction_platform_entity');
        expect(resolvePrefixedEntityName('construction_platform_entity', undefined, has)).to.equal('mammalian_01_construction_platform_entity');
        expect(resolvePrefixedEntityName('nonexistent_entity', 'avian_01', has)).to.equal(undefined);
    });
});
