/**
 * Graphics Enhancement Module
 * - DDS/TGA image hover preview using ddsDecoder
 * - GFX sprite definition jump (Ctrl+Click)
 * - Room name completion and definition jump
 */
import * as vs from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import * as os from 'os';
import * as crypto from 'crypto';
import { decodeDds, decodeTga, type DdsResult } from './ddsDecoder';
import { matchesExt, stripExt } from './fileExtensions';
import { resolveCaseInsensitivePath } from './fsCaseInsensitive';
import { OPEN_TEXTURE_PREVIEW_COMMAND } from './texturePreviewEditor';

// ─── LRU Cache ──────────────────────────────────────────────────────────────

class LRUCache<K, V> {
    private readonly max: number;
    private readonly map = new Map<K, V>();
    constructor(max: number) { this.max = max; }

    get(key: K): V | undefined {
        const val = this.map.get(key);
        if (val !== undefined) {
            // refresh position
            this.map.delete(key);
            this.map.set(key, val);
        }
        return val;
    }

    set(key: K, val: V): void {
        if (this.map.has(key)) this.map.delete(key);
        this.map.set(key, val);
        if (this.map.size > this.max) {
            const oldest = this.map.keys().next().value!;
            this.map.delete(oldest);
        }
    }

    delete(key: K): boolean {
        return this.map.delete(key);
    }

    clear(): void { this.map.clear(); }
}

// ─── Shared Patterns ────────────────────────────────────────────────────────

/**
 * Match image file paths — both quoted and unquoted.
 * Group 1: quoted path (with quotes), Group 2: the path inside quotes
 * Group 3: unquoted path (after = sign or standalone)
 */
