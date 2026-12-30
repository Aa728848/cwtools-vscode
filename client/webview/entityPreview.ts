/**
 * Entity Preview — Three.js Webview Renderer
 *
 * Renders PDX entity models in a VS Code webview using Three.js.
 * Handles mesh loading via Web Worker, DDS texture decoding, PBR material
 * pipeline, and interactive orbit camera controls.
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { parsePdxMesh, parsePdxAnim, type ParsedMeshFile, type ParsedAnimation } from './pdxMeshParser';
import {
    childStateTarget, chooseStateVariant, mappedChildState, stateSpeed, stateStartTime, type AttachStateData,
} from './attachState';
import { pdxFlagColorLightingFragment } from './pdxShaders';
import { advanceShaderTime, clearAnimatables } from './shaderAnimation';
import {
    EntityTextureCache, applyLocatorTransform, applyScriptLocatorTransform, buildGeometry,
    buildSkeletonFromParsedBones, createPlaceholderMaterial, decodeModelBase64, resolveSubmeshTextures, scaleFloat32Array,
    upgradeSubmeshMaterial as upgradeEntityMaterial, type ResolvedMeshSetting, type ResolvedTextures,
} from './entityModelRuntime';
import { submeshIsSkinned } from './meshSkinning';
import { Icons } from './svgIcons';
import {
    applyLocatorTransformDelta,
    buildSpecialDuplicateTransforms,
    generateDuplicateLocatorNames,
    getLocatorTransformDelta,
    type LocatorTransform,
    type LocatorTransformDelta,
    type LocatorVector3,
} from './locatorDuplicate';
import {
    applySelfRotationDeltaToLocalTransform,
    applyWorldDeltaToLocalTransform,
    getSelectionWorldCenter,
} from './locatorMultiTransform';
import {
    getLocatorRotationDegrees,
    pdxScriptEuler,
    setLocatorRotationDegrees,
    toPdxScriptRotation,
} from './pdxLocatorRotation';
import { SkyboxEnvironment } from './skyboxEnvironment';
import { EnvironmentUi, DEFAULT_ENV_STATE, type EnvironmentUiState } from './environmentUi';
import type { EnvironmentsMessage } from './environmentTypes';
import { ParticleEffectSimulation } from './particleSimulation';
import { ParticleRenderer } from './particleRenderer';
import { composeParticleAttachmentMatrix } from './particleAttachmentTransform';
import type { ParticleEffect, ParticleTexturePayload } from './particleTypes';

// ── VS Code API ──────────────────────────────────────────────────────────────

declare function acquireVsCodeApi(): { postMessage(msg: unknown): void; getState(): unknown; setState(s: unknown): void };
const vscode = acquireVsCodeApi();


// ── i18n ─────────────────────────────────────────────────────────────────────

const locale = document.body.dataset.locale ?? 'en';
const isChinese = locale.startsWith('zh');

const i18n: Record<string, { en: string; zh: string }> = {
    title:          { en: 'Entity Preview',               zh: '实体预览' },
    focus:          { en: 'Focus (F)',                     zh: '聚焦 (F)' },
    wireframe:      { en: 'Wireframe',                     zh: '线框' },
    locators:       { en: 'Locators',                      zh: '定位器' },
    worldAxes:      { en: 'World axes',                    zh: '世界坐标轴' },
    disableNormals: { en: 'Disable Normals',               zh: '禁用法线' },
    bones:          { en: 'Bones',                          zh: '骨骼' },
    loading:        { en: 'Loading...',                     zh: '加载中...' },
    noEntity:       { en: 'No entity loaded',              zh: '未加载实体' },
    openHint:       { en: 'Open a .asset file and click preview', zh: '打开 .asset 文件并点击预览按钮' },
    apply:          { en: 'Apply',                         zh: '应用' },
    reset:          { en: 'Reset',                         zh: '重置' },
    transformHint:  { en: 'Click locator to select · W Translate · E Rotate', zh: '点击定位器选中 · W 移动 · E 旋转' },
    translateBtn:   { en: 'Translate (W)',                 zh: '移动 (W)' },
    rotateBtn:      { en: 'Rotate (E)',                    zh: '旋转 (E)' },
};

function applyI18n() {
    document.querySelectorAll<HTMLElement>('[data-i18n]').forEach(el => {
        const key = el.dataset.i18n!;
        const entry = i18n[key];
        if (entry) {
            el.textContent = isChinese ? entry.zh : entry.en;
        }
    });
    document.querySelectorAll<HTMLElement>('[data-i18n-title]').forEach(el => {
        const key = el.dataset.i18nTitle!;
        const entry = i18n[key];
        if (entry) {
            el.title = isChinese ? entry.zh : entry.en;
        }
    });
}

applyI18n();



interface EntityGameData {
    bloomFactor?: number;
    uvAnimationSpeed?: number;
    uvAnimationDirection?: [number, number];
    dissolveOnDeath?: number;
}

interface AttachData {
    locatorName: string;
    entityName: string;
    meshBase64?: string;
    resolvedMeshSettings: ResolvedMeshSetting[];
    textureMap: Record<string, string>;
    scale?: number;
    meshScale?: number;
    locators: Array<{
        name: string;
        position?: [number, number, number];
        rotation?: [number, number, number];
        scale?: number;
        parentJoint?: string | null;
    }>;
    attachData?: AttachData[];
    defaultState?: string;
    getStateFromParent?: boolean;
    group?: string;
    playbackRate?: number;
    states?: EntityStateData[];
    gameData?: EntityGameData | null;
    animations?: Array<{ stateName: string; animName: string; animBase64: string }>;
}

interface EntityData {
    name: string;
    pdxmesh?: string;
    scale?: number;
    meshScale?: number;
    resolvedMeshSettings?: ResolvedMeshSetting[];
    textureMap?: Record<string, string>;  // relative path → webview URI
    locators?: Array<{
        name: string;
        position?: [number, number, number];
        rotation?: [number, number, number];
        scale?: number;
        parentJoint?: string | null;
    }>;
    attaches?: Array<{ locatorName: string; entityName: string }>;
    states?: EntityStateData[];
    defaultState?: string;
    gameData?: EntityGameData | null;
    planetClasses?: Array<{
        key: string;
        entityScale: number;
        atmosphereColor?: [number, number, number];
        atmosphereIntensity?: number;
        atmosphereWidth?: number;
        planetSizeMin?: number;
        planetSizeMax?: number;
    }>;
    planetClassKey?: string | null;
    starClassWorld?: string | null;
    attachData?: AttachData[];
}

interface StateParticleEventData {
    kind: 'event' | 'start_event';
    time: number;
    node?: string;
    particle: string;
    keepParticle?: boolean;
    triggerOnce?: boolean;
    useParentNodes?: boolean;
}

interface EntityStateData extends AttachStateData {
    particleEvents?: StateParticleEventData[];
}

interface RenderMessage {
    command: 'render';
    entity: EntityData;
    meshBase64?: string;  // base64-encoded .mesh binary
    animations?: Array<{ stateName: string; animName: string; animBase64: string }>;
    particleEffects?: Record<string, ParticleEffect>;
    particleTextures?: Record<string, ParticleTexturePayload>;
    unresolvedParticles?: string[];
    fileName: string;
}

// ── DOM Elements ─────────────────────────────────────────────────────────────

const toolbar = document.getElementById('toolbar')!;
const canvasContainer = document.getElementById('canvas-container')!;
const loadingOverlay = document.getElementById('loading-overlay')!;
const progressText = loadingOverlay.querySelector('.progress-text') as HTMLElement;
const progressBarFill = loadingOverlay.querySelector('.progress-bar-fill') as HTMLElement;
const infoPanel = document.getElementById('info-panel')!;
const entityTree = document.getElementById('entity-tree')!;
const errorBanner = document.getElementById('error-banner')!;
const emptyState = document.getElementById('empty-state')!;
const propsPanel = document.getElementById('properties-panel')!;
const propsName = document.getElementById('props-locator-name')!;
const propsSource = document.getElementById('props-locator-source')!;
const transformHint = document.getElementById('transform-hint')!;
const previewModeButton = document.getElementById('btn-preview') as HTMLButtonElement;
const editModeButton = document.getElementById('btn-edit') as HTMLButtonElement;
const saveButton = document.getElementById('btn-save') as HTMLButtonElement;
const discardDraftsButton = document.getElementById('btn-discard-drafts') as HTMLButtonElement;
const editSaveState = document.getElementById('edit-save-state')!;
const draftSummary = document.getElementById('draft-summary')!;
const draftSummaryLabel = document.getElementById('draft-summary-label')!;
const draftSummaryFiles = document.getElementById('draft-summary-files')!;

// Toolbar controls
const entityNameEl = toolbar.querySelector('.entity-name') as HTMLElement;
const wireframeToggle = document.getElementById('chk-wireframe') as HTMLInputElement;
const locatorToggle = document.getElementById('chk-locators') as HTMLInputElement;
const worldAxesToggle = document.getElementById('chk-world-axes') as HTMLInputElement;
const meshLocatorToggle = document.getElementById('chk-mesh-locators') as HTMLInputElement;
const gridSnapToggle = document.getElementById('chk-grid-snap') as HTMLInputElement;
const rotationSnapToggle = document.getElementById('chk-rotation-snap') as HTMLInputElement;
const moveSnapStep = document.getElementById('move-snap-step') as HTMLInputElement;
const rotationSnapStep = document.getElementById('rotation-snap-step') as HTMLInputElement;
const transformSpaceSelect = document.getElementById('sel-transform-space') as HTMLSelectElement;
const multiRotationModeSelect = document.getElementById('sel-multi-rotation-mode') as HTMLSelectElement;
const vertexSnapToggle = document.getElementById('chk-vertex-snap') as HTMLInputElement;
const normalToggle = document.getElementById('chk-normals') as HTMLInputElement;
const bonesToggle = document.getElementById('chk-bones') as HTMLInputElement;
const flagColorSelect = document.getElementById('sel-flag-color') as HTMLSelectElement;

const FLAG_COLOR_PRESETS = {
    red: 0xff4d4d,
    green: 0x4dff70,
    blue: 0x4d7dff,
    yellow: 0xffd84d,
    orange: 0xff8a3d,
    purple: 0xb05cff,
    cyan: 0x38d9e6,
    white: 0xffffff,
} as const;
type FlagColorPreset = keyof typeof FLAG_COLOR_PRESETS;
const DEFAULT_FLAG_COLOR: FlagColorPreset = 'red';
const flagColorUniform = { value: new THREE.Color(FLAG_COLOR_PRESETS[DEFAULT_FLAG_COLOR]) };

function isFlagColorPreset(value: string): value is FlagColorPreset {
    return Object.prototype.hasOwnProperty.call(FLAG_COLOR_PRESETS, value);
}

// Property inputs
const propPx = document.getElementById('prop-px') as HTMLInputElement;
const propPy = document.getElementById('prop-py') as HTMLInputElement;
const propPz = document.getElementById('prop-pz') as HTMLInputElement;
const propRx = document.getElementById('prop-rx') as HTMLInputElement;
const propRy = document.getElementById('prop-ry') as HTMLInputElement;
const propRz = document.getElementById('prop-rz') as HTMLInputElement;
const propAttachEntity = document.getElementById('prop-attach-entity') as HTMLInputElement;
const propLocatorRename = document.getElementById('prop-locator-rename') as HTMLInputElement;
const propAutocompleteList = document.getElementById('prop-autocomplete-list')!;
const attachDiagnostic = document.getElementById('attach-diagnostic')!;

// Context menu & add-locator panel
const contextMenu = document.getElementById('context-menu')!;
const addLocatorPanel = document.getElementById('add-locator-panel')!;
const addLocName = document.getElementById('add-loc-name') as HTMLInputElement;
const addLocEntity = document.getElementById('add-loc-entity') as HTMLInputElement;
const autocompleteList = document.getElementById('autocomplete-list')!;
const specialDuplicatePanel = document.getElementById('special-duplicate-panel')!;
const duplicateSourceName = document.getElementById('duplicate-source-name')!;
const duplicateCopies = document.getElementById('duplicate-copies') as HTMLInputElement;
const duplicateTx = document.getElementById('duplicate-tx') as HTMLInputElement;
const duplicateTy = document.getElementById('duplicate-ty') as HTMLInputElement;
const duplicateTz = document.getElementById('duplicate-tz') as HTMLInputElement;
const duplicateRx = document.getElementById('duplicate-rx') as HTMLInputElement;
const duplicateRy = document.getElementById('duplicate-ry') as HTMLInputElement;
const duplicateRz = document.getElementById('duplicate-rz') as HTMLInputElement;
const duplicateOrbit = document.getElementById('duplicate-orbit') as HTMLInputElement;
const duplicatePreview = document.getElementById('duplicate-preview')!;
const selectionMarquee = document.getElementById('selection-marquee')!;
const locatorSelectionActions = document.getElementById('locator-selection-actions')!;
const locatorSelectionCount = document.getElementById('locator-selection-count')!;
const hideSelectedLocatorsButton = document.getElementById('btn-hide-selected-locators') as HTMLButtonElement;
const deleteSelectedLocatorsButton = document.getElementById('btn-delete-selected-locators') as HTMLButtonElement;
const sidebarResize = document.getElementById('sidebar-resize')!;
const orientationAxisElements = (['x', 'y', 'z'] as const).map(axis => {
    const group = document.getElementById(`orientation-axis-${axis}`)!;
    return {
        group,
        line: group.querySelector('line') as SVGLineElement,
        dot: group.querySelector('circle') as SVGCircleElement,
        label: group.querySelector('text') as SVGTextElement,
    };
});

// Cached entity names for autocomplete
let cachedEntityNames: string[] = [];
// Right-click 3D world position for "Add Locator" context menu
let contextMenuWorldPos: THREE.Vector3 | null = null;
// Timestamp guard to prevent context menu from being immediately dismissed
let contextMenuOpenTime = 0;

// ── Three.js Setup ───────────────────────────────────────────────────────────

let renderer: THREE.WebGLRenderer;
let scene: THREE.Scene;
let camera: THREE.PerspectiveCamera;
let controls: OrbitControls;
let transformCtrl: TransformControls;
let multiTransformPivot: THREE.Object3D;
let currentModel: THREE.Group | null = null;
let locatorHelpers: THREE.Group | null = null;
let worldAxesHelper: THREE.AxesHelper | null = null;
let animationFrameId = 0;
let selectedLocator: THREE.Object3D | null = null;
let selectedLocatorEditable = false;
const selectedLocators = new Set<THREE.Object3D>();
interface MultiTransformSnapshot {
    pivotWorld: THREE.Matrix4;
    objects: Array<{ object: THREE.Object3D; world: THREE.Matrix4 }>;
}
let multiTransformSnapshot: MultiTransformSnapshot | null = null;
let copiedLocatorWorldTransform: THREE.Matrix4 | null = null;
let copiedLocatorTransformName = '';
interface AttachDiagnostic {
    locatorName: string;
    entityName?: string;
    severity: 'warning' | 'error';
    message: string;
}
const attachDiagnostics: AttachDiagnostic[] = [];
let editMode = false;
let documentDirty = false;
let saveInProgress = false;
let lastHiddenLocators: THREE.Object3D[] = [];
let treeSelectionAnchor: THREE.Object3D | null = null;
let duplicateSourceLocator: THREE.Object3D | null = null;
let currentEntity: EntityData | null = null;
let lastParsedMeshFile: ParsedMeshFile | null = null;
let skeletonHelper: THREE.SkeletonHelper | null = null;
// Animation system
let mixer: THREE.AnimationMixer | null = null;
interface ChildMixerEntry {
    mixer: THREE.AnimationMixer;
    clips: Map<string, THREE.AnimationClip>; // animation name or state name → clip
    getStateFromParent: boolean;
    currentAction: THREE.AnimationAction | null;
    states?: EntityStateData[];
    currentStateName?: string;
    /** The exact variant block selected for [currentStateName]. */
    currentStateData?: EntityStateData;
    defaultState?: string;
    currentStateSpeed: number;
    stateClockSeconds: number;
    stateClockLimitSeconds: number;
    attachGroup?: string;
    /** The entity root this entry was mounted under; `propagate_state` maps direct children only. */
    parentEntityRoot: THREE.Object3D;
    /** This entry's own entity root; its states map onto entries mounted under it. */
    entityRoot: THREE.Object3D;
    playbackRate: number;
}
const childMixers: ChildMixerEntry[] = [];
const clock = new THREE.Clock();
const animationClips = new Map<string, THREE.AnimationClip>(); // stateName → clip
let currentAction: THREE.AnimationAction | null = null;
let isAnimPlaying = true;
let animLooping = true;
interface ActiveParticleInstance {
    simulation: ParticleEffectSimulation;
    renderer: ParticleRenderer;
    anchor: THREE.Object3D;
    /** The anchor's matrix at this frame, used to bake non-`local_space` particles at spawn. */
    attachment: THREE.Matrix4;
}
interface ParticleStateRuntime {
    entityRoot: THREE.Object3D;
    states: EntityStateData[];
    stateName?: string;
    events: StateParticleEventData[];
    elapsed: number;
    fired: Set<number>;
    instances: ActiveParticleInstance[];
    playbackRate: number;
    currentStateSpeed: number;
}
const activeParticleInstances: ActiveParticleInstance[] = [];
const particleRuntimes: ParticleStateRuntime[] = [];
let particleEffects: Record<string, ParticleEffect> = {};
let particleTextures: Record<string, ParticleTexturePayload> = {};
let activeEntityState: EntityStateData | undefined;
const MAX_ACTIVE_PARTICLE_INSTANCES = 64;
// Snapshot of selected locator's original position/rotation at selection time
let selectedLocatorSnapshot: { px: number; py: number; pz: number; rx: number; ry: number; rz: number } | null = null;
interface SmartDuplicateState {
    activeObject: THREE.Object3D;
    baseTransform: LocatorTransform;
    step?: LocatorTransformDelta;
    attachEntity?: string;
}
let smartDuplicateState: SmartDuplicateState | null = null;

function renderDocumentState(saved = false): void {
    saveButton.disabled = !documentDirty || saveInProgress;
    discardDraftsButton.disabled = !documentDirty || saveInProgress;
    saveButton.classList.toggle('dirty', documentDirty);
    editSaveState.classList.toggle('dirty', documentDirty && !saveInProgress);
    editSaveState.classList.toggle('saving', saveInProgress);
    editSaveState.classList.toggle('saved', saved && !documentDirty && !saveInProgress);
    editSaveState.textContent = saveInProgress
        ? (isChinese ? '正在保存…' : 'Saving…')
        : documentDirty
            ? (isChinese ? '未保存' : 'Modified')
            : (isChinese ? '已保存' : 'Saved');
}

function renderDraftSummary(files: Array<{ name: string; path?: string; conflict?: boolean; operations?: string[] }>): void {
    draftSummary.classList.toggle('hidden', files.length === 0);
    draftSummaryLabel.textContent = isChinese ? `${files.length} 个相关文件` : `${files.length} file(s)`;
    draftSummaryFiles.innerHTML = '';
    for (const file of files) {
        const item = document.createElement('div');
        item.className = 'draft-file';
        const name = document.createElement('div');
        name.className = 'draft-file-name';
        name.textContent = `${file.conflict ? '⚠ ' : ''}${file.name}`;
        if (file.path) name.title = file.path;
        item.appendChild(name);
        if (file.path) {
            const filePath = document.createElement('div');
            filePath.className = 'draft-file-operation';
            filePath.textContent = file.path;
            item.appendChild(filePath);
        }
        for (const operation of file.operations ?? []) {
            const row = document.createElement('div');
            row.className = 'draft-file-operation';
            row.textContent = `• ${operation}`;
            item.appendChild(row);
        }
        draftSummaryFiles.appendChild(item);
    }
}

function markDocumentModified(): void {
    documentDirty = true;
    renderDocumentState();
}

function setWorkspaceMode(mode: 'preview' | 'edit'): void {
    editMode = mode === 'edit';
    vscode.postMessage({ command: 'setEditMode', editMode });
    document.body.classList.toggle('edit-mode', editMode);
    previewModeButton.classList.toggle('active', !editMode);
    previewModeButton.setAttribute('aria-pressed', String(!editMode));
    editModeButton.classList.toggle('active', editMode);
    editModeButton.setAttribute('aria-pressed', String(editMode));
    hideContextMenu();
    if (!editMode) {
        hideAddLocatorPanel();
        hideSpecialDuplicatePanel(false);
        gridSnapHeld = false;
        vertexSnapHeld = false;
        updateTransformSnapping();
    }
    if (selectedLocator) {
        selectLocator(selectedLocator, isLocatorObjectEditable(selectedLocator), true);
    } else {
        if (editMode && selectedLocators.size > 1) attachMultiTransformPivot();
        else transformCtrl.detach();
        updateLocatorSelectionActions();
    }
}

function requestDocumentSave(): void {
    if (!editMode || !documentDirty || saveInProgress) return;
    saveInProgress = true;
    renderDocumentState();
    vscode.postMessage({ command: 'saveDocument' });
}

// ── Skybox environment system ────────────────────────────────────────────────
let envController: SkyboxEnvironment | null = null;
let envUi: EnvironmentUi | null = null;
const defaultLights: THREE.Light[] = [];
const DEFAULT_SCENE_BG = '#1e1e1e';

function currentEnvMapIntensity(): number {
    return envController?.envMapIntensity ?? 0.4;
}

function persistEnvState(state: EnvironmentUiState): void {
    const prev = (vscode.getState() ?? {}) as Record<string, unknown>;
    vscode.setState({ ...prev, env: state });
}
const raycaster = new THREE.Raycaster();
const mouse = new THREE.Vector2();
const lastPointerNdc = new THREE.Vector2();
let gridSnapHeld = false;
let vertexSnapHeld = false;
let vertexSnapMeshes: THREE.Mesh[] = [];
//Skeleton mounting synchronization list: not directly mounted to the skeleton scene graph to avoid SkinnedMesh double transformation
interface BoneAttachment {
    bone: THREE.Bone;
    group: THREE.Group;
    parentGroup: THREE.Group; //The actual mounted parent node
    entityScale: number;      // The original entity scale of the sub-model, which needs to be retained during synchronization
}
const boneAttachments: BoneAttachment[] = [];
// Pre-allocate vectors/quaternions/matrices to avoid GC pressure per frame
const _baDecompPos = new THREE.Vector3();
const _baDecompQuat = new THREE.Quaternion();
const _baDecompScale = new THREE.Vector3();
const _baParentInverse = new THREE.Matrix4();
const _baLocalPos = new THREE.Vector3();
const _baLocalQuat = new THREE.Quaternion();
const _baLocalScale = new THREE.Vector3();

