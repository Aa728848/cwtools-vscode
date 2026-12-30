/**
 * Solar System Preview Webview - renders Stellaris solar systems with 3D orbital view.
 * Uses HTML5 Canvas for high-performance rendering with perspective projection.
 */

const vscode = acquireVsCodeApi();
import { svgIcon } from './svgIcons';
import { escapeHtml } from './webviewDom';
import { SolarSystem3DView, type Solar3DSelection } from './solarSystem3D';
import { resolvePreviewPlanetSize } from './solarSystemScale';
import { EnvironmentUi, type EnvironmentUiState } from './environmentUi';
import type { EnvironmentsMessage } from './environmentTypes';
import type {
    SolarEntityAssetPayload,
    SolarSystemAssetsMessage,
    SolarSystemObjectDefsPayload,
} from '../shared/solarSystemSceneProtocol';
const locale = (document.documentElement.lang || navigator.language || '').toLowerCase().startsWith('zh') ? 'zh-cn' : 'en';
const isZh = locale === 'zh-cn';
function tr(en: string, zh: string): string {
    return isZh ? zh : en;
}

type WorkspaceMode = '3d' | 'preview' | 'edit';

interface PersistedViewState {
    workspaceMode?: WorkspaceMode;
    showLabels?: boolean;
    showOrbits?: boolean;
    showMegastructures?: boolean;
    showAmbients?: boolean;
    showBoundaries?: boolean;
    scaleMode?: 'readable' | 'true';
    scaleModeVersion?: number;
    inspectorCollapsed?: boolean;
    inspectorWidth?: number;
}

const persistedViewState = (vscode.getState() as PersistedViewState | undefined) ?? {};

// ─── Types (mirrors parser output) ──────────────────────────────────────────

interface ValueOrRange {
    type: 'fixed' | 'range' | 'random';
    value?: number;
    min?: number;
    max?: number;
}

interface AsteroidBelt {
    beltType: string;
    radius: number;
    line: number;
    fromEffect?: boolean;
}

interface SystemMegastructure {
    type: string;
    name?: string;
    planetRef?: string;
    coordsFromRef?: string;
    graphicalCulture?: string;
    orbitDistance: ValueOrRange;
    orbitAngle: ValueOrRange;
    randomPos: boolean;
    line: number;
    endLine: number;
    resolvedX: number;
    resolvedY: number;
    resolvedAngleDeg: number;
    positionSource: string;
}

interface SystemAmbientObject {
    type: string;
    locationRef?: string;
    entityOffset?: ValueOrRange;
    entityOffsetAngle?: ValueOrRange;
    entityOffsetHeight?: ValueOrRange;
    scale?: number;
    scriptedScale?: string;
    repeatCount: number;
    line: number;
    endLine: number;
    resolvedX: number;
    resolvedY: number;
    resolvedZ: number;
    resolvedAngleDeg: number;
    instances: Array<{ x: number; y: number; z: number; angleDeg: number }>;
    positionSource: string;
}

interface RingSegment {
    line: number;
    endLine: number;
    planetClass: string;
    name?: string;
    entity?: string;
    startAngle: number;
    endAngle: number;
    color: string;
}

interface RingGroup {
    orbitRadius: number;
    segments: RingSegment[];
    totalAngle: number;
    firstLine: number;
    lastEndLine: number;
    changeOrbitLine: number;
    changeOrbitValue: number;
}

interface CelestialBody {
    bodyType: 'star' | 'planet' | 'moon';
    name?: string;
    planetClass: string;
    entity?: string;
    orbitDistance: ValueOrRange;
    orbitAngle: ValueOrRange;
    size: ValueOrRange;
    count: ValueOrRange;
    hasRing: boolean;
    homePlanet: boolean;
    startingPlanet: boolean;
    moons: CelestialBody[];
    subPlanets: CelestialBody[];
    flags: string[];
    savedEventTargets?: string[];
    line: number;
    endLine: number;
    changeOrbit: number;
    moonChangeOrbitOffsets: number[];
    resolvedOrbitRadius: number;
    resolvedOrbitAngle: number;
    resolvedSize: number;
    sizeUsesClassDefault?: boolean;
    resolvedCount: number;
    extraInstances?: Array<{ orbitRadius: number; orbitAngle: number }>;
    isRingSegment?: boolean;
    ringGroup?: RingGroup;
    ringSegmentHidden?: boolean;
    ringGroupAnchorLine?: number;
}

interface SolarSystem {
    key: string;
    displayName?: string;
    starClass: string;
    entity?: string;
    flags: string[];
    usage?: string;
    maxInstances?: number;
    spawnOdds?: number;
    preventAnomalies?: boolean;
    innerRadius: number;
    outerRadius: number;
    warningRadius: number;
    asteroidBelts: AsteroidBelt[];
    bodies: CelestialBody[];
    megastructures: SystemMegastructure[];
    ambientObjects: SystemAmbientObject[];
    line: number;
    endLine: number;
}

// ─── Star & Planet Colors ───────────────────────────────────────────────────

const STAR_COLORS: Record<string, { fill: string; glow: string; name: string }> = {
    'sc_a':            { fill: '#C8D8FF', glow: 'rgba(200,216,255,0.4)', name: 'A-class star' },
    'sc_b':            { fill: '#AAC8FF', glow: 'rgba(170,200,255,0.4)', name: 'B-class star' },
    'sc_f':            { fill: '#F8F0D0', glow: 'rgba(248,240,208,0.35)', name: 'F-class star' },
    'sc_g':            { fill: '#FFD800', glow: 'rgba(255,216,0,0.4)', name: 'G-class star' },
    'sc_k':            { fill: '#FF9030', glow: 'rgba(255,144,48,0.35)', name: 'K-class star' },
    'sc_m':            { fill: '#FF4040', glow: 'rgba(255,64,64,0.3)', name: 'M-class dwarf' },
    'sc_m_giant':      { fill: '#CC2020', glow: 'rgba(204,32,32,0.35)', name: 'M-class giant' },
    'sc_t':            { fill: '#8B4513', glow: 'rgba(139,69,19,0.3)', name: 'T-class brown dwarf' },
    'sc_black_hole':   { fill: '#200030', glow: 'rgba(100,0,200,0.3)', name: 'Black hole' },
    'sc_neutron_star': { fill: '#00FFFF', glow: 'rgba(0,255,255,0.4)', name: 'Neutron star' },
    'sc_pulsar':       { fill: '#FF00FF', glow: 'rgba(255,0,255,0.3)', name: 'Pulsar' },
    'sc_binary_1':     { fill: '#FFD800', glow: 'rgba(255,216,0,0.3)', name: 'Binary system' },
    'sc_binary_2':     { fill: '#FF9030', glow: 'rgba(255,144,48,0.3)', name: 'Binary system' },
    'sc_trinary_1':    { fill: '#FFD800', glow: 'rgba(255,216,0,0.3)', name: 'Trinary system' },
};

const PLANET_COLORS: Record<string, { fill: string; name: string }> = {
    // Stars as planets
    'pc_a_star':       { fill: '#C8D8FF', name: 'A-class star' },
    'pc_b_star':       { fill: '#AAC8FF', name: 'B-class star' },
    'pc_f_star':       { fill: '#F8F0D0', name: 'F-class star' },
    'pc_g_star':       { fill: '#FFD800', name: 'G-class star' },
    'pc_k_star':       { fill: '#FF9030', name: 'K-class star' },
    'pc_m_star':       { fill: '#FF4040', name: 'M-class star' },
    'pc_m_giant_star': { fill: '#CC2020', name: 'M-class giant' },
    'pc_t_star':       { fill: '#8B4513', name: 'T-class star' },
    'pc_black_hole':   { fill: '#200030', name: 'Black hole' },
    'pc_neutron_star': { fill: '#00FFFF', name: 'Neutron star' },
    'pc_pulsar':       { fill: '#FF00FF', name: 'Pulsar' },
    'star':            { fill: '#FFD800', name: 'Star' },
    // Habitable
    'ideal_planet_class': { fill: '#40C060', name: 'Ideal planet' },
    'pc_continental':  { fill: '#3DA55D', name: 'Continental world' },
    'pc_ocean':        { fill: '#2090C0', name: 'Ocean world' },
    'pc_tropical':     { fill: '#30B040', name: 'Tropical world' },
    'pc_arid':         { fill: '#C0A040', name: 'Arid world' },
    'pc_desert':       { fill: '#D0B060', name: 'Desert world' },
    'pc_savannah':     { fill: '#B0A030', name: 'Savanna world' },
    'pc_alpine':       { fill: '#90B0C0', name: 'Alpine world' },
    'pc_arctic':       { fill: '#A0D0E0', name: 'Arctic world' },
    'pc_tundra':       { fill: '#80A0B0', name: 'Tundra world' },
    'pc_gaia':         { fill: '#50E080', name: 'Gaia world' },
    'pc_relic':        { fill: '#C0A060', name: 'Relic world' },
    'pc_nuked':        { fill: '#808040', name: 'Tomb world' },
    'pc_hive':         { fill: '#608030', name: 'Hive world' },
    'pc_machine':      { fill: '#6090B0', name: 'Machine world' },
    // Uninhabitable
    'pc_gas_giant':    { fill: '#C09060', name: 'Gas giant' },
    'pc_molten':       { fill: '#E04020', name: 'Molten world' },
    'pc_barren':       { fill: '#808080', name: 'Barren world' },
    'pc_barren_cold':  { fill: '#6080A0', name: 'Cold barren world' },
    'pc_frozen':       { fill: '#A0C0D0', name: 'Frozen world' },
    'pc_toxic':        { fill: '#80C040', name: 'Toxic world' },
    'pc_asteroid':     { fill: '#706050', name: 'Asteroid' },
    'pc_ice_asteroid': { fill: '#90B0C0', name: 'Ice asteroid' },
    // Ringworld
    'pc_ringworld_habitable':    { fill: '#E0C060', name: 'Ring World (habitable)' },
    'pc_ringworld_tech':         { fill: '#A0A0A0', name: 'Ring World (technology)' },
    'pc_ringworld_tech_damaged': { fill: '#808060', name: 'Damaged Ring World (technology)' },
    'pc_ringworld_seam':         { fill: '#909090', name: 'Ring World seam' },
    'pc_ringworld_seam_damaged': { fill: '#707060', name: 'Damaged Ring World seam' },
    // Random
    'random_non_colonizable':    { fill: '#707070', name: 'Random non-colonizable' },
    'rl_unhabitable_planets':    { fill: '#606060', name: 'Uninhabitable planets' },
    'rl_standard_stars':         { fill: '#FFD800', name: 'Standard stars' },
};

function getStarColor(starClass: string): { fill: string; glow: string; name: string } {
    const hardcoded = STAR_COLORS[starClass];
    if (hardcoded) return hardcoded;
    const dynamic = dynamicClasses.find(c => c.name === starClass);
    if (dynamic) {
        return { fill: dynamic.color || '#FFD800', glow: 'rgba(255,255,255,0.3)', name: dynamic.name };
    }
    return { fill: '#FFD800', glow: 'rgba(255,216,0,0.3)', name: starClass };
}

function getPlanetColor(planetClass: string): { fill: string; name: string } {
    const hardcoded = PLANET_COLORS[planetClass];
    if (hardcoded) return hardcoded;
    const dynamic = dynamicClasses.find(c => c.name === planetClass);
    if (dynamic) {
        return { fill: dynamic.color || '#808080', name: dynamic.name };
    }
    return { fill: '#808080', name: planetClass || tr('Unknown', '未知') };
}

function getBodyColor(body: CelestialBody, systemClass: string): string {
    if (body.bodyType === 'star') {
        const sc = getStarColor(systemClass);
        return sc.fill;
    }
    if (body.planetClass) {
        // Check if it's a star-type planet (for binary systems)
        if (body.planetClass.includes('_star') || body.planetClass === 'star') {
            return (PLANET_COLORS[body.planetClass] ?? { fill: '#FFD800' }).fill;
        }
        return getPlanetColor(body.planetClass).fill;
    }
    return '#808080';
}

// ─── Viewport State ─────────────────────────────────────────────────────────

let scale = 1.2;
let viewRotation = 0; // horizontal rotation around star (degrees)
let tiltAngle = 55; // vertical tilt (degrees)
let panX = 0, panY = 0; // pan offset (screen pixels / scale)
let isDragging = false; // left-drag to rotate view
let isPanning = false; // middle-click or alt+left to pan
let lastMX = 0, lastMY = 0;
let canvasW = 0, canvasH = 0;

// Display toggles
let showLabels = persistedViewState.showLabels ?? true;
let showOrbits = persistedViewState.showOrbits ?? true;
let showMegastructures = persistedViewState.showMegastructures ?? true;
let megastructureStage: 'completed' | 'construction' = 'completed';
let starLightEnabled = true;
let showAmbients = persistedViewState.showAmbients ?? true;
let showBoundaries = persistedViewState.showBoundaries ?? true;
let workspaceMode: WorkspaceMode = persistedViewState.workspaceMode ?? '3d';
let editMode = false;
// Version the preference once so legacy state created while readable scale was
// the implicit default is migrated to game scale; later explicit choices persist.
const SCALE_MODE_VERSION = 2;
let scaleMode: 'readable' | 'true' = persistedViewState.scaleModeVersion === SCALE_MODE_VERSION
    ? (persistedViewState.scaleMode ?? 'true')
    : 'true';
const BODY_DISPLAY_SIZE_SCALE = 0.6;
const STAR_DISPLAY_SIZE_MULTIPLIER = 1.00;
// Stellaris hard limit: no body may exist beyond this orbit distance from the system center
const MAX_ORBIT_DISTANCE = 500;

// Data
interface CelestialClass {
    name: string;
    color: string;
    isRingWorld: boolean;
    picture: string;
    icon: string;
    iconLarge?: string;
}

interface PlanetIconResource {
    uri: string;
    frame?: number;
    noOfFrames?: number;
}
let allSystems: SolarSystem[] = [];
let currentSystemIndex = 0;
let selectedBody: CelestialBody | null = null;
let selectedMega: SystemMegastructure | null = null;
let selectedAmbient: SystemAmbientObject | null = null;
let hoveredBody: CelestialBody | null = null;
let dynamicClasses: CelestialClass[] = [];
let portraits: Record<string, string[]> = {};
let planetIcons: Record<string, PlanetIconResource> = {};
let locDict: Record<string, string> = {};
let objectDefs: SolarSystemObjectDefsPayload | null = null;
let currentAssets: Record<string, SolarEntityAssetPayload> = {};
let assetRequestId = 0;
let solar3d: SolarSystem3DView | null = null;
let envUi: EnvironmentUi | null = null;
let webglUnavailable = false;

function persistViewState(): void {
    const sidePanel = document.getElementById('side-panel');
    vscode.setState({
        workspaceMode,
        showLabels,
        showOrbits,
        showMegastructures,
        showAmbients,
        showBoundaries,
        scaleMode,
        scaleModeVersion: SCALE_MODE_VERSION,
        inspectorCollapsed: document.body.classList.contains('inspector-collapsed'),
        inspectorWidth: sidePanel?.getBoundingClientRect().width,
    } satisfies PersistedViewState);
}

function getLoc(key: string | undefined, fallback: string = ''): string {
    if (!key) return fallback;
    return locDict[key] || fallback || key;
}

function orbitToRenderRadius(radius: number): number {
    return scaleMode === 'readable' ? radius * 1.25 : radius;
}

function renderRadiusToOrbit(radius: number): number {
    return scaleMode === 'readable' ? radius / 1.25 : radius;
}

/**
 * Clamp a drag orbit so the body stays within MAX_ORBIT_DISTANCE of the system center.
 * All inputs are in render units; (dx, dy) is the offset from the parent and orbitDist its length.
 * Returns the largest orbit distance (render units) along the same direction inside the limit.
 */
function clampOrbitToSystemLimit(parentX: number, parentY: number, dx: number, dy: number, orbitDist: number): number {
    if (orbitDist <= 0) return orbitDist;
    const limit = orbitToRenderRadius(MAX_ORBIT_DISTANCE);
    const ux = dx / orbitDist, uy = dy / orbitDist;
    const pd = parentX * ux + parentY * uy;
    const disc = pd * pd - (parentX * parentX + parentY * parentY - limit * limit);
    if (disc <= 0) return 0; // parent already at/outside the limit in this direction
    const maxDist = -pd + Math.sqrt(disc);
    return Math.min(orbitDist, Math.max(0, maxDist));
}

function getBodyTitle(body: CelestialBody): string {
    const fallback = body.name || body.planetClass || body.bodyType;
    return getLoc(body.name, fallback);
}

function isDirectChild(parent: CelestialBody | null, child: CelestialBody): boolean {
    if (!parent) return false;
    return parent.moons.includes(child) || parent.subPlanets.includes(child);
}

function isStellarBody(body: CelestialBody): boolean {
    return body.bodyType === 'star' || body.planetClass.includes('_star') || body.planetClass === 'star';
}

function findParentBody(bodies: CelestialBody[], child: CelestialBody): CelestialBody | null {
    for (const body of bodies) {
        if (isDirectChild(body, child)) return body;
        const nested = findParentBody(body.moons, child) || findParentBody(body.subPlanets, child);
        if (nested) return nested;
    }
    return null;
}

type DocumentState = 'applying' | 'modified' | 'saved' | 'error';

let renderQueued = false;

function scheduleRender(): void {
    if (renderQueued) return;
    renderQueued = true;
    requestAnimationFrame(() => {
        renderQueued = false;
        render();
    });
}