const IMAGE_PATH_QUOTED_RE = /["']([^"']+\.(?:dds|tga|png))["']/gi;
const IMAGE_PATH_UNQUOTED_RE = /=\s*([^\s"'{}#]+\.(?:dds|tga|png))\b/gi;
const IMAGE_PATH_EXT_RE = /\.(?:dds|tga|png)$/i;

export interface ImagePathSpan {
    path: string;
    start: number;
    end: number;
}

/** Match a word at the cursor that looks like GFX_xxx */
const GFX_PREFIX_RE = /GFX_[A-Za-z0-9_]+/;

/** Regex to identify `room = ` context (with optional quotes) */
const ROOM_ASSIGN_RE = /\broom\s*=\s*["']?([A-Za-z0-9_]*)["']?\s*$/;

function isPositionInDocument(document: vs.TextDocument, position: vs.Position): boolean {
    return position.line >= 0 && position.line < document.lineCount;
}

function findCommentStartOutsideQuotes(lineText: string): number {
    let quote: '"' | "'" | null = null;
    for (let i = 0; i < lineText.length; i++) {
        const ch = lineText[i];
        if ((ch === '"' || ch === "'") && lineText[i - 1] !== '\\') {
            quote = quote === ch ? null : (quote ? quote : ch);
        } else if (ch === '#' && !quote) {
            return i;
        }
    }
    return lineText.length;
}

export function findImagePathSpansInLine(lineText: string): ImagePathSpan[] {
    const spans: ImagePathSpan[] = [];
    const searchable = lineText.slice(0, findCommentStartOutsideQuotes(lineText));

    const quotedRe = new RegExp(IMAGE_PATH_QUOTED_RE.source, 'gi');
    let match: RegExpExecArray | null;
    while ((match = quotedRe.exec(searchable)) !== null) {
        const imagePath = match[1]!;
        const start = match.index + 1;
        spans.push({ path: imagePath, start, end: start + imagePath.length });
    }

    const unquotedRe = new RegExp(IMAGE_PATH_UNQUOTED_RE.source, 'gi');
    while ((match = unquotedRe.exec(searchable)) !== null) {
        const fullMatch = match[0]!;
        const imagePath = match[1]!;
        const start = match.index + fullMatch.indexOf(imagePath);
        spans.push({ path: imagePath, start, end: start + imagePath.length });
    }

    return spans;
}

export function isImagePathLinkText(text: string): boolean {
    return IMAGE_PATH_EXT_RE.test(text.trim().replace(/^["']|["']$/g, ''));
}

// ─── Vanilla Game Path Helper ───────────────────────────────────────────────

/**
 * Get the Stellaris vanilla game installation path from user configuration.
 * Uses `stellarisLanguageServices.cache.stellaris` which is set via the "Select vanilla folder" prompt.
 * This mirrors the approach used by GuiPanel._getGamePath().
 */
function getGamePath(): string | null {
    const config = vs.workspace.getConfiguration('stellarisLanguageServices');
    const configPath = config.get<string>('cache.stellaris');
    if (configPath && fs.existsSync(configPath)) return configPath;
    return null;
}

/**
 * Collect all search roots: workspace folders + vanilla game path.
 * Mod workspace folders are prioritized (checked first), vanilla is fallback.
 */
function getSearchRoots(): string[] {
    const roots: string[] = [];
    for (const wf of vs.workspace.workspaceFolders ?? []) {
        roots.push(wf.uri.fsPath);
    }
    const gamePath = getGamePath();
    if (gamePath && !roots.includes(gamePath)) {
        roots.push(gamePath);
    }
    return roots;
}

// ─── Image Hover Provider ───────────────────────────────────────────────────

interface CachedImage {
    result: DdsResult | null;
    mtimeMs: number;
    size: number;
    tempFilePath?: string;
}

const imageCache = new LRUCache<string, CachedImage>(64);

/**
 * Provides hover image previews for .dds / .tga / .png paths.
 * Supports both quoted paths ("gfx/foo.dds") and unquoted paths (= gfx/foo.dds).
 */
class ImageHoverProvider implements vs.HoverProvider {
    provideHover(document: vs.TextDocument, position: vs.Position): vs.Hover | null {
        if (!isPositionInDocument(document, position)) return null;
        // 剥离行内注释，避免悬停在注释内的路径上误弹预览
        const lineText = document.lineAt(position).text;
        const searchable = lineText.slice(0, findCommentStartOutsideQuotes(lineText));

        // Try quoted paths first
        const quotedRe = new RegExp(IMAGE_PATH_QUOTED_RE.source, 'gi');
        let match: RegExpExecArray | null;
        while ((match = quotedRe.exec(searchable)) !== null) {
            const start = match.index + 1; // skip opening quote
            const end = start + match[1]!.length;
            if (position.character >= start && position.character <= end) {
                const relativePath = match[1]!;
                const range = new vs.Range(position.line, start, position.line, end);
                return this.createHover(document, relativePath, range);
            }
        }

        // Try unquoted paths (e.g. texturefile = gfx/foo.dds)
        const unquotedRe = new RegExp(IMAGE_PATH_UNQUOTED_RE.source, 'gi');
        while ((match = unquotedRe.exec(searchable)) !== null) {
            // Group 1 is the path; find its position within the match
            const fullMatch = match[0]!;
            const pathStr = match[1]!;
            const pathStart = match.index + fullMatch.indexOf(pathStr);
            const pathEnd = pathStart + pathStr.length;
            if (position.character >= pathStart && position.character <= pathEnd) {
                const range = new vs.Range(position.line, pathStart, position.line, pathEnd);
                return this.createHover(document, pathStr, range);
            }
        }

        return null;
    }

    private createHover(document: vs.TextDocument, relativePath: string, range: vs.Range): vs.Hover | null {
        const fullPath = resolveAssetPath(document, relativePath);
        if (!fullPath || !fs.existsSync(fullPath)) return null;
        return createImageHover(fullPath, relativePath, range);
    }
}

/**
 * DocumentLinkProvider for .gfx image paths.
 * Ctrl+Click opens the resolved image in VS Code's texture preview.
 */
class ImagePathDocumentLinkProvider implements vs.DocumentLinkProvider {
    provideDocumentLinks(document: vs.TextDocument): vs.DocumentLink[] {
        const links: vs.DocumentLink[] = [];
        if (!document.fileName.toLowerCase().endsWith('.gfx')) return links;

        for (let line = 0; line < document.lineCount; line++) {
            const lineText = document.lineAt(line).text;
            for (const span of findImagePathSpansInLine(lineText)) {
                const fullPath = resolveAssetPath(document, span.path);
                if (!fullPath) continue;

                const range = new vs.Range(line, span.start, line, span.end);
                const link = new vs.DocumentLink(range, createOpenTexturePreviewCommandUri(fullPath));
                link.tooltip = `Open ${path.basename(fullPath)} preview`;
                links.push(link);
            }
        }

        return links;
    }
}

// ─── GFX Sprite Index ───────────────────────────────────────────────────────

interface GfxEntry {
    name: string;
    uri: vs.Uri;
    line: number;
    /** The texture file path referenced by this sprite (e.g. "gfx/event_pictures/foo.dds") */
    texturefile?: string;
}

interface GfxScanCounter {
    count: number;
}

/** Maps GFX name (e.g. "GFX_ship_part_background") → definition location */
let gfxIndex: Map<string, GfxEntry> | null = null;
let gfxIndexDirty = true;
let gfxIndexBuildPromise: Promise<Map<string, GfxEntry>> | null = null;

/**
 * Parse a single .gfx file for sprite name definitions.
 * Block-aware: captures both `name` and `texturefile` within the same sprite block.
 */
function parseGfxFile(uri: vs.Uri, text: string): GfxEntry[] {
    const entries: GfxEntry[] = [];
    const nameRe = /\bname\s*=\s*(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_]+))/;
    // 兼容 texturefile / textureFile1 / textureFile2 / masking_texture 及含空格引号路径
    const texRe = /\b(?:texturefile[12]?|masking_texture)\s*=\s*(?:"([^"]+)"|'([^']+)'|([^"'\s{}#]+))/i;
    const lines = text.split('\n');
    let depth = 0;
    let currentName: string | null = null;
    let currentNameLine = -1;
    let currentTex: string | undefined;

    for (let i = 0; i < lines.length; i++) {
        const rawLine = lines[i]!;
        const line = rawLine.slice(0, findCommentStartOutsideQuotes(rawLine));
        if (!line.trim()) continue;

        // 仅在精灵块顶层（depth === 2）提取贴图路径，避免 animation 等子块里的贴图覆盖精灵主贴图
        const tm = texRe.exec(line);
        if (tm && (depth <= 2 || !currentTex)) {
            currentTex = (tm[1] ?? tm[2] ?? tm[3])!;
        }

        const nm = nameRe.exec(line);
        if (nm && depth <= 2) {
            // If we already have a pending name without closure, emit it first
            if (currentName) {
                entries.push({ name: currentName, uri, line: currentNameLine, texturefile: currentTex });
                currentTex = undefined; // clear for the new name
            }
            currentName = (nm[1] ?? nm[2] ?? nm[3])!;
            currentNameLine = i;
        }

        // Track brace depth AFTER extracting values for this line (ignoring braces inside quotes)
        let quote: '"' | "'" | null = null;
        for (let ci = 0; ci < line.length; ci++) {
            const ch = line[ci]!;
            if ((ch === '"' || ch === "'") && line[ci - 1] !== '\\') {
                quote = quote === ch ? null : (quote ?? ch);
                continue;
            }
            if (quote) continue;
            if (ch === '{') depth++;
            else if (ch === '}') {
                depth--;
                if (depth <= 1 && currentName) {
                    // Closing a sprite block — emit the entry
                    entries.push({ name: currentName, uri, line: currentNameLine, texturefile: currentTex });
                    currentName = null;
                    currentTex = undefined;
                }
            }
        }
    }
    // Flush any remaining entry
    if (currentName) {
        entries.push({ name: currentName, uri, line: currentNameLine, texturefile: currentTex });
    }
    return entries;
}

/** Build the full GFX index from all .gfx files in the workspace + vanilla */
async function buildGfxIndex(): Promise<Map<string, GfxEntry>> {
    return vs.window.withProgress(
        { location: vs.ProgressLocation.Window, title: 'Building GFX sprite index...' },
        async (progress) => {
            const map = new Map<string, GfxEntry>();

            // Scan workspace .gfx files via VS Code API
            const uris = await vs.workspace.findFiles('**/*.gfx');
            const batchSize = 30;
            for (let i = 0; i < uris.length; i += batchSize) {
                const batch = uris.slice(i, i + batchSize);
                await Promise.all(batch.map(async (uri) => {
                    try {
                        const data = await vs.workspace.fs.readFile(uri);
                        const text = new TextDecoder('utf-8').decode(data);
                        for (const entry of parseGfxFile(uri, text)) {
                            map.set(entry.name, entry);
                        }
                    } catch { /* skip */ }
                }));
                progress.report({ message: `${Math.min(i + batchSize, uris.length)}/${uris.length} files` });
            }

            // Also scan vanilla game directory for .gfx files (interface/ and gfx/ folders)
            const gamePath = getGamePath();
            if (gamePath) {
                progress.report({ message: 'Scanning vanilla directory...' });
                const vanillaDirs = [
                    path.join(gamePath, 'interface'),
                    path.join(gamePath, 'gfx'),
                ];
                const vanillaFilesScanned: GfxScanCounter = { count: 0 };
                for (const dir of vanillaDirs) {
                    await scanDirForGfx(dir, map, vanillaFilesScanned, 2000);
                }
            }

            return map;
        },
    );
}

/** Recursively scan a directory for .gfx files and add entries to the index */
async function scanDirForGfx(
    dir: string,
    map: Map<string, GfxEntry>,
    scannedFiles: GfxScanCounter,
    maxFiles: number,
): Promise<void> {
    if (scannedFiles.count >= maxFiles) return;
    try {
        const entries = await fs.promises.readdir(dir, { withFileTypes: true });
        for (const entry of entries) {
            if (scannedFiles.count >= maxFiles) return;
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) {
                await scanDirForGfx(full, map, scannedFiles, maxFiles);
            } else if (matchesExt(entry.name, '.gfx')) {
                scannedFiles.count++;
                try {
                    const content = await fs.promises.readFile(full, 'utf-8');
                    const uri = vs.Uri.file(full);
                    for (const gfxEntry of parseGfxFile(uri, content)) {
                        // Workspace entries take priority — don't overwrite
                        if (!map.has(gfxEntry.name)) {
                            map.set(gfxEntry.name, gfxEntry);
                        }
                    }
                } catch { /* skip unreadable */ }
            }
        }
    } catch { /* skip inaccessible dir */ }
}

export const __test = {
    ImageHoverProvider,
    get RoomHoverProvider() { return RoomHoverProvider; },
    parseGfxFile,
    scanDirForGfx,
    createImageHover,
    imageCache,
    cleanupOldTempFiles,
};

/** Get the GFX index, with promise-based deduplication to prevent concurrent rebuilds */
async function getGfxIndex(): Promise<Map<string, GfxEntry>> {
    if (gfxIndex && !gfxIndexDirty) {
        return gfxIndex;
    }
    // Deduplicate concurrent rebuild requests
    if (!gfxIndexBuildPromise) {
        gfxIndexBuildPromise = buildGfxIndex().then(result => {
            gfxIndex = result;
            gfxIndexDirty = false;
            gfxIndexBuildPromise = null;
            return result;
        });
    }
    return gfxIndexBuildPromise;
}

/**
 * GoToDefinition for GFX_xxx sprite names.
 * Ctrl+Click on "GFX_something" → jump to `name = "GFX_something"` in .gfx file.
 */
class GfxDefinitionProvider implements vs.DefinitionProvider {
    async provideDefinition(document: vs.TextDocument, position: vs.Position): Promise<vs.Location | null> {
        const wordRange = document.getWordRangeAtPosition(position, GFX_PREFIX_RE);
        if (!wordRange) return null;

        const word = document.getText(wordRange);
        const index = await getGfxIndex();
        const entry = index.get(word);
        if (!entry) return null;

        return new vs.Location(entry.uri, new vs.Position(entry.line, 0));
    }
}

/**
 * HoverProvider for GFX_xxx references (e.g. `picture = GFX_evt_em_war_3`).
 * Resolves the GFX name → texturefile → decoded image preview.
 */
class GfxHoverProvider implements vs.HoverProvider {
    async provideHover(document: vs.TextDocument, position: vs.Position): Promise<vs.Hover | null> {
        const wordRange = document.getWordRangeAtPosition(position, GFX_PREFIX_RE);
        if (!wordRange) return null;

        const lineText = document.lineAt(position).text;
        const beforeWord = wordRange.start.character > 0 ? lineText[wordRange.start.character - 1] : '';
        const afterWord = lineText.substring(wordRange.end.character);
        
        // Prevent duplicate hovers: if this word is part of a file path, ImageHoverProvider handles it.
        if (beforeWord === '/' || beforeWord === '\\' || 
            afterWord.startsWith('.dds') || afterWord.startsWith('.png') || afterWord.startsWith('.tga')) {
            return null;
        }

        const word = document.getText(wordRange);
        const index = await getGfxIndex();
        const entry = index.get(word);
        if (!entry?.texturefile) return null;

        // Resolve the texture file path
        const fullPath = resolveAssetPathRaw(entry.texturefile);
        if (!fullPath) return null;

        return createImageHover(fullPath, entry.texturefile, wordRange, word);
    }
}

// ─── Convention-Based Icon Hover ────────────────────────────────────────────

/**
 * Well-known Stellaris icon directory conventions.
 * Maps directory context keywords → icon search paths.
 * For a file in `common/buildings/`, an entity named `building_xxx` → `gfx/interface/icons/buildings/building_xxx.dds`.
 */
const ICON_SEARCH_DIRS = [
    'gfx/interface/icons/buildings',
    'gfx/interface/icons/technologies',
    'gfx/interface/icons/districts',
    'gfx/interface/icons/decisions',
    'gfx/interface/icons/deposits',
    'gfx/interface/icons/traits',
    'gfx/interface/icons/resources',
    'gfx/interface/icons/edicts',
    'gfx/interface/icons/modifiers',
    'gfx/interface/icons/ship_parts',
    'gfx/interface/icons/planet_modifiers',
    'gfx/interface/icons/jobs',
    'gfx/interface/icons/governments/civics',
    'gfx/interface/icons/governments/authorities',
    'gfx/portraits/city_sets',
    'gfx/event_pictures',
];

/**
 * HoverProvider for convention-based icon lookup.
 * When hovering on an entity name (e.g. `building_factory`), searches well-known
 * icon directories for a matching .dds file and shows a preview.
 */
class IconHoverProvider implements vs.HoverProvider {
    async provideHover(document: vs.TextDocument, position: vs.Position): Promise<vs.Hover | null> {
        // Match identifier-like words (must contain at least one underscore to avoid noise)
        const wordRange = document.getWordRangeAtPosition(position, /[A-Za-z][A-Za-z0-9_]*_[A-Za-z0-9_]*/  );
        if (!wordRange) return null;

        const lineText = document.lineAt(position).text;
        const beforeWord = wordRange.start.character > 0 ? lineText[wordRange.start.character - 1] : '';
        const afterWord = lineText.substring(wordRange.end.character);
        
        // Prevent duplicate hovers: if this word is part of a file path, ImageHoverProvider handles it.
        if (beforeWord === '/' || beforeWord === '\\' || 
            afterWord.startsWith('.dds') || afterWord.startsWith('.png') || afterWord.startsWith('.tga')) {
            return null;
        }

        const word = document.getText(wordRange);
        if (word.length < 4) return null;

        const candidates = new Set<string>();
        candidates.add(`${word}.dds`);
        candidates.add(`${word}.png`);

        if (word.startsWith('GFX_')) {
            // Check if it's explicitly defined in a .gfx file first
            const index = await getGfxIndex();
            if (index.has(word)) {
                return null; // Defer to GfxHoverProvider
            }

            // Fallback for engine implicitly registered images (e.g. event pictures, traits)
            const noGfx = word.substring(4);
            candidates.add(`${noGfx}.dds`);
            candidates.add(`${noGfx}.png`);

            const match = /^GFX_(evt|trait|building|tech|relic|origin|ship_part|ap|situation)_?(.*)/.exec(word);
            if (match && match[2]) {
                candidates.add(`${match[2]}.dds`);
                candidates.add(`${match[1]}_${match[2]}.dds`);
            }
        }

        // Search convention-based icon paths
        for (const dir of ICON_SEARCH_DIRS) {
            for (const cand of candidates) {
                const relativePath = `${dir}/${cand}`;
                const fullPath = resolveAssetPathRaw(relativePath);
                if (fullPath) {
                    return createImageHover(fullPath, relativePath, wordRange, word);
                }
            }
        }
        return null;
    }
}

// ─── Room Completion & Definition ───────────────────────────────────────────

interface RoomEntry {
    /** The room name (DDS filename without extension, e.g. "city_room") */
    name: string;
    uri: vs.Uri;
}

let roomCache: RoomEntry[] | null = null;
let roomCacheDirty = true;
let roomCacheBuildPromise: Promise<RoomEntry[]> | null = null;

/** Scan gfx/portraits/city_sets/ for .dds files in both workspace and vanilla */
async function scanRooms(): Promise<RoomEntry[]> {
    const entries: RoomEntry[] = [];
    const seen = new Set<string>();

    // Workspace files
    const uris = await vs.workspace.findFiles('gfx/portraits/city_sets/**/*.[dD][dD][sS]');
    for (const uri of uris) {
        const base = stripExt(path.basename(uri.fsPath), '.dds');
        if (!seen.has(base)) {
            seen.add(base);
            entries.push({ name: base, uri });
        }
    }

    // Vanilla game directory
    const gamePath = getGamePath();
    if (gamePath) {
        const citySetsDir = path.join(gamePath, 'gfx', 'portraits', 'city_sets');
        try {
            await scanDirForDds(citySetsDir, entries, seen);
        } catch { /* skip */ }
    }

    return entries;
}

/** Recursively scan a directory for .dds files */
async function scanDirForDds(dir: string, entries: RoomEntry[], seen: Set<string>): Promise<void> {
    try {
        const dirEntries = await fs.promises.readdir(dir, { withFileTypes: true });
        for (const entry of dirEntries) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) {
                await scanDirForDds(full, entries, seen);
            } else if (matchesExt(entry.name, '.dds')) {
                const base = stripExt(entry.name, '.dds');
                if (!seen.has(base)) {
                    seen.add(base);
                    entries.push({ name: base, uri: vs.Uri.file(full) });
                }
            }
        }
    } catch { /* skip inaccessible */ }
}

