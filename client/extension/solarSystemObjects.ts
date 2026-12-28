/**
 * `common/megastructures` 与 `common/ambient_objects` 定义扫描与解析模块。
 *
 * 仅提取星系 3D 预览所需字段（实体名、偏移、平面放置标记、缩放等），
 * 并按 mod 优先于原版的顺序缓存（首次定义胜出，符合 PDX 覆盖语义）。
 */
import * as path from 'path';
import { walkFiles } from './fileWalker';
import { PdxTokenParser, tokenize, type PdxNode } from 'cwtools-shared';

export interface MegastructureDef {
    key: string;
    entity?: string;
    constructionEntity?: string;
    /** 对应 `place_entity_on_planet_plane`，原版默认 `yes` */
    placeOnPlanetPlane: boolean;
    /** 对应 `entity_offset = { x y z }`（部分脚本只写 x/y） */
    entityOffset: [number, number, number];
    scale?: number;
}

export interface AmbientObjectDef {
    key: string;
    entity?: string;
    scale?: number;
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

function offsetOf(nodes: PdxNode[], vars: Map<string, number>): [number, number, number] {
    const block = nodes.find(n => n.key === 'entity_offset' && n.children);
    if (!block?.children) return [0, 0, 0];
    const x = numOf(block.children, 'x', vars) ?? 0;
    const y = numOf(block.children, 'y', vars) ?? 0;
    const z = numOf(block.children, 'z', vars) ?? 0;
    return [x, y, z];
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
        const scale = numOf(node.children, 'scale', vars);
        out.push({
            key: node.key,
            entity,
            constructionEntity,
            placeOnPlanetPlane,
            entityOffset,
            scale,
        });
    }
    return out;
}

/** 解析单个 `common/ambient_objects/*.txt` 文本 */
export function parseAmbientObjectFile(content: string): AmbientObjectDef[] {
    const { nodes: rootNodes, vars } = parseRootNodes(content);
    const out: AmbientObjectDef[] = [];
    for (const node of rootNodes) {
        if (!node.children || node.key.startsWith('@')) continue;
        const entity = strOf(node.children, 'entity');
        const scale = numOf(node.children, 'scale', vars);
        const selectable = strOf(node.children, 'selectable')?.toLowerCase() === 'yes';
        const showNameFlag = strOf(node.children, 'show_name');
        const showName = showNameFlag ? showNameFlag.toLowerCase() !== 'no' : true;
        out.push({
            key: node.key,
            entity,
            scale,
            selectable,
            showName,
        });
    }
    return out;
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