function setEditStatus(text: string, state: DocumentState = 'applying') {
    const el = document.getElementById('edit-status');
    if (!el) return;
    el.textContent = text;
    el.dataset.state = state;
}

function applyDocumentState(state: DocumentState, dirty = false, message?: string): void {
    const labels: Record<DocumentState, string> = {
        applying: tr('Applying...', '正在应用...'),
        modified: tr('Modified', '未保存'),
        saved: tr('Saved', '已保存'),
        error: tr('Update failed', '更新失败'),
    };
    const normalizedState: DocumentState = dirty && state === 'saved' ? 'modified' : state;
    setEditStatus(labels[normalizedState], normalizedState);
    const status = document.getElementById('edit-status');
    if (status) status.title = message || labels[normalizedState];
}

function updateCommandState(): void {
    const hasSystem = !!allSystems[currentSystemIndex];
    const canDelete = editMode && !!selectedBody && selectedBody.bodyType !== 'star';
    const addButton = document.getElementById('btn-add-body') as HTMLButtonElement | null;
    const deleteButton = document.getElementById('btn-delete-body') as HTMLButtonElement | null;
    const focusButton = document.getElementById('btn-focus') as HTMLButtonElement | null;
    if (addButton) addButton.disabled = !editMode || !hasSystem;
    if (deleteButton) deleteButton.disabled = !canDelete;
    if (focusButton) focusButton.disabled = !selectedBody;

    const selectionTitle = document.getElementById('selection-title');
    if (selectionTitle) {
        if (selectedBody) selectionTitle.textContent = getBodyTitle(selectedBody);
        else if (selectedMega) selectionTitle.textContent = getLoc(selectedMega.name || selectedMega.type, selectedMega.name || selectedMega.type);
        else if (selectedAmbient) selectionTitle.textContent = getLoc(selectedAmbient.type, selectedAmbient.type);
        else selectionTitle.textContent = tr('System overview', '星系概览');
    }
}

function setStatusBadge3D(text: string | null): void {
    const badge = document.getElementById('solar-3d-status');
    if (!badge) return;
    if (!text) {
        badge.classList.add('hidden');
        badge.textContent = '';
    } else {
        badge.textContent = text;
        badge.classList.remove('hidden');
    }
}

function ensure3DView(): SolarSystem3DView | null {
    if (webglUnavailable) return null;
    if (!solar3d) {
        const host = document.getElementById('solar-3d-host');
        const labelLayer = document.getElementById('solar-3d-labels');
        if (!host || !labelLayer) return null;
        solar3d = new SolarSystem3DView({
            host,
            labelLayer,
            onSelect: (sel: Solar3DSelection) => {
                const sys = allSystems[currentSystemIndex];
                if (!sel || !sys) {
                    selectedBody = null;
                    selectedMega = null;
                    selectedAmbient = null;
                    updateInfoPanel();
                    updatePropertiesPanel();
                    updateCommandState();
                    return;
                }
                if (sel.kind === 'body') {
                    const body = findBodyByLine(sys.bodies, sel.line);
                    if (body) selectBody(body, { center: false, openProperties: false });
                } else if (sel.kind === 'megastructure') {
                    const mega = sys.megastructures.find(m => m.line === sel.line) ?? null;
                    if (mega) selectSpecial({ kind: 'megastructure', mega });
                } else if (sel.kind === 'ambient') {
                    const amb = sys.ambientObjects.find(a => a.line === sel.line) ?? null;
                    if (amb) selectSpecial({ kind: 'ambient', amb });
                }
            },
            onDoubleClick: (sel: Solar3DSelection) => {
                if (sel) vscode.postMessage({ command: 'goToLine', line: sel.line });
            },
            onFallbackTo2D: (reason: string) => {
                webglUnavailable = true;
                setStatusBadge3D(tr(`3D unavailable (${reason}), switched to 2D`, `3D 不可用（${reason}），已切换至 2D`));
                setWorkspaceMode('preview');
            },
            onStatus: (text: string) => {
                if (workspaceMode === '3d') setStatusBadge3D(text);
            },
            getColor: (planetClass, bodyType, starClass) => {
                if (bodyType === 'star') return getStarColor(starClass).fill;
                if (planetClass && (planetClass.includes('_star') || planetClass === 'star')) {
                    return (PLANET_COLORS[planetClass] ?? { fill: '#FFD800' }).fill;
                }
                return getPlanetColor(planetClass).fill;
            },
            getLabel: (item) => getLoc(item.name || item.key, item.name || item.key),
        });
        if (!solar3d.init()) {
            solar3d = null;
            return null;
        }
        solar3d.setDisplayFlags({
            showLabels,
            showOrbits,
            showMegastructures,
            showAmbients,
            showBoundaries,
            readableScale: scaleMode === 'readable',
        });
    }
    return solar3d;
}

function requestCurrentSystemAssets(): void {
    const sys = allSystems[currentSystemIndex];
    if (!sys) return;
    assetRequestId++;
    vscode.postMessage({
        command: 'requestSystemAssets',
        systemIndex: currentSystemIndex,
        requestId: assetRequestId,
    });
}

function setWorkspaceMode(mode: WorkspaceMode): void {
    if (mode === '3d' && webglUnavailable) mode = 'preview';
    workspaceMode = mode;
    editMode = mode === 'edit';
    const is3D = mode === '3d';
    document.body.classList.toggle('is-edit-mode', editMode);
    document.body.classList.toggle('is-3d-mode', is3D);

    const btn3d = document.getElementById('btn-view-3d');
    const previewButton = document.getElementById('btn-preview');
    const editButton = document.getElementById('btn-edit');
    btn3d?.classList.toggle('active', is3D);
    previewButton?.classList.toggle('active', mode === 'preview');
    editButton?.classList.toggle('active', editMode);
    btn3d?.setAttribute('aria-pressed', String(is3D));
    previewButton?.setAttribute('aria-pressed', String(mode === 'preview'));
    editButton?.setAttribute('aria-pressed', String(editMode));

    const canvas = document.getElementById('solar-canvas') as HTMLCanvasElement | null;
    if (canvas) {
        canvas.style.display = is3D ? 'none' : 'block';
        canvas.style.cursor = editMode ? 'crosshair' : 'grab';
    }
    if (is3D) {
        const view = ensure3DView();
        if (view) {
            view.setActive(true);
            view.setSystem(allSystems[currentSystemIndex] ?? null, objectDefs, currentAssets, true);
        }
    } else {
        solar3d?.setActive(false);
        if (!webglUnavailable) setStatusBadge3D(null);
        resizeCanvas();
    }
    persistViewState();
    updatePropertiesPanel();
    updateCommandState();
    scheduleRender();
}

function setInspectorCollapsed(collapsed: boolean): void {
    document.body.classList.toggle('inspector-collapsed', collapsed);
    const toggle = document.getElementById('btn-toggle-inspector');
    toggle?.setAttribute('aria-pressed', String(!collapsed));
    requestAnimationFrame(() => {
        resizeCanvas();
        persistViewState();
    });
}

// Drag editing
let isDragEditing = false;
let dragBody: CelestialBody | null = null;
let dragParentX = 0;
let dragParentY = 0;
let dragMoved = false; // tracks whether mouse actually moved during drag
let dragStartX = 0; // mouse position at drag start (for threshold)
let dragStartY = 0;
let dragRingGroup: RingGroup | null = null; // set when dragging a ring world group

// Rendered body positions (screen space) for hit testing
interface RenderedBody {
    body: CelestialBody;
    screenX: number;
    screenY: number;
    screenRadius: number;
    parentScreenX: number;
    parentScreenY: number;
}
let renderedBodies: RenderedBody[] = [];

// Animation
let starPulse = 0;

// ─── 3D Projection ─────────────────────────────────────────────────────────

/** Project a world point into view space before canvas scale and pan are applied. */
function projectToView(worldX: number, worldY: number, worldZ: number): { x: number; y: number; scale: number } {
    // Apply view rotation: rotate around Z axis (horizontal orbit)
    const rotRad = (viewRotation * Math.PI) / 180;
    const cosR = Math.cos(rotRad);
    const sinR = Math.sin(rotRad);
    const rx = worldX * cosR - worldY * sinR;
    const ry = worldX * sinR + worldY * cosR;

    // Apply tilt: rotate around X axis (vertical)
    const tiltRad = (tiltAngle * Math.PI) / 180;
    const cosT = Math.cos(tiltRad);
    const sinT = Math.sin(tiltRad);
    const projY = ry * cosT - worldZ * sinT;
    const rz = ry * sinT + worldZ * cosT;

    // Simple perspective projection
    const perspectiveDistance = 1200;
    const perspectiveScale = perspectiveDistance / (perspectiveDistance + rz);

    return { x: rx * perspectiveScale, y: projY * perspectiveScale, scale: perspectiveScale };
}

/** Convert 3D world coordinates to 2D screen coordinates with perspective */
function project(worldX: number, worldY: number, worldZ: number): { x: number; y: number; scale: number } {
    const view = projectToView(worldX, worldY, worldZ);
    const screenX = canvasW / 2 + (view.x + panX) * scale;
    const screenY = canvasH / 2 + (view.y + panY) * scale;

    return { x: screenX, y: screenY, scale: view.scale * scale };
}

/** 对齐 4.6 引擎极坐标公式（FUN_01cfd040 / CSpawnMegaStructureEffect）：(-cos, -sin) */
function orbitalToWorld(orbitRadius: number, angleDeg: number): { x: number; y: number; z: number } {
    const rad = (angleDeg * Math.PI) / 180;
    return {
        x: -Math.cos(rad) * orbitRadius,
        y: -Math.sin(rad) * orbitRadius,
        z: 0,
    };
}

/** Inverse of project(): convert screen coordinates back to world XY (assuming worldZ=0) */
function screenToWorld(screenX: number, screenY: number): { x: number; y: number } {
    const sx = (screenX - canvasW / 2) / scale - panX;
    const sy = (screenY - canvasH / 2) / scale - panY;

    const rotRad = (viewRotation * Math.PI) / 180;
    const tiltRad = (tiltAngle * Math.PI) / 180;
    const cosR = Math.cos(rotRad), sinR = Math.sin(rotRad);
    const cosT = Math.cos(tiltRad), sinT = Math.sin(tiltRad);

    // Solve for ry_cam from: sy = ry_cam * cosT * perspScale
    // where perspScale = 1200 / (1200 + ry_cam * sinT)
    // => ry_cam = 1200 * sy / (1200 * cosT - sy * sinT)
    const denom = 1200 * cosT - sy * sinT;
    const ryCam = denom !== 0 ? (1200 * sy) / denom : 0;

    const perspScale = 1200 / (1200 + ryCam * sinT);
    const rxCam = perspScale !== 0 ? sx / perspScale : 0;

    // Inverse view rotation: camera → world
    const worldX = rxCam * cosR + ryCam * sinR;
    const worldY = -rxCam * sinR + ryCam * cosR;
    return { x: worldX, y: worldY };
}

// ─── Canvas Rendering ───────────────────────────────────────────────────────

function getCanvas(): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
    const canvas = document.getElementById('solar-canvas') as HTMLCanvasElement;
    if (!canvas) return null;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    return { canvas, ctx };
}

function resizeCanvas() {
    const r = getCanvas();
    if (!r) return;
    const { canvas } = r;
    const vp = document.getElementById('viewport')!;
    const dpr = window.devicePixelRatio || 1;
    const rect = vp.getBoundingClientRect();
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    canvas.style.width = `${rect.width}px`;
    canvas.style.height = `${rect.height}px`;
    canvasW = rect.width;
    canvasH = rect.height;
    scheduleRender();
}

function render() {
    const r = getCanvas();
    if (!r) return;
    const { canvas, ctx } = r;

    // Clear using physical size, then set transform to logical
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    
    const dpr = window.devicePixelRatio || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const system = allSystems[currentSystemIndex];
    if (!system) return;

    renderedBodies = [];
    starPulse = 1.0; // no animation, constant glow

    // System radius limit / inner / outer / warning rings
    if (editMode || showBoundaries) {
        drawSystemBoundary(ctx, system);
    }

    // Draw asteroid belts
    system.asteroidBelts.forEach((belt, i) => drawAsteroidBelt(ctx, belt, i));

    // Draw bodies
    for (const body of system.bodies) {
        drawBody(ctx, body, 0, 0, system.starClass);
    }

    // Draw megastructures (2D overlay markers)
    if (showMegastructures) {
        for (const mega of system.megastructures) {
            const p = project(orbitToRenderRadius(mega.resolvedX), orbitToRenderRadius(mega.resolvedY), 0);
            const selected = selectedMega?.line === mega.line;
            ctx.save();
            ctx.translate(p.x, p.y);
            ctx.rotate(Math.PI / 4);
            const s = selected ? 7 : 5;
            ctx.fillStyle = selected ? '#ffd54f' : '#ffb74d';
            ctx.strokeStyle = '#332000';
            ctx.lineWidth = 1;
            ctx.fillRect(-s, -s, s * 2, s * 2);
            ctx.strokeRect(-s, -s, s * 2, s * 2);
            ctx.restore();
            if (showLabels) {
                ctx.save();
                ctx.font = '10px "Segoe UI", sans-serif';
                ctx.textAlign = 'center';
                ctx.fillStyle = '#ffcc80';
                ctx.fillText(`◆ ${getLoc(mega.name || mega.type, mega.name || mega.type)}`, p.x, p.y - 9);
                ctx.restore();
            }
        }
    }

    // Draw ambient objects (2D overlay markers)
    if (showAmbients) {
        for (const amb of system.ambientObjects) {
            const selected = selectedAmbient?.line === amb.line;
            ctx.save();
            ctx.strokeStyle = selected ? '#a7ffeb' : '#80cbc4';
            ctx.lineWidth = selected ? 2 : 1.2;
            for (const inst of amb.instances) {
                const p = project(orbitToRenderRadius(inst.x), orbitToRenderRadius(inst.y), 0);
                ctx.beginPath();
                ctx.moveTo(p.x, p.y - 4);
                ctx.lineTo(p.x + 4, p.y);
                ctx.lineTo(p.x, p.y + 4);
                ctx.lineTo(p.x - 4, p.y);
                ctx.closePath();
                ctx.stroke();
            }
            ctx.restore();
        }
    }

    // Draw selection highlight
    if (selectedBody) {
        const rb = renderedBodies.find(r => r.body === selectedBody);
        if (rb) {
            ctx.save();
            ctx.strokeStyle = '#4a9eff';
            ctx.lineWidth = 2;
            ctx.setLineDash([4, 4]);
            ctx.beginPath();
            ctx.arc(rb.screenX, rb.screenY, rb.screenRadius + 6, 0, Math.PI * 2);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.restore();
        }
    }

}

// ─── Asteroid Belt Rendering ────────────────────────────────────────────────

interface BeltParticle {
    angle: number;   // orbital angle in radians
    radial: number;  // normalized radial offset within the belt band, -1..1
    size: number;    // base size in world units
    alpha: number;
}