/** Get room entries with promise-based deduplication */
async function getRoomEntries(): Promise<RoomEntry[]> {
    if (roomCache && !roomCacheDirty) {
        return roomCache;
    }
    if (!roomCacheBuildPromise) {
        roomCacheBuildPromise = scanRooms().then(result => {
            roomCache = result;
            roomCacheDirty = false;
            roomCacheBuildPromise = null;
            return result;
        });
    }
    return roomCacheBuildPromise;
}

/**
 * CompletionProvider for `room = xxx` contexts.
 * Provides names of DDS files in gfx/portraits/city_sets/.
 */
class RoomCompletionProvider implements vs.CompletionItemProvider {
    async provideCompletionItems(
        document: vs.TextDocument,
        position: vs.Position,
    ): Promise<vs.CompletionItem[] | null> {
        if (!isPositionInDocument(document, position)) return null;
        // Check if cursor is in a `room = ` context
        const lineText = document.lineAt(position).text;
        const textBefore = lineText.substring(0, position.character);
        if (!ROOM_ASSIGN_RE.test(textBefore)) return null;

        const rooms = await getRoomEntries();
        return rooms.map(r => {
            const item = new vs.CompletionItem(r.name, vs.CompletionItemKind.Value);
            item.detail = `Room: ${path.basename(r.uri.fsPath)}`;
            item.documentation = `gfx/portraits/city_sets/${path.basename(r.uri.fsPath)}`;
            return item;
        });
    }
}

