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
    createPlaceholderMaterial,
    decodeModelBase64,
    disposeEntityMaterial,
    resolveSubmeshTextures,
    upgradeSubmeshMaterial,
    type ResolvedMeshSetting,
} from './entityModelRuntime';
import { advanceShaderTime, hasAnimatables } from './shaderAnimation';
import { parsePdxMesh, type ParsedMeshFile } from './pdxMeshParser';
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
    line: number;
    endLine: number;
    resolvedX: number;
    resolvedY: number;
    resolvedZ: number;
    resolvedAngleDeg: number;
    instances: Array<{ x: number; y: number; z: number; angleDeg: number }>;
    positionSource: string;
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
    private selectionRing: THREE.Mesh;

    private textureCache = new EntityTextureCache();
    private parsedMeshCache = new Map<string, ParsedMeshFile | null>();
    private presets: EnvironmentPreset[] = [];
    private activePresetOverride: string | null = null;
    private lutEnabled = true;

    private currentSystem: Solar3DSystem | null = null;
    private currentObjectDefs: SolarSystemObjectDefsPayload | null = null;
    private currentAssets: Record<string, SolarEntityAssetPayload> = {};
    private currentSelection: Solar3DSelection = null;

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

        this.rootGroup.add(this.boundaryGroup, this.orbitGroup, this.beltGroup, this.bodyGroup, this.megaGroup, this.ambientGroup);
        this.scene.add(this.rootGroup);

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
                hideDefaults: () => { this.defaultLights.visible = false; },
                restoreDefaults: () => {
                    this.defaultLights.visible = true;
                    this.scene.background = new THREE.Color(0x05080f);
                },
                onLog: () => {},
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
    }): void {
        const rebuildNeeded = flags.readableScale !== undefined && flags.readableScale !== this.readableScale;
        if (flags.showLabels !== undefined) this.showLabels = flags.showLabels;
        if (flags.showOrbits !== undefined) this.showOrbits = flags.showOrbits;
        if (flags.showMegastructures !== undefined) this.showMegastructures = flags.showMegastructures;
        if (flags.showAmbients !== undefined) this.showAmbients = flags.showAmbients;
        if (flags.showBoundaries !== undefined) this.showBoundaries = flags.showBoundaries;
        if (flags.readableScale !== undefined) this.readableScale = flags.readableScale;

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
    ): void {
        this.currentSystem = system;
        this.currentObjectDefs = objectDefs;
        this.currentAssets = assets;
        this.rebuildScene(fitCamera);
        void this.applySystemEnvironment();
    }

    updateAssets(assets: Record<string, SolarEntityAssetPayload>): void {
        this.currentAssets = assets;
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
            if (this.controls?.enableDamping) {
                if (this.controls.update()) this.needsRender = true;
            }
            if (this.needsRender && this.renderer) {
                this.needsRender = false;
                if (!this.envController?.renderFrame(dt)) {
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
        this.clearGroup(this.boundaryGroup);
        this.clearGroup(this.orbitGroup);
        this.clearGroup(this.beltGroup);
        this.clearGroup(this.bodyGroup);
        this.clearGroup(this.megaGroup);
        this.clearGroup(this.ambientGroup);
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

    private buildAssetGroup(
        asset: SolarEntityAssetPayload | SolarEntityAttachData,
        epoch: number,
        planetMeta?: SolarEntityAssetPayload['planetClass'],
    ): THREE.Group | null {
        const parsed = this.getParsedMesh(asset);
        if (!parsed || !parsed.shapes?.length) return null;

        const group = new THREE.Group();
        const totalScale = (asset.scale ?? 1) * (asset.meshScale ?? 1);
        group.scale.setScalar(Number.isFinite(totalScale) && totalScale > 0 ? totalScale : 1);

        const settings: ResolvedMeshSetting[] = asset.resolvedMeshSettings ?? [];
        const textureMap = asset.textureMap ?? {};
        const starPreset = () => {
            if (!this.currentSystem || !this.currentObjectDefs) return null;
            const worldId = this.activePresetOverride ?? this.currentObjectDefs.starClassWorlds[this.currentSystem.starClass];
            return this.presets.find(p => p.id === worldId) ?? null;
        };

        let globalSubmeshIdx = 0;
        for (const shape of parsed.shapes) {
            for (let meshIdx = 0; meshIdx < shape.meshes.length; meshIdx++) {
                const sub = shape.meshes[meshIdx]!;
                const geo = buildGeometry(sub, 1.0);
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
                const placeholder = createPlaceholderMaterial(textures, false);
                const mesh = new THREE.Mesh(geo, placeholder);
                group.add(mesh);
                void upgradeSubmeshMaterial(mesh, textures, {
                    textureCache: this.textureCache,
                    hideSingleTexture: false,
                    getEnvMapIntensity: () => 1.0,
                    isCurrent: () => !this.disposed && epoch === this.meshEpoch,
                    onError: () => {},
                    starPreset,
                    atmosphere: () => planetMeta ? {
                        color: planetMeta.atmosphereColor,
                        intensity: planetMeta.atmosphereIntensity,
                    } : null,
                }).then(() => {
                    if (!this.disposed && epoch === this.meshEpoch) this.needsRender = true;
                });
            }
        }

        // 挂载子实体（最多按 Host 序列化深度）
        for (const child of asset.attachData ?? []) {
            const childGroup = this.buildAssetGroup(child, epoch);
            if (!childGroup) continue;
            const scriptLoc = asset.locators?.find(l => l.name.toLowerCase() === child.locatorName.toLowerCase());
            if (scriptLoc) {
                applyScriptLocatorTransform(childGroup, scriptLoc, true);
            } else {
                const meshLoc = parsed.locators.find(l => l.name.toLowerCase() === child.locatorName.toLowerCase());
                if (meshLoc) applyLocatorTransform(childGroup, meshLoc, true);
            }
            group.add(childGroup);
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

        // 1. 边界圈（inner_radius / outer_radius / 500 上限 / 600 警告线）
        this.boundaryGroup.add(makeCircleLine(sys.innerRadius * s, 0x4fc3f7, 0.35, true));
        this.boundaryGroup.add(makeCircleLine(sys.outerRadius * s, 0xffb74d, 0.28, true));
        this.boundaryGroup.add(makeCircleLine(MAX_ORBIT_LIMIT * s, 0xef5350, 0.45, true));
        this.boundaryGroup.add(makeCircleLine(sys.warningRadius * s, 0xb71c1c, 0.3, true));
        this.boundaryGroup.visible = this.showBoundaries;

        // 2. 小行星带（InstancedMesh）
        for (let bi = 0; bi < sys.asteroidBelts.length; bi++) {
            const belt = sys.asteroidBelts[bi]!;
            const r = belt.radius * s;
            if (r <= 0) continue;
            const icy = belt.beltType.includes('icy');
            this.orbitGroup.add(makeCircleLine(r, icy ? 0x8cb4dc : 0xa08c64, 0.22, true));
            const rand = mulberry32(Math.round(belt.radius) * 7919 + bi * 104729 + 1);
            const count = Math.max(120, Math.min(480, Math.round(belt.radius * 1.8)));
            const geo = new THREE.DodecahedronGeometry(0.65, 0);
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

        // 3. 天体树（恒星、行星、卫星、伴星、环世界）
        const placeBodies = (bodies: Solar3DCelestialBody[], parentX: number, parentZ: number) => {
            for (const body of bodies) {
                if (body.ringSegmentHidden) continue;
                if (body.ringGroup) {
                    const ringR = body.ringGroup.orbitRadius * s;
                    this.orbitGroup.add(makeCircleLine(ringR, 0x7a8ca8, 0.25));
                    const bandW = Math.max(3, ringR * 0.08);
                    for (const seg of body.ringGroup.segments) {
                        // 环世界段使用 4.6 极坐标方向（+π 偏移匹配 -cos/-sin）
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
                const radius = Math.max(1.2, body.resolvedSize * BODY_RADIUS_BASE * (body.bodyType === 'star' ? 1.15 : 0.72));
                const colorHex = this.opts.getColor(body.planetClass, body.bodyType, sys.starClass);

                const pcInfo = this.currentObjectDefs?.planetClassEntities[body.planetClass];
                const entityName = body.entity || pcInfo?.entity;
                const asset = entityName ? this.currentAssets[entityName] : undefined;
                const loadedGroup = asset ? this.buildAssetGroup(asset, epoch, asset.planetClass ?? (pcInfo ? { key: body.planetClass, ...pcInfo } : undefined)) : null;

                const holder = new THREE.Group();
                holder.position.set(wx, 0, wz);
                if (loadedGroup) {
                    realMeshCount++;
                    // 归一化模型包围盒至星系可视比例
                    const box = new THREE.Box3().setFromObject(loadedGroup);
                    const sphere = box.getBoundingSphere(new THREE.Sphere());
                    if (sphere.radius > 0.001 && Number.isFinite(sphere.radius)) {
                        loadedGroup.scale.multiplyScalar(radius / sphere.radius);
                    }
                    holder.add(loadedGroup);
                } else {
                    const isStar = body.bodyType === 'star' || body.planetClass.includes('_star') || body.planetClass === 'star';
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
                if (body.hasRing) {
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

                this.bodyGroup.add(holder);
                this.registerPickable(holder, { kind: 'body', line: body.line }, holder.position, radius);
                this.addLabel(
                    this.opts.getLabel({ kind: 'body', name: body.name, key: body.planetClass || body.bodyType }),
                    new THREE.Vector3(wx, radius + 1.5, wz),
                    'body',
                );

                // count > 1 其余实例
                if (body.extraInstances) {
                    for (const extra of body.extraInstances) {
                        const eOff = orbitalOffsetXZ(extra.orbitRadius * s, extra.orbitAngle);
                        const gGeo = new THREE.SphereGeometry(radius * 0.72, 14, 10);
                        const gMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(colorHex), transparent: true, opacity: 0.42 });
                        const ghost = new THREE.Mesh(gGeo, gMat);
                        ghost.position.set(parentX + eOff.x, 0, parentZ + eOff.z);
                        this.bodyGroup.add(ghost);
                    }
                }

                placeBodies(body.moons, wx, wz);
                placeBodies(body.subPlanets, wx, wz);
            }
        };
        placeBodies(sys.bodies, 0, 0);

        // 4. 巨型结构（megastructures）
        for (const mega of sys.megastructures) {
            const def = this.currentObjectDefs?.megastructures[mega.type];
            const entName = def?.entity || def?.constructionEntity;
            const asset = entName ? this.currentAssets[entName] : undefined;
            const off = def?.entityOffset ?? [0, 0, 0];
            const mx = mega.resolvedX * s + off[0];
            const mz = mega.resolvedY * s + off[1];
            const my = off[2];

            const holder = new THREE.Group();
            holder.position.set(mx, my, mz);
            holder.rotation.y = -(mega.resolvedAngleDeg * Math.PI) / 180;

            const loaded = asset ? this.buildAssetGroup(asset, epoch) : null;
            let hitRadius = 8;
            if (loaded) {
                realMeshCount++;
                const megaScale = def?.scale ?? 1;
                loaded.scale.multiplyScalar(megaScale > 0 ? megaScale : 1);
                const box = new THREE.Box3().setFromObject(loaded);
                const sphere = box.getBoundingSphere(new THREE.Sphere());
                if (sphere.radius > 0.001 && Number.isFinite(sphere.radius)) {
                    // 防止极大或极小巨构模型淹没星系视野
                    const clamped = Math.max(4, Math.min(48, sphere.radius));
                    if (sphere.radius > 48 || sphere.radius < 2) {
                        loaded.scale.multiplyScalar(clamped / sphere.radius);
                    }
                    hitRadius = clamped;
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
            this.registerPickable(holder, { kind: 'megastructure', line: mega.line }, holder.position, hitRadius);
            this.addLabel(
                `◆ ${this.opts.getLabel({ kind: 'megastructure', name: mega.name, key: mega.type })}`,
                new THREE.Vector3(mx, my + hitRadius + 2.5, mz),
                'megastructure',
            );
        }

        // 5. 环境物体（ambient_objects）
        for (const amb of sys.ambientObjects) {
            const def = this.currentObjectDefs?.ambientObjects[amb.type];
            const asset = def?.entity ? this.currentAssets[def.entity] : undefined;
            const scaleVal = amb.scale ?? def?.scale ?? 1;
            const effectiveScale = Number.isFinite(scaleVal) && scaleVal > 0 ? scaleVal : 1;

            for (let i = 0; i < amb.instances.length; i++) {
                const inst = amb.instances[i]!;
                const ax = inst.x * s;
                const az = inst.y * s;
                const ay = inst.z;
                const holder = new THREE.Group();
                holder.position.set(ax, ay, az);
                holder.rotation.y = -(inst.angleDeg * Math.PI) / 180;

                const loaded = asset ? this.buildAssetGroup(asset, epoch) : null;
                let hitRadius = 3.5;
                if (loaded) {
                    if (i === 0) realMeshCount++;
                    loaded.scale.multiplyScalar(effectiveScale);
                    const box = new THREE.Box3().setFromObject(loaded);
                    const sphere = box.getBoundingSphere(new THREE.Sphere());
                    if (sphere.radius > 0.001 && Number.isFinite(sphere.radius)) {
                        const clamped = Math.max(2, Math.min(26, sphere.radius));
                        if (sphere.radius > 26 || sphere.radius < 1) {
                            loaded.scale.multiplyScalar(clamped / sphere.radius);
                        }
                        hitRadius = clamped;
                    }
                    holder.add(loaded);
                } else {
                    const ph = new THREE.Mesh(
                        new THREE.BoxGeometry(2.8 * Math.min(3, effectiveScale), 2.8 * Math.min(3, effectiveScale), 2.8 * Math.min(3, effectiveScale)),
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