/** Deterministic PRNG so belt rocks stay stable across animation frames */
function mulberry32(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a |= 0; a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

const beltParticleCache = new Map<string, BeltParticle[]>();

function getBeltParticles(belt: AsteroidBelt, beltIndex: number): BeltParticle[] {
    const key = `${beltIndex}|${belt.radius}|${belt.beltType}`;
    const cached = beltParticleCache.get(key);
    if (cached) return cached;

    const rand = mulberry32(Math.round(belt.radius) * 7919 + beltIndex * 104729 + 1);
    const count = Math.max(160, Math.min(560, Math.round(belt.radius * 2.4)));
    const particles: BeltParticle[] = [];
    for (let i = 0; i < count; i++) {
        particles.push({
            angle: rand() * Math.PI * 2,
            // Sum of two uniforms: denser toward the belt centerline
            radial: rand() + rand() - 1,
            size: 0.6 + rand() * 1.5,
            alpha: 0.25 + rand() * 0.55,
        });
    }
    beltParticleCache.set(key, particles);
    return particles;
}

function drawAsteroidBelt(ctx: CanvasRenderingContext2D, belt: AsteroidBelt, beltIndex: number) {
    const renderR = orbitToRenderRadius(belt.radius);
    if (renderR <= 0) return;
    const icy = belt.beltType.includes('icy');
    const halfWidth = Math.max(5, renderR * 0.045);

    // Faint guide ring marking the belt centerline (follows the orbit toggle)
    drawOrbitEllipse(ctx, 0, 0, renderR, icy ? 'rgba(140,180,220,0.18)' : 'rgba(160,140,100,0.18)', true);

    // Scattered rocks: always visible since the belt is a physical object, not an orbit guide
    ctx.save();
    ctx.fillStyle = icy ? '#A8CCE0' : '#A08A6A';
    for (const p of getBeltParticles(belt, beltIndex)) {
        const r = renderR + p.radial * halfWidth;
        const wx = Math.cos(p.angle) * r;
        const wy = Math.sin(p.angle) * r;
        const proj = project(wx, wy, 0);
        const s = Math.max(0.5, Math.min(3.5, p.size * proj.scale));
        ctx.globalAlpha = p.alpha;
        ctx.fillRect(proj.x - s / 2, proj.y - s / 2, s, s);
    }
    ctx.restore();
}

/** Dashed circles marking engine inner/outer radii, orbit limit (500), and warning line (600) */
function drawSystemBoundary(ctx: CanvasRenderingContext2D, system: SolarSystem) {
    const rings: Array<{ r: number; color: string; label: string }> = [
        { r: MAX_ORBIT_DISTANCE, color: 'rgba(255, 96, 96, 0.45)', label: tr(`Orbit limit ${MAX_ORBIT_DISTANCE}`, `轨道上限 ${MAX_ORBIT_DISTANCE}`) },
    ];
    if (showBoundaries) {
        rings.push(
            { r: system.innerRadius, color: 'rgba(79, 195, 247, 0.35)', label: tr(`Inner ${Math.round(system.innerRadius)}`, `内半径 ${Math.round(system.innerRadius)}`) },
            { r: system.outerRadius, color: 'rgba(255, 183, 77, 0.3)', label: tr(`Outer ${Math.round(system.outerRadius)}`, `外半径 ${Math.round(system.outerRadius)}`) },
            { r: system.warningRadius, color: 'rgba(198, 40, 40, 0.28)', label: tr(`Warn ${system.warningRadius}`, `警告 ${system.warningRadius}`) },
        );
    }
    const steps = 160;
    ctx.save();
    ctx.lineWidth = 1.25;
    ctx.setLineDash([6, 8]);
    ctx.font = '10px sans-serif';
    for (const ring of rings) {
        const renderR = orbitToRenderRadius(ring.r);
        ctx.strokeStyle = ring.color;
        ctx.beginPath();
        for (let i = 0; i <= steps; i++) {
            const angle = (i / steps) * Math.PI * 2;
            const p = project(Math.cos(angle) * renderR, Math.sin(angle) * renderR, 0);
            if (i === 0) ctx.moveTo(p.x, p.y);
            else ctx.lineTo(p.x, p.y);
        }
        ctx.closePath();
        ctx.stroke();
        const labelPos = project(Math.cos(Math.PI / 4) * renderR, Math.sin(Math.PI / 4) * renderR, 0);
        ctx.fillStyle = ring.color;
        ctx.fillText(ring.label, labelPos.x + 6, labelPos.y - 4);
    }
    ctx.setLineDash([]);
    ctx.restore();
}

function drawOrbitEllipse(
    ctx: CanvasRenderingContext2D,
    centerWorldX: number,
    centerWorldY: number,
    radius: number,
    color: string,
    isDotted = false,
    lineWidth = 1,
) {
    if (!showOrbits) return;
    if (radius <= 0) return;

    // Draw the orbit as a series of projected points
    const steps = Math.max(60, Math.min(200, Math.round(radius * 2)));
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = isDotted ? Math.max(1.5, lineWidth) : lineWidth;
    if (isDotted) {
        ctx.setLineDash([3, 6]);
    }
    ctx.globalAlpha = lineWidth > 1 ? 0.9 : 0.62;

    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
        const angle = (i / steps) * Math.PI * 2;
        const wx = centerWorldX + Math.cos(angle) * radius;
        const wy = centerWorldY + Math.sin(angle) * radius;
        const p = project(wx, wy, 0);
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
    }
    ctx.closePath();
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
}

/** Draw a ring world as colored arc bands around the parent */
function drawRingWorld(
    ctx: CanvasRenderingContext2D,
    ringGroup: RingGroup,
    parentWorldX: number,
    parentWorldY: number,
    _anchorBody: CelestialBody,
) {
    const rawOrbitR = ringGroup.orbitRadius;
    const orbitR = orbitToRenderRadius(rawOrbitR);
    const bandWidth = Math.max(4, orbitR * 0.08); // ring band thickness in world units

    // Draw the orbit circle for the ring
    drawOrbitEllipse(ctx, parentWorldX, parentWorldY, orbitR, 'rgba(80,100,140,0.2)');

    // Arc scaling: only during drag. _dragOrigRadius is set at drag start.
    // When not dragging, arcScale = 1 (segments render at their defined angles).
    const dragOrigR = (ringGroup as any)._dragOrigRadius as number | undefined;
    const arcScale = dragOrigR ? (dragOrigR / Math.max(1, rawOrbitR)) : 1;

    // Draw each segment as a colored arc band
    for (const seg of ringGroup.segments) {
        // Calculate the center and span of this segment
        const originalSpan = seg.endAngle - seg.startAngle;
        const center = (seg.startAngle + seg.endAngle) / 2;
        // Scale the span while keeping the center fixed
        const scaledSpan = originalSpan * Math.min(1, arcScale);
        const scaledStart = center - scaledSpan / 2;
        const scaledEnd = center + scaledSpan / 2;

        const startRad = scaledStart * Math.PI / 180;
        const endRad = scaledEnd * Math.PI / 180;

        // Draw arc band by sampling points along inner and outer edge
        const innerR = orbitR - bandWidth / 2;
        const outerR = orbitR + bandWidth / 2;
        const steps = Math.max(8, Math.ceil(Math.abs(scaledSpan) / 3));

        ctx.save();
        ctx.beginPath();

        // Outer edge (forward) — 对齐 4.6 (-cos, -sin) 极坐标
        for (let s = 0; s <= steps; s++) {
            const t = s / steps;
            const angle = startRad + (endRad - startRad) * t;
            const wx = parentWorldX - Math.cos(angle) * outerR;
            const wy = parentWorldY - Math.sin(angle) * outerR;
            const p = project(wx, wy, 0);
            if (s === 0) ctx.moveTo(p.x, p.y);
            else ctx.lineTo(p.x, p.y);
        }

        // Inner edge (backward)
        for (let s = steps; s >= 0; s--) {
            const t = s / steps;
            const angle = startRad + (endRad - startRad) * t;
            const wx = parentWorldX - Math.cos(angle) * innerR;
            const wy = parentWorldY - Math.sin(angle) * innerR;
            const p = project(wx, wy, 0);
            ctx.lineTo(p.x, p.y);
        }

        ctx.closePath();

        // Check if this segment is selected or hovered
        const isSelected = selectedBody && seg.line === selectedBody.line;
        const isHovered = hoveredBody && seg.line === hoveredBody.line;

        ctx.fillStyle = seg.color;
        ctx.globalAlpha = isSelected ? 1.0 : isHovered ? 0.9 : 0.7;
        ctx.fill();

        // Segment outline
        ctx.strokeStyle = isSelected ? '#FFD700' : 'rgba(255,255,255,0.3)';
        ctx.lineWidth = isSelected ? 2 : 0.5;
        ctx.stroke();
        ctx.restore();

        // Store for hit testing: use midpoint of arc
        const midAngle = (startRad + endRad) / 2;
        const midWx = parentWorldX - Math.cos(midAngle) * orbitR;
        const midWy = parentWorldY - Math.sin(midAngle) * orbitR;
        const midP = project(midWx, midWy, 0);
        const system = allSystems[currentSystemIndex];
        // Search recursively through all bodies, moons, and sub-planets
        const segBody = system ? findBodyByLine(system.bodies, seg.line) : undefined;
        if (segBody) {
            renderedBodies.push({
                body: segBody,
                screenX: midP.x,
                screenY: midP.y,
                screenRadius: Math.max(10, bandWidth * midP.scale),
                parentScreenX: project(parentWorldX, parentWorldY, 0).x,
                parentScreenY: project(parentWorldX, parentWorldY, 0).y,
            });
        }
    }

    // Label for the ring group
    if (showLabels) {
        const coverage = ringGroup.totalAngle * Math.min(1, arcScale);
        const labelAngle = ringGroup.segments[0]!.startAngle * Math.PI / 180;
        const labelWx = parentWorldX - Math.cos(labelAngle) * (orbitR + bandWidth);
        const labelWy = parentWorldY - Math.sin(labelAngle) * (orbitR + bandWidth);
        const lp = project(labelWx, labelWy, 0);
        const fontSize = Math.max(9, Math.min(13, 10 * lp.scale));
        ctx.save();
        ctx.font = `${fontSize}px "Segoe UI", sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(224,192,96,0.85)';

        // Show snap info during drag
        const snapN = (ringGroup as any)._snapN as number | undefined;
        const snapAngle = (ringGroup as any)._snapAngle as number | undefined;
        let arcText: string;
        if (snapN && snapN > ringGroup.segments.length) {
            const newSegs = snapN - ringGroup.segments.length;
            arcText = tr(`Ring World ${snapN} segments x ${snapAngle}deg (+${newSegs})`, `环世界 ${snapN}段×${snapAngle}° (+${newSegs}段)`);
        } else if (coverage >= 358) {
            arcText = tr('Complete Ring World', '完整环世界');
        } else {
            arcText = tr(`Ring World (${Math.round(coverage)}deg/${ringGroup.segments.length} segments)`, `环世界 (${Math.round(coverage)}°/${ringGroup.segments.length}段)`);
        }
        ctx.fillText(arcText, lp.x, lp.y - fontSize);
        ctx.restore();
    }
}

function iconNameCandidates(planetClass: string): string[] {
    const dynamic = dynamicClasses.find(c => c.name === planetClass);
    const names: Array<string | undefined> = [];
    const addLargeVariants = (icon: string | undefined) => {
        if (!icon) return;
        if (/_small$/i.test(icon)) {
            names.push(icon.replace(/_small$/i, '_big'), icon.replace(/_small$/i, '_large'));
        }
        if (!/(?:_big|_large)$/i.test(icon)) names.push(`${icon}_big`, `${icon}_large`);
    };

    names.push(dynamic?.iconLarge);
    addLargeVariants(dynamic?.iconLarge);
    addLargeVariants(dynamic?.icon);

    const classSuffix = planetClass.replace(/^pc_/i, '');
    const conventional = `GFX_planet_type_${classSuffix}`;
    names.push(`${conventional}_big`, `${conventional}_large`);
    names.push(dynamic?.icon, conventional);

    if (planetClass === 'ideal_planet_class') {
        names.unshift('GFX_planet_type_gaia_big', 'GFX_planet_type_gaia_large', 'GFX_planet_type_gaia');
    }

    return [...new Set(names.filter((name): name is string => !!name))];
}

function resolveBodyIcon(planetClass: string): PlanetIconResource | undefined {
    for (const iconName of iconNameCandidates(planetClass)) {
        const icon = planetIcons[iconName];
        if (icon) return icon;
    }
    return undefined;
}

function drawBodyIcon(
    ctx: CanvasRenderingContext2D,
    img: HTMLImageElement,
    iconInfo: PlanetIconResource,
    x: number,
    y: number,
    drawSize: number,
    color: string,
): void {
    const frameCount = Math.max(1, iconInfo.noOfFrames ?? 1);
    const frame = Math.max(1, iconInfo.frame ?? 1);
    const sourceWidth = img.naturalWidth / frameCount;
    const sourceHeight = img.naturalHeight;
    const sourceX = (frame - 1) * sourceWidth;
    const dpr = window.devicePixelRatio || 1;
    const severeUpscale = Math.min(sourceWidth, sourceHeight) < drawSize * dpr * 0.72;
    const dx = Math.round((x - drawSize / 2) * dpr) / dpr;
    const dy = Math.round((y - drawSize / 2) * dpr) / dpr;

    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, drawSize / 2, 0, Math.PI * 2);
    ctx.clip();
    ctx.imageSmoothingEnabled = !severeUpscale;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, sourceX, 0, sourceWidth, sourceHeight, dx, dy, drawSize, drawSize);

    if (severeUpscale) {
        // Small Stellaris UI sprites cannot gain real detail when enlarged. Nearest-neighbour
        // sampling keeps their edges crisp; a restrained light pass makes the pixel texture
        // read as an intentional planet surface rather than a blurred thumbnail.
        const surface = ctx.createRadialGradient(
            x - drawSize * 0.18,
            y - drawSize * 0.2,
            0,
            x,
            y,
            drawSize * 0.58,
        );
        surface.addColorStop(0, 'rgba(255,255,255,0.18)');
        surface.addColorStop(0.55, 'rgba(255,255,255,0)');
        surface.addColorStop(1, 'rgba(0,0,0,0.2)');
        ctx.fillStyle = surface;
        ctx.fillRect(dx, dy, drawSize, drawSize);
    }
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = lightenColor(color, 34);
    ctx.globalAlpha = 0.58;
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.arc(x, y, drawSize / 2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
}

function drawBody(
    ctx: CanvasRenderingContext2D,
    body: CelestialBody,
    parentWorldX: number,
    parentWorldY: number,
    systemClass: string,
) {
    // Skip hidden ring segments (drawn as part of ring group by anchor)
    if (body.ringSegmentHidden) return;

    // If this body is a ring group anchor, draw the ring world
    if (body.ringGroup) {
        drawRingWorld(ctx, body.ringGroup, parentWorldX, parentWorldY, body);
        return; // ring segments are drawn by drawRingWorld, skip normal body rendering
    }

    const rawOrbitR = body.resolvedOrbitRadius;
    const orbitR = orbitToRenderRadius(rawOrbitR);
    const angleDeg = body.resolvedOrbitAngle;
    const system = allSystems[currentSystemIndex];
    const selectedParent = selectedBody && system ? findParentBody(system.bodies, selectedBody) : null;
    const isSelected = selectedBody === body;
    const isSelectionParent = selectedParent === body;
    const isSelectionChild = isDirectChild(selectedBody, body);
    const isRelatedToSelection = isSelected || isSelectionParent || isSelectionChild;

    // World position
    const bodyWorld = orbitalToWorld(orbitR, angleDeg);
    const worldX = parentWorldX + bodyWorld.x;
    const worldY = parentWorldY + bodyWorld.y;

    // Draw orbit
    if (orbitR > 0) {
        const orbitColor = isSelected
            ? 'rgba(98,184,255,0.95)'
            : isSelectionParent || isSelectionChild
                ? 'rgba(122,210,255,0.65)'
                : body.bodyType === 'moon'
            ? 'rgba(120,120,140,0.3)'
            : 'rgba(80,100,140,0.35)';
        drawOrbitEllipse(ctx, parentWorldX, parentWorldY, orbitR, orbitColor, false, isRelatedToSelection ? 2 : 1);
    }

    // Project to screen
    const p = project(worldX, worldY, 0);
    const baseSize = getDisplaySize(body);
    // Visual body radius must be based on script `size`, not perspective depth.
    // Positions still use the tilted/perspective projection, but size remains comparable across stars, planets and moons.
    const screenRadius = baseSize * scale;
    const color = getBodyColor(body, systemClass);

    if (isRelatedToSelection && orbitR > 0) {
        const parentP = project(parentWorldX, parentWorldY, 0);
        ctx.save();
        ctx.strokeStyle = isSelected ? 'rgba(98,184,255,0.85)' : 'rgba(122,210,255,0.45)';
        ctx.lineWidth = isSelected ? 1.5 : 1;
        ctx.setLineDash(isSelected ? [] : [4, 6]);
        ctx.beginPath();
        ctx.moveTo(parentP.x, parentP.y);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
        ctx.restore();
    }

    // Render extra instances resolved from count > 1 (aligned with 4.6 FUN_01859610)
    const count = body.resolvedCount;
    if (body.extraInstances && body.extraInstances.length > 0) {
        ctx.save();
        ctx.globalAlpha = 0.45;
        for (const extra of body.extraInstances) {
            const gWorld = orbitalToWorld(orbitToRenderRadius(extra.orbitRadius), extra.orbitAngle);
            const gp = project(parentWorldX + gWorld.x, parentWorldY + gWorld.y, 0);
            const gr = baseSize * scale * 0.85;
            ctx.beginPath();
            ctx.arc(gp.x, gp.y, gr, 0, Math.PI * 2);
            ctx.fillStyle = color;
            ctx.fill();
        }
        ctx.restore();
    }

    // Draw the body
    ctx.save();

    // Glow effect for stars
    if (isStellarBody(body)) {
        let glowColor = 'rgba(255,255,255,0.3)';
        
        // If it's the central star, use the system class glow
        if (body.bodyType === 'star' && body.resolvedOrbitRadius === 0) {
            glowColor = getStarColor(systemClass).glow;
        } else {
            // It's a companion star. Try to find a specific glow.
            const scName = body.planetClass ? body.planetClass.replace(/^pc_/, 'sc_') : '';
            if (scName && STAR_COLORS[scName]) {
                glowColor = STAR_COLORS[scName].glow;
            } else {
                // Generate a glow from its fill color
                const fillHex = color;
                if (fillHex.startsWith('#') && fillHex.length >= 7) {
                    const r = parseInt(fillHex.slice(1, 3), 16);
                    const g = parseInt(fillHex.slice(3, 5), 16);
                    const b = parseInt(fillHex.slice(5, 7), 16);
                    glowColor = `rgba(${r},${g},${b},0.4)`;
                } else if (fillHex.startsWith('rgba')) {
                    glowColor = fillHex.replace(/[\d.]+\)$/, '0.4)');
                } else if (fillHex.startsWith('rgb')) {
                    glowColor = fillHex.replace('rgb', 'rgba').replace(')', ',0.4)');
                }
            }
        }

        const glowRadius = screenRadius * 3 * starPulse;
        const gradient = ctx.createRadialGradient(p.x, p.y, screenRadius * 0.5, p.x, p.y, glowRadius);
        gradient.addColorStop(0, glowColor);
        gradient.addColorStop(0.5, glowColor.replace(/[\d.]+\)$/, '0.1)'));
        gradient.addColorStop(1, 'transparent');
        ctx.fillStyle = gradient;
        ctx.beginPath();
        ctx.arc(p.x, p.y, glowRadius, 0, Math.PI * 2);
        ctx.fill();
    }

    // Special rendering for black holes
    if (body.planetClass === 'pc_black_hole' || body.planetClass === 'sc_black_hole' || (body.bodyType === 'star' && systemClass === 'sc_black_hole')) {
        // Accretion disk
        const diskRadius = screenRadius * 2.5;
        const diskGrad = ctx.createRadialGradient(p.x, p.y, screenRadius, p.x, p.y, diskRadius);
        diskGrad.addColorStop(0, 'rgba(100,0,200,0.4)');
        diskGrad.addColorStop(0.5, 'rgba(255,100,50,0.2)');
        diskGrad.addColorStop(1, 'transparent');
        ctx.fillStyle = diskGrad;
        ctx.beginPath();
        ctx.arc(p.x, p.y, diskRadius, 0, Math.PI * 2);
        ctx.fill();

        // Dark center
        ctx.fillStyle = '#000';
        ctx.beginPath();
        ctx.arc(p.x, p.y, screenRadius, 0, Math.PI * 2);
        ctx.fill();

        // Event horizon ring
        ctx.strokeStyle = 'rgba(100,0,200,0.6)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(p.x, p.y, screenRadius, 0, Math.PI * 2);
        ctx.stroke();
    } else {
        const iconInfo = resolveBodyIcon(body.planetClass);

        if (iconInfo && iconInfo.uri) {
            const img = getCachedIcon(iconInfo.uri);
            if (img.complete && img.naturalWidth > 0) {
                const drawSize = screenRadius * 2;
                drawBodyIcon(ctx, img, iconInfo, p.x, p.y, drawSize, color);
            } else {
                if (!img.onload) {
                    img.onload = scheduleRender;
                }
                // Fallback while loading
                ctx.fillStyle = color;
                ctx.beginPath();
                ctx.arc(p.x, p.y, screenRadius, 0, Math.PI * 2);
                ctx.fill();
            }
        } else {
            // Draw planet/star body — flat uniform color (no shadow)
            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.arc(p.x, p.y, screenRadius, 0, Math.PI * 2);
            ctx.fill();

            // Thin outline for definition
            ctx.strokeStyle = lightenColor(color, 30);
            ctx.lineWidth = 0.5;
            ctx.stroke();
        }
    }

    // Draw ring if has_ring
    if (body.hasRing) {
        ctx.save();
        ctx.strokeStyle = `rgba(200, 180, 140, 0.5)`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        // Draw an elliptical ring (pseudo-3D by flattening Y)
        const ringRadius = screenRadius * 1.8;
        ctx.ellipse(p.x, p.y, ringRadius, ringRadius * 0.3, 0, 0, Math.PI * 2);
        ctx.stroke();
        // Second ring for depth
        ctx.strokeStyle = `rgba(200, 180, 140, 0.3)`;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.ellipse(p.x, p.y, ringRadius * 1.15, ringRadius * 0.35, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
    }

    // Home/starting planet indicator
    if (body.homePlanet || body.startingPlanet) {
        ctx.save();
        ctx.strokeStyle = '#40E060';
        ctx.lineWidth = 2;
        ctx.setLineDash([2, 2]);
        ctx.beginPath();
        ctx.arc(p.x, p.y, screenRadius + 4, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
    }

    ctx.restore();

    // Label
    if (showLabels && screenRadius > 2) {
        const primaryLabel = getBodyTitle(body);
        const showClassLabel = scale > 1.8 || body === selectedBody || body === hoveredBody;
        const labels = showClassLabel && body.planetClass !== primaryLabel
            ? [primaryLabel, body.planetClass]
            : [primaryLabel];
        const fontSize = Math.max(9, Math.min(13, 10 * p.scale));
        ctx.save();
        ctx.font = `${fontSize}px "Segoe UI", sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillStyle = body.bodyType === 'star'
            ? 'rgba(255,255,220,0.9)'
            : 'rgba(200,210,230,0.75)';
        labels.forEach((label, index) => {
            ctx.fillStyle = index === 0 ? ctx.fillStyle : 'rgba(145,158,190,0.68)';
            ctx.fillText(label, p.x, p.y + screenRadius + fontSize + 2 + index * (fontSize + 2));
        });

        // Count badge
        if (count > 1) {
            const countLabel = `×${count}`;
            ctx.font = `bold ${fontSize - 1}px "Segoe UI", sans-serif`;
            ctx.fillStyle = 'rgba(74,158,255,0.8)';
            ctx.fillText(countLabel, p.x + screenRadius + 8, p.y - 2);
        }

        // Type badge for moons
        if (body.bodyType === 'moon') {
            ctx.font = `${fontSize - 2}px "Segoe UI", sans-serif`;
            ctx.fillStyle = 'rgba(160,160,180,0.5)';
        }
        ctx.restore();
    }

    // Store for hit testing
    renderedBodies.push({
        body,
        screenX: p.x,
        screenY: p.y,
        screenRadius: Math.max(8, screenRadius), // minimum hit area
        parentScreenX: project(parentWorldX, parentWorldY, 0).x,
        parentScreenY: project(parentWorldX, parentWorldY, 0).y,
    });

    // Draw moons
    for (const moon of body.moons) {
        drawBody(ctx, moon, worldX, worldY, systemClass);
    }

    // Draw sub-planets (binary star companions)
    for (const sub of body.subPlanets) {
        drawBody(ctx, sub, worldX, worldY, systemClass);
    }
}

