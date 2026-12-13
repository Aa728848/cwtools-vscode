/**
 * `common/planet_classes` / `common/star_classes` scan for the model preview.
 *
 * The entity payload needs to know which planet class (if any) draws this entity, so the renderer
 * can tint atmosphere shells and pick the star surface's world. The parser is deliberately small:
 * it reads the fields the preview consumes and ignores everything else.
 */
import * as path from 'path';
import { walkFiles } from './fileWalker';

export interface PlanetClassInfo {
    key: string;
    entity?: string;
    entityScale: number;
    atmosphereColor?: [number, number, number];
    atmosphereIntensity?: number;
    atmosphereWidth?: number;
    planetSizeMin?: number;
    planetSizeMax?: number;
}

export interface StarClassInfo {
    key: string;
    world?: string;
    planetClasses: string[];
}

export interface CelestialClassIndex {
    planetClasses: PlanetClassInfo[];
    starClasses: StarClassInfo[];
}

const MAX_CLASS_FILES = 256;
const cache = new Map<string, CelestialClassIndex>();

export function clearCelestialClassCache(): void {
    cache.clear();
}

function variablesIn(content: string): Map<string, number> {
    const variables = new Map<string, number>();
    for (const match of content.matchAll(/@([A-Za-z0-9_]+)\s*=\s*(-?\d+(?:\.\d+)?)/g)) {
        variables.set(match[1]!, Number(match[2]));
    }
    return variables;
}

function numberValue(raw: string | undefined, variables: Map<string, number>): number | undefined {
    if (!raw) return undefined;
    const trimmed = raw.trim();
    if (trimmed.startsWith('@')) {
        const value = variables.get(trimmed.slice(1));
        return value !== undefined && Number.isFinite(value) ? value : undefined;
    }
    const value = Number(trimmed);
    return Number.isFinite(value) ? value : undefined;
}

function hsvToRgb(h: number, s: number, v: number): [number, number, number] {
    const i = Math.floor(h * 6);
    const f = h * 6 - i;
    const p = v * (1 - s);
    const q = v * (1 - f * s);
    const t = v * (1 - (1 - f) * s);
    switch (i % 6) {
        case 0: return [v, t, p];
        case 1: return [q, v, p];
        case 2: return [p, v, t];
        case 3: return [p, q, v];
        case 4: return [t, p, v];
        default: return [v, p, q];
    }
}

function colorValue(body: string, key: string): [number, number, number] | undefined {
    const match = body.match(new RegExp(`(?:^|\\n)\\s*${key}\\s*=\\s*(hsv|rgb)?\\s*\\{([^}]*)\\}`));
    if (!match) return undefined;
    const values = match[2]!.trim().split(/\s+/).map(Number).filter(Number.isFinite);
    if (values.length < 3) return undefined;
    if (match[1] === 'hsv') return hsvToRgb(values[0]!, values[1]!, values[2]!);
    const scale = values.some(value => value > 1) ? 255 : 1;
    return [values[0]! / scale, values[1]! / scale, values[2]! / scale];
}

/** Root-level `key = { ... }` blocks, brace-balanced. */
function rootBlocks(content: string): Array<{ key: string; body: string }> {
    const blocks: Array<{ key: string; body: string }> = [];
    const regex = /(?:^|\n)\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*\{/g;
    let match;
    while ((match = regex.exec(content)) !== null) {
        const start = match.index + match[0].length;
        let depth = 1;
        let end = start;
        while (depth > 0 && end < content.length) {
            if (content[end] === '{') depth++;
            else if (content[end] === '}') depth--;
            end++;
        }
        blocks.push({ key: match[1]!, body: content.slice(start, end - 1) });
    }
    return blocks;
}

function parsePlanetClass(key: string, body: string, variables: Map<string, number>): PlanetClassInfo {
    const entity = body.match(/(?:^|\n)\s*entity\s*=\s*"?([A-Za-z0-9_]+)"?/)?.[1];
    const entityScale = numberValue(
        body.match(/(?:^|\n)\s*entity_scale\s*=\s*([@A-Za-z0-9_.-]+)/)?.[1],
        variables,
    );
    const sizeBlock = body.match(/(?:^|\n)\s*planet_size\s*=\s*\{\s*([\d.]+)\s+([\d.]+)\s*\}/);
    const sizeScalar = body.match(/(?:^|\n)\s*planet_size\s*=\s*([\d.]+)/);
    return {
        key,
        entity,
        entityScale: entityScale ?? 10,
        atmosphereColor: colorValue(body, 'atmosphere_color'),
        atmosphereIntensity: numberValue(
            body.match(/(?:^|\n)\s*atmosphere_intensity\s*=\s*([@A-Za-z0-9_.-]+)/)?.[1], variables),
        atmosphereWidth: numberValue(
            body.match(/(?:^|\n)\s*atmosphere_width\s*=\s*([@A-Za-z0-9_.-]+)/)?.[1], variables),
        planetSizeMin: sizeBlock ? Number(sizeBlock[1]) : sizeScalar ? Number(sizeScalar[1]) : undefined,
        planetSizeMax: sizeBlock ? Number(sizeBlock[2]) : sizeScalar ? Number(sizeScalar[1]) : undefined,
    };
}

function parseStarClass(key: string, body: string): StarClassInfo {
    const world = body.match(/(?:^|\n)\s*class\s*=\s*"?([A-Za-z0-9_]+)"?/)?.[1];
    const planetClasses: string[] = [];
    for (const match of body.matchAll(/(?:^|\n)\s*planet\s*=\s*\{([^}]*)\}/g)) {
        for (const keyMatch of match[1]!.matchAll(/(?:^|\n|\s)key\s*=\s*"?([A-Za-z0-9_]+)"?/g)) {
            if (keyMatch[1]) planetClasses.push(keyMatch[1]);
        }
    }
    return { key, world, planetClasses };
}

export async function loadCelestialClasses(searchRoots: string[]): Promise<CelestialClassIndex> {
    const cacheKey = searchRoots.join('\u0000');
    const cached = cache.get(cacheKey);
    if (cached) return cached;

    const planetClasses: PlanetClassInfo[] = [];
    const starClasses: StarClassInfo[] = [];
    for (const root of searchRoots) {
        for (const [folder, target] of [
            ['planet_classes', 'planet'],
            ['star_classes', 'star'],
        ] as const) {
            const files = await walkFiles(path.join(root, 'common', folder), {
                ext: '.txt',
                maxFiles: MAX_CLASS_FILES,
            }).catch(() => []);
            for (const file of files) {
                const variables = variablesIn(file.content);
                for (const block of rootBlocks(file.content)) {
                    if (target === 'planet') {
                        planetClasses.push(parsePlanetClass(block.key, block.body, variables));
                    } else {
                        starClasses.push(parseStarClass(block.key, block.body));
                    }
                }
            }
        }
    }

    const index = { planetClasses, starClasses };
    cache.set(cacheKey, index);
    return index;
}

/** The planet classes that draw [entityName] exactly, else by the class's entity prefix. */
export function classesForEntity(entityName: string, index: CelestialClassIndex): PlanetClassInfo[] {
    const exact = index.planetClasses.filter(info => info.entity === entityName);
    if (exact.length > 0) return exact;
    return index.planetClasses.filter(info => info.entity && entityName.startsWith(`${info.entity}_`));
}

/** The star class whose `planet` list contains [planetClassKey], and its world. */
export function starWorldFor(planetClassKey: string | null, index: CelestialClassIndex): string | undefined {
    if (!planetClassKey) return undefined;
    return index.starClasses.find(info => info.planetClasses.includes(planetClassKey))?.world;
}
