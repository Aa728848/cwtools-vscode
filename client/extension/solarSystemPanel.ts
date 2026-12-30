/**
 * Solar System Preview Panel - manages the webview for solar system visualization.
 */
import * as vscode from 'vscode';
import { getNonce } from './webviewHtml';
import { panelText } from './panelI18n';
import * as path from 'path';
import * as fs from 'fs';
import {
    parseSolarSystemFile,
    resolveValue,
    toRelativeOrbitAngle,
    type SolarSystem,
    type CelestialBody,
} from './solarSystemParser';
import { decodeDds, decodeTga } from './ddsDecoder';
import { buildSpriteIndex, type SpriteInfo } from './guiParser';
import { matchesExt, matchesAnyExt } from './fileExtensions';
import { walkFiles } from './fileWalker';
import { buildEntityGraph, type EntityDefinition, type EntityGraph } from './entityAssetParser';
import {
    claimedTextureKeys,
    mergeTextureBasenames,
    recordTextureBasename,
    type TextureBasenameBinding,
} from './entityTextureIndex';
import { resolveCaseInsensitivePath } from './fsCaseInsensitive';
import { loadCelestialClasses, type CelestialClassIndex } from './planetClasses';
import { loadEnvironmentPresets } from './worldgfxPresets';
import {
    clearSolarSystemObjectsCache,
    loadSolarSystemObjects,
    resolvePrefixedEntityName,
    resolveSolarEntityName,
    type SolarSystemObjectIndex,
} from './solarSystemObjects';
import { resolveNamedParticleResources } from './particleResourceResolver';
import type {
    SolarEntityAnimationPayload,
    SolarEntityAssetPayload,
    SolarEntityAttachData,
    SolarEntityParticleEvent,
    SolarResolvedMeshSetting,
    SolarSystemAssetsMessage,
    SolarSystemObjectDefsPayload,
} from '../shared/solarSystemSceneProtocol';
import {
    fields,
    isBoolean,
    isFiniteNumber,
    isIntegerInRange,
    isOneOf,
    isRecord,
    isString,
    optional,
    type MessageValidator,
} from '../shared/protocolValidation';

// Stellaris hard limit: no body may exist beyond this orbit distance from the system center.
// Webview clamps first; these are defense-in-depth checks on the document-editing side.
const MAX_ORBIT_DISTANCE = 500;

function clampOrbitDistance(value: number): number {
    return Math.min(MAX_ORBIT_DISTANCE, Math.max(0, value));
}

// ── WebView message types ──────────────────────────────────────────────────────
type SolarPanelMessage =
    | { command: 'goToLine'; line: number }
    | { command: 'updateProperty'; line: number; property: string; value: string | number; valueType?: 'fixed' | 'range' | 'random' }
    | { command: 'updateOrbit'; line: number; orbitDistance: number; orbitAngle: number }
    | { command: 'movePlanetOrbit'; bodyLine: number; bodyEndLine: number; targetResolvedOrbit: number; targetOrbitAngle: number; isLockedOrbit?: boolean; isRingWorld?: boolean }
    | { command: 'addPlanet'; systemEndLine: number; planetClass: string; orbitDistance: number; orbitAngle: number; size: number }
    | { command: 'addStar'; systemLine: number; systemEndLine: number; firstBodyLine: number; planetClass: string; size: number }
    | { command: 'addMoon'; parentLine: number; parentEndLine: number; planetClass: string; size: number; orbitDistance: number; orbitAngle: number }
    | { command: 'addRingWorld'; systemEndLine: number; orbitDistance: number; segmentCount: number; segmentAngle: number; parentLine?: number; parentEndLine?: number }
    | { command: 'addSibling'; siblingLine: number; siblingEndLine: number; bodyType: string; planetClass: string; size: number; orbitAngle: number }
    | { command: 'deletePlanet'; line: number }
    | { command: 'vscodeUndo' }
    | { command: 'vscodeRedo' }
    | { command: 'saveDocument' }
    | { command: 'requestEnvironments' }
    | { command: 'requestSystemAssets'; systemIndex: number; requestId: number };

// ── WebView message validation ─────────────────────────────────────────────────

/** One-based document line number (upper bound is a sanity cap, not a real limit). */
const isDocumentLine = isIntegerInRange(1, 100_000_000);
const isOrbitValue: (value: unknown) => boolean = value =>
    typeof value === 'string' || isFiniteNumber(value);
const isValueType = isOneOf(['fixed', 'range', 'random'] as const);

function isSolarPanelMessage(input: unknown): input is SolarPanelMessage {
    if (!isRecord(input) || typeof input.command !== 'string') return false;
    const validators: Record<string, MessageValidator> = {
        goToLine: fields({ line: isDocumentLine }),
        updateProperty: fields(
            { line: isDocumentLine, property: isString, value: isOrbitValue },
            { valueType: optional(isValueType) },
        ),
        updateOrbit: fields({ line: isDocumentLine, orbitDistance: isFiniteNumber, orbitAngle: isFiniteNumber }),
        movePlanetOrbit: fields(
            { bodyLine: isDocumentLine, bodyEndLine: isDocumentLine, targetResolvedOrbit: isFiniteNumber, targetOrbitAngle: isFiniteNumber },
            { isLockedOrbit: optional(isBoolean), isRingWorld: optional(isBoolean) },
        ),
        addPlanet: fields({
            systemEndLine: isDocumentLine,
            planetClass: isString,
            orbitDistance: isFiniteNumber,
            orbitAngle: isFiniteNumber,
            size: isFiniteNumber,
        }),
        addStar: fields({
            systemLine: isDocumentLine,
            systemEndLine: isDocumentLine,
            firstBodyLine: isDocumentLine,
            planetClass: isString,
            size: isFiniteNumber,
        }),
        addMoon: fields({
            parentLine: isDocumentLine,
            parentEndLine: isDocumentLine,
            planetClass: isString,
            size: isFiniteNumber,
            orbitDistance: isFiniteNumber,
            orbitAngle: isFiniteNumber,
        }),
        addRingWorld: fields(
            { systemEndLine: isDocumentLine, orbitDistance: isFiniteNumber, segmentCount: isIntegerInRange(1, 100_000), segmentAngle: isFiniteNumber },
            { parentLine: optional(isDocumentLine), parentEndLine: optional(isDocumentLine) },
        ),
        addSibling: fields({
            siblingLine: isDocumentLine,
            siblingEndLine: isDocumentLine,
            bodyType: isString,
            planetClass: isString,
            size: isFiniteNumber,
            orbitAngle: isFiniteNumber,
        }),
        deletePlanet: fields({ line: isDocumentLine }),
        vscodeUndo: fields(),
        vscodeRedo: fields(),
        saveDocument: fields(),
        requestEnvironments: fields(),
        requestSystemAssets: fields({
            systemIndex: isIntegerInRange(0, 100_000),
            requestId: isIntegerInRange(0, 1_000_000_000),
        }),
    };
    const validator = validators[input.command];
    return validator ? validator(input) : false;
}

type SolarDocumentState = 'applying' | 'modified' | 'saved' | 'error';

export class SolarSystemPanel {
    public static currentPanel: SolarSystemPanel | undefined;
    private static readonly viewType = 'cwtools-solar-system-preview';
    private static _outputChannel: vscode.OutputChannel;
    private static _getLog(): vscode.OutputChannel {
        if (!SolarSystemPanel._outputChannel) {
            SolarSystemPanel._outputChannel = vscode.window.createOutputChannel('Solar System Debug');
        }
        return SolarSystemPanel._outputChannel;
    }
    private readonly _panel: vscode.WebviewPanel;
    private _disposables: vscode.Disposable[] = [];
    /** Aborts any in-flight workspace scan when the panel is disposed. */
    private _scanAbortController = new AbortController();
    private readonly _webviewRootPath: string;
    private _document: vscode.TextDocument | undefined;
    private _skipNextReload = false;
    private _contentSnapshots: string[] = [];
    private _redoSnapshots: string[] = [];
    private _lastSnapshotTime = 0;
    private static readonly MAX_SNAPSHOTS = 20;
    private _searchRoots: string[] = [];
    private _spriteIndexCache: Map<string, SpriteInfo> | null = null;
    private _celestialClassesCache: Array<{ name: string, color: string, isRingWorld: boolean, picture: string, icon: string, iconLarge: string }> | null = null;
    private _portraitsCache: Record<string, string[]> | null = null;
    private _planetIconsCache: Record<string, { uri: string, frame?: number, noOfFrames?: number }> | null = null;
    private _locCache: Record<string, string> | null = null;
    private _textureCache: Map<string, string> = new Map();
    private _textureCacheSize = 0;
    private static readonly MAX_CACHE_BYTES = 50 * 1024 * 1024;
    // 放宽单模型/星系体积上限以容纳星系抑制器（~43MB）、巨型星基（~33MB）与太阳风暴（~34MB）等大型资产
    private static readonly MAX_SINGLE_MESH_BYTES = 64 * 1024 * 1024;
    private static readonly MAX_SYSTEM_MESH_BYTES = 128 * 1024 * 1024;
    private static readonly MAX_MODEL_ATTACH_DEPTH = 4;
    private static readonly MAX_MODEL_TEXTURES = 2000;
    private static readonly MAX_ENTITY_PARTICLES = 16;
    private static readonly MAX_SYSTEM_PARTICLES = 32;
    private _entityGraphCache: EntityGraph | null = null;
    private _meshBase64Cache: Map<string, string | null> = new Map();
    private _lastSystems: SolarSystem[] = [];
    private _lastObjectIndex: SolarSystemObjectIndex | null = null;
    private _lastCelestialIndex: CelestialClassIndex | null = null;
    private _activeAssetRequestId = 0;
    private _saveSnapshot(doc: vscode.TextDocument) {
        const now = Date.now();
        if (now - this._lastSnapshotTime < 500) return;
        this._lastSnapshotTime = now;
        this._contentSnapshots.push(doc.getText());
        this._redoSnapshots = [];
        if (this._contentSnapshots.length > SolarSystemPanel.MAX_SNAPSHOTS) {
            this._contentSnapshots.shift();
        }
    }
    private _messageQueue: Promise<void> = Promise.resolve();

    private _postDocumentState(state: SolarDocumentState, message?: string): void {
        void this._panel.webview.postMessage({
            command: 'documentState',
            state,
            dirty: this._document?.isDirty ?? false,
            message,
        });
    }

    private _queueDocumentEdit(label: string, edit: () => Promise<void>): void {
        this._postDocumentState('applying');
        this._messageQueue = this._messageQueue
            .then(edit)
            .catch(error => {
                SolarSystemPanel._getLog().appendLine(`ERR ${label}: ${error}`);
                this._postDocumentState('error', String(error));
            });
    }

    public static async create(extensionPath: string, document: vscode.TextDocument) {
        const column = vscode.window.activeTextEditor?.viewColumn;
        if (SolarSystemPanel.currentPanel) SolarSystemPanel.currentPanel.dispose();

        const panel = new SolarSystemPanel(extensionPath, column || vscode.ViewColumn.Beside, document);
        SolarSystemPanel.currentPanel = panel;
        await panel._loadAndRender(document);
    }