function getDisplaySize(body: CelestialBody): number {
    const classInfo = objectDefs?.planetClassEntities[body.planetClass];
    const size = Math.max(1, resolvePreviewPlanetSize(
        body.resolvedSize,
        body.sizeUsesClassDefault,
        classInfo,
        15,
    ));
    const typeScale = isStellarBody(body) ? STAR_DISPLAY_SIZE_MULTIPLIER : 1;
    // Planets and moons share one size scale; stellar bodies get extra visual weight.
    return size * BODY_DISPLAY_SIZE_SCALE * typeScale;
}

// ─── Color Utilities ────────────────────────────────────────────────────────

function lightenColor(hex: string, amount: number): string {
    const rgb = hexToRgb(hex);
    if (!rgb) return hex;
    return `rgb(${clamp(rgb.r + amount)}, ${clamp(rgb.g + amount)}, ${clamp(rgb.b + amount)})`;
}

function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
    const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
    if (!m) return null;
    return { r: parseInt(m[1]!, 16), g: parseInt(m[2]!, 16), b: parseInt(m[3]!, 16) };
}

function clamp(v: number): number {
    return Math.max(0, Math.min(255, Math.round(v)));
}

// ─── Interaction ────────────────────────────────────────────────────────────

function setupControls() {
    const vp = document.getElementById('viewport');
    const canvas = document.getElementById('solar-canvas') as HTMLCanvasElement | null;
    if (!canvas || !vp) return;

    // ── Event delegation for all buttons/tabs ──────────────────────────────
    document.addEventListener('click', (e: MouseEvent) => {
        const target = (e.target as HTMLElement)?.closest('[id]') as HTMLElement | null;
        if (!target) return;
        const id = target.id;

        switch (id) {
            case 'btn-view-3d':
                setWorkspaceMode('3d');
                break;
            case 'btn-preview':
                setWorkspaceMode('preview');
                break;
            case 'btn-edit':
                setWorkspaceMode('edit');
                setInspectorCollapsed(false);
                break;
            case 'btn-scale-mode':
                scaleMode = scaleMode === 'readable' ? 'true' : 'readable';
                target.textContent = scaleMode === 'readable' ? tr('Readable scale', '可读比例') : tr('True scale', '真实比例');
                target.classList.toggle('active', scaleMode === 'readable');
                target.setAttribute('aria-pressed', String(scaleMode === 'readable'));
                solar3d?.setDisplayFlags({ readableScale: scaleMode === 'readable' });
                persistViewState();
                fitToView(false);
                break;
            case 'btn-mega-stage':
                megastructureStage = megastructureStage === 'completed' ? 'construction' : 'completed';
                target.classList.toggle('active', megastructureStage === 'construction');
                target.setAttribute('aria-pressed', String(megastructureStage === 'construction'));
                target.textContent = megastructureStage === 'construction' ? tr('Completed', '完成阶段') : tr('Construction', '建造阶段');
                solar3d?.setDisplayFlags({ megastructureStage });
                break;
            case 'btn-star-light':
                starLightEnabled = !starLightEnabled;
                target.classList.toggle('active', starLightEnabled);
                target.setAttribute('aria-pressed', String(starLightEnabled));
                solar3d?.setDisplayFlags({ starLightEnabled });
                break;
            case 'btn-zoom-in':
                if (workspaceMode === '3d') { solar3d?.zoomBy(0.8); break; }
                scale = Math.min(8, scale + 0.2);
                updateZoomDisplay();
                break;
            case 'btn-zoom-out':
                if (workspaceMode === '3d') { solar3d?.zoomBy(1.25); break; }
                scale = Math.max(0.2, scale - 0.2);
                updateZoomDisplay();
                break;
            case 'btn-fit':
                if (workspaceMode === '3d') { solar3d?.fit(false); break; }
                fitToView(false);
                break;
            case 'btn-fit-all':
                if (workspaceMode === '3d') { solar3d?.fit(true); break; }
                fitToView(true);
                break;
            case 'btn-focus':
                if (workspaceMode === '3d') { solar3d?.focusSelection(); break; }
                if (selectedBody) centerBodyInView(selectedBody, true);
                break;
            case 'btn-reset':
                if (workspaceMode === '3d') { solar3d?.fit(false); break; }
                scale = 1.2; viewRotation = 0; tiltAngle = 55; panX = 0; panY = 0;
                updateZoomDisplay(); updateTiltDisplay();
                break;
            case 'btn-labels':
                showLabels = !showLabels;
                target.classList.toggle('active', showLabels);
                target.setAttribute('aria-pressed', String(showLabels));
                solar3d?.setDisplayFlags({ showLabels });
                persistViewState();
                scheduleRender();
                break;
            case 'btn-orbits':
                showOrbits = !showOrbits;
                target.classList.toggle('active', showOrbits);
                target.setAttribute('aria-pressed', String(showOrbits));
                solar3d?.setDisplayFlags({ showOrbits });
                persistViewState();
                scheduleRender();
                break;
            case 'btn-megas':
                showMegastructures = !showMegastructures;
                target.classList.toggle('active', showMegastructures);
                target.setAttribute('aria-pressed', String(showMegastructures));
                solar3d?.setDisplayFlags({ showMegastructures });
                persistViewState();
                scheduleRender();
                break;
            case 'btn-ambients':
                showAmbients = !showAmbients;
                target.classList.toggle('active', showAmbients);
                target.setAttribute('aria-pressed', String(showAmbients));
                solar3d?.setDisplayFlags({ showAmbients });
                persistViewState();
                scheduleRender();
                break;
            case 'btn-boundaries':
                showBoundaries = !showBoundaries;
                target.classList.toggle('active', showBoundaries);
                target.setAttribute('aria-pressed', String(showBoundaries));
                solar3d?.setDisplayFlags({ showBoundaries });
                persistViewState();
                scheduleRender();
                break;
            case 'btn-undo':
                applyDocumentState('applying');
                vscode.postMessage({ command: 'vscodeUndo' });
                break;
            case 'btn-redo':
                applyDocumentState('applying');
                vscode.postMessage({ command: 'vscodeRedo' });
                break;
            case 'btn-save':
                applyDocumentState('applying');
                vscode.postMessage({ command: 'saveDocument' });
                break;
            case 'btn-delete-body':
                deleteSelectedBody();
                break;
            case 'btn-add-body': {
                const rect = target.getBoundingClientRect();
                const canvasRect = canvas.getBoundingClientRect();
                const defaultOrbitPoint = project(orbitToRenderRadius(30), 0, 0);
                prepareContextMenu(selectedBody);
                showCtxMenuAt(
                    rect.left,
                    rect.bottom + 6,
                    canvasRect.left + defaultOrbitPoint.x,
                    canvasRect.top + defaultOrbitPoint.y,
                );
                break;
            }
            case 'btn-toggle-inspector':
                setInspectorCollapsed(!document.body.classList.contains('inspector-collapsed'));
                break;
            case 'btn-close-inspector':
                setInspectorCollapsed(true);
                break;
            case 'tab-info':
                target.classList.add('active');
                target.setAttribute('aria-selected', 'true');
                document.getElementById('tab-properties')?.classList.remove('active');
                document.getElementById('tab-properties')?.setAttribute('aria-selected', 'false');
                document.getElementById('info-panel')?.classList.remove('hidden');
                document.getElementById('properties-panel')?.classList.add('hidden');
                break;
            case 'tab-properties':
                target.classList.add('active');
                target.setAttribute('aria-selected', 'true');
                document.getElementById('tab-info')?.classList.remove('active');
                document.getElementById('tab-info')?.setAttribute('aria-selected', 'false');
                document.getElementById('properties-panel')?.classList.remove('hidden');
                document.getElementById('info-panel')?.classList.add('hidden');
                break;
        }
    });

    function deleteSelectedBody(): void {
        if (!editMode || !selectedBody || selectedBody.bodyType === 'star') return;
        applyDocumentState('applying');
        vscode.postMessage({ command: 'deletePlanet', line: selectedBody.line });
        selectedBody = null;
        updateInfoPanel();
        updatePropertiesPanel();
        updateCommandState();
        scheduleRender();
    }

    // ── System selector ────────────────────────────────────────────────────
    document.getElementById('system-select')?.addEventListener('change', (e: Event) => {
        currentSystemIndex = parseInt((e.target as HTMLSelectElement).value);
        selectedBody = null;
        selectedMega = null;
        selectedAmbient = null;
        currentAssets = {};
        updateInfoPanel();
        updatePropertiesPanel();
        updateCommandState();
        solar3d?.setSelection(null);
        solar3d?.setSystem(allSystems[currentSystemIndex] ?? null, objectDefs, currentAssets, true);
        requestCurrentSystemAssets();
        fitToView(false);
    });

    // ── Context menu (right-click → add planet in edit mode) ──────────────
    const ctxMenu = document.getElementById('context-menu');
    let ctxClickX = 0, ctxClickY = 0;

    function showCtxMenuAt(menuX: number, menuY: number, sceneX = menuX, sceneY = menuY) {
        if (!ctxMenu) return;
        ctxClickX = sceneX;
        ctxClickY = sceneY;
        ctxMenu.classList.remove('hidden');
        ctxMenu.style.left = `${menuX}px`;
        ctxMenu.style.top = `${menuY}px`;
        requestAnimationFrame(() => {
            const r = ctxMenu.getBoundingClientRect();
            if (r.right > window.innerWidth) ctxMenu.style.left = `${Math.max(6, window.innerWidth - r.width - 6)}px`;
            if (r.bottom > window.innerHeight) ctxMenu.style.top = `${Math.max(6, window.innerHeight - r.height - 6)}px`;
        });
    }

    function hideCtxMenu() {
        ctxMenu?.classList.add('hidden');
    }

    let ctxTargetBody: CelestialBody | null = null;

    function prepareContextMenu(targetBody: CelestialBody | null): boolean {
        const system = allSystems[currentSystemIndex];
        if (!system || !editMode) return false;
        ctxTargetBody = targetBody;

        const planetsDiv = document.getElementById('ctx-planets');
        const moonsDiv = document.getElementById('ctx-moons');
        const moonSep = document.getElementById('ctx-moon-sep');
        const ringDiv = document.getElementById('ctx-ringworld');
        const ringSep = document.getElementById('ctx-ring-sep');
        const moonTitle = document.getElementById('ctx-moon-title');
        const siblingDiv = document.getElementById('ctx-sibling');
        const siblingSep = document.getElementById('ctx-sibling-sep');
        const siblingTitle = document.getElementById('ctx-sibling-title');

        for (const el of [planetsDiv, moonsDiv, moonSep, ringDiv, ringSep, siblingDiv, siblingSep]) {
            if (el) el.hidden = true;
        }

        const isRingBody = targetBody?.planetClass?.includes('ringworld') ?? false;
        const hasRing = system.bodies.some(b => b.planetClass?.includes('ringworld'));
        if (!targetBody || targetBody.bodyType === 'star') {
            if (planetsDiv) planetsDiv.hidden = false;
            if (!hasRing) {
                if (ringSep) ringSep.hidden = false;
                if (ringDiv) ringDiv.hidden = false;
            }
        } else if ((targetBody.bodyType === 'planet' || targetBody.bodyType === 'moon') && !isRingBody) {
            if (moonsDiv) moonsDiv.hidden = false;
            if (moonSep) moonSep.hidden = false;
            if (moonTitle) {
                moonTitle.textContent = tr(`Add moon -> ${targetBody.name || targetBody.planetClass}`, `添加卫星 → ${targetBody.name || targetBody.planetClass}`);
            }
            const bodyHasRing = targetBody.moons.some(m => m.planetClass?.includes('ringworld'));
            if (!bodyHasRing) {
                if (ringSep) ringSep.hidden = false;
                if (ringDiv) ringDiv.hidden = false;
            }
            if (siblingSep) siblingSep.hidden = false;
            if (siblingDiv) siblingDiv.hidden = false;
            if (siblingTitle) {
                siblingTitle.textContent = tr(`Create on same orbit (${targetBody.name || targetBody.planetClass})`, `在同轨道创建 (${targetBody.name || targetBody.planetClass})`);
            }
        }
        return true;
    }

    canvas.addEventListener('contextmenu', (e: MouseEvent) => {
        e.preventDefault();
        if (!editMode) return;
        const hit = hitTest(e.clientX, e.clientY);
        if (prepareContextMenu(hit?.body ?? null)) showCtxMenuAt(e.clientX, e.clientY);
    });

    // Context menu button clicks (Event Delegation)
    ctxMenu?.addEventListener('click', (e: MouseEvent) => {
        const btn = (e.target as HTMLElement).closest('button');
        if (!btn) return;
        
        const action = btn.dataset.action;
        const planetClass = btn.dataset.class;
        if (!action) return;

        hideCtxMenu();

        const system = allSystems[currentSystemIndex];
        if (!system) return;

        // ── Ring world creation ──
        if (action === 'add-ringworld') {
            const ringMsg: any = {
                command: 'addRingWorld',
                systemEndLine: system.endLine,
                orbitDistance: 30,
                segmentCount: 12,
                segmentAngle: 30,
            };
            if (ctxTargetBody && (ctxTargetBody.bodyType === 'planet' || ctxTargetBody.bodyType === 'moon')) {
                ringMsg.parentLine = ctxTargetBody.line;
                ringMsg.parentEndLine = ctxTargetBody.endLine;
            }
            setEditStatus(tr('Adding...', '正在添加...'));
            vscode.postMessage(ringMsg);
            return;
        }

        if (!planetClass) return;

        // ── Planet/Star creation (system level) ──
        if (action === 'add') {
            const rect = canvas.getBoundingClientRect();
            const clickScreenX = ctxClickX - rect.left;
            const clickScreenY = ctxClickY - rect.top;
            const world = screenToWorld(clickScreenX, clickScreenY);
            const dist = Math.round(renderRadiusToOrbit(Math.sqrt(world.x * world.x + world.y * world.y)));
            // 对齐 4.6 (-cos, -sin) 极坐标逆函数
            const angle = Math.round(Math.atan2(-world.y, -world.x) * 180 / Math.PI);
            // Stellaris does not allow bodies beyond MAX_ORBIT_DISTANCE from the system center
            const clampedDist = Math.min(MAX_ORBIT_DISTANCE, Math.max(20, dist));

            const sizeMap: Record<string, number> = {
                'pc_gas_giant': 25,
                'pc_black_hole': 20, 'pc_neutron_star': 15, 'pc_pulsar': 15,
                'pc_g_star': 30, 'pc_b_star': 30, 'pc_a_star': 30,
                'pc_f_star': 30, 'pc_k_star': 25, 'pc_m_star': 20, 'pc_t_star': 15,
            };

            setEditStatus(dist > MAX_ORBIT_DISTANCE ? tr(`Clamped to orbit limit ${MAX_ORBIT_DISTANCE}; adding...`, `已限制在最大轨道距离 ${MAX_ORBIT_DISTANCE}，正在添加...`) : tr('Adding...', '正在添加...'));
            vscode.postMessage({
                command: 'addPlanet',
                systemEndLine: system.endLine,
                orbitDistance: clampedDist,
                orbitAngle: ((angle % 360) + 360) % 360,
                planetClass: planetClass,
                size: sizeMap[planetClass] || 15,
            });
        }
        // ── Moon creation (nested inside planet) ──
        else if (action === 'moon') {
            if (!ctxTargetBody) return;
            const moonCount = ctxTargetBody.moons.length;
            setEditStatus(tr('Adding...', '正在添加...'));
            vscode.postMessage({
                command: 'addMoon',
                parentLine: ctxTargetBody.line,
                parentEndLine: ctxTargetBody.endLine,
                planetClass: planetClass,
                size: 5,
                orbitDistance: 10 + moonCount * 5,
                orbitAngle: Math.round(Math.random() * 360),
            });
        }
        // ── Same-orbit sibling creation ──
        else if (action === 'sib') {
            if (!ctxTargetBody) return;
            const sibSizeMap: Record<string, number> = {
                'pc_gas_giant': 25,
                'pc_black_hole': 20, 'pc_neutron_star': 15, 'pc_pulsar': 15,
                'pc_g_star': 30, 'pc_b_star': 30, 'pc_a_star': 30,
                'pc_f_star': 30, 'pc_k_star': 25, 'pc_m_star': 20, 'pc_t_star': 15,
            };
            setEditStatus(tr('Adding...', '正在添加...'));
            vscode.postMessage({
                command: 'addSibling',
                siblingLine: ctxTargetBody.line,
                siblingEndLine: ctxTargetBody.endLine,
                bodyType: ctxTargetBody.bodyType,
                planetClass: planetClass,
                size: sibSizeMap[planetClass] || (ctxTargetBody.bodyType === 'moon' ? 5 : 15),
                orbitAngle: Math.round(Math.random() * 360),
            });
        }
    });

    // Close context menu on click outside or Escape
    document.addEventListener('pointerdown', (e: PointerEvent) => {
        if (ctxMenu && !ctxMenu.contains(e.target as Node) && !ctxMenu.classList.contains('hidden')) {
            hideCtxMenu();
        }
    });
    document.addEventListener('keydown', (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
            hideCtxMenu();
            // Also close any autocomplete dropdown
                const dd = document.getElementById('class-dropdown'); if (dd) dd.style.display = 'none';
        }
    });

    // ── Canvas mouse events ────────────────────────────────────────────────
    canvas.addEventListener('pointerdown', (e: PointerEvent) => {
        // Close menus/dropdowns on any canvas interaction
        hideCtxMenu();
            const dd = document.getElementById('class-dropdown'); if (dd) dd.style.display = 'none';

        // Middle-click or Alt+left-click → pan
        if (e.button === 1 || (e.button === 0 && e.altKey)) {
            isPanning = true;
            lastMX = e.clientX;
            lastMY = e.clientY;
            vp.style.cursor = 'move';
            canvas.setPointerCapture(e.pointerId);
            e.preventDefault();
            return;
        }

        if (e.button === 0 && !e.altKey) {
            const hit = hitTest(e.clientX, e.clientY);

            // In edit mode, left-click on a body → drag-edit its orbit
            if (editMode && hit && !e.ctrlKey) {
                isDragEditing = true;
                let body = hit.body;
                dragRingGroup = null;

                // If dragging a ring segment, redirect to the anchor body
                if (body.isRingSegment) {
                    const system = allSystems[currentSystemIndex];
                    const anchorLine = body.ringGroupAnchorLine ?? body.line;
                    const anchor = system ? findBodyByLine(system.bodies, anchorLine) : null;
                    if (anchor && anchor.ringGroup) {
                        body = anchor;
                        dragRingGroup = anchor.ringGroup;
                        // Store original orbit radius for arc scaling during drag
                        (dragRingGroup as any)._dragOrigRadius = dragRingGroup.orbitRadius;
                    }
                }

                dragBody = body;
                dragParentX = hit.parentScreenX;
                dragParentY = hit.parentScreenY;
                dragMoved = false;
                dragStartX = e.clientX;
                dragStartY = e.clientY;
                lastMX = e.clientX;
                lastMY = e.clientY;
                canvas.setPointerCapture(e.pointerId);
                e.preventDefault();
                return;
            }

            // Click on a body → select it
            if (hit) {
                selectBody(hit.body);
                return;
            }

            // Click on empty space → deselect + start view rotation drag
            selectedBody = null;
            updateInfoPanel();
            updatePropertiesPanel();
            updateCommandState();
            scheduleRender();
            isDragging = true;
            lastMX = e.clientX;
            lastMY = e.clientY;
            vp.style.cursor = 'grabbing';
            canvas.setPointerCapture(e.pointerId);
            e.preventDefault();
        }
    });

    canvas.addEventListener('pointermove', (e: PointerEvent) => {
        // Pan (middle-click or Alt+left-click)
        if (isPanning) {
            panX += (e.clientX - lastMX) / scale;
            panY += (e.clientY - lastMY) / scale;
            lastMX = e.clientX;
            lastMY = e.clientY;
            scheduleRender();
            e.preventDefault();
            return;
        }

        // View rotation drag (left-click on empty space)
        if (isDragging) {
            const dx = e.clientX - lastMX;
            const dy = e.clientY - lastMY;
            viewRotation = (viewRotation - dx * 0.5) % 360;
            tiltAngle = Math.max(5, Math.min(175, tiltAngle + dy * 0.5));
            lastMX = e.clientX;
            lastMY = e.clientY;
            updateTiltDisplay();
            e.preventDefault();
            return;
        }

        // Drag-edit orbit
        if (isDragEditing && dragBody) {
            // Use total displacement from drag start (not per-frame delta)
            if (!dragMoved) {
                const totalDx = e.clientX - dragStartX;
                const totalDy = e.clientY - dragStartY;
                if (Math.abs(totalDx) > 3 || Math.abs(totalDy) > 3) {
                    dragMoved = true;
                }
            }

            const rect = canvas.getBoundingClientRect();
            const mouseScreenX = e.clientX - rect.left;
            const mouseScreenY = e.clientY - rect.top;

            // Convert both mouse and parent to world coordinates using full inverse
            const mouseWorld = screenToWorld(mouseScreenX, mouseScreenY);
            const parentWorld = screenToWorld(dragParentX, dragParentY);

            // Orbit = mouse_world - parent_world, clamped to the system radius limit
            const dx = mouseWorld.x - parentWorld.x;
            const dy = mouseWorld.y - parentWorld.y;
            const orbitDistRaw = Math.sqrt(dx * dx + dy * dy);
            const orbitDist = clampOrbitToSystemLimit(parentWorld.x, parentWorld.y, dx, dy, orbitDistRaw);
            const rawOrbitDist = renderRadiusToOrbit(orbitDist);
            // 对齐 4.6 (-cos, -sin) 极坐标逆函数
            const orbitAngle = Math.atan2(-dy, -dx) * 180 / Math.PI;

            // If orbit_distance = 0 (same-orbit sibling), lock radius and only change angle
            const isLockedOrbit = dragBody.orbitDistance.type === 'fixed' && dragBody.orbitDistance.value === 0;
            if (isLockedOrbit) {
                // Only update angle, keep radius frozen
                dragBody.resolvedOrbitAngle = ((Math.round(orbitAngle) % 360) + 360) % 360;
            } else {
                dragBody.resolvedOrbitRadius = Math.max(0, Math.round(rawOrbitDist));
                dragBody.resolvedOrbitAngle = ((Math.round(orbitAngle) % 360) + 360) % 360;
            }

            // If dragging a ring world group, snap to valid radii and update all segments
            if (dragRingGroup) {
                const R0 = (dragRingGroup as any)._dragOrigRadius || dragRingGroup.orbitRadius;
                const N0 = dragRingGroup.segments.length;

                // Divisors of 360 that are valid segment counts for integer orbit_angles
                const divisors360 = [3,4,5,6,8,9,10,12,15,18,20,24,30,36,40,45,60,72,90,120,180,360];
                const validN = divisors360.filter(d => d >= 3);

                // Find closest valid segment count to the raw orbit (keep within system limit)
                const rawN = N0 * rawOrbitDist / R0;
                let bestN = N0;
                let bestDiff = Infinity;
                for (const n of validN) {
                    if (Math.round(R0 * n / N0) > MAX_ORBIT_DISTANCE) continue;
                    const diff = Math.abs(n - rawN);
                    if (diff < bestDiff) { bestDiff = diff; bestN = n; }
                }

                // Snap orbit radius: R = R0 * N / N0
                const snappedR = Math.round(R0 * bestN / N0);
                dragBody.resolvedOrbitRadius = Math.max(Math.round(R0 * 3 / N0), snappedR);

                // Store snap info for label display
                (dragRingGroup as any)._snapN = bestN;
                (dragRingGroup as any)._snapAngle = 360 / bestN;

                dragRingGroup.orbitRadius = dragBody.resolvedOrbitRadius;
                const system = allSystems[currentSystemIndex];
                if (system) {
                    for (const seg of dragRingGroup.segments) {
                        const segBody = findBodyByLine(system.bodies, seg.line);
                        if (segBody && segBody !== dragBody) {
                            segBody.resolvedOrbitRadius = dragBody.resolvedOrbitRadius;
                        }
                    }
                }
            }

            lastMX = e.clientX;
            lastMY = e.clientY;
            e.preventDefault();
            scheduleRender();
            return;
        }

        // Hover hit test
        const hit = hitTest(e.clientX, e.clientY);
        if (hit) {
            if (hoveredBody !== hit.body) {
                hoveredBody = hit.body;
                showTooltip(hit.body, e.clientX, e.clientY);
                canvas.style.cursor = editMode ? 'move' : 'pointer';
                scheduleRender();
            }
        } else if (hoveredBody) {
            hoveredBody = null;
            hideTooltip();
            canvas.style.cursor = editMode ? 'crosshair' : 'grab';
            scheduleRender();
        }
    });

    canvas.addEventListener('pointerup', (e: PointerEvent) => {
        canvas.releasePointerCapture(e.pointerId);

        if (isPanning) {
            isPanning = false;
            vp.style.cursor = editMode ? 'crosshair' : 'grab';
        }
        if (isDragging) {
            isDragging = false;
            vp.style.cursor = editMode ? 'crosshair' : 'grab';
        }
        if (isDragEditing && dragBody) {
            const body = dragBody;
            const ringGroup = dragRingGroup;
            isDragEditing = false;
            dragBody = null;
            dragRingGroup = null;

            // Only commit if mouse actually moved
            if (dragMoved) {
                applyDocumentState('applying');
                vscode.postMessage({
                    command: 'movePlanetOrbit',
                    bodyLine: body.line,
                    bodyEndLine: ringGroup ? ringGroup.lastEndLine : body.endLine,
                    targetResolvedOrbit: body.resolvedOrbitRadius,
                    targetOrbitAngle: Math.round(body.resolvedOrbitAngle),
                    // Orbit lock: orbit_distance=0 bodies only change angle (but NOT ring worlds)
                    isLockedOrbit: !ringGroup && body.orbitDistance.type === 'fixed' && body.orbitDistance.value === 0,
                    // Ring world specific data
                    isRingWorld: !!ringGroup,
                    ringChangeOrbitLine: ringGroup?.changeOrbitLine ?? -1,
                    ringOldOrbitRadius: ringGroup ? ((ringGroup as any)._dragOrigRadius || ringGroup.orbitRadius) : 0,
                    ringFirstLine: ringGroup?.firstLine ?? 0,
                    ringLastEndLine: ringGroup?.lastEndLine ?? 0,
                    // Ring expansion data
                    ringTargetSegCount: ringGroup ? ((ringGroup as any)._snapN || ringGroup.segments.length) : 0,
                    ringNewAngle: ringGroup ? ((ringGroup as any)._snapAngle || (360 / ringGroup.segments.length)) : 0,
                    ringOrigSegCount: ringGroup ? ringGroup.segments.length : 0,
                });
            } else {
                selectBody(body);
            }
            dragMoved = false;
        }
    });

    canvas.addEventListener('wheel', (e: WheelEvent) => {
        e.preventDefault();
        // Block zoom during active drags
        if (isDragEditing || isDragging || isPanning) return;
        const factor = e.deltaY > 0 ? 0.85 : 1.18;
        scale = Math.max(0.1, Math.min(10, scale * factor));
        updateZoomDisplay();
    });

    canvas.addEventListener('dblclick', (e: MouseEvent) => {
        const hit = hitTest(e.clientX, e.clientY);
        if (hit) vscode.postMessage({ command: 'goToLine', line: hit.body.line });
    });

    // ── Keyboard shortcuts ─────────────────────────────────────────────────
    document.addEventListener('keydown', (e: KeyboardEvent) => {
        const tag = (e.target as HTMLElement)?.tagName;
        if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

        switch (e.key) {
            case 'e':
            case 'E': {
                e.preventDefault();
                setWorkspaceMode(editMode ? 'preview' : 'edit');
                if (editMode) setInspectorCollapsed(false);
                break;
            }
            case 'l':
            case 'L':
                e.preventDefault();
                showLabels = !showLabels;
                document.getElementById('btn-labels')?.classList.toggle('active', showLabels);
                document.getElementById('btn-labels')?.setAttribute('aria-pressed', String(showLabels));
                persistViewState();
                scheduleRender();
                break;
            case 'o':
            case 'O':
                e.preventDefault();
                showOrbits = !showOrbits;
                document.getElementById('btn-orbits')?.classList.toggle('active', showOrbits);
                document.getElementById('btn-orbits')?.setAttribute('aria-pressed', String(showOrbits));
                persistViewState();
                scheduleRender();
                break;
            case 'z':
                if ((e.ctrlKey || e.metaKey) && e.shiftKey) {
                    e.preventDefault();
                    applyDocumentState('applying');
                    vscode.postMessage({ command: 'vscodeRedo' });
                } else if (e.ctrlKey || e.metaKey) {
                    e.preventDefault();
                    applyDocumentState('applying');
                    vscode.postMessage({ command: 'vscodeUndo' });
                }
                break;
            case 'y':
            case 'Y':
                if (e.ctrlKey || e.metaKey) {
                    e.preventDefault();
                    applyDocumentState('applying');
                    vscode.postMessage({ command: 'vscodeRedo' });
                }
                break;
            case 's':
            case 'S':
                if (e.ctrlKey || e.metaKey) {
                    e.preventDefault();
                    applyDocumentState('applying');
                    vscode.postMessage({ command: 'saveDocument' });
                }
                break;
            case 'Delete':
                if (editMode && selectedBody && selectedBody.bodyType !== 'star') e.preventDefault();
                deleteSelectedBody();
                break;
        }
    });

    // ── Resizable inspector ────────────────────────────────────────────────
    const sidePanel = document.getElementById('side-panel');
    const resizer = document.getElementById('inspector-resizer');
    if (sidePanel && persistedViewState.inspectorWidth) {
        sidePanel.style.width = `${Math.max(290, Math.min(620, persistedViewState.inspectorWidth))}px`;
    }
    if (persistedViewState.inspectorCollapsed) {
        document.body.classList.add('inspector-collapsed');
        document.getElementById('btn-toggle-inspector')?.setAttribute('aria-pressed', 'false');
    }

    if (sidePanel && resizer) {
        let resizing = false;
        let resizeStartX = 0;
        let resizeStartWidth = 0;

        resizer.addEventListener('pointerdown', (e: PointerEvent) => {
            resizing = true;
            resizeStartX = e.clientX;
            resizeStartWidth = sidePanel.getBoundingClientRect().width;
            resizer.setPointerCapture(e.pointerId);
            e.preventDefault();
        });
        resizer.addEventListener('pointermove', (e: PointerEvent) => {
            if (!resizing) return;
            const maxWidth = Math.min(620, window.innerWidth * 0.58);
            const width = Math.max(290, Math.min(maxWidth, resizeStartWidth - (e.clientX - resizeStartX)));
            sidePanel.style.width = `${Math.round(width)}px`;
            resizeCanvas();
        });
        const finishResize = (e: PointerEvent) => {
            if (!resizing) return;
            resizing = false;
            if (resizer.hasPointerCapture(e.pointerId)) resizer.releasePointerCapture(e.pointerId);
            persistViewState();
        };
        resizer.addEventListener('pointerup', finishResize);
        resizer.addEventListener('pointercancel', finishResize);
        resizer.addEventListener('keydown', (e: KeyboardEvent) => {
            if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
            e.preventDefault();
            const delta = e.key === 'ArrowLeft' ? 16 : -16;
            const width = Math.max(290, Math.min(620, sidePanel.getBoundingClientRect().width + delta));
            sidePanel.style.width = `${width}px`;
            resizeCanvas();
            persistViewState();
        });
    }

    document.getElementById('btn-labels')?.classList.toggle('active', showLabels);
    document.getElementById('btn-labels')?.setAttribute('aria-pressed', String(showLabels));
    document.getElementById('btn-orbits')?.classList.toggle('active', showOrbits);
    document.getElementById('btn-orbits')?.setAttribute('aria-pressed', String(showOrbits));
    document.getElementById('btn-megas')?.classList.toggle('active', showMegastructures);
    document.getElementById('btn-megas')?.setAttribute('aria-pressed', String(showMegastructures));
    document.getElementById('btn-ambients')?.classList.toggle('active', showAmbients);
    document.getElementById('btn-ambients')?.setAttribute('aria-pressed', String(showAmbients));
    document.getElementById('btn-boundaries')?.classList.toggle('active', showBoundaries);
    document.getElementById('btn-boundaries')?.setAttribute('aria-pressed', String(showBoundaries));
    const scaleButton = document.getElementById('btn-scale-mode');
    if (scaleButton) {
        scaleButton.textContent = scaleMode === 'readable' ? tr('Readable scale', '可读比例') : tr('True scale', '真实比例');
        scaleButton.classList.toggle('active', scaleMode === 'readable');
        scaleButton.setAttribute('aria-pressed', String(scaleMode === 'readable'));
    }

    const envSlot = document.getElementById('env-ui-slot');
    if (envSlot) {
        envUi = new EnvironmentUi(isZh, (st: EnvironmentUiState) => {
            ensure3DView()?.setEnvironmentOverride(st.presetId, st.lutEnabled);
        });
        envSlot.appendChild(envUi.root);
    }
    vscode.postMessage({ command: 'requestEnvironments' });

    setWorkspaceMode(workspaceMode);
    updateCommandState();

    // Ensure webview body can receive keyboard events
    document.body.setAttribute('tabindex', '0');
    document.body.focus();

    window.addEventListener('resize', () => {
        resizeCanvas();
        solar3d?.resize();
    });
    window.addEventListener('beforeunload', () => {
        solar3d?.dispose();
        solar3d = null;
    });
}