function initThree() {
    // Renderer
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.2;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    canvasContainer.appendChild(renderer.domElement);

    // Scene
    scene = new THREE.Scene();
    scene.background = new THREE.Color().setStyle(
        getComputedStyle(document.body).getPropertyValue('--ep-bg').trim() || DEFAULT_SCENE_BG
    );
    multiTransformPivot = new THREE.Object3D();
    multiTransformPivot.name = '__locator_multi_transform_pivot';
    scene.add(multiTransformPivot);

    // Camera
    camera = new THREE.PerspectiveCamera(45, 1, 0.1, 10000);
    camera.position.set(5, 3, 8);

    // Controls
    controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 0.5;
    controls.maxDistance = 5000;
    
    // OrbitControls still uses its left-button rotate binding, but the capture
    // handler below only lets Alt+left reach it. Middle pans; right opens our menu.
    controls.mouseButtons = {
        LEFT: THREE.MOUSE.ROTATE,
        MIDDLE: THREE.MOUSE.PAN,
        RIGHT: -1 as any  // Use -1 to disable right-click (null may be ignored by some versions)
    };
    controls.enablePan = true;

    //Intercept right-click pointerdown before OrbitControls processing to prevent OrbitControls from swallowing the event
    renderer.domElement.addEventListener('pointerdown', (e) => {
        if (e.button === 2) {
            e.stopPropagation();  // Prevent OrbitControls from processing right clicks
        }
    }, true);  // use capture phase
    renderer.domElement.addEventListener('pointermove', (e) => {
        const rect = renderer.domElement.getBoundingClientRect();
        lastPointerNdc.set(
            ((e.clientX - rect.left) / rect.width) * 2 - 1,
            -((e.clientY - rect.top) / rect.height) * 2 + 1,
        );
    }, true);

    // Lighting — bright PBR setup for dark-textured models (fallback when no environment preset)
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.5);
    scene.add(ambientLight);

    const hemiLight = new THREE.HemisphereLight(0xddeeff, 0x556666, 0.6);
    hemiLight.position.set(0, 20, 0);
    scene.add(hemiLight);

    const dirLight = new THREE.DirectionalLight(0xffffff, 1.1);
    dirLight.position.set(5, 10, 7);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.set(1024, 1024);
    scene.add(dirLight);

    const fillLight = new THREE.DirectionalLight(0xaabbdd, 0.45);
    fillLight.position.set(-3, -2, -5);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0x8899aa, 0.3);
    rimLight.position.set(0, -5, 3);
    scene.add(rimLight);

    defaultLights.push(ambientLight, hemiLight, dirLight, fillLight, rimLight);

    // Skybox environment controller (worldgfx presets)
    envController = new SkyboxEnvironment(renderer, scene, camera, {
        hideDefaults: () => { for (const l of defaultLights) l.visible = false; },
        restoreDefaults: () => {
            for (const l of defaultLights) l.visible = true;
            scene.background = new THREE.Color().setStyle(
                getComputedStyle(document.body).getPropertyValue('--ep-bg').trim() || DEFAULT_SCENE_BG
            );
        },
        onLog: (text, level) => vscode.postMessage({ command: 'log', text: `[Env] ${text}`, level }),
    });
    envUi = new EnvironmentUi(isChinese, state => {
        persistEnvState(state);
        void envController?.applyPreset(state.presetId, state.backgroundIndex);
    });
    toolbar.appendChild(envUi.root);
    vscode.postMessage({ command: 'requestEnvironments' });

    // Grid helper (subtle)
    const grid = new THREE.GridHelper(20, 20, 0x333333, 0x222222);
    grid.material.opacity = 0.3;
    grid.material.transparent = true;
    scene.add(grid);

    // Persistent world axes remain useful even when an entity has no model.
    worldAxesHelper = new THREE.AxesHelper(1.5);
    worldAxesHelper.name = '__world_axes_helper';
    worldAxesHelper.renderOrder = 20;
    worldAxesHelper.visible = worldAxesToggle.checked;
    const axesMaterial = worldAxesHelper.material;
    for (const material of Array.isArray(axesMaterial) ? axesMaterial : [axesMaterial]) {
        material.depthTest = false;
        material.transparent = true;
        material.opacity = 0.9;
    }
    scene.add(worldAxesHelper);

    // TransformControls (Maya-style: W=translate, E=rotate)
    // In Three.js r155+, TransformControls is NOT an Object3D;
    // we must add getHelper() to the scene for the gizmo to render.
    transformCtrl = new TransformControls(camera, renderer.domElement);
    transformCtrl.setMode('translate');
    transformCtrl.setSpace('local');
    // Fixed size — TransformControls auto-scales based on camera distance
    transformCtrl.setSize(0.7);
    transformCtrl.addEventListener('dragging-changed', (event) => {
        const isDragging = (event as unknown as { value: boolean }).value;
        controls.enabled = !isDragging;
        if (isDragging && !selectedLocator && selectedLocators.size > 1) {
            captureMultiTransformSnapshot();
        }
        // Commit one in-memory draft update when a gizmo drag finishes. The
        // document buffer and disk both remain behind the explicit Save action.
        if (!isDragging && editMode && selectedLocator) {
            updateSmartDuplicateStepFromSelected();
            updateLocatorDraft();
        } else if (!isDragging && editMode && multiTransformSnapshot) {
            multiTransformSnapshot = null;
            updateLocatorsDraft(Array.from(selectedLocators));
        }
    });
    transformCtrl.addEventListener('objectChange', () => {
        if (selectedLocator) {
            if (isVertexSnapActive() && transformCtrl.getMode() === 'translate') {
                snapSelectedLocatorToPointerVertex();
            }
            updatePropsFromLocator(selectedLocator);
        } else if (multiTransformSnapshot && transformCtrl.object === multiTransformPivot) {
            applyMultiTransformFromPivot();
        }
    });
    const transformHelper = transformCtrl.getHelper();
    scene.add(transformHelper);

    // Maya-style navigation: Alt+left drag orbits; unmodified left drag selects.
    let marqueePointerId: number | null = null;
    let marqueeStart = { x: 0, y: 0 };
    let marqueeCtrl = false;
    let marqueeShift = false;
    let altNavigationPointerId: number | null = null;
    let suppressClickPointerId: number | null = null;
    const updateMarquee = (clientX: number, clientY: number) => {
        const rect = renderer.domElement.getBoundingClientRect();
        const left = Math.min(marqueeStart.x, clientX) - rect.left;
        const top = Math.min(marqueeStart.y, clientY) - rect.top;
        selectionMarquee.style.left = `${left}px`;
        selectionMarquee.style.top = `${top}px`;
        selectionMarquee.style.width = `${Math.abs(clientX - marqueeStart.x)}px`;
        selectionMarquee.style.height = `${Math.abs(clientY - marqueeStart.y)}px`;
    };
    renderer.domElement.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || !currentModel) return;
        if (e.altKey) {
            altNavigationPointerId = e.pointerId;
            transformCtrl.enabled = false;
            return;
        }
        // Let TransformControls receive pointer events when hovering a gizmo handle.
        if (transformCtrl.axis || transformCtrl.dragging) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        marqueePointerId = e.pointerId;
        marqueeStart = { x: e.clientX, y: e.clientY };
        marqueeCtrl = e.ctrlKey || e.metaKey;
        marqueeShift = e.shiftKey;
        controls.enabled = false;
        renderer.domElement.setPointerCapture(e.pointerId);
        selectionMarquee.classList.add('visible');
        selectionMarquee.classList.toggle('subtract', marqueeCtrl);
        updateMarquee(e.clientX, e.clientY);
    }, true);
    renderer.domElement.addEventListener('pointermove', (e) => {
        if (marqueePointerId !== e.pointerId) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        updateMarquee(e.clientX, e.clientY);
    }, true);
    const finishMarquee = (e: PointerEvent, cancelled: boolean) => {
        if (marqueePointerId !== e.pointerId) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        const start = marqueeStart;
        marqueePointerId = null;
        controls.enabled = true;
        selectionMarquee.classList.remove('visible');
        selectionMarquee.classList.remove('subtract');
        if (renderer.domElement.hasPointerCapture(e.pointerId)) {
            renderer.domElement.releasePointerCapture(e.pointerId);
        }
        if (!cancelled) {
            const isClick = Math.abs(e.clientX - start.x) < 4 && Math.abs(e.clientY - start.y) < 4;
            if (isClick) {
                const operation: LocatorSelectionOperation = marqueeShift ? 'remove' : marqueeCtrl ? 'add' : 'replace';
                selectLocatorAtScreenPoint(e.clientX, e.clientY, operation);
            } else {
                selectLocatorsInScreenRect(
                    start.x,
                    start.y,
                    e.clientX,
                    e.clientY,
                    marqueeCtrl ? 'remove' : 'replace',
                );
            }
        }
    };
    const finishPointerInteraction = (e: PointerEvent, cancelled: boolean) => {
        if (altNavigationPointerId === e.pointerId) {
            altNavigationPointerId = null;
            suppressClickPointerId = e.pointerId;
            transformCtrl.enabled = true;
            return;
        }
        finishMarquee(e, cancelled);
    };
    renderer.domElement.addEventListener('pointerup', e => finishPointerInteraction(e, false), true);
    renderer.domElement.addEventListener('pointercancel', e => finishPointerInteraction(e, true), true);

    // Click handler for locator selection — use 'pointerup' with distance check
    // to avoid interfering with TransformControls drag events
    let pointerDownPos = { x: 0, y: 0 };
    renderer.domElement.addEventListener('pointerdown', (e) => {
        pointerDownPos = { x: e.clientX, y: e.clientY };
    });
    renderer.domElement.addEventListener('pointerup', (e) => {
        if (suppressClickPointerId === e.pointerId) {
            suppressClickPointerId = null;
            return;
        }
        if (e.altKey) return;
        // Only treat as "click" if the pointer didn't move (not a drag)
        const dx = e.clientX - pointerDownPos.x;
        const dy = e.clientY - pointerDownPos.y;
        if (dx * dx + dy * dy < 9) {
            onLocatorPointerDown(e);
        }
    });

    handleResize();
    animate();
}

/** Update the in-memory .asset preview draft after a gizmo drag. */
function updateLocatorDraft() {
    if (!editMode || !selectedLocator) return;
    updateLocatorsDraft([selectedLocator]);
}

function updateLocatorsDraft(objects: THREE.Object3D[]) {
    if (!editMode) return;
    const locators = objects.filter(isLocatorObjectEditable).map(object => ({
        locatorName: object.name,
        position: [object.position.x, object.position.y, object.position.z] as LocatorVector3,
        rotation: toPdxScriptRotation(getLocatorRotationDegrees(object)),
        scale: 1,
    }));
    if (locators.length === 0) return;
    if (locators.length === 1) vscode.postMessage({ command: 'updateLocator', ...locators[0] });
    else vscode.postMessage({ command: 'updateLocators', locators });
    markDocumentModified();
}

function attachMultiTransformPivot(): void {
    if (!editMode || selectedLocators.size < 2) return;
    const objects = Array.from(selectedLocators).filter(isLocatorObjectEditable);
    if (objects.length < 2) return;
    multiTransformPivot.position.copy(getSelectionWorldCenter(objects));
    const orientationSource = treeSelectionAnchor && selectedLocators.has(treeSelectionAnchor)
        ? treeSelectionAnchor
        : objects[objects.length - 1]!;
    orientationSource.getWorldQuaternion(multiTransformPivot.quaternion);
    multiTransformPivot.scale.set(1, 1, 1);
    multiTransformPivot.updateMatrixWorld(true);
    transformCtrl.attach(multiTransformPivot);
}

function captureMultiTransformSnapshot(): void {
    multiTransformPivot.updateMatrixWorld(true);
    const objects = Array.from(selectedLocators).filter(isLocatorObjectEditable);
    for (const object of objects) object.updateMatrixWorld(true);
    multiTransformSnapshot = {
        pivotWorld: multiTransformPivot.matrixWorld.clone(),
        objects: objects.map(object => ({ object, world: object.matrixWorld.clone() })),
    };
}

function applyMultiTransformFromPivot(): void {
    const snapshot = multiTransformSnapshot;
    if (!snapshot) return;
    multiTransformPivot.updateMatrixWorld(true);
    const delta = multiTransformPivot.matrixWorld.clone().multiply(snapshot.pivotWorld.clone().invert());
    const rotateIndividually = transformCtrl.getMode() === 'rotate'
        && multiRotationModeSelect.value !== 'center';
    for (const item of snapshot.objects) {
        if (!item.object.parent) continue;
        item.object.parent.updateMatrixWorld(true);
        const local = rotateIndividually
            ? applySelfRotationDeltaToLocalTransform(
                item.world,
                item.object.parent.matrixWorld,
                snapshot.pivotWorld,
                multiTransformPivot.matrixWorld,
                transformSpaceSelect.value === 'world' ? 'world' : 'local',
            )
            : applyWorldDeltaToLocalTransform(item.world, item.object.parent.matrixWorld, delta);
        item.object.position.copy(local.position);
        item.object.quaternion.copy(local.quaternion);
        item.object.updateMatrixWorld(true);
    }
}

function clearParticleInstances(): void {
    for (const instance of activeParticleInstances) instance.renderer.dispose();
    activeParticleInstances.length = 0;
}

function disposeStateParticles(): void {
    clearParticleInstances();
    particleRuntimes.length = 0;
    activeEntityState = undefined;
}

function seekStateParticles(time: number): void {
    const runtime = particleRuntimes.find(candidate => candidate.entityRoot === currentModel);
    if (!runtime) return;
    for (const instance of runtime.instances) {
        const index = activeParticleInstances.indexOf(instance);
        if (index >= 0) activeParticleInstances.splice(index, 1);
        instance.renderer.dispose();
    }
    runtime.instances = [];
    runtime.fired.clear();
    runtime.elapsed = 0;
    fireDueStateParticleEvents(runtime);
    const target = Math.max(0, Math.min(time, 60));
    while (runtime.elapsed < target) {
        const step = Math.min(1 / 30, target - runtime.elapsed);
        runtime.elapsed += step;
        fireDueStateParticleEvents(runtime);
        for (const instance of runtime.instances) instance.simulation.update(step);
    }
}

interface ParticleAnchorMatch {
    anchor?: THREE.Object3D;
    matched: boolean;
}

function findParticleAnchor(
    nodeName: string | undefined,
    entityRoot: THREE.Object3D | null = currentModel,
): ParticleAnchorMatch {
    if (!entityRoot) return { matched: false };
    if (!nodeName) return { anchor: entityRoot, matched: true };
    let exactLocator: THREE.Object3D | undefined;
    let exactNode: THREE.Object3D | undefined;
    let prefixedBone: THREE.Object3D | undefined;
    entityRoot.traverse(obj => {
        if (obj.name === nodeName) {
            if (obj.userData?.isLocator && !exactLocator) exactLocator = obj;
            if (!exactNode) exactNode = obj;
        } else if (obj instanceof THREE.Bone && obj.name.endsWith(`__${nodeName}`) && !prefixedBone) {
            prefixedBone = obj;
        }
    });
    const anchor = exactLocator ?? exactNode ?? prefixedBone
        ?? (nodeName === 'root' ? entityRoot : undefined);
    return { anchor, matched: anchor !== undefined };
}

function triggerStateParticleEvent(event: StateParticleEventData, runtime: ParticleStateRuntime): void {
    const effect = particleEffects[event.particle];
    let match = findParticleAnchor(event.node, runtime.entityRoot);
    // `use_parent_nodes = yes`: a weapon entity's wind-up locators live on the ship it is attached
    // to, not on the weapon's own mesh. The engine resolves the node against the parent chain; walk
    // the scene parents here, nearest first.
    if (!match.matched && event.useParentNodes === true && event.node) {
        let parent = runtime.entityRoot.parent ?? null;
        while (parent && !match.matched) {
            const fromParent = findParticleAnchor(event.node, parent);
            if (fromParent.matched) match = fromParent;
            parent = parent.parent;
        }
    }
    if (!effect) {
        vscode.postMessage({
            command: 'log',
            level: 'warn',
            text: isChinese
                ? `无法解析粒子效果“${event.particle}”。`
                : `Particle effect "${event.particle}" could not be resolved.`,
        });
        return;
    }
    if (!match.matched && event.node) {
        vscode.postMessage({
            command: 'log',
            level: 'warn',
            text: isChinese
                ? `粒子效果“${event.particle}”的挂载节点“${event.node}”在当前实体中不存在，已按引擎的方式挂在实体原点上。`
                : `Particle effect "${event.particle}" names attach node "${event.node}", which this entity does not have; ` +
                  'it plays at the entity\'s own origin, as the game plays it.',
        });
    }
    const anchor = match.anchor ?? runtime.entityRoot;
    if (!anchor) return;
    if (activeParticleInstances.length >= MAX_ACTIVE_PARTICLE_INSTANCES) {
        const evicted = activeParticleInstances.shift();
        if (evicted) {
            // The runtime list holds the same object; leaving it there would keep updating and
            // disposing a renderer whose GPU resources are already gone.
            for (const other of particleRuntimes) {
                const index = other.instances.indexOf(evicted);
                if (index >= 0) other.instances.splice(index, 1);
            }
            evicted.renderer.dispose();
        }
    }
    const simulation = new ParticleEffectSimulation(effect);
    const attachment = new THREE.Matrix4();
    composeParticleAttachmentMatrix(anchor.matrixWorld, attachment);
    simulation.spawnTransform = attachment;
    const particleRenderer = new ParticleRenderer(scene);
    particleRenderer.setSystems(simulation.renderSystems, particleTextures);
    const instance = { simulation, renderer: particleRenderer, anchor, attachment };
    runtime.instances.push(instance);
    activeParticleInstances.push(instance);
}

function fireDueStateParticleEvents(runtime: ParticleStateRuntime): void {
    for (const [index, event] of runtime.events.entries()) {
        if (runtime.fired.has(index)) continue;
        const eventTime = event.kind === 'start_event' ? 0 : Math.max(0, event.time || 0);
        if (eventTime > runtime.elapsed + 1e-6) continue;
        runtime.fired.add(index);
        triggerStateParticleEvent(event, runtime);
    }
}

function sameParticleEvents(a: readonly StateParticleEventData[], b: readonly StateParticleEventData[]): boolean {
    return a.length === b.length && a.every((event, index) => {
        const other = b[index];
        return !!other && event.kind === other.kind && event.time === other.time
            && event.node === other.node && event.particle === other.particle
            && event.keepParticle === other.keepParticle
            && event.triggerOnce === other.triggerOnce
            && event.useParentNodes === other.useParentNodes;
    });
}

/**
 * Point one entity's particle timeline at [stateName].
 *
 * Every attached entity has its own timeline: its own state clock, its own fired set and its own
 * instances. The root and the children are updated independently; a parent state change only
 * re-points the children through `propagate_state` / `get_state_from_parent`.
 */
function setParticleRuntimeEvents(
    entityRoot: THREE.Object3D,
    states: EntityStateData[],
    stateName: string | undefined,
    animationName: string | undefined,
    playbackRate = 1,
    selectedState?: EntityStateData,
): void {
    const activeState = selectedState
        ?? states.find(state => state.name === stateName && (!animationName || state.animation === animationName))
        ?? states.find(state => state.name === stateName);
    const events = activeState?.particleEvents ?? [];
    const existing = particleRuntimes.find(runtime => runtime.entityRoot === entityRoot);
    if (existing && sameParticleEvents(existing.events, events)) {
        existing.stateName = stateName;
        existing.states = states;
        existing.playbackRate = playbackRate;
        existing.currentStateSpeed = stateSpeed(activeState);
        return;
    }
    if (existing) {
        for (const instance of existing.instances) {
            const index = activeParticleInstances.indexOf(instance);
            if (index >= 0) activeParticleInstances.splice(index, 1);
            instance.renderer.dispose();
        }
        existing.states = states;
        existing.stateName = stateName;
        existing.events = events;
        existing.elapsed = 0;
        existing.fired.clear();
        existing.instances = [];
        existing.playbackRate = playbackRate;
        existing.currentStateSpeed = stateSpeed(activeState);
        fireDueStateParticleEvents(existing);
        return;
    }
    const runtime: ParticleStateRuntime = {
        entityRoot,
        states,
        stateName,
        events,
        elapsed: 0,
        fired: new Set<number>(),
        instances: [],
        playbackRate,
        currentStateSpeed: stateSpeed(activeState),
    };
    particleRuntimes.push(runtime);
    fireDueStateParticleEvents(runtime);
}

/**
 * Drive one attached entity's own state machine into [stateName].
 *
 * The parent's switch only re-points an entry; between those moments the child advances its own
 * `state_time` / `next_state` chain and uses its own `animation_speed` and `playback_rate`.
 */
function switchChildState(
    entry: ChildMixerEntry,
    stateName: string,
    propagate = true,
    visiting = new Set<ChildMixerEntry>(),
): void {
    if (visiting.has(entry)) return;
    visiting.add(entry);
    const previous = entry.currentStateName ?? null;
    const state = chooseStateVariant(entry.states, stateName, previous);
    entry.currentStateName = stateName;
    entry.currentStateData = state;
    entry.currentStateSpeed = stateSpeed(state);
    entry.stateClockSeconds = 0;
    entry.stateClockLimitSeconds = 0;

    const clipKey = state?.animation ?? stateName;
    const clip = entry.clips.get(clipKey) ?? entry.clips.get(stateName);
    const old = entry.currentAction;
    if (clip) {
        const loop = state?.looping !== false;
        const action = entry.mixer.clipAction(clip);
        action.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
        action.clampWhenFinished = !loop;
        action.reset();
        action.time = stateStartTime(clip.duration, state);
        action.play();
        entry.currentAction = action;
        const blend = Math.max(0, Number(state?.animationBlendTime) || 0);
        if (old && old !== action) {
            if (blend > 0) old.crossFadeTo(action, blend, true);
            else old.stop();
        }
        if (state?.nextState && (state.stateTime ?? 0) > 0) {
            entry.stateClockLimitSeconds = state.stateTime!;
        } else if (state?.nextState && !loop) {
            entry.stateClockLimitSeconds = clip.duration;
        }
    } else {
        old?.stop();
        entry.currentAction = null;
        if (state?.nextState && (state.stateTime ?? 0) > 0) {
            entry.stateClockLimitSeconds = state.stateTime!;
        }
    }
    setParticleRuntimeEvents(
        entry.entityRoot, entry.states ?? [], stateName, state?.animation, entry.playbackRate, state,
    );

    if (!propagate) return;
    const mapped = state?.propagateState;
    if (!mapped) return;
    for (const other of childMixers) {
        if (other === entry || other.parentEntityRoot !== entry.entityRoot) continue;
        const wanted = other.attachGroup !== undefined ? mapped[other.attachGroup] : undefined;
        if (wanted && other.currentStateName !== wanted) switchChildState(other, wanted, true, visiting);
    }
}

/** Re-point the direct children of [parentRoot] after the parent enters [parentState]. */
function propagateChildStates(
    parentState: EntityStateData | undefined,
    parentName: string,
    parentRoot: THREE.Object3D,
): void {
    for (const entry of childMixers) {
        if (entry.parentEntityRoot !== parentRoot) continue;
        const wanted = mappedChildState(
            parentState,
            entry.attachGroup,
            entry.getStateFromParent,
            parentName,
        );
        // A parent-driven switch must still run the child's own propagate_state for its
        // grandchildren; switchChildState uses its visiting set to stop cycles.
        if (wanted && entry.currentStateName !== wanted) switchChildState(entry, wanted);
    }
}

