/**
 * `common/megastructures` 与 `common/ambient_objects` 定义扫描与解析模块。
 *
 * 仅提取星系 3D 预览所需字段（实体名、偏移、平面放置标记、缩放等），
 * 并按 mod 优先于原版的顺序缓存（首次定义胜出，符合 PDX 覆盖语义）。
 */
import * as path from 'path';
import { walkFiles } from './fileWalker';
import { PdxTokenParser, tokenize, type PdxNode } from 'cwtools-shared';

export type MegastructureBuildType = 'around_planet' | 'inside_gravity_well' | 'outside_gravity_well';

export interface MegastructureDef {
    key: string;
    entity?: string;
    constructionEntity?: string;
    /** 对应 `place_entity_on_planet_plane`，原版默认 `yes` */
    placeOnPlanetPlane: boolean;
    /** 对应 `entity_offset = { x y }`（源码只读取 x/y，无 z 分量） */
    entityOffset: [number, number];
    /** 对应 `plane_offset`（独立高度偏移标量，默认 0） */
    planeOffset: number;
    /** 对应 `scale_offset = yes`（偏移乘宿主行星缩放 * PLANET_TO_MEGASTRUCTURE_SCALE） */
    scaleOffset: boolean;
    /** 对应 `scales_with_planet = yes`（实体缩放跟随宿主行星当前缩放） */
    scalesWithPlanet: boolean;
    /** 对应 `rotate_to_center = yes`（局部 +Z 指向轨道中心，默认 no） */
    rotateToCenter: boolean;
    /** 对应 `construction_scale`（施工模型缩放，默认 1.0） */
    constructionScale: number;
    /** 对应 `build_type`（兼容旧字段 `build_outside_gravity_well = yes`） */
    buildType: MegastructureBuildType;
}

export interface AmbientObjectDef {
    key: string;
    entity?: string;
    selectable: boolean;
    showName: boolean;
}

export interface SolarSystemObjectIndex {
    megastructures: Map<string, MegastructureDef>;
    ambientObjects: Map<string, AmbientObjectDef>;
}

const MAX_OBJECT_FILES = 512;
const MAX_CACHE_ENTRIES = 8;
const cache = new Map<string, SolarSystemObjectIndex>();

export function clearSolarSystemObjectsCache(): void {
    cache.clear();
}

/** 直接读取 PdxTokenParser 已求值好的 `@var` 与 `@[ expr ]` 变量表（parse() 会消费顶层变量并返回 null）。 */
function extractNumericVariables(parserVars: ReadonlyMap<string, number | string>): Map<string, number> {
    const vars = new Map<string, number>();
    for (const [k, v] of parserVars) {
        const val = typeof v === 'number' ? v : parseFloat(String(v));
        if (Number.isFinite(val)) vars.set(k, val);
    }
    return vars;
}

function resolveNum(raw: unknown, vars: Map<string, number>): number | undefined {
    if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
    if (typeof raw === 'string') {
        const trimmed = raw.trim();
        if (trimmed.startsWith('@')) {
            const v = vars.get(trimmed);
            return v !== undefined && Number.isFinite(v) ? v : undefined;
        }
        const n = parseFloat(trimmed);
        if (Number.isFinite(n)) return n;
    }
    return undefined;
}

function strOf(nodes: PdxNode[], key: string): string | undefined {
    const node = nodes.find(n => n.key === key && !n.children && n.value !== undefined);
    return node !== undefined ? String(node.value) : undefined;
}

function numOf(nodes: PdxNode[], key: string, vars: Map<string, number>): number | undefined {
    const node = nodes.find(n => n.key === key && !n.children && n.value !== undefined);
    return node ? resolveNum(node.value, vars) : undefined;
}

function offsetOf(nodes: PdxNode[], vars: Map<string, number>): [number, number] {
    const block = nodes.find(n => n.key === 'entity_offset' && n.children);
    if (!block?.children) return [0, 0];
    const x = numOf(block.children, 'x', vars) ?? 0;
    const y = numOf(block.children, 'y', vars) ?? 0;
    return [x, y];
}

function parseRootNodes(content: string): { nodes: PdxNode[]; vars: Map<string, number> } {
    try {
        const tokens = tokenize(content);
        const parser = new PdxTokenParser(tokens, undefined, { preservePercent: false, logErrors: false });
        const nodes = parser.parse();
        return { nodes, vars: extractNumericVariables(parser.getVariables()) };
    } catch {
        return { nodes: [], vars: new Map() };
    }
}