/**
 * GoToDefinition for room names.
 * Ctrl+Click on a room name (in `room = xxx` context) → jump to the .dds file.
 * Verifies cursor is positioned on the VALUE side of `room = `, not elsewhere on the line.
 */
class RoomDefinitionProvider implements vs.DefinitionProvider {
    async provideDefinition(document: vs.TextDocument, position: vs.Position): Promise<vs.Location | null> {
        if (!isPositionInDocument(document, position)) return null;
        const lineText = document.lineAt(position).text;

        // Match `room = value` and verify cursor is on the value part
        const roomMatch = /\broom\s*=\s*["']?([A-Za-z0-9_]+)["']?/.exec(lineText);
        if (!roomMatch) return null;

        // Calculate the span of the value (group 1) within the line
        const fullMatchStart = roomMatch.index;
        const valueInFullMatch = roomMatch[0]!.indexOf(roomMatch[1]!);
        const valueStart = fullMatchStart + valueInFullMatch;
        const valueEnd = valueStart + roomMatch[1]!.length;

        // Only trigger if cursor is within the value span
        if (position.character < valueStart || position.character > valueEnd) return null;

        const word = roomMatch[1]!;
        const rooms = await getRoomEntries();
        const entry = rooms.find(r => r.name === word);
        if (!entry) return null;

        return new vs.Location(entry.uri, new vs.Position(0, 0));
    }
}

class RoomHoverProvider implements vs.HoverProvider {
    async provideHover(document: vs.TextDocument, position: vs.Position): Promise<vs.Hover | null> {
        if (!isPositionInDocument(document, position)) return null;
        const lineText = document.lineAt(position).text;
        const roomMatch = /\broom\s*=\s*["']?([A-Za-z0-9_]+)["']?/.exec(lineText);
        if (!roomMatch) return null;

        const fullMatchStart = roomMatch.index;
        const valueInFullMatch = roomMatch[0]!.indexOf(roomMatch[1]!);
        const valueStart = fullMatchStart + valueInFullMatch;
        const valueEnd = valueStart + roomMatch[1]!.length;
        if (position.character < valueStart || position.character > valueEnd) return null;

        const word = roomMatch[1]!;
        const rooms = await getRoomEntries();
        const entry = rooms.find(r => r.name === word);
        if (!entry) return null;

        const range = new vs.Range(position.line, valueStart, position.line, valueEnd);
        return createImageHover(entry.uri.fsPath, `gfx/portraits/city_sets/${path.basename(entry.uri.fsPath)}`, range, word);
    }
}

// ─── Path Resolution Helpers ───────────────────────────────────────────────

/**
 * Resolve an asset relative path to an absolute filesystem path.
 * Searches: workspace folders → document directory → vanilla game path.
 */
function resolveAssetPath(document: vs.TextDocument, relativePath: string): string | null {
    const normalized = normalizeAssetPathForFs(relativePath);
    if (path.isAbsolute(normalized) && fs.existsSync(normalized)) return normalized;
    const rootRelativePath = normalized.replace(/^[\\/]+/, '');

    // Search all roots (workspace + vanilla)
    for (const root of getSearchRoots()) {
        const full = path.join(root, rootRelativePath);
        const resolved = fs.existsSync(full) ? full : resolveCaseInsensitivePath(full);
        if (resolved) return resolved;
    }

    // Try relative to the document itself (for files outside workspace)
    const fromDoc = path.join(path.dirname(document.uri.fsPath), rootRelativePath);
    const resolvedFromDoc = fs.existsSync(fromDoc) ? fromDoc : resolveCaseInsensitivePath(fromDoc);
    if (resolvedFromDoc) return resolvedFromDoc;

    return null;
}

/**
 * Resolve an asset relative path without a document context.
 * Searches: workspace folders → vanilla game path.
 */
function resolveAssetPathRaw(relativePath: string): string | null {
    const normalized = normalizeAssetPathForFs(relativePath);
    if (path.isAbsolute(normalized) && fs.existsSync(normalized)) return normalized;
    const rootRelativePath = normalized.replace(/^[\\/]+/, '');
    for (const root of getSearchRoots()) {
        const full = path.join(root, rootRelativePath);
        const resolved = fs.existsSync(full) ? full : resolveCaseInsensitivePath(full);
        if (resolved) return resolved;
    }
    return null;
}

function normalizeAssetPathForFs(assetPath: string): string {
    return assetPath.trim().replace(/[\\/]+/g, path.sep);
}

function createOpenTexturePreviewCommandUri(fullPath: string): vs.Uri {
    const args = encodeURIComponent(JSON.stringify([fullPath]));
    return vs.Uri.parse(`command:${OPEN_TEXTURE_PREVIEW_COMMAND}?${args}`);
}

// ─── Shared Image Hover Helper ─────────────────────────────────────────────

/**
 * Create a Hover with decoded image preview for DDS/TGA/PNG files.
 * Shared by GfxHoverProvider and IconHoverProvider.
 */
function createImageHover(
    fullPath: string,
    displayPath: string,
    range: vs.Range,
    label?: string,
): vs.Hover | null {
    let stat: fs.Stats;
    try {
        stat = fs.statSync(fullPath);
    } catch {
        const cached = imageCache.get(fullPath);
        if (cached?.tempFilePath) {
            try { fs.unlinkSync(cached.tempFilePath); } catch {}
        }
        imageCache.delete(fullPath);
        return null;
    }

    const ext = path.extname(fullPath).toLowerCase();
    const cached = imageCache.get(fullPath);
    let result: DdsResult | null | undefined;
    let tempFilePath: string | undefined = cached?.tempFilePath;

    if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
        result = cached.result;
    } else {
        if (cached?.tempFilePath) {
            try { fs.unlinkSync(cached.tempFilePath); } catch {}
            tempFilePath = undefined;
        }

        if (ext === '.dds') {
            result = decodeDds(fullPath);
        } else if (ext === '.tga') {
            result = decodeTga(fullPath);
        } else if (ext === '.png') {
            const uri = vs.Uri.file(fullPath);
            const md = new vs.MarkdownString();
            md.isTrusted = true;
            if (label) md.appendMarkdown(`**${label}**\n\n`);
            md.appendMarkdown(`![preview](${uri.toString()}|width=300)\n\n`);
            md.appendMarkdown(`*${displayPath}*`);
            return new vs.Hover(md, range);
        } else {
            return null;
        }

        // Fix: VS Code Markdown crashes on very long data URIs (>~30KB) with size modifiers.
        // Save to OS temp directory and use a file:// URI instead.
        if (result && result.dataUri.startsWith('data:image/png;base64,')) {
            try {
                const base64Data = result.dataUri.split(',')[1];
                if (base64Data && base64Data.length > 50000) { // ~37KB decoded
                    const buffer = Buffer.from(base64Data, 'base64');
                    const pathHash = crypto.createHash('md5').update(fullPath).digest('hex').slice(0, 16);
                    const versionHash = crypto.createHash('md5').update(`${stat.mtimeMs}:${stat.size}`).digest('hex').slice(0, 16);
                    const tempPath = path.join(os.tmpdir(), `cwt_prev_${pathHash}_${versionHash}.png`);
                    if (!fs.existsSync(tempPath)) {
                        fs.writeFileSync(tempPath, buffer);
                    }
                    tempFilePath = tempPath;
                    result.dataUri = vs.Uri.file(tempPath).toString();
                }
            } catch (e) {
                console.warn('Failed to cache large hover image to disk', e);
            }
        }

        imageCache.set(fullPath, {
            result,
            mtimeMs: stat.mtimeMs,
            size: stat.size,
            tempFilePath,
        });
    }

