import { expect } from 'chai';
import {
    CELESTIAL_WARNING_COORDINATE_VALUE,
    SYSTEM_INNER_RADIUS_OFFSET,
    SYSTEM_MIN_INNER_RADIUS,
    SYSTEM_OUTER_RADIUS_OFFSET,
    orbitalOffsetToWorld,
    parseSolarSystemFile,
    toRelativeOrbitAngle,
} from '../../extension/solarSystemParser';

describe('solar system orbit angle resolution', () => {
    it('accumulates orbit_angle across bodies at each hierarchical level', () => {
        const [system] = parseSolarSystemFile(`
angle_test = {
    class = sc_g
    planet = {
        class = pc_g_star
        orbit_distance = 0
        orbit_angle = 10
        planet = { class = pc_a_star orbit_distance = 10 orbit_angle = 45 }
        planet = { class = pc_b_star orbit_distance = 0 orbit_angle = 45 }
    }
    planet = {
        class = pc_continental
        orbit_distance = 30
        orbit_angle = 20
        moon = { class = pc_barren_cold orbit_distance = 10 orbit_angle = 90 }
        moon = { class = pc_barren_cold orbit_distance = 0 orbit_angle = 90 }
        moon = { class = pc_barren_cold orbit_distance = 0 orbit_angle = 90 }
        moon = { class = pc_barren_cold orbit_distance = 0 orbit_angle = 90 }
    }
    planet = { class = pc_barren orbit_distance = 20 orbit_angle = 30 }
}
`);

        expect(system).to.not.equal(undefined);
        expect(system!.bodies.map(body => body.resolvedOrbitAngle)).to.deep.equal([10, 30, 60]);

        const star = system!.bodies[0]!;
        expect(star.subPlanets.map(body => body.resolvedOrbitAngle)).to.deep.equal([45, 90]);

        const planet = system!.bodies[1]!;
        expect(planet.moons.map(moon => moon.resolvedOrbitAngle)).to.deep.equal([90, 180, 270, 360]);
        expect(planet.moons.map(moon => moon.resolvedOrbitRadius)).to.deep.equal([10, 10, 10, 10]);
    });

    it('converts an absolute preview angle back to a sibling-relative angle', () => {
        expect(toRelativeOrbitAngle(180, 90)).to.equal(90);
        expect(toRelativeOrbitAngle(10, 350)).to.equal(20);
        expect(toRelativeOrbitAngle(350, 10)).to.equal(340);
    });

    it('keeps ring-world segment arcs aligned with the cumulative sibling angle', () => {
        const [system] = parseSolarSystemFile(`
ring_angle_test = {
    class = sc_g
    planet = { class = pc_g_star orbit_distance = 0 orbit_angle = 10 }
    planet = { class = pc_barren orbit_distance = 30 orbit_angle = 20 }
    change_orbit = 20
    planet = { class = pc_ringworld_habitable orbit_distance = 0 orbit_angle = 30 }
    planet = { class = pc_ringworld_tech orbit_distance = 0 orbit_angle = 30 }
}
`);

        const ringAnchor = system!.bodies[2]!;
        expect(system!.bodies.map(body => body.resolvedOrbitAngle)).to.deep.equal([10, 30, 60, 90]);
        expect(ringAnchor.ringGroup?.segments.map(segment => [segment.startAngle, segment.endAngle]))
            .to.deep.equal([[30, 60], [60, 90]]);
        expect(ringAnchor.ringGroup?.totalAngle).to.equal(60);
    });

    it('uses stable field-specific preview values for random and range inputs', () => {
        const source = `
random_preview_test = {
    class = sc_g
    planet = {
        class = pc_g_star
        orbit_distance = 0
        planet = { class = pc_a_star orbit_distance = random }
        planet = { class = pc_b_star orbit_distance = random }
    }
    planet = {
        class = pc_barren
        orbit_distance = random
        orbit_angle = random
        size = random
        count = random
        moon = { class = pc_barren_cold orbit_distance = random }
        moon = { class = pc_barren_cold orbit_distance = random }
    }
    planet = {
        class = pc_continental
        orbit_distance = { min = 10 max = 30 }
        orbit_angle = { min = 40 max = 80 }
        size = { min = 10 max = 20 }
        count = { min = 2 max = 4 }
    }
}
`;

        const first = parseSolarSystemFile(source)[0]!;
        const second = parseSolarSystemFile(source)[0]!;
        const star = first.bodies[0]!;
        const randomBody = first.bodies[1]!;
        const rangedBody = first.bodies[2]!;

        expect(star.subPlanets.map(body => body.resolvedOrbitRadius)).to.deep.equal([10, 20]);
        expect(randomBody.resolvedOrbitRadius).to.equal(10);
        expect(randomBody.moons.map(moon => moon.resolvedOrbitRadius)).to.deep.equal([10, 20]);
        expect(randomBody.resolvedSize).to.equal(15);
        expect(randomBody.sizeUsesClassDefault).to.equal(true);
        expect(randomBody.resolvedCount).to.equal(1);
        expect(randomBody.resolvedOrbitAngle).to.be.at.least(0).and.lessThan(360);
        expect(second.bodies[1]!.resolvedOrbitAngle).to.equal(randomBody.resolvedOrbitAngle);

        expect(rangedBody.resolvedOrbitRadius).to.equal(30);
        expect(rangedBody.resolvedOrbitAngle).to.equal(randomBody.resolvedOrbitAngle + 60);
        expect(rangedBody.resolvedSize).to.equal(15);
        expect(rangedBody.sizeUsesClassDefault).to.equal(false);
        expect(rangedBody.resolvedCount).to.equal(3);
    });

    it('resolves @variables, count accumulation, sub-planet change_orbit, and engine radii', () => {
        const [system] = parseSolarSystemFile(`
@star_size = 22
@base_dist = 40
@step_dist = 20
@sub_offset = 15
engine_parity_test = {
    class = sc_binary_1
    max_instances = 1
    spawn_odds = 0
    prevent_anomalies = yes
    planet = {
        class = pc_g_star
        orbit_distance = 0
        size = @star_size
        change_orbit = { min = 10 max = 20 }
        planet = { class = pc_k_star orbit_distance = @sub_offset orbit_angle = 90 }
    }
    change_orbit = @base_dist
    planet = { class = pc_barren count = 3 orbit_distance = @step_dist orbit_angle = 30 }
    planet = { class = pc_continental orbit_distance = 30 orbit_angle = 10 }
}
`);
        expect(system).to.not.equal(undefined);
        expect(system!.maxInstances).to.equal(1);
        expect(system!.spawnOdds).to.equal(0);
        expect(system!.preventAnomalies).to.equal(true);
        const star = system!.bodies[0]!;
        expect(star.resolvedSize).to.equal(22);
        // change_orbit { min=10 max=20 } 中点 15 + @sub_offset 15 = 30
        expect(star.subPlanets[0]!.resolvedOrbitRadius).to.equal(30);

        const cluster = system!.bodies[1]!;
        expect(cluster.resolvedOrbitRadius).to.equal(60);
        expect(cluster.resolvedOrbitAngle).to.equal(30);
        expect(cluster.extraInstances).to.deep.equal([
            { orbitRadius: 80, orbitAngle: 60 },
            { orbitRadius: 100, orbitAngle: 90 },
        ]);
        // 后续兄弟在 count=3 逐实例累加后继续推进：100 + 30 = 130, 90 + 10 = 100
        const trailing = system!.bodies[2]!;
        expect(trailing.resolvedOrbitRadius).to.equal(130);
        expect(trailing.resolvedOrbitAngle).to.equal(100);
        // innerRadius = max(150, 130 + 30) = 160, outerRadius = 260
        expect(system!.innerRadius).to.equal(Math.max(SYSTEM_MIN_INNER_RADIUS, 130 + SYSTEM_INNER_RADIUS_OFFSET));
        expect(system!.outerRadius).to.equal(system!.innerRadius + SYSTEM_OUTER_RADIUS_OFFSET);
        expect(system!.warningRadius).to.equal(CELESTIAL_WARNING_COORDINATE_VALUE);
    });

    it('parses init_effect megastructures, ambient objects, asteroid belts, and entity overrides using 4.6 (-cos, -sin)', () => {
        const [system] = parseSolarSystemFile(`
effects_test = {
    class = sc_m
    init_effect = {
        add_asteroid_belt = { type = icy_asteroid_belt radius = 120 }
        spawn_megastructure = {
            type = exe_outer_gate
            planet = system_star
            orbit_distance = 200
            orbit_angle = 225
        }
        spawn_megastructure = {
            type = obelisk_test
            coords_from = event_target:anchor_planet
        }
        create_ambient_object = {
            type = station_debris
            location = event_target:anchor_planet
            entity_offset = 10
            entity_offset_angle = 90
            entity_offset_height = -4
            scale = 1.5
        }
        while = {
            count = 5
            create_ambient_object = {
                type = small_debris_object
                location = solar_system
            }
        }
    }
    planet = {
        class = pc_m_star
        orbit_distance = 0
        init_effect = { set_planet_entity = { entity = custom_star_entity } }
    }
    planet = {
        class = pc_gaia
        orbit_distance = 100
        orbit_angle = 0
        init_effect = {
            save_event_target_as = anchor_planet
            prev = {
                spawn_megastructure = {
                    type = dyson_sphere_ruined
                    planet = event_target:anchor_planet
                }
            }
        }
    }
}
`);
        expect(system!.asteroidBelts).to.have.length(1);
        expect(system!.asteroidBelts[0]!.fromEffect).to.equal(true);
        expect(system!.bodies[0]!.entity).to.equal('custom_star_entity');

        const outerGate = system!.megastructures.find(m => m.type === 'exe_outer_gate')!;
        const expectedGate = orbitalOffsetToWorld(200, 225);
        expect(outerGate.resolvedX).to.be.closeTo(expectedGate.x, 1e-6);
        expect(outerGate.resolvedY).to.be.closeTo(expectedGate.y, 1e-6);

        // anchor_planet 在 orbit_distance = 100, orbit_angle = 0 -> (-100, 0)
        const obelisk = system!.megastructures.find(m => m.type === 'obelisk_test')!;
        expect(obelisk.resolvedX).to.be.closeTo(-100, 1e-6);
        expect(obelisk.resolvedY).to.be.closeTo(0, 1e-6);

        const dyson = system!.megastructures.find(m => m.type === 'dyson_sphere_ruined')!;
        expect(dyson.resolvedX).to.be.closeTo(-100, 1e-6);
        expect(dyson.resolvedY).to.be.closeTo(0, 1e-6);

        // station_debris: 行星(-100, 0) + CalcOrbitalCoordinate(7, 0) = (-107, 0)
        // + entity_offset 10 @ 90° => (-sin(90), cos(90))*10 = (-10, 0) => (-117, 0)
        const debris = system!.ambientObjects.find(a => a.type === 'station_debris')!;
        expect(debris.resolvedX).to.be.closeTo(-117, 1e-6);
        expect(debris.resolvedY).to.be.closeTo(0, 1e-6);
        expect(debris.resolvedZ).to.equal(-4);
        expect(debris.scale).to.equal(1.5);

        const swarm = system!.ambientObjects.find(a => a.type === 'small_debris_object')!;
        expect(swarm.repeatCount).to.equal(5);
        expect(swarm.instances).to.have.length(5);
    });

    it('handles negative and gapped ring-world angles without overlapping or stretching arcs', () => {
        const [system] = parseSolarSystemFile(`
ring_irregular_test = {
    class = sc_g
    planet = { class = star orbit_distance = 0 orbit_angle = 0 }
    change_orbit = 45
    planet = { class = pc_ringworld_tech orbit_angle = -30 orbit_distance = 0 }
    planet = { class = pc_ringworld_seam orbit_angle = 30 orbit_distance = 0 }
    planet = { class = pc_ringworld_habitable orbit_angle = 130 orbit_distance = 0 }
}
`);
        const ringAnchor = system!.bodies[1]!;
        expect(ringAnchor.ringGroup?.segments.map(s => [s.startAngle, s.endAngle]))
            .to.deep.equal([[-45, -15], [-15, 15], [115, 145]]);
        expect(ringAnchor.ringGroup?.totalAngle).to.equal(90);
    });

    it('keeps entity_face_object orientation separate from the entity_offset direction', () => {
        const [system] = parseSolarSystemFile(`
face_target_test = {
    class = sc_g
    planet = { class = star orbit_distance = 0 orbit_angle = 0 }
    planet = {
        class = pc_continental
        orbit_distance = 100
        orbit_angle = 0
        init_effect = { save_event_target_as = anchor_planet }
    }
    init_effect = {
        create_ambient_object = {
            type = facing_vfx
            location = event_target:anchor_planet
            entity_face_object = system_star
            entity_offset = 10
            use_3d_location = yes
            entity_scale_to_size = yes
        }
    }
}
`);
        // anchor_planet 在 (-100, 0)，use_3d_location = yes 时不叠加 (7, 0) 的轨道偏移。
        // entity_face_object 不参与 entity_offset，未设置 base_angle_towards 时按 0° 放置，
        // 即 (-sin(0), cos(0)) * 10 = (0, 10)。
        const vfx = system!.ambientObjects[0]!;
        expect(vfx.resolvedX).to.be.closeTo(-100, 1e-6);
        expect(vfx.resolvedY).to.be.closeTo(10, 1e-6);
        expect(vfx.hasFaceTarget).to.equal(true);
        expect(vfx.instances[0]!.angleDeg).to.be.closeTo(-95.710593, 1e-5);
        expect(vfx.use3dLocation).to.equal(true);
        expect(vfx.entityScaleToSize).to.equal(true);
        expect(vfx.locationBodyLine).to.equal(system!.bodies[1]!.line);
    });

    it('uses base_angle_towards for offset placement without implying an entity_face_object target', () => {
        const [system] = parseSolarSystemFile(`
base_angle_test = {
    class = sc_g
    planet = { class = star orbit_distance = 0 orbit_angle = 0 }
    planet = {
        class = pc_continental
        orbit_distance = 100
        orbit_angle = 0
        init_effect = { save_event_target_as = base_planet }
    }
    init_effect = {
        create_ambient_object = {
            type = placed_vfx
            location = event_target:base_planet
            base_angle_towards = system_star
            entity_offset = 10
            use_3d_location = yes
        }
    }
}
`);
        const vfx = system!.ambientObjects[0]!;
        expect(vfx.resolvedX).to.be.closeTo(-90, 1e-6);
        expect(vfx.resolvedY).to.be.closeTo(0, 1e-6);
        expect(vfx.hasFaceTarget).to.equal(false);
    });

    it('places random_pos megastructures deterministically according to build_type', () => {
        const buildTypes = new Map([
            ['mega_around', 'around_planet' as const],
            ['mega_inside', 'inside_gravity_well' as const],
            ['mega_outside', 'outside_gravity_well' as const],
        ]);
        const [system] = parseSolarSystemFile(`
random_mega_test = {
    class = sc_g
    planet = { class = star orbit_distance = 0 orbit_angle = 0 }
    init_effect = {
        spawn_megastructure = {
            type = mega_around
            planet = system_star
            orbit_distance = 100
            orbit_angle = 360
            random_pos = yes
        }
        spawn_megastructure = {
            type = mega_inside
            random_pos = yes
            orbit_angle = 360
        }
        spawn_megastructure = {
            type = mega_outside
            random_pos = yes
            orbit_angle = 360
        }
    }
}
`, undefined, buildTypes);

        const around = system!.megastructures.find(m => m.type === 'mega_around')!;
        const inside = system!.megastructures.find(m => m.type === 'mega_inside')!;
        const outside = system!.megastructures.find(m => m.type === 'mega_outside')!;
        const dist = (m: { resolvedX: number; resolvedY: number }) => Math.hypot(m.resolvedX, m.resolvedY);

        expect(dist(around)).to.be.within(50, 150);
        expect(dist(inside)).to.be.within(system!.innerRadius * 0.25, system!.innerRadius);
        expect(dist(outside)).to.be.within(system!.innerRadius, system!.outerRadius);
        expect(around.hostBodyLine).to.equal(system!.bodies[0]!.line);
    });
});
