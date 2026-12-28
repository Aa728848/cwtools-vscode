import { expect } from 'chai';
import { parseAmbientObjectFile, parseMegastructureFile } from '../../extension/solarSystemObjects';

describe('solar system megastructure and ambient object definitions', () => {
    it('parses megastructure entity, construction_entity, offsets, @vars, and plane flag', () => {
        const defs = parseMegastructureFile(`
@offset_x = 12
@offset_y = -20
demo_gate = {
    entity = "demo_gate_entity"
    construction_entity = "platform_entity"
    place_entity_on_planet_plane = no
    entity_offset = { x = @offset_x y = @offset_y z = 5 }
    scale = 1.5
}
default_plane_mega = {
    entity = "ring_entity"
}
`);
        expect(defs).to.have.lengthOf(2);
        expect(defs[0]).to.deep.equal({
            key: 'demo_gate',
            entity: 'demo_gate_entity',
            constructionEntity: 'platform_entity',
            placeOnPlanetPlane: false,
            entityOffset: [12, -20, 5],
            scale: 1.5,
        });
        expect(defs[1]!.placeOnPlanetPlane).to.equal(true);
        expect(defs[1]!.entityOffset).to.deep.equal([0, 0, 0]);
    });

    it('parses ambient object entity, scale, selectable, and show_name flags', () => {
        const defs = parseAmbientObjectFile(`
@debris_scale = 2.5
demo_debris = {
    entity = "debris_entity"
    scale = @debris_scale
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
            scale: 2.5,
            selectable: true,
            showName: false,
        });
        expect(defs[1]!.selectable).to.equal(false);
        expect(defs[1]!.showName).to.equal(true);
    });
});