    private constructor(extensionPath: string, column: vscode.ViewColumn, document: vscode.TextDocument) {
        this._webviewRootPath = path.join(extensionPath, 'bin/client/webview');
        this._document = document;

        const localResourceRoots: vscode.Uri[] = [vscode.Uri.file(this._webviewRootPath)];
        const modRoot = this._findModRoot(path.dirname(document.uri.fsPath));
        if (modRoot) localResourceRoots.push(vscode.Uri.file(modRoot));
        for (const wf of vscode.workspace.workspaceFolders ?? []) {
            if (!localResourceRoots.some(r => r.fsPath === wf.uri.fsPath)) {
                localResourceRoots.push(wf.uri);
            }
        }
        const gamePath = this._getGamePath();
        if (gamePath && !localResourceRoots.some(r => r.fsPath === gamePath)) {
            localResourceRoots.push(vscode.Uri.file(gamePath));
        }

        this._panel = vscode.window.createWebviewPanel(
            SolarSystemPanel.viewType,
            `Solar System: ${path.basename(document.fileName)}`,
            column,
            { enableScripts: true, retainContextWhenHidden: true, localResourceRoots },
        );

        // Setup FileSystemWatchers for caching
        const invalidateSpriteCache = (uri: vscode.Uri) => {
            const key = uri.fsPath.replace(/\\/g, '/').toLowerCase();
            if (matchesExt(key, '.gfx')) {
                this._spriteIndexCache = null;
                this._entityGraphCache = null;
                this._meshBase64Cache.clear();
            } else if (matchesExt(key, '.asset')) {
                this._entityGraphCache = null;
                this._meshBase64Cache.clear();
            }
        };
        const gfxWatcher = vscode.workspace.createFileSystemWatcher('**/*.{gfx,asset}');
        gfxWatcher.onDidChange(invalidateSpriteCache);
        gfxWatcher.onDidCreate(invalidateSpriteCache);
        gfxWatcher.onDidDelete(invalidateSpriteCache);
        this._disposables.push(gfxWatcher);

        const invalidateClassesCache = () => {
            this._celestialClassesCache = null;
            this._lastCelestialIndex = null;
            this._portraitsCache = null;
            this._planetIconsCache = null;
            this._textureCache.clear();
            this._textureCacheSize = 0;
        };
        const txtWatcher = vscode.workspace.createFileSystemWatcher('**/{planet_classes,star_classes}/**/*.txt');
        txtWatcher.onDidChange(invalidateClassesCache);
        txtWatcher.onDidCreate(invalidateClassesCache);
        txtWatcher.onDidDelete(invalidateClassesCache);
        this._disposables.push(txtWatcher);

        const invalidateObjectsCache = () => {
            clearSolarSystemObjectsCache();
            this._lastObjectIndex = null;
        };
        const objWatcher = vscode.workspace.createFileSystemWatcher('**/{megastructures,ambient_objects}/**/*.txt');
        objWatcher.onDidChange(invalidateObjectsCache);
        objWatcher.onDidCreate(invalidateObjectsCache);
        objWatcher.onDidDelete(invalidateObjectsCache);
        this._disposables.push(objWatcher);

        this._panel.webview.html = this._getHtml();
        this._panel.onDidDispose(() => this.dispose(), null, this._disposables);
        this._disposables.push(
            this._panel.webview.onDidReceiveMessage(async (raw: unknown) => {
                if (!isSolarPanelMessage(raw)) return;
                const msg = raw;
                switch (msg.command) {
                    case 'goToLine': {
                        const ed = await vscode.window.showTextDocument(document.uri, { viewColumn: vscode.ViewColumn.One });
                        const range = new vscode.Range(msg.line - 1, 0, msg.line - 1, 0);
                        ed.selection = new vscode.Selection(range.start, range.start);
                        ed.revealRange(range, vscode.TextEditorRevealType.InCenter);
                        break;
                    }
                    case 'updateProperty':
                        this._queueDocumentEdit('updateProperty', () => this._handleUpdateProperty(msg));
                        break;
                    case 'updateOrbit':
                        this._queueDocumentEdit('updateOrbit', () => this._handleUpdateOrbits([msg]));
                        break;
                    case 'movePlanetOrbit':
                        this._queueDocumentEdit('movePlanetOrbit', () => this._handleMovePlanetOrbit(msg));
                        break;
                    case 'addPlanet':
                        this._queueDocumentEdit('addPlanet', () => this._handleAddPlanet(msg));
                        break;
                    case 'addStar':
                        this._queueDocumentEdit('addStar', () => this._handleAddStar(msg));
                        break;
                    case 'addMoon':
                        this._queueDocumentEdit('addMoon', () => this._handleAddMoon(msg));
                        break;
                    case 'addRingWorld':
                        this._queueDocumentEdit('addRingWorld', () => this._handleAddRingWorld(msg));
                        break;
                    case 'addSibling':
                        this._queueDocumentEdit('addSibling', () => this._handleAddSibling(msg));
                        break;
                    case 'deletePlanet':
                        this._queueDocumentEdit('deletePlanet', () => this._handleDeletePlanet(msg));
                        break;
                    case 'vscodeUndo':
                        await this._handleVscodeUndo();
                        break;
                    case 'vscodeRedo':
                        await this._handleVscodeRedo();
                        break;
                    case 'saveDocument':
                        if (this._document) {
                            const saved = await this._document.save();
                            this._postDocumentState(saved ? 'saved' : 'error');
                        }
                        break;
                    case 'requestEnvironments':
                        await this._sendEnvironments();
                        break;
                    case 'requestSystemAssets':
                        await this._sendSystemAssets(msg.systemIndex, msg.requestId);
                        break;
                }
            }, null, this._disposables),
        );

        // Watch for document saves to auto-refresh preview
        this._disposables.push(
            vscode.workspace.onDidChangeTextDocument(event => {
                if (event.document.uri.fsPath === document.uri.fsPath) {
                    this._postDocumentState(event.document.isDirty ? 'modified' : 'saved');
                }
            }),
            vscode.workspace.onDidSaveTextDocument(async savedDoc => {
                if (savedDoc.uri.fsPath === document.uri.fsPath) {
                    if (this._skipNextReload) {
                        this._skipNextReload = false;
                        return;
                    }
                    await this._loadAndRender(savedDoc);
                }
            }),
        );
    }

    private _getGamePath(): string | null {
        const config = vscode.workspace.getConfiguration('stellarisLanguageServices');
        const configPath = config.get<string>('cache.stellaris');
        if (configPath && fs.existsSync(configPath)) return configPath;
        return null;
    }

    private _findModRoot(dir: string): string | null {
        let current = dir;
        for (let i = 0; i < 5; i++) {
            if (fs.existsSync(path.join(current, 'descriptor.mod')) ||
                fs.existsSync(path.join(current, 'common')) ||
                (fs.existsSync(path.join(current, 'interface')) && fs.existsSync(path.join(current, 'gfx')))) {
                return current;
            }
            const parent = path.dirname(current);
            if (parent === current) break;
            current = parent;
        }
        return dir;
    }

    private async _buildSpriteIndex(searchRoots: string[]): Promise<Map<string, SpriteInfo>> {
        const maxGfxFiles = 2000;

        const gfxContents: Array<{ path: string; content: string }> = [];
        for (const root of searchRoots) {
            if (gfxContents.length >= maxGfxFiles) break;
            const searchDirs = [
                path.join(root, 'interface'),
                path.join(root, 'gfx'),
            ];

            for (const dir of searchDirs) {
                if (gfxContents.length >= maxGfxFiles) break;
                try { await fs.promises.access(dir); } catch { continue; }
                const found = await walkFiles(dir, {
                    ext: '.gfx',
                    maxFiles: maxGfxFiles - gfxContents.length,
                    signal: this._scanAbortController.signal,
                });
                for (const file of found) {
                    gfxContents.push({ path: file.path, content: file.content });
                }
            }
        }
        // searchRoots 为 mod 优先于原版；buildSpriteIndex 采用后者覆盖前者，反转顺序以保证 mod 精灵覆盖原版
        return buildSpriteIndex(gfxContents.reverse());
    }