function activateEntityState(stateName: string, animationName?: string): void {
    const states = currentEntity?.states ?? [];
    activeEntityState = states.find(state => state.name === stateName && (!animationName || state.animation === animationName))
        ?? states.find(state => state.name === stateName);
    if (activeEntityState?.looping !== undefined) {
        animLooping = activeEntityState.looping;
        currentAction?.setLoop(animLooping ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
        if (currentAction) currentAction.clampWhenFinished = !animLooping;
        const loopButton = document.getElementById('btn-anim-loop');
        if (loopButton) loopButton.textContent = animLooping ? '🔁' : '➡️';
    }
    if (currentModel) {
        setParticleRuntimeEvents(currentModel, states, stateName, animationName, 1);
        propagateChildStates(activeEntityState, stateName, currentModel);
    }
}

function updateStateParticles(delta: number): void {
    // The anchor matrix is needed before the simulation spawns: a non-`local_space` particle is
    // baked into world space at spawn, so it must see this frame's transform, not last frame's.
    currentModel?.updateMatrixWorld(true);
    for (const instance of activeParticleInstances) {
        instance.anchor.updateWorldMatrix(true, false);
        composeParticleAttachmentMatrix(instance.anchor.matrixWorld, instance.attachment);
        instance.simulation.spawnTransform = instance.attachment;
    }
    if (isAnimPlaying) {
        for (const runtime of particleRuntimes) {
            const rootScale = runtime.entityRoot === currentModel ? (mixer?.timeScale ?? 1) : 1;
            const step = delta * runtime.playbackRate * runtime.currentStateSpeed * rootScale;
            runtime.elapsed += step;
            fireDueStateParticleEvents(runtime);
            for (const instance of runtime.instances) instance.simulation.update(step);
        }
    }
    for (const instance of activeParticleInstances) {
        instance.renderer.update(camera, instance.attachment);
    }
}

// Locator label DOM elements
const locatorLabelEls: Map<string, HTMLDivElement> = new Map();
let isWebviewVisible = true;

const orientationDirections = [
    new THREE.Vector3(1, 0, 0),
    new THREE.Vector3(0, 1, 0),
    new THREE.Vector3(0, 0, 1),
] as const;
const orientationFallbacks = [
    new THREE.Vector2(1, 0),
    new THREE.Vector2(0, -1),
    new THREE.Vector2(-0.7, 0.7),
] as const;
const orientationCameraInverse = new THREE.Quaternion();
const orientationDirection = new THREE.Vector3();

function updateOrientationGizmo(): void {
    orientationCameraInverse.copy(camera.quaternion).invert();
    for (let index = 0; index < orientationDirections.length; index++) {
        orientationDirection.copy(orientationDirections[index]!).applyQuaternion(orientationCameraInverse);
        let dx = orientationDirection.x * 25;
        let dy = -orientationDirection.y * 25;
        const projectedLength = Math.hypot(dx, dy);
        const fallback = orientationFallbacks[index]!;
        if (projectedLength < 3) {
            dx = fallback.x * 3;
            dy = fallback.y * 3;
        }
        const length = Math.max(3, Math.hypot(dx, dy));
        const labelOffset = 7;
        const endX = 38 + dx;
        const endY = 38 + dy;
        const labelX = endX + dx / length * labelOffset;
        const labelY = endY + dy / length * labelOffset;
        const elements = orientationAxisElements[index]!;
        elements.line.setAttribute('x2', endX.toFixed(2));
        elements.line.setAttribute('y2', endY.toFixed(2));
        elements.dot.setAttribute('cx', endX.toFixed(2));
        elements.dot.setAttribute('cy', endY.toFixed(2));
        elements.dot.setAttribute('r', projectedLength < 4 ? '4' : '3');
        elements.label.setAttribute('x', labelX.toFixed(2));
        elements.label.setAttribute('y', labelY.toFixed(2));
        elements.group.style.opacity = String(0.5 + (orientationDirection.z + 1) * 0.22);
    }
}

function animate() {
    if (!isWebviewVisible) return; // don't schedule frames when hidden
    animationFrameId = requestAnimationFrame(animate);
    controls.update();
    updateOrientationGizmo();

    // Update animation mixers
    const delta = clock.getDelta();
    if (isAnimPlaying) {
        if (mixer) {
            mixer.update(delta);
            updateTimelineUI();
        }
        for (const cm of childMixers) {
            const step = delta * cm.playbackRate * cm.currentStateSpeed;
            cm.mixer.update(step);
            cm.stateClockSeconds += Math.abs(step);
            const state = cm.currentStateData;
            if (state?.nextState && cm.stateClockLimitSeconds > 0
                && cm.stateClockSeconds >= cm.stateClockLimitSeconds) {
                switchChildState(cm, state.nextState);
            }
        }
        advanceShaderTime(delta);
    }



    // Synchronize the position of the bone-mounted sub-model (to avoid SkinnedMesh double transformation)
    // The matrixWorld of the bone is the world space transformation, but the childGroup is the child node of parentGroup.
    // When setting position/quaternion, it must be converted to the local space of the parent node.
    // Otherwise, when Three.js calculates matrixWorld, it will superimpose the parent node transformation again, causing severe deformation.
    for (const ba of boneAttachments) {
        // Make sure the bone's matrixWorld is up to date after the animation mixer is updated
        ba.bone.updateWorldMatrix(true, false);
        // Calculate the local transformation of the bone relative to parentGroup
        _baParentInverse.copy(ba.parentGroup.matrixWorld).invert();
        _baParentInverse.multiply(ba.bone.matrixWorld);
        _baParentInverse.decompose(_baLocalPos, _baLocalQuat, _baLocalScale);
        ba.group.position.copy(_baLocalPos);
        ba.group.quaternion.copy(_baLocalQuat);
        // The skeleton passes uniform scale to the submodel and does not pass non-uniform scale.
        // Use the geometric mean of the 3-axis scaling as the uniform scaling factor
        const boneUniformScale = Math.cbrt(_baLocalScale.x * _baLocalScale.y * _baLocalScale.z);
        ba.group.scale.setScalar(boneUniformScale * ba.entityScale);
    }

    // Particle events share the entity state clock and use locator/bone transforms
    // after animation mixers and bone-mounted children have been updated.
    updateStateParticles(delta);

    if (!envController?.renderFrame()) {
        renderer.render(scene, camera);
    }
    updateLocatorLabels();
}

// Pause render loop when webview is not visible to save resources
function handleVisibilityChange() {
    if (document.hidden) {
        isWebviewVisible = false;
        if (animationFrameId) {
            cancelAnimationFrame(animationFrameId);
            animationFrameId = 0;
        }
    } else {
        isWebviewVisible = true;
        if (!animationFrameId && !isDisposed) {
            clock.getDelta(); // flush accumulated delta
            animate();
        }
    }
}
document.addEventListener('visibilitychange', handleVisibilityChange);

function handleResize() {
    const w = canvasContainer.clientWidth;
    const h = canvasContainer.clientHeight;
    if (w === 0 || h === 0) return;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
    envController?.setSize(w, h);
}

// ── Locator Labels (2D overlay) ──────────────────────────────────────────────

// Pre-allocated vectors for projection (avoid per-frame GC pressure)
const _labelWorldPos = new THREE.Vector3();
const _labelProjected = new THREE.Vector3();

function clearLocatorLabels() {
    for (const el of locatorLabelEls.values()) el.remove();
    locatorLabelEls.clear();
}

function createLocatorLabel(name: string, source: string): HTMLDivElement {
    const el = document.createElement('div');
    el.className = 'locator-label';
    el.textContent = name;
    //Set the left border color based on the source type
    const borderColors: Record<string, string> = {
        mesh: '#4CAF50',      // Green — mesh embedded locator
        override: '#FFC107',  // yellow — script overrides locator
        script: '#2196F3',    // blue — script definition locator
        bone: '#4fc3f7',      // Cyan — bone points
    };
    el.style.borderLeft = `2px solid ${borderColors[source] ?? '#2196F3'}`;
    canvasContainer.appendChild(el);
    return el;
}

/** Get the associated tag DOM element based on the Three.js object id */
function getLabelForObject(obj: THREE.Object3D): HTMLDivElement | undefined {
    return locatorLabelEls.get(`${obj.id}`);
}

function updateLocatorLabels() {
    if (!currentModel) {
        for (const el of locatorLabelEls.values()) el.style.display = 'none';
        return;
    }

    //Hide all labels when both switches are off
    const showLocators = locatorToggle.checked;
    const showBones = bonesToggle.checked;
    if (!showLocators && !showBones) {
        for (const el of locatorLabelEls.values()) el.style.display = 'none';
        return;
    }

    const w = canvasContainer.clientWidth;
    const h = canvasContainer.clientHeight;
    if (w === 0 || h === 0) return;
    const halfW = w / 2;
    const halfH = h / 2;

    // Track the active tag key of this frame and clean up the invalid tags after the frame ends.
    const activeKeys = new Set<string>();

    // Handle single annotation points: create/update DOM tags and project to 2D
    const processPoint = (obj: THREE.Object3D, displayName: string, source: string) => {
        const key = `${obj.id}`;
        activeKeys.add(key);

        let el = locatorLabelEls.get(key);
        if (!el) {
            el = createLocatorLabel(displayName, source);
            locatorLabelEls.set(key, el);
            if (selectedLocators.has(obj)) {
                el.style.background = 'rgba(0, 127, 212, 0.75)';
                el.style.fontWeight = '600';
            }
        }

        obj.getWorldPosition(_labelWorldPos);
        _labelProjected.copy(_labelWorldPos).project(camera);

        if (_labelProjected.z > 1) {
            el.style.display = 'none';
            return;
        }

        const x = (_labelProjected.x * halfW) + halfW;
        const y = -(_labelProjected.y * halfH) + halfH;
        el.style.display = '';
        el.style.left = `${x}px`;
        el.style.top = `${y}px`;
    };

    // Only traverse the locators and bones of the root entity, skipping those of the child entities
    currentModel.traverse(obj => {
        // Skip objects inside child entities
        if (isInsideChildEntity(obj)) return;

        // Root entity locator — controlled by locatorToggle
        if (obj.userData?.isLocator && showLocators && isLocatorVisuallyVisible(obj)) {
            const src = (obj.userData as { source?: string }).source ?? 'mesh';
            processPoint(obj, obj.name, src);
        }
        // Root entity bone point — controlled by bonesToggle
        if (obj instanceof THREE.Bone && showBones) {
            processPoint(obj, obj.name, 'bone');
        }
    });

    // Clean up old tags that no longer exist (when switching models or switches)
    for (const [key, el] of locatorLabelEls) {
        if (!activeKeys.has(key)) {
            el.remove();
            locatorLabelEls.delete(key);
        }
    }
}

// ── Locator Selection & Properties ───────────────────────────────────────────

// Shared invisible sphere geometry for locator hit targets
const _locatorHitGeo = new THREE.SphereGeometry(0.25, 8, 6);
const _locatorHitMat = new THREE.MeshBasicMaterial({ visible: false });

function getLocatorTransform(obj: THREE.Object3D): LocatorTransform {
    return {
        position: [obj.position.x, obj.position.y, obj.position.z],
        rotation: getLocatorRotationDegrees(obj),
    };
}

function isInsideChildEntity(obj: THREE.Object3D): boolean {
    let parent = obj.parent;
    while (parent) {
        if (parent.name.startsWith('attach_')) return true;
        if (parent === currentModel) return false;
        parent = parent.parent;
    }
    return false;
}

function isLocatorObjectEditable(obj: THREE.Object3D): boolean {
    // Only locators created by the current .asset are transform-editable.
    // Mesh locators, mesh overrides, bones, and child-entity anchors remain
    // available from the outline so their attach mapping can be inspected.
    return obj.userData?.isLocator === true
        && obj.userData?.source === 'script'
        && !isInsideChildEntity(obj)
        && !(obj instanceof THREE.Bone)
        && !(obj.parent instanceof THREE.Bone);
}

function isLocatorObjectDeletable(obj: THREE.Object3D): boolean {
    return isLocatorObjectEditable(obj) && obj.userData?.source === 'script';
}

function isLocatorVisuallyVisible(obj: THREE.Object3D): boolean {
    if (!locatorToggle.checked || obj.userData?.userHidden === true) return false;
    return obj.userData?.source !== 'mesh' || meshLocatorToggle.checked;
}

function updateLocatorVisualVisibility(obj: THREE.Object3D) {
    if (!obj.userData?.isLocator) return;
    const axes = obj.getObjectByName(`${obj.name}_axes`);
    if (axes) axes.visible = isLocatorVisuallyVisible(obj);
}

function refreshLocatorVisualVisibility() {
    currentModel?.traverse(updateLocatorVisualVisibility);
    updateLocatorLabels();
}

const vertexSnapRaycaster = new THREE.Raycaster();
const vertexSnapLocal = new THREE.Vector3();
const vertexSnapWorld = new THREE.Vector3();
const vertexSnapBest = new THREE.Vector3();

function isGridSnapActive(): boolean {
    return gridSnapHeld || (gridSnapToggle.checked && !vertexSnapHeld);
}

function isVertexSnapActive(): boolean {
    return vertexSnapHeld || (vertexSnapToggle.checked && !gridSnapHeld);
}

function updateTransformSnapping() {
    const translationStep = Number(moveSnapStep.value);
    const rotationStep = Number(rotationSnapStep.value);
    transformCtrl.setTranslationSnap(isVertexSnapActive()
        ? null
        : isGridSnapActive() && Number.isFinite(translationStep) && translationStep > 0 ? translationStep : null);
    transformCtrl.setRotationSnap(rotationSnapToggle.checked && Number.isFinite(rotationStep) && rotationStep > 0
        ? THREE.MathUtils.degToRad(rotationStep)
        : null);
}

function rebuildVertexSnapMeshCache() {
    vertexSnapMeshes = [];
    currentModel?.traverse(obj => {
        if (!(obj instanceof THREE.Mesh)) return;
        if (obj.parent?.userData?.isLocator && obj.name.endsWith('_hit')) return;
        vertexSnapMeshes.push(obj);
    });
}

function snapSelectedLocatorToPointerVertex() {
    if (!selectedLocator || !selectedLocator.parent || vertexSnapMeshes.length === 0) return;
    currentModel?.updateWorldMatrix(true, true);
    vertexSnapRaycaster.setFromCamera(lastPointerNdc, camera);
    const intersections = vertexSnapRaycaster.intersectObjects(vertexSnapMeshes, false);
    const hit = intersections.find(intersection => {
        if (!intersection.face || !(intersection.object instanceof THREE.Mesh)) return false;
        let parent: THREE.Object3D | null = intersection.object;
        while (parent) {
            if (!parent.visible) return false;
            if (parent === selectedLocator) return false;
            parent = parent.parent;
        }
        return true;
    });
    if (!hit?.face || !(hit.object instanceof THREE.Mesh)) return;

    const mesh = hit.object;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const vertexIndex of [hit.face.a, hit.face.b, hit.face.c]) {
        mesh.getVertexPosition(vertexIndex, vertexSnapLocal);
        vertexSnapWorld.copy(vertexSnapLocal);
        mesh.localToWorld(vertexSnapWorld);
        const distance = vertexSnapWorld.distanceToSquared(hit.point);
        if (distance < bestDistance) {
            bestDistance = distance;
            vertexSnapBest.copy(vertexSnapWorld);
        }
    }

    selectedLocator.parent.updateWorldMatrix(true, false);
    selectedLocator.position.copy(selectedLocator.parent.worldToLocal(vertexSnapBest.clone()));
}

/** Create a locator Group: invisible hit sphere + AxesHelper visual */
function createLocatorGroup(name: string, size: number, source: string): THREE.Group {
    const group = new THREE.Group();
    group.name = name;
    group.userData = { source, isLocator: true };

    // Invisible sphere for raycasting (Mesh is much more reliable than LineSegments)
    const hitMesh = new THREE.Mesh(_locatorHitGeo, _locatorHitMat);
    hitMesh.name = `${name}_hit`;
    group.add(hitMesh);

    // Visible axes
    const axes = new THREE.AxesHelper(size);
    axes.name = `${name}_axes`;
    axes.visible = isLocatorVisuallyVisible(group);
    group.add(axes);

    return group;
}






/**
 * Mount a script locator on the joint it names (`parent_joint`).
 *
 * `InternalUpdateTransforms` (dump 3718096) composes an entity locator's matrix with the joint it
 * names; a locator that declares one but stays in `locatorHelpers` does not follow the animation.
 * Attached-entity bones are renamed `<entityName>__<bone>`, hence [bonePrefix].
 */
function mountScriptLocatorOnJoint(
    group: THREE.Object3D,
    parentGroup: THREE.Object3D,
    joint: string | null | undefined,
    bonePrefix = '',
): boolean {
    if (!joint) return false;
    const named = (bonePrefix ? parentGroup.getObjectByName(`${bonePrefix}${joint}`) : undefined)
        ?? parentGroup.getObjectByName(joint);
    if (!(named instanceof THREE.Bone)) return false;
    named.add(group);
    return true;
}

function findLocatorAtScreenPoint(clientX: number, clientY: number): THREE.Object3D | null {
    if (!locatorHelpers) return null;

    const rect = renderer.domElement.getBoundingClientRect();
    mouse.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    mouse.y = -((clientY - rect.top) / rect.height) * 2 + 1;

    raycaster.setFromCamera(mouse, camera);

    // Viewport picking is intentionally limited to editable .asset locators.
    // Model locators and bones are selected exclusively through the outline.
    const hitTargets: THREE.Object3D[] = [];
    const collectHitTarget = (obj: THREE.Object3D) => {
        if (obj instanceof THREE.Mesh && obj.parent && isLocatorObjectEditable(obj.parent)) {
            hitTargets.push(obj);
        }
    };
    locatorHelpers.traverse(collectHitTarget);
    const intersects = raycaster.intersectObjects(hitTargets, false);

    let target: THREE.Object3D | null = null;
    for (const intersection of intersects) {
        let candidate: THREE.Object3D | null = intersection.object;
        while (candidate && !candidate.userData?.isLocator) candidate = candidate.parent;
        if (candidate && isLocatorObjectEditable(candidate) && isLocatorVisuallyVisible(candidate)) {
            target = candidate;
            break;
        }
    }
    return target;
}

function onLocatorPointerDown(event: PointerEvent) {
    if (event.button !== 0 || event.altKey || transformCtrl.dragging || transformCtrl.axis) return;
    const target = findLocatorAtScreenPoint(event.clientX, event.clientY);
    if (target) {
        selectLocator(target, isLocatorObjectEditable(target));
    } else {
        deselectLocator();
    }
}

function setLocatorSelectedStyle(obj: THREE.Object3D, selected: boolean) {
    const label = getLabelForObject(obj);
    if (label) {
        label.style.background = selected ? 'rgba(0, 127, 212, 0.75)' : 'rgba(0, 0, 0, 0.65)';
        label.style.fontWeight = selected ? '600' : 'normal';
    }
}

function updateLocatorSelectionActions() {
    const selection = Array.from(selectedLocators);
    const editableSelectionCount = selection.filter(isLocatorObjectEditable).length;
    multiRotationModeSelect.disabled = transformCtrl.getMode() !== 'rotate' || editableSelectionCount < 2;
    if (selection.length === 0 || selectedLocator) {
        locatorSelectionActions.classList.add('hidden');
        return;
    }
    locatorSelectionActions.classList.remove('hidden');
    locatorSelectionCount.textContent = isChinese ? `已选择 ${selection.length} 个` : `${selection.length} selected`;
    const allHidden = selection.every(obj => obj.userData?.userHidden === true);
    hideSelectedLocatorsButton.textContent = allHidden
        ? (isChinese ? '显示' : 'Show')
        : (isChinese ? '隐藏' : 'Hide');
    const deletableCount = selection.filter(isLocatorObjectDeletable).length;
    deleteSelectedLocatorsButton.disabled = !editMode || deletableCount === 0;
    deleteSelectedLocatorsButton.textContent = isChinese ? `删除 (${deletableCount})` : `Delete (${deletableCount})`;
    deleteSelectedLocatorsButton.title = deletableCount < selection.length
        ? (isChinese ? '仅删除脚本中新建的定位器；Mesh 定位器只能隐藏' : 'Only script-created locators can be deleted; mesh locators can only be hidden')
        : '';
    const pasteButton = document.getElementById('btn-paste-selected-transform') as HTMLButtonElement | null;
    if (pasteButton) pasteButton.disabled = !editMode || !copiedLocatorWorldTransform;
}

function clearLocatorSelectionStyles() {
    for (const obj of selectedLocators) setLocatorSelectedStyle(obj, false);
}

function selectLocator(obj: THREE.Object3D, editable = true, preserveSmartDuplicate = false) {
    clearLocatorSelectionStyles();
    selectedLocators.clear();
    selectedLocators.add(obj);
    if (!preserveSmartDuplicate) smartDuplicateState = null;
    treeSelectionAnchor = obj;

    selectedLocator = obj;
    // Determine if this locator is inside a submodel structure
    let ownerEntity = '';
    let p = obj.parent;
    while (p) {
        if (p.name.startsWith('attach_')) {
            ownerEntity = p.name.replace('attach_', '');
            break;
        }
        p = p.parent;
    }
    const isSubmodel = ownerEntity !== '';
    selectedLocatorEditable = editMode && editable && !isSubmodel && !(obj instanceof THREE.Bone) && !(obj.parent instanceof THREE.Bone);
    const canEditTransform = editMode && editable;

    // Always show properties. Transform permissions and attach permissions are
    // deliberately independent: model anchors stay transform-read-only, while
    // every selected anchor may edit attach data after entering Edit mode.
    updatePropsFromLocator(obj);
    propsPanel.classList.remove('hidden');
    propsName.textContent = obj instanceof THREE.Bone ? obj.name.replace(/^.*?__/, '') : obj.name;
    propLocatorRename.value = obj.name;
    const source = obj instanceof THREE.Bone ? 'bone' : String(obj.userData?.source ?? 'unknown');
    const sourceLabels: Record<string, string> = isChinese
        ? {
            script: 'Asset 静态定位器 · 可编辑',
            mesh: '模型定位器 · 变换只读',
            override: '模型定位器覆盖 · 变换只读',
            bone: '骨骼 · 变换只读',
        }
        : {
            script: 'Asset locator · editable',
            mesh: 'Model locator · read-only transform',
            override: 'Model locator override · read-only transform',
            bone: 'Bone · read-only transform',
        };
    propsSource.textContent = sourceLabels[source] ?? (isChinese ? '只读锚点' : 'Read-only anchor');
    propsSource.dataset.source = source;

    // Position/rotation inputs: enabled only for editable locators
    const posRotInputs = [propPx, propPy, propPz, propRx, propRy, propRz];
    for (const input of posRotInputs) {
        input.disabled = !canEditTransform;
        input.style.opacity = canEditTransform ? '1' : '0.5';
    }

    // Apply/Reset buttons: visible only for editable locators
    const applyBtn = document.getElementById('btn-apply');
    const resetBtn = document.getElementById('btn-reset');
    const duplicateBtn = document.getElementById('btn-special-duplicate');
    const renameBtn = document.getElementById('btn-rename-locator') as HTMLButtonElement | null;
    const pasteBtn = document.getElementById('btn-paste-transform') as HTMLButtonElement | null;
    const originBtn = document.getElementById('btn-origin-locator') as HTMLButtonElement | null;
    if (applyBtn) applyBtn.style.display = canEditTransform ? '' : 'none';
    if (resetBtn) resetBtn.style.display = canEditTransform ? '' : 'none';
    if (duplicateBtn) duplicateBtn.style.display = selectedLocatorEditable ? '' : 'none';
    propLocatorRename.disabled = !selectedLocatorEditable;
    if (renameBtn) renameBtn.disabled = !selectedLocatorEditable;
    if (pasteBtn) pasteBtn.disabled = !selectedLocatorEditable || !copiedLocatorWorldTransform;
    if (originBtn) originBtn.disabled = !selectedLocatorEditable;

    // Attach editing does not depend on selectedLocatorEditable. In particular,
    // model locators and bones can manage attach data without gaining a gizmo.
    const canEditAttach = editMode;
    propAttachEntity.disabled = !canEditAttach;
    propAttachEntity.style.opacity = canEditAttach ? '1' : '0.5';
    propAttachEntity.placeholder = isSubmodel ? `Attach to ${ownerEntity}` : 'e.g. some_entity_name';
    const setAttachButton = document.getElementById('btn-set-attach') as HTMLButtonElement | null;
    const clearAttachButton = document.getElementById('btn-clear-attach') as HTMLButtonElement | null;
    if (setAttachButton) setAttachButton.disabled = !canEditAttach;
    if (clearAttachButton) clearAttachButton.disabled = !canEditAttach || !propAttachEntity.value.trim();

    if (selectedLocatorEditable) {
        transformCtrl.attach(obj);

        // Snapshot the original position/rotation for Reset
        const rotation = getLocatorRotationDegrees(obj);
        selectedLocatorSnapshot = {
            px: obj.position.x,
            py: obj.position.y,
            pz: obj.position.z,
            rx: rotation[0],
            ry: rotation[1],
            rz: rotation[2],
        };

        // Show hint
        const hintEntry = i18n['transformHint'];
        if (hintEntry) {
            const baseHint = isChinese ? '点击定位器选择 · W 移动 · E 旋转' : hintEntry.en;
            const snapHint = isChinese
                ? 'Alt+左键 视角 · 按住 X 网格吸附 · 按住 V 顶点吸附'
                : 'Alt+left orbit · hold X grid snap · hold V vertex snap';
            transformHint.textContent = `${baseHint} · ${snapHint}`;
        }
        transformHint.classList.remove('hidden');
        transformHint.classList.add('visible');
    } else {
        // View-only position/rotation: detach transform controls
        transformCtrl.detach();
        selectedLocatorSnapshot = null;
        transformHint.classList.add('hidden');
        transformHint.classList.remove('visible');
    }

    locatorSelectionActions.classList.add('hidden');
    setLocatorSelectedStyle(obj, true);

    // Highlight in entity tree
    highlightTreeItem(obj.name);
}

