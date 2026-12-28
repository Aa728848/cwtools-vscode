/**
 * `common/planet_classes` / `common/star_classes` scan for the model preview.
 *
 * The entity payload needs to know which planet class (if any) draws this entity, so the renderer
 * can tint atmosphere shells and pick the star surface's world. The parser is deliberately small:
 * it reads the fields the preview consumes and ignores everything else.
 */
import * as path from 'path';
import { evaluateMathExpression, tokenize, TokenType, type Token } from 'cwtools-shared';
import { walkFiles } from './fileWalker';

export interface PlanetClassInfo {
    key: string;
    entity?: string;
    entityScale: number;
    /** 对应 `fixed_entity_scale = yes`（跳过 planet_size / MOON_SCALE / PLANET_SCALE_SYSTEM） */
    fixedEntityScale?: boolean;
    /** 对应 `asteroid = yes`（跳过 MOON_SCALE / PLANET_SCALE_SYSTEM） */
    isAsteroid?: boolean;
    /** 对应 `star = yes` */
    isStar?: boolean;
    /** 对应 `ringworld = yes` */
    isRingWorld?: boolean;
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

interface ClassAstNode {
    key: string;
    value?: string;
    tag?: string;
    children?: ClassAstNode[];
}

function isClassAtom(token: Token | undefined): token is Token {
    return token?.type === TokenType.Identifier
        || token?.type === TokenType.String
        || token?.type === TokenType.Number;
}

/** 轻量 AST 读取：兼容 `key = hsv { h s v }` / `rgb { r g b }` 及注释/引号内花括号。 */
function parseClassNodes(tokens: readonly Token[], start = 0, stopAtRBrace = false): { nodes: ClassAstNode[]; next: number } {
    const nodes: ClassAstNode[] = [];
    let i = start;
    while (i < tokens.length) {
        const tok = tokens[i]!;
        if (tok.type === TokenType.EOF || (stopAtRBrace && tok.type === TokenType.RBrace)) {
            return { nodes, next: i + (tok.type === TokenType.RBrace ? 1 : 0) };
        }
        if (tok.type === TokenType.LBrace) {
            const inner = parseClassNodes(tokens, i + 1, true);
            nodes.push({ key: '', children: inner.nodes });
            i = inner.next;
            continue;
        }
        const eq = tokens[i + 1];
        const rhs = tokens[i + 2];
        if (isClassAtom(tok) && eq?.type === TokenType.Equals && rhs) {
            if (rhs.type === TokenType.LBrace) {
                const inner = parseClassNodes(tokens, i + 3, true);
                nodes.push({ key: tok.value, children: inner.nodes });
                i = inner.next;
                continue;
            }
            const maybeBrace = tokens[i + 3];
            // 颜色字面量前缀形式：`atmosphere_color = hsv { 0.5 0.3 0.7 }` / `rgb { 10 20 30 }`
            if ((rhs.value === 'hsv' || rhs.value === 'rgb') && maybeBrace?.type === TokenType.LBrace) {
                const inner = parseClassNodes(tokens, i + 4, true);
                nodes.push({ key: tok.value, tag: rhs.value, children: inner.nodes });
                i = inner.next;
                continue;
            }
            if (isClassAtom(rhs)) {
                nodes.push({ key: tok.value, value: rhs.value });
                i += 3;
                continue;
            }
        }
        if (isClassAtom(tok)) {
            nodes.push({ key: '', value: tok.value });
        }
        i++;
    }
    return { nodes, next: i };
}

function evalClassNumber(raw: string | undefined, vars: ReadonlyMap<string, number>): number | undefined {
    if (!raw) return undefined;
    const trimmed = raw.trim();
    if (!trimmed) return undefined;
    if (trimmed.startsWith('@[')) {
        if (!trimmed.endsWith(']')) return undefined;
        const expr = trimmed.slice(2, -1).replace(/@([A-Za-z_][A-Za-z0-9_]*)/g, '$1');
        return evaluateMathExpression(expr, vars);
    }
    if (trimmed.startsWith('@')) {
        return vars.get(trimmed) ?? vars.get(trimmed.slice(1));
    }
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : undefined;
}

/** 按 tokenize 解析文件（自动忽略注释、字符串内花括号，求值 `@var` / `@[ expr ]` 并保留 `hsv`/`rgb` 颜色块）。 */
function parseClassFile(content: string): { nodes: ClassAstNode[]; vars: Map<string, number> } {
    try {
        const parsed = parseClassNodes(tokenize(content)).nodes;
        const vars = new Map<string, number>();
        const nodes: ClassAstNode[] = [];
        for (const node of parsed) {
            if (node.key.startsWith('@') && !node.children && node.value !== undefined) {
                const num = evalClassNumber(node.value, vars);
                if (num !== undefined && Number.isFinite(num)) {
                    vars.set(node.key, num);
                    vars.set(node.key.slice(1), num);
                }
                continue;
            }
            nodes.push(node);
        }
        return { nodes, vars };
    } catch {
        return { nodes: [], vars: new Map() };
    }
}

function numericValue(node: ClassAstNode | undefined, vars: ReadonlyMap<string, number>): number | undefined {
    if (!node || node.children || node.value === undefined) return undefined;
    return evalClassNumber(node.value, vars);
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

function colorFromNode(node: ClassAstNode | undefined, vars: ReadonlyMap<string, number>): [number, number, number] | undefined {
    if (!node?.children) return undefined;
    const values = node.children
        .map(item => evalClassNumber(item.value, vars))
        .filter((v): v is number => v !== undefined && Number.isFinite(v));
    if (values.length < 3) return undefined;
    if (node.tag === 'hsv') return hsvToRgb(values[0]!, values[1]!, values[2]!);
    const scale = values.some(value => value > 1) ? 255 : 1;
    return [values[0]! / scale, values[1]! / scale, values[2]! / scale];
}

function parsePlanetClassNode(block: ClassAstNode, vars: ReadonlyMap<string, number>): PlanetClassInfo {
    const children = block.children ?? [];
    const find = (k: string) => children.find(c => c.key === k);
    const entityNode = find('entity');
    const entity = entityNode && !entityNode.children && entityNode.value !== undefined ? entityNode.value : undefined;
    const entityScale = numericValue(find('entity_scale'), vars);
    const atmosphereColor = colorFromNode(find('atmosphere_color'), vars);
    const atmosphereIntensity = numericValue(find('atmosphere_intensity'), vars);
    const atmosphereWidth = numericValue(find('atmosphere_width'), vars);

    let planetSizeMin: number | undefined;
    let planetSizeMax: number | undefined;
    const sizeNode = find('planet_size');
    if (sizeNode?.children) {
        // 同时兼容 `{ 10 20 }` 与 `{ min = @a max = @b }` 两种写法
        const minVal = numericValue(sizeNode.children.find(c => c.key === 'min'), vars);
        const maxVal = numericValue(sizeNode.children.find(c => c.key === 'max'), vars);
        if (minVal !== undefined || maxVal !== undefined) {
            planetSizeMin = minVal ?? maxVal;
            planetSizeMax = maxVal ?? minVal;
        } else {
            const nums = sizeNode.children
                .map(c => evalClassNumber(c.value, vars))
                .filter((v): v is number => v !== undefined && Number.isFinite(v));
            if (nums.length >= 2) {
                planetSizeMin = nums[0];
                planetSizeMax = nums[1];
            } else if (nums.length === 1) {
                planetSizeMin = nums[0];
                planetSizeMax = nums[0];
            }
        }
    } else {
        const single = numericValue(sizeNode, vars);
        if (single !== undefined) {
            planetSizeMin = single;
            planetSizeMax = single;
        }
    }

    const boolOf = (key: string) => {
        const node = find(key);
        return node && !node.children && typeof node.value === 'string'
            ? node.value.toLowerCase() === 'yes'
            : undefined;
    };

    return {
        key: block.key,
        entity,
        entityScale: entityScale ?? 10,
        fixedEntityScale: boolOf('fixed_entity_scale'),
        isAsteroid: boolOf('asteroid'),
        isStar: boolOf('star'),
        isRingWorld: boolOf('ringworld'),
        atmosphereColor,
        atmosphereIntensity,
        atmosphereWidth,
        planetSizeMin,
        planetSizeMax,
    };
}

function parseStarClassNode(block: ClassAstNode): StarClassInfo {
    const children = block.children ?? [];
    const worldNode = children.find(c => c.key === 'class' && !c.children && c.value !== undefined);
    const world = worldNode?.value;
    const planetClasses: string[] = [];
    for (const child of children) {
        if (child.key === 'planet' && child.children) {
            const keyNode = child.children.find(c => c.key === 'key' && !c.children && c.value !== undefined);
            if (keyNode?.value) planetClasses.push(keyNode.value);
        }
    }
    return { key: block.key, world, planetClasses };
}

export async function loadCelestialClasses(searchRoots: string[]): Promise<CelestialClassIndex> {
    const cacheKey = searchRoots.join('\u0000');
    const cached = cache.get(cacheKey);
    if (cached) return cached;

    const planetClasses: PlanetClassInfo[] = [];
    const starClasses: StarClassInfo[] = [];
    const seenPlanets = new Set<string>();
    const seenStars = new Set<string>();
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
                const { nodes, vars } = parseClassFile(file.content);
                for (const block of nodes) {
                    if (!block.children) continue;
                    if (target === 'planet') {
                        if (seenPlanets.has(block.key)) continue;
                        seenPlanets.add(block.key);
                        planetClasses.push(parsePlanetClassNode(block, vars));
                    } else {
                        if (seenStars.has(block.key)) continue;
                        seenStars.add(block.key);
                        starClasses.push(parseStarClassNode(block));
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