    private async _collectCelestialClasses(searchRoots: string[]) {
        if (this._celestialClassesCache) return this._celestialClassesCache;
        const classes: Array<{ name: string, color: string, isRingWorld: boolean, picture: string, icon: string, iconLarge: string }> = [];

        for (const root of searchRoots) {
            for (const folder of ['planet_classes', 'star_classes']) {
                const dir = path.join(root, 'common', folder);
                try {
                    const entries = await fs.promises.readdir(dir, { withFileTypes: true });
                    await Promise.all(entries.map(async (entry) => {
                        if (!entry.isFile() || !matchesExt(entry.name, '.txt')) return;
                        try {
                            const content = await fs.promises.readFile(path.join(dir, entry.name), 'utf-8');
                            const rootRegex = /(?:^|\n)([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*\{/g;
                            let m;
                            while ((m = rootRegex.exec(content)) !== null) {
                                const name = m[1]!;
                                if (name === 'random_list') continue;

                                const startIdx = m.index + m[0].length;
                                let braces = 1;
                                let endIdx = startIdx;
                                while (braces > 0 && endIdx < content.length) {
                                    if (content[endIdx] === '{') braces++;
                                    else if (content[endIdx] === '}') braces--;
                                    endIdx++;
                                }
                                const block = content.substring(startIdx, endIdx - 1);

                                let hexColor = '';
                                const colorMatch = block.match(/(?:icon_color|color)\s*=\s*(?:hsv\s*)?\{\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\}/);
                                if (colorMatch) {
                                    const isHsv = block.match(/(?:icon_color|color)\s*=\s*hsv/);
                                    let r = 0, g = 0, b = 0;
                                    if (isHsv) {
                                        const h = parseFloat(colorMatch[1]!);
                                        const s = parseFloat(colorMatch[2]!);
                                        const v = parseFloat(colorMatch[3]!);
                                        const i = Math.floor(h * 6);
                                        const f = h * 6 - i;
                                        const p = v * (1 - s);
                                        const q = v * (1 - f * s);
                                        const t = v * (1 - (1 - f) * s);
                                        switch (i % 6) {
                                            case 0: r = v; g = t; b = p; break;
                                            case 1: r = q; g = v; b = p; break;
                                            case 2: r = p; g = v; b = t; break;
                                            case 3: r = p; g = q; b = v; break;
                                            case 4: r = t; g = p; b = v; break;
                                            case 5: r = v; g = p; b = q; break;
                                            default: r = v; g = v; b = v; break;
                                        }
                                        r *= 255; g *= 255; b *= 255;
                                    } else {
                                        r = parseFloat(colorMatch[1]!);
                                        g = parseFloat(colorMatch[2]!);
                                        b = parseFloat(colorMatch[3]!);
                                        if (r <= 1 && g <= 1 && b <= 1 && (r > 0 || g > 0 || b > 0)) {
                                            r *= 255; g *= 255; b *= 255;
                                        }
                                    }
                                    const toHex = (c: number) => Math.max(0, Math.min(255, Math.round(c))).toString(16).padStart(2, '0');
                                    hexColor = `#${toHex(r)}${toHex(g)}${toHex(b)}`;
                                }

                                // 先剥离 # 注释，防止注释中的 ringworld = yes 被误判为环世界
                                const blockNoComments = block.replace(/#[^\n]*/g, '');
                                const isRingWorld = /\bringworld\s*=\s*yes\b/i.test(blockNoComments);
                                const pictureMatch = block.match(/picture\s*=\s*"?([a-zA-Z0-9_]+)"?/);
                                const picture = pictureMatch ? pictureMatch[1]! : name;
                                const iconMatch = block.match(/icon\s*=\s*"?([a-zA-Z0-9_]+)"?/);
                                let icon = iconMatch ? iconMatch[1]! : '';
                                const iconLargeMatch = block.match(/icon_large\s*=\s*"?([a-zA-Z0-9_]+)"?/);
                                let iconLarge = iconLargeMatch ? iconLargeMatch[1]! : '';
                                if (!icon && folder === 'planet_classes') {
                                    icon = `GFX_planet_type_${picture}`;
                                }
                                if (!iconLarge && icon) {
                                    iconLarge = `${icon}_big`;
                                }
                                
                                classes.push({ name, color: hexColor, isRingWorld, picture, icon, iconLarge });
                            }
                        } catch {}
                    }));
                } catch {}
            }
        }
        
        const unique = new Map<string, typeof classes[0]>();
        for (const cls of classes) {
            if (!unique.has(cls.name)) unique.set(cls.name, cls);
        }
        this._celestialClassesCache = Array.from(unique.values());
        return this._celestialClassesCache;
    }

    private async _decodeTexture(filePath: string) {
        if (this._textureCache.has(filePath)) return this._textureCache.get(filePath)!;
        const ext = path.extname(filePath).toLowerCase();
        let result: import('./ddsDecoder').DdsResult | null = null;
        if (ext === '.dds') result = decodeDds(filePath);
        else if (ext === '.tga') result = decodeTga(filePath);
        else if (ext === '.png') {
            const buffer = await fs.promises.readFile(filePath);
            result = { width: 0, height: 0, dataUri: `data:image/png;base64,${buffer.toString('base64')}` };
        }

        if (result && result.dataUri) {
            const entrySize = result.dataUri.length;
            while (this._textureCacheSize + entrySize > SolarSystemPanel.MAX_CACHE_BYTES && this._textureCache.size > 0) {
                const oldestKey = this._textureCache.keys().next().value;
                if (oldestKey) {
                    const old = this._textureCache.get(oldestKey);
                    this._textureCacheSize -= old?.length ?? 0;
                    this._textureCache.delete(oldestKey);
                }
            }
            this._textureCache.set(filePath, result.dataUri);
            this._textureCacheSize += entrySize;
            return result.dataUri;
        }
        return null;
    }

    private async _resolveEnvironmentPortraits(searchRoots: string[], classes: Array<{ picture: string }>) {
        if (this._portraitsCache) return this._portraitsCache;
        const portraits: Record<string, string[]> = {};
        const picNames = new Set(classes.map(c => c.picture));
        
        for (const pic of picNames) {
            let foundLayers = false;
            const layerGroups: Record<string, string[]> = {};
            
            for (const root of searchRoots) {
                const envDir = path.join(root, 'gfx', 'portraits', 'environments');
                try {
                    const entries = await fs.promises.readdir(envDir, { withFileTypes: true });
                    for (const e of entries) {
                        if (e.isFile() && e.name.toLowerCase().startsWith(pic.toLowerCase() + '_') && matchesAnyExt(e.name, ['.dds', '.png', '.tga'])) {
                            const match = e.name.substring(pic.length + 1).match(/^(sky|l0[0-9])/i);
                            if (match) {
                                const group = match[1]!.toLowerCase();
                                if (!layerGroups[group]) layerGroups[group] = [];
                                layerGroups[group]!.push(path.join(envDir, e.name));
                                foundLayers = true;
                            }
                        }
                    }
                } catch {}
                if (foundLayers) break;
            }
            
            if (foundLayers) {
                const groups = Object.keys(layerGroups).sort();
                const uris: string[] = [];
                for (const g of groups) {
                    const paths = layerGroups[g]!;
                    const chosen = paths[Math.floor(Math.random() * paths.length)]!;
                    const uri = await this._decodeTexture(chosen);
                    if (uri) uris.push(uri);
                }
                if (uris.length > 0) portraits[pic] = uris;
            }
        }
        this._portraitsCache = portraits;
        return portraits;
    }

    private async _resolvePlanetIcons(searchRoots: string[], classes: Array<{ name: string, icon: string, iconLarge?: string }>) {
        if (this._planetIconsCache) return this._planetIconsCache;
        const planetIcons: Record<string, { uri: string, frame?: number, noOfFrames?: number }> = {};
        
        if (!this._spriteIndexCache) {
            this._spriteIndexCache = await this._buildSpriteIndex(searchRoots);
        }
        const spriteIndex = this._spriteIndexCache;

        const iconNames = new Set<string>();
        const addIconCandidates = (icon: string | undefined) => {
            if (!icon) return;
            iconNames.add(icon);
            if (!/(?:_big|_large)$/i.test(icon)) {
                iconNames.add(`${icon}_big`);
                iconNames.add(`${icon}_large`);
            }
            if (/_small$/i.test(icon)) {
                iconNames.add(icon.replace(/_small$/i, '_big'));
                iconNames.add(icon.replace(/_small$/i, '_large'));
            }
        };
        for (const cls of classes) {
            addIconCandidates(cls.iconLarge);
            addIconCandidates(cls.icon);
            const classSuffix = cls.name.replace(/^pc_/i, '');
            addIconCandidates(`GFX_planet_type_${classSuffix}`);
        }

        for (const icon of iconNames) {
            const spriteInfo = spriteIndex.get(icon);
            if (!spriteInfo) continue;

            let actualSprite = spriteInfo;
            if (spriteInfo.sprite_sheet_sprite_type) {
                const sheet = spriteIndex.get(spriteInfo.sprite_sheet_sprite_type);
                if (sheet) actualSprite = sheet;
            }

            if (!actualSprite.texturefile) continue;

            const relPath = actualSprite.texturefile.replace(/\//g, path.sep);
            for (const root of searchRoots) {
                const fullDds = path.join(root, relPath);
                const fullPng = fullDds.replace(/\.dds$/i, '.png');
                let targetFile = '';
                if (fs.existsSync(fullPng)) targetFile = fullPng;
                else if (fs.existsSync(fullDds)) targetFile = fullDds;
                
                if (targetFile) {
                    const uri = await this._decodeTexture(targetFile);
                    if (uri) {
                        planetIcons[icon] = {
                            uri,
                            frame: spriteInfo.default_frame,
                            noOfFrames: actualSprite.noOfFrames
                        };
                    }
                    break;
                }
            }
        }
        this._planetIconsCache = planetIcons;
        return planetIcons;
    }

    private async _loadAndRender(document: vscode.TextDocument) {
        const docDir = path.dirname(document.uri.fsPath);
        const modRoot = this._findModRoot(docDir);
        const searchRoots: string[] = [];
        if (modRoot) searchRoots.push(modRoot);
        for (const wf of vscode.workspace.workspaceFolders ?? []) {
            if (!searchRoots.includes(wf.uri.fsPath)) searchRoots.push(wf.uri.fsPath);
        }
        const gamePath = this._getGamePath();
        if (gamePath && !searchRoots.includes(gamePath)) searchRoots.push(gamePath);
        this._searchRoots = searchRoots;

        const celestialClasses = await this._collectCelestialClasses(searchRoots);

        const [objectIndex, celestialIndex] = await Promise.all([
            loadSolarSystemObjects(searchRoots, this._scanAbortController.signal),
            loadCelestialClasses(searchRoots),
        ]);
        this._lastObjectIndex = objectIndex;
        this._lastCelestialIndex = celestialIndex;

        // 优先使用词法解析出的 ringworld = yes 集合（忽略注释），并把巨构 build_type 传给解析器供 random_pos 分布计算
        const ringWorlds = new Set(
            celestialIndex.planetClasses.filter(c => c.isRingWorld).map(c => c.key),
        );
        const megaBuildTypes = new Map(
            Array.from(objectIndex.megastructures.values()).map(def => [def.key, def.buildType] as const),
        );

        const content = document.getText();
        const systems = parseSolarSystemFile(content, ringWorlds, megaBuildTypes);
        this._lastSystems = systems;

        const objectDefs = this._buildObjectDefsPayload(objectIndex, celestialIndex, systems);

        const portraits = await this._resolveEnvironmentPortraits(searchRoots, celestialClasses);
        const planetIcons = await this._resolvePlanetIcons(searchRoots, celestialClasses);

        const fullLocDict = await this._getLocDict(searchRoots);
        const neededLoc: Record<string, string> = {};
        const addLoc = (key: string | undefined) => {
            if (key && fullLocDict[key]) neededLoc[key] = fullLocDict[key]!;
        };
        for (const cls of celestialClasses) {
            addLoc(cls.name);
        }
        for (const sys of systems) {
            addLoc(sys.displayName);
            addLoc(sys.key);
            addLoc(sys.starClass);
            const collectKeys = (bodies: CelestialBody[]) => {
                for (const b of bodies) {
                    addLoc(b.name);
                    addLoc(b.planetClass);
                    collectKeys(b.moons);
                    collectKeys(b.subPlanets);
                }
            };
            collectKeys(sys.bodies);
            for (const m of sys.megastructures) {
                addLoc(m.type);
                addLoc(m.name);
            }
            for (const a of sys.ambientObjects) {
                addLoc(a.type);
            }
        }

        this._panel.webview.postMessage({
            command: 'render',
            data: systems,
            fileName: path.basename(document.fileName),
            dynamicClasses: celestialClasses,
            portraits,
            planetIcons,
            objectDefs,
            locDict: neededLoc,
            documentState: {
                state: document.isDirty ? 'modified' : 'saved',
                dirty: document.isDirty,
            },
        });
    }

    /** 仅提取当前文档实际引用到的巨构 / 环境物体 / 星类 / 行星类元数据 */
    private _buildObjectDefsPayload(
        objectIndex: SolarSystemObjectIndex,
        celestialIndex: CelestialClassIndex,
        systems: SolarSystem[],
    ): SolarSystemObjectDefsPayload {
        const megastructures: SolarSystemObjectDefsPayload['megastructures'] = {};
        const ambientObjects: SolarSystemObjectDefsPayload['ambientObjects'] = {};
        const starClassWorlds: Record<string, string> = {};
        const planetClassEntities: SolarSystemObjectDefsPayload['planetClassEntities'] = {};

        for (const info of celestialIndex.starClasses) {
            if (info.world) starClassWorlds[info.key] = info.world;
        }
        for (const info of celestialIndex.planetClasses) {
            planetClassEntities[info.key] = {
                entity: info.entity,
                entityScale: info.entityScale,
                fixedEntityScale: info.fixedEntityScale,
                isAsteroid: info.isAsteroid,
                isStar: info.isStar,
                isRingWorld: info.isRingWorld,
                atmosphereColor: info.atmosphereColor,
                atmosphereIntensity: info.atmosphereIntensity,
                atmosphereWidth: info.atmosphereWidth,
                planetSizeMin: info.planetSizeMin,
                planetSizeMax: info.planetSizeMax,
            };
        }

        for (const sys of systems) {
            for (const mega of sys.megastructures) {
                const def = objectIndex.megastructures.get(mega.type);
                if (def) megastructures[def.key] = def;
            }
            for (const amb of sys.ambientObjects) {
                const def = objectIndex.ambientObjects.get(amb.type);
                if (def) ambientObjects[def.key] = def;
            }
        }
        return { megastructures, ambientObjects, starClassWorlds, planetClassEntities };
    }

    /** 复用 worldgfxPresets 加载天空盒与星类光照预设 */
    private async _sendEnvironments(): Promise<void> {
        try {
            if (this._searchRoots.length === 0 && this._document) {
                const modRoot = this._findModRoot(path.dirname(this._document.uri.fsPath));
                const roots: string[] = [];
                if (modRoot) roots.push(modRoot);
                for (const wf of vscode.workspace.workspaceFolders ?? []) {
                    if (!roots.includes(wf.uri.fsPath)) roots.push(wf.uri.fsPath);
                }
                const gamePath = this._getGamePath();
                if (gamePath && !roots.includes(gamePath)) roots.push(gamePath);
                this._searchRoots = roots;
            }
            const presets = loadEnvironmentPresets(
                this._searchRoots,
                p => this._panel.webview.asWebviewUri(vscode.Uri.file(p)).toString(),
            );
            const workerUri = this._panel.webview.asWebviewUri(
                vscode.Uri.file(path.join(this._webviewRootPath, 'skyboxEnvWorker.js')),
            ).toString();
            await this._panel.webview.postMessage({ command: 'environments', presets, workerUri });
        } catch (error) {
            SolarSystemPanel._getLog().appendLine(`ERR environments: ${error}`);
        }
    }

    private async _buildEntityGraph(): Promise<EntityGraph> {
        if (this._entityGraphCache) return this._entityGraphCache;
        const assetFiles: Array<{ path: string; content: string }> = [];
        const gfxFiles: Array<{ path: string; content: string }> = [];
        // 原版 gfx/ 下已有超过 1400 个 .asset 文件，放宽上限避免截断行星/恒星/特效实体
        const maxFiles = 5000;
        const signal = this._scanAbortController.signal;

        for (const root of this._searchRoots) {
            if (signal.aborted) break;
            const gfxDir = path.join(root, 'gfx');
            try { await fs.promises.access(gfxDir); } catch { continue; }
            const [assets, gfx] = await Promise.all([
                walkFiles(gfxDir, { ext: '.asset', maxFiles, signal }),
                walkFiles(gfxDir, { ext: '.gfx', maxFiles, signal }),
            ]);
            for (const file of assets) assetFiles.push({ path: file.path, content: file.content });
            for (const file of gfx) gfxFiles.push({ path: file.path, content: file.content });
        }
        const graph = buildEntityGraph(assetFiles, gfxFiles);
        if (!signal.aborted) this._entityGraphCache = graph;
        return graph;
    }

    private _resolveFilePath(relPath: string): string | null {
        const normalized = relPath.trim().replace(/[\\/]+/g, path.sep).replace(/^[\\/]+/, '');
        for (const root of this._searchRoots) {
            const full = path.join(root, normalized);
            if (fs.existsSync(full)) return full;
            const ci = resolveCaseInsensitivePath(full);
            if (ci) return ci;
        }
        return null;
    }

    private _resolveTextureUri(texPath: string, meshFileDir?: string): string | undefined {
        const normalized = texPath.trim().replace(/[\\/]+/g, path.sep).replace(/^[\\/]+/, '');
        const extensions = ['.dds', '.png', '.tga'];
        const tryPath = (base: string): string | undefined => {
            for (const ext of extensions) {
                const candidate = base.replace(/\.(dds|png|tga)$/i, ext);
                const resolved = fs.existsSync(candidate) ? candidate : resolveCaseInsensitivePath(candidate);
                if (resolved) return this._panel.webview.asWebviewUri(vscode.Uri.file(resolved)).toString();
            }
            if (!/\.(dds|png|tga)$/i.test(base)) {
                const dds = base + '.dds';
                const resolved = fs.existsSync(dds) ? dds : resolveCaseInsensitivePath(dds);
                if (resolved) return this._panel.webview.asWebviewUri(vscode.Uri.file(resolved)).toString();
            }
            return undefined;
        };
        for (const root of this._searchRoots) {
            const hit = tryPath(path.join(root, normalized));
            if (hit) return hit;
        }
        if (meshFileDir && !texPath.includes('/') && !texPath.includes('\\')) {
            return tryPath(path.join(meshFileDir, normalized));
        }
        return undefined;
    }

    private _scanMeshDirTextures(meshFileDir: string, textureMap: Record<string, string>, depth = 0): void {
        if (depth > 3 || Object.keys(textureMap).length >= SolarSystemPanel.MAX_MODEL_TEXTURES) return;
        try {
            const entries = fs.readdirSync(meshFileDir, { withFileTypes: true });
            for (const entry of entries) {
                if (Object.keys(textureMap).length >= SolarSystemPanel.MAX_MODEL_TEXTURES) break;
                const full = path.join(meshFileDir, entry.name);
                if (entry.isDirectory()) {
                    this._scanMeshDirTextures(full, textureMap, depth + 1);
                } else if (entry.isFile() && /\.(dds|png|tga)$/i.test(entry.name)) {
                    const uri = this._panel.webview.asWebviewUri(vscode.Uri.file(full)).toString();
                    textureMap[entry.name] = uri;
                    for (const root of this._searchRoots) {
                        if (full.startsWith(root)) {
                            textureMap[path.relative(root, full).replace(/\\/g, '/')] = uri;
                        }
                    }
                }
            }
        } catch { /* skip inaccessible */ }
    }

    private async _buildSharedTextureMap(textureMap: Record<string, string>): Promise<void> {
        let count = Object.keys(textureMap).length;
        const claimed = claimedTextureKeys(textureMap);
        for (const root of this._searchRoots) {
            if (count >= SolarSystemPanel.MAX_MODEL_TEXTURES) break;
            const modelsDir = path.join(root, 'gfx', 'models');
            try { await fs.promises.access(modelsDir); } catch { continue; }
            const basenames = new Map<string, TextureBasenameBinding>();
            const walk = async (dir: string, depth: number): Promise<void> => {
                if (depth > 5 || count >= SolarSystemPanel.MAX_MODEL_TEXTURES) return;
                let entries: fs.Dirent[];
                try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { return; }
                entries.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
                for (const entry of entries) {
                    if (count >= SolarSystemPanel.MAX_MODEL_TEXTURES) break;
                    const full = path.join(dir, entry.name);
                    if (entry.isDirectory()) {
                        await walk(full, depth + 1);
                    } else if (/\.(dds|png|tga)$/i.test(entry.name)) {
                        const rel = path.relative(root, full).replace(/\\/g, '/');
                        const uri = this._panel.webview.asWebviewUri(vscode.Uri.file(full)).toString();
                        textureMap[rel] = uri;
                        recordTextureBasename(basenames, entry.name, uri);
                        count++;
                    }
                }
            };
            await walk(modelsDir, 0);
            mergeTextureBasenames(textureMap, basenames, claimed);
        }
    }

    private async _readMeshBase64Bounded(
        meshFilePath: string,
        budget: { usedBytes: number; truncated: boolean },
    ): Promise<string | undefined> {
        const cached = this._meshBase64Cache.get(meshFilePath);
        if (cached !== undefined) return cached ?? undefined;
        try {
            const stat = await fs.promises.stat(meshFilePath);
            if (stat.size > SolarSystemPanel.MAX_SINGLE_MESH_BYTES) {
                budget.truncated = true;
                SolarSystemPanel._getLog().appendLine(`SKIP mesh (single cap): ${meshFilePath} (${stat.size} bytes)`);
                this._meshBase64Cache.set(meshFilePath, null);
                return undefined;
            }
            if (budget.usedBytes + stat.size > SolarSystemPanel.MAX_SYSTEM_MESH_BYTES) {
                budget.truncated = true;
                SolarSystemPanel._getLog().appendLine(`SKIP mesh (system cap): ${meshFilePath} (${stat.size} bytes, used=${budget.usedBytes})`);
                return undefined;
            }
            const buf = await fs.promises.readFile(meshFilePath);
            budget.usedBytes += buf.byteLength;
            const b64 = buf.toString('base64');
            this._meshBase64Cache.set(meshFilePath, b64);
            return b64;
        } catch {
            this._meshBase64Cache.set(meshFilePath, null);
            return undefined;
        }
    }

    /** 精确查找失败时回退到大小写不敏感匹配，兼容脚本与 .asset 大小写不一致的实体引用 */
    private _findEntityInGraph(graph: EntityGraph, name: string): EntityDefinition | undefined {
        const direct = graph.entities.get(name);
        if (direct) return direct;
        const lower = name.toLowerCase();
        for (const [k, v] of graph.entities) {
            if (k.toLowerCase() === lower) return v;
        }
        return undefined;
    }

    private async _serializeEntity(
        entity: EntityDefinition,
        graph: EntityGraph,
        sharedTextureMap: Record<string, string>,
        budget: { usedBytes: number; truncated: boolean },
        depth: number,
        visited: Set<string>,
        omitSharedTextures = false,
    ): Promise<Omit<SolarEntityAssetPayload, 'planetClass'>> {
        const resolvedMeshSettings: SolarResolvedMeshSetting[] = [];
        // 子挂点实体不再重复拷贝全量 sharedTextureMap，改为由前端从父级 textureMap 回退继承，避免多挂点巨构膨胀 payload
        const textureMap: Record<string, string> = omitSharedTextures ? {} : { ...sharedTextureMap };
        let meshBase64: string | undefined;
        let meshScale: number | undefined;
        let meshFileDir: string | undefined;

        if (entity.pdxmesh) {
            const meshDef = graph.meshes.get(entity.pdxmesh);
            if (meshDef) {
                meshScale = meshDef.scale;
                const meshFilePath = this._resolveFilePath(meshDef.file);
                if (meshFilePath) {
                    meshFileDir = path.dirname(meshFilePath);
                    meshBase64 = await this._readMeshBase64Bounded(meshFilePath, budget);
                    this._scanMeshDirTextures(meshFileDir, textureMap);
                }
                const msMap = new Map<string, SolarResolvedMeshSetting>();
                for (const ms of meshDef.meshSettings) {
                    const name = ms.name || '__unnamed';
                    const idx = ms.index ?? 0;
                    msMap.set(`${name}@${idx}`, {
                        name,
                        index: idx,
                        diffuse: ms.textureDiffuse ? this._resolveTextureUri(ms.textureDiffuse, meshFileDir) : undefined,
                        normal: ms.textureNormal ? this._resolveTextureUri(ms.textureNormal, meshFileDir) : undefined,
                        specular: ms.textureSpecular ? this._resolveTextureUri(ms.textureSpecular, meshFileDir) : undefined,
                        shader: ms.shader,
                    });
                }
                for (const ms of entity.meshSettings) {
                    const name = ms.name || '__unnamed';
                    const idx = ms.index ?? 0;
                    const key = `${name}@${idx}`;
                    const existing = msMap.get(key) ?? { name, index: idx };
                    if (ms.textureDiffuse) existing.diffuse = this._resolveTextureUri(ms.textureDiffuse, meshFileDir);
                    if (ms.textureNormal) existing.normal = this._resolveTextureUri(ms.textureNormal, meshFileDir);
                    if (ms.textureSpecular) existing.specular = this._resolveTextureUri(ms.textureSpecular, meshFileDir);
                    if (ms.shader) existing.shader = ms.shader;
                    msMap.set(key, existing);
                }
                resolvedMeshSettings.push(...msMap.values());
            }
        }

        const attachData: SolarEntityAttachData[] = [];
        if (depth < SolarSystemPanel.MAX_MODEL_ATTACH_DEPTH && entity.attaches.length > 0 && !visited.has(entity.name)) {
            const nextVisited = new Set(visited);
            nextVisited.add(entity.name);
            for (const attach of entity.attaches) {
                const child = this._findEntityInGraph(graph, attach.entityName);
                if (!child || nextVisited.has(child.name)) continue;
                const serialized = await this._serializeEntity(child, graph, sharedTextureMap, budget, depth + 1, nextVisited, true);
                attachData.push({
                    locatorName: attach.locatorName,
                    entityName: attach.entityName,
                    meshBase64: serialized.meshBase64,
                    resolvedMeshSettings: serialized.resolvedMeshSettings,
                    textureMap: serialized.textureMap,
                    scale: serialized.scale,
                    meshScale: serialized.meshScale,
                    erosionIn: serialized.erosionIn,
                    erosionOut: serialized.erosionOut,
                    locators: serialized.locators,
                    attachData: serialized.attachData,
                    gameData: serialized.gameData,
                    defaultState: serialized.defaultState,
                    animations: serialized.animations,
                    particleEvents: serialized.particleEvents,
                });
            }
        }

        // 提取默认/待机动画（最多 2 条，单文件上限 2MB）与默认状态粒子事件
        const animations: SolarEntityAnimationPayload[] = [];
        const particleEvents: SolarEntityParticleEvent[] = [];
        const meshDefForAnim = entity.pdxmesh ? graph.meshes.get(entity.pdxmesh) : undefined;
        const orderedStates = [...entity.states].sort((a, b) => {
            const rank = (s: typeof a) => {
                const lower = s.name.toLowerCase();
                if (entity.defaultState && lower === entity.defaultState.toLowerCase()) return 0;
                if (lower === 'idle') return 1;
                return 2;
            };
            return rank(a) - rank(b);
        });
        const lookupGraphAnim = (animKey: string): string | undefined => {
            const direct = graph.animations.get(animKey);
            if (direct) return direct;
            const lower = animKey.toLowerCase();
            for (const [k, v] of graph.animations) {
                if (k.toLowerCase() === lower) return v;
            }
            return undefined;
        };
        const resolveAnimFilePath = (animNameOrFile: string): string | null => {
            const fileName = animNameOrFile.toLowerCase().endsWith('.anim') ? animNameOrFile : `${animNameOrFile}.anim`;
            // 1. 优先相对于 .mesh 所在目录直接查找（.asset 中的 animation.file 通常为裸文件名）
            if (meshFileDir) {
                const direct = resolveCaseInsensitivePath(path.join(meshFileDir, fileName));
                if (direct && fs.existsSync(direct)) return direct;
                // 2. 兼容原版 `*_{animName}.anim` 命名约定
                const suffix = `_${fileName}`.toLowerCase();
                try {
                    for (const entry of fs.readdirSync(meshFileDir)) {
                        if (entry.toLowerCase().endsWith(suffix)) {
                            return path.join(meshFileDir, entry);
                        }
                    }
                } catch { /* ignore unreadable dir */ }
            }
            // 3. 若为相对 mod/game 根目录的完整路径，按 searchRoots 查找
            const byRoot = this._resolveFilePath(fileName);
            if (byRoot) return byRoot;
            return null;
        };

        const seenAnim = new Set<string>();
        for (const st of orderedStates) {
            if (animations.length < 2 && st.animation && !seenAnim.has(st.animation.toLowerCase())) {
                // 两步查表：state.animation -> meshDef.animations[id] (animation type) -> graph.animations[type] (.anim 文件)
                let mappedType = meshDefForAnim?.animations?.[st.animation];
                if (!mappedType && meshDefForAnim?.animations) {
                    const lower = st.animation.toLowerCase();
                    for (const [k, v] of Object.entries(meshDefForAnim.animations)) {
                        if (k.toLowerCase() === lower) { mappedType = v; break; }
                    }
                }
                const animRef = mappedType
                    ? (lookupGraphAnim(mappedType) ?? mappedType)
                    : lookupGraphAnim(st.animation);
                if (animRef) {
                    const animPath = resolveAnimFilePath(animRef);
                    if (animPath) {
                        try {
                            const stat = await fs.promises.stat(animPath);
                            if (stat.size > 0 && stat.size <= 2 * 1024 * 1024) {
                                const b64 = await this._readMeshBase64Bounded(animPath, budget);
                                if (b64) {
                                    seenAnim.add(st.animation.toLowerCase());
                                    animations.push({
                                        stateName: st.name,
                                        animName: st.animation,
                                        animBase64: b64,
                                        playbackRate: st.animationSpeed,
                                    });
                                }
                            }
                        } catch { /* ignore unreadable anim */ }
                    }
                }
            }
            const isDefaultOrIdle = (entity.defaultState && st.name.toLowerCase() === entity.defaultState.toLowerCase())
                || st.name.toLowerCase() === 'idle';
            if (isDefaultOrIdle && st.particleEvents) {
                for (const ev of st.particleEvents) {
                    if (ev.particle && particleEvents.length < SolarSystemPanel.MAX_ENTITY_PARTICLES) {
                        particleEvents.push({
                            locator: ev.node,
                            particle: ev.particle,
                            keepParticle: ev.keepParticle,
                        });
                    }
                }
            }
        }

        return {
            name: entity.name,
            pdxmesh: entity.pdxmesh,
            meshBase64,
            scale: entity.scale,
            meshScale,
            erosionIn: entity.erosionIn,
            erosionOut: entity.erosionOut,
            resolvedMeshSettings,
            textureMap,
            locators: entity.locators.map(l => ({
                name: l.name,
                position: l.position,
                rotation: l.rotation,
                parentJoint: l.parentJoint,
                scale: l.scale,
            })),
            attachData: attachData.length > 0 ? attachData : undefined,
            gameData: entity.gameData ? {
                shaderType: entity.gameData.shaderType,
                bloomFactor: entity.gameData.bloomFactor,
                uvAnimationSpeed: entity.gameData.uvAnimationSpeed,
                uvAnimationDirection: entity.gameData.uvAnimationDirection,
                dissolveOnDeath: entity.gameData.dissolveOnDeath,
                wpoAnimationSpeed: entity.gameData.wpoAnimationSpeed,
                wpoAnimationDirection: entity.gameData.wpoAnimationDirection,
                wpoAnimationScale: entity.gameData.wpoAnimationScale,
                wpoAnimationBigScale: entity.gameData.wpoAnimationBigScale,
                wpoAnimationOffsetStrength: entity.gameData.wpoAnimationOffsetStrength,
            } : null,
            defaultState: entity.defaultState,
            animations: animations.length > 0 ? animations : undefined,
            particleEvents: particleEvents.length > 0 ? particleEvents : undefined,
        };
    }

    /** 按需加载当前星系引用的天体、巨构、环境物体真实 3D 模型资产 */
    private async _sendSystemAssets(systemIndex: number, requestId: number): Promise<void> {
        this._activeAssetRequestId = requestId;
        const sys = this._lastSystems[systemIndex];
        if (!sys) return;

        try {
            const graph = await this._buildEntityGraph();
            if (requestId !== this._activeAssetRequestId || this._scanAbortController.signal.aborted) return;

            const objectIndex = this._lastObjectIndex ?? await loadSolarSystemObjects(this._searchRoots, this._scanAbortController.signal);
            const celestialIndex = this._lastCelestialIndex ?? await loadCelestialClasses(this._searchRoots);
            const planetByKey = new Map(celestialIndex.planetClasses.map(p => [p.key, p]));

            const needed = new Set<string>();
            const entityToPlanetClass = new Map<string, (typeof celestialIndex.planetClasses)[number]>();
            const collectBodyEntities = (bodies: CelestialBody[]) => {
                for (const body of bodies) {
                    const pcInfo = body.planetClass ? planetByKey.get(body.planetClass) : undefined;
                    const resolved = resolveSolarEntityName(
                        body.entity || pcInfo?.entity,
                        body.planetClass,
                        body.bodyType,
                        sys.starClass,
                        candidate => graph.entities.has(candidate),
                    );
                    if (resolved) {
                        needed.add(resolved);
                        if (pcInfo && !entityToPlanetClass.has(resolved)) entityToPlanetClass.set(resolved, pcInfo);
                    }
                    // 收集环世界分组中每一段的真实 3D 模型（优先使用 set_planet_entity 覆写）
                    if (body.ringGroup) {
                        for (const seg of body.ringGroup.segments) {
                            const segPc = seg.planetClass ? planetByKey.get(seg.planetClass) : undefined;
                            const segResolved = resolveSolarEntityName(
                                seg.entity || segPc?.entity,
                                seg.planetClass,
                                'planet',
                                sys.starClass,
                                candidate => Boolean(this._findEntityInGraph(graph, candidate)),
                            );
                            if (segResolved) {
                                needed.add(segResolved);
                                if (segPc && !entityToPlanetClass.has(segResolved)) entityToPlanetClass.set(segResolved, segPc);
                            }
                        }
                    }
                    collectBodyEntities(body.moons);
                    collectBodyEntities(body.subPlanets);
                }
            };
            collectBodyEntities(sys.bodies);
            for (const mega of sys.megastructures) {
                const def = objectIndex.megastructures.get(mega.type);
                // 同时收集完成态与建造态实体（无文化前缀的建造平台如 construction_platform_entity 自动按文化前缀兜底）
                if (def?.entity) needed.add(def.entity);
                if (def?.constructionEntity) {
                    const resolvedConstruction = resolvePrefixedEntityName(
                        def.constructionEntity,
                        mega.graphicalCulture,
                        candidate => Boolean(this._findEntityInGraph(graph, candidate)),
                    );
                    needed.add(resolvedConstruction ?? def.constructionEntity);
                }
            }
            for (const amb of sys.ambientObjects) {
                const def = objectIndex.ambientObjects.get(amb.type);
                if (def?.entity) needed.add(def.entity);
            }
            // 若星系含小行星带，尝试打包原版小行星模型供 InstancedMesh 使用
            if (sys.asteroidBelts.length > 0) {
                for (const candidate of ['asteroid_01_entity', 'icy_asteroid_01_entity']) {
                    if (graph.entities.has(candidate)) needed.add(candidate);
                }
            }

            const sharedTextureMap: Record<string, string> = {};
            await this._buildSharedTextureMap(sharedTextureMap);

            const assets: Record<string, SolarEntityAssetPayload> = {};
            const missingEntities: string[] = [];
            const budget = { usedBytes: 0, truncated: false };
            const neededParticles = new Set<string>();
            // 递归收集根实体及所有 attach 子挂点中的默认状态粒子（如星门传送门挂点特效）
            const collectParticleEvents = (node: { particleEvents?: SolarEntityParticleEvent[]; attachData?: SolarEntityAttachData[] }) => {
                if (node.particleEvents) {
                    for (const pe of node.particleEvents) {
                        if (neededParticles.size < SolarSystemPanel.MAX_SYSTEM_PARTICLES) {
                            neededParticles.add(pe.particle);
                        }
                    }
                }
                if (node.attachData) {
                    for (const child of node.attachData) {
                        collectParticleEvents(child);
                    }
                }
            };

            for (const entityName of needed) {
                if (requestId !== this._activeAssetRequestId || this._scanAbortController.signal.aborted) return;
                const entity = this._findEntityInGraph(graph, entityName);
                if (!entity) {
                    missingEntities.push(entityName);
                    continue;
                }
                const base = await this._serializeEntity(entity, graph, sharedTextureMap, budget, 0, new Set());
                collectParticleEvents(base);
                const pc = entityToPlanetClass.get(entityName);
                assets[entityName] = {
                    ...base,
                    planetClass: pc ? {
                        key: pc.key,
                        entityScale: pc.entityScale,
                        fixedEntityScale: pc.fixedEntityScale,
                        isAsteroid: pc.isAsteroid,
                        isStar: pc.isStar,
                        isRingWorld: pc.isRingWorld,
                        atmosphereColor: pc.atmosphereColor,
                        atmosphereIntensity: pc.atmosphereIntensity,
                        atmosphereWidth: pc.atmosphereWidth,
                    } : undefined,
                };
            }

            let particleEffects: SolarSystemAssetsMessage['particleEffects'];
            let particleTextures: SolarSystemAssetsMessage['particleTextures'];
            if (neededParticles.size > 0 && !this._scanAbortController.signal.aborted && this._document) {
                try {
                    const resolvedParticles = await resolveNamedParticleResources(
                        neededParticles,
                        this._searchRoots,
                        this._document.uri.fsPath,
                    );
                    if (Object.keys(resolvedParticles.effects).length > 0) {
                        particleEffects = resolvedParticles.effects;
                        particleTextures = resolvedParticles.textures;
                    }
                } catch {
                    // 粒子资产解析失败不影响主场景显示
                }
            }

            const msg: SolarSystemAssetsMessage = {
                command: 'systemAssets',
                requestId,
                systemIndex,
                assets,
                missingEntities,
                budgetTruncated: budget.truncated,
                particleEffects,
                particleTextures,
            };
            await this._panel.webview.postMessage(msg);
        } catch (error) {
            SolarSystemPanel._getLog().appendLine(`ERR systemAssets(${systemIndex}): ${error}`);
        }
    }

    private async _getLocDict(searchRoots: string[]) {
        if (this._locCache) return this._locCache;
        
        const locMap: Record<string, string> = {};
        const config = vscode.workspace.getConfiguration('stellarisLanguageServices');
        const locLangs = config.get<string[]>('localisation.languages') || ['English'];
        let targetLangs = locLangs.map(l => l.toLowerCase());
        if (targetLangs.length >= 2 && targetLangs.includes('chinese')) {
            targetLangs = ['simp_chinese', 'chinese'];
        } else {
            targetLangs = targetLangs.map(l => l === 'english' ? 'english' : l === 'chinese' ? 'simp_chinese' : l);
        }

        const linePattern = /^\s*([a-zA-Z0-9_.:-]+)\s*:\d*\s*"(.*)"\s*$/;

        const scanDir = async (dirPath: string) => {
            try {
                const entries = await fs.promises.readdir(dirPath, { withFileTypes: true });
                for (const e of entries) {
                    if (e.isDirectory()) {
                        await scanDir(path.join(dirPath, e.name));
                    } else if (e.isFile() && matchesExt(e.name, '.yml')) {
                        const isTarget = targetLangs.some(lang => e.name.toLowerCase().includes(`l_${lang}.yml`));
                        if (isTarget) {
                            try {
                                const content = await fs.promises.readFile(path.join(dirPath, e.name), 'utf-8');
                                for (const line of content.split('\n')) {
                                    const m = linePattern.exec(line);
                                    if (m) {
                                        locMap[m[1]!] = m[2]!.replace(/§[RGBYWHETLMSPr!]/g, '');
                                    }
                                }
                            } catch { }
                        }
                    }
                }
            } catch { }
        };

        for (const root of searchRoots) {
            for (const locDir of ['localisation', 'localization']) {
                await scanDir(path.join(root, locDir));
            }
        }
        
        // Resolve $key$ interpolations in localization values
        const resolveInterpolation = (text: string, visited: Set<string>): string => {
            if (!text.includes('$')) return text;
            return text.replace(/\$([a-zA-Z0-9_.:-]+)\$/g, (match, key) => {
                if (visited.has(key)) return match; // prevent infinite loops
                const val = locMap[key];
                if (!val) return match; // if not found, leave it as is
                visited.add(key);
                const resolved = resolveInterpolation(val, visited);
                visited.delete(key);
                return resolved;
            });
        };

        for (const key of Object.keys(locMap)) {
            locMap[key] = resolveInterpolation(locMap[key]!, new Set([key]));
        }

        this._locCache = locMap;
        return locMap;
    }

    public dispose() {
        SolarSystemPanel.currentPanel = undefined;
        this._scanAbortController.abort();
        this._document = undefined;
        this._entityGraphCache = null;
        this._meshBase64Cache.clear();
        this._lastSystems = [];
        this._panel.dispose();
        while (this._disposables.length) {
            const d = this._disposables.pop();
            if (d) d.dispose();
        }
    }

    // ── Property editing ────────────────────────────────────────────────────

    /**
     * Format a property value as PDX script text.
     */
    private _formatValue(property: string, value: unknown, valueType?: string): string {
        if (valueType === 'range' && typeof value === 'object' && value !== null) {
            const rangeVal = value as { min: number; max: number };
            return `{ min = ${rangeVal.min} max = ${rangeVal.max} }`;
        }
        if (valueType === 'random') return 'random';
        if (typeof value === 'number') {
            return Number.isInteger(value) ? String(value) : value.toFixed(1);
        }
        if (typeof value === 'string') {
            if (/\s/.test(value) || value.length === 0) return `"${value}"`;
            return value;
        }
        return String(value);
    }

    /**
     * Handle updateProperty from webview.
     * Supports inline (single-line) and multiline property formats.
     */
    private async _handleUpdateProperty(msg: {
        line: number;
        property: string;
        value: unknown;
        valueType?: 'fixed' | 'range' | 'random';
    }) {
        if (!this._document) return;
        const doc = this._document;

        // Save snapshot for undo
        const now = Date.now();
        if (now - this._lastSnapshotTime > 500) {
            this._saveSnapshot(doc);
            this._lastSnapshotTime = now;
        }

        const property = msg.property;
        // Defense in depth: orbit_distance may not exceed the Stellaris system radius limit
        if (property === 'orbit_distance') {
            if (typeof msg.value === 'number') {
                msg.value = Math.min(MAX_ORBIT_DISTANCE, msg.value);
            } else if (msg.value && typeof msg.value === 'object') {
                const range = msg.value as { min?: number; max?: number };
                if (typeof range.min === 'number') range.min = Math.min(MAX_ORBIT_DISTANCE, range.min);
                if (typeof range.max === 'number') range.max = Math.min(MAX_ORBIT_DISTANCE, range.max);
            }
        }
        const newValueStr = this._formatValue(property, msg.value, msg.valueType);

        // Search for the property starting from the given line
        // Support both:
        // 1. Standalone line: `\t\torbit_distance = 80`
        // 2. Inline: `planet = { class = pc_xx orbit_distance = 80 size = 10 }`
        let found = false;
        for (let i = msg.line - 1; i < Math.min(msg.line + 30, doc.lineCount); i++) {
            const lineText = doc.lineAt(i).text;

            // Build a regex to match `property = <value>` within the line
            // <value> can be: a number, a word, "quoted string", random, or { ... }
            const propPattern = new RegExp(
                `(${property}\\s*=\\s*)` +       // group 1: key = 
                `(\\{[^}]*\\}|"[^"]*"|\\S+)`,    // group 2: value (block, quoted, or word)
            );
            const match = propPattern.exec(lineText);
            if (match) {
                 
                const startCol = match.index + match[1]!.length;
                 
                const endCol = startCol + match[2]!.length;
                const range = new vscode.Range(
                    new vscode.Position(i, startCol),
                    new vscode.Position(i, endCol),
                );
                const edit = new vscode.WorkspaceEdit();
                edit.replace(doc.uri, range, newValueStr);
                this._skipNextReload = true;
                await vscode.workspace.applyEdit(edit);
                found = true;
                break;
            }

            // Also check for multi-line block e.g.:
            // orbit_angle = {
            //     min = 90 max = 270
            // }
            const multiLineKeyPattern = new RegExp(`(${property}\\s*=\\s*)\\{\\s*$`);
            const multiMatch = multiLineKeyPattern.exec(lineText);
            if (multiMatch) {
                // Find the closing brace
                let endLineIdx = i;
                for (let j = i + 1; j < doc.lineCount; j++) {
                    if (doc.lineAt(j).text.includes('}')) {
                        endLineIdx = j;
                        break;
                    }
                }
                 
                const startCol = multiMatch.index + multiMatch[1]!.length;
                const endLine = doc.lineAt(endLineIdx);
                const closeBraceCol = endLine.text.indexOf('}') + 1;
                const range = new vscode.Range(
                    new vscode.Position(i, startCol),
                    new vscode.Position(endLineIdx, closeBraceCol),
                );
                const edit = new vscode.WorkspaceEdit();
                edit.replace(doc.uri, range, newValueStr);
                this._skipNextReload = true;
                await vscode.workspace.applyEdit(edit);
                found = true;
                break;
            }

            // Stop at closing brace (only if it's a standalone closing brace)
            if (lineText.trim() === '}' && i > msg.line - 1) break;
        }

        if (!found) {
            // Property not found — insert inline or as new line
            const targetLine = doc.lineAt(msg.line - 1);
            const lineText = targetLine.text;

            // If the element is inline (single line with { ... })
            // Insert the property before the closing brace
            const lastBrace = lineText.lastIndexOf('}');
            if (lastBrace > 0 && lineText.includes('{')) {
                const insertPos = new vscode.Position(msg.line - 1, lastBrace);
                const edit = new vscode.WorkspaceEdit();
                edit.insert(doc.uri, insertPos, `${property} = ${newValueStr} `);
                this._skipNextReload = true;
                await vscode.workspace.applyEdit(edit);
            } else {
                // Multi-line block: insert on next line
                const indent = lineText.match(/^(\s*)/)?.[1] ?? '';
                const childIndent = indent + '\t';
                const edit = new vscode.WorkspaceEdit();
                edit.insert(doc.uri, new vscode.Position(msg.line - 1, lineText.length),
                    '\n' + childIndent + `${property} = ${newValueStr}`);
                this._skipNextReload = true;
                await vscode.workspace.applyEdit(edit);
            }
        }

        // Re-render
        await this._loadAndRender(doc);
        if (found) {
            await doc.save();
        }
    }

    /**
     * Handle adding a new planet to the system.
     * msg: { command, systemEndLine, orbitDistance, orbitAngle, planetClass, size }
     */
    private async _handleAddPlanet(msg: {
        systemEndLine: number;
        orbitDistance: number;
        orbitAngle: number;
        planetClass: string;
        size: number;
    }) {
        if (!this._document) return;
        const doc = this._document;

        // Save snapshot
        this._saveSnapshot(doc);
        this._lastSnapshotTime = Date.now();

        // Insert before the system's closing brace
        const insertLineIdx = msg.systemEndLine - 1; // 1-indexed to 0-indexed
        const closingLine = doc.lineAt(insertLineIdx);
        const indent = closingLine.text.match(/^(\s*)/)?.[1] ?? '';
        const planetIndent = indent + '\t';

        const targetSystem = parseSolarSystemFile(doc.getText())
            .find(system => system.endLine === msg.systemEndLine);
        const previousBody = targetSystem?.bodies[targetSystem.bodies.length - 1];
        const relativeOrbitAngle = toRelativeOrbitAngle(
            msg.orbitAngle,
            previousBody?.resolvedOrbitAngle ?? 0,
        );

        const planetCode = `${planetIndent}planet = { class = ${msg.planetClass} orbit_distance = ${clampOrbitDistance(msg.orbitDistance)} orbit_angle = ${relativeOrbitAngle} size = ${msg.size} }\n`;

        const edit = new vscode.WorkspaceEdit();
        edit.insert(doc.uri, new vscode.Position(insertLineIdx, 0), planetCode);
        this._skipNextReload = true;
        await vscode.workspace.applyEdit(edit);
        await this._loadAndRender(doc);
        await doc.save();
    }

    /**
     * Handle adding a star (first body with orbit_distance = 0).
     */
    private async _handleAddStar(msg: {
        systemLine: number;
        systemEndLine: number;
        firstBodyLine: number; // 0 if no bodies exist
        planetClass: string;
        size: number;
    }) {
        if (!this._document) return;
        const doc = this._document;

        this._saveSnapshot(doc);
        this._lastSnapshotTime = Date.now();

        // Insert before the first body, or before system closing brace
        const insertLineIdx = msg.firstBodyLine > 0 ? msg.firstBodyLine - 1 : msg.systemEndLine - 1;
        const refLine = doc.lineAt(insertLineIdx);
        const indent = refLine.text.match(/^(\s*)/)?.[1] ?? '';
        const starIndent = msg.firstBodyLine > 0 ? indent : indent + '\t';

        const starCode = `${starIndent}planet = { class = ${msg.planetClass} orbit_distance = 0 size = ${msg.size} }\n`;

        const edit = new vscode.WorkspaceEdit();
        edit.insert(doc.uri, new vscode.Position(insertLineIdx, 0), starCode);
        this._skipNextReload = true;
        await vscode.workspace.applyEdit(edit);
        await this._loadAndRender(doc);
        await doc.save();
    }

    /**
     * Handle adding a moon inside a parent planet block.
     */
    private async _handleAddMoon(msg: {
        parentLine: number;
        parentEndLine: number;
        planetClass: string;
        size: number;
        orbitDistance: number;
        orbitAngle: number;
    }) {
        if (!this._document) return;
        const doc = this._document;

        this._saveSnapshot(doc);
        this._lastSnapshotTime = Date.now();

        const edit = new vscode.WorkspaceEdit();

        if (msg.parentLine === msg.parentEndLine) {
            // Single-line parent: expand it and add moon
            const lineIdx = msg.parentLine - 1;
            const lineText = doc.lineAt(lineIdx).text;
            const indent = lineText.match(/^(\s*)/)?.[1] ?? '';
            const moonIndent = indent + '\t';

            // Remove trailing } and expand to multi-line with proper indentation
            const openBrace = lineText.indexOf('{');
            const lastBrace = lineText.lastIndexOf('}');
            if (openBrace >= 0 && lastBrace > openBrace) {
                const prefix = lineText.substring(0, openBrace + 1); // e.g. "\tmoon = {"
                const innerContent = lineText.substring(openBrace + 1, lastBrace).trim(); // properties
                const moonLine = `${moonIndent}moon = { class = ${msg.planetClass} orbit_distance = ${msg.orbitDistance} orbit_angle = ${msg.orbitAngle} size = ${msg.size} }`;
                const newContent = `${prefix}\n${moonIndent}${innerContent}\n${moonLine}\n${indent}}`;
                edit.replace(doc.uri, new vscode.Range(lineIdx, 0, lineIdx, lineText.length), newContent);
            }
        } else {
            // Multi-line parent: insert before closing brace
            const insertLineIdx = msg.parentEndLine - 1;
            const closingLine = doc.lineAt(insertLineIdx);
            const indent = closingLine.text.match(/^(\s*)/)?.[1] ?? '';
            const moonIndent = indent + '\t';
            const moonCode = `${moonIndent}moon = { class = ${msg.planetClass} orbit_distance = ${msg.orbitDistance} orbit_angle = ${msg.orbitAngle} size = ${msg.size} }\n`;
            edit.insert(doc.uri, new vscode.Position(insertLineIdx, 0), moonCode);
        }

        this._skipNextReload = true;
        await vscode.workspace.applyEdit(edit);
        await this._loadAndRender(doc);
        await doc.save();
    }
    /**
     * Handle adding a sibling body at the same orbit as the clicked body.
     * Inserts the new body right after the sibling with orbit_distance = 0.
     */
    private async _handleAddSibling(msg: {
        siblingLine: number;
        siblingEndLine: number;
        bodyType: string;
        planetClass: string;
        size: number;
        orbitAngle: number;
    }) {
        if (!this._document) return;
        const doc = this._document;

        this._saveSnapshot(doc);
        this._lastSnapshotTime = Date.now();

        const edit = new vscode.WorkspaceEdit();

        // Determine the keyword based on body type
        const keyword = msg.bodyType === 'moon' ? 'moon' : 'planet';

        // Find the indentation of the sibling line
        const sibLineIdx = msg.siblingLine - 1;
        const sibLineText = doc.lineAt(sibLineIdx).text;
        const indent = sibLineText.match(/^(\s*)/)?.[1] ?? '';

        // Insert right after the sibling's end line
        const insertLineIdx = msg.siblingEndLine; // 0-based: line AFTER the sibling end
        const newBody = `${indent}${keyword} = { class = ${msg.planetClass} orbit_distance = 0 orbit_angle = ${msg.orbitAngle} size = ${msg.size} }\n`;
        edit.insert(doc.uri, new vscode.Position(insertLineIdx, 0), newBody);

        this._skipNextReload = true;
        await vscode.workspace.applyEdit(edit);
        await this._loadAndRender(doc);
        await doc.save();
    }

    /**
     * Handle adding a complete ring world (change_orbit + ring segments).
     */
    private async _handleAddRingWorld(msg: {
        systemEndLine: number;
        orbitDistance: number;
        segmentCount: number;
        segmentAngle: number;
        parentLine?: number;
        parentEndLine?: number;
    }) {
        if (!this._document) return;
        const doc = this._document;
        const log = SolarSystemPanel._getLog();

        this._saveSnapshot(doc);
        this._lastSnapshotTime = Date.now();

        // Build segment classes: habitable, seam, tech (repeating)
        const segClasses = [];
        const pattern = ['pc_ringworld_habitable', 'pc_ringworld_seam', 'pc_ringworld_tech'];
        for (let i = 0; i < msg.segmentCount; i++) {
            segClasses.push(pattern[i % pattern.length]);
        }

        const edit = new vscode.WorkspaceEdit();

        if (msg.parentLine && msg.parentEndLine) {
            // Nested inside a planet block as moons
            // Inside a planet, cumulative orbit starts from 0. change_orbit is just the orbit distance.
            const changeOrbitValue = msg.orbitDistance;
            log.appendLine(`  RING CREATE (moon): parent L${msg.parentLine}-${msg.parentEndLine} change_orbit=${changeOrbitValue}`);

            if (msg.parentLine === msg.parentEndLine) {
                // Single-line parent star: expand it
                const lineIdx = msg.parentLine - 1;
                const lineText = doc.lineAt(lineIdx).text;
                const indent = lineText.match(/^(\s*)/)?.[1] ?? '';
                const pi = indent + '\t';

                const openBrace = lineText.indexOf('{');
                const lastBrace = lineText.lastIndexOf('}');
                if (openBrace >= 0 && lastBrace > openBrace) {
                    const prefix = lineText.substring(0, openBrace + 1);
                    const innerContent = lineText.substring(openBrace + 1, lastBrace).trim();
                    let inner = `\n${pi}${innerContent}\n${pi}change_orbit = ${changeOrbitValue}`;
                    for (const cls of segClasses) {
                        inner += `\n${pi}moon = { class = ${cls} orbit_angle = ${msg.segmentAngle} orbit_distance = 0 }`;
                    }
                    const newContent = `${prefix}${inner}\n${indent}}`;
                    edit.replace(doc.uri, new vscode.Range(lineIdx, 0, lineIdx, lineText.length), newContent);
                }
            } else {
                // Multi-line parent: insert before closing brace
                const insertLineIdx = msg.parentEndLine - 1;
                const closingLine = doc.lineAt(insertLineIdx);
                const indent = closingLine.text.match(/^(\s*)/)?.[1] ?? '';
                const pi = indent + '\t';

                let code = `${pi}change_orbit = ${changeOrbitValue}\n`;
                for (const cls of segClasses) {
                    code += `${pi}moon = { class = ${cls} orbit_angle = ${msg.segmentAngle} orbit_distance = 0 }\n`;
                }
                edit.insert(doc.uri, new vscode.Position(insertLineIdx, 0), code);
            }
        } else {
            // System-level ring world (legacy path)
            const content = doc.getText();
            const systems = parseSolarSystemFile(content);
            let cumulativeOrbit = 0;
            for (const sys of systems) {
                if (sys.endLine === msg.systemEndLine) {
                    for (const b of sys.bodies) {
                        const bodyEndOrbit = b.resolvedOrbitRadius;
                        if (bodyEndOrbit > cumulativeOrbit) {
                            cumulativeOrbit = bodyEndOrbit;
                        }
                    }
                    break;
                }
            }
            const changeOrbitValue = msg.orbitDistance - cumulativeOrbit;
            log.appendLine(`  RING CREATE (system): cumOrbit=${cumulativeOrbit} change_orbit=${changeOrbitValue}`);

            const insertLineIdx = msg.systemEndLine - 1;
            const closingLine = doc.lineAt(insertLineIdx);
            const indent = closingLine.text.match(/^(\s*)/)?.[1] ?? '';
            const pi = indent + '\t';

            let code = `${pi}change_orbit = ${changeOrbitValue}\n`;
            for (const cls of segClasses) {
                code += `${pi}planet = { class = ${cls} orbit_angle = ${msg.segmentAngle} orbit_distance = 0 }\n`;
            }
            edit.insert(doc.uri, new vscode.Position(insertLineIdx, 0), code);
        }

        this._skipNextReload = true;
        await vscode.workspace.applyEdit(edit);
        await this._loadAndRender(doc);
        await doc.save();
    }

    /**
     * Handle batch orbit update (distance + angle in a single edit).
     */
    private async _handleUpdateOrbits(updates: Array<{
        line: number;
        orbitDistance?: number;
        orbitAngle?: number;
    }>) {
        if (!this._document) return;
        const doc = this._document;

        this._saveSnapshot(doc);
        this._lastSnapshotTime = Date.now();

        const edit = new vscode.WorkspaceEdit();
        let anyFound = false;

        for (const update of updates) {
            let foundDist = false, foundAngle = false;
            const distStr = update.orbitDistance !== undefined ? this._formatValue('orbit_distance', update.orbitDistance, 'fixed') : null;
            const angleStr = update.orbitAngle !== undefined ? this._formatValue('orbit_angle', update.orbitAngle, 'fixed') : null;

            for (let i = update.line - 1; i < Math.min(update.line + 30, doc.lineCount); i++) {
                const lineText = doc.lineAt(i).text;

                if (!foundDist && distStr !== null) {
                    const distPattern = /(orbit_distance\s*=\s*)(\{[^}]*\}|"[^"]*"|\S+)/;
                    const m = distPattern.exec(lineText);
                    if (m) {
                         
                        const startCol = m.index + m[1]!.length;
                         
                        edit.replace(doc.uri, new vscode.Range(i, startCol, i, startCol + m[2]!.length), distStr);
                        foundDist = true;
                        anyFound = true;
                    }
                }
                if (!foundAngle && angleStr !== null) {
                    const anglePattern = /(orbit_angle\s*=\s*)(\{[^}]*\}|"[^"]*"|\S+)/;
                    const m = anglePattern.exec(lineText);
                    if (m) {
                         
                        const startCol = m.index + m[1]!.length;
                         
                        edit.replace(doc.uri, new vscode.Range(i, startCol, i, startCol + m[2]!.length), angleStr);
                        foundAngle = true;
                        anyFound = true;
                    }
                }

                if ((distStr === null || foundDist) && (angleStr === null || foundAngle)) break;
                if (lineText.trim() === '}' && i > update.line - 1) break;
            }
        }

        if (anyFound) {
            this._skipNextReload = true;
            await vscode.workspace.applyEdit(edit);
        }
        await this._loadAndRender(doc);
        if (anyFound) {
            await doc.save();
        }
    }

    /**
     * Handle deleting a planet/body from the system.
     */
    private async _handleDeletePlanet(msg: { line: number }) {
        if (!this._document) return;
        const doc = this._document;

        this._saveSnapshot(doc);
        this._lastSnapshotTime = Date.now();

        const startLineIdx = msg.line - 1;
        const lineText = doc.lineAt(startLineIdx).text;

        let endLineIdx = startLineIdx;

        // Check if it's an inline definition (has both { and } on the same line)
        if (lineText.includes('{') && lineText.includes('}')) {
            endLineIdx = startLineIdx;
        } else if (lineText.includes('{')) {
            // Multi-line block: find the matching closing brace
            let depth = 0;
            for (let i = startLineIdx; i < doc.lineCount; i++) {
                const lt = doc.lineAt(i).text;
                for (const ch of lt) {
                    if (ch === '{') depth++;
                    if (ch === '}') depth--;
                }
                if (depth <= 0) {
                    endLineIdx = i;
                    break;
                }
            }
        }

        // Delete from start of startLine to start of endLine+1 (removes entire lines)
        const deleteEnd = endLineIdx + 1 < doc.lineCount
            ? new vscode.Position(endLineIdx + 1, 0)
            : doc.lineAt(endLineIdx).range.end;
        const edit = new vscode.WorkspaceEdit();
        edit.delete(doc.uri, new vscode.Range(new vscode.Position(startLineIdx, 0), deleteEnd));
        this._skipNextReload = true;
        await vscode.workspace.applyEdit(edit);
        await this._loadAndRender(doc);
        await doc.save();
    }

    /**
     * Handle moving a planet to a new orbit, potentially reordering code blocks.
     * Stellaris orbit_distance is cumulative: each planet's resolved orbit =
     * cumulative_from_previous_bodies + own orbit_distance.
     * Inter-body change_orbit blocks also affect the cumulative chain.
     */
    private async _handleMovePlanetOrbit(msg: {
        bodyLine: number;
        bodyEndLine: number;
        targetResolvedOrbit: number;
        targetOrbitAngle: number;
        isRingWorld?: boolean;
        ringChangeOrbitLine?: number;
        ringOldOrbitRadius?: number;
        ringFirstLine?: number;
        ringLastEndLine?: number;
        ringTargetSegCount?: number;
        ringNewAngle?: number;
        ringOrigSegCount?: number;
        isLockedOrbit?: boolean;
    }) {
        const log = SolarSystemPanel._getLog();
        // Defense in depth: keep the absolute orbit within the Stellaris system radius limit
        msg.targetResolvedOrbit = Math.min(MAX_ORBIT_DISTANCE, msg.targetResolvedOrbit);
        log.appendLine(`--- movePlanetOrbit msg: bodyLine=${msg.bodyLine} endLine=${msg.bodyEndLine} targetOrbit=${msg.targetResolvedOrbit} angle=${msg.targetOrbitAngle} isRing=${msg.isRingWorld}`);

        if (!this._document) { log.appendLine('  ABORT: no document'); return; }
        const doc = this._document;

        this._saveSnapshot(doc);
        this._lastSnapshotTime = Date.now();

        // ── Ring world move: modify the change_orbit before the ring ─────────
        if (msg.isRingWorld && msg.ringChangeOrbitLine && msg.ringChangeOrbitLine > 0) {
            const content = doc.getText();
            const lines = content.split(/\r?\n/);
            const changeOrbitIdx = msg.ringChangeOrbitLine - 1;
             
            const oldLine = lines[changeOrbitIdx]!;
            log.appendLine(`  RING: changeOrbitLine=${msg.ringChangeOrbitLine} oldLine="${oldLine}"`);

            // Compute the delta
            const systems = parseSolarSystemFile(content);
            let ringGroup: any = null;
            const searchRingGroup = (bodies: CelestialBody[]) => {
                for (const b of bodies) {
                    if (b.ringGroup && b.line === msg.bodyLine) {
                        ringGroup = b.ringGroup;
                        return;
                    }
                    searchRingGroup(b.moons);
                    if (ringGroup) return;
                    searchRingGroup(b.subPlanets);
                    if (ringGroup) return;
                }
            };
            for (const s of systems) {
                searchRingGroup(s.bodies);
                if (ringGroup) break;
            }
            const oldRadius = ringGroup?.orbitRadius ?? msg.ringOldOrbitRadius ?? 0;
            const delta = msg.targetResolvedOrbit - oldRadius;

            // Parse old change_orbit value and compute new
            const match = oldLine.match(/change_orbit\s*=\s*(-?\d+)/);
            if (match) {
                 
                const oldValue = parseInt(match[1]!);
                const newValue = oldValue + Math.round(delta);
                const newLine = oldLine.replace(/change_orbit\s*=\s*-?\d+/, `change_orbit = ${newValue}`);
                lines[changeOrbitIdx] = newLine;
                log.appendLine(`  RING: oldValue=${oldValue} delta=${Math.round(delta)} newValue=${newValue}`);

                // ── Ring expansion: update orbit_angles and add new segments ──
                const origSegCount = msg.ringOrigSegCount ?? ringGroup?.segments?.length ?? 0;
                const targetSegCount = msg.ringTargetSegCount ?? origSegCount;
                const newAngle = msg.ringNewAngle ?? (origSegCount > 0 ? 360 / origSegCount : 30);

                log.appendLine(`  RING EXPAND: origSegs=${origSegCount} targetSegs=${targetSegCount} newAngle=${newAngle}`);

                if (targetSegCount > origSegCount && ringGroup?.segments) {
                    // 1. Update all existing segments' orbit_angle
                    //    Must search all lines within each segment's block (multi-line planets)
                    for (const seg of ringGroup.segments) {
                        for (let li = seg.line - 1; li < seg.endLine && li < lines.length; li++) {
                             
                            if (/orbit_angle\s*=/.test(lines[li]!)) {
                                 
                                lines[li] = lines[li]!.replace(
                                    /orbit_angle\s*=\s*\S+/,
                                    `orbit_angle = ${newAngle}`,
                                );
                                break;
                            }
                        }
                    }

                    // 2. Determine indentation from last segment
                    const lastSeg = ringGroup.segments[ringGroup.segments.length - 1];
                    const lastSegLine = lines[lastSeg.endLine - 1] || '';
                    const indent = lastSegLine.match(/^(\s*)/)?.[1] ?? '\t';

                    // 3. Build new segment lines (cycle: seam, tech, habitable)
                    const newSegsToAdd = targetSegCount - origSegCount;
                    const newSegLines: string[] = [];
                    const expandPattern = ['pc_ringworld_seam', 'pc_ringworld_tech', 'pc_ringworld_habitable'];
                    // Determine keyword: if ring is nested inside a planet (moon syntax)
                    const ringLine = lines[ringGroup.segments[0].line - 1] || '';
                    const useMoon = /^\s*moon\s*=/.test(ringLine);
                    const keyword = useMoon ? 'moon' : 'planet';
                    for (let i = 0; i < newSegsToAdd; i++) {
                        const cls = expandPattern[i % expandPattern.length];
                        newSegLines.push(`${indent}${keyword} = { class = ${cls} orbit_angle = ${newAngle} orbit_distance = 0 }`);
                    }

                    // 4. Insert after the last existing ring segment
                    const insertAt = lastSeg.endLine; // 1-indexed endLine → insert at this 0-indexed position
                    lines.splice(insertAt, 0, ...newSegLines);

                    log.appendLine(`  RING EXPAND: added ${newSegsToAdd} seam segments after line ${lastSeg.endLine}`);
                } else if (targetSegCount < origSegCount && ringGroup?.segments) {
                    // SHRINK: remove excess segments from the end and update orbit_angles
                    const segsToRemove = origSegCount - targetSegCount;
                    log.appendLine(`  RING SHRINK: removing ${segsToRemove} segments from end`);

                    // 1. Update all remaining segments' orbit_angle
                    for (let si = 0; si < targetSegCount; si++) {
                        const seg = ringGroup.segments[si];
                        for (let li = seg.line - 1; li < seg.endLine && li < lines.length; li++) {
                             
                            if (/orbit_angle\s*=/.test(lines[li]!)) {
                                 
                                lines[li] = lines[li]!.replace(
                                    /orbit_angle\s*=\s*\S+/,
                                    `orbit_angle = ${newAngle}`,
                                );
                                break;
                            }
                        }
                    }

                    // 2. Remove segments from end (reverse order to preserve line numbers)
                    for (let si = origSegCount - 1; si >= targetSegCount; si--) {
                        const seg = ringGroup.segments[si];
                        const startIdx = seg.line - 1;
                        const endIdx = seg.endLine - 1;
                        lines.splice(startIdx, endIdx - startIdx + 1);
                        log.appendLine(`  RING SHRINK: removed segment at lines ${seg.line}-${seg.endLine}`);
                    }
                }

                const newContent = lines.join('\n');
                const fullRange = new vscode.Range(
                    new vscode.Position(0, 0),
                    doc.lineAt(doc.lineCount - 1).range.end,
                );
                const edit = new vscode.WorkspaceEdit();
                edit.replace(doc.uri, fullRange, newContent);
                this._skipNextReload = true;
                await vscode.workspace.applyEdit(edit);
                await this._loadAndRender(doc);
                await doc.save();
            } else {
                log.appendLine(`  RING: could not parse change_orbit line`);
            }
            return;
        }

        const content = doc.getText();
        const systems = parseSolarSystemFile(content);
        log.appendLine(`  parsed ${systems.length} systems`);

        // Find the system and body (search recursively through all nesting levels)
        let system: SolarSystem | undefined;
        let movedBody: CelestialBody | undefined;
        let isMoon = false;
        let siblingBodies: CelestialBody[] | undefined;
        let siblingIndex = -1;
        const searchBody = (bodies: CelestialBody[], asMoon: boolean) => {
            for (let index = 0; index < bodies.length; index++) {
                const b = bodies[index]!;
                if (b.line === msg.bodyLine) {
                    movedBody = b;
                    isMoon = asMoon;
                    siblingBodies = bodies;
                    siblingIndex = index;
                    return;
                }
                searchBody(b.moons, true);
                if (movedBody) return;
                searchBody(b.subPlanets, asMoon);
                if (movedBody) return;
            }
        };
        for (const s of systems) {
            searchBody(s.bodies, false);
            if (movedBody) { system = s; break; }
        }

        if (!system || !movedBody) {
            log.appendLine(`  FALLBACK: system=${!!system} movedBody=${!!movedBody} isMoon=${isMoon}`);
            // Log all body lines for debugging
            for (const s of systems) {
                log.appendLine(`  system "${s.key}" bodies: ${s.bodies.map(b => `L${b.line}(${b.bodyType})`).join(', ')}`);
                for (const b of s.bodies) {
                    if (b.moons.length) log.appendLine(`    moons of L${b.line}: ${b.moons.map(m => `L${m.line}`).join(', ')}`);
                }
            }
            await this._handleUpdateOrbits([{
                line: msg.bodyLine,
                orbitDistance: Math.round(msg.targetResolvedOrbit),
                orbitAngle: Math.round(msg.targetOrbitAngle),
            }]);
            return;
        }

        const previousSiblingAngle = siblingIndex > 0
            ? siblingBodies?.[siblingIndex - 1]?.resolvedOrbitAngle ?? 0
            : 0;
        const targetRelativeAngle = toRelativeOrbitAngle(msg.targetOrbitAngle, previousSiblingAngle);
        const angleUpdates: Array<{ line: number; orbitDistance?: number; orbitAngle?: number }> = [{
            line: msg.bodyLine,
            orbitAngle: Math.round(targetRelativeAngle),
        }];
        const nextSibling = siblingBodies?.[siblingIndex + 1];
        if (nextSibling?.orbitAngle.type === 'fixed') {
            angleUpdates.push({
                line: nextSibling.line,
                orbitAngle: Math.round(toRelativeOrbitAngle(nextSibling.resolvedOrbitAngle, msg.targetOrbitAngle)),
            });
        }

        // orbit_distance=0 bodies stay on their current orbit; only their relative
        // angle (and the following sibling's compensating delta) is written.
        if (msg.isLockedOrbit) {
            log.appendLine(`  LOCKED ORBIT: targetResolvedAngle=${msg.targetOrbitAngle} relativeAngle=${targetRelativeAngle}`);
            await this._handleUpdateOrbits(angleUpdates);
            return;
        }

        // For moons: compute correct cumulative and update in-place
        if (isMoon) {
            const rawDist = resolveValue(movedBody.orbitDistance);
            const cumAtPos = movedBody.resolvedOrbitRadius - rawDist;
            const newDist = Math.max(0, Math.round(msg.targetResolvedOrbit - cumAtPos));
            log.appendLine(`  MOON: rawDist=${rawDist} cum=${cumAtPos} newDist=${newDist}`);
            angleUpdates[0]!.orbitDistance = newDist;
            await this._handleUpdateOrbits(angleUpdates);
            return;
        }

        // For planets: compute cumulative correctly
        const planets = system.bodies.filter(b => b.bodyType !== 'star');
        const currentIdx = planets.indexOf(movedBody);
        if (currentIdx < 0) { log.appendLine(`  ABORT: currentIdx < 0`); return; }

        // True cumulative at this body's position = resolvedOrbit - rawOrbitDistance
        const rawDist = resolveValue(movedBody.orbitDistance);
        const cumAtCurrentPos = movedBody.resolvedOrbitRadius - rawDist;
        const inPlaceNewDist = Math.round(msg.targetResolvedOrbit - cumAtCurrentPos); // Allow negative

        log.appendLine(`  PLANET: idx=${currentIdx} resolved=${movedBody.resolvedOrbitRadius} rawDist=${rawDist} cum=${cumAtCurrentPos}`);
        log.appendLine(`  inPlaceNewDist=${inPlaceNewDist} target=${msg.targetResolvedOrbit}`);

        const updates = angleUpdates;
        updates[0]!.orbitDistance = inPlaceNewDist;

        // To prevent subsequent planets from shifting their absolute orbits,
        // we adjust the immediate next sibling planet's orbit_distance in the opposite direction.
        let nextBody: CelestialBody | null = null;
        for (let ni = currentIdx + 1; ni < planets.length; ni++) {
            const candidate = planets[ni]!;
            const candDist = candidate.orbitDistance.type === 'fixed' ? candidate.orbitDistance.value : -1;
            if (candDist !== 0) {
                nextBody = candidate;
                break;
            }
        }

        if (nextBody && nextBody.orbitDistance.type === 'fixed') {
            // Target absolute for next body: nextBody.resolvedOrbitRadius
            // Its new cumulative starting point: msg.targetResolvedOrbit
            const nextNewDist = Math.round(nextBody.resolvedOrbitRadius - msg.targetResolvedOrbit);
            log.appendLine(`  ADJUST NEXT: line=${nextBody.line} oldDist=${nextBody.orbitDistance.value} newDist=${nextNewDist}`);
            updates.push({
                line: nextBody.line,
                orbitDistance: nextNewDist,
            });
        }

        // Simple in-place update without reordering code blocks, preserving script formatting
        // and relative cumulative chaining for subsequent planets.
        await this._handleUpdateOrbits(updates);
    }

    private async _handleVscodeUndo() {
        if (!this._document) return;
        const snapshot = this._contentSnapshots.pop();
        if (!snapshot) return;
        const doc = this._document;
        this._redoSnapshots.push(doc.getText());
        if (this._redoSnapshots.length > SolarSystemPanel.MAX_SNAPSHOTS) {
            this._redoSnapshots.shift();
        }
        const edit = new vscode.WorkspaceEdit();
        const fullRange = new vscode.Range(
            new vscode.Position(0, 0),
            doc.lineAt(doc.lineCount - 1).range.end,
        );
        edit.replace(doc.uri, fullRange, snapshot);
        this._skipNextReload = true;
        await vscode.workspace.applyEdit(edit);
        await this._loadAndRender(doc);
        await doc.save();
    }

    private async _handleVscodeRedo() {
        if (!this._document) return;
        const snapshot = this._redoSnapshots.pop();
        if (!snapshot) return;
        const doc = this._document;
        this._contentSnapshots.push(doc.getText());
        if (this._contentSnapshots.length > SolarSystemPanel.MAX_SNAPSHOTS) {
            this._contentSnapshots.shift();
        }
        const edit = new vscode.WorkspaceEdit();
        const fullRange = new vscode.Range(
            new vscode.Position(0, 0),
            doc.lineAt(doc.lineCount - 1).range.end,
        );
        edit.replace(doc.uri, fullRange, snapshot);
        this._skipNextReload = true;
        await vscode.workspace.applyEdit(edit);
        await this._loadAndRender(doc);
        await doc.save();
    }

    // ── HTML ────────────────────────────────────────────────────────────────

    private _getHtml(): string {
        const styleUri = this._panel.webview.asWebviewUri(
            vscode.Uri.file(path.join(this._webviewRootPath, 'solarSystemPreview.css'))
        );
        const scriptUri = this._panel.webview.asWebviewUri(
            vscode.Uri.file(path.join(this._webviewRootPath, 'solarSystemPreview.js'))
        );
        const nonce = getNonce();
        const lang = vscode.env.language.toLowerCase().startsWith('zh') ? 'zh-CN' : 'en';
        const title = panelText('Solar System Preview', '星系预览');

        return `<!DOCTYPE html>
<html lang="${lang}">
<head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${this._panel.webview.cspSource} data: https: blob:; script-src 'nonce-${nonce}'; style-src ${this._panel.webview.cspSource} 'unsafe-inline'; connect-src ${this._panel.webview.cspSource}; worker-src blob:;" />
    <link href="${styleUri}" rel="stylesheet" />
    <title>${title}</title>
</head>
<body>
    <header id="app-header">
        <div class="app-identity">
            <span class="app-kicker">${panelText('SOLAR SYSTEM', '星系可视化')}</span>
            <span id="title">${title}</span>
        </div>
        <label class="system-picker" for="system-select">
            <span>${panelText('System', '星系')}</span>
            <select id="system-select" title="${panelText('Select system', '选择星系')}"></select>
        </label>
        <div id="mode-switch" class="segmented-control" role="group" aria-label="${panelText('Workspace mode', '工作模式')}">
            <button id="btn-view-3d" class="active" type="button" aria-pressed="true" title="${panelText('In-game 3D preview', '游戏内 3D 预览')}"><span>3D</span></button>
            <button id="btn-preview" type="button" aria-pressed="false"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"></path><circle cx="12" cy="12" r="3"></circle></svg><span>${panelText('2D', '2D')}</span></button>
            <button id="btn-edit" type="button" aria-pressed="false" title="${panelText('Edit mode (E)', '编辑模式 (E)')}"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"></path><path d="m15 5 4 4"></path></svg><span>${panelText('Edit', '编辑')}</span></button>
        </div>
        <div id="document-actions" role="toolbar" aria-label="${panelText('Document actions', '文档操作')}">
            <button id="btn-add-body" class="button-primary edit-only" type="button" disabled><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"></path></svg><span>${panelText('Add body', '添加天体')}</span></button>
            <button id="btn-delete-body" class="icon-button edit-only danger-button" type="button" disabled title="${panelText('Delete selected body (Delete)', '删除所选天体 (Delete)')}" aria-label="${panelText('Delete selected body', '删除所选天体')}"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M3 6h18M8 6V4h8v2M19 6l-1 15H6L5 6M10 11v6M14 11v6"></path></svg></button>
            <span class="action-divider edit-only" aria-hidden="true"></span>
            <button id="btn-undo" class="icon-button edit-only" type="button" title="${panelText('Undo (Ctrl+Z)', '撤销 (Ctrl+Z)')}" aria-label="${panelText('Undo', '撤销')}"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M9 7 4 12l5 5"></path><path d="M20 18a8 8 0 0 0-8-8H4"></path></svg></button>
            <button id="btn-redo" class="icon-button edit-only" type="button" title="${panelText('Redo (Ctrl+Shift+Z)', '重做 (Ctrl+Shift+Z)')}" aria-label="${panelText('Redo', '重做')}"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="m15 7 5 5-5 5"></path><path d="M4 18a8 8 0 0 1 8-8h8"></path></svg></button>
            <button id="btn-save" class="button-secondary edit-only" type="button" title="${panelText('Save current file (Ctrl+S)', '保存当前文件 (Ctrl+S)')}"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M5 3h12l4 4v14H3V3h2Z"></path><path d="M7 3v6h10V3M7 21v-8h10v8"></path></svg><span>${panelText('Save', '保存')}</span></button>
            <span id="edit-status" class="status-pill" data-state="saved" role="status" aria-live="polite">${panelText('Saved', '已保存')}</span>
            <button id="btn-toggle-inspector" class="icon-button" type="button" aria-pressed="true" title="${panelText('Toggle inspector', '切换检视器')}" aria-label="${panelText('Toggle inspector', '切换检视器')}"><svg aria-hidden="true" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="1"></rect><path d="M15 4v16"></path></svg></button>
        </div>
    </header>
    <div id="main-layout">
        <section id="viewport" tabindex="0" aria-label="${panelText('Interactive solar system canvas', '交互式星系画布')}">
            <canvas id="solar-canvas" role="img" aria-label="${panelText('Solar system orbital visualization', '星系轨道可视化')}"></canvas>
            <div id="solar-3d-host" aria-label="${panelText('3D solar system viewport', '3D 星系视口')}"></div>
            <div id="solar-3d-labels" aria-hidden="true"></div>
            <div id="solar-3d-status" class="floating-card hidden" role="status" aria-live="polite"></div>
            <div id="view-toolbar" class="floating-card" role="toolbar" aria-label="${panelText('View controls', '视图控制')}">
                <div class="toolbar-group zoom-group">
                    <button id="btn-zoom-out" class="icon-button" type="button" title="${panelText('Zoom out', '缩小')}" aria-label="${panelText('Zoom out', '缩小')}"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M5 12h14"></path></svg></button>
                    <span id="zoom-level">100%</span>
                    <button id="btn-zoom-in" class="icon-button" type="button" title="${panelText('Zoom in', '放大')}" aria-label="${panelText('Zoom in', '放大')}"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"></path></svg></button>
                </div>
                <span class="toolbar-divider" aria-hidden="true"></span>
                <button id="btn-fit" class="text-button" type="button" title="${panelText('Fit celestial bodies', '适应天体范围')}">${panelText('Fit bodies', '适应天体')}</button>
                <button id="btn-fit-all" class="text-button" type="button" title="${panelText('Fit bodies and asteroid belts', '适应天体和小行星带')}">${panelText('Full view', '完整视图')}</button>
                <button id="btn-focus" class="text-button" type="button" disabled title="${panelText('Center selected body', '居中所选天体')}">${panelText('Focus', '聚焦')}</button>
                <button id="btn-reset" class="icon-button" type="button" title="${panelText('Reset view', '重置视角')}" aria-label="${panelText('Reset view', '重置视角')}"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M20 11a8 8 0 1 0-2.34 5.66"></path><path d="M20 4v7h-7"></path></svg></button>
                <span class="toolbar-divider" aria-hidden="true"></span>
                <button id="btn-labels" class="toggle-button active" type="button" aria-pressed="true" title="${panelText('Toggle labels (L)', '切换标签 (L)')}">${panelText('Labels', '标签')}</button>
                <button id="btn-orbits" class="toggle-button active" type="button" aria-pressed="true" title="${panelText('Toggle orbit lines (O)', '切换轨道线 (O)')}">${panelText('Orbits', '轨道')}</button>
                <button id="btn-megas" class="toggle-button active" type="button" aria-pressed="true" title="${panelText('Toggle megastructures', '切换巨型结构')}">${panelText('Megastructures', '巨构')}</button>
                <button id="btn-ambients" class="toggle-button active" type="button" aria-pressed="true" title="${panelText('Toggle ambient objects', '切换环境物体')}">${panelText('Ambients', '环境物体')}</button>
                <button id="btn-boundaries" class="toggle-button active" type="button" aria-pressed="true" title="${panelText('Toggle system boundary rings', '切换边界圈')}">${panelText('Bounds', '边界')}</button>
                <button id="btn-scale-mode" class="toggle-button active" type="button" aria-pressed="true" title="${panelText('Toggle readable / true scale', '切换可读比例 / 真实比例')}">${panelText('Readable scale', '可读比例')}</button>
                <button id="btn-mega-stage" class="toggle-button" type="button" aria-pressed="false" title="${panelText('Toggle megastructure completed / construction stage', '切换巨构完成 / 建造阶段')}">${panelText('Construction', '建造阶段')}</button>
                <button id="btn-star-light" class="toggle-button active" type="button" aria-pressed="true" title="${panelText('Toggle central star point light', '切换恒星中心光源')}">${panelText('Star light', '恒星光源')}</button>
                <span id="env-ui-slot"></span>
            </div>
            <div id="interaction-hint" class="floating-card" role="note">
                <span>${panelText('Drag empty space to rotate', '拖动空白处旋转')}</span>
                <span>${panelText('Alt/middle drag to pan', 'Alt/中键拖动平移')}</span>
                <span>${panelText('Wheel to zoom', '滚轮缩放')}</span>
                <span class="edit-hint edit-only">${panelText('Drag a body to edit its orbit', '拖动天体编辑轨道')}</span>
            </div>
            <div id="viewport-metrics" class="floating-card" aria-label="${panelText('View metrics', '视图参数')}"><span>${panelText('Tilt', '倾角')} <strong id="tilt-level">55°</strong></span></div>
        </section>
        <aside id="side-panel" aria-label="${panelText('Solar system inspector', '星系检视器')}">
            <div id="inspector-resizer" role="separator" aria-orientation="vertical" aria-label="${panelText('Resize inspector', '调整检视器宽度')}" tabindex="0"></div>
            <div id="inspector-header">
                <div><span class="app-kicker">${panelText('INSPECTOR', '检视器')}</span><strong id="selection-title">${panelText('System overview', '星系概览')}</strong></div>
                <button id="btn-close-inspector" class="icon-button" type="button" title="${panelText('Close inspector', '关闭检视器')}" aria-label="${panelText('Close inspector', '关闭检视器')}"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"></path></svg></button>
            </div>
            <div id="side-panel-tabs" role="tablist" aria-label="${panelText('Inspector sections', '检视器分区')}">
                <button id="tab-info" class="tab active" type="button" role="tab" aria-selected="true" aria-controls="info-panel">${panelText('Overview', '概览')}</button>
                <button id="tab-properties" class="tab" type="button" role="tab" aria-selected="false" aria-controls="properties-panel">${panelText('Properties', '属性')}</button>
            </div>
            <div id="info-panel" role="tabpanel" aria-labelledby="tab-info">
                <div id="system-info">${panelText('Select a system to view details', '选择一个星系查看详情')}</div>
            </div>
            <div id="properties-panel" class="hidden" role="tabpanel" aria-labelledby="tab-properties">
                <div id="props-content">${panelText('Select a body to edit properties', '选择一个天体以编辑属性')}</div>
            </div>
        </aside>
    </div>
    <div id="tooltip" class="hidden"></div>
    <div id="context-menu" class="hidden" role="menu" aria-label="${panelText('Add celestial body', '添加天体')}">
        <div id="ctx-planets">
            <div class="ctx-title">${panelText('Add body', '添加天体')}</div>
            <div class="ctx-content"></div>
        </div>
        <div class="ctx-separator" id="ctx-ring-sep"></div>
        <div id="ctx-ringworld"><button data-action="add-ringworld"><svg width="10" height="10"><circle cx="5" cy="5" r="4" fill="none" stroke="currentColor" stroke-width="2"/></svg> ${panelText('Ringworld', '环形世界')}</button></div>
        <div class="ctx-separator" id="ctx-moon-sep" hidden></div>
        <div id="ctx-moons" hidden>
            <div class="ctx-title" id="ctx-moon-title">${panelText('Add moon', '添加卫星')}</div>
            <div class="ctx-content"></div>
        </div>
        <div class="ctx-separator" id="ctx-sibling-sep" hidden></div>
        <div id="ctx-sibling" hidden>
            <div class="ctx-title" id="ctx-sibling-title">${panelText('Create on same orbit', '在同轨道创建')}</div>
            <div class="ctx-content"></div>
        </div>
    </div>
    <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
    }
}