function hitTest(clientX: number, clientY: number): RenderedBody | null {
    const canvas = document.getElementById('solar-canvas') as HTMLCanvasElement;
    const rect = canvas.getBoundingClientRect();
    const mx = clientX - rect.left;
    const my = clientY - rect.top;

    // Check in reverse order (top-most first)
    for (let i = renderedBodies.length - 1; i >= 0; i--) {
        const rb = renderedBodies[i];
        const dx = mx - rb!.screenX;
        const dy = my - rb!.screenY;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist <= rb!.screenRadius + 4) {
            return rb!;
        }
    }
    return null;
}

function centerBodyInView(body: CelestialBody, emphasize = false) {
    requestAnimationFrame(() => {
        const rb = renderedBodies.find(r => r.body === body || r.body.line === body.line);
        if (!rb) return;
        panX += (canvasW / 2 - rb.screenX) / scale;
        panY += (canvasH / 2 - rb.screenY) / scale;
        if (emphasize) scale = Math.max(scale, 1.6);
        updateZoomDisplay();
        scheduleRender();
    });
}

function selectSpecial(
    selection: { kind: 'megastructure'; mega: SystemMegastructure } | { kind: 'ambient'; amb: SystemAmbientObject },
) {
    selectedBody = null;
    selectedMega = selection.kind === 'megastructure' ? selection.mega : null;
    selectedAmbient = selection.kind === 'ambient' ? selection.amb : null;
    solar3d?.setSelection({
        kind: selection.kind,
        line: selection.kind === 'megastructure' ? selection.mega.line : selection.amb.line,
    });
    updateInfoPanel();
    updatePropertiesPanel();
    setInspectorCollapsed(false);
    document.getElementById('tab-properties')!.click();
    updateCommandState();
    scheduleRender();
}

