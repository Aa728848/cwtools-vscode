import { expect } from 'chai';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { tokenize, TokenType } from '../../extension/pdxTokenizer';
import { parseTechFile } from '../../extension/techTreeParser';
import { parseEventFile } from '../../extension/eventChainParser';
import { parseStaticGalaxy, toScenarioView } from '../../extension/staticGalaxyParser';
import { parseMegastructureFile, parseAmbientObjectFile } from '../../extension/solarSystemObjects';
import { clearCelestialClassCache, loadCelestialClasses } from '../../extension/planetClasses';
import { parseScriptedVariables } from '../../extension/targetWeightExtract';
import { parseDefinitionFile, resolveDefinitionNumber } from 'cwtools-shared';
import type { PdxSemanticCatalog } from '../../shared/pdxSemanticCatalog';

describe('plugin full source parity fixes', () => {
    it('tokenizes comparison operators and leading-dot decimals accurately', () => {
        const input = 'a!=5 b >= .5 c <= -.25 d < 1 e > 2';
        const tokens = tokenize(input).filter(t => t.type !== TokenType.EOF);
        expect(tokens.map(t => [t.type, t.value])).to.deep.equal([
            [TokenType.Identifier, 'a'],
            [TokenType.Operator, '!='],
            [TokenType.Number, '5'],
            [TokenType.Identifier, 'b'],
            [TokenType.Operator, '>='],
            [TokenType.Number, '.5'],
            [TokenType.Identifier, 'c'],
            [TokenType.Operator, '<='],
            [TokenType.Number, '-.25'],
            [TokenType.Identifier, 'd'],
            [TokenType.Operator, '<'],
            [TokenType.Number, '1'],
            [TokenType.Identifier, 'e'],
            [TokenType.Operator, '>'],
            [TokenType.Number, '2'],
        ]);
    });

    it('parses technology files structurally without sub-block pollution and supports @[ expr ], gateway, and levels', () => {
        const text = `
@base_cost = 1000
@scaled_cost = @[ @base_cost * 2 + 500 ]

tech_normal_with_sub_zero = {
    area = physics
    tier = 2
    cost = @scaled_cost
    weight = 50
    category = { computing }
    gateway = robotics
    levels = -1
    weight_modifier = {
        modifier = {
            weight = 0
            is_rare = yes
        }
    }
    prerequisites = { "tech_prev_a" tech_prev_b }
    prerequisites = { tech_prev_c }
}

tech_explicit_not_rare = {
    area = society
    tier = 1
    cost = @[ 500 + 250 ]
    weight = 0
    is_rare = no
    title = "Brace { in } title"
}
`;
        const graph = parseTechFile(text, 'common/technology/parity.txt');
        expect(graph.nodes).to.have.lengthOf(2);
        const first = graph.nodes[0]!;
        expect(first.cost).to.equal(2500);
        expect(first.weight).to.equal(50);
        expect(first.isRare).to.equal(false);
        expect(first.gateway).to.equal('robotics');
        expect(first.levels).to.equal(-1);
        expect(first.isRepeatable).to.equal(true);
        expect(graph.edges.filter(e => e.target === 'tech_normal_with_sub_zero').map(e => e.source))
            .to.deep.equal(['tech_prev_a', 'tech_prev_b', 'tech_prev_c']);

        const second = graph.nodes[1]!;
        expect(second.cost).to.equal(750);
        expect(second.isRare).to.equal(false);
    });

    it('keeps event endLine accurate across quoted braces and preserves comparison conditions', () => {
        const catalog: PdxSemanticCatalog = {
            status: 'ready',
            source: 'lsp',
            gameProfile: 'synthetic',
            rules: [
                { name: 'has_flag_check', category: 'trigger', supportedScopes: [], valueReferences: [{ argumentPath: '$value', access: 'value', typeName: 'flag' }] },
            ],
            definitionTypes: [
                { name: 'event', paths: ['events'], nameField: 'id', typeKeyFilters: ['country_event'] },
            ],
            warnings: [],
        };
        const text = `country_event = {
    id = test.1
    title = "hello } world"
    mean_time_to_happen = { days = 10 }
    trigger = {
        count >= 5
        has_flag_check = ready
    }
}
country_event = {
    id = test.2
}`;
        const graph = parseEventFile(text, 'events/test.txt', catalog);
        expect(graph.nodes).to.have.lengthOf(2);
        expect(graph.nodes[0]!.endLine).to.equal(9);
        expect(graph.nodes[1]!.line).to.equal(10);
        expect(graph.nodes[0]!.triggerConditions?.map(c => c.value)).to.deep.equal(['ready']);
    });

    it('evaluates constant/@var @[ expr ] in static galaxy parser while keeping expressions read-only', () => {
        const parsed = parseStaticGalaxy(`
@base = 10
@double = @[ @base * 2 ]
static_galaxy_scenario = {
    coordinate_transform = { x = { add = @[ @base - 5 ] } }
    system = { id = 1 position = { x = @[ @double + 1 ] y = 2 } }
    nebula = { position = { x = 0 y = 0 } radius = @[ @base * 3 ] }
}
`);
        expect(parsed.ok).to.equal(true);
        const scenario = parsed.scenarios[0]!;
        const sys = scenario.systems[0]!;
        expect(sys.x).to.deep.include({ kind: 'fixed', value: 21 });
        expect(sys.x?.spans).to.equal(undefined);
        expect(sys.editable).to.equal(false);
        const view = toScenarioView(scenario);
        expect(view.systems[0]!.effectivePosition.x).to.deep.include({ kind: 'fixed', value: 26 });
        expect(scenario.nebulas[0]!.radius).to.equal(30);
        expect(scenario.nebulas[0]!.radiusWritable).to.equal(false);
    });

    it('resolves @var and @[ expr ] in solarSystemObjects, scripted variables, and definitionNodes', () => {
        const megas = parseMegastructureFile(`
@scale_base = 1.5
@scale_final = @[ @scale_base * 2 ]
demo_mega = {
    entity = "demo_mega_entity"
    entity_offset = { x = @[ @scale_base * 10 ] y = -5 }
    plane_offset = @[ @scale_base * 4 ]
    construction_scale = @scale_final
}
`);
        expect(megas[0]!.entityOffset).to.deep.equal([15, -5]);
        expect(megas[0]!.planeOffset).to.equal(6);
        expect(megas[0]!.constructionScale).to.equal(3);

        const ambients = parseAmbientObjectFile(`
demo_amb = {
    entity = "amb_entity"
    selectable = yes
    show_name = no
}
`);
        expect(ambients[0]!.selectable).to.equal(true);
        expect(ambients[0]!.showName).to.equal(false);

        const vars = parseScriptedVariables(`
@a = 4 # comment
@b = @a
@c = @[ @b * 3 + 1 ]
`);
        expect(vars.get('c')).to.equal(13);

        const defFile = parseDefinitionFile(`
@hp = 100
@hp2 = @[ @hp * 2 ]
ship_x = { max_hitpoints = @[ @hp2 + 50 ] }
`);
        expect(defFile.variables.get('@hp2')).to.equal(200);
        expect(resolveDefinitionNumber('@[ @hp2 + 50 ]', defFile.variables)).to.equal(250);
    });

    it('parses planet_classes comments, hsv colors, and min/max @var planet_size with mod override', async () => {
        const modRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'pdx-cls-mod-'));
        const vanillaRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'pdx-cls-van-'));
        try {
            fs.mkdirSync(path.join(modRoot, 'common', 'planet_classes'), { recursive: true });
            fs.mkdirSync(path.join(vanillaRoot, 'common', 'planet_classes'), { recursive: true });
            fs.writeFileSync(path.join(modRoot, 'common', 'planet_classes', '00.txt'), `
# @min_s = 99
@min_s = 12
@max_s = @[ @min_s + 8 ]
pc_shared = { # { comment brace
    entity = mod_entity
    atmosphere_color = hsv { 0.5 0.5 0.8 }
    planet_size = { min = @min_s max = @max_s }
}
`, 'utf8');
            fs.writeFileSync(path.join(vanillaRoot, 'common', 'planet_classes', '00.txt'), `
pc_shared = {
    entity = vanilla_entity
    planet_size = { 5 6 }
}
`, 'utf8');
            clearCelestialClassCache();
            const index = await loadCelestialClasses([modRoot, vanillaRoot]);
            const shared = index.planetClasses.filter(c => c.key === 'pc_shared');
            expect(shared).to.have.lengthOf(1);
            expect(shared[0]!.entity).to.equal('mod_entity');
            expect(shared[0]!.planetSizeMin).to.equal(12);
            expect(shared[0]!.planetSizeMax).to.equal(20);
            expect(shared[0]!.atmosphereColor).to.be.an('array').with.lengthOf(3);
        } finally {
            fs.rmSync(modRoot, { recursive: true, force: true });
            fs.rmSync(vanillaRoot, { recursive: true, force: true });
        }
    });
});