type LocatorSelectionOperation = 'replace' | 'add' | 'remove';

function applyLocatorSelection(objects: THREE.Object3D[], operation: LocatorSelectionOperation) {
    for (const existing of Array.from(selectedLocators)) {
        if (!isLocatorObjectEditable(existing)) {
            selectedLocators.delete(existing);
            setLocatorSelectedStyle(existing, false);
        }
    }
    objects = objects.filter(isLocatorObjectEditable);
    if (operation === 'replace') {
        clearLocatorSelectionStyles();
        selectedLocators.clear();
    }
    for (const obj of objects) {
        if (operation === 'remove') {
            selectedLocators.delete(obj);
            setLocatorSelectedStyle(obj, false);
        } else {
            selectedLocators.add(obj);
        }
    }

    if (selectedLocators.size === 1) {
        selectLocator(Array.from(selectedLocators)[0]!, true, true);
        return;
    }

    selectedLocator = null;
    selectedLocatorEditable = false;
    selectedLocatorSnapshot = null;
    smartDuplicateState = null;
    transformCtrl.detach();
    propsPanel.classList.add('hidden');
    hideSpecialDuplicatePanel(false);
    transformHint.textContent = isChinese
        ? '多选整体变换 · W 移动 · E 旋转'
        : 'Transform selection together · W Translate · E Rotate';
    transformHint.classList.toggle('hidden', !editMode || selectedLocators.size < 2);
    transformHint.classList.toggle('visible', editMode && selectedLocators.size > 1);
    for (const obj of selectedLocators) setLocatorSelectedStyle(obj, true);
    highlightTreeItems(new Set(Array.from(selectedLocators, obj => obj.name)));
    if (editMode && selectedLocators.size > 1) attachMultiTransformPivot();
    updateLocatorSelectionActions();
}

function selectLocatorAtScreenPoint(clientX: number, clientY: number, operation: LocatorSelectionOperation) {
    const target = findLocatorAtScreenPoint(clientX, clientY);
    if (operation === 'replace') {
        if (target && isLocatorObjectEditable(target)) {
            treeSelectionAnchor = target;
            selectLocator(target, true);
        } else {
            deselectLocator();
        }
        return;
    }
    if (!target || !isLocatorObjectEditable(target)) return;
    if (operation === 'add') treeSelectionAnchor = target;
    applyLocatorSelection([target], operation);
}

function selectLocatorsInScreenRect(
    startX: number,
    startY: number,
    endX: number,
    endY: number,
    operation: LocatorSelectionOperation,
) {
    if (!currentModel) return;
    const canvasRect = renderer.domElement.getBoundingClientRect();
    const clickPadding = Math.abs(endX - startX) < 4 && Math.abs(endY - startY) < 4 ? 5 : 0;
    const left = Math.min(startX, endX) - clickPadding;
    const right = Math.max(startX, endX) + clickPadding;
    const top = Math.min(startY, endY) - clickPadding;
    const bottom = Math.max(startY, endY) + clickPadding;
    const worldPosition = new THREE.Vector3();
    const projected = new THREE.Vector3();
    const matches: THREE.Object3D[] = [];

    currentModel.traverse(obj => {
        if (!isLocatorObjectEditable(obj) || !isLocatorVisuallyVisible(obj)) return;
        obj.getWorldPosition(worldPosition);
        projected.copy(worldPosition).project(camera);
        if (projected.z < -1 || projected.z > 1) return;
        const x = canvasRect.left + (projected.x + 1) * canvasRect.width / 2;
        const y = canvasRect.top + (1 - projected.y) * canvasRect.height / 2;
        if (x >= left && x <= right && y >= top && y <= bottom) matches.push(obj);
    });

    if (operation === 'replace') treeSelectionAnchor = matches[matches.length - 1] ?? null;
    applyLocatorSelection(matches, operation);
}

function toggleSelectedLocatorVisibility() {
    const selection = Array.from(selectedLocators).filter(isLocatorObjectEditable);
    if (selection.length === 0) return;
    const shouldShow = selection.every(obj => obj.userData?.userHidden === true);
    if (!shouldShow) lastHiddenLocators = selection.slice();
    for (const obj of selection) {
        obj.userData.userHidden = !shouldShow;
        updateLocatorVisualVisibility(obj);
    }
    selectedLocator = null;
    selectedLocatorEditable = false;
    selectedLocatorSnapshot = null;
    smartDuplicateState = null;
    transformCtrl.detach();
    propsPanel.classList.add('hidden');
    transformHint.classList.add('hidden');
    refreshLocatorVisualVisibility();
    updateLocatorSelectionActions();
}

function restoreLastHiddenLocators() {
    const restorable = lastHiddenLocators.filter(obj => obj.parent && obj.userData?.isLocator);
    for (const obj of restorable) {
        obj.userData.userHidden = false;
        updateLocatorVisualVisibility(obj);
    }
    lastHiddenLocators = [];
    refreshLocatorVisualVisibility();
    if (restorable.length > 0) applyLocatorSelection(restorable, 'replace');
}

function deleteSelectedLocatorObjects() {
    if (!editMode) return;
    const deletable = Array.from(selectedLocators).filter(isLocatorObjectDeletable);
    if (deletable.length === 0) return;
    const names = deletable.map(obj => obj.name);
    vscode.postMessage({ command: 'deleteLocators', locatorNames: names });
    markDocumentModified();

    for (const obj of deletable) {
        removeAttachAtLocator(obj.name);
        const labelKey = `${obj.id}`;
        locatorLabelEls.get(labelKey)?.remove();
        locatorLabelEls.delete(labelKey);
        obj.parent?.remove(obj);
    }
    rebuildVertexSnapMeshCache();
    if (currentEntity) {
        const deletedNames = new Set(names);
        currentEntity.locators = currentEntity.locators?.filter(locator => !deletedNames.has(locator.name));
        currentEntity.attaches = currentEntity.attaches?.filter(attach => !deletedNames.has(attach.locatorName));
        currentEntity.attachData = currentEntity.attachData?.filter(attach => !deletedNames.has(attach.locatorName));
        updateEntityTree(currentEntity, lastParsedMeshFile ?? undefined);
    }
    lastHiddenLocators = lastHiddenLocators.filter(obj => !deletable.includes(obj));
    const remaining = Array.from(selectedLocators).filter(obj => !deletable.includes(obj));
    if (remaining.length > 0) {
        applyLocatorSelection(remaining, 'replace');
    } else {
        deselectLocator();
    }
}

function deselectLocator() {
    clearLocatorSelectionStyles();
    selectedLocators.clear();
    selectedLocator = null;
    selectedLocatorEditable = false;
    selectedLocatorSnapshot = null;
    smartDuplicateState = null;
    multiTransformSnapshot = null;
    treeSelectionAnchor = null;
    transformCtrl.detach();
    propsPanel.classList.add('hidden');
    locatorSelectionActions.classList.add('hidden');
    hideSpecialDuplicatePanel(false);
    transformHint.classList.add('hidden');
    transformHint.classList.remove('visible');
    hidePropAutocomplete();
    highlightTreeItem(null);
}

function updatePropsFromLocator(obj: THREE.Object3D) {
    propPx.value = obj.position.x.toFixed(3);
    propPy.value = obj.position.y.toFixed(3);
    propPz.value = obj.position.z.toFixed(3);

    const rotation = getLocatorRotationDegrees(obj);
    propRx.value = rotation[0].toFixed(2);
    propRy.value = rotation[1].toFixed(2);
    propRz.value = rotation[2].toFixed(2);

    let ownerEntity = '';
    let p = obj.parent;
    while (p) {
        if (p.name.startsWith('attach_')) {
            ownerEntity = p.name.replace('attach_', '');
            break;
        }
        p = p.parent;
    }
    const isSubmodel = ownerEntity !== '';

    const rawName = obj instanceof THREE.Bone ? obj.name.replace(/^.*?__/, '') : obj.name;
    if (isSubmodel) {
        // Find attachEntry inside the submodel's AttachData structure
        let foundEntry: any = null;
        if (currentEntity && currentEntity.attachData) {
            const searchAttachData = (nodes: AttachData[]) => {
                for (const node of nodes) {
                    if (node.entityName === ownerEntity) {
                        if (node.attachData) {
                            foundEntry = node.attachData.find(a => a.locatorName === rawName);
                        }
                        if (foundEntry) return;
                    }
                    if (node.attachData) {
                        searchAttachData(node.attachData);
                    }
                }
            };
            searchAttachData(currentEntity.attachData);
        }
        propAttachEntity.value = foundEntry?.entityName ?? '';
    } else {
        // Populate attach entity from current entity data
        const attachEntry = currentEntity?.attaches?.find(a => a.locatorName === rawName);
        propAttachEntity.value = attachEntry?.entityName ?? '';
    }
    hidePropAutocomplete();
    updateAttachDiagnostic();
}

function applyPropsToLocator() {
    if (!editMode || !selectedLocator) return;
    selectedLocator.position.set(
        parseFloat(propPx.value) || 0,
        parseFloat(propPy.value) || 0,
        parseFloat(propPz.value) || 0,
    );
    const rotation: LocatorVector3 = [
        parseFloat(propRx.value) || 0,
        parseFloat(propRy.value) || 0,
        parseFloat(propRz.value) || 0,
    ];
    setLocatorRotationDegrees(selectedLocator, rotation);
    updateSmartDuplicateStepFromSelected();

    // Update the in-memory preview draft; Save applies it to the document.
    vscode.postMessage({
        command: 'updateLocator',
        locatorName: selectedLocator.name,
        position: [selectedLocator.position.x, selectedLocator.position.y, selectedLocator.position.z],
        rotation: toPdxScriptRotation(rotation),
        scale: 1,
    });
    markDocumentModified();
}

function copySelectedLocatorTransform(): void {
    if (!selectedLocator) return;
    selectedLocator.updateMatrixWorld(true);
    copiedLocatorWorldTransform = selectedLocator.matrixWorld.clone();
    copiedLocatorTransformName = selectedLocator.name;
    const pasteButton = document.getElementById('btn-paste-transform') as HTMLButtonElement | null;
    if (pasteButton) pasteButton.disabled = !selectedLocatorEditable;
    updateLocatorSelectionActions();
    transformHint.textContent = isChinese
        ? `已复制 ${copiedLocatorTransformName} 的当前变换（静态值）`
        : `Copied ${copiedLocatorTransformName} current transform (static value)`;
    transformHint.classList.remove('hidden');
    transformHint.classList.add('visible');
}

function applyWorldTransform(object: THREE.Object3D, worldTransform: THREE.Matrix4): void {
    if (!object.parent) return;
    object.parent.updateMatrixWorld(true);
    const local = object.parent.matrixWorld.clone().invert().multiply(worldTransform);
    const position = new THREE.Vector3();
    const quaternion = new THREE.Quaternion();
    const ignoredScale = new THREE.Vector3();
    local.decompose(position, quaternion, ignoredScale);
    object.position.copy(position);
    object.quaternion.copy(quaternion);
    object.updateMatrixWorld(true);
}

function editableTransformSelection(): THREE.Object3D[] {
    if (selectedLocator && isLocatorObjectEditable(selectedLocator)) return [selectedLocator];
    return Array.from(selectedLocators).filter(isLocatorObjectEditable);
}

function pasteCopiedTransform(): void {
    if (!editMode || !copiedLocatorWorldTransform) return;
    const targets = editableTransformSelection();
    if (targets.length === 0) return;
    for (const target of targets) applyWorldTransform(target, copiedLocatorWorldTransform);
    if (selectedLocator) updatePropsFromLocator(selectedLocator);
    else attachMultiTransformPivot();
    updateLocatorsDraft(targets);
}

function moveSelectionToOrigin(): void {
    if (!editMode) return;
    const targets = editableTransformSelection();
    if (targets.length === 0) return;
    for (const target of targets) target.position.set(0, 0, 0);
    if (selectedLocator) updatePropsFromLocator(selectedLocator);
    else attachMultiTransformPivot();
    updateLocatorsDraft(targets);
}

function renameSelectedLocator(): void {
    if (!editMode || !selectedLocator || !selectedLocatorEditable) return;
    const oldName = selectedLocator.name;
    const newName = propLocatorRename.value.trim();
    const collides = Array.from(getExistingLocatorNames())
        .some(name => name.toLowerCase() === newName.toLowerCase() && name !== oldName);
    const valid = newName.length > 0 && newName.length <= 200 && !/["{}\r\n=]/.test(newName) && !collides;
    propLocatorRename.setCustomValidity(valid ? '' : (isChinese ? '名称无效或已存在' : 'Invalid or duplicate name'));
    if (!valid) {
        propLocatorRename.reportValidity();
        return;
    }
    if (newName === oldName) return;

    vscode.postMessage({ command: 'renameLocator', oldName, newName });
    const axes = selectedLocator.getObjectByName(`${oldName}_axes`);
    const hit = selectedLocator.getObjectByName(`${oldName}_hit`);
    if (axes) axes.name = `${newName}_axes`;
    if (hit) hit.name = `${newName}_hit`;
    selectedLocator.name = newName;
    const label = locatorLabelEls.get(`${selectedLocator.id}`);
    if (label) label.textContent = newName;
    propsName.textContent = newName;
    propLocatorRename.value = newName;
    if (currentEntity) {
        for (const locator of currentEntity.locators ?? []) if (locator.name === oldName) locator.name = newName;
        for (const attach of currentEntity.attaches ?? []) if (attach.locatorName === oldName) attach.locatorName = newName;
        for (const attach of currentEntity.attachData ?? []) if (attach.locatorName === oldName) attach.locatorName = newName;
        for (const state of currentEntity.states ?? []) {
            for (const event of state.particleEvents ?? []) if (event.node === oldName) event.node = newName;
        }
        updateEntityTree(currentEntity, lastParsedMeshFile ?? undefined);
    }
    treeSelectionAnchor = selectedLocator;
    highlightTreeItem(newName);
    markDocumentModified();
}

// ── Properties Panel: Attach Entity Editing ──────────────────────────────────

function hidePropAutocomplete() {
    propAutocompleteList.classList.remove('visible');
    propAutocompleteList.innerHTML = '';
}

function showPropAutocomplete(filter: string) {
    const query = filter.toLowerCase();
    const matches = cachedEntityNames.filter(n => n.toLowerCase().includes(query)).slice(0, 50);
    if (matches.length === 0) {
        hidePropAutocomplete();
        return;
    }
    propAutocompleteList.innerHTML = '';
    for (const name of matches) {
        const item = document.createElement('div');
        item.className = 'ac-item';
        item.tabIndex = 0;
        const idx = name.toLowerCase().indexOf(query);
        if (query && idx >= 0) {
            item.innerHTML = escapeHtml(name.substring(0, idx))
                + `<strong>${escapeHtml(name.substring(idx, idx + query.length))}</strong>`
                + escapeHtml(name.substring(idx + query.length));
        } else {
            item.textContent = name;
        }
        item.addEventListener('click', () => {
            propAttachEntity.value = name;
            hidePropAutocomplete();
            sendUpdateAttach();
        });
        item.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                propAttachEntity.value = name;
                hidePropAutocomplete();
                sendUpdateAttach();
            }
            if (e.key === 'ArrowDown') { e.preventDefault(); (item.nextElementSibling as HTMLElement)?.focus(); }
            if (e.key === 'ArrowUp') { e.preventDefault(); const prev = item.previousElementSibling as HTMLElement | null; if (prev) prev.focus(); else propAttachEntity.focus(); }
            if (e.key === 'Escape') { hidePropAutocomplete(); propAttachEntity.focus(); }
        });
        propAutocompleteList.appendChild(item);
    }
    propAutocompleteList.classList.add('visible');
}

function sendUpdateAttach() {
    if (!editMode || !selectedLocator) return;
    
    // Determine the owner entity for cross-file writing
    let targetEntity = '';
    let p = selectedLocator.parent;
    while (p) {
        if (p.name.startsWith('attach_')) {
            targetEntity = p.name.replace('attach_', '');
            break;
        }
        p = p.parent;
    }

    const rawName = selectedLocator instanceof THREE.Bone ? selectedLocator.name.replace(/^.*?__/, '') : selectedLocator.name;
    vscode.postMessage({
        command: 'updateAttach',
        locatorName: rawName,
        entityName: propAttachEntity.value.trim(),
        targetEntity: targetEntity || undefined
    });
    updateAttachDiagnostic();
}

function selectedAnchorName(): string | undefined {
    if (!selectedLocator) return undefined;
    return selectedLocator instanceof THREE.Bone
        ? selectedLocator.name.replace(/^.*?__/, '')
        : selectedLocator.name;
}

function updateAttachDiagnostic(): void {
    const locatorName = selectedAnchorName();
    const entityName = propAttachEntity.value.trim();
    const diagnostic = locatorName
        ? attachDiagnostics.find(item => item.locatorName === locatorName && (!item.entityName || item.entityName === entityName))
        : undefined;
    let message = diagnostic?.message ?? '';
    let severity = diagnostic?.severity;
    if (!message && entityName && cachedEntityNames.length > 0 && !cachedEntityNames.includes(entityName)) {
        message = isChinese
            ? '被挂载实体定义不存在。保存后该挂载仍无法解析。'
            : 'Attached entity definition is missing and cannot be resolved after save.';
        severity = 'error';
    }
    attachDiagnostic.textContent = message;
    attachDiagnostic.classList.toggle('hidden', !message);
    attachDiagnostic.classList.toggle('error', severity === 'error');
    const openButton = document.getElementById('btn-open-attach-entity') as HTMLButtonElement | null;
    if (openButton) openButton.disabled = !entityName || !cachedEntityNames.includes(entityName);
    const clearButton = document.getElementById('btn-clear-attach') as HTMLButtonElement | null;
    if (clearButton) clearButton.disabled = !editMode || !entityName;
}

propAttachEntity.addEventListener('input', () => {
    if (cachedEntityNames.length === 0) {
        vscode.postMessage({ command: 'requestEntityNames' });
    }
    const val = propAttachEntity.value.trim();
    if (val.length === 0) {
        hidePropAutocomplete();
        updateAttachDiagnostic();
        return;
    }
    showPropAutocomplete(val);
    updateAttachDiagnostic();
});

propAttachEntity.addEventListener('focus', () => {
    if (cachedEntityNames.length === 0) {
        vscode.postMessage({ command: 'requestEntityNames' });
    }
    const val = propAttachEntity.value.trim();
    if (val.length > 0) showPropAutocomplete(val);
});

propAttachEntity.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !propAutocompleteList.classList.contains('visible')) {
        sendUpdateAttach();
    }
    if (e.key === 'ArrowDown') {
        e.preventDefault();
        const first = propAutocompleteList.querySelector('.ac-item') as HTMLElement | null;
        first?.focus();
    }
    if (e.key === 'Escape') {
        hidePropAutocomplete();
    }
});

document.getElementById('btn-set-attach')?.addEventListener('click', sendUpdateAttach);
document.getElementById('btn-clear-attach')?.addEventListener('click', () => {
    propAttachEntity.value = '';
    hidePropAutocomplete();
    sendUpdateAttach();
    updateAttachDiagnostic();
});
document.getElementById('btn-open-attach-entity')?.addEventListener('click', () => {
    const entityName = propAttachEntity.value.trim();
    if (entityName) vscode.postMessage({ command: 'openEntityDefinition', entityName });
});

function highlightTreeItems(names: Set<string>) {
    const items = entityTree.querySelectorAll('.tree-item');
    items.forEach(item => {
        const el = item as HTMLElement;
        const label = el.querySelector('.tree-label')?.textContent ?? '';
        const locatorName = el.dataset.locator ?? label;
        el.classList.toggle('selected', el.classList.contains('tree-locator') && names.has(locatorName));
    });
}

function highlightTreeItem(name: string | null) {
    highlightTreeItems(name ? new Set([name]) : new Set());
}



// ── Animation System ─────────────────────────────────────────────────────────

/**
 * Convert a ParsedAnimation into a Three.js AnimationClip.
 * Creates keyframe tracks that reference bone names in the scene graph.
 * boneNameMap: maps animation bone index → actual scene bone name
 */