function selectBody(
    body: CelestialBody,
    options: { center?: boolean; openProperties?: boolean } = {},
) {
    selectedBody = body;
    selectedMega = null;
    selectedAmbient = null;
    solar3d?.setSelection({ kind: 'body', line: body.line });
    updateInfoPanel();
    updatePropertiesPanel();

    setInspectorCollapsed(false);
    if (options.openProperties !== false) {
        document.getElementById('tab-properties')!.click();
    }
    if (options.center) {
        if (workspaceMode === '3d') solar3d?.focusSelection();
        else centerBodyInView(body);
    }

    document.querySelectorAll('.body-item').forEach(el => {
        el.classList.toggle('selected', el.getAttribute('data-line') === String(body.line));
    });
    updateCommandState();
    scheduleRender();
}

interface FitBounds {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
}

function createFitBounds(): FitBounds {
    return { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
}

function addProjectedFitPoint(bounds: FitBounds, worldX: number, worldY: number, padding = 0): void {
    const point = projectToView(worldX, worldY, 0);
    bounds.minX = Math.min(bounds.minX, point.x - padding);
    bounds.minY = Math.min(bounds.minY, point.y - padding);
    bounds.maxX = Math.max(bounds.maxX, point.x + padding);
    bounds.maxY = Math.max(bounds.maxY, point.y + padding);
}

function addOrbitEnvelope(
    bounds: FitBounds,
    centerWorldX: number,
    centerWorldY: number,
    radius: number,
    startAngle = 0,
    endAngle = 360,
): void {
    if (radius <= 0) return;
    const span = Math.max(1, Math.abs(endAngle - startAngle));
    const steps = Math.max(8, Math.ceil(span / 6));
    for (let i = 0; i <= steps; i++) {
        const angle = (startAngle + (endAngle - startAngle) * i / steps) * Math.PI / 180;
        addProjectedFitPoint(
            bounds,
            centerWorldX + Math.cos(angle) * radius,
            centerWorldY + Math.sin(angle) * radius,
        );
    }
}

function collectBodyFitBounds(
    bounds: FitBounds,
    bodies: CelestialBody[],
    parentWorldX: number,
    parentWorldY: number,
    includeOrbitGuides: boolean,
): void {
    for (const body of bodies) {
        if (body.ringSegmentHidden) continue;

        if (body.ringGroup) {
            const ringRadius = orbitToRenderRadius(body.ringGroup.orbitRadius);
            const outerRadius = ringRadius + Math.max(4, ringRadius * 0.08) / 2;
            for (const segment of body.ringGroup.segments) {
                addOrbitEnvelope(
                    bounds,
                    parentWorldX,
                    parentWorldY,
                    outerRadius,
                    segment.startAngle,
                    segment.endAngle,
                );
            }
            if (includeOrbitGuides) {
                addOrbitEnvelope(bounds, parentWorldX, parentWorldY, ringRadius);
            }
            continue;
        }

        const orbitRadius = orbitToRenderRadius(body.resolvedOrbitRadius);
        const bodyWorld = orbitalToWorld(orbitRadius, body.resolvedOrbitAngle);
        const worldX = parentWorldX + bodyWorld.x;
        const worldY = parentWorldY + bodyWorld.y;
        const bodyPadding = Math.max(8, getDisplaySize(body));
        addProjectedFitPoint(bounds, worldX, worldY, bodyPadding);

        if (includeOrbitGuides) {
            addOrbitEnvelope(bounds, parentWorldX, parentWorldY, orbitRadius);
        }

        if (body.resolvedCount > 1 && body.orbitAngle.type !== 'fixed') {
            for (let i = 1; i < Math.min(body.resolvedCount, 6); i++) {
                const ghostWorld = orbitalToWorld(
                    orbitRadius,
                    body.resolvedOrbitAngle + (360 / body.resolvedCount) * i,
                );
                addProjectedFitPoint(
                    bounds,
                    parentWorldX + ghostWorld.x,
                    parentWorldY + ghostWorld.y,
                    bodyPadding * 0.8,
                );
            }
        }

        collectBodyFitBounds(bounds, body.moons, worldX, worldY, includeOrbitGuides);
        collectBodyFitBounds(bounds, body.subPlanets, worldX, worldY, includeOrbitGuides);
    }
}

function fitToView(includeBelts = false) {
    const system = allSystems[currentSystemIndex];
    if (!system) return;

    // Fit authored bodies from their actual projected positions. Summing nested orbit
    // radii greatly overestimated compact systems and made their useful content tiny.
    const bounds = createFitBounds();
    collectBodyFitBounds(bounds, system.bodies, 0, 0, includeBelts);

    if (includeBelts) {
        for (const belt of system.asteroidBelts) {
            const beltRadius = orbitToRenderRadius(belt.radius);
            const outerRadius = beltRadius + Math.max(5, beltRadius * 0.045);
            addOrbitEnvelope(bounds, 0, 0, outerRadius);
        }
    }

    if (!Number.isFinite(bounds.minX)) return;
    const margin = Math.min(104, Math.max(56, Math.min(canvasW, canvasH) * 0.09));
    const viewW = Math.max(1, canvasW - margin * 2);
    const viewH = Math.max(1, canvasH - margin * 2);
    const contentW = Math.max(72, bounds.maxX - bounds.minX);
    const contentH = Math.max(56, bounds.maxY - bounds.minY);

    scale = Math.max(0.1, Math.min(
        viewW / contentW,
        viewH / contentH,
        scaleMode === 'readable' ? 4.5 : 3,
    ));
    panX = -(bounds.minX + bounds.maxX) / 2;
    panY = -(bounds.minY + bounds.maxY) / 2;
    updateZoomDisplay();
}

function updateZoomDisplay() {
    document.getElementById('zoom-level')!.textContent = `${Math.round(scale * 100)}%`;
    scheduleRender();
}

function updateTiltDisplay() {
    document.getElementById('tilt-level')!.textContent = `${tiltAngle}°`;
    scheduleRender();
}

// ─── Tooltip ────────────────────────────────────────────────────────────────

function showTooltip(body: CelestialBody, clientX: number, clientY: number) {
    const t = document.getElementById('tooltip')!;
    const pc = getPlanetColor(body.planetClass);
    const typeNames: Record<string, string> = { star: tr('Star', '恒星'), planet: tr('Planet', '行星'), moon: tr('Moon', '卫星') };

    let html = '';

    const dynamic = dynamicClasses.find(c => c.name === body.planetClass);
    if (dynamic) {
        const pic = dynamic.picture || dynamic.name;
        const layers = portraits[pic];
        if (layers && layers.length > 0) {
            html += `<div style="position:relative; width:160px; height:60px; margin-bottom:8px; border-radius:4px; overflow:hidden; background:#000;">`;
            for (const layer of layers) {
                html += `<img src="${layer}" style="position:absolute; top:0; left:0; width:100%; height:100%;" />`;
            }
            html += `</div>`;
        }
    }

    html += `<div class="tip-type" style="color:${getBodyColor(body, allSystems[currentSystemIndex]?.starClass ?? '')}">${getLoc(body.planetClass, typeNames[body.bodyType] || body.bodyType)}</div>`;
    const localizedClass = getLoc(body.planetClass, pc.name);
    html += `<div class="tip-name">${getLoc(body.name, localizedClass || tr('(unnamed)', '(未命名)'))}</div>`;
    html += `<table>`;
    html += `<tr><td>${tr('Type', '类型')}</td><td>${localizedClass}</td></tr>`;
    html += `<tr><td>${tr('Orbit distance', '轨道距离')}</td><td>${formatValueOrRange(body.orbitDistance)}</td></tr>`;
    html += `<tr><td>${tr('Orbit angle', '轨道角度')}</td><td>${formatValueOrRange(body.orbitAngle)}</td></tr>`;
    html += `<tr><td>${tr('Size', '大小')}</td><td>${formatValueOrRange(body.size)}</td></tr>`;
    if (body.count.type !== 'fixed' || (body.count.value ?? 1) > 1) {
        html += `<tr><td>${tr('Count', '数量')}</td><td>${formatValueOrRange(body.count)}</td></tr>`;
    }
    if (body.hasRing) html += `<tr><td>${tr('Planet ring', '行星环')}</td><td>${tr('Yes', '是')}</td></tr>`;
    if (body.homePlanet) html += `<tr><td>${tr('Home planet', '母星')}</td><td>${tr('Yes', '是')}</td></tr>`;
    if (body.startingPlanet) html += `<tr><td>${tr('Starting planet', '起始星球')}</td><td>${tr('Yes', '是')}</td></tr>`;
    if (body.moons.length > 0) html += `<tr><td>${tr('Moons', '卫星')}</td><td>${body.moons.length}</td></tr>`;
    if (body.flags.length > 0) html += `<tr><td>${tr('Flags', '标志')}</td><td>${body.flags.join(', ')}</td></tr>`;
    html += `</table>`;
    html += `<div class="tip-line">Line ${body.line} · ${tr('double-click to jump · click to select', '双击跳转 · 单击选择')}</div>`;

    t.innerHTML = html;
    t.classList.remove('hidden');
    t.style.left = `${clientX + 14}px`;
    t.style.top = `${clientY + 14}px`;

    requestAnimationFrame(() => {
        const r = t.getBoundingClientRect();
        if (r.right > window.innerWidth) t.style.left = `${clientX - r.width - 14}px`;
        if (r.bottom > window.innerHeight) t.style.top = `${clientY - r.height - 14}px`;
    });
}

function hideTooltip() {
    document.getElementById('tooltip')!.classList.add('hidden');
}

function formatValueOrRange(v: ValueOrRange): string {
    switch (v.type) {
        case 'fixed': return String(v.value ?? 0);
        case 'range': return `${v.min} ~ ${v.max}`;
        case 'random': return 'random';
    }
}

// ─── Info Panel ─────────────────────────────────────────────────────────────

function updateInfoPanel() {
    const system = allSystems[currentSystemIndex];
    if (!system) return;

    const info = document.getElementById('system-info')!;
    const sc = getStarColor(system.starClass);

    let html = `<div class="sys-card">`;
    html += `<div class="sys-card-title">${getLoc(system.displayName, system.displayName || system.key)}</div>`;
    html += `<div class="sys-card-row"><span class="sys-card-label">${tr('ID', '标识')}</span><span class="sys-card-value">${system.key}</span></div>`;
    html += `<div class="sys-card-row"><span class="sys-card-label">${tr('Star class', '星级类型')}</span><span class="sys-card-value" style="color:${sc.fill}">${getLoc(system.starClass, sc.name)} (${system.starClass})</span></div>`;
    if (system.usage) html += `<div class="sys-card-row"><span class="sys-card-label">${tr('Usage', '用途')}</span><span class="sys-card-value">${system.usage}</span></div>`;
    if (system.flags.length > 0) {
        html += `<div class="sys-card-row"><span class="sys-card-label">${tr('Flags', '标志')}</span><span class="sys-card-value">${system.flags.join(', ')}</span></div>`;
    }
    html += `<div class="sys-card-row"><span class="sys-card-label">${tr('Bodies', '天体数')}</span><span class="sys-card-value">${countBodies(system.bodies)}</span></div>`;
    html += `<div class="sys-card-row"><span class="sys-card-label">${tr('Radii', '内/外/警告半径')}</span><span class="sys-card-value">${Math.round(system.innerRadius)} / ${Math.round(system.outerRadius)} / ${system.warningRadius}</span></div>`;
    if (system.asteroidBelts.length > 0) {
        html += `<div class="sys-card-row"><span class="sys-card-label">${tr('Asteroid belts', '小行星带')}</span><span class="sys-card-value">${system.asteroidBelts.length}</span></div>`;
    }
    if (system.megastructures.length > 0) {
        html += `<div class="sys-card-row"><span class="sys-card-label">${tr('Megastructures', '巨型结构')}</span><span class="sys-card-value">${system.megastructures.length}</span></div>`;
    }
    if (system.ambientObjects.length > 0) {
        html += `<div class="sys-card-row"><span class="sys-card-label">${tr('Ambient objects', '环境物体')}</span><span class="sys-card-value">${system.ambientObjects.length}</span></div>`;
    }
    html += `</div>`;

    // Body list
    html += `<div class="body-list-header">${tr('Body tree', '天体树')}</div>`;
    html += `<ul class="body-list">`;
    for (const body of system.bodies) {
        html += renderBodyListItem(body, system.starClass, 0);
    }
    html += `</ul>`;

    if (system.megastructures.length > 0) {
        html += `<div class="body-list-header">${tr('Megastructures', '巨型结构')}</div>`;
        html += `<ul class="body-list">`;
        for (const mega of system.megastructures) {
            const label = getLoc(mega.name || mega.type, mega.name || mega.type);
            const active = selectedMega?.line === mega.line ? 'selected' : '';
            html += `<li class="object-item mega-item ${active}" data-mega-line="${mega.line}"><span class="object-item-main">◆ ${escapeHtml(label)}</span><span class="object-item-meta">${Math.round(mega.resolvedX)}, ${Math.round(mega.resolvedY)}</span></li>`;
        }
        html += `</ul>`;
    }

    if (system.ambientObjects.length > 0) {
        html += `<div class="body-list-header">${tr('Ambient objects', '环境物体')}</div>`;
        html += `<ul class="body-list">`;
        for (const amb of system.ambientObjects) {
            const label = getLoc(amb.type, amb.type);
            const active = selectedAmbient?.line === amb.line ? 'selected' : '';
            const countText = amb.instances.length > 1 ? `×${amb.instances.length}` : `${Math.round(amb.resolvedX)}, ${Math.round(amb.resolvedY)}`;
            html += `<li class="object-item ambient-item ${active}" data-ambient-line="${amb.line}"><span class="object-item-main">◇ ${escapeHtml(label)}</span><span class="object-item-meta">${countText}</span></li>`;
        }
        html += `</ul>`;
    }

    info.innerHTML = html;

    // Add click handlers to body list items
    info.querySelectorAll<HTMLElement>('.body-item').forEach(el => {
        el.addEventListener('click', () => {
            const line = parseInt(el.getAttribute('data-line') ?? '0');
            const body = findBodyByLine(system.bodies, line);
            if (body) selectBody(body, { center: true, openProperties: false });
        });
    });
    info.querySelectorAll<HTMLElement>('.mega-item').forEach(el => {
        el.addEventListener('click', () => {
            const line = parseInt(el.getAttribute('data-mega-line') ?? '0');
            const mega = system.megastructures.find(m => m.line === line);
            if (mega) {
                selectSpecial({ kind: 'megastructure', mega });
                if (workspaceMode === '3d') solar3d?.focusSelection();
            }
        });
    });
    info.querySelectorAll<HTMLElement>('.ambient-item').forEach(el => {
        el.addEventListener('click', () => {
            const line = parseInt(el.getAttribute('data-ambient-line') ?? '0');
            const amb = system.ambientObjects.find(a => a.line === line);
            if (amb) {
                selectSpecial({ kind: 'ambient', amb });
                if (workspaceMode === '3d') solar3d?.focusSelection();
            }
        });
    });
}

function renderBodyListItem(body: CelestialBody, systemClass: string, indent: number): string {
    const color = getBodyColor(body, systemClass);
    const pc = getPlanetColor(body.planetClass);
    const localizedClass = getLoc(body.planetClass, pc.name);
    const name = getLoc(body.name, body.name || localizedClass || body.bodyType);
    const typeNames: Record<string, string> = { star: tr('Star', '恒星'), planet: tr('Planet', '行星'), moon: tr('Moon', '卫星') };
    const depth = Math.min(indent, 4);
    const childCount = body.moons.length + body.subPlanets.length;
    const orbitText = body.bodyType === 'star' ? tr('center', '中心') : `r ${Math.round(body.resolvedOrbitRadius)}`;
    const isSelected = selectedBody === body;

    let html = `<li class="body-item ${isSelected ? 'selected' : ''} body-indent-${depth} body-type-${body.bodyType}" style="--depth:${depth};--body-color:${color}" data-line="${body.line}" title="${escapeHtml(name)} · ${escapeHtml(body.planetClass)}">`;
    html += `<span class="body-branch" aria-hidden="true">${depth > 0 ? '└' : ''}</span>`;
    html += `<span class="body-dot" style="background:${color}"></span>`;
    html += `<span class="body-main">`;
    html += `<span class="body-name">${escapeHtml(name)}</span>`;
    html += `<span class="body-meta">${escapeHtml(localizedClass || typeNames[body.bodyType] || body.bodyType)} · ${escapeHtml(body.planetClass)}</span>`;
    html += `</span>`;
    html += `<span class="body-side">`;
    if (childCount > 0) html += `<span class="body-count">${childCount}</span>`;
    html += `<span class="body-orbit">${orbitText}</span>`;
    html += `</span>`;
    html += `</li>`;

    for (const moon of body.moons) {
        html += renderBodyListItem(moon, systemClass, depth + 1);
    }
    for (const sub of body.subPlanets) {
        html += renderBodyListItem(sub, systemClass, depth + 1);
    }

    return html;
}

function countBodies(bodies: CelestialBody[]): number {
    let count = 0;
    for (const body of bodies) {
        count++;
        count += countBodies(body.moons);
        count += countBodies(body.subPlanets);
    }
    return count;
}

function findBodyByLine(bodies: CelestialBody[], line: number): CelestialBody | null {
    for (const body of bodies) {
        if (body.line === line) return body;
        const found = findBodyByLine(body.moons, line) || findBodyByLine(body.subPlanets, line);
        if (found) return found;
    }
    return null;
}

// ─── Properties Panel ───────────────────────────────────────────────────────

function updatePropertiesPanel() {
    // Close any open autocomplete dropdown before rebuilding panel
    const dd = document.getElementById('class-dropdown');
    if (dd) dd.style.display = 'none';
    const panel = document.getElementById('props-content')!;
    if (selectedMega) {
        const def = objectDefs?.megastructures[selectedMega.type];
        let html = `<div class="mode-callout">${tr('Megastructures spawned in init_effect are read-only in this preview.', 'init_effect 中生成的巨型结构在当前预览中为只读展示。')}</div>`;
        html += `<div class="prop-group"><div class="prop-group-title">${tr('Megastructure', '巨型结构')}</div>`;
        html += propRow(tr('Type', '类型'), `<span class="prop-value">${escapeHtml(selectedMega.type)}</span>`);
        if (selectedMega.name) html += propRow(tr('Name', '名称'), `<span class="prop-value">${escapeHtml(selectedMega.name)}</span>`);
        if (def?.entity || def?.constructionEntity) html += propRow(tr('Entity', '实体'), `<span class="prop-value">${escapeHtml(def.entity || def.constructionEntity || '')}</span>`);
        html += propRow(tr('Source', '定位来源'), `<span class="prop-value">${escapeHtml(selectedMega.positionSource)}</span>`);
        html += propRow(tr('Coords (X, Y)', '坐标 (X, Y)'), `<span class="prop-value">${selectedMega.resolvedX.toFixed(1)}, ${selectedMega.resolvedY.toFixed(1)}</span>`);
        if (def) {
            html += propRow(tr('Entity offset', '实体偏移'), `<span class="prop-value">${def.entityOffset.join(', ')}</span>`);
            if (def.planeOffset !== 0) html += propRow(tr('Plane offset', '平面高度偏移'), `<span class="prop-value">${def.planeOffset}</span>`);
            html += propRow(tr('Planet plane', '贴合行星平面'), `<span class="prop-value">${def.placeOnPlanetPlane ? tr('Yes', '是') : tr('No', '否')}</span>`);
            if (def.scaleOffset) html += propRow(tr('Scale offset', '偏移随行星缩放'), `<span class="prop-value">${tr('Yes', '是')}</span>`);
            if (def.scalesWithPlanet) html += propRow(tr('Scales with planet', '随行星缩放'), `<span class="prop-value">${tr('Yes', '是')}</span>`);
            if (def.rotateToCenter) html += propRow(tr('Rotate to center', '朝向轨道中心'), `<span class="prop-value">${tr('Yes', '是')}</span>`);
            if (def.constructionScale !== 1) html += propRow(tr('Construction scale', '施工缩放'), `<span class="prop-value">${def.constructionScale}</span>`);
            if (def.buildType !== 'around_planet') html += propRow(tr('Build type', '建造类型'), `<span class="prop-value">${escapeHtml(def.buildType)}</span>`);
        }
        html += `<div class="prop-row"><button class="prop-input btn-jump-to-line" data-jump-line="${selectedMega.line}" style="width:100%;text-align:center;cursor:pointer;padding:4px 8px">${tr(`Jump to source (line ${selectedMega.line})`, `跳转到源码 (行 ${selectedMega.line})`)}</button></div></div>`;
        panel.innerHTML = html;
        panel.querySelectorAll<HTMLButtonElement>('.btn-jump-to-line').forEach(btn => {
            btn.addEventListener('click', () => {
                const line = parseInt(btn.getAttribute('data-jump-line') ?? '0');
                if (line > 0) vscode.postMessage({ command: 'goToLine', line });
            });
        });
        return;
    }
    if (selectedAmbient) {
        const def = objectDefs?.ambientObjects[selectedAmbient.type];
        let html = `<div class="mode-callout">${tr('Ambient objects spawned in init_effect are read-only in this preview.', 'init_effect 中生成的环境物体在当前预览中为只读展示。')}</div>`;
        html += `<div class="prop-group"><div class="prop-group-title">${tr('Ambient object', '环境物体')}</div>`;
        html += propRow(tr('Type', '类型'), `<span class="prop-value">${escapeHtml(selectedAmbient.type)}</span>`);
        if (def?.entity) html += propRow(tr('Entity', '实体'), `<span class="prop-value">${escapeHtml(def.entity)}</span>`);
        html += propRow(tr('Source', '定位来源'), `<span class="prop-value">${escapeHtml(selectedAmbient.positionSource)}</span>`);
        html += propRow(tr('Instances', '实例数'), `<span class="prop-value">${selectedAmbient.instances.length}</span>`);
        html += propRow(tr('Coords (X, Y, Z)', '坐标 (X, Y, Z)'), `<span class="prop-value">${selectedAmbient.resolvedX.toFixed(1)}, ${selectedAmbient.resolvedY.toFixed(1)}, ${selectedAmbient.resolvedZ.toFixed(1)}</span>`);
        if (selectedAmbient.scale !== undefined) {
            html += propRow(tr('Scale', '缩放'), `<span class="prop-value">${selectedAmbient.scale}</span>`);
        }
        if (selectedAmbient.scriptedScale) {
            html += propRow(tr('Scripted scale', '脚本缩放'), `<span class="prop-value">${escapeHtml(selectedAmbient.scriptedScale)}</span>`);
        }
        html += `<div class="prop-row"><button class="prop-input btn-jump-to-line" data-jump-line="${selectedAmbient.line}" style="width:100%;text-align:center;cursor:pointer;padding:4px 8px">${tr(`Jump to source (line ${selectedAmbient.line})`, `跳转到源码 (行 ${selectedAmbient.line})`)}</button></div></div>`;
        panel.innerHTML = html;
        panel.querySelectorAll<HTMLButtonElement>('.btn-jump-to-line').forEach(btn => {
            btn.addEventListener('click', () => {
                const line = parseInt(btn.getAttribute('data-jump-line') ?? '0');
                if (line > 0) vscode.postMessage({ command: 'goToLine', line });
            });
        });
        return;
    }
    if (!selectedBody) {
        panel.innerHTML = `<div class="empty-state">${tr('Select a body to edit properties', '选择一个天体以编辑属性')}</div>`;
        return;
    }

    const body = selectedBody;
    const pc = getPlanetColor(body.planetClass);
    const typeNames: Record<string, string> = { star: tr('Star', '恒星'), planet: tr('Planet', '行星'), moon: tr('Moon', '卫星') };

    let html = `<div class="mode-callout">${editMode
        ? tr('Edit mode is active. Drag the body to change its orbit or edit values below.', '编辑模式已启用。可拖动天体修改轨道，或编辑下方属性。')
        : tr('Preview mode protects the document. Switch to Edit to change these values.', '预览模式不会修改文档。切换到“编辑”后可更改这些值。')
    }</div>`;

    // Type badge
    html += `<div style="margin-bottom:12px">`;
    html += `<span class="prop-badge ${body.bodyType}">${typeNames[body.bodyType]}</span>`;
    if (body.homePlanet || body.startingPlanet) {
        html += ` <span class="prop-badge home">${tr('Home', '母星')}</span>`;
    }
    html += `</div>`;

    // Basic info
    html += `<div class="prop-group">`;
    html += `<div class="prop-group-title">${tr('Basic info', '基本信息')}</div>`;
    if (body.name) {
        html += propRow(tr('Name', '名称'), `<input class="prop-input" type="text" value="${body.name}" title="${getLoc(body.name)}" data-prop="name" data-line="${body.line}" style="width:120px;text-align:left" />`);
    }
    html += propRow(tr('Planet class', '星球类型'), `<span class="prop-value" style="color:${getBodyColor(body, allSystems[currentSystemIndex]?.starClass ?? '')}" title="${body.planetClass}">${getLoc(body.planetClass, pc.name)}</span>`);
    html += propRow(tr('Class code', '类型代码'), `<div class="class-picker" style="position:relative;flex:1;min-width:0"><input class="prop-input" id="class-search" type="text" value="${body.planetClass}" data-prop="class" data-line="${body.line}" autocomplete="off" style="width:100%;text-align:left" /></div>`);
    html += `</div>`;

    // Orbit
    html += `<div class="prop-group">`;
    html += `<div class="prop-group-title">${tr('Orbit parameters', '轨道参数')}</div>`;
    html += propRowVOR(tr('Orbit distance', '轨道距离'), 'orbit_distance', body.orbitDistance, body.line);
    html += propRowVOR(tr('Orbit angle', '轨道角度'), 'orbit_angle', body.orbitAngle, body.line);
    if (body.changeOrbit !== 0) {
        html += propRow(tr('Orbit offset', '轨道偏移'), `<input class="prop-input" type="number" value="${body.changeOrbit}" data-prop="change_orbit" data-line="${body.line}" />`);
    }
    html += `</div>`;

    // Size
    html += `<div class="prop-group">`;
    html += `<div class="prop-group-title">${tr('Size and count', '大小与计数')}</div>`;
    html += propRowVOR(tr('Size', '大小'), 'size', body.size, body.line);
    html += propRowVOR(tr('Count', '数量'), 'count', body.count, body.line);
    html += propRow(tr('Planet ring', '行星环'), `<select class="prop-select" data-prop="has_ring" data-line="${body.line}"><option value="no" ${!body.hasRing ? 'selected' : ''}>${tr('No', '否')}</option><option value="yes" ${body.hasRing ? 'selected' : ''}>${tr('Yes', '是')}</option></select>`);
    html += `</div>`;

    // Actions
    html += `<div class="prop-group">`;
    html += `<div class="prop-group-title">${tr('Actions', '操作')}</div>`;
    html += `<div class="prop-row"><button class="prop-input btn-jump-to-line" data-jump-line="${body.line}" style="width:100%;text-align:center;cursor:pointer;padding:4px 8px">${tr(`Jump to source (line ${body.line})`, `跳转到源码 (行 ${body.line})`)}</button></div>`;
    if (editMode) {
        html += `<div class="prop-row" style="justify-content:center;margin-top:4px"><span style="font-size:10px;color:var(--text-muted)">${svgIcon('lightbulb')} ${tr('Right-click the canvas to add a planet', '右键画布可添加新行星')}</span></div>`;
    }
    html += `</div>`;

    panel.innerHTML = html;

    panel.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-prop]').forEach(control => {
        control.disabled = !editMode;
        control.setAttribute('aria-readonly', String(!editMode));
    });

    // Bind events
    panel.querySelectorAll<HTMLInputElement>('.prop-input[data-prop]').forEach(input => {
        const handler = () => {
            const prop = input.getAttribute('data-prop')!;
            const line = parseInt(input.getAttribute('data-line')!);
            let value: string | number = input.value;
            if (input.type === 'number') value = parseFloat(input.value);
            setEditStatus(tr('Applying...', '正在应用...'));
            vscode.postMessage({
                command: 'updateProperty',
                line,
                property: prop,
                value,
                valueType: 'fixed',
            });
        };
        input.addEventListener('change', handler);
        input.addEventListener('keydown', (e) => { if (e.key === 'Enter') handler(); });
    });

    panel.querySelectorAll<HTMLSelectElement>('.prop-select[data-prop]').forEach(select => {
        select.addEventListener('change', () => {
            const prop = select.getAttribute('data-prop')!;
            const line = parseInt(select.getAttribute('data-line')!);
            setEditStatus(tr('Applying...', '正在应用...'));
            vscode.postMessage({
                command: 'updateProperty',
                line,
                property: prop,
                value: select.value,
                valueType: 'fixed',
            });
        });
    });

    panel.querySelectorAll<HTMLInputElement>('.vor-input').forEach(input => {
        const handler = () => {
            const prop = input.getAttribute('data-prop')!;
            const line = parseInt(input.getAttribute('data-line')!);
            const vorType = input.getAttribute('data-vor-type') as 'min' | 'max' | 'value';
            const otherInput = panel.querySelector<HTMLInputElement>(`.vor-input[data-prop="${prop}"][data-line="${line}"][data-vor-type="${vorType === 'min' ? 'max' : 'min'}"]`);
            // Stellaris system radius limit: orbit_distance values may not exceed MAX_ORBIT_DISTANCE
            const clampOrbit = (v: number) => prop === 'orbit_distance' ? Math.min(MAX_ORBIT_DISTANCE, v) : v;

            if (vorType === 'value') {
                const value = clampOrbit(parseFloat(input.value) || 0);
                input.value = String(value);
                setEditStatus(tr('Applying...', '正在应用...'));
                vscode.postMessage({
                    command: 'updateProperty',
                    line,
                    property: prop,
                    value,
                    valueType: 'fixed',
                });
            } else {
                const rawSelf = clampOrbit(parseFloat(input.value) || 0);
                input.value = String(rawSelf);
                const min = vorType === 'min' ? rawSelf : clampOrbit(parseFloat(otherInput?.value ?? '0') || 0);
                const max = vorType === 'max' ? rawSelf : clampOrbit(parseFloat(otherInput?.value ?? '0') || 0);
                setEditStatus(tr('Applying...', '正在应用...'));
                vscode.postMessage({
                    command: 'updateProperty',
                    line,
                    property: prop,
                    value: { min, max },
                    valueType: 'range',
                });
            }
        };
        input.addEventListener('change', handler);
        input.addEventListener('keydown', (e) => { if (e.key === 'Enter') handler(); });
    });

    // Jump-to-line buttons (cannot use inline onclick due to CSP)
    panel.querySelectorAll<HTMLButtonElement>('.btn-jump-to-line').forEach(btn => {
        btn.addEventListener('click', () => {
            const line = parseInt(btn.getAttribute('data-jump-line') ?? '0');
            if (line > 0) vscode.postMessage({ command: 'goToLine', line });
        });
    });

    // Planet class autocomplete
    const classInput = panel.querySelector<HTMLInputElement>('#class-search');
    if (classInput) {
        const hardcoded = Object.keys(PLANET_COLORS);
        const dynamic = dynamicClasses.map(c => c.name).filter(n => !hardcoded.includes(n));
        const allClasses = [...hardcoded, ...dynamic].filter(c => !c.startsWith('sc_'));
        setupClassAutocomplete(classInput, allClasses);
    }
}