    if (!result) return null;

    // Calculate a display width that prevents upscaling small icons, but caps large images
    const displayWidth = Math.min(result.width, 400);

    const md = new vs.MarkdownString();
    md.isTrusted = true;
    if (label) md.appendMarkdown(`**${label}** (${result.width}×${result.height})\n\n`);
    else md.appendMarkdown(`**${path.basename(fullPath)}** (${result.width}×${result.height})\n\n`);
    md.appendMarkdown(`![preview](${result.dataUri}|width=${displayWidth})\n\n`);
    md.appendMarkdown(`*${displayPath}*`);
    return new vs.Hover(md, range);
}

// ─── Registration ───────────────────────────────────────────────────────────

/**
 * Clean up old temporary preview images (older than 24 hours) from the OS temp directory
 * to prevent disk space bloating over time.
 */
function cleanupOldTempFiles() {
    try {
        const tmp = os.tmpdir();
        const files = fs.readdirSync(tmp);
        const now = Date.now();
        for (const file of files) {
            if (file.startsWith('cwt_prev_') && matchesExt(file, '.png')) {
                try {
                    const fullPath = path.join(tmp, file);
                    const stat = fs.statSync(fullPath);
                    // Delete if older than 24 hours
                    if (now - stat.mtimeMs > 24 * 60 * 60 * 1000) {
                        fs.unlinkSync(fullPath);
                    }
                } catch {
                    // Ignore transient lock or removed files
                }
            }
        }
    } catch (e) {
        console.warn('Failed to cleanup old temp hover files', e);
    }
}

export function registerGraphicsFeatures(context: vs.ExtensionContext): void {
    // Run background cleanup 5 seconds after activation
    setTimeout(cleanupOldTempFiles, 5000);

    const gameLanguages = ['stellaris', 'hoi4', 'eu4', 'ck2', 'imperator', 'vic2', 'vic3', 'ck3', 'eu5', 'paradox'];
    const gfxSelector: vs.DocumentSelector = [
        ...gameLanguages.map(lang => ({ scheme: 'file', language: lang })),
        { scheme: 'file', pattern: '**/*.gfx' },
        { scheme: 'file', pattern: '**/*.gui' },
        { scheme: 'file', pattern: '**/*.asset' },
    ];

    // 1. DDS/TGA image hover preview (file paths)
    context.subscriptions.push(
        vs.languages.registerHoverProvider(gfxSelector, new ImageHoverProvider()),
    );

    context.subscriptions.push(
        vs.languages.registerDocumentLinkProvider(
            [{ scheme: 'file', pattern: '**/*.gfx' }],
            new ImagePathDocumentLinkProvider(),
        ),
    );

    // 2. GFX sprite GoToDefinition + hover image preview
    context.subscriptions.push(
        vs.languages.registerDefinitionProvider(gfxSelector, new GfxDefinitionProvider()),
        vs.languages.registerHoverProvider(gfxSelector, new GfxHoverProvider()),
    );

    // 3. Convention-based icon hover preview (buildings, techs, etc.)
    context.subscriptions.push(
        vs.languages.registerHoverProvider(gfxSelector, new IconHoverProvider()),
    );

    // 4. Room completion + definition + hover preview
    context.subscriptions.push(
        vs.languages.registerCompletionItemProvider(gfxSelector, new RoomCompletionProvider()),
        vs.languages.registerDefinitionProvider(gfxSelector, new RoomDefinitionProvider()),
        vs.languages.registerHoverProvider(gfxSelector, new RoomHoverProvider()),
    );

    // File system watchers for incremental updates
    const gfxWatcher = vs.workspace.createFileSystemWatcher('**/*.gfx');
    context.subscriptions.push(gfxWatcher);
    gfxWatcher.onDidChange(() => { gfxIndexDirty = true; });
    gfxWatcher.onDidCreate(() => { gfxIndexDirty = true; });
    gfxWatcher.onDidDelete(() => { gfxIndexDirty = true; });

    const roomWatcher = vs.workspace.createFileSystemWatcher('**/gfx/portraits/city_sets/**/*.[dD][dD][sS]');
    context.subscriptions.push(roomWatcher);
    roomWatcher.onDidChange(() => { roomCacheDirty = true; });
    roomWatcher.onDidCreate(() => { roomCacheDirty = true; });
    roomWatcher.onDidDelete(() => { roomCacheDirty = true; });

    // Image file system watcher for real-time preview cache invalidation
    const imageWatcher = vs.workspace.createFileSystemWatcher('**/*.{dds,tga,png,DDS,TGA,PNG}');
    context.subscriptions.push(imageWatcher);
    const invalidateImage = (uri: vs.Uri) => {
        const cached = imageCache.get(uri.fsPath);
        if (cached?.tempFilePath) {
            try { fs.unlinkSync(cached.tempFilePath); } catch {}
        }
        imageCache.delete(uri.fsPath);
    };
    imageWatcher.onDidChange(invalidateImage);
    imageWatcher.onDidCreate(invalidateImage);
    imageWatcher.onDidDelete(invalidateImage);

    // Clear image cache when workspace changes significantly
    const textWatcher = vs.workspace.onDidSaveTextDocument(doc => {
        if (matchesExt(doc.fileName, '.gfx')) {
            gfxIndexDirty = true;
        }
    });
    context.subscriptions.push(textWatcher);

    const configWatcher = vs.workspace.onDidChangeConfiguration(event => {
        if (event.affectsConfiguration('stellarisLanguageServices.cache.stellaris')) {
            gfxIndexDirty = true;
            roomCacheDirty = true;
            imageCache.clear();
        }
    });
    context.subscriptions.push(configWatcher);

    // Background pre-warm GFX and Room indexes to eliminate cold-start delay
    // on the first Ctrl+Click. Delayed 5s to avoid competing with startup tasks.
    setTimeout(() => {
        void getGfxIndex();
        void getRoomEntries();
    }, 5000);
}