function pdxAnimToClip(
    anim: ParsedAnimation,
    clipName: string,
    boneNameMap?: Map<number, string>,
    translationScale = 1.0,
): THREE.AnimationClip {
    const tracks: THREE.KeyframeTrack[] = [];
    const duration = (anim.sampleCount - 1) / anim.fps;

    for (let boneIdx = 0; boneIdx < anim.bones.length; boneIdx++) {
        const bone = anim.bones[boneIdx]!;
        // Use remapped name if available, otherwise original
        const targetName = boneNameMap?.get(boneIdx) ?? bone.name;

        const tCount = bone.translations ? Math.floor(bone.translations.length / 3) : 0;
        const qCount = bone.rotations ? Math.floor(bone.rotations.length / 4) : 0;
        const sCount = bone.scales ? bone.scales.length : 0;
        // Only a *sampled* scale is a pose. The parser also fills the declared `s` of an unmasked
        // channel with its single base value, but that value is a rig record: TTZJ_YHTT's bones
        // declare `1` while their bind is `1/30`, and keying it shrank the whole ship thirtyfold.
        const sampledScale = (bone.animatedChannels ?? '').includes('s');

        if (tCount === 0 && qCount === 0 && sCount === 0) continue;

        const makeTimes = (n: number) => {
            const times = new Float32Array(n);
            for (let i = 0; i < n; i++) times[i] = i / anim.fps;
            return times as unknown as number[];
        };

        // Translation track
        if (bone.translations && tCount > 0) {
            const translationData = scaleFloat32Array(bone.translations, translationScale);
            tracks.push(new THREE.VectorKeyframeTrack(
                `${targetName}.position`,
                makeTimes(tCount),
                translationData as unknown as number[],
            ));
        }

        // Rotation track (quaternion xyzw)
        if (bone.rotations && qCount > 0) {
            tracks.push(new THREE.QuaternionKeyframeTrack(
                `${targetName}.quaternion`,
                makeTimes(qCount),
                bone.rotations as unknown as number[],
            ));
        }

        // Scale track (uniform → expand to xyz); only when `sa` actually samples scale.
        if (sampledScale && bone.scales && sCount > 0) {
            const scaleData = new Float32Array(sCount * 3);
            for (let i = 0; i < sCount; i++) {
                const s = bone.scales[i]!;
                scaleData[i * 3] = s;
                scaleData[i * 3 + 1] = s;
                scaleData[i * 3 + 2] = s;
            }
            tracks.push(new THREE.VectorKeyframeTrack(
                `${targetName}.scale`,
                makeTimes(sCount),
                scaleData as unknown as number[],
            ));
        }
    }

    const clip = new THREE.AnimationClip(clipName, duration > 0 ? duration : 1 / anim.fps, tracks);
    return clip;
}

/**
 * Initialize animations from decoded buffers.
 * Creates AnimationMixer on the modelGroup and parses all clips.
 * animData: Map of animName → { buffer, stateName }
 */
function initAnimations(animBuffers: Map<string, ArrayBuffer>, translationScale = 1.0) {
    if (!currentModel) return;

    // Clean up previous mixer
    if (mixer) {
        mixer.stopAllAction();
        mixer.uncacheRoot(currentModel);
        mixer = null;
    }
    animationClips.clear();
    currentAction = null;

    mixer = new THREE.AnimationMixer(currentModel);

    // Build bone name map from ROOT ENTITY skeleton only (not child entity bones).
    // Child bones are prefixed with their entity name to avoid name collisions
    // (e.g., both parent and child having a bone named "root"), which would cause
    // AnimationMixer to bind animation tracks to the wrong bone.
    const sceneBones: THREE.Bone[] = [];
    const rootSkelBone = currentModel.children.find(
        c => c.userData?.isSkeleton,
    );
    if (rootSkelBone) {
        rootSkelBone.traverse(obj => {
            if (obj instanceof THREE.Bone) sceneBones.push(obj);
        });
    }
    const boneNameMap = new Map<number, string>();
    for (let i = 0; i < sceneBones.length; i++) {
        boneNameMap.set(i, sceneBones[i]!.name);
    }


    for (const [animName, buffer] of animBuffers) {
        try {
            const parsed = parsePdxAnim(buffer);
            const clip = pdxAnimToClip(parsed, animName, boneNameMap, translationScale);
            animationClips.set(animName, clip);
        } catch {
        }
    }


    // Auto-play the first available clip
    const firstClip = animationClips.values().next().value;
    if (firstClip) {
        switchAnimation(firstClip);
    }

    // Show timeline
    showTimeline(true);
}

/**
 * Switch to a different AnimationClip with crossfade.
 */
function switchAnimation(clip: THREE.AnimationClip) {
    if (!mixer) return;

    const newAction = mixer.clipAction(clip);
    newAction.setLoop(animLooping ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
    newAction.clampWhenFinished = !animLooping;

    if (currentAction && currentAction !== newAction) {
        // Crossfade from old to new
        newAction.reset();
        newAction.play();
        currentAction.crossFadeTo(newAction, 0.3, true);
    } else {
        newAction.reset();
        newAction.play();
    }

    currentAction = newAction;
    setAnimationPlayback(true);
}

/**
 * Show/hide the animation timeline bar.
 */
function showTimeline(show: boolean) {
    const timeline = document.getElementById('timeline');
    if (timeline) timeline.style.display = show ? 'flex' : 'none';
}

/**
 * Update the timeline scrub bar and time display.
 */
function updateTimelineUI() {
    if (!currentAction) return;
    const scrub = document.getElementById('anim-scrub') as HTMLInputElement | null;
    const timeDisplay = document.getElementById('anim-time');
    if (!scrub || !timeDisplay) return;

    const time = currentAction.time;
    const duration = currentAction.getClip().duration;

    scrub.max = '1000';
    scrub.value = String(Math.round((time / duration) * 1000));

    const fmt = (t: number) => {
        const s = Math.floor(t);
        const ms = Math.floor((t - s) * 10);
        return `${s}.${ms}`;
    };
    timeDisplay.textContent = `${fmt(time)} / ${fmt(duration)}s`;
}

function hasPlayableAnimation(): boolean {
    return !!currentAction || childMixers.some(entry => !!entry.currentAction);
}

function setAnimationPlayback(playing: boolean): boolean {
    if (!hasPlayableAnimation()) return false;
    isAnimPlaying = playing;
    if (currentAction) currentAction.paused = !playing;
    for (const entry of childMixers) {
        if (entry.currentAction) entry.currentAction.paused = !playing;
    }
    const playBtn = document.getElementById('btn-anim-play');
    if (playBtn) {
        playBtn.textContent = playing ? '⏸' : '▶';
        playBtn.title = playing
            ? (isChinese ? '暂停（Space）' : 'Pause (Space)')
            : (isChinese ? '播放（Space）' : 'Play (Space)');
    }
    if (playing) clock.start();
    return true;
}

function toggleAnimationPlayback(): boolean {
    return setAnimationPlayback(!isAnimPlaying);
}

const textureCache = new EntityTextureCache();
let modelEpoch = 0;

function upgradeSubmeshMaterial(mesh: THREE.Mesh, textures: ResolvedTextures): Promise<void> {
    const epoch = modelEpoch;
    return upgradeEntityMaterial(mesh, textures, {
        textureCache,
        getEnvMapIntensity: currentEnvMapIntensity,
        isCurrent: () => !isDisposed && epoch === modelEpoch && mesh.parent !== null,
        onError: error => console.error('[Material] Upgrade failed:', error),
        starPreset: () => envController?.currentPreset ?? null,
        atmosphere: () => {
            const info = currentEntity?.planetClasses?.[0];
            return info
                ? { color: info.atmosphereColor, intensity: info.atmosphereIntensity }
                : null;
        },
        primaryColor: () => flagColorUniform.value,
        customizeShader(shader, hasSpecAtCompile) {
            shader.uniforms.pdxFlagColor = flagColorUniform;
            shader.fragmentShader = 'uniform vec3 pdxFlagColor;\n' + shader.fragmentShader;
            if (hasSpecAtCompile) {
                shader.fragmentShader = shader.fragmentShader.replace(
                    '#include <metalnessmap_fragment>', pdxFlagColorLightingFragment);
            }
        },
    });
}

// ── Model Loading ────────────────────────────────────────────────────────────

let totalTriangles = 0;
let totalVertices = 0;

async function loadModel(entity: EntityData, meshBuffer: ArrayBuffer | undefined) {
    modelEpoch++;
    // Deselect and clear labels
    deselectLocator();
    disposeStateParticles();
    clearAnimatables();
    lastHiddenLocators = [];
    clearLocatorLabels();

    // Clear previous model
    if (currentModel) {
        scene.remove(currentModel);
        currentModel.traverse((obj) => {
            if (obj instanceof THREE.Mesh) {
                obj.geometry.dispose();
                if (obj.material instanceof THREE.Material) obj.material.dispose();
            }
        });
        currentModel = null;
    }
    if (locatorHelpers) {
        scene.remove(locatorHelpers);
        locatorHelpers = null;
    }
    if (skeletonHelper) {
        scene.remove(skeletonHelper);
        skeletonHelper = null;
    }
    // Clean up animations
    if (mixer) {
        mixer.stopAllAction();
        mixer = null;
    }
    for (const cm of childMixers) cm.mixer.stopAllAction();
    childMixers.length = 0;
    boneAttachments.length = 0;
    animationClips.clear();
    currentAction = null;
    showTimeline(false);

    currentEntity = entity;
    totalTriangles = 0;
    totalVertices = 0;

    if (!meshBuffer) {
        // No mesh data — this entity may only have attach directives (e.g., turret_entity).
        // Create an empty model group so attachments and entity tree still work.
        const modelGroup = new THREE.Group();
        modelGroup.name = entity.name;
        const scale = entity.scale ?? 1.0;
        modelGroup.scale.setScalar(scale);
        modelGroup.rotation.y = Math.PI;

        // Still set up locator helpers for script-defined locators
        locatorHelpers = new THREE.Group();
        locatorHelpers.name = 'locators';
        if (entity.locators) {
            for (const loc of entity.locators) {
                const group = createLocatorGroup(loc.name, 0.5, 'script');
                applyScriptLocatorTransform(group, loc);
                locatorHelpers.add(group);
            }
        }
        modelGroup.add(locatorHelpers);
        scene.add(modelGroup);
        currentModel = modelGroup;

        // Load attach children if any
        if (entity.attachData && entity.attachData.length > 0) {
            const initialState = chooseStateVariant(entity.states, entity.defaultState ?? '', null);
            await loadAttachChildren(
                entity.attachData, locatorHelpers, modelGroup,
                initialState?.name ?? entity.defaultState, initialState,
            );
        }

        fitCameraToModel(modelGroup);
        updateInfoPanel(entity);
        lastParsedMeshFile = null;
        updateEntityTree(entity);
        updateStateSelector(entity);
        showLoading(false);
        emptyState.style.display = 'none';
        return;
    }

    showLoading(true, 'Parsing mesh...');

    try {
        // Parse mesh (synchronous for now; use Worker for files >10MB)
        const parsed: ParsedMeshFile = parsePdxMesh(meshBuffer, (pct) => {
            setProgress(pct, `Parsing mesh... ${pct}%`);
        });

        showLoading(true, 'Building geometry...');

        const modelGroup = new THREE.Group();
        modelGroup.name = entity.name;

        // Apply entity scale
        const scale = entity.scale ?? 1.0;
        modelGroup.scale.setScalar(scale);

        // Maya Z+ forward → Three.js Z- forward: rotate 180° around Y
        modelGroup.rotation.y = Math.PI;

        // Scale mesh-space data from the .gfx pdxmesh definition into entity space.
        const meshScale = entity.meshScale ?? 1.0;

        // Build skeleton + GPU skinning
        let sharedBoneRoot: THREE.Bone | null = null;
        let sharedSkeleton: THREE.Skeleton | null = null;
        // The rig's authored uniform scale, removed from the bones and carried by the geometry:
        // the engine draws `vertex x inverseBind`, so a `1/30` export belongs on the vertices.
        let sharedBindScale = 1;
        const firstSkelShape = parsed.shapes.find(s => s.skeleton.length > 0);
        if (firstSkelShape) {
            const skelResult = buildSkeletonFromParsedBones(firstSkelShape.skeleton, meshScale, true);
            if (skelResult) {
                sharedBoneRoot = skelResult.root;
                sharedBoneRoot.userData.isSkeleton = true;
                sharedBindScale = skelResult.bindScale;
                modelGroup.add(sharedBoneRoot);
                // Let THREE.js compute boneInverses from bone positions
                sharedSkeleton = new THREE.Skeleton(skelResult.orderedBones);
            }
        }

        // Find leaf bone index (deepest in first chain) for non-skinned meshes
        let leafBoneIndex = 0;
        if (sharedSkeleton) {
            let cur = sharedSkeleton.bones[0];
            while (cur) {
                let next: THREE.Bone | null = null;
                for (const c of cur.children) {
                    if (c instanceof THREE.Bone) { next = c; break; }
                }
                if (!next) break;
                cur = next;
            }
            if (cur) leafBoneIndex = Math.max(0, sharedSkeleton.bones.indexOf(cur));
        }

        const materialUpgradeTasks: Array<{ mesh: THREE.Mesh | THREE.SkinnedMesh, textures: ResolvedTextures }> = [];
        let rootSubmeshIndexCounter = 0;
        for (const shape of parsed.shapes) {
            // The file is a list of objects, each with its own `skeleton`; an object that declared
            // none is drawn in place even when another object in the file is animated.
            const shapeIsSkinned = submeshIsSkinned(sharedSkeleton !== null, shape.skeleton.length > 0);
            let meshIndexInShape = 0;
            for (const subMesh of shape.meshes) {
                const submeshIndex = rootSubmeshIndexCounter++;
                const currentMeshIndexInShape = meshIndexInShape++;
                
                // Skinned submeshes are drawn at the rig's authored scale; the bind scale is baked
                // here so the bones can stay scale-free (see `buildSkeletonFromParsedBones`).
                const geo = buildGeometry(subMesh, shapeIsSkinned ? meshScale / sharedBindScale : meshScale);
                const meshMat = subMesh.material;
                const textures = resolveSubmeshTextures(submeshIndex, subMesh.name, {
                    shader: meshMat.shader,
                    diffuse: meshMat.diffuse,
                    normal: meshMat.normal,
                    specular: meshMat.specular,
                }, entity, currentMeshIndexInShape, true);

                const material = createPlaceholderMaterial(textures);
                let mesh: THREE.Mesh | THREE.SkinnedMesh;
                if (shapeIsSkinned && sharedSkeleton) {
                    // Non-skinned meshes: bind all verts to leaf bone
                    if (!subMesh.skin) {
                        const vc = subMesh.positions.length / 3;
                        const si = new Uint16Array(vc * 4);
                        const sw = new Float32Array(vc * 4);
                        for (let v = 0; v < vc; v++) {
                            si[v * 4] = leafBoneIndex;
                            sw[v * 4] = 1.0;
                        }
                        geo.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
                        geo.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
                    }
                    const skinned = new THREE.SkinnedMesh(geo, material);
                    skinned.bind(sharedSkeleton, new THREE.Matrix4());
                    mesh = skinned;
                } else {
                    mesh = new THREE.Mesh(geo, material);
                }
                mesh.name = `submesh_${submeshIndex}`;

                totalTriangles += (subMesh.indices.length / 3);
                totalVertices += (subMesh.positions.length / 3);

                modelGroup.add(mesh);
                materialUpgradeTasks.push({ mesh, textures });
            }
        }
        Promise.all(materialUpgradeTasks.map(t => upgradeSubmeshMaterial(t.mesh, t.textures))).catch(e => console.error(e));

        // Debug: root mesh bounding box
        const rootBBox = new THREE.Box3();
        modelGroup.traverse(obj => { if ((obj as THREE.Mesh).isMesh) { (obj as THREE.Mesh).geometry.computeBoundingBox(); rootBBox.expandByObject(obj); } });
        if (!rootBBox.isEmpty()) {
            // bounding box computed — no additional debug action needed
        }

        // ── Locator Visualization ────────────────────────────────────
        locatorHelpers = new THREE.Group();
        locatorHelpers.name = 'locators';

        // Track which locators come from mesh vs script
        const meshLocatorNames = new Set<string>();

        for (const loc of parsed.locators) {
            const group = createLocatorGroup(loc.name, 0.5, 'mesh');
            applyLocatorTransform(group, loc);
            // Mesh-embedded locators are in pre-meshScale space; scale position to entity space
            if (meshScale !== 1.0) {
                group.position.multiplyScalar(meshScale);
            }


            // If locator has a parent bone, attach it to that bone so it follows animation
            if (loc.parentBone && sharedBoneRoot) {
                const parentBone = modelGroup.getObjectByName(loc.parentBone);
                if (parentBone) {
                    parentBone.add(group);
                } else {
                    locatorHelpers.add(group);
                }
            } else {
                locatorHelpers.add(group);
            }
            meshLocatorNames.add(loc.name);
        }

        // Script-defined locators (override or new)
        if (entity.locators) {
            for (const loc of entity.locators) {
                const existing: THREE.Object3D | undefined = locatorHelpers.getObjectByName(loc.name);
                if (existing && loc.position) {
                    applyScriptLocatorTransform(existing, loc);
                    existing.userData = { source: 'override', isLocator: true };
                    if (loc.parentJoint && !mountScriptLocatorOnJoint(existing, modelGroup, loc.parentJoint)) {
                        if (existing.parent !== locatorHelpers) locatorHelpers.add(existing);
                    }
                    updateLocatorVisualVisibility(existing);
                } else if (loc.position) {
                    const group = createLocatorGroup(loc.name, 0.4, 'script');
                    applyScriptLocatorTransform(group, loc);
                    if (!mountScriptLocatorOnJoint(group, modelGroup, loc.parentJoint)) {
                        locatorHelpers.add(group);
                    }
                }
            }
        }

        modelGroup.add(locatorHelpers);

        // ── Skeleton Visualization ───────────────────────────────────
        try {
            if (sharedBoneRoot) {
                modelGroup.updateMatrixWorld(true);
                skeletonHelper = new THREE.SkeletonHelper(modelGroup);
                skeletonHelper.visible = bonesToggle.checked;
                (skeletonHelper.material as THREE.LineBasicMaterial).color.setHex(0x4fc3f7);
                (skeletonHelper.material as THREE.LineBasicMaterial).linewidth = 1;
                (skeletonHelper.material as THREE.LineBasicMaterial).depthTest = false;
                skeletonHelper.renderOrder = 999;
                scene.add(skeletonHelper);
            }
        } catch {
            skeletonHelper = null;
        }

        scene.add(modelGroup);
        currentModel = modelGroup;

        // ── Recursive Attach Loading ─────────────────────────────────
        if (entity.attachData && entity.attachData.length > 0) {
            setProgress(80, 'Loading attachments...');
            const initialState = chooseStateVariant(entity.states, entity.defaultState ?? '', null);
            await loadAttachChildren(
                entity.attachData, locatorHelpers, modelGroup,
                initialState?.name ?? entity.defaultState, initialState,
            );
        }

        // Fit camera to model (only mesh geometry, not bones/locators)
        fitCameraToModel(modelGroup);

        // Update UI
        updateInfoPanel(entity, parsed);
        lastParsedMeshFile = parsed;
        updateEntityTree(entity, parsed);
        updateStateSelector(entity);
        showLoading(false);
        emptyState.style.display = 'none';

    } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        showError(`Failed to load mesh: ${msg}`);
        showLoading(false);
    }
}

/**
 * Recursively load and mount child entities at their locator positions.
 * @param parentStateName The active state name from the parent entity, used by children with getStateFromParent=true
 */
