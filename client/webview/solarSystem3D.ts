/**
 * 星系游戏内 3D 可视化渲染器（复用仓库既有 EntityModelRuntime / PdxMeshParser / SkyboxEnvironment）。
 *
 * 严格遵循 4.6 引擎星系空间坐标：
 * - 游戏平面 (x, y) 映射到 Three.js (x, z)，高度映射到 Three.js y。
 * - 极坐标与 FUN_01cfd040 / CSpawnMegaStructureEffect 一致：x = -cos(rad)*r, z = -sin(rad)*r。
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
    EntityTextureCache,
    applyLocatorTransform,
    applyScriptLocatorTransform,
    buildGeometry,
    buildSkeletonFromParsedBones,
    classifyShader,
    createPlaceholderMaterial,
    decodeModelBase64,
    disposeEntityMaterial,
    resolveSubmeshTextures,
    upgradeSubmeshMaterial,
    type ResolvedMeshSetting,
} from './entityModelRuntime';
import { advanceShaderTime, hasAnimatables } from './shaderAnimation';
import { parsePdxMesh, parsePdxAnim, type ParsedMeshFile } from './pdxMeshParser';
import { buildBoneNameMap, pdxAnimToClip } from './pdxAnimClip';
import { submeshIsSkinned } from './meshSkinning';
import { composeParticleAttachmentMatrix } from './particleAttachmentTransform';
import { ParticleEffectSimulation } from './particleSimulation';
import { ParticleRenderer } from './particleRenderer';
import type { ParticleEffect, ParticleTexturePayload } from './particleTypes';
import { SkyboxEnvironment } from './skyboxEnvironment';
import type { EnvironmentPreset } from './environmentTypes';
import type {
    SolarEntityAssetPayload,
    SolarEntityAttachData,
    SolarSystemObjectDefsPayload,
} from '../shared/solarSystemSceneProtocol';

export interface Solar3DCelestialBody {
    bodyType: 'star' | 'planet' | 'moon';
    name?: string;
    planetClass: string;
    entity?: string;
    hasRing: boolean;
    homePlanet: boolean;
    startingPlanet: boolean;
    moons: Solar3DCelestialBody[];
    subPlanets: Solar3DCelestialBody[];
    line: number;
    endLine: number;
    resolvedOrbitRadius: number;
    resolvedOrbitAngle: number;
    resolvedSize: number;
    resolvedCount: number;
    extraInstances?: Array<{ orbitRadius: number; orbitAngle: number }>;
    ringGroup?: {
        orbitRadius: number;
        segments: Array<{
            line: number;
            endLine: number;
            planetClass: string;
            name?: string;
            entity?: string;
            startAngle: number;
            endAngle: number;
            color: string;
        }>;
    };
    ringSegmentHidden?: boolean;
}

export interface Solar3DMegastructure {
    type: string;
    name?: string;
    graphicalCulture?: string;
    hostBodyLine?: number;
    centerX?: number;
    centerY?: number;
    line: number;
    endLine: number;
    resolvedX: number;
    resolvedY: number;
    resolvedAngleDeg: number;
    positionSource: string;
}

export interface Solar3DAmbientObject {
    type: string;
    scale?: number;
    scriptedScale?: string;
    entityScaleToSize?: boolean;
    use3dLocation?: boolean;
    locationBodyLine?: number;
    hasFaceTarget?: boolean;
    line: number;
    endLine: number;
    resolvedX: number;
    resolvedY: number;
    resolvedZ: number;
    resolvedAngleDeg: number;
    instances: Array<{ x: number; y: number; z: number; angleDeg: number }>;
    positionSource: string;
}

export interface Solar3DStarbase {
    name?: string;
    size?: string;
    owner?: string;
    line: number;
    resolvedX: number;
    resolvedY: number;
}

export interface Solar3DFleet {
    name?: string;
    owner?: string;
    shipDesigns: string[];
    shipCount: number;
    line: number;
    resolvedX: number;
    resolvedY: number;
}

export interface Solar3DSystem {
    key: string;
    displayName?: string;
    starClass: string;
    innerRadius: number;
    outerRadius: number;
    warningRadius: number;
    asteroidBelts: Array<{ beltType: string; radius: number; line: number }>;
    bodies: Solar3DCelestialBody[];
    megastructures: Solar3DMegastructure[];
    ambientObjects: Solar3DAmbientObject[];
    starbases?: Solar3DStarbase[];
    fleets?: Solar3DFleet[];
    effectHints?: Array<{ kind: string; summary: string; line: number }>;
}

export type Solar3DSelection =
    | { kind: 'body'; line: number }
    | { kind: 'megastructure'; line: number }
    | { kind: 'ambient'; line: number }
    | null;

export interface Solar3DOptions {
    host: HTMLElement;
    labelLayer: HTMLElement;
    onSelect: (sel: Solar3DSelection) => void;
    onDoubleClick: (sel: Solar3DSelection) => void;
    onFallbackTo2D: (reason: string) => void;
    onStatus: (text: string) => void;
    getColor: (planetClass: string, bodyType: 'star' | 'planet' | 'moon', starClass: string) => string;
    getLabel: (item: { kind: 'body' | 'megastructure' | 'ambient'; name?: string; key: string }) => string;
}

interface LabelEntry {
    el: HTMLDivElement;
    anchor: THREE.Vector3;
    kind: 'body' | 'megastructure' | 'ambient';
}

interface PickableMeta {
    selection: NonNullable<Solar3DSelection>;
    worldPos: THREE.Vector3;
    radius: number;
}

const MAX_ORBIT_LIMIT = 500;
const ORBIT_RENDER_READABLE = 1.25;
const BODY_RADIUS_BASE = 0.5;
const MAX_LABELS = 140;

// 4.6 引擎常量（源自 common/defines/00_defines.txt）
const SYSTEM_SPACE_SCALE_MULT = 10.0;
// 星系坐标以脚本单位绘制，故真实游戏显示空间模型统一乘 1 / SYSTEM_SPACE_SCALE_MULT (0.1)
const MODEL_TO_SCRIPT_SCALE = 1 / SYSTEM_SPACE_SCALE_MULT;
const DEFAULT_PLANET_PLANE = -150.0;
const ASTEROID_PLANE = -100.0;
const PLANET_TO_MEGASTRUCTURE_SCALE = 0.045;
const MOON_SCALE = 0.7;
// ZOOM_STEPS_SYSTEM_PERCENTAGES = 1.0 档位对应的 PLANET_SCALE_SYSTEM 基准值
const PLANET_SCALE_SYSTEM_DEFAULT = 0.5;

const FALLBACK_CULTURES = [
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

const MAX_ACTIVE_PARTICLES = 64;

function orbitalOffsetXZ(radius: number, angleDeg: number): { x: number; z: number } {
    const rad = (angleDeg * Math.PI) / 180;
    return {
        x: -Math.cos(rad) * radius,
        z: -Math.sin(rad) * radius,
    };
}

function mulberry32(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a |= 0; a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function makeCircleLine(radius: number, color: number, opacity: number, dashed = false): THREE.Line {
    const segments = Math.max(64, Math.min(256, Math.round(radius * 2)));
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= segments; i++) {
        const a = (i / segments) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * radius, 0, Math.sin(a) * radius));
    }
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = dashed
        ? new THREE.LineDashedMaterial({ color, transparent: true, opacity, dashSize: 6, gapSize: 6 })
        : new THREE.LineBasicMaterial({ color, transparent: true, opacity });
    const line = new THREE.Line(geo, mat);
    if (dashed) line.computeLineDistances();
    return line;
}

export class SolarSystem3DView {
    private readonly host: HTMLElement;
    private readonly labelLayer: HTMLElement;
    private readonly opts: Solar3DOptions;
    private renderer: THREE.WebGLRenderer | null = null;
    private scene: THREE.Scene;
    private camera: THREE.PerspectiveCamera;
    private controls: OrbitControls | null = null;
    private envController: SkyboxEnvironment | null = null;
    private defaultLights: THREE.Group;

    private rootGroup = new THREE.Group();
    private orbitGroup = new THREE.Group();
    private boundaryGroup = new THREE.Group();
    private megaGroup = new THREE.Group();
    private ambientGroup = new THREE.Group();
    private bodyGroup = new THREE.Group();
    private beltGroup = new THREE.Group();
    private tacticalGroup = new THREE.Group();
    private selectionRing: THREE.Mesh;
    private starPointLight: THREE.PointLight;

    private textureCache = new EntityTextureCache();
    private parsedMeshCache = new Map<string, ParsedMeshFile | null>();
    private presets: EnvironmentPreset[] = [];
    private activePresetOverride: string | null = null;
    private lutEnabled = true;

    private currentSystem: Solar3DSystem | null = null;
    private currentObjectDefs: SolarSystemObjectDefsPayload | null = null;
    private currentAssets: Record<string, SolarEntityAssetPayload> = {};
    private currentParticleEffects: Record<string, ParticleEffect> = {};
    private currentParticleTextures: Record<string, ParticleTexturePayload> = {};
    private currentSelection: Solar3DSelection = null;

    private mixers: THREE.AnimationMixer[] = [];
    private activeParticles: Array<{
        sim: ParticleEffectSimulation;
        renderer: ParticleRenderer;
        anchor: THREE.Object3D;
        attachment: THREE.Matrix4;
    }> = [];
    private megastructureStage: 'completed' | 'construction' = 'completed';
    private starLightEnabled = true;

    private showLabels = true;
    private showOrbits = true;
    private showMegastructures = true;
    private showAmbients = true;
    private showBoundaries = true;
    private readableScale = true;

    private labels: LabelEntry[] = [];
    private pickables = new Map<number, PickableMeta>();
    private selectionCoords = new Map<string, THREE.Vector3>();
    private meshEpoch = 0;
    private rafId = 0;
    private needsRender = true;
    private active = false;
    private disposed = false;
    private readonly reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    private readonly lifetime = new AbortController();
    private readonly raycaster = new THREE.Raycaster();
    private readonly pointer = new THREE.Vector2();
    private readonly tempVec = new THREE.Vector3();
    private pointerDownPos: { x: number; y: number } | null = null;

    constructor(opts: Solar3DOptions) {
        this.host = opts.host;
        this.labelLayer = opts.labelLayer;
        this.opts = opts;

        this.scene = new THREE.Scene();
        this.scene.background = new THREE.Color(0x05080f);
        this.camera = new THREE.PerspectiveCamera(45, 1, 0.5, 12000);
        this.camera.position.set(0, 220, 340);

        this.defaultLights = new THREE.Group();
        const hemi = new THREE.HemisphereLight(0xb8d4ff, 0x222938, 1.15);
        const key = new THREE.DirectionalLight(0xfff4df, 1.9);
        key.position.set(220, 360, 260);
        const fill = new THREE.DirectionalLight(0x7aa6e0, 0.7);
        fill.position.set(-240, 120, -220);
        this.defaultLights.add(hemi, key, fill);
        this.scene.add(this.defaultLights);

        this.rootGroup.add(this.boundaryGroup, this.orbitGroup, this.beltGroup, this.bodyGroup, this.megaGroup, this.ambientGroup, this.tacticalGroup);
        this.scene.add(this.rootGroup);

        // 恒星中心点光源：关闭物理距离平方衰减（decay = 0）以在星系尺度塑造昼夜面，
        // 但在 worldgfx 相机光接管时自动降低强度，避免双重暴晒烤白行星（如荒芜星球）
        this.starPointLight = new THREE.PointLight(0xfff4d6, 1.15, 0, 0);
        this.starPointLight.position.set(0, 0, 0);
        this.starPointLight.castShadow = true;
        this.starPointLight.shadow.mapSize.set(1024, 1024);
        this.scene.add(this.starPointLight);

        const selGeo = new THREE.RingGeometry(1.15, 1.38, 48);
        selGeo.rotateX(-Math.PI / 2);
        const selMat = new THREE.MeshBasicMaterial({
            color: 0x4fc3f7,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.92,
            depthWrite: false,
        });
        this.selectionRing = new THREE.Mesh(selGeo, selMat);
        this.selectionRing.visible = false;
        this.scene.add(this.selectionRing);
    }

    init(): boolean {
        if (this.renderer) return true;
        if (this.disposed) return false;
        try {
            const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
            renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
            renderer.outputColorSpace = THREE.SRGBColorSpace;
            renderer.toneMapping = THREE.ACESFilmicToneMapping;
            renderer.toneMappingExposure = 1.05;
            renderer.shadowMap.enabled = true;
            renderer.shadowMap.type = THREE.PCFShadowMap;
            renderer.domElement.style.cssText = 'width:100%;height:100%;display:block;touch-action:none;';
            this.host.appendChild(renderer.domElement);
            this.renderer = renderer;

            renderer.domElement.addEventListener('webglcontextlost', (e) => {
                e.preventDefault();
                this.opts.onFallbackTo2D('WebGL context lost');
            }, { signal: this.lifetime.signal });

            this.controls = new OrbitControls(this.camera, renderer.domElement);
            this.controls.enableDamping = !this.reducedMotion;
            this.controls.dampingFactor = 0.08;
            this.controls.maxDistance = 4500;
            this.controls.minDistance = 4;
            this.controls.addEventListener('change', () => {
                this.needsRender = true;
            });

            this.envController = new SkyboxEnvironment(renderer, this.scene, this.camera, {
                hideDefaults: () => {
                    this.defaultLights.visible = false;
                    this.starPointLight.intensity = 0.65;
                },
                restoreDefaults: () => {
                    this.defaultLights.visible = true;
                    this.starPointLight.intensity = 1.15;
                    this.scene.background = new THREE.Color(0x05080f);
                },
                onLog: (text, level) => {
                    if (level === 'warn' || level === 'error') {
                        console.warn(`[SolarSystem3D:env] ${text}`);
                    }
                },
            });
            this.envController.setLutEnabled(this.lutEnabled);

            renderer.domElement.addEventListener('pointerdown', e => this.handlePointerDown(e), { signal: this.lifetime.signal });
            renderer.domElement.addEventListener('pointerup', e => this.handlePointerUp(e), { signal: this.lifetime.signal });
            renderer.domElement.addEventListener('dblclick', e => this.handleDoubleClick(e), { signal: this.lifetime.signal });
            this.resize();
            return true;
        } catch (err) {
            this.opts.onFallbackTo2D(err instanceof Error ? err.message : String(err));
            return false;
        }
    }

    setActive(active: boolean): void {
        this.active = active;
        this.host.style.display = active ? 'block' : 'none';
        this.labelLayer.style.display = active && this.showLabels ? 'block' : 'none';
        if (active) {
            this.resize();
            this.needsRender = true;
            this.startLoop();
        } else if (this.rafId) {
            cancelAnimationFrame(this.rafId);
            this.rafId = 0;
        }
    }

    setEnvironments(presets: EnvironmentPreset[], workerUri?: string): void {
        this.presets = presets;
        this.envController?.setPresets(presets, workerUri);
        void this.applySystemEnvironment();
    }

    setEnvironmentOverride(presetId: string | null, lutEnabled: boolean): void {
        this.activePresetOverride = presetId;
        this.lutEnabled = lutEnabled;
        this.envController?.setLutEnabled(lutEnabled);
        void this.applySystemEnvironment();
    }

    setDisplayFlags(flags: {
        showLabels?: boolean;
        showOrbits?: boolean;
        showMegastructures?: boolean;
        showAmbients?: boolean;
        showBoundaries?: boolean;
        readableScale?: boolean;
        megastructureStage?: 'completed' | 'construction';
        starLightEnabled?: boolean;
    }): void {
        const rebuildNeeded = (flags.readableScale !== undefined && flags.readableScale !== this.readableScale)
            || (flags.megastructureStage !== undefined && flags.megastructureStage !== this.megastructureStage);
        if (flags.showLabels !== undefined) this.showLabels = flags.showLabels;
        if (flags.showOrbits !== undefined) this.showOrbits = flags.showOrbits;
        if (flags.showMegastructures !== undefined) this.showMegastructures = flags.showMegastructures;
        if (flags.showAmbients !== undefined) this.showAmbients = flags.showAmbients;
        if (flags.showBoundaries !== undefined) this.showBoundaries = flags.showBoundaries;
        if (flags.readableScale !== undefined) this.readableScale = flags.readableScale;
        if (flags.megastructureStage !== undefined) this.megastructureStage = flags.megastructureStage;
        if (flags.starLightEnabled !== undefined) {
            this.starLightEnabled = flags.starLightEnabled;
            this.starPointLight.visible = this.starLightEnabled;
        }

        this.orbitGroup.visible = this.showOrbits;
        this.megaGroup.visible = this.showMegastructures;
        this.ambientGroup.visible = this.showAmbients;
        this.boundaryGroup.visible = this.showBoundaries;
        this.labelLayer.style.display = this.active && this.showLabels ? 'block' : 'none';
        if (rebuildNeeded && this.currentSystem) {
            this.rebuildScene(false);
        } else {
            this.needsRender = true;
        }
    }

    setSystem(
        system: Solar3DSystem | null,
        objectDefs: SolarSystemObjectDefsPayload | null,
        assets: Record<string, SolarEntityAssetPayload>,
        fitCamera = true,
        particleEffects?: Record<string, ParticleEffect>,
        particleTextures?: Record<string, ParticleTexturePayload>,
    ): void {
        this.currentSystem = system;
        this.currentObjectDefs = objectDefs;
        this.currentAssets = assets;
        if (particleEffects) this.currentParticleEffects = particleEffects;
        if (particleTextures) this.currentParticleTextures = particleTextures;
        this.rebuildScene(fitCamera);
        void this.applySystemEnvironment();
    }

    updateAssets(
        assets: Record<string, SolarEntityAssetPayload>,
        particleEffects?: Record<string, ParticleEffect>,
        particleTextures?: Record<string, ParticleTexturePayload>,
    ): void {
        this.currentAssets = assets;
        this.currentParticleEffects = particleEffects ?? {};
        this.currentParticleTextures = particleTextures ?? {};
        if (this.currentSystem) this.rebuildScene(false);
    }

    setSelection(sel: Solar3DSelection): void {
        this.currentSelection = sel;
        this.refreshSelectionRing();
        this.needsRender = true;
    }

    focusSelection(): void {
        if (!this.currentSelection || !this.controls) return;
        const pos = this.selectionCoords.get(`${this.currentSelection.kind}:${this.currentSelection.line}`);
        if (!pos) return;
        const offset = this.camera.position.clone().sub(this.controls.target);
        const dist = Math.max(25, Math.min(180, offset.length()));
        this.controls.target.copy(pos);
        if (offset.lengthSq() > 0.001) {
            offset.normalize().multiplyScalar(dist);
            this.camera.position.copy(pos).add(offset);
        }
        this.controls.update();
        this.needsRender = true;
    }

    fit(includeBoundaries = false): void {
        if (!this.currentSystem || !this.controls) return;
        const scale = this.scaleFactor();
        let radius = includeBoundaries
            ? Math.max(this.currentSystem.outerRadius, 220) * scale
            : Math.max(this.currentSystem.innerRadius * 0.9, 140) * scale;
        if (!Number.isFinite(radius) || radius < 40) radius = 160;
        this.controls.target.set(0, 0, 0);
        this.camera.position.set(0, radius * 1.15, radius * 1.35);
        this.controls.update();
        this.needsRender = true;
    }

    zoomBy(factor: number): void {
        if (!this.controls) return;
        const offset = this.camera.position.clone().sub(this.controls.target);
        const nextLen = Math.max(4, Math.min(4500, offset.length() * factor));
        offset.normalize().multiplyScalar(nextLen);
        this.camera.position.copy(this.controls.target).add(offset);
        this.controls.update();
        this.needsRender = true;
    }

    resize(): void {
        if (!this.renderer) return;
        const rect = this.host.getBoundingClientRect();
        const w = Math.max(1, rect.width);
        const h = Math.max(1, rect.height);
        this.renderer.setSize(w, h, false);
        this.envController?.setSize(w, h);
        this.camera.aspect = w / h;
        this.camera.updateProjectionMatrix();
        this.needsRender = true;
    }

    dispose(): void {
        this.disposed = true;
        this.active = false;
        this.meshEpoch++;
        this.lifetime.abort();
        if (this.rafId) cancelAnimationFrame(this.rafId);
        this.clearSceneGroups();
        this.parsedMeshCache.clear();
        this.textureCache.dispose();
        this.envController?.dispose();
        this.controls?.dispose();
        this.selectionRing.geometry.dispose();
        (this.selectionRing.material as THREE.Material).dispose();
        this.renderer?.dispose();
        this.renderer?.forceContextLoss();
        this.renderer?.domElement.remove();
        this.renderer = null;
        this.labelLayer.innerHTML = '';
    }

    private scaleFactor(): number {
        return this.readableScale ? ORBIT_RENDER_READABLE : 1.0;
    }

    private async applySystemEnvironment(): Promise<void> {
        if (!this.envController || !this.presets.length) return;
        const targetId = this.activePresetOverride
            ?? (this.currentSystem && this.currentObjectDefs?.starClassWorlds[this.currentSystem.starClass])
            ?? 'default';
        const match = this.presets.find(p => p.id === targetId) ?? this.presets[0];
        if (!match) return;
        try {
            await this.envController.applyPreset(match.id, -1);
            this.needsRender = true;
        } catch {
            // 保留默认光照
        }
    }

    private startLoop(): void {
        if (this.rafId || !this.active || this.disposed) return;
        let lastTime = performance.now();
        const tick = (now: number) => {
            if (!this.active || this.disposed) { this.rafId = 0; return; }
            const dt = Math.min(0.1, Math.max(0, (now - lastTime) / 1000));
            lastTime = now;
            if (!this.reducedMotion && hasAnimatables()) {
                advanceShaderTime(dt);
                this.needsRender = true;
            }
            if (!this.reducedMotion && this.mixers.length > 0) {
                for (const m of this.mixers) m.update(dt);
                this.needsRender = true;
            }
            if (!this.reducedMotion && this.activeParticles.length > 0) {
                this.rootGroup.updateMatrixWorld(true);
                for (const entry of this.activeParticles) {
                    composeParticleAttachmentMatrix(entry.anchor.matrixWorld, entry.attachment);
                    entry.sim.spawnTransform = entry.attachment;
                    entry.sim.update(dt);
                    entry.renderer.update(this.camera, entry.attachment);
                }
                this.needsRender = true;
            }
            if (this.controls?.enableDamping) {
                if (this.controls.update()) this.needsRender = true;
            }
            if (this.needsRender && this.renderer) {
                this.needsRender = false;
                let renderedByEnv = false;
                if (this.envController) {
                    try {
                        renderedByEnv = this.envController.renderFrame(dt);
                    } catch (err) {
                        console.warn('[SolarSystem3D] 后处理渲染异常，回退直出渲染：', err);
                        renderedByEnv = false;
                    }
                }
                if (!renderedByEnv) {
                    this.renderer.render(this.scene, this.camera);
                }
                this.updateLabels();
            }
            this.rafId = requestAnimationFrame(tick);
        };
        this.rafId = requestAnimationFrame(tick);
    }

    private clearGroup(group: THREE.Group): void {
        const disposedGeos = new Set<THREE.BufferGeometry>();
        const disposedMats = new Set<THREE.Material>();
        group.traverse(obj => {
            const mesh = obj as THREE.Mesh;
            if (mesh.geometry && !mesh.geometry.userData?.sharedCache && !disposedGeos.has(mesh.geometry)) {
                mesh.geometry.dispose();
                disposedGeos.add(mesh.geometry);
            }
            const mat = mesh.material;
            if (Array.isArray(mat)) {
                for (const m of mat) {
                    if (m && !disposedMats.has(m)) { disposeEntityMaterial(m); disposedMats.add(m); }
                }
            } else if (mat && !disposedMats.has(mat)) {
                disposeEntityMaterial(mat);
                disposedMats.add(mat);
            }
        });
        while (group.children.length > 0) group.remove(group.children[0]!);
    }

    private clearSceneGroups(): void {
        for (const m of this.mixers) m.stopAllAction();
        this.mixers = [];
        for (const p of this.activeParticles) p.renderer.dispose();
        this.activeParticles = [];
        this.clearGroup(this.boundaryGroup);
        this.clearGroup(this.orbitGroup);
        this.clearGroup(this.beltGroup);
        this.clearGroup(this.bodyGroup);
        this.clearGroup(this.megaGroup);
        this.clearGroup(this.ambientGroup);
        this.clearGroup(this.tacticalGroup);
        this.labels = [];
        this.pickables.clear();
        this.selectionCoords.clear();
        this.labelLayer.innerHTML = '';
    }

    private addLabel(text: string, anchor: THREE.Vector3, kind: 'body' | 'megastructure' | 'ambient'): void {
        if (this.labels.length >= MAX_LABELS) return;
        const el = document.createElement('div');
        el.className = `solar-3d-label solar-3d-label-${kind}`;
        el.textContent = text;
        this.labelLayer.appendChild(el);
        this.labels.push({ el, anchor: anchor.clone(), kind });
    }

    private updateLabels(): void {
        if (!this.showLabels || !this.active) return;
        const rect = this.host.getBoundingClientRect();
        const w = rect.width;
        const h = rect.height;
        for (const item of this.labels) {
            this.tempVec.copy(item.anchor).project(this.camera);
            if (this.tempVec.z < -1 || this.tempVec.z > 1 || this.tempVec.x < -1.1 || this.tempVec.x > 1.1 || this.tempVec.y < -1.1 || this.tempVec.y > 1.1) {
                item.el.style.display = 'none';
                continue;
            }
            item.el.style.display = 'block';
            item.el.style.transform = `translate(-50%, -120%) translate(${((this.tempVec.x * 0.5 + 0.5) * w).toFixed(1)}px, ${((-this.tempVec.y * 0.5 + 0.5) * h).toFixed(1)}px)`;
        }
    }

    private registerPickable(obj: THREE.Object3D, selection: NonNullable<Solar3DSelection>, worldPos: THREE.Vector3, radius: number): void {
        this.selectionCoords.set(`${selection.kind}:${selection.line}`, worldPos.clone());
        obj.traverse(child => {
            if ((child as THREE.Mesh).isMesh) {
                child.userData.solarSelection = selection;
                this.pickables.set(child.id, { selection, worldPos, radius });
            }
        });
    }

    private refreshSelectionRing(): void {
        if (!this.currentSelection) {
            this.selectionRing.visible = false;
            return;
        }
        const pos = this.selectionCoords.get(`${this.currentSelection.kind}:${this.currentSelection.line}`);
        if (!pos) {
            this.selectionRing.visible = false;
            return;
        }
        let radius = 6;
        for (const meta of this.pickables.values()) {
            if (meta.selection.kind === this.currentSelection.kind && meta.selection.line === this.currentSelection.line) {
                radius = Math.max(radius, meta.radius);
                break;
            }
        }
        this.selectionRing.position.copy(pos);
        this.selectionRing.scale.setScalar(radius);
        this.selectionRing.visible = true;
    }

    private getParsedMesh(asset: { name?: string; entityName?: string; meshBase64?: string }): ParsedMeshFile | null {
        if (!asset.meshBase64) return null;
        const key = `${asset.name ?? asset.entityName ?? ''}:${asset.meshBase64.length}:${asset.meshBase64.slice(0, 24)}`;
        const cached = this.parsedMeshCache.get(key);
        if (cached !== undefined) return cached;
        try {
            const parsed = parsePdxMesh(decodeModelBase64(asset.meshBase64));
            this.parsedMeshCache.set(key, parsed);
            return parsed;
        } catch {
            this.parsedMeshCache.set(key, null);
            return null;
        }
    }

    private findAssetByName(name: string | undefined): SolarEntityAssetPayload | undefined {
        if (!name) return undefined;
        const direct = this.currentAssets[name];
        if (direct) return direct;
        const lower = name.toLowerCase();
        for (const [k, v] of Object.entries(this.currentAssets)) {
            if (k.toLowerCase() === lower) return v;
        }
        return undefined;
    }

    private findConstructionAsset(
        name: string | undefined,
        graphicalCulture?: string,
    ): SolarEntityAssetPayload | undefined {
        if (!name) return undefined;
        const direct = this.findAssetByName(name);
        if (direct) return direct;
        if (graphicalCulture) {
            const hit = this.findAssetByName(`${graphicalCulture}_${name}`);
            if (hit) return hit;
        }
        for (const culture of FALLBACK_CULTURES) {
            const hit = this.findAssetByName(`${culture}_${name}`);
            if (hit) return hit;
        }
        return undefined;
    }

    /**
     * 仅按可见核心网格计算真实包围球半径（排除 Collision/shadow 与可选的 atmosphere 外罩）。
     * 直接基于变换后的可见顶点求到包围盒中心的最大欧氏距离，避免 `Box3.getBoundingSphere()`
     * 将球体按立方体对角线虚大 √3 倍（导致行星缩放缩水 42%、标签悬空）。
     */
    private computeCoreBoundingRadius(root: THREE.Object3D, excludeAtmosphere: boolean): number {
        root.updateMatrixWorld(true);
        // 使用 root 父级空间（无父级时直接用世界空间），确保包含 root.scale 自身缩放
        const invFrame = root.parent
            ? new THREE.Matrix4().copy(root.parent.matrixWorld).invert()
            : null;
        const relMat = new THREE.Matrix4();
        const v = new THREE.Vector3();
        const box = new THREE.Box3();
        const meshes: Array<{ pos: THREE.BufferAttribute | THREE.InterleavedBufferAttribute; mat: THREE.Matrix4 }> = [];
        root.traverse(obj => {
            const mesh = obj as THREE.Mesh;
            if (!mesh.isMesh || !mesh.geometry) return;
            const cat = String(mesh.userData?.pdxShaderCategory ?? '');
            if (cat === 'invisible') return;
            if (excludeAtmosphere && cat === 'atmosphere') return;
            const pos = mesh.geometry.getAttribute('position');
            if (!pos || pos.count === 0) return;
            if (invFrame) relMat.multiplyMatrices(invFrame, mesh.matrixWorld);
            else relMat.copy(mesh.matrixWorld);
            meshes.push({ pos, mat: relMat.clone() });
            mesh.geometry.computeBoundingBox();
            if (mesh.geometry.boundingBox && !mesh.geometry.boundingBox.isEmpty()) {
                box.union(mesh.geometry.boundingBox.clone().applyMatrix4(relMat));
            }
        });
        if (!meshes.length || box.isEmpty()) return 0;
        const center = box.getCenter(new THREE.Vector3());
        let maxR2 = 0;
        for (const { pos, mat } of meshes) {
            for (let i = 0; i < pos.count; i++) {
                v.fromBufferAttribute(pos, i).applyMatrix4(mat);
                const d2 = v.distanceToSquared(center);
                if (d2 > maxR2) maxR2 = d2;
            }
        }
        const radius = Math.sqrt(maxR2);
        return Number.isFinite(radius) && radius > 0.001 ? radius : 0;
    }

    /**
     * 计算实体完整包围球半径（含 Collision 隐藏子网格），
     * 对齐 4.6 `CPlanet::GetDisplaySize()` -> `EntityInstanceCalcBoundingSphere()`。
     */
    private computeFullEntityMeshRadius(asset: SolarEntityAssetPayload | undefined): number {
        if (!asset) return 0;
        const parsed = this.getParsedMesh(asset);
        if (!parsed?.shapes?.length) return 0;
        let maxR = 0;
        for (const shape of parsed.shapes) {
            for (const sub of shape.meshes) {
                const pos = sub.positions;
                for (let i = 0; i < pos.length; i += 3) {
                    const r = Math.hypot(pos[i] ?? 0, pos[i + 1] ?? 0, pos[i + 2] ?? 0);
                    if (r > maxR) maxR = r;
                }
            }
        }
        const totalScale = (asset.scale ?? 1) * (asset.meshScale ?? 1);
        return maxR * (Number.isFinite(totalScale) && totalScale > 0 ? totalScale : 1);
    }

    /** 识别显式空定位实体（如 `locator_mesh` / `empty_section_entity`），避免退回假恒星球 */
    private isExplicitEmptyEntity(asset: SolarEntityAssetPayload | undefined): boolean {
        if (!asset) return false;
        if ((asset.attachData?.length ?? 0) > 0 || (asset.particleEvents?.length ?? 0) > 0) return false;
        const meshLower = (asset.pdxmesh ?? '').toLowerCase();
        const nameLower = (asset.name ?? '').toLowerCase();
        if (meshLower === 'locator_mesh' || nameLower === 'empty_section_entity') return true;
        if (asset.meshBase64) {
            const parsed = this.getParsedMesh(asset);
            if (parsed && parsed.shapes.length === 0) return true;
        }
        return false;
    }

    /** 估算纯粒子无网格实体（如 space_storm_1_entity）的覆盖半径，用于标签高度与选中环 */
    private estimateParticleRadius(asset: SolarEntityAssetPayload | SolarEntityAttachData): number {
        const effScale = (asset.scale ?? 1) * (asset.meshScale ?? 1) * MODEL_TO_SCRIPT_SCALE;
        let maxR = 0;
        const scan = (node: SolarEntityAssetPayload | SolarEntityAttachData) => {
            for (const ev of node.particleEvents ?? []) {
                const eff = this.currentParticleEffects[ev.particle];
                if (!eff) continue;
                for (const sub of eff.subsystems ?? []) {
                    const sr = sub.sphereEmitterRadius;
                    if (sr) {
                        const base = typeof sr === 'number' ? sr : ('value' in sr ? sr.value : ('a' in sr ? sr.a.value : 0));
                        if (Number.isFinite(base)) maxR = Math.max(maxR, base * (eff.scale ?? 1));
                    }
                    const toScalarNum = (v: unknown) => typeof v === 'number'
                        ? v
                        : (v && typeof v === 'object'
                            ? ('value' in v ? Number((v as { value: number }).value) : ('a' in v ? Number((v as { a: { value: number } }).a.value) : 0))
                            : 0);
                    const bx = toScalarNum(sub.boxEmitterX);
                    const by = toScalarNum(sub.boxEmitterY);
                    const bz = toScalarNum(sub.boxEmitterZ);
                    if (bx || by || bz) {
                        maxR = Math.max(maxR, Math.hypot(bx, by, bz) * (eff.scale ?? 1));
                    }
                }
            }
            for (const child of node.attachData ?? []) scan(child);
        };
        scan(asset);
        return maxR > 0 ? maxR * Math.max(0.1, effScale) : Math.max(6, 20 * Math.max(0.1, effScale));
    }

    private isSystemScaleStormEntity(entityName: string | undefined, asset: SolarEntityAssetPayload): boolean {
        const lower = (entityName ?? asset.name ?? '').toLowerCase();
        if (lower.includes('_storm_') || lower.includes('celestial_dust') || lower.includes('voidspawn_storm')) {
            return true;
        }
        return !asset.meshBase64 && (asset.particleEvents?.length ?? 0) > 0 && (asset.scale ?? 1) >= 15;
    }

    private findAssetForClass(
        rawEntity: string | undefined,
        planetClass: string | undefined,
        bodyType: 'star' | 'planet' | 'moon',
        starClass: string,
    ): { key: string; asset: SolarEntityAssetPayload } | null {
        const isRandomPool = (value: string) => {
            const lower = value.toLowerCase();
            return lower.startsWith('rl_') || lower.startsWith('random_') || lower === 'ideal_planet_class';
        };
        const bases: string[] = [];
        const pushUnique = (value: string | undefined) => {
            if (!value) return;
            const trimmed = value.trim();
            if (trimmed && !bases.includes(trimmed)) bases.push(trimmed);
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
            for (const candidate of [
                base,
                `${base}_01_entity`,
                `${base}_entity`,
                `${base}_entity_01_entity`,
                `${base}_class_star_entity`,
                `${base}_star_class_star_entity`,
            ]) {
                const asset = this.findAssetByName(candidate);
                if (asset) return { key: candidate, asset };
            }
        }
        return null;
    }

    private findBodyAsset(body: Solar3DCelestialBody, starClass: string): { key: string; asset: SolarEntityAssetPayload } | null {
        const pcInfo = this.currentObjectDefs?.planetClassEntities[body.planetClass];
        return this.findAssetForClass(body.entity || pcInfo?.entity, body.planetClass, body.bodyType, starClass);
    }

    /** 严格对齐 4.6 `CPlanet::CalcCurrentEntityScale` 三分支公式 */
    private computePlanetEntityScale(
        body: Solar3DCelestialBody,
        pcInfo?: SolarSystemObjectDefsPayload['planetClassEntities'][string],
    ): number {
        const isStar = Boolean(pcInfo?.isStar) || body.bodyType === 'star' || body.planetClass.includes('_star') || body.planetClass === 'star';
        const isGasGiant = body.planetClass === 'pc_gas_giant';
        const entityScale = pcInfo?.entityScale && pcInfo.entityScale > 0 ? pcInfo.entityScale : 10;
        if (pcInfo?.fixedEntityScale) {
            return entityScale;
        }
        const fallbackSize = isStar ? 25 : isGasGiant ? 25 : 15;
        const planetSize = Number.isFinite(body.resolvedSize) && body.resolvedSize > 0
            ? body.resolvedSize
            : fallbackSize;
        if (pcInfo?.isAsteroid) {
            return planetSize * 0.1 * entityScale;
        }
        const moonFactor = body.bodyType === 'moon' ? MOON_SCALE : 1.0;
        return planetSize * 0.1 * entityScale * moonFactor * PLANET_SCALE_SYSTEM_DEFAULT;
    }

    private computeBodyVisualRadius(
        body: Solar3DCelestialBody,
        pcInfo?: SolarSystemObjectDefsPayload['planetClassEntities'][string],
        entityAssetScale?: number,
    ): number {
        const isStar = Boolean(pcInfo?.isStar) || body.bodyType === 'star' || body.planetClass.includes('_star') || body.planetClass === 'star';
        const engineScale = this.computePlanetEntityScale(body, pcInfo);
        // 原版标准行星与恒星核心球体网格半径约为 4.45，乘 0.1 换算到脚本单位约 0.445 * engineScale
        if (!this.readableScale) {
            return Math.max(0.5, engineScale * 4.45 * MODEL_TO_SCRIPT_SCALE);
        }
        // 可读比例模式：结合 planet_size、entity_scale 与实体 scale（温和压缩），保证 恒星 > 巨行星 > 岩石行星 > 卫星 的层次
        const isGasGiant = body.planetClass === 'pc_gas_giant';
        const fallbackSize = isStar ? 25 : isGasGiant ? 22 : 12;
        const effectiveSize = Number.isFinite(body.resolvedSize) && body.resolvedSize > 0
            ? body.resolvedSize
            : fallbackSize;
        const classRatio = pcInfo?.entityScale && pcInfo.entityScale > 0 && !pcInfo.fixedEntityScale && !pcInfo.isAsteroid
            ? Math.max(0.75, Math.min(1.45, pcInfo.entityScale / (isStar ? 20 : 10)))
            : 1.0;
        const assetRatio = typeof entityAssetScale === 'number' && Number.isFinite(entityAssetScale) && entityAssetScale > 0 && !pcInfo?.isAsteroid
            ? Math.max(0.72, Math.min(1.32, Math.sqrt(entityAssetScale)))
            : 1.0;
        const moonFactor = body.bodyType === 'moon' && !pcInfo?.fixedEntityScale && !pcInfo?.isAsteroid ? MOON_SCALE : 1.0;
        const raw = Math.max(1.4, effectiveSize * BODY_RADIUS_BASE * moonFactor * classRatio * assetRatio * (isStar ? 0.92 : 0.62));
        const cap = isStar ? 19 : isGasGiant ? 14 : 11.5;
        return Math.min(raw, cap);
    }

    private buildAssetGroup(
        asset: SolarEntityAssetPayload | SolarEntityAttachData,
        epoch: number,
        planetMeta?: SolarEntityAssetPayload['planetClass'],
        sunDir?: THREE.Vector3,
        parentTextureMap?: Record<string, string>,
    ): THREE.Group | null {
        const parsed = this.getParsedMesh(asset);
        const fullAsset = asset as SolarEntityAssetPayload;
        const hasMesh = !!parsed?.shapes?.length;
        const hasAttach = !!asset.attachData?.length;
        const hasParticles = !!fullAsset.particleEvents?.length;
        // 巨构（如 Infinite_StarForge）与环境物体（如 space_storm_1_entity）常为无自身网格的空根实体，
        // 只要带有 attach 子实体或默认粒子事件，就必须保留并组装
        if (!hasMesh && !hasAttach && !hasParticles) return null;

        const group = new THREE.Group();
        const totalScale = (asset.scale ?? 1) * (asset.meshScale ?? 1);
        group.scale.setScalar(Number.isFinite(totalScale) && totalScale > 0 ? totalScale : 1);

        // 构建归一化骨骼（对齐 entityPreview），使 SkinnedMesh 蒙皮与 `.anim` 动画真正带动网格
        const skeleton = parsed?.shapes.find(s => s.skeleton.length)?.skeleton;
        const builtSkel = skeleton ? buildSkeletonFromParsedBones(skeleton, 1.0, true) : undefined;
        const sharedSkeleton = builtSkel ? new THREE.Skeleton(builtSkel.orderedBones) : null;
        const sharedBindScale = builtSkel?.bindScale ?? 1;
        const leafBoneIndex = builtSkel ? Math.max(0, builtSkel.orderedBones.length - 1) : 0;
        if (builtSkel) {
            for (const bone of builtSkel.orderedBones) {
                if (!bone.parent) group.add(bone);
            }
        }

        const findBoneByName = (nodeName: string): THREE.Bone | undefined => {
            if (!builtSkel) return undefined;
            const lower = nodeName.toLowerCase();
            return builtSkel.orderedBones.find(b => b.name.toLowerCase() === lower);
        };

        /**
         * 解析脚本 locator（支持 parentJoint 挂骨骼）、网格 locator（支持 parentBone 挂骨骼）与直接骨骼名节点。
         * 返回独立的挂点 Object3D，避免定位器变换覆盖子实体自身缩放。
         */
        const createAttachAnchor = (nodeName: string | undefined): THREE.Object3D => {
            if (!nodeName) {
                const origin = new THREE.Object3D();
                group.add(origin);
                return origin;
            }
            const lower = nodeName.toLowerCase();
            const scriptLoc = asset.locators?.find(l => l.name.toLowerCase() === lower);
            if (scriptLoc) {
                const holder = new THREE.Object3D();
                applyScriptLocatorTransform(holder, scriptLoc, true);
                const parentBone = scriptLoc.parentJoint ? findBoneByName(scriptLoc.parentJoint) : undefined;
                (parentBone ?? group).add(holder);
                return holder;
            }
            const meshLoc = parsed?.locators.find(l => l.name.toLowerCase() === lower);
            if (meshLoc) {
                const holder = new THREE.Object3D();
                applyLocatorTransform(holder, meshLoc, true);
                const parentBone = meshLoc.parentBone ? findBoneByName(meshLoc.parentBone) : undefined;
                (parentBone ?? group).add(holder);
                return holder;
            }
            const directBone = findBoneByName(nodeName);
            if (directBone) {
                const holder = new THREE.Object3D();
                directBone.add(holder);
                return holder;
            }
            const fallback = new THREE.Object3D();
            group.add(fallback);
            return fallback;
        };

        const settings: ResolvedMeshSetting[] = asset.resolvedMeshSettings ?? [];
        const textureMap = parentTextureMap
            ? { ...parentTextureMap, ...(asset.textureMap ?? {}) }
            : (asset.textureMap ?? {});
        const starPreset = () => {
            if (!this.currentSystem || !this.currentObjectDefs) return null;
            const worldId = this.activePresetOverride ?? this.currentObjectDefs.starClassWorlds[this.currentSystem.starClass];
            return this.presets.find(p => p.id === worldId) ?? null;
        };

        let globalSubmeshIdx = 0;
        for (const shape of parsed?.shapes ?? []) {
            const shapeIsSkinned = submeshIsSkinned(sharedSkeleton !== null, shape.skeleton.length > 0);
            for (let meshIdx = 0; meshIdx < shape.meshes.length; meshIdx++) {
                const sub = shape.meshes[meshIdx]!;
                const textures = resolveSubmeshTextures(
                    globalSubmeshIdx++,
                    sub.name,
                    sub.material,
                    {
                        resolvedMeshSettings: settings,
                        textureMap,
                        gameData: asset.gameData ?? null,
                    },
                    meshIdx,
                );
                // 跳过 Collision / shadow / invisible 等隐藏几何体，防止污染星球包围球和射线拾取
                if (textures.shaderCategory === 'invisible') continue;
                const geo = buildGeometry(sub, shapeIsSkinned ? 1.0 / sharedBindScale : 1.0);
                const placeholder = createPlaceholderMaterial(textures, false);
                let mesh: THREE.Mesh | THREE.SkinnedMesh;
                if (shapeIsSkinned && sharedSkeleton) {
                    // 带骨骼对象下无 skin 权重的子网格刚性绑定到叶骨，保持与 entityPreview 一致
                    if (!sub.skin) {
                        const vc = sub.positions.length / 3;
                        const si = new Uint16Array(vc * 4);
                        const sw = new Float32Array(vc * 4);
                        for (let v = 0; v < vc; v++) {
                            si[v * 4] = leafBoneIndex;
                            sw[v * 4] = 1.0;
                        }
                        geo.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
                        geo.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
                    }
                    const skinned = new THREE.SkinnedMesh(geo, placeholder);
                    skinned.bind(sharedSkeleton, new THREE.Matrix4());
                    mesh = skinned;
                } else {
                    mesh = new THREE.Mesh(geo, placeholder);
                }
                mesh.userData.pdxShaderCategory = textures.shaderCategory;
                mesh.castShadow = !planetMeta && textures.shaderCategory !== 'star' && textures.shaderCategory !== 'atmosphere' && textures.shaderCategory !== 'wpo';
                mesh.receiveShadow = textures.shaderCategory !== 'star' && textures.shaderCategory !== 'atmosphere' && textures.shaderCategory !== 'wpo';
                group.add(mesh);
                void upgradeSubmeshMaterial(mesh, textures, {
                    textureCache: this.textureCache,
                    hideSingleTexture: false,
                    getEnvMapIntensity: () => 1.0,
                    isCurrent: () => !this.disposed && epoch === this.meshEpoch,
                    onError: (err) => {
                        console.warn('[SolarSystem3D] 材质升级异常：', err);
                    },
                    starPreset,
                    atmosphere: () => planetMeta ? {
                        color: planetMeta.atmosphereColor,
                        intensity: planetMeta.atmosphereIntensity,
                        width: planetMeta.atmosphereWidth,
                    } : null,
                    sunDirection: () => sunDir ?? null,
                }).then(() => {
                    if (!this.disposed && epoch === this.meshEpoch) this.needsRender = true;
                });
            }
        }

        // 自动播放默认/待机骨骼动画（遵守 reducedMotion）
        if (!this.reducedMotion && builtSkel && fullAsset.animations && fullAsset.animations.length > 0) {
            const animEntry = fullAsset.animations.find(a => fullAsset.defaultState && a.stateName?.toLowerCase() === fullAsset.defaultState.toLowerCase())
                ?? fullAsset.animations.find(a => a.stateName?.toLowerCase() === 'idle')
                ?? fullAsset.animations[0];
            if (animEntry?.animBase64) {
                try {
                    const parsedAnim = parsePdxAnim(decodeModelBase64(animEntry.animBase64));
                    const clip = pdxAnimToClip(
                        parsedAnim,
                        animEntry.animName,
                        buildBoneNameMap(parsedAnim, builtSkel.orderedBones),
                        1.0 / sharedBindScale,
                    );
                    const mixer = new THREE.AnimationMixer(group);
                    const action = mixer.clipAction(clip);
                    if (typeof animEntry.playbackRate === 'number' && Number.isFinite(animEntry.playbackRate)) {
                        action.timeScale = animEntry.playbackRate;
                    }
                    action.play();
                    this.mixers.push(mixer);
                } catch {
                    // 单个动画失败不影响模型静态展示
                }
            }
        }

        // 挂载默认状态粒子特效（上限 MAX_ACTIVE_PARTICLES 并发实例，支持骨骼节点与 parentJoint）
        let addedParticles = 0;
        if (!this.reducedMotion && fullAsset.particleEvents && fullAsset.particleEvents.length > 0 && this.activeParticles.length < MAX_ACTIVE_PARTICLES) {
            for (const ev of fullAsset.particleEvents) {
                if (this.activeParticles.length >= MAX_ACTIVE_PARTICLES) break;
                const effect = this.currentParticleEffects[ev.particle];
                if (!effect) continue;
                const anchor = createAttachAnchor(ev.locator);
                group.updateMatrixWorld(true);
                const attachment = composeParticleAttachmentMatrix(anchor.matrixWorld, new THREE.Matrix4());
                const sim = new ParticleEffectSimulation(effect);
                sim.spawnTransform = attachment;
                const pr = new ParticleRenderer(this.scene);
                pr.setSystems(sim.renderSystems, this.currentParticleTextures);
                this.activeParticles.push({ sim, renderer: pr, anchor, attachment });
                addedParticles++;
            }
        }

        // 挂载子实体（最多按 Host 序列化深度），并向下传递父级贴图映射作为回退
        for (const child of asset.attachData ?? []) {
            const childGroup = this.buildAssetGroup(child, epoch, undefined, undefined, textureMap);
            if (!childGroup) continue;
            const anchor = createAttachAnchor(child.locatorName);
            anchor.add(childGroup);
        }

        // 若空根实体最终没有任何有效网格子对象且未成功挂出任何粒子，则返回 null 以允许退回占位符
        let hasRenderedMesh = hasMesh;
        if (!hasRenderedMesh) {
            group.traverse(obj => {
                if ((obj as THREE.Mesh).isMesh) hasRenderedMesh = true;
            });
        }
        if (!hasRenderedMesh && addedParticles === 0) {
            return null;
        }
        return group;
    }

    private rebuildScene(fitCamera: boolean): void {
        const epoch = ++this.meshEpoch;
        this.clearSceneGroups();
        const sys = this.currentSystem;
        if (!sys) { this.needsRender = true; return; }

        const s = this.scaleFactor();
        let realMeshCount = 0;

        // 0. 根据主星颜色更新恒星中心点光源
        const starBody = sys.bodies.find(b => b.bodyType === 'star');
        const starColorHex = starBody
            ? this.opts.getColor(starBody.planetClass, 'star', sys.starClass)
            : '#fff4d6';
        this.starPointLight.color.set(starColorHex);
        this.starPointLight.visible = this.starLightEnabled && sys.starClass !== 'sc_black_hole';

        // 1. 边界圈（inner_radius / outer_radius / 500 上限 / 600 警告线）与四向超空间航道出入口参考标记
        this.boundaryGroup.add(makeCircleLine(sys.innerRadius * s, 0x4fc3f7, 0.35, true));
        this.boundaryGroup.add(makeCircleLine(sys.outerRadius * s, 0xffb74d, 0.28, true));
        this.boundaryGroup.add(makeCircleLine(MAX_ORBIT_LIMIT * s, 0xef5350, 0.45, true));
        this.boundaryGroup.add(makeCircleLine(sys.warningRadius * s, 0xb71c1c, 0.3, true));
        const edgeR = sys.outerRadius * s;
        for (const angleDeg of [0, 90, 180, 270]) {
            const rad = (angleDeg * Math.PI) / 180;
            const arrow = new THREE.Mesh(
                new THREE.ConeGeometry(2.6, 8, 4),
                new THREE.MeshBasicMaterial({ color: 0x4fc3f7, transparent: true, opacity: 0.42 }),
            );
            arrow.position.set(Math.cos(rad) * edgeR, 0, Math.sin(rad) * edgeR);
            arrow.rotation.z = -Math.PI / 2;
            arrow.rotation.y = -rad;
            this.boundaryGroup.add(arrow);
        }
        this.boundaryGroup.visible = this.showBoundaries;

        // 2. 小行星带（优先使用真实小行星 .mesh 几何，跳过 Collision 隐藏子网格）
        const extractAsteroidGeo = (entityName: string): THREE.BufferGeometry | null => {
            const asset = this.findAssetByName(entityName);
            const parsed = asset ? this.getParsedMesh(asset) : null;
            let sub = undefined;
            for (const sh of parsed?.shapes ?? []) {
                for (const m of sh.meshes) {
                    if (classifyShader(m.material?.shader ?? '') !== 'invisible') { sub = m; break; }
                }
                if (sub) break;
            }
            if (!sub || sub.positions.length === 0) return null;
            const g = buildGeometry(sub, 0.4);
            g.computeBoundingSphere();
            const rad = g.boundingSphere?.radius ?? 1;
            if (rad > 0.001 && Number.isFinite(rad)) g.scale(0.8 / rad, 0.8 / rad, 0.8 / rad);
            return g;
        };
        const rockyGeo = extractAsteroidGeo('asteroid_01_entity');
        const icyGeo = extractAsteroidGeo('icy_asteroid_01_entity');
        for (let bi = 0; bi < sys.asteroidBelts.length; bi++) {
            const belt = sys.asteroidBelts[bi]!;
            const r = belt.radius * s;
            if (r <= 0) continue;
            const icy = belt.beltType.includes('icy');
            this.orbitGroup.add(makeCircleLine(r, icy ? 0x8cb4dc : 0xa08c64, 0.22, true));
            const rand = mulberry32(Math.round(belt.radius) * 7919 + bi * 104729 + 1);
            const count = Math.max(120, Math.min(480, Math.round(belt.radius * 1.8)));
            const baseGeo = icy ? (icyGeo ?? rockyGeo) : rockyGeo;
            const geo = baseGeo ? baseGeo.clone() : new THREE.DodecahedronGeometry(0.65, 0);
            const mat = new THREE.MeshStandardMaterial({
                color: icy ? 0x9ec8e6 : 0xa89274,
                roughness: 0.9,
                metalness: 0.08,
            });
            const inst = new THREE.InstancedMesh(geo, mat, count);
            const dummy = new THREE.Object3D();
            const halfW = Math.max(4, r * 0.045);
            for (let i = 0; i < count; i++) {
                const a = rand() * Math.PI * 2;
                const dr = (rand() + rand() - 1) * halfW;
                const y = (rand() - 0.5) * 3.5;
                dummy.position.set(Math.cos(a) * (r + dr), y, Math.sin(a) * (r + dr));
                dummy.rotation.set(rand() * Math.PI, rand() * Math.PI, rand() * Math.PI);
                dummy.scale.setScalar(0.5 + rand() * 1.4);
                dummy.updateMatrix();
                inst.setMatrixAt(i, dummy.matrix);
            }
            inst.instanceMatrix.needsUpdate = true;
            this.beltGroup.add(inst);
        }
        rockyGeo?.dispose();
        icyGeo?.dispose();

        // 3. 天体树（恒星、行星、卫星、伴星、环世界），并记录宿主天体缩放/尺寸/坐标供巨构与环境物体联动
        const bodyMetaByLine = new Map<number, { engineScale: number; displaySize: number; worldPos: THREE.Vector3 }>();
        let centerHostRadius = 0;
        let centerMegaTopY = 0;
        const placeBodies = (bodies: Solar3DCelestialBody[], parentX: number, parentZ: number) => {
            for (const body of bodies) {
                if (body.ringSegmentHidden) continue;
                if (body.ringGroup) {
                    const ringR = body.ringGroup.orbitRadius * s;
                    this.orbitGroup.add(makeCircleLine(ringR, 0x7a8ca8, 0.25));
                    const bandW = Math.max(3, ringR * 0.08);
                    for (const seg of body.ringGroup.segments) {
                        const segPc = this.currentObjectDefs?.planetClassEntities[seg.planetClass];
                        const segHit = this.findAssetForClass(seg.entity || segPc?.entity, seg.planetClass, 'planet', sys.starClass);
                        const segMidDeg = (seg.startAngle + seg.endAngle) / 2;
                        const segOff = orbitalOffsetXZ(ringR, segMidDeg);
                        const segSun = new THREE.Vector3(-segOff.x, 0, -segOff.z);
                        if (segSun.lengthSq() > 0.001) segSun.normalize();
                        else segSun.set(0, 1, 0);
                        const segLoaded = segHit
                            ? this.buildAssetGroup(segHit.asset, epoch, segHit.asset.planetClass ?? (segPc ? { key: seg.planetClass, ...segPc } : undefined), segSun)
                            : null;
                        if (segLoaded) {
                            realMeshCount++;
                            const segHolder = new THREE.Group();
                            segHolder.position.set(parentX, 0, parentZ);
                            // 原版环世界分段网格（habitable/tech/seam 及 damaged 变体）以 R=450 为设计半径，
                            // 弧段中心位于局部原点、内表面（面向恒星）朝 -Z、切向沿 X 轴、单段跨度 30°（宽度约 240）。
                            // 不可用包围盒 center.length()>1 判断原点是否在星系中心（外弧偏置会让 center.z≈+22 误判）。
                            const scaleFit = ringR / 450;
                            segLoaded.scale.multiplyScalar(scaleFit);
                            segLoaded.position.set(segOff.x, 0, segOff.z);
                            // 令局部 -Z (0, 0, -1) 指向星系中心 (+cos θ, 0, +sin θ) => rotation.y = -(θ + 90°)
                            segLoaded.rotation.y = -((segMidDeg + 90) * Math.PI) / 180;
                            segHolder.add(segLoaded);
                            this.bodyGroup.add(segHolder);
                            const mp = new THREE.Vector3(parentX + segOff.x, 0, parentZ + segOff.z);
                            this.registerPickable(segHolder, { kind: 'body', line: seg.line }, mp, bandW);
                            continue;
                        }
                        // 无真实 3D 模型资产时退回纯色弧带占位
                        const startRad = ((seg.startAngle + 180) * Math.PI) / 180;
                        const spanRad = Math.max(0.02, ((seg.endAngle - seg.startAngle) * Math.PI) / 180);
                        const arcGeo = new THREE.RingGeometry(ringR - bandW / 2, ringR + bandW / 2, Math.max(10, Math.round(spanRad * 18)), 1, startRad, spanRad);
                        arcGeo.rotateX(-Math.PI / 2);
                        const arcMat = new THREE.MeshStandardMaterial({
                            color: new THREE.Color(seg.color),
                            side: THREE.DoubleSide,
                            roughness: 0.55,
                            metalness: 0.35,
                        });
                        const mesh = new THREE.Mesh(arcGeo, arcMat);
                        mesh.position.set(parentX, 0, parentZ);
                        this.bodyGroup.add(mesh);
                        const midRad = startRad + spanRad / 2;
                        const mp = new THREE.Vector3(parentX + Math.cos(midRad) * ringR, 0, parentZ - Math.sin(midRad) * ringR);
                        this.registerPickable(mesh, { kind: 'body', line: seg.line }, mp, bandW);
                    }
                    this.addLabel(this.opts.getLabel({ kind: 'body', name: body.name, key: 'Ring World' }), new THREE.Vector3(parentX, 2, parentZ + ringR), 'body');
                    continue;
                }

                const orbitR = body.resolvedOrbitRadius * s;
                if (orbitR > 0) {
                    const orbit = makeCircleLine(orbitR, body.bodyType === 'moon' ? 0x6e7894 : 0x4e6694, body.bodyType === 'moon' ? 0.25 : 0.35);
                    orbit.position.set(parentX, 0, parentZ);
                    this.orbitGroup.add(orbit);
                }

                const off = orbitalOffsetXZ(orbitR, body.resolvedOrbitAngle);
                const wx = parentX + off.x;
                const wz = parentZ + off.z;
                const pcInfo = this.currentObjectDefs?.planetClassEntities[body.planetClass];
                const engineEntityScale = this.computePlanetEntityScale(body, pcInfo);
                // 严格模式下还原小行星平面与默认行星平面的相对高度差（+50 引擎单位 => +5 脚本单位）
                const wy = !this.readableScale && pcInfo?.isAsteroid
                    ? (ASTEROID_PLANE - DEFAULT_PLANET_PLANE) * MODEL_TO_SCRIPT_SCALE
                    : 0;
                const colorHex = this.opts.getColor(body.planetClass, body.bodyType, sys.starClass);

                const resolvedAsset = this.findBodyAsset(body, sys.starClass);
                const asset = resolvedAsset?.asset;
                let radius = this.computeBodyVisualRadius(body, pcInfo, asset?.scale);
                // 计算从天体指向主星中心的光照方向（供行星昼夜面大气散射和夜间城市灯使用）
                const sunDir = new THREE.Vector3(-wx, -wy, -wz);
                if (sunDir.lengthSq() > 0.001) sunDir.normalize();
                else sunDir.set(0, 1, 0);
                const loadedGroup = asset ? this.buildAssetGroup(asset, epoch, asset.planetClass ?? (pcInfo ? { key: body.planetClass, ...pcInfo } : undefined), sunDir) : null;

                const holder = new THREE.Group();
                holder.position.set(wx, wy, wz);
                let unscaledCoreRadius = 0;
                const isExplicitEmpty = !loadedGroup && this.isExplicitEmptyEntity(asset);
                if (loadedGroup) {
                    realMeshCount++;
                    // 只按核心可见表面网格（排除 Collision 与大气外罩）计算基准半径，避免恒星缩水一半、行星缩水 32%
                    const coreRadius = this.computeCoreBoundingRadius(loadedGroup, true)
                        || this.computeCoreBoundingRadius(loadedGroup, false);
                    unscaledCoreRadius = coreRadius;
                    if (this.readableScale) {
                        if (coreRadius > 0.001 && Number.isFinite(coreRadius)) {
                            loadedGroup.scale.multiplyScalar(radius / coreRadius);
                        }
                    } else {
                        // 严格比例模式（方案 A）：按 4.6 CalcCurrentEntityScale 乘 1/SYSTEM_SPACE_SCALE_MULT 缩放真实网格
                        const modelScale = engineEntityScale * MODEL_TO_SCRIPT_SCALE;
                        loadedGroup.scale.multiplyScalar(modelScale);
                        if (coreRadius > 0.001 && Number.isFinite(coreRadius)) {
                            radius = Math.max(0.5, coreRadius * modelScale);
                        }
                    }
                    holder.add(loadedGroup);
                } else if (isExplicitEmpty) {
                    // 显式空定位实体（如 starforge_avoid_entity -> locator_mesh）：游戏内不可见，不回退绘制假恒星球
                    radius = 0;
                } else {
                    const isStar = Boolean(pcInfo?.isStar) || body.bodyType === 'star' || body.planetClass.includes('_star') || body.planetClass === 'star';
                    const isBlackHole = body.planetClass === 'pc_black_hole' || (body.bodyType === 'star' && sys.starClass === 'sc_black_hole');
                    const geo = new THREE.SphereGeometry(radius, 24, 16);
                    const mat = isBlackHole
                        ? new THREE.MeshBasicMaterial({ color: 0x05020a })
                        : isStar
                            ? new THREE.MeshBasicMaterial({ color: new THREE.Color(colorHex) })
                            : new THREE.MeshStandardMaterial({ color: new THREE.Color(colorHex), roughness: 0.72, metalness: 0.1 });
                    holder.add(new THREE.Mesh(geo, mat));
                    if (isStar) {
                        const glowGeo = new THREE.SphereGeometry(radius * 1.45, 20, 12);
                        const glowMat = new THREE.MeshBasicMaterial({
                            color: new THREE.Color(colorHex),
                            transparent: true,
                            opacity: 0.22,
                            blending: THREE.AdditiveBlending,
                            depthWrite: false,
                        });
                        holder.add(new THREE.Mesh(glowGeo, glowMat));
                    } else if (isBlackHole) {
                        const diskGeo = new THREE.RingGeometry(radius * 1.15, radius * 2.5, 48);
                        diskGeo.rotateX(-Math.PI / 2);
                        const diskMat = new THREE.MeshBasicMaterial({
                            color: 0x9933ff,
                            side: THREE.DoubleSide,
                            transparent: true,
                            opacity: 0.45,
                            blending: THREE.AdditiveBlending,
                            depthWrite: false,
                        });
                        holder.add(new THREE.Mesh(diskGeo, diskMat));
                    }
                }
                if (!isExplicitEmpty && body.hasRing) {
                    const rGeo = new THREE.RingGeometry(radius * 1.35, radius * 1.95, 48);
                    rGeo.rotateX(-Math.PI / 2);
                    const rMat = new THREE.MeshStandardMaterial({
                        color: 0xc8b48c,
                        side: THREE.DoubleSide,
                        transparent: true,
                        opacity: 0.55,
                        depthWrite: false,
                    });
                    holder.add(new THREE.Mesh(rGeo, rMat));
                }

                // 对齐 4.6 CPlanet::GetDisplaySize() -> EntityInstanceCalcBoundingSphere()（含 Collision 完整包围球半径）
                const fullMeshRadius = isExplicitEmpty ? 0 : this.computeFullEntityMeshRadius(asset);
                const displaySize = isExplicitEmpty
                    ? 0
                    : !this.readableScale && fullMeshRadius > 0
                        ? fullMeshRadius * engineEntityScale
                        : fullMeshRadius > 0 && unscaledCoreRadius > 0.001
                            ? radius * (fullMeshRadius / unscaledCoreRadius) * SYSTEM_SPACE_SCALE_MULT
                            : radius * SYSTEM_SPACE_SCALE_MULT;

                this.bodyGroup.add(holder);
                bodyMetaByLine.set(body.line, {
                    engineScale: engineEntityScale,
                    displaySize,
                    worldPos: holder.position.clone(),
                });
                if (!isExplicitEmpty) {
                    if (Math.hypot(wx, wz) < 2 && radius > centerHostRadius) {
                        centerHostRadius = radius;
                    }
                    this.registerPickable(holder, { kind: 'body', line: body.line }, holder.position, radius);
                    this.addLabel(
                        this.opts.getLabel({ kind: 'body', name: body.name, key: body.planetClass || body.bodyType }),
                        new THREE.Vector3(wx, wy + radius + 1.5, wz),
                        'body',
                    );
                }

                // count > 1 其余实例：有真实模型时优先克隆真实网格，否则使用半透明小球占位
                if (body.extraInstances) {
                    for (const extra of body.extraInstances) {
                        const eOff = orbitalOffsetXZ(extra.orbitRadius * s, extra.orbitAngle);
                        const ex = parentX + eOff.x;
                        const ez = parentZ + eOff.z;
                        if (asset) {
                            const extraSun = new THREE.Vector3(-ex, -wy, -ez);
                            if (extraSun.lengthSq() > 0.001) extraSun.normalize();
                            const extraGroup = this.buildAssetGroup(asset, epoch, asset.planetClass ?? (pcInfo ? { key: body.planetClass, ...pcInfo } : undefined), extraSun);
                            if (extraGroup) {
                                const eRadius = this.computeCoreBoundingRadius(extraGroup, true)
                                    || this.computeCoreBoundingRadius(extraGroup, false);
                                if (this.readableScale) {
                                    if (eRadius > 0.001 && Number.isFinite(eRadius)) {
                                        extraGroup.scale.multiplyScalar((radius * 0.85) / eRadius);
                                    }
                                } else {
                                    extraGroup.scale.multiplyScalar(engineEntityScale * MODEL_TO_SCRIPT_SCALE);
                                }
                                extraGroup.position.set(ex, wy, ez);
                                this.bodyGroup.add(extraGroup);
                                continue;
                            }
                        }
                        const gGeo = new THREE.SphereGeometry(radius * 0.72, 14, 10);
                        const gMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(colorHex), transparent: true, opacity: 0.42 });
                        const ghost = new THREE.Mesh(gGeo, gMat);
                        ghost.position.set(ex, wy, ez);
                        this.bodyGroup.add(ghost);
                    }
                }

                placeBodies(body.moons, wx, wz);
                placeBodies(body.subPlanets, wx, wz);
            }
        };
        placeBodies(sys.bodies, 0, 0);

        // 4. 巨型结构（megastructures）：对齐 4.6 CalcDisplayCoordinate / CreateEntityInstance
        for (const mega of sys.megastructures) {
            const def = this.currentObjectDefs?.megastructures[mega.type];
            const asset = this.megastructureStage === 'construction'
                ? (this.findConstructionAsset(def?.constructionEntity, mega.graphicalCulture) ?? this.findAssetByName(def?.entity))
                : (this.findAssetByName(def?.entity) ?? this.findConstructionAsset(def?.constructionEntity, mega.graphicalCulture));
            const hostMeta = mega.hostBodyLine !== undefined ? bodyMetaByLine.get(mega.hostBodyLine) : undefined;
            const off = def?.entityOffset ?? [0, 0];
            // scale_offset = yes 时，entity_offset.x 与 plane_offset 乘宿主行星当前缩放 * PLANET_TO_MEGASTRUCTURE_SCALE (0.045)
            const offsetScale = def?.scaleOffset && hostMeta
                ? hostMeta.engineScale * PLANET_TO_MEGASTRUCTURE_SCALE
                : 1.0;
            // 源码 CalcDisplayCoordinate 直接在显示坐标 X 与高度上叠加偏移（不随朝向旋转，且不使用 entity_offset.y）
            const mx = mega.resolvedX * s + off[0] * offsetScale * s;
            const mz = mega.resolvedY * s;
            // 可读与严格模式均保留 place_entity_on_planet_plane = no 的高度差（+150 引擎单位 = +15 脚本单位），
            // 避免如盾门等轨道巨构被强行拍平并吞入中心大行星内部
            const basePlaneY = def?.placeOnPlanetPlane === false
                ? -DEFAULT_PLANET_PLANE * MODEL_TO_SCRIPT_SCALE
                : 0;
            const my = basePlaneY + (def?.planeOffset ?? 0) * offsetScale * s;

            const holder = new THREE.Group();
            holder.position.set(mx, my, mz);
            if (def?.rotateToCenter) {
                // rotate_to_center = yes：局部 +Z 指向轨道中心（宿主行星或星系中心）
                const cx = (mega.centerX ?? 0) * s;
                const cz = (mega.centerY ?? 0) * s;
                const dx = cx - mx;
                const dz = cz - mz;
                if (dx * dx + dz * dz > 1e-4) {
                    holder.rotation.y = Math.atan2(dx, dz);
                }
            } else if (mx * mx + mz * mz > 1e-4) {
                // 默认对齐 NShipMovement::CalcWantedRotationForCoordinate: atan2(y, x)
                holder.rotation.y = -Math.atan2(mz, mx);
            } else {
                holder.rotation.y = -(mega.resolvedAngleDeg * Math.PI) / 180;
            }
            if (Math.abs(my) > 0.1) {
                const guideGeo = new THREE.BufferGeometry().setFromPoints([
                    new THREE.Vector3(mx, 0, mz),
                    new THREE.Vector3(mx, my, mz),
                ]);
                this.megaGroup.add(new THREE.Line(guideGeo, new THREE.LineDashedMaterial({ color: 0xffb74d, transparent: true, opacity: 0.5, dashSize: 2, gapSize: 2 })));
            }

            const loaded = asset ? this.buildAssetGroup(asset, epoch) : null;
            let hitRadius = 8;
            if (loaded) {
                realMeshCount++;
                // 对齐 CMegaStructureGraphics：scales_with_planet 跟随宿主行星当前缩放，施工阶段乘 construction_scale
                const hostScale = def?.scalesWithPlanet && hostMeta ? hostMeta.engineScale : 1.0;
                const stageScale = this.megastructureStage === 'construction' ? (def?.constructionScale ?? 1.0) : 1.0;
                const engineMegaScale = hostScale * stageScale * MODEL_TO_SCRIPT_SCALE;
                loaded.scale.multiplyScalar(engineMegaScale > 0 ? engineMegaScale : MODEL_TO_SCRIPT_SCALE);
                const megaRadius = this.computeCoreBoundingRadius(loaded, false);
                if (megaRadius > 0.001 && Number.isFinite(megaRadius)) {
                    if (this.readableScale) {
                        // 可读比例模式：在正确 1/10 基准缩放上再做 [4, 48] 温和钳制，防止大模型淹没视野
                        const clamped = Math.max(4, Math.min(48, megaRadius));
                        if (megaRadius > 48 || megaRadius < 2) {
                            loaded.scale.multiplyScalar(clamped / megaRadius);
                        }
                        hitRadius = clamped;
                    } else {
                        // 严格比例模式（方案 A）：直接使用 1/SYSTEM_SPACE_SCALE_MULT 真实比例，不做 clamp
                        hitRadius = Math.max(0.5, megaRadius);
                    }
                } else if (asset && (asset.particleEvents?.length ?? 0) > 0) {
                    hitRadius = this.estimateParticleRadius(asset);
                }
                holder.add(loaded);
            } else {
                const phGeo = new THREE.OctahedronGeometry(6, 0);
                const phMat = new THREE.MeshStandardMaterial({
                    color: 0xffb74d,
                    emissive: 0x663300,
                    wireframe: false,
                    roughness: 0.4,
                    metalness: 0.6,
                });
                holder.add(new THREE.Mesh(phGeo, phMat));
                const ringGeo = new THREE.TorusGeometry(9, 0.35, 8, 28);
                ringGeo.rotateX(Math.PI / 2);
                holder.add(new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xffb74d, transparent: true, opacity: 0.7 })));
            }

            this.megaGroup.add(holder);
            if (Math.hypot(mx, mz) < Math.max(4, centerHostRadius + 2)) {
                const topY = my + Math.min(hitRadius, 4);
                if (topY > centerMegaTopY) centerMegaTopY = topY;
            }
            this.registerPickable(holder, { kind: 'megastructure', line: mega.line }, holder.position, hitRadius);
            this.addLabel(
                `◆ ${this.opts.getLabel({ kind: 'megastructure', name: mega.name, key: mega.type })}`,
                new THREE.Vector3(mx, my + hitRadius + 2.5, mz),
                'megastructure',
            );
        }

        // 5. 环境物体（ambient_objects）：对齐 CAmbientObjectGraphicsManager
        for (const amb of sys.ambientObjects) {
            const def = this.currentObjectDefs?.ambientObjects[amb.type];
            const asset = this.findAssetByName(def?.entity);
            const hostMeta = amb.locationBodyLine !== undefined ? bodyMetaByLine.get(amb.locationBodyLine) : undefined;
            const rawScale = Number.isFinite(amb.scale) && (amb.scale ?? 0) > 0 ? amb.scale! : 1;
            // 对齐 CCreateAmbientObjectEffect::ExecuteActual：若设置 scripted_scale，则覆盖 scale
            const parsedScriptedScale = amb.scriptedScale !== undefined ? Number(amb.scriptedScale) : NaN;
            const baseScale = Number.isFinite(parsedScriptedScale) && parsedScriptedScale > 0
                ? parsedScriptedScale
                : rawScale;
            // 对齐 CAmbientObjectGraphicsManager：entity_scale_to_size = yes 时乘宿主 GetDisplaySize()
            const isScaledToHost = Boolean(amb.entityScaleToSize && hostMeta && hostMeta.displaySize > 0);
            const effectiveScale = isScaledToHost
                ? baseScale * hostMeta!.displaySize
                : baseScale;
            const yawRand = mulberry32(amb.line * 7919 + 17);
            const isStorm = asset ? this.isSystemScaleStormEntity(def?.entity, asset) : false;

            for (let i = 0; i < amb.instances.length; i++) {
                const inst = amb.instances[i]!;
                // use_3d_location = yes 时保留宿主天体三维高度（已对齐至脚本单位）
                const ax = inst.x * s;
                const az = inst.y * s;
                const ay = (amb.use3dLocation && hostMeta ? hostMeta.worldPos.y : 0) + inst.z * s;
                const holder = new THREE.Group();
                holder.position.set(ax, ay, az);
                // 未显式指定 entity_face_object 时，源码按随机绕 Y 轴旋转
                holder.rotation.y = amb.hasFaceTarget
                    ? -(inst.angleDeg * Math.PI) / 180
                    : yawRand() * Math.PI * 2;

                const loaded = asset ? this.buildAssetGroup(asset, epoch) : null;
                let hitRadius = 3.5;
                if (loaded) {
                    if (i === 0) realMeshCount++;
                    loaded.scale.multiplyScalar(effectiveScale * MODEL_TO_SCRIPT_SCALE);
                    const coreR = this.computeCoreBoundingRadius(loaded, false);
                    if (coreR > 0.001 && Number.isFinite(coreR)) {
                        if (this.readableScale && !isStorm && !isScaledToHost) {
                            const clamped = Math.max(2, Math.min(26, coreR));
                            if (coreR > 26 || coreR < 1) {
                                loaded.scale.multiplyScalar(clamped / coreR);
                            }
                            hitRadius = clamped;
                        } else {
                            // 宇宙风暴及跟随宿主天体尺寸的特效不强行钳制，避免与星系/行星比例脱节
                            hitRadius = isStorm && this.readableScale
                                ? Math.min(coreR, 65)
                                : Math.max(0.5, coreR);
                        }
                    } else if (asset && (asset.particleEvents?.length ?? 0) > 0) {
                        const estR = this.estimateParticleRadius(asset) * effectiveScale;
                        hitRadius = isStorm && this.readableScale ? Math.min(estR, 65) : estR;
                    }
                    holder.add(loaded);
                } else {
                    const phSize = Math.max(0.6, Math.min(this.readableScale ? 8 : 30, 2.8 * effectiveScale * (this.readableScale ? 1 : MODEL_TO_SCRIPT_SCALE)));
                    const ph = new THREE.Mesh(
                        new THREE.BoxGeometry(phSize, phSize, phSize),
                        new THREE.MeshStandardMaterial({ color: 0x80cbc4, roughness: 0.65, metalness: 0.25 }),
                    );
                    holder.add(ph);
                }
                this.ambientGroup.add(holder);
                if (i === 0) {
                    this.registerPickable(holder, { kind: 'ambient', line: amb.line }, holder.position, hitRadius);
                    this.addLabel(
                        `◇ ${this.opts.getLabel({ kind: 'ambient', key: amb.type })}${amb.instances.length > 1 ? ` ×${amb.instances.length}` : ''}`,
                        new THREE.Vector3(ax, ay + hitRadius + 2, az),
                        'ambient',
                    );
                }
            }
        }

        // 6. 星基（starbases）与初始舰队（fleets）可视化标记
        const centerClearanceY = Math.max(centerHostRadius, centerMegaTopY);
        for (const sb of sys.starbases ?? []) {
            const sx = sb.resolvedX * s;
            const sz = sb.resolvedY * s;
            // 若星基位于中心天体或中心轨道巨构上方，动态抬高避免穿模重叠
            const nearCenter = Math.hypot(sx, sz) < centerHostRadius + 4;
            const sbY = nearCenter && centerClearanceY > 0 ? Math.max(6, centerClearanceY + 5.5) : 6;
            const holder = new THREE.Group();
            holder.position.set(sx, sbY, sz);
            const core = new THREE.Mesh(
                new THREE.OctahedronGeometry(3.2, 0),
                new THREE.MeshStandardMaterial({ color: 0x4dd0e1, emissive: 0x004d5c, roughness: 0.35, metalness: 0.65 }),
            );
            holder.add(core);
            this.tacticalGroup.add(holder);
            this.addLabel(`★ ${sb.name || sb.size || 'Starbase'}`, new THREE.Vector3(sx, sbY + 4.8, sz), 'megastructure');
        }
        for (const fl of sys.fleets ?? []) {
            const fx = fl.resolvedX * s;
            const fz = fl.resolvedY * s;
            const holder = new THREE.Group();
            holder.position.set(fx, 4, fz);
            const cone = new THREE.Mesh(
                new THREE.ConeGeometry(2.2, 5.2, 3),
                new THREE.MeshStandardMaterial({ color: 0xff8a65, emissive: 0x4e2010, roughness: 0.45, metalness: 0.55 }),
            );
            cone.rotation.x = Math.PI / 2;
            holder.add(cone);
            this.tacticalGroup.add(holder);
            this.addLabel(`▲ ${fl.name || fl.shipDesigns[0] || 'Fleet'}${fl.shipCount > 1 ? ` (${fl.shipCount})` : ''}`, new THREE.Vector3(fx, 8.5, fz), 'ambient');
        }

        this.orbitGroup.visible = this.showOrbits;
        this.megaGroup.visible = this.showMegastructures;
        this.ambientGroup.visible = this.showAmbients;
        this.boundaryGroup.visible = this.showBoundaries;
        this.refreshSelectionRing();

        if (fitCamera) this.fit(false);
        this.opts.onStatus(realMeshCount > 0 ? `3D (${realMeshCount} mesh)` : '3D');
        this.needsRender = true;
    }

    private pick(e: PointerEvent | MouseEvent): Solar3DSelection {
        if (!this.renderer) return null;
        const rect = this.renderer.domElement.getBoundingClientRect();
        this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        this.raycaster.setFromCamera(this.pointer, this.camera);
        const hits = this.raycaster.intersectObjects([this.bodyGroup, this.megaGroup, this.ambientGroup], true);
        for (const hit of hits) {
            const sel = hit.object.userData?.solarSelection as NonNullable<Solar3DSelection> | undefined;
            if (sel) return sel;
        }
        return null;
    }

    private handlePointerDown(e: PointerEvent): void {
        if (e.button !== 0) return;
        this.pointerDownPos = { x: e.clientX, y: e.clientY };
    }

    private handlePointerUp(e: PointerEvent): void {
        if (e.button !== 0 || !this.pointerDownPos) return;
        const dist = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
        this.pointerDownPos = null;
        if (dist > 5) return;
        const sel = this.pick(e);
        this.setSelection(sel);
        this.opts.onSelect(sel);
    }

    private handleDoubleClick(e: MouseEvent): void {
        const sel = this.pick(e);
        if (sel) this.opts.onDoubleClick(sel);
    }
}