/** 解析单个 `common/megastructures/*.txt` 文本 */
export function parseMegastructureFile(content: string): MegastructureDef[] {
    const { nodes: rootNodes, vars } = parseRootNodes(content);
    const out: MegastructureDef[] = [];
    for (const node of rootNodes) {
        if (!node.children || node.key.startsWith('@')) continue;
        const entity = strOf(node.children, 'entity');
        const constructionEntity = strOf(node.children, 'construction_entity');
        const planeFlag = strOf(node.children, 'place_entity_on_planet_plane');
        const placeOnPlanetPlane = planeFlag ? planeFlag.toLowerCase() !== 'no' : true;
        const entityOffset = offsetOf(node.children, vars);
        const planeOffset = numOf(node.children, 'plane_offset', vars) ?? 0;
        const scaleOffset = strOf(node.children, 'scale_offset')?.toLowerCase() === 'yes';
        const scalesWithPlanet = strOf(node.children, 'scales_with_planet')?.toLowerCase() === 'yes';
        const rotateToCenter = strOf(node.children, 'rotate_to_center')?.toLowerCase() === 'yes';
        const rawConstructionScale = numOf(node.children, 'construction_scale', vars);
        const constructionScale = rawConstructionScale !== undefined && rawConstructionScale > 0
            ? rawConstructionScale
            : 1;
        // build_type 优先；兼容旧脚本中的 build_outside_gravity_well = yes
        const rawBuildType = strOf(node.children, 'build_type')?.toLowerCase();
        const outsideLegacy = strOf(node.children, 'build_outside_gravity_well')?.toLowerCase() === 'yes';
        let buildType: MegastructureBuildType = 'around_planet';
        if (rawBuildType === 'inside_gravity_well' || rawBuildType === 'outside_gravity_well' || rawBuildType === 'around_planet') {
            buildType = rawBuildType;
        } else if (outsideLegacy) {
            buildType = 'outside_gravity_well';
        }
        out.push({
            key: node.key,
            entity,
            constructionEntity,
            placeOnPlanetPlane,
            entityOffset,
            planeOffset,
            scaleOffset,
            scalesWithPlanet,
            rotateToCenter,
            constructionScale,
            buildType,
        });
    }
    return out;
}

/** 解析单个 `common/ambient_objects/*.txt` 文本（兼容原版 `ambient_object = { name = "..." }` 与直接以块名为键的写法） */
export function parseAmbientObjectFile(content: string): AmbientObjectDef[] {
    const { nodes: rootNodes } = parseRootNodes(content);
    const out: AmbientObjectDef[] = [];
    for (const node of rootNodes) {
        if (!node.children || node.key.startsWith('@')) continue;
        // 原版 common/ambient_objects/*.txt 将每条定义包裹在 `ambient_object = { name = "xxx" ... }` 中
        const key = node.key.toLowerCase() === 'ambient_object'
            ? strOf(node.children, 'name')
            : node.key;
        if (!key) continue;
        const entity = strOf(node.children, 'entity');
        const selectable = strOf(node.children, 'selectable')?.toLowerCase() === 'yes';
        const showNameFlag = strOf(node.children, 'show_name');
        const showName = showNameFlag ? showNameFlag.toLowerCase() !== 'no' : true;
        out.push({
            key,
            entity,
            selectable,
            showName,
        });
    }
    return out;
}

/**
 * 按原版与 Mod 的命名习惯把星体 `entity` / `planet_class` / `star_class` 解析为实际 `.asset` 实体名。
 * 例如：`alpine_planet` -> `alpine_planet_01_entity`，`pc_g_star`/`sc_g` -> `g_star_class_star_entity`。
 * 跳过随机池名（如 `rl_*`、`random_*`、`ideal_planet_class`），避免错误套用无关模型。
 */