async function loadAttachChildren(
    children: AttachData[],
    parentLocators: THREE.Group,
    parentGroup: THREE.Group,
    parentStateName?: string,
    parentState?: EntityStateData,
) {
    await Promise.all(children.map(async (child) => {
        try {
            // Find the attach target:
            // 1. Direct children of parentLocators (locator helpers)
            // 2. Bone-parented locators (locators attached to bones in the skeleton)
            // 3. Bones themselves
            let locator: THREE.Object3D | undefined = parentLocators.children.find(c => c.name === child.locatorName);
            let attachType = 'locator';
            if (!locator) {
                // Search bone-parented locators and bones throughout the model
                parentGroup.traverse(obj => {
                    if (!locator && obj.name === child.locatorName && obj.userData?.isLocator) {
                        locator = obj;
                    }
                });
                if (locator) {
                    attachType = 'bone-locator';
                }
            }
            if (!locator) {
                //Search for bones: bone names may have entity prefixes (such as "entityName__root"),
                // So match both exact names and names ending in "__locatorName"
                parentGroup.traverse(obj => {
                    if (!locator && obj instanceof THREE.Bone) {
                        if (obj.name === child.locatorName || obj.name.endsWith(`__${child.locatorName}`)) {
                            locator = obj;
                        }
                    }
                });
                if (locator) {
                    attachType = 'bone';
                }
            }
            if (!locator) {
                console.warn(`[Attach] Target "${child.locatorName}" not found for "${child.entityName}" — attaching to parent root`);
                locator = parentGroup;
                attachType = 'fallback';
            }

            const childGroup = new THREE.Group();
            childGroup.name = `attach_${child.entityName}`;

            // Dedicated locator group to avoid name collisions with bones/meshes
            const childLocatorGroup = new THREE.Group();
            childLocatorGroup.name = 'locators';

            // Apply child entity scale
            const scale = child.scale ?? 1.0;
            childGroup.scale.setScalar(scale);

            // Scale mesh-space data from the child .gfx pdxmesh definition into entity space.
            const childMeshScale = child.meshScale ?? 1.0;

            if (child.meshBase64) {
                // Decode mesh buffer
                const meshBuffer = decodeModelBase64(child.meshBase64);

                const parsed = parsePdxMesh(meshBuffer);

                // Build child entity data for texture resolution
                const childEntityData: EntityData = {
                    name: child.entityName,
                    resolvedMeshSettings: child.resolvedMeshSettings,
                    textureMap: child.textureMap,
                    gameData: child.gameData,
                };

                // Build skeleton for child entity.
                // Prefix child bone names with entity name to avoid collisions
                // with parent bones (e.g., both having a bone named "root").
                // This prevents the parent's AnimationMixer from accidentally
                // binding its animation tracks to child bones.
                const childBonePrefix = `${child.entityName}__`;
                const firstChildSkelShape = parsed.shapes.find(s => s.skeleton.length > 0);
                let childSkeleton: THREE.Skeleton | null = null;
                let childBindScale = 1;
                let childLeafBoneIndex = 0;
                if (firstChildSkelShape) {
                    const childSkelResult = buildSkeletonFromParsedBones(firstChildSkelShape.skeleton, childMeshScale, true);
                    if (childSkelResult) {
                        childBindScale = childSkelResult.bindScale;
                        // Prefix all child bone names to avoid name collisions
                        for (const bone of childSkelResult.orderedBones) {
                            bone.name = `${childBonePrefix}${bone.name}`;
                        }
                        childGroup.add(childSkelResult.root);
                        childSkeleton = new THREE.Skeleton(childSkelResult.orderedBones);
                        let deepest = childSkeleton.bones[0];
                        while (deepest) {
                            const next = deepest.children.find((c): c is THREE.Bone => c instanceof THREE.Bone);
                            if (!next) break;
                            deepest = next;
                        }
                        if (deepest) childLeafBoneIndex = Math.max(0, childSkeleton.bones.indexOf(deepest));
                    }
                }

                // Build geometry and materials for child
                const materialUpgradeTasks: Array<{ mesh: THREE.Mesh | THREE.SkinnedMesh, textures: ResolvedTextures }> = [];
                let submeshIndexCounter = 0;
                for (const shape of parsed.shapes) {
                    const shapeIsSkinned = submeshIsSkinned(childSkeleton !== null, shape.skeleton.length > 0);
                    let meshIndexInShape = 0;
                    for (const subMesh of shape.meshes) {
                        const submeshIndex = submeshIndexCounter++;
                        const currentMeshIndexInShape = meshIndexInShape++;
                        
                        // Same authored-scale rule as the root path: the bones stay scale-free
                        // and the skinned geometry carries the rig's `1 / bindScale`.
                        const geo = buildGeometry(subMesh, shapeIsSkinned ? childMeshScale / childBindScale : childMeshScale);
                        const meshMat = subMesh.material;
                        const textures = resolveSubmeshTextures(submeshIndex, subMesh.name, {
                            shader: meshMat.shader,
                            diffuse: meshMat.diffuse,
                            normal: meshMat.normal,
                            specular: meshMat.specular,
                        }, childEntityData, currentMeshIndexInShape, true);

                        const material = createPlaceholderMaterial(textures);
                        let mesh: THREE.Mesh | THREE.SkinnedMesh;
                        if (shapeIsSkinned && childSkeleton) {
                            // A submesh without its own `skin` belongs to an object that did declare a
                            // skeleton; bind it rigidly to the deepest bone, as the root path does.
                            if (!subMesh.skin) {
                                const vc = subMesh.positions.length / 3;
                                const si = new Uint16Array(vc * 4);
                                const sw = new Float32Array(vc * 4);
                                for (let v = 0; v < vc; v++) {
                                    si[v * 4] = childLeafBoneIndex;
                                    sw[v * 4] = 1.0;
                                }
                                geo.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
                                geo.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
                            }
                            const skinned = new THREE.SkinnedMesh(geo, material);
                            skinned.bind(childSkeleton, new THREE.Matrix4());
                            mesh = skinned;
                        } else {
                            mesh = new THREE.Mesh(geo, material);
                        }
                        mesh.name = `${child.entityName}_submesh_${submeshIndex}`;

                        totalTriangles += (subMesh.indices.length / 3);
                        totalVertices += (subMesh.positions.length / 3);

                        childGroup.add(mesh);
                        materialUpgradeTasks.push({ mesh, textures });
                    }
                }
                Promise.all(materialUpgradeTasks.map(t => upgradeSubmeshMaterial(t.mesh, t.textures))).catch(e => console.error(e));

                // Add mesh-embedded locators — respect parentBone just like root entity.
                // Locators WITH parentBone attach to their specific bone (follow that bone's animation).
                // Locators WITHOUT parentBone stay in childLocatorGroup (independent of skeleton).
                const childBoneRoot = childGroup.children.find(c => c instanceof THREE.Bone) as THREE.Bone | undefined;
                for (const loc of parsed.locators) {
                    const group = createLocatorGroup(loc.name, 0.3, 'mesh');
                    applyLocatorTransform(group, loc);
                    // The child skeleton is normalized and the skinned geometry carries
                    // childMeshScale / childBindScale; locators in that same mesh space have to
                    // receive the same factor or an attach mounted on a non-unit bind rig drifts.
                    const childLocatorScale = childSkeleton ? childMeshScale / childBindScale : childMeshScale;
                    if (childLocatorScale !== 1.0) {
                        group.position.multiplyScalar(childLocatorScale);
                    }
                    // Mirror root entity logic: attach to specific parent bone if defined
                    // Use prefixed bone name since child bones were renamed
                    if (loc.parentBone && childBoneRoot) {
                        const prefixedBoneName = `${childBonePrefix}${loc.parentBone}`;
                        const parentBone = childGroup.getObjectByName(prefixedBoneName);
                        if (parentBone) {
                            parentBone.add(group);
                        } else {
                            childLocatorGroup.add(group);
                        }
                    } else {
                        childLocatorGroup.add(group);
                    }
                }
            }

            // Add script-defined locators (override existing mesh locators or add new ones)
            if (child.locators && child.locators.length > 0) {
                for (const loc of child.locators) {
                    const existing: THREE.Object3D | undefined = childLocatorGroup.getObjectByName(loc.name);
                    if (existing) {
                        applyScriptLocatorTransform(existing, loc);
                        existing.userData = { source: 'override', isLocator: true };
                        if (loc.parentJoint && !mountScriptLocatorOnJoint(
                            existing, childGroup, loc.parentJoint, `${child.entityName}__`,
                        )) {
                            if (existing.parent !== childLocatorGroup) childLocatorGroup.add(existing);
                        }
                        updateLocatorVisualVisibility(existing);
                    } else {
                        const group = createLocatorGroup(loc.name, 0.3, 'script');
                        applyScriptLocatorTransform(group, loc);
                        if (!mountScriptLocatorOnJoint(group, childGroup, loc.parentJoint, `${child.entityName}__`)) {
                            childLocatorGroup.add(group);
                        }
                    }
                }
            }

            // Attach childLocatorGroup to childGroup (NOT to leaf bone).
            // Bone-parented locators are already attached to their specific bones above.
            // This group only contains bone-independent locators.
            childGroup.add(childLocatorGroup);

            // Mount child at the locator position in parent's coordinate space
            if (attachType === 'bone' && locator instanceof THREE.Bone) {
                // Bone mounting: Do not directly add bones to the scene graph subtree.
                // Otherwise, the SkinnedMesh of the submodel will be severely deformed by the double transformation of the bone's matrixWorld.
                // Mount to parentGroup instead and manually synchronize the bone's world position/rotation in the animation loop.
                parentGroup.add(childGroup);
                boneAttachments.push({
                    bone: locator,
                    group: childGroup,
                    parentGroup: parentGroup,
                    entityScale: scale,  //Save the original entity scale of the submodel
                });
                //Synchronize the position immediately: convert the bone world transformation to the local space of parentGroup
                locator.updateWorldMatrix(true, false);
                parentGroup.updateWorldMatrix(true, false);
                _baParentInverse.copy(parentGroup.matrixWorld).invert();
                _baParentInverse.multiply(locator.matrixWorld);
                _baParentInverse.decompose(_baLocalPos, _baLocalQuat, _baLocalScale);
                childGroup.position.copy(_baLocalPos);
                childGroup.quaternion.copy(_baLocalQuat);
                // Bones pass uniform scale to submodels
                const boneUniformScale = Math.cbrt(_baLocalScale.x * _baLocalScale.y * _baLocalScale.z);
                childGroup.scale.setScalar(boneUniformScale * scale);
            } else {
                locator.add(childGroup);
            }


            // Initialize the child entity's own state machine. `propagate_state` on the parent state
            // wins over `get_state_from_parent` and the child's default; with neither, the child
            // keeps its own default state.
            const childStates = child.states ?? [];
            const targetStateName = childStateTarget(
                parentState,
                child.group,
                child.getStateFromParent === true,
                parentStateName ?? '',
                child.defaultState,
            );
            const targetStateData = chooseStateVariant(childStates, targetStateName ?? '', null);
            const childActiveState = targetStateName;
            const childMixer = new THREE.AnimationMixer(childGroup);
            // Only collect THIS child entity's bones (already prefixed with childBonePrefix).
            // Avoid traversing into grandchild entities which have their own prefixed bones.
            const childBones: THREE.Bone[] = [];
            const childSkelBone = childGroup.children.find(c => c instanceof THREE.Bone);
            if (childSkelBone) {
                childSkelBone.traverse(obj => {
                    if (obj instanceof THREE.Bone) childBones.push(obj);
                });
            }
            // Build bone name map: animation bone index → prefixed scene bone name.
            // The animation file uses un-prefixed names, but scene bones are prefixed,
            // so we map by index order (same as the skeleton construction order).
            const childBoneNameMap = new Map<number, string>();
            for (let i = 0; i < childBones.length; i++) childBoneNameMap.set(i, childBones[i]!.name);

            const clipMap = new Map<string, THREE.AnimationClip>();
            for (const animEntry of child.animations ?? []) {
                try {
                    const bin = atob(animEntry.animBase64);
                    const buf = new Uint8Array(bin.length);
                    for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
                    const clip = pdxAnimToClip(parsePdxAnim(buf.buffer), animEntry.animName, childBoneNameMap, childMeshScale);
                    // A state may share an animation with another state; key by both so the state
                    // machine can find the clip by `state.animation` or by the state name.
                    clipMap.set(animEntry.animName, clip);
                    if (!clipMap.has(animEntry.stateName)) clipMap.set(animEntry.stateName, clip);
                } catch {
                }
            }

            const clipKey = targetStateData?.animation ?? targetStateName;
            const targetClip = clipKey ? clipMap.get(clipKey) : undefined;
            let childCurrentAction: THREE.AnimationAction | null = null;
            if (targetClip) {
                childCurrentAction = childMixer.clipAction(targetClip);
                const loop = targetStateData?.looping !== false;
                childCurrentAction.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
                childCurrentAction.clampWhenFinished = !loop;
                childCurrentAction.reset();
                childCurrentAction.time = stateStartTime(targetClip.duration, targetStateData);
                childCurrentAction.play();
            }

            childMixers.push({
                mixer: childMixer,
                clips: clipMap,
                getStateFromParent: child.getStateFromParent === true,
                currentAction: childCurrentAction,
                states: childStates,
                currentStateName: targetStateName,
                currentStateData: targetStateData,
                defaultState: child.defaultState,
                currentStateSpeed: stateSpeed(targetStateData),
                stateClockSeconds: 0,
                stateClockLimitSeconds: targetStateData?.nextState
                    ? ((targetStateData.stateTime ?? 0) > 0
                        ? targetStateData.stateTime!
                        : (targetClip && targetStateData.looping === false ? targetClip.duration : 0))
                    : 0,
                attachGroup: child.group,
                parentEntityRoot: parentGroup,
                entityRoot: childGroup,
                playbackRate: child.playbackRate ?? 1,
            });
            if (childCurrentAction) {
                isAnimPlaying = true;
                clock.start();
            }
            setParticleRuntimeEvents(
                childGroup, childStates, targetStateName, targetStateData?.animation,
                child.playbackRate ?? 1, targetStateData,
            );

            // Recursively load grandchildren, propagating the active state and its own mapping.
            if (child.attachData && child.attachData.length > 0) {
                await loadAttachChildren(
                    child.attachData as AttachData[], childLocatorGroup, childGroup,
                    childActiveState, targetStateData,
                );
            }
        } catch (e) {
            console.warn(`[Attach] Failed to load "${child.entityName}":`, e);
        }
    }));
}

function fitCameraToModel(model: THREE.Object3D) {
    // Compute bounding box from mesh geometry only (exclude bones, locators, helpers)
    const box = new THREE.Box3();
    model.traverse(obj => {
        if (obj instanceof THREE.Mesh && obj.geometry) {
            obj.geometry.computeBoundingBox();
            if (obj.geometry.boundingBox) {
                const meshBox = obj.geometry.boundingBox.clone();
                meshBox.applyMatrix4(obj.matrixWorld);
                box.union(meshBox);
            }
        }
    });

    if (box.isEmpty()) {
        // Fallback: use full bounding box
        box.setFromObject(model);
    }

    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());

    const maxDim = Math.max(size.x, size.y, size.z);
    // Use FOV-based distance so the model fills ~80% of the viewport
    const fovRad = camera.fov * Math.PI / 180;
    const dist = (maxDim / 2) / Math.tan(fovRad / 2) * 1.1;

    camera.position.copy(center);
    camera.position.x += dist * 0.35;
    camera.position.y += dist * 0.2;
    camera.position.z += dist * 0.85;

    controls.target.copy(center);
    controls.update();
}

// ── UI Updates ───────────────────────────────────────────────────────────────

function showLoading(visible: boolean, text?: string) {
    loadingOverlay.classList.toggle('hidden', !visible);
    if (text) progressText.textContent = text;
}

function setProgress(percent: number, text?: string) {
    progressBarFill.style.width = `${percent}%`;
    if (text) progressText.textContent = text;
}

function showError(msg: string) {
    errorBanner.textContent = `⚠ ${msg}`;
    errorBanner.classList.add('visible');
    setTimeout(() => errorBanner.classList.remove('visible'), 8000);
}

/** Capture current viewport as PNG and send to extension for saving */
function takeScreenshot() {
    if (!renderer) return;
    // Force a render so the buffer is fresh (composer path when LUT grading is active)
    if (!envController?.renderFrame()) {
        renderer.render(scene, camera);
    }
    const dataUrl = renderer.domElement.toDataURL('image/png');
    // Strip the data:image/png;base64, prefix
    const base64 = dataUrl.replace(/^data:image\/png;base64,/, '');
    vscode.postMessage({ command: 'screenshot', data: base64 });
}

function updateInfoPanel(entity: EntityData, parsed?: ParsedMeshFile) {
    const locCount = (parsed?.locators.length ?? 0) + (entity.locators?.length ?? 0);
    const boneCount = parsed?.shapes.reduce((sum, s) => sum + s.skeleton.length, 0) ?? 0;
    infoPanel.innerHTML = `
        <div class="info-group"><span class="info-label">Mesh:</span><span class="info-value">${entity.pdxmesh ?? '-'}</span></div>
        <div class="info-group"><span class="info-label">Triangles:</span><span class="info-value">${totalTriangles.toLocaleString()}</span></div>
        <div class="info-group"><span class="info-label">Vertices:</span><span class="info-value">${totalVertices.toLocaleString()}</span></div>
        <div class="info-group"><span class="info-label">Shapes:</span><span class="info-badge">${parsed?.shapes.length ?? 0}</span></div>
        <div class="info-group"><span class="info-label">Locators:</span><span class="info-badge">${locCount}</span></div>
        ${boneCount > 0 ? `<div class="info-group"><span class="info-label">Bones:</span><span class="info-badge">${boneCount}</span></div>` : ''}
        ${entity.scale ? `<div class="info-group"><span class="info-label">Scale:</span><span class="info-value">${entity.scale}</span></div>` : ''}
    `;
}

/**
 * Remove any attached entity model at the given locator.
 * Searches for Three.js groups named `attach_{entityName}` that are children of the locator.
 */
function removeAttachAtLocator(locatorName: string) {
    if (!currentModel) return;
    // The attach child is parented to the locator (or a bone with that name)
    const targets: THREE.Object3D[] = [];
    currentModel.traverse(obj => {
        if (obj.name === locatorName || (obj instanceof THREE.Bone && obj.name.endsWith(`__${locatorName}`))) {
            targets.push(obj);
        }
    });
    if (locatorHelpers) {
        locatorHelpers.traverse(obj => {
            if (obj.name === locatorName) targets.push(obj);
        });
    }
    for (const target of targets) {
        const toRemove: THREE.Object3D[] = [];
        for (const child of target.children) {
            if (child.name.startsWith('attach_')) {
                toRemove.push(child);
            }
        }
        for (const obj of toRemove) {
            obj.traverse(node => {
                if (node instanceof THREE.Mesh) {
                    node.geometry?.dispose();
                    if (Array.isArray(node.material)) {
                        node.material.forEach(m => m.dispose());
                    } else {
                        node.material?.dispose();
                    }
                }
            });
            target.remove(obj);
        }
    }
    // Also clear the corresponding entries in boneAttachments
    for (let i = boneAttachments.length - 1; i >= 0; i--) {
        const ba = boneAttachments[i]!;
        const boneName = ba.bone.name.replace(/^.*?__/, '');
        if (boneName === locatorName || ba.bone.name === locatorName) {
            //Clean and remove from scene
            ba.group.traverse(node => {
                if (node instanceof THREE.Mesh) {
                    node.geometry?.dispose();
                    if (Array.isArray(node.material)) {
                        node.material.forEach(m => m.dispose());
                    } else {
                        node.material?.dispose();
                    }
                }
            });
            ba.parentGroup.remove(ba.group);
            boneAttachments.splice(i, 1);
        }
    }
}

/**
 * Rebuild the entity tree sidebar using cached entity + mesh data.
 */
function buildEntityTree() {
    if (currentEntity) {
        updateEntityTree(currentEntity, lastParsedMeshFile ?? undefined);
    }
}

function updateEntityTree(_entity: EntityData, _parsed?: ParsedMeshFile) {
    // SVG icons (imported from svgIcons.ts)
    const svgIconEntity = Icons.entity;
    const svgIconBone = Icons.bone;
    const svgIconLocator = Icons.locator;
    const svgIconCollapse = Icons.collapseAll;
    const svgIconAdd = Icons.addItem;

    //Save the current expanded state (according to the data-parent attribute key value), collapsed by default
    const expandedSet = new Set<string>();
    let hasPreviousState = false;
    entityTree.querySelectorAll<HTMLElement>('.tree-children').forEach(el => {
        hasPreviousState = true;
        const key = el.dataset.parent;
        if (key && !el.classList.contains('collapsed')) expandedSet.add(key);
    });
    //Save filter activation status
    const boneFilterActive = entityTree.classList.contains('filter-bone');
    const locFilterActive = entityTree.classList.contains('filter-locator');

    let html = `<div class="tree-title" style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid var(--vscode-panel-border); padding-bottom: 4px; margin-bottom: 4px;">
        <span>Entity Tree</span>
        <div style="display:flex; gap: 4px;">
            <button id="filter-bone" class="toolbar-icon-btn filter-btn${boneFilterActive ? ' active' : ''}" title="${isChinese ? '高亮骨骼' : 'Filter Bones'}" style="width: 24px; height: 24px;">${svgIconBone}</button>
            <button id="filter-locator" class="toolbar-icon-btn filter-btn${locFilterActive ? ' active' : ''}" title="${isChinese ? '高亮定位器' : 'Filter Locators'}" style="width: 24px; height: 24px;">${svgIconLocator}</button>
            <button id="btn-collapse-all" class="toolbar-icon-btn" title="${isChinese ? '全部折叠' : 'Collapse All'}" style="width: 24px; height: 24px;">${svgIconCollapse}</button>
            <button id="btn-add-locator" class="toolbar-icon-btn" title="${isChinese ? '新建全局定位器' : 'Add Root Locator'}" style="width: 24px; height: 24px;">${svgIconAdd}</button>
        </div>
    </div>`;

    const treeObjects = new Map<string, THREE.Object3D>();
    // Mark the subgroup of bone mounting to avoid repeated occurrence in the main traversal
    const boneAttachedGroups = new Set<THREE.Object3D>();
    for (const ba of boneAttachments) {
        boneAttachedGroups.add(ba.group);
    }

    function buildTreeHtml(obj: THREE.Object3D, depth: number): string {
        let nodeHtml = '';
        const pad = 12 + depth * 16;
        
        let isNode = false;
        let nodeClass = '';
        let icon = '';
        let label = obj.name;
        let sublabel = '';
        let dataset = '';
        let inlineAction = '';
        
        if (obj === currentModel) {
            isNode = true;
            nodeClass = 'tree-entity';
            icon = svgIconEntity;
            label = currentEntity?.name || 'Root Model';
            dataset = `data-entity-name="${label}"`;
        } else if (obj.name.startsWith('attach_')) {
            isNode = true;
            nodeClass = 'tree-entity tree-attach';
            icon = svgIconEntity;
            label = obj.name.replace('attach_', '');
            dataset = `data-entity-name="${label}"`;
            inlineAction = `<button class="tree-inline-action" data-open-entity="${label}">${isChinese ? '定义' : 'Open'}</button>`;
        } else if (obj instanceof THREE.Bone) {
            isNode = true;
            nodeClass = 'tree-bone';
            icon = svgIconBone;
            label = label.replace(/^.*?__/, ''); // Clear collision prefix for display
            treeObjects.set(obj.uuid, obj);
            dataset = `data-object-uuid="${obj.uuid}"`;
            inlineAction = `<button class="tree-inline-action" data-attach-object-uuid="${obj.uuid}">+ Attach</button>`;
        } else if ((obj.userData as any).isLocator) {
            isNode = true;
            nodeClass = 'tree-locator';
            icon = svgIconLocator;
            const src = (obj.userData as any).source || 'script';
            sublabel = src;
            treeObjects.set(obj.uuid, obj);
            dataset = `data-object-uuid="${obj.uuid}"`;
            inlineAction = `<button class="tree-inline-action" data-attach-object-uuid="${obj.uuid}">+ Attach</button>`;
        }
        
        let childrenHtml = '';
        for (const child of obj.children) {
            if (child.name.endsWith('_axes') || child.name.endsWith('_hit')) continue;
            // Skip the subgroups of bone mounts (they will be added virtually under the bone node)
            if (boneAttachedGroups.has(child)) continue;
            childrenHtml += buildTreeHtml(child, isNode ? depth + 1 : depth);
        }
        // The submodel mounted by the bone is not a direct child node of the bone in the scene graph.
        // But it should be displayed under the bone in the outline
        if (obj instanceof THREE.Bone) {
            for (const ba of boneAttachments) {
                if (ba.bone === obj) {
                    childrenHtml += buildTreeHtml(ba.group, isNode ? depth + 1 : depth);
                }
            }
        }
        
        if (isNode) {
            //Restore the previously saved expansion state (only expand the root node when loading for the first time)
            const isExpanded = hasPreviousState ? expandedSet.has(label) : (obj === currentModel);
            const isCollapsed = !isExpanded;
            const toggleCls = childrenHtml ? 'tree-toggle' : 'tree-toggle-placeholder';
            const toggleIcon = childrenHtml ? (isCollapsed ? '▶' : '▼') : '';
            nodeHtml += `<div class="tree-item ${nodeClass}" ${dataset} style="padding-left:${pad}px; display:flex; align-items:center;">`;
            nodeHtml += `<span class="${toggleCls}" style="width:16px;text-align:center;">${toggleIcon}</span>`;
            nodeHtml += `<span class="tree-icon" style="margin-right:4px; display:flex;">${icon}</span>`;
            nodeHtml += `<span class="tree-label">${label}</span>`;
            if (sublabel) nodeHtml += `<span class="tree-sublabel" style="margin-left:8px;opacity:0.6;font-size:0.9em;">${sublabel}</span>`;
            nodeHtml += inlineAction;
            nodeHtml += `</div>`;
            if (childrenHtml) {
                nodeHtml += `<div class="tree-children${isCollapsed ? ' collapsed' : ''}" data-parent="${label}">`;
                nodeHtml += childrenHtml;
                nodeHtml += `</div>`;
            }
        } else {
            nodeHtml += childrenHtml;
        }
        return nodeHtml;
    }

    if (currentModel) {
        html += buildTreeHtml(currentModel, 0);
    } else {
        html += `<div class="empty-text">No model loaded</div>`;
    }

    entityTree.innerHTML = html;

    //Restore filter activation state
    entityTree.classList.toggle('filter-bone', boneFilterActive);
    entityTree.classList.toggle('filter-locator', locFilterActive);

    // ── Click handlers ──
    document.getElementById('filter-bone')?.addEventListener('click', (e) => {
        const btn = e.currentTarget as HTMLElement;
        btn.classList.toggle('active');
        entityTree.classList.toggle('filter-bone', btn.classList.contains('active'));
    });
    
    document.getElementById('filter-locator')?.addEventListener('click', (e) => {
        const btn = e.currentTarget as HTMLElement;
        btn.classList.toggle('active');
        entityTree.classList.toggle('filter-locator', btn.classList.contains('active'));
    });

    document.getElementById('btn-collapse-all')?.addEventListener('click', (e) => {
        e.stopPropagation();
        entityTree.querySelectorAll('.tree-children').forEach(el => el.classList.add('collapsed'));
        entityTree.querySelectorAll('.tree-toggle').forEach(el => {
            if (el.textContent === '▼') el.textContent = '▶';
        });
    });

    document.getElementById('btn-add-locator')?.addEventListener('click', (e) => {
        e.stopPropagation();
        contextMenuWorldPos = controls.target.clone();
        showAddLocatorPanel();
    });

    const orderedSelectableLocators = Array.from(entityTree.querySelectorAll<HTMLElement>('.tree-locator[data-object-uuid]'))
        .map(el => treeObjects.get(el.dataset.objectUuid!))
        .filter((obj): obj is THREE.Object3D => !!obj && isLocatorObjectEditable(obj) && isLocatorVisuallyVisible(obj));

    entityTree.querySelectorAll<HTMLElement>('[data-attach-object-uuid]').forEach(button => {
        button.addEventListener('click', event => {
            event.stopPropagation();
            const obj = treeObjects.get(button.dataset.attachObjectUuid!);
            if (!obj) return;
            selectLocator(obj, isLocatorObjectEditable(obj));
            propAttachEntity.focus();
        });
    });
    entityTree.querySelectorAll<HTMLElement>('[data-open-entity]').forEach(button => {
        button.addEventListener('click', event => {
            event.stopPropagation();
            const entityName = button.dataset.openEntity;
            if (entityName) vscode.postMessage({ command: 'openEntityDefinition', entityName });
        });
    });

    entityTree.querySelectorAll<HTMLElement>('[data-object-uuid]').forEach(el => {
        el.addEventListener('click', (event) => {
            const uuid = el.dataset.objectUuid!;
            const obj = treeObjects.get(uuid);
            if (obj) {
                if (obj.userData?.isLocator && !isLocatorVisuallyVisible(obj)) return;
                // Child-entity anchors remain selectable for cross-file attach
                // editing, but isLocatorObjectEditable keeps transforms read-only.
                const isEditable = isLocatorObjectEditable(obj);
                if (isEditable && (event.ctrlKey || event.metaKey)) {
                    treeSelectionAnchor = obj;
                    applyLocatorSelection([obj], 'add');
                    return;
                }
                if (isEditable && event.shiftKey) {
                    const anchorIndex = treeSelectionAnchor ? orderedSelectableLocators.indexOf(treeSelectionAnchor) : -1;
                    const targetIndex = orderedSelectableLocators.indexOf(obj);
                    if (anchorIndex >= 0 && targetIndex >= 0) {
                        const start = Math.min(anchorIndex, targetIndex);
                        const end = Math.max(anchorIndex, targetIndex);
                        applyLocatorSelection(orderedSelectableLocators.slice(start, end + 1), 'replace');
                        return;
                    }
                }
                selectLocator(obj, isEditable);
            }
        });
    });

    entityTree.querySelectorAll<HTMLElement>('[data-entity-name]').forEach(el => {
        el.addEventListener('click', (e) => {
            if ((e.target as HTMLElement).classList.contains('tree-toggle')) return;
            const name = el.dataset.entityName!;
            focusOnEntityByName(name);
        });
    });

    entityTree.querySelectorAll<HTMLElement>('.tree-toggle').forEach(toggle => {
        toggle.addEventListener('click', (e) => {
            e.stopPropagation();
            const parent = toggle.closest('.tree-item, .tree-title') as HTMLElement | null;
            if (!parent) return;
            const nextSibling = parent.nextElementSibling as HTMLElement | null;
            if (nextSibling && nextSibling.classList.contains('tree-children')) {
                const isCollapsed = nextSibling.classList.toggle('collapsed');
                toggle.textContent = isCollapsed ? '▶' : '▼';
            }
        });
    });
}