function propRow(label: string, valueHtml: string): string {
    return `<div class="prop-row"><span class="prop-label">${label}</span>${valueHtml}</div>`;
}

/** Autocomplete dropdown for planet class input */
function setupClassAutocomplete(inputEl: HTMLInputElement, dataSource: string[]) {
    let dropdown = document.getElementById('class-dropdown') as HTMLElement;
    if (!dropdown) {
        dropdown = document.createElement('div');
        dropdown.id = 'class-dropdown';
        Object.assign(dropdown.style, {
            position: 'fixed', zIndex: '10000',
            background: 'var(--bg-surface, #252525)', border: '1px solid var(--border, #555)',
            borderRadius: '4px', maxHeight: '200px', overflowY: 'auto',
            boxShadow: '0 4px 12px rgba(0,0,0,0.4)', fontSize: '12px',
            display: 'none',
        });
        document.body.appendChild(dropdown);
    }
    let ddIndex = -1;

    const hideDD = () => { dropdown.style.display = 'none'; };
    const isHidden = () => dropdown.style.display === 'none';

    const positionDropdown = () => {
        const rect = inputEl.getBoundingClientRect();
        dropdown.style.top = `${rect.bottom + 2}px`;
        dropdown.style.left = `${rect.left}px`;
        dropdown.style.width = `${Math.max(rect.width, 200)}px`;
    };

    const showDropdown = (query: string) => {
        const q = query.toLowerCase();
        const matches = q
            ? dataSource.filter(s => s.toLowerCase().includes(q)).slice(0, 50)
            : dataSource.slice(0, 50);
        if (matches.length === 0) { hideDD(); return; }
        
        // Grouping
        const starGroup = tr('Stars', '恒星 (Stars)');
        const habitableGroup = tr('Habitable', '宜居星球 (Habitable)');
        const ringworldGroup = tr('Ringworld', '环世界 (Ringworld)');
        const otherGroup = tr('Other', '其他 (Other)');
        const groups: Record<string, string[]> = {
            [starGroup]: [],
            [habitableGroup]: [],
            [ringworldGroup]: [],
            [otherGroup]: []
        };
        for (const cls of matches) {
            if (STAR_COLORS[cls] || cls.includes('star')) groups[starGroup]!.push(cls);
            else if (cls.includes('ringworld') || dynamicClasses.find(c => c.name === cls)?.isRingWorld) groups[ringworldGroup]!.push(cls);
            else if (['ideal_planet_class', 'pc_continental', 'pc_ocean', 'pc_tropical', 'pc_arid', 'pc_desert', 'pc_savannah', 'pc_alpine', 'pc_arctic', 'pc_tundra', 'pc_gaia', 'pc_relic'].includes(cls)) groups[habitableGroup]!.push(cls);
            else groups[otherGroup]!.push(cls);
        }

        ddIndex = -1;
        let html = '';
        const flatMatches: string[] = [];
            for (const [gName, gItems] of Object.entries(groups)) {
                if (gItems.length === 0) continue;
                html += `<div style="padding:4px 8px;font-size:11px;font-weight:bold;color:var(--text-muted,#888);background:var(--vscode-editor-inactiveSelectionBackground,rgba(100,100,100,0.2))">${gName}</div>`;
                for (const s of gItems) {
                    flatMatches.push(s);
                    const pc = getPlanetColor(s);
                    const dynamic = dynamicClasses.find(c => c.name === s);
                    let iconName = dynamic?.iconLarge;
                    if (!iconName || !planetIcons[iconName]) {
                        iconName = dynamic?.icon;
                    }
                    if (s === 'ideal_planet_class') {
                        iconName = planetIcons['GFX_planet_type_gaia_big'] ? 'GFX_planet_type_gaia_big' : 'GFX_planet_type_gaia';
                    }
                    const iconInfo = iconName ? planetIcons[iconName] : undefined;
                    
                    let iconHtml = `<span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${pc.fill};margin-right:6px;vertical-align:middle"></span>`;
                    if (iconInfo && iconInfo.uri) {
                        if (iconInfo.noOfFrames && iconInfo.frame && iconInfo.noOfFrames > 1) {
                            const fwPercent = 100 * iconInfo.noOfFrames;
                            const bgPosX = (iconInfo.frame - 1) * (100 / (iconInfo.noOfFrames - 1));
                            iconHtml = `<div style="display:inline-block;width:16px;height:16px;vertical-align:middle;margin-right:6px;background-image:url('${iconInfo.uri}');background-size:${fwPercent}% 100%;background-position:${bgPosX}% 0"></div>`;
                        } else {
                            iconHtml = `<img src="${iconInfo.uri}" style="display:inline-block;width:16px;height:16px;vertical-align:middle;margin-right:6px">`;
                        }
                    }
                    const label = `${iconHtml}<span style="vertical-align:middle;font-size:13px">${getLoc(s, pc.name || s)}</span> <span style="color:var(--text-muted,#888);font-size:11px;vertical-align:middle;margin-left:4px">${s}</span>`;
                    html += `<div class="class-option" data-value="${s}" style="padding:6px 8px;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${label}</div>`;
                }
            }
            dropdown.innerHTML = html;
            positionDropdown();
            dropdown.style.display = 'block';
            dropdown.querySelectorAll('.class-option').forEach((opt, i) => {
                (opt as HTMLElement).addEventListener('mousedown', (e) => {
                    e.preventDefault();
                    inputEl.value = flatMatches[i]!;
                hideDD();
                inputEl.dispatchEvent(new Event('change'));
            });
            (opt as HTMLElement).addEventListener('mouseenter', () => {
                dropdown.querySelectorAll('.class-option').forEach(o => (o as HTMLElement).style.background = '');
                (opt as HTMLElement).style.background = 'var(--accent, #0078d4)';
                ddIndex = i;
            });
            (opt as HTMLElement).addEventListener('mouseleave', () => {
                (opt as HTMLElement).style.background = '';
            });
        });
    };

    inputEl.addEventListener('input', () => showDropdown(inputEl.value));
    inputEl.addEventListener('focus', () => showDropdown(inputEl.value));
    inputEl.addEventListener('blur', () => setTimeout(hideDD, 150));
    // Close dropdown when clicking anywhere outside
    document.addEventListener('pointerdown', (e: PointerEvent) => {
        if (!dropdown.contains(e.target as Node) && e.target !== inputEl && !isHidden()) {
            hideDD();
        }
    });
    inputEl.addEventListener('keydown', (e) => {
        const items = dropdown.querySelectorAll('.class-option');
        if (items.length === 0 || isHidden()) return;
        if (e.key === 'ArrowDown') {
            e.preventDefault(); ddIndex = Math.min(ddIndex + 1, items.length - 1);
        } else if (e.key === 'ArrowUp') {
            e.preventDefault(); ddIndex = Math.max(ddIndex - 1, 0);
        } else if (e.key === 'Enter' && ddIndex >= 0) {
            e.preventDefault();
            inputEl.value = (items[ddIndex]! as HTMLElement).getAttribute('data-value')!;
            hideDD();
            inputEl.dispatchEvent(new Event('change'));
            return;
        } else if (e.key === 'Escape') {
            hideDD(); return;
        } else return;
        items.forEach((it, i) => {
            (it as HTMLElement).style.background = i === ddIndex ? 'var(--accent, #0078d4)' : '';
        });
        if (ddIndex >= 0) items[ddIndex]!.scrollIntoView({ block: 'nearest' });
    });
}