export function resolveSolarEntityName(
    rawEntity: string | undefined,
    planetClass: string | undefined,
    bodyType: 'star' | 'planet' | 'moon',
    starClass: string | undefined,
    hasEntity: (candidate: string) => boolean,
): string | undefined {
    const isRandomPool = (value: string) => {
        const lower = value.toLowerCase();
        return lower.startsWith('rl_') || lower.startsWith('random_') || lower === 'ideal_planet_class';
    };

    const bases: string[] = [];
    const pushUnique = (value: string | undefined) => {
        if (!value) return;
        const trimmed = value.trim();
        if (!trimmed || bases.includes(trimmed)) return;
        bases.push(trimmed);
    };

    if (rawEntity) pushUnique(rawEntity);
    if (planetClass && planetClass !== 'star' && !isRandomPool(planetClass)) {
        pushUnique(planetClass);
        if (planetClass.startsWith('pc_')) pushUnique(planetClass.slice(3));
    }
    if (bodyType === 'star' && starClass && !isRandomPool(starClass)) {
        const stripped = starClass.startsWith('sc_') ? starClass.slice(3) : starClass;
        pushUnique(`${stripped}_star`);
        pushUnique(stripped);
    }

    for (const base of bases) {
        const candidates = [
            base,
            `${base}_01_entity`,
            `${base}_entity`,
            `${base}_entity_01_entity`,
            `${base}_class_star_entity`,
            `${base}_star_class_star_entity`,
        ];
        for (const candidate of candidates) {
            if (hasEntity(candidate)) return candidate;
        }
    }
    return undefined;
}

/** 原版巨构建造平台等实体在脚本中省略种族建筑风格前缀（如 `construction_platform_entity`），按文化前缀兜底解析 */
const FALLBACK_GRAPHICAL_CULTURES = [
    'mammalian_01',
    'humanoid_01',
    'avian_01',
    'reptilian_01',
    'arthropoid_01',
    'fungoid_01',
    'molluscoid_01',
    'plantoid_01',
    'lithoid_01',
    'necroid_01',
    'aquatic_01',
];

export function resolvePrefixedEntityName(
    entityName: string | undefined,
    graphicalCulture: string | undefined,
    hasEntity: (candidate: string) => boolean,
): string | undefined {
    if (!entityName) return undefined;
    if (hasEntity(entityName)) return entityName;
    if (graphicalCulture) {
        const prefixed = `${graphicalCulture}_${entityName}`;
        if (hasEntity(prefixed)) return prefixed;
    }
    for (const culture of FALLBACK_GRAPHICAL_CULTURES) {
        const candidate = `${culture}_${entityName}`;
        if (hasEntity(candidate)) return candidate;
    }
    return undefined;
}

/** 扫描 searchRoots 下的巨构与环境物体定义（按根目录顺序，首次定义胜出，缓存有界） */
export async function loadSolarSystemObjects(
    searchRoots: string[],
    signal?: AbortSignal,
): Promise<SolarSystemObjectIndex> {
    const cacheKey = searchRoots.join('\u0000');
    const cached = cache.get(cacheKey);
    if (cached) return cached;

    const megastructures = new Map<string, MegastructureDef>();
    const ambientObjects = new Map<string, AmbientObjectDef>();

    for (const root of searchRoots) {
        if (signal?.aborted) break;
        const megaDir = path.join(root, 'common', 'megastructures');
        const megaFiles = await walkFiles(megaDir, { ext: '.txt', maxFiles: MAX_OBJECT_FILES, signal }).catch(() => []);
        for (const file of megaFiles) {
            if (signal?.aborted) break;
            for (const def of parseMegastructureFile(file.content)) {
                if (!megastructures.has(def.key)) megastructures.set(def.key, def);
            }
        }

        if (signal?.aborted) break;
        const ambientDir = path.join(root, 'common', 'ambient_objects');
        const ambientFiles = await walkFiles(ambientDir, { ext: '.txt', maxFiles: MAX_OBJECT_FILES, signal }).catch(() => []);
        for (const file of ambientFiles) {
            if (signal?.aborted) break;
            for (const def of parseAmbientObjectFile(file.content)) {
                if (!ambientObjects.has(def.key)) ambientObjects.set(def.key, def);
            }
        }
    }

    const index: SolarSystemObjectIndex = { megastructures, ambientObjects };
    if (!signal?.aborted) {
        if (cache.size >= MAX_CACHE_ENTRIES) {
            const oldest = cache.keys().next().value;
            if (oldest !== undefined) cache.delete(oldest);
        }
        cache.set(cacheKey, index);
    }
    return index;
}