/** Focus camera on a named entity group in the scene */
function focusOnEntityByName(name: string) {
    if (!currentModel) return;
    // Search the model hierarchy for a group matching the entity name
    let target: THREE.Object3D | null = null;
    currentModel.traverse(obj => {
        if (obj.name === name || obj.name === `entity_${name}`) {
            target = obj;
        }
    });
    // If not found by entity name, try the root model
    if (!target) target = currentModel;
    focusOnObject(target);
}

/** Focus camera on any Object3D */
function focusOnObject(obj: THREE.Object3D) {
    const box = new THREE.Box3().setFromObject(obj);
    if (box.isEmpty()) {
        // For locators/empty groups, use position directly
        controls.target.copy(obj.getWorldPosition(new THREE.Vector3()));
        controls.update();
        return;
    }
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const maxDim = Math.max(size.x, size.y, size.z);
    const fovRad = camera.fov * Math.PI / 180;
    const dist = Math.max((maxDim / 2) / Math.tan(fovRad / 2) * 1.1, 0.5);

    camera.position.copy(center);
    camera.position.x += dist * 0.35;
    camera.position.y += dist * 0.2;
    camera.position.z += dist * 0.85;

    controls.target.copy(center);
    controls.update();
}

/**
 * Build a map of unique state names → list of animation names for that state.
 * Stellaris entities can have multiple state definitions with the same name
 * but different animations (used for random selection via chance weights).
 */
function buildStateAnimMap(entity: EntityData): Map<string, string[]> {
    const map = new Map<string, string[]>();
    if (!entity.states) return map;
    for (const s of entity.states) {
        let arr = map.get(s.name);
        if (!arr) { arr = []; map.set(s.name, arr); }
        if (s.animation && !arr.includes(s.animation)) arr.push(s.animation);
    }
    return map;
}

let currentStateAnimMap = new Map<string, string[]>();

function updateStateSelector(entity: EntityData) {
    const sel = document.getElementById('sel-state') as HTMLSelectElement;
    sel.innerHTML = '';
    currentStateAnimMap = buildStateAnimMap(entity);
    if (currentStateAnimMap.size > 0) {
        for (const [stateName] of currentStateAnimMap) {
            const opt = document.createElement('option');
            opt.value = stateName;
            opt.textContent = stateName;
            sel.appendChild(opt);
        }
        if (entity.defaultState && currentStateAnimMap.has(entity.defaultState)) sel.value = entity.defaultState;
        sel.style.display = 'inline-block';
        // Initialize secondary animation selector for the default/first state
        updateAnimVariantSelector(sel.value);
    } else {
        sel.style.display = 'none';
        const animSel = document.getElementById('sel-anim-variant') as HTMLSelectElement | null;
        if (animSel) animSel.style.display = 'none';
    }
}

/**
 * Update the secondary animation variant selector for a given state name.
 * Shows all animation variants available for this state.
 */
function updateAnimVariantSelector(stateName: string) {
    let animSel = document.getElementById('sel-anim-variant') as HTMLSelectElement | null;
    const anims = currentStateAnimMap.get(stateName);
    if (!anims || anims.length <= 1) {
        // Single or no animation — hide variant selector
        if (animSel) animSel.style.display = 'none';
        return;
    }
    // Create the selector if it doesn't exist yet
    if (!animSel) {
        animSel = document.createElement('select');
        animSel.id = 'sel-anim-variant';
        animSel.title = 'Animation variant';
        // Insert after sel-state
        const stateSel = document.getElementById('sel-state');
        if (stateSel?.parentElement) {
            stateSel.parentElement.insertBefore(animSel, stateSel.nextSibling);
        }
        animSel.addEventListener('change', () => {
            const animName = animSel!.value;
            const clip = animationClips.get(animName);
            if (clip) switchAnimation(clip);
            const stateName = (document.getElementById('sel-state') as HTMLSelectElement | null)?.value;
            if (stateName) activateEntityState(stateName, animName);
        });
    }
    animSel.innerHTML = '';
    for (const anim of anims) {
        const opt = document.createElement('option');
        opt.value = anim;
        opt.textContent = anim;
        animSel.appendChild(opt);
    }
    animSel.style.display = 'inline-block';
}

// ── Toolbar Event Handlers ───────────────────────────────────────────────────

// State selector → switch animation
document.getElementById('sel-state')?.addEventListener('change', (e) => {
    const stateName = (e.target as HTMLSelectElement).value;

    // Update animation variant selector for the new state
    updateAnimVariantSelector(stateName);

    // Play the first animation for this state
    const anims = currentStateAnimMap.get(stateName);
    const animName = anims?.[0];
    const clip = animName ? animationClips.get(animName) : undefined;
    if (clip) {
        switchAnimation(clip);
    } else if (currentAction) {
        currentAction.stop();
        currentAction = null;
    }
    // activateEntityState propagates through the per-child state machine; the old loop here
    // replaced only the action and left the state clock, playback rate and particle runtime stale.
    activateEntityState(stateName, animName);
});

// Animation timeline controls
document.getElementById('btn-anim-play')?.addEventListener('click', () => {
    toggleAnimationPlayback();
});

document.getElementById('anim-scrub')?.addEventListener('input', (e) => {
    if (!mixer || !currentAction) return;
    const val = Number((e.target as HTMLInputElement).value);
    const duration = currentAction.getClip().duration;
    const time = (val / 1000) * duration;
    currentAction.time = time;
    mixer.update(0); // Force update to this frame
    seekStateParticles(time);
    updateTimelineUI();
});

document.getElementById('btn-anim-loop')?.addEventListener('click', () => {
    animLooping = !animLooping;
    const btn = document.getElementById('btn-anim-loop');
    if (btn) btn.textContent = animLooping ? '🔁' : '➡️';
    if (currentAction) {
        currentAction.setLoop(animLooping ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
        currentAction.clampWhenFinished = !animLooping;
    }
});

document.getElementById('btn-anim-speed')?.addEventListener('click', () => {
    if (!mixer) return;
    // Cycle: 1x → 2x → 0.5x → 0.25x → 1x
    const speeds = [1, 2, 0.5, 0.25];
    const current = mixer.timeScale;
    const idx = speeds.indexOf(current);
    const next = speeds[(idx + 1) % speeds.length]!;
    mixer.timeScale = next;
    const btn = document.getElementById('btn-anim-speed');
    if (btn) btn.textContent = `${next}x`;
});

wireframeToggle.addEventListener('change', () => {
    if (!currentModel) return;
    currentModel.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
            obj.material.wireframe = wireframeToggle.checked;
        }
    });
});

locatorToggle.addEventListener('change', () => {
    refreshLocatorVisualVisibility();
    if (!locatorToggle.checked) deselectLocator();
});

worldAxesToggle.addEventListener('change', () => {
    if (worldAxesHelper) worldAxesHelper.visible = worldAxesToggle.checked;
});

meshLocatorToggle.addEventListener('change', () => {
    refreshLocatorVisualVisibility();
    if (!meshLocatorToggle.checked
        && Array.from(selectedLocators).some(obj => obj.userData?.source === 'mesh')) {
        deselectLocator();
    }
});

gridSnapToggle.addEventListener('change', () => {
    if (gridSnapToggle.checked) vertexSnapToggle.checked = false;
    updateTransformSnapping();
});

rotationSnapToggle.addEventListener('change', updateTransformSnapping);
moveSnapStep.addEventListener('input', updateTransformSnapping);
rotationSnapStep.addEventListener('input', updateTransformSnapping);
transformSpaceSelect.addEventListener('change', () => {
    transformCtrl.setSpace(transformSpaceSelect.value === 'local' ? 'local' : 'world');
    if (!selectedLocator && selectedLocators.size > 1) attachMultiTransformPivot();
});

vertexSnapToggle.addEventListener('change', () => {
    if (vertexSnapToggle.checked) gridSnapToggle.checked = false;
    updateTransformSnapping();
});

// Store original normal maps so they can be restored
const savedNormalMaps = new WeakMap<THREE.MeshStandardMaterial, THREE.Texture | null>();

normalToggle.addEventListener('change', () => {
    if (!currentModel) return;
    currentModel.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
            const mat = obj.material;
            if (normalToggle.checked) {
                // Save and remove normal map
                if (!savedNormalMaps.has(mat)) {
                    savedNormalMaps.set(mat, mat.normalMap);
                }
                mat.normalMap = null;
                mat.needsUpdate = true;
            } else {
                // Restore saved normal map
                const saved = savedNormalMaps.get(mat);
                if (saved !== undefined) {
                    mat.normalMap = saved;
                    mat.needsUpdate = true;
                }
            }
        }
    });
});

bonesToggle.addEventListener('change', () => {
    if (skeletonHelper) skeletonHelper.visible = bonesToggle.checked;
});

flagColorSelect.addEventListener('change', () => {
    const preset = isFlagColorPreset(flagColorSelect.value)
        ? flagColorSelect.value
        : DEFAULT_FLAG_COLOR;
    flagColorSelect.value = preset;
    flagColorUniform.value.setHex(FLAG_COLOR_PRESETS[preset]);
});

// Focus button — reframe camera to fit model (like Maya's F key)
const focusBtn = document.getElementById('btn-focus');
focusBtn?.addEventListener('click', () => {
    if (currentModel) fitCameraToModel(currentModel);
});

// Transform mode buttons (W=translate, E=rotate — no scale for locators)
function setTransformMode(mode: 'translate' | 'rotate') {
    transformCtrl.setMode(mode);
    document.querySelectorAll<HTMLElement>('.tool-mode').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.mode === mode);
    });
    multiRotationModeSelect.disabled = mode !== 'rotate' || selectedLocators.size < 2;
}

document.getElementById('btn-translate')?.addEventListener('click', () => setTransformMode('translate'));
document.getElementById('btn-rotate')?.addEventListener('click', () => setTransformMode('rotate'));
hideSelectedLocatorsButton.addEventListener('click', toggleSelectedLocatorVisibility);
deleteSelectedLocatorsButton.addEventListener('click', deleteSelectedLocatorObjects);
document.getElementById('btn-clear-locator-selection')?.addEventListener('click', deselectLocator);
document.getElementById('btn-paste-selected-transform')?.addEventListener('click', pasteCopiedTransform);
document.getElementById('btn-origin-selected-locators')?.addEventListener('click', moveSelectionToOrigin);

// Properties panel buttons
document.getElementById('btn-apply')?.addEventListener('click', applyPropsToLocator);
document.getElementById('btn-copy-transform')?.addEventListener('click', copySelectedLocatorTransform);
document.getElementById('btn-paste-transform')?.addEventListener('click', pasteCopiedTransform);
document.getElementById('btn-origin-locator')?.addEventListener('click', moveSelectionToOrigin);
document.getElementById('btn-rename-locator')?.addEventListener('click', renameSelectedLocator);
propLocatorRename.addEventListener('input', () => propLocatorRename.setCustomValidity(''));
propLocatorRename.addEventListener('keydown', event => {
    if (event.key === 'Enter') renameSelectedLocator();
});
document.getElementById('btn-reset')?.addEventListener('click', () => {
    if (editMode && selectedLocator && selectedLocatorSnapshot) {
        // Restore original position/rotation
        selectedLocator.position.set(
            selectedLocatorSnapshot.px,
            selectedLocatorSnapshot.py,
            selectedLocatorSnapshot.pz,
        );
        setLocatorRotationDegrees(selectedLocator, [
            selectedLocatorSnapshot.rx,
            selectedLocatorSnapshot.ry,
            selectedLocatorSnapshot.rz,
        ]);
        updatePropsFromLocator(selectedLocator);
        updateLocatorDraft();
    }
});
document.getElementById('btn-props-close')?.addEventListener('click', deselectLocator);

// ── Maya-style Special Duplicate ────────────────────────────────────────────

const specialDuplicateInputs = [
    duplicateCopies,
    duplicateTx, duplicateTy, duplicateTz,
    duplicateRx, duplicateRy, duplicateRz,
];

function getExistingLocatorNames(): Set<string> {
    const names = new Set<string>();
    currentModel?.traverse(obj => {
        if (obj.userData?.isLocator || obj instanceof THREE.Bone) names.add(obj.name);
    });
    for (const locator of currentEntity?.locators ?? []) names.add(locator.name);
    return names;
}

function readDuplicateVector(inputs: [HTMLInputElement, HTMLInputElement, HTMLInputElement]): LocatorVector3 {
    return inputs.map(input => {
        const value = Number(input.value);
        return Number.isFinite(value) ? value : 0;
    }) as LocatorVector3;
}

function readDuplicateOptions() {
    const rawCopies = Number(duplicateCopies.value);
    const copies = Number.isFinite(rawCopies) ? Math.floor(rawCopies) : 0;
    return {
        copies,
        positionStep: readDuplicateVector([duplicateTx, duplicateTy, duplicateTz]),
        rotationStep: readDuplicateVector([duplicateRx, duplicateRy, duplicateRz]),
        orbitAroundOrigin: duplicateOrbit.checked,
    };
}

function updateSpecialDuplicatePreview() {
    const source = duplicateSourceLocator;
    const options = readDuplicateOptions();
    const valid = options.copies >= 1 && options.copies <= 100;
    duplicateCopies.classList.toggle('invalid', !valid);
    if (!source || !valid) {
        duplicatePreview.textContent = isChinese ? '副本数应为 1–100' : 'Copies must be between 1 and 100';
        return;
    }

    const names = generateDuplicateLocatorNames(source.name, options.copies, getExistingLocatorNames());
    const transforms = buildSpecialDuplicateTransforms({
        position: [source.position.x, source.position.y, source.position.z],
        rotation: getLocatorRotationDegrees(source),
    }, options);
    const last = transforms[transforms.length - 1]!;
    const lastName = names[names.length - 1]!;
    const nameRange = names.length === 1 ? names[0]! : `${names[0]} … ${lastName}`;
    duplicatePreview.textContent = isChinese
        ? `${nameRange}；末项位置 ${last.position.map(v => v.toFixed(2)).join(', ')}；旋转 ${last.rotation.map(v => v.toFixed(1)).join('°, ')}°`
        : `${nameRange}; last position ${last.position.map(v => v.toFixed(2)).join(', ')}; rotation ${last.rotation.map(v => v.toFixed(1)).join('°, ')}°`;
}

function showSpecialDuplicatePanel() {
    if (!selectedLocator || !selectedLocatorEditable) return;
    duplicateSourceLocator = selectedLocator;
    duplicateSourceName.textContent = selectedLocator.name;
    duplicateCopies.value = '1';
    duplicateTx.value = '0';
    duplicateTy.value = '0';
    duplicateTz.value = '0';
    duplicateRx.value = '0';
    duplicateRy.value = '0';
    duplicateRz.value = '0';
    duplicateOrbit.checked = false;
    propsPanel.classList.add('hidden');
    specialDuplicatePanel.classList.remove('hidden');
    updateSpecialDuplicatePreview();
    duplicateCopies.focus();
    duplicateCopies.select();
}

function hideSpecialDuplicatePanel(restoreProperties = true) {
    specialDuplicatePanel.classList.add('hidden');
    duplicateSourceLocator = null;
    if (restoreProperties && selectedLocator) propsPanel.classList.remove('hidden');
}

function confirmSpecialDuplicate() {
    if (!editMode) return;
    const source = duplicateSourceLocator;
    const options = readDuplicateOptions();
    if (!source || options.copies < 1 || options.copies > 100) {
        updateSpecialDuplicatePreview();
        return;
    }

    const names = generateDuplicateLocatorNames(source.name, options.copies, getExistingLocatorNames());
    const transforms = buildSpecialDuplicateTransforms({
        position: [source.position.x, source.position.y, source.position.z],
        rotation: getLocatorRotationDegrees(source),
    }, options);
    const attachEntity = currentEntity?.attaches?.find(attach => attach.locatorName === source.name)?.entityName;
    const locators = transforms.map((transform, index) => ({
        locatorName: names[index]!,
        position: transform.position,
        rotation: toPdxScriptRotation(transform.rotation),
        attachEntity,
    }));

    addLocatorsToScene(locators);
    vscode.postMessage({ command: 'duplicateLocators', locators });
    markDocumentModified();
    hideSpecialDuplicatePanel();
}

document.getElementById('btn-special-duplicate')?.addEventListener('click', showSpecialDuplicatePanel);
document.getElementById('btn-special-duplicate-close')?.addEventListener('click', () => hideSpecialDuplicatePanel());
document.getElementById('btn-special-duplicate-cancel')?.addEventListener('click', () => hideSpecialDuplicatePanel());
document.getElementById('btn-special-duplicate-confirm')?.addEventListener('click', confirmSpecialDuplicate);
for (const input of specialDuplicateInputs) {
    input.addEventListener('input', updateSpecialDuplicatePreview);
    input.addEventListener('keydown', event => {
        if (event.key === 'Enter') confirmSpecialDuplicate();
        if (event.key === 'Escape') hideSpecialDuplicatePanel();
    });
}
duplicateOrbit.addEventListener('change', updateSpecialDuplicatePreview);

function updateSmartDuplicateStepFromSelected() {
    if (!selectedLocator || smartDuplicateState?.activeObject !== selectedLocator) return;
    smartDuplicateState.step = getLocatorTransformDelta(
        smartDuplicateState.baseTransform,
        getLocatorTransform(selectedLocator),
    );
}

function smartDuplicateSelectedLocator() {
    if (!editMode) return;
    const source = selectedLocator;
    if (!source || !selectedLocatorEditable) return;
    const sourceTransform = getLocatorTransform(source);
    let chainState = smartDuplicateState?.activeObject === source ? smartDuplicateState : null;
    if (chainState && !chainState.step) {
        updateSmartDuplicateStepFromSelected();
        chainState = smartDuplicateState;
    }

    const step = chainState?.step;
    const targetTransform = step
        ? applyLocatorTransformDelta(sourceTransform, step)
        : sourceTransform;
    const attachEntity = chainState
        ? chainState.attachEntity
        : currentEntity?.attaches?.find(attach => attach.locatorName === source.name)?.entityName;
    const [name] = generateDuplicateLocatorNames(source.name, 1, getExistingLocatorNames());
    const locator: SceneLocatorInput = {
        locatorName: name!,
        position: targetTransform.position,
        rotation: toPdxScriptRotation(targetTransform.rotation),
        attachEntity,
    };
    const duplicate = addLocatorsToScene([locator]);
    if (!duplicate) return;
    vscode.postMessage({ command: 'duplicateLocators', locators: [locator] });
    markDocumentModified();
    smartDuplicateState = {
        activeObject: duplicate,
        baseTransform: sourceTransform,
        step,
        attachEntity,
    };
    transformHint.textContent = step
        ? (isChinese ? '已按上次变换复制 · 继续 Shift+D' : 'Repeated previous transform · Shift+D again')
        : (isChinese ? '已原地复制 · 拉动后继续 Shift+D' : 'Duplicated in place · move it, then press Shift+D')
    transformHint.classList.remove('hidden');
    transformHint.classList.add('visible');
}

// Screenshot button
document.getElementById('btn-screenshot')?.addEventListener('click', takeScreenshot);
previewModeButton.addEventListener('click', () => setWorkspaceMode('preview'));
editModeButton.addEventListener('click', () => setWorkspaceMode('edit'));
saveButton.addEventListener('click', requestDocumentSave);
discardDraftsButton.addEventListener('click', () => {
    if (!documentDirty || saveInProgress) return;
    vscode.postMessage({ command: 'discardDrafts' });
});