function propRowVOR(label: string, prop: string, vor: ValueOrRange, line: number): string {
    if (vor.type === 'fixed') {
        return propRow(label, `<input class="prop-input vor-input" type="number" value="${vor.value ?? 0}" data-prop="${prop}" data-line="${line}" data-vor-type="value" />`);
    } else if (vor.type === 'range') {
        return propRow(label,
            `<span style="font-size:10px;color:var(--text-muted)">min</span>` +
            `<input class="prop-input vor-input" type="number" value="${vor.min}" data-prop="${prop}" data-line="${line}" data-vor-type="min" style="width:50px" />` +
            `<span style="font-size:10px;color:var(--text-muted)">max</span>` +
            `<input class="prop-input vor-input" type="number" value="${vor.max}" data-prop="${prop}" data-line="${line}" data-vor-type="max" style="width:50px" />`
        );
    } else {
        return propRow(label, `<span class="prop-value" style="color:var(--accent)">random</span>`);
    }
}

// ─── Global function for inline onclick ─────────────────────────────────────

(window as any).jumpToLine = (line: number) => {
    vscode.postMessage({ command: 'goToLine', line });
};

// ─── Message Handler ────────────────────────────────────────────────────────

window.addEventListener('message', (event) => {
    const msg = event.data;
    if (msg.command === 'documentState') {
        applyDocumentState(msg.state, msg.dirty, msg.message);
        return;
    }
    if (msg.command === 'environments') {
        const env = msg as EnvironmentsMessage;
        envUi?.setPresets(env.presets ?? []);
        ensure3DView()?.setEnvironments(env.presets ?? [], env.workerUri);
        return;
    }
    if (msg.command === 'systemAssets') {
        const payload = msg as SolarSystemAssetsMessage;
        if (payload.requestId !== assetRequestId || payload.systemIndex !== currentSystemIndex) return;
        currentAssets = payload.assets ?? {};
        solar3d?.updateAssets(currentAssets, payload.particleEffects, payload.particleTextures);
        if (payload.budgetTruncated && workspaceMode === '3d') {
            setStatusBadge3D(tr('3D (partial: size cap)', '3D（部分模型已达体积上限）'));
        }
        return;
    }
    if (msg.command === 'render') {
        const isFirstRender = allSystems.length === 0;
        allSystems = msg.data;
        beltParticleCache.clear();
        dynamicClasses = msg.dynamicClasses || [];
        portraits = msg.portraits || {};
        planetIcons = msg.planetIcons || {};
        objectDefs = msg.objectDefs || null;
        if (msg.locDict) locDict = msg.locDict;
        buildContextMenu();
        
        document.getElementById('title')!.textContent = msg.fileName;

        // Update system selector
        const select = document.getElementById('system-select') as HTMLSelectElement;
        select.innerHTML = '';
        allSystems.forEach((sys, i) => {
            const opt = document.createElement('option');
            opt.value = String(i);
            opt.textContent = sys.displayName || sys.key;
            select.appendChild(opt);
        });

        // Select current system
        if (currentSystemIndex >= allSystems.length) currentSystemIndex = 0;
        select.value = String(currentSystemIndex);

        // Try to preserve selected body across re-renders
        if (selectedBody) {
            const system = allSystems[currentSystemIndex];
            if (system) {
                const found = findBodyByLine(system.bodies, selectedBody.line);
                selectedBody = found;
            } else {
                selectedBody = null;
            }
        }

        updateInfoPanel();
        updatePropertiesPanel();
        updateCommandState();
        if (msg.documentState) {
            applyDocumentState(msg.documentState.state, msg.documentState.dirty);
        }

        if (workspaceMode === '3d') {
            const view = ensure3DView();
            view?.setActive(true);
            view?.setSystem(allSystems[currentSystemIndex] ?? null, objectDefs, currentAssets, isFirstRender);
        }
        requestCurrentSystemAssets();

        if (isFirstRender) {
            resizeCanvas();
            requestAnimationFrame(() => {
                fitToView(false);
            });
        } else {
            scheduleRender();
        }
    }
});

// ─── Context Menu Builder ──────────────────────────────────────────────────

function buildContextMenu() {
    const hardcoded = Object.keys(PLANET_COLORS);
    const dynamic = dynamicClasses.map(c => c.name).filter(n => !hardcoded.includes(n));
    const allClasses = [...hardcoded, ...dynamic].filter(c => !c.startsWith('sc_'));

    // Group classes
    const starGroup = tr('Stars', '恒星 (Stars)');
    const habitableGroup = tr('Habitable', '宜居星球 (Habitable)');
    const otherGroup = tr('Other', '其他 (Other)');
    const groups: Record<string, string[]> = {
        [starGroup]: [],
        [habitableGroup]: [],
        [otherGroup]: []
    };

    for (const cls of allClasses) {
        // Skip ringworld from standard groups, they have their own direct button
        if (cls.includes('ringworld') || dynamicClasses.find(c => c.name === cls)?.isRingWorld) continue;

        if (STAR_COLORS[cls] || cls.includes('star')) groups[starGroup]!.push(cls);
        else if (['ideal_planet_class', 'pc_continental', 'pc_ocean', 'pc_tropical', 'pc_arid', 'pc_desert', 'pc_savannah', 'pc_alpine', 'pc_arctic', 'pc_tundra', 'pc_gaia', 'pc_relic'].includes(cls)) groups[habitableGroup]!.push(cls);
        else groups[otherGroup]!.push(cls);
    }

    const buildHTML = (actionPrefix: string) => {
        let html = '';
        for (const [gName, gItems] of Object.entries(groups)) {
            if (gItems.length === 0) continue;
            // Use details for expandable groups to save space
            html += `<details open style="margin-bottom: 6px; padding-left: 8px;">`;
            html += `<summary style="cursor:pointer;font-size:11px;color:var(--text-muted);padding:4px 2px;user-select:none;outline:none;"><b>${gName}</b></summary>`;
            for (const cls of gItems) {
                const pc = getPlanetColor(cls);
                const dynamic = dynamicClasses.find(c => c.name === cls);
                let iconName = dynamic?.iconLarge;
                if (!iconName || !planetIcons[iconName]) {
                    iconName = dynamic?.icon;
                }
                if (cls === 'ideal_planet_class') {
                    iconName = planetIcons['GFX_planet_type_gaia_big'] ? 'GFX_planet_type_gaia_big' : 'GFX_planet_type_gaia';
                }
                const iconInfo = iconName ? planetIcons[iconName] : undefined;
                
                let iconHtml = `<span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${pc.fill};margin-right:6px;vertical-align:middle"></span>`;
                if (iconInfo && iconInfo.uri) {
                    if (iconInfo.noOfFrames && iconInfo.frame && iconInfo.noOfFrames > 1) {
                        const fwPercent = 100 * iconInfo.noOfFrames;
                        const bgPosX = (iconInfo.frame - 1) * (100 / (iconInfo.noOfFrames - 1));
                        iconHtml = `<div style="display:inline-block;width:16px;height:16px;vertical-align:middle;margin-right:6px;background-image:url('${iconInfo.uri}');background-size:${fwPercent}% 100%;background-position:${bgPosX}% 0"></div>`;
                    } else {
                        iconHtml = `<img src="${iconInfo.uri}" style="display:inline-block;width:16px;height:16px;vertical-align:middle;margin-right:6px">`;
                    }
                }
                html += `<button data-action="${actionPrefix}" data-class="${cls}">`;
                html += `${iconHtml}<span style="vertical-align:middle;font-size:13px">${getLoc(cls, pc.name || cls)}</span> <span style="color:var(--text-muted,#888);font-size:11px;vertical-align:middle;margin-left:4px">${cls}</span>`;
                html += `</button>`;
            }
            html += `</details>`;
        }
        return html;
    };

    const ctxPlanets = document.querySelector('#ctx-planets .ctx-content');
    if (ctxPlanets) ctxPlanets.innerHTML = buildHTML('add');

    const ctxMoons = document.querySelector('#ctx-moons .ctx-content');
    if (ctxMoons) ctxMoons.innerHTML = buildHTML('moon');

    const ctxSibling = document.querySelector('#ctx-sibling .ctx-content');
    if (ctxSibling) ctxSibling.innerHTML = buildHTML('sib');
}

// ─── Image Cache ─────────────────────────────────────────────────────────────

const iconImageCache = new Map<string, HTMLImageElement>();
function getCachedIcon(uri: string): HTMLImageElement {
    if (iconImageCache.has(uri)) return iconImageCache.get(uri)!;
    const img = new Image();
    img.src = uri;
    iconImageCache.set(uri, img);
    return img;
}

// ─── Init ────────────────────────────────────────────────────────────────────

setupControls();
resizeCanvas();