// Keyboard shortcuts: F=focus, W=translate, E=rotate (Maya-style), Escape=deselect, Ctrl+Z=undo
function handleWindowKeydown(e: KeyboardEvent) {
    // Ctrl+Shift+S → screenshot
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        takeScreenshot();
        return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        if (editMode) {
            e.preventDefault();
            requestDocumentSave();
        }
        return;
    }
    // Don't intercept if user is typing in an input
    const tag = (e.target as HTMLElement).tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

    if (e.code === 'Space' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat) {
        if (toggleAnimationPlayback()) e.preventDefault();
        return;
    }

    if (!e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'x') {
        if (!editMode) return;
        e.preventDefault();
        gridSnapHeld = true;
        updateTransformSnapping();
        return;
    }
    if (!e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'v') {
        if (!editMode) return;
        e.preventDefault();
        vertexSnapHeld = true;
        updateTransformSnapping();
        return;
    }

    if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'd') {
        if (!editMode) return;
        e.preventDefault();
        showSpecialDuplicatePanel();
        return;
    }
    if (!e.ctrlKey && !e.metaKey && e.shiftKey && e.key.toLowerCase() === 'd') {
        if (!editMode) return;
        e.preventDefault();
        smartDuplicateSelectedLocator();
        return;
    }
    if (!e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'h') {
        e.preventDefault();
        if (e.shiftKey) restoreLastHiddenLocators();
        else toggleSelectedLocatorVisibility();
        return;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        deleteSelectedLocatorObjects();
        return;
    }

    switch (e.key.toLowerCase()) {
        case 'f':
            e.preventDefault();
            if (currentModel) fitCameraToModel(currentModel);
            break;
        case 'w':
            if (!editMode) break;
            e.preventDefault();
            setTransformMode('translate');
            break;
        case 'e':
            if (!editMode) break;
            e.preventDefault();
            setTransformMode('rotate');
            break;
        case 'escape':
            if (!specialDuplicatePanel.classList.contains('hidden')) {
                hideSpecialDuplicatePanel();
            } else {
                deselectLocator();
            }
            break;
    }
}

function handleWindowKeyup(e: KeyboardEvent) {
    if (e.key.toLowerCase() === 'x' && gridSnapHeld) {
        gridSnapHeld = false;
        updateTransformSnapping();
    }
    if (e.key.toLowerCase() === 'v' && vertexSnapHeld) {
        vertexSnapHeld = false;
        updateTransformSnapping();
    }
}

function handleWindowBlur() {
    gridSnapHeld = false;
    vertexSnapHeld = false;
    updateTransformSnapping();
}
window.addEventListener('keydown', handleWindowKeydown);
window.addEventListener('keyup', handleWindowKeyup);
window.addEventListener('blur', handleWindowBlur);

// ── Window Events ────────────────────────────────────────────────────────────

window.addEventListener('resize', handleResize);
const resizeObserver = new ResizeObserver(handleResize);
resizeObserver.observe(canvasContainer);

// ── Cleanup ──────────────────────────────────────────────────────────────────

let isDisposed = false;

function disposeAll() {
    if (isDisposed) return;
    isDisposed = true;

    envController?.dispose();
    envController = null;
    disposeStateParticles();
    particleEffects = {};
    particleTextures = {};
    // Remove event listeners
    window.removeEventListener('resize', handleResize);
    window.removeEventListener('keydown', handleWindowKeydown);
    window.removeEventListener('keyup', handleWindowKeyup);
    window.removeEventListener('blur', handleWindowBlur);
    window.removeEventListener('message', handleWindowMessage);
    document.removeEventListener('visibilitychange', handleVisibilityChange);
    document.removeEventListener('click', handleDocumentClick);
    document.removeEventListener('pointerdown', handleDocumentPointerDown as EventListener);
    document.removeEventListener('click', handleAutocompleteClickOutside);
    resizeObserver.disconnect();

    textureCache.dispose();

    // Stop render loop
    if (animationFrameId) {
        cancelAnimationFrame(animationFrameId);
        animationFrameId = 0;
    }

    // Deselect and cleanup labels
    deselectLocator();
    clearLocatorLabels();

    // Dispose animation mixers
    if (mixer) {
        mixer.stopAllAction();
        mixer = null;
    }
    for (const cm of childMixers) cm.mixer.stopAllAction();
    childMixers.length = 0;
    boneAttachments.length = 0;
    animationClips.clear();
    currentAction = null;
    showTimeline(false);

    // Dispose TransformControls
    if (transformCtrl) {
        transformCtrl.detach();
        const helper = transformCtrl.getHelper();
        scene.remove(helper);
        transformCtrl.dispose();
    }

    // Dispose model
    if (currentModel) {
        scene.remove(currentModel);
        currentModel.traverse((obj) => {
            if (obj instanceof THREE.Mesh) {
                obj.geometry.dispose();
                const mat = obj.material;
                if (mat instanceof THREE.MeshStandardMaterial) {
                    mat.map?.dispose();
                    mat.normalMap?.dispose();
                    mat.roughnessMap?.dispose();
                    mat.metalnessMap?.dispose();
                    mat.dispose();
                } else if (mat instanceof THREE.Material) {
                    mat.dispose();
                }
            }
        });
        currentModel = null;
    }

    if (locatorHelpers) {
        scene.remove(locatorHelpers);
        locatorHelpers = null;
    }

    if (worldAxesHelper) {
        scene.remove(worldAxesHelper);
        worldAxesHelper.geometry.dispose();
        const materials = worldAxesHelper.material;
        for (const material of Array.isArray(materials) ? materials : [materials]) material.dispose();
        worldAxesHelper = null;
    }

    // Dispose renderer
    if (renderer) {
        renderer.dispose();
        renderer.forceContextLoss();
        const canvas = renderer.domElement;
        canvas.parentElement?.removeChild(canvas);
    }

    // Dispose controls
    if (controls) {
        controls.dispose();
    }
}

// ── Entity Selector ──────────────────────────────────────────────────────────

const entitySelect = document.getElementById('sel-entity') as HTMLSelectElement;

entitySelect.addEventListener('change', () => {
    const idx = parseInt(entitySelect.value, 10);
    if (!isNaN(idx)) {
        vscode.postMessage({ command: 'selectEntity', index: idx });
    }
});

function updateEntitySelector(entities: Array<{ name: string; index: number }>, selectedIndex: number) {
    entitySelect.innerHTML = '';
    for (const e of entities) {
        const opt = document.createElement('option');
        opt.value = String(e.index);
        opt.textContent = e.name || `entity_${e.index}`;
        entitySelect.appendChild(opt);
    }
    entitySelect.value = String(selectedIndex);
    // Show/hide selector based on entity count
    entitySelect.style.display = entities.length > 1 ? 'inline-block' : 'none';
}

// ── Context Menu (Right-click on canvas) ─────────────────────────────────────

function hideContextMenu() {
    contextMenu.classList.remove('visible');
}

// Right-click interception is registered in initThree() (see pointerdown monitoring of renderer.domElement in initThree function)

canvasContainer.addEventListener('contextmenu', (e) => {
    // Only displayed if the entity is loaded and the locator is visible
    if (!editMode || !currentEntity || !locatorToggle.checked) return;
    e.preventDefault();

    // Compute 3D world position at right-click point (project onto
    // the plane at the camera target depth)
    const rect = canvasContainer.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    const raycasterCtx = new THREE.Raycaster();
    raycasterCtx.setFromCamera(new THREE.Vector2(nx, ny), camera);
    const plane = new THREE.Plane();
    plane.setFromNormalAndCoplanarPoint(camera.getWorldDirection(new THREE.Vector3()), controls.target);
    const intersection = new THREE.Vector3();
    raycasterCtx.ray.intersectPlane(plane, intersection);
    contextMenuWorldPos = intersection || controls.target.clone();

    contextMenu.style.left = `${e.clientX - rect.left}px`;
    contextMenu.style.top = `${e.clientY - rect.top}px`;
    contextMenu.classList.add('visible');
    contextMenuOpenTime = Date.now();
});

// Hide context menu on left-click/pointerdown, but with a timestamp guard
// to prevent immediate dismissal from the same event cycle
function handleDocumentClick(e: MouseEvent) {
    if (Date.now() - contextMenuOpenTime < 100) return;
    if (contextMenu.contains(e.target as Node)) return;
    hideContextMenu();
}
document.addEventListener('click', handleDocumentClick);

function handleDocumentPointerDown(e: PointerEvent) {
    if (Date.now() - contextMenuOpenTime < 100) return;
    // Only dismiss on left button, not right button (which opens context menu)
    if (e.button !== 0) return;
    if (contextMenu.contains(e.target as Node)) return;
    hideContextMenu();
}
document.addEventListener('pointerdown', handleDocumentPointerDown as EventListener);

// Context menu: Add Locator
document.getElementById('ctx-add-locator')?.addEventListener('click', (e) => {
    e.stopPropagation();
    hideContextMenu();
    showAddLocatorPanel();
});

// ── Add Locator Panel ────────────────────────────────────────────────────────

function showAddLocatorPanel() {
    if (!editMode) return;
    // Request fresh entity names from extension for autocomplete
    vscode.postMessage({ command: 'requestEntityNames' });
    addLocName.value = '';
    addLocEntity.value = '';
    hideAutocomplete();
    addLocatorPanel.classList.remove('hidden');
    addLocName.focus();
}

function hideAddLocatorPanel() {
    addLocatorPanel.classList.add('hidden');
    hideAutocomplete();
}

document.getElementById('btn-add-locator-close')?.addEventListener('click', hideAddLocatorPanel);
document.getElementById('btn-add-loc-cancel')?.addEventListener('click', hideAddLocatorPanel);

document.getElementById('btn-add-loc-confirm')?.addEventListener('click', () => {
    if (!editMode) return;
    const name = addLocName.value.trim();
    if (!name) {
        addLocName.style.borderColor = '#be1100';
        return;
    }
    const nameExists = Array.from(getExistingLocatorNames()).some(existing => existing.toLowerCase() === name.toLowerCase());
    if (nameExists) {
        addLocName.setCustomValidity(isChinese
            ? '该名称已被 Asset 定位器、模型定位器或骨骼使用。'
            : 'This name is already used by an asset locator, model locator, or bone.');
        addLocName.reportValidity();
        return;
    }
    addLocName.setCustomValidity('');
    addLocName.style.borderColor = '';

    // Position: use the right-click world position, or camera target
    const pos = contextMenuWorldPos ? contextMenuWorldPos.clone() : controls.target.clone();

    // Convert world position to model local space
    if (currentModel) {
        const invMatrix = new THREE.Matrix4().copy(currentModel.matrixWorld).invert();
        pos.applyMatrix4(invMatrix);
    }

    const attachEntity = addLocEntity.value.trim() || undefined;
    const position: [number, number, number] = [pos.x, pos.y, pos.z];
    const rotation: [number, number, number] = [0, 0, 0];

    // Immediately create the locator in the 3D scene (no full reload)
    addLocatorToScene(name, position, rotation);

    // Update the in-memory preview draft (no document write or full reload).
    vscode.postMessage({
        command: 'addLocator',
        locatorName: name,
        position,
        rotation,
        attachEntity,
    });
    markDocumentModified();

    hideAddLocatorPanel();
});

/** Incrementally add a locator to the current scene without full reload */
function addLocatorToScene(name: string, position: [number, number, number], rotation: [number, number, number]) {
    addLocatorsToScene([{ locatorName: name, position, rotation }]);
}

interface SceneLocatorInput {
    locatorName: string;
    position: LocatorVector3;
    /** PDX script order: Y, X, Z. */
    rotation: LocatorVector3;
    attachEntity?: string;
}

/** Incrementally add a batch of locators and rebuild the tree only once. */
function addLocatorsToScene(locators: SceneLocatorInput[]) {
    if (!locatorHelpers || !currentEntity) return null;

    // Update currentEntity so the tree knows about the new locator
    if (!currentEntity.locators) {
        currentEntity.locators = [];
    }
    let lastGroup: THREE.Group | null = null;
    for (const locator of locators) {
        const group = createLocatorGroup(locator.locatorName, 0.5, 'script');
        group.position.set(locator.position[0], locator.position[1], locator.position[2]);
        group.rotation.copy(pdxScriptEuler(locator.rotation[0], locator.rotation[1], locator.rotation[2]));
        group.userData = { source: 'script', isLocator: true };
        locatorHelpers.add(group);
        lastGroup = group;

        const existingLoc = currentEntity.locators.find(l => l.name === locator.locatorName);
        if (!existingLoc) {
            currentEntity.locators.push({
                name: locator.locatorName,
                position: locator.position,
                rotation: locator.rotation,
            });
        }
    }

    if (lastParsedMeshFile) {
        updateEntityTree(currentEntity, lastParsedMeshFile);
    } else {
        updateEntityTree(currentEntity);
    }

    if (lastGroup) selectLocator(lastGroup, true);
    return lastGroup;
}

// Allow Enter key to confirm in add-locator inputs
addLocName.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') document.getElementById('btn-add-loc-confirm')?.click();
    if (e.key === 'Escape') hideAddLocatorPanel();
});
addLocName.addEventListener('input', () => addLocName.setCustomValidity(''));
addLocEntity.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !autocompleteList.classList.contains('visible')) {
        document.getElementById('btn-add-loc-confirm')?.click();
    }
    if (e.key === 'Escape') {
        if (autocompleteList.classList.contains('visible')) {
            hideAutocomplete();
        } else {
            hideAddLocatorPanel();
        }
    }
    if (e.key === 'ArrowDown') {
        e.preventDefault();
        const first = autocompleteList.querySelector('.ac-item') as HTMLElement | null;
        first?.focus();
    }
});

// ── Custom Autocomplete ──────────────────────────────────────────────────────

function hideAutocomplete() {
    autocompleteList.classList.remove('visible');
    autocompleteList.innerHTML = '';
}

function showAutocomplete(filter: string) {
    const query = filter.toLowerCase();
    const matches = cachedEntityNames.filter(n => n.toLowerCase().includes(query)).slice(0, 50);
    if (matches.length === 0) {
        hideAutocomplete();
        return;
    }

    autocompleteList.innerHTML = '';
    for (const name of matches) {
        const item = document.createElement('div');
        item.className = 'ac-item';
        item.tabIndex = 0;

        // Highlight matched portion
        const idx = name.toLowerCase().indexOf(query);
        if (query && idx >= 0) {
            item.innerHTML = escapeHtml(name.substring(0, idx))
                + `<strong>${escapeHtml(name.substring(idx, idx + query.length))}</strong>`
                + escapeHtml(name.substring(idx + query.length));
        } else {
            item.textContent = name;
        }

        item.addEventListener('click', () => {
            addLocEntity.value = name;
            hideAutocomplete();
            addLocEntity.focus();
        });
        item.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                addLocEntity.value = name;
                hideAutocomplete();
                addLocEntity.focus();
            }
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                (item.nextElementSibling as HTMLElement)?.focus();
            }
            if (e.key === 'ArrowUp') {
                e.preventDefault();
                const prev = item.previousElementSibling as HTMLElement | null;
                if (prev) prev.focus(); else addLocEntity.focus();
            }
            if (e.key === 'Escape') {
                hideAutocomplete();
                addLocEntity.focus();
            }
        });
        autocompleteList.appendChild(item);
    }
    autocompleteList.classList.add('visible');
}

function escapeHtml(s: string): string {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

addLocEntity.addEventListener('input', () => {
    const val = addLocEntity.value.trim();
    if (val.length === 0) {
        hideAutocomplete();
        return;
    }
    showAutocomplete(val);
});

addLocEntity.addEventListener('focus', () => {
    const val = addLocEntity.value.trim();
    if (val.length > 0) showAutocomplete(val);
});

// Hide autocomplete when clicking outside
function handleAutocompleteClickOutside(e: MouseEvent) {
    if (!addLocatorPanel.contains(e.target as Node)) {
        hideAutocomplete();
    }
}
document.addEventListener('click', handleAutocompleteClickOutside);

function updateEntityNamesList(names: string[]) {
    cachedEntityNames = names;
}

// ── Sidebar Resize ───────────────────────────────────────────────────────────

{
    let isDragging = false;
    let startX = 0;
    let startWidth = 0;

    sidebarResize.addEventListener('pointerdown', (e) => {
        isDragging = true;
        startX = e.clientX;
        startWidth = entityTree.offsetWidth;
        sidebarResize.classList.add('dragging');
        sidebarResize.setPointerCapture(e.pointerId);
        e.preventDefault();
    });

    sidebarResize.addEventListener('pointermove', (e) => {
        if (!isDragging) return;
        const delta = e.clientX - startX;
        const newWidth = Math.max(120, Math.min(window.innerWidth - 100, startWidth + delta));
        entityTree.style.width = `${newWidth}px`;
        handleResize();
    });

    sidebarResize.addEventListener('pointerup', () => {
        isDragging = false;
        sidebarResize.classList.remove('dragging');
    });
}

// ── Message Handler ──────────────────────────────────────────────────────────

async function handleWindowMessage(event: MessageEvent) {
    const msg = event.data;
    if (!msg?.command) return;

    switch (msg.command) {
        case 'documentState': {
            documentDirty = msg.dirty === true;
            saveInProgress = msg.saving === true;
            renderDocumentState(msg.saved === true);
            renderDraftSummary(Array.isArray(msg.files) ? msg.files : []);
            if (msg.conflict === true) {
                editSaveState.textContent = isChinese ? '外部变更冲突' : 'External conflict';
                editSaveState.classList.add('dirty');
            }
            break;
        }
        case 'environments': {
            const env = msg as EnvironmentsMessage;
            envController?.setPresets(env.presets ?? [], env.workerUri);
            envUi?.setPresets(env.presets ?? []);
            // Restore persisted selection once presets are known
            const saved = ((vscode.getState() ?? {}) as Record<string, unknown>)['env'] as Partial<EnvironmentUiState> | undefined;
            if (saved?.presetId && env.presets?.some(p => p.id === saved.presetId)) {
                envUi?.setState({ ...DEFAULT_ENV_STATE, ...saved });
                const st = envUi?.getState();
                if (st) void envController?.applyPreset(st.presetId, st.backgroundIndex);
            }
            break;
        }
        case 'entityList': {
            updateEntitySelector(msg.entities ?? [], msg.selectedIndex ?? 0);
            break;
        }
        case 'render': {
            const data = msg as RenderMessage;
            particleEffects = data.particleEffects ?? {};
            particleTextures = data.particleTextures ?? {};
            if (data.unresolvedParticles?.length) {
                vscode.postMessage({
                    command: 'log',
                    level: 'warn',
                    text: `Unresolved particle effects: ${data.unresolvedParticles.join(', ')}`,
                });
            }
            entityNameEl.textContent = data.entity.name || data.fileName;
            emptyState.style.display = 'none';
            document.title = `Entity: ${data.entity.name || data.fileName}`;
            // A star's planet class names the worldgfx world that supplies its lava palette and
            // textures. Select that preset before the material upgrade runs; a manually chosen
            // environment otherwise wins only until the next star render.
            const starWorld = data.entity.starClassWorld;
            if (starWorld && envController?.hasPreset(starWorld)
                && envController.currentPreset?.id !== starWorld) {
                await envController.applyPreset(starWorld);
            }
            // Decode base64 mesh data to ArrayBuffer
            let meshBuffer: ArrayBuffer | undefined;
            if (data.meshBase64) {
                meshBuffer = decodeModelBase64(data.meshBase64);
            }
            // Decode animation data
            const animBuffers = new Map<string, ArrayBuffer>();
            if (data.animations) {
                for (const anim of data.animations) {
                    const binary = atob(anim.animBase64);
                    const bytes = new Uint8Array(binary.length);
                    for (let i = 0; i < binary.length; i++) {
                        bytes[i] = binary.charCodeAt(i);
                    }
                    animBuffers.set(anim.animName, bytes.buffer);
                }
            }
            await loadModel(data.entity, meshBuffer);
            rebuildVertexSnapMeshCache();
            // Initialize animations after model is loaded
            if (animBuffers.size > 0) {
                initAnimations(animBuffers, data.entity.meshScale ?? 1.0);
            }
            const stateSelect = document.getElementById('sel-state') as HTMLSelectElement | null;
            const stateName = stateSelect?.value;
            if (stateName) {
                const animationName = currentStateAnimMap.get(stateName)?.[0];
                const clip = animationName ? animationClips.get(animationName) : undefined;
                if (clip) switchAnimation(clip);
                else if (currentAction) {
                    currentAction.stop();
                    currentAction = null;
                }
                activateEntityState(stateName, animationName);
            }
            break;
        }
        case 'dispose': {
            disposeAll();
            break;
        }
        case 'entityNames': {
            updateEntityNamesList(msg.names ?? []);
            updateAttachDiagnostic();
            break;
        }
        case 'attachDiagnostics': {
            attachDiagnostics.splice(0, attachDiagnostics.length, ...(Array.isArray(msg.diagnostics) ? msg.diagnostics : []));
            updateAttachDiagnostic();
            break;
        }
        case 'attachValidation': {
            const locatorName = typeof msg.locatorName === 'string' ? msg.locatorName : '';
            const existing = attachDiagnostics.findIndex(item => item.locatorName === locatorName && !item.entityName);
            const diagnostic: AttachDiagnostic = {
                locatorName,
                severity: msg.severity === 'warning' ? 'warning' : 'error',
                message: String(msg.message ?? ''),
            };
            if (existing >= 0) attachDiagnostics[existing] = diagnostic;
            else attachDiagnostics.push(diagnostic);
            updateAttachDiagnostic();
            break;
        }
        case 'attachEntityData': {
            // Incremental attach: load entity model at the specified locator
            const locName: string = msg.locatorName;
            const attachData: AttachData = msg.attachData;
            
            if (currentEntity) {
                if (!currentEntity.attaches) {
                    currentEntity.attaches = [];
                }
                const existingIndex = currentEntity.attaches.findIndex(a => a.locatorName === locName);
                if (existingIndex >= 0) {
                    currentEntity.attaches[existingIndex]!.entityName = attachData.entityName || attachData.locatorName; // Fallback
                } else {
                    currentEntity.attaches.push({ locatorName: locName, entityName: attachData.entityName || attachData.locatorName });
                }

                if (!currentEntity.attachData) {
                    currentEntity.attachData = [];
                }
                const existingDataIndex = currentEntity.attachData.findIndex(a => a.locatorName === locName);
                if (existingDataIndex >= 0) {
                    currentEntity.attachData[existingDataIndex] = attachData;
                } else {
                    currentEntity.attachData.push(attachData);
                }
            }

            if (locatorHelpers && currentModel) {
                // Remove any existing attach at this locator first
                removeAttachAtLocator(locName);
                // Load the new attached entity
                const initialState = chooseStateVariant(currentEntity?.states, currentEntity?.defaultState ?? '', null);
                await loadAttachChildren(
                    [attachData], locatorHelpers, currentModel,
                    initialState?.name ?? currentEntity?.defaultState, initialState,
                );
                rebuildVertexSnapMeshCache();
                // Rebuild the entity tree in the sidebar
                buildEntityTree();
            }
            break;
        }
        case 'removeAttachEntity': {
            const locName2: string = msg.locatorName;
            
            if (currentEntity) {
                if (currentEntity.attaches) {
                    currentEntity.attaches = currentEntity.attaches.filter(a => a.locatorName !== locName2);
                }
                if (currentEntity.attachData) {
                    currentEntity.attachData = currentEntity.attachData.filter(a => a.locatorName !== locName2);
                }
            }
            
            removeAttachAtLocator(locName2);
            rebuildVertexSnapMeshCache();
            buildEntityTree();
            break;
        }
    }
}
window.addEventListener('message', handleWindowMessage);

// ── Initialize ───────────────────────────────────────────────────────────────

initThree();
setWorkspaceMode('preview');
renderDocumentState(true);
