import * as THREE from 'three';
import type { ParsedBone, ParsedLocator, ParsedSubMesh } from './pdxMeshParser';
import { pdxScriptEuler } from './pdxLocatorRotation';
import { decompressBC1, decompressBC3, rgb565 } from './bcDecode';
import { pdxHelperFunctions, pdxNormalFragmentMaps, pdxRoughnessFragment, pdxMetalnessFragment, pdxEmissiveFragment } from './pdxShaders';
import { installExtraDimensionalMaterial } from './pdxShaderInjections/extraDimensional';
import { installExtraDimensionalUpdatedMaterial } from './pdxShaderInjections/extraDimensionalUpdated';
import { installBlackHoleMaterial, updateBlackHoleCamera } from './pdxShaderInjections/blackHole';
import { installBlackHoleBillboardMaterial, updateBlackHoleBillboardCamera } from './pdxShaderInjections/blackHoleBillboard';
import { installAstralRiftMaterial } from './pdxShaderInjections/astralRift';
import { installReanimatedLeviathanMaterial } from './pdxShaderInjections/reanimatedLeviathan';
import { installPlanetRingsMaterial } from './pdxShaderInjections/planetRings';
import { installStarMaterial } from './pdxShaderInjections/star';
import { installGravitySnareMaterial } from './pdxShaderInjections/gravitySnare';
import { installShipMaterial, type ShipFxFlags } from './pdxShaderInjections/shipEffects';
import { installPlanetMaterial, installWpoOrErosionMaterial, type PlanetShaderVariant } from './pdxShaderInjections/planetEffects';
import { unregisterAnimatables, type ShaderAnimatable } from './shaderAnimation';

interface StarSurfacePreset {
    lavaBrightColor?: [number, number, number] | null;
    lavaHotStoneColor?: [number, number, number] | null;
    lavaColdStoneColor?: [number, number, number] | null;
    lavaBrightIntensity?: number | null;
    lavaHotStoneIntensity?: number | null;
    lavaColdStoneIntensity?: number | null;
    lavaNoiseUri?: string | null;
    lavaDiffuseUri?: string | null;
    stoneDiffuseUri?: string | null;
    lightHdrRange?: number | null;
}

// A MeshBasicMaterial only defines vMapUv/the map sampler when it has a map. The star fragment
// always samples map; use one shared white texel when the entity has no diffuse texture so the
// shader still compiles and the lava colours drive the surface.
const STAR_WHITE_MAP = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
STAR_WHITE_MAP.needsUpdate = true;

export interface ResolvedMeshSetting {
    name: string;
    index?: number;
    diffuse?: string;   // webview URI
    normal?: string;
    specular?: string;
    shader?: string;
}

interface EntityGameData {
    bloomFactor?: number;
    uvAnimationSpeed?: number;
    uvAnimationDirection?: [number, number];
    dissolveOnDeath?: number;
}

interface EntityMaterialData {
    resolvedMeshSettings?: readonly ResolvedMeshSetting[];
    textureMap?: Readonly<Record<string, string>>;
    gameData?: EntityGameData | null;
}

interface MaterialUpgradeOptions {
    textureCache: EntityTextureCache;
    hideSingleTexture?: boolean;
    getEnvMapIntensity(): number;
    isCurrent(): boolean;
    onError(error: unknown): void;
    customizeShader?(shader: THREE.WebGLProgramParametersWithUniforms, hasSpecularMap: boolean): void;
    /** The current world's lava colours and textures for `PdxMeshStar`. */
    starPreset?(): StarSurfacePreset | null;
    /** The entity's planet-class atmosphere colour/intensity/width. */
    atmosphere?(): { color?: [number, number, number]; intensity?: number; width?: number } | null;
    /** 可选帝国旗色（用于舰船自发光重染与迷彩颜色） */
    primaryColor?(): THREE.Color | null;
    /** 可选恒星入射方向（世界空间归一化向量，驱动行星昼夜面大气/城市灯光） */
    sunDirection?(): THREE.Vector3 | null;
}

interface ScriptLocatorTransform {
    position?: [number, number, number];
    rotation?: [number, number, number];
    scale?: number;
}

export function applyScriptLocatorTransform(
    object: THREE.Object3D,
    locator: ScriptLocatorTransform,
    includeScale = false,
): void {
    if (locator.position) object.position.set(...locator.position);
    if (locator.rotation) object.setRotationFromEuler(pdxScriptEuler(...locator.rotation));
    if (includeScale && locator.scale !== undefined) object.scale.setScalar(locator.scale);
}

export function decodeModelBase64(data: string): ArrayBuffer {
    const binary = atob(data);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes.buffer;
}

/**
 * Apply PDX locator transform to a Three.js object.
 * Handles `tx` (full transform matrix) and `p`/`q` (position + quaternion).
 * PDX locator tx is 16 floats (4x4 column-major), bone tx is 12 floats (3x4 column-major).
 */
export function applyLocatorTransform(obj: THREE.Object3D, loc: ParsedLocator, includeScale = false): void {
    if (loc.transform) {
        const tx = loc.transform;
        const m = new THREE.Matrix4();

        if (tx.length >= 16) {
            // 4x4 column-major (locator format): stride=4
            // Column 0: [0,1,2,3], Column 1: [4,5,6,7], Column 2: [8,9,10,11], Column 3: [12,13,14,15]
            // Three.js Matrix4.set() takes row-major arguments
            m.set(
                tx[0]!, tx[4]!, tx[8]!,  tx[12]!,  // row 0
                tx[1]!, tx[5]!, tx[9]!,  tx[13]!,  // row 1
                tx[2]!, tx[6]!, tx[10]!, tx[14]!,  // row 2
                tx[3]!, tx[7]!, tx[11]!, tx[15]!,  // row 3
            );
        } else if (tx.length >= 12) {
            // 3x4 column-major (bone format): stride=3
            // Column 0: [0,1,2], Column 1: [3,4,5], Column 2: [6,7,8], Column 3: [9,10,11]
            m.set(
                tx[0]!, tx[3]!, tx[6]!, tx[9]!,   // row 0
                tx[1]!, tx[4]!, tx[7]!, tx[10]!,   // row 1
                tx[2]!, tx[5]!, tx[8]!, tx[11]!,   // row 2
                0,      0,      0,      1,          // row 3
            );
        } else {
            // Fallback to p/q
            obj.position.set(loc.position[0], loc.position[1], loc.position[2]);
            const q = new THREE.Quaternion(loc.rotation[0], loc.rotation[1], loc.rotation[2], loc.rotation[3]);
            obj.setRotationFromQuaternion(q);
            return;
        }

        // Decompose into position, quaternion, scale
        const pos = new THREE.Vector3();
        const quat = new THREE.Quaternion();
        const scl = new THREE.Vector3();
        m.decompose(pos, quat, scl);

        obj.position.copy(pos);
        obj.quaternion.copy(quat);
        if (includeScale) obj.scale.copy(scl);
    } else {
        obj.position.set(loc.position[0], loc.position[1], loc.position[2]);
        const q = new THREE.Quaternion(loc.rotation[0], loc.rotation[1], loc.rotation[2], loc.rotation[3]);
        obj.setRotationFromQuaternion(q);
    }
}

interface SkeletonBuildResult {
    root: THREE.Bone;
    orderedBones: THREE.Bone[];
    /**
     * The uniform scale the rig was authored at (`1/30` for `TTZJ_YHTT_war_ship.mesh`, `1` for a
     * vanilla mesh). Only meaningful when `normalizeBindScale` is set; the caller bakes it into the
     * skinned geometry instead of leaving it on the bones.
     */
    bindScale: number;
}

const UNIFORM_BIND_SCALE_TOLERANCE = 1e-4;

/**
 * Uniform scale of a matrix's basis. Non-uniform, sheared, or degenerate bases answer 1 so callers
 * keep the authored transform instead of applying a geometric mean that the engine never used.
 */
function uniformMultiplierFromMatrix(matrix: THREE.Matrix4): number {
    const scale = new THREE.Vector3();
    scale.setFromMatrixScale(matrix);
    if (![scale.x, scale.y, scale.z].every(axis => Number.isFinite(axis) && axis > 1e-6)) return 1;

    const minScale = Math.min(scale.x, scale.y, scale.z);
    const maxScale = Math.max(scale.x, scale.y, scale.z);
    if (maxScale - minScale > maxScale * UNIFORM_BIND_SCALE_TOLERANCE) return 1;

    const basisX = new THREE.Vector3().setFromMatrixColumn(matrix, 0).normalize();
    const basisY = new THREE.Vector3().setFromMatrixColumn(matrix, 1).normalize();
    const basisZ = new THREE.Vector3().setFromMatrixColumn(matrix, 2).normalize();
    if (Math.abs(basisX.dot(basisY)) > UNIFORM_BIND_SCALE_TOLERANCE
        || Math.abs(basisX.dot(basisZ)) > UNIFORM_BIND_SCALE_TOLERANCE
        || Math.abs(basisY.dot(basisZ)) > UNIFORM_BIND_SCALE_TOLERANCE) return 1;

    // Per-axis cube roots avoid overflowing or underflowing the three-factor product.
    return Math.cbrt(scale.x) * Math.cbrt(scale.y) * Math.cbrt(scale.z);
}

/**
 * Build a THREE.Bone hierarchy from PDX parsed bone data.
 *
 * Inverting `inverseBindMatrix` gives the rig's bind pose. Some Maya exports put a uniform scale
 * on that pose (`TTZJ_YHTT_war_ship.mesh` is authored at `1/30`), which the engine does not keep on
 * the pose: its vertex shader draws `vertex x inverseBind`, and an idle-animation capture reconstructs
 * the joint as `skin x tx^-1` with unit scale. three cancels the pose scale against its own computed
 * inverse while skinning, so a mesh built at raw vertex size draws thirty times larger than the game.
 *
 * `normalizeBindScale` moves that authored scale from the bones to the result: bones are divided by
 * it (rotations and hierarchy unchanged) and the caller scales skinned geometry by `1 / bindScale`.
 * The default is off so callers that only mount rigid meshes keep their previous coordinates.
 */
export function buildSkeletonFromParsedBones(
    parsedBones: ParsedBone[],
    positionScale = 1.0,
    normalizeBindScale = false,
): SkeletonBuildResult | null {
    if (parsedBones.length === 0) return null;

    const bones: THREE.Bone[] = [];
    for (const pb of parsedBones) {
        const bone = new THREE.Bone();
        bone.name = pb.name;
        bones.push(bone);
    }

    for (let i = 0; i < parsedBones.length; i++) {
        const pb = parsedBones[i]!;
        if (pb.parentIndex >= 0 && pb.parentIndex < bones.length) {
            const bone = bones[i]!;
            const parent = bones[pb.parentIndex]!;
            let ancestor: THREE.Object3D | null = parent;
            while (ancestor && ancestor !== bone) ancestor = ancestor.parent;
            if (ancestor !== bone) parent.add(bone);
        }
    }

    function pdxToMatrix4(m: Float32Array): THREE.Matrix4 {
        const mat = new THREE.Matrix4();
        mat.elements[0]  = m[0]!; mat.elements[1]  = m[1]!; mat.elements[2]  = m[2]!; mat.elements[3]  = 0;
        mat.elements[4]  = m[3]!; mat.elements[5]  = m[4]!; mat.elements[6]  = m[5]!; mat.elements[7]  = 0;
        mat.elements[8]  = m[6]!; mat.elements[9]  = m[7]!; mat.elements[10] = m[8]!; mat.elements[11] = 0;
        mat.elements[12] = m[9]!; mat.elements[13] = m[10]!; mat.elements[14] = m[11]!; mat.elements[15] = 1;
        return mat;
    }

    const worldMatrices: THREE.Matrix4[] = [];
    for (let i = 0; i < parsedBones.length; i++) {
        const pb = parsedBones[i]!;
        const m = pb.inverseBindMatrix;
        if (!m || m.length < 12) { worldMatrices.push(new THREE.Matrix4()); continue; }
        const invBind = pdxToMatrix4(m);
        if (Math.abs(invBind.determinant()) < 1e-10) { worldMatrices.push(new THREE.Matrix4()); continue; }
        worldMatrices.push(invBind.clone().invert());
    }

    const rootIdx = parsedBones.findIndex(b => b.parentIndex < 0);
    const authoredScale = rootIdx >= 0 ? uniformMultiplierFromMatrix(worldMatrices[rootIdx]!) : 1;
    const bindScale = normalizeBindScale && Number.isFinite(authoredScale) && authoredScale > 1e-6
        ? authoredScale
        : 1;

    // Dividing translation and basis by the same number keeps the hierarchy's proportions and its
    // rotations exactly as authored, while the pose itself becomes scale-free.
    const poseMatrices = bindScale === 1 ? worldMatrices : worldMatrices.map(world => {
        const pos = new THREE.Vector3(); const rot = new THREE.Quaternion(); const scl = new THREE.Vector3();
        world.decompose(pos, rot, scl);
        pos.divideScalar(bindScale);
        scl.divideScalar(bindScale);
        return new THREE.Matrix4().compose(pos, rot, scl);
    });

    for (let i = 0; i < parsedBones.length; i++) {
        const pb = parsedBones[i]!;
        const worldMat = poseMatrices[i]!;
        let localMat: THREE.Matrix4;
        if (pb.parentIndex >= 0 && pb.parentIndex < parsedBones.length) {
            localMat = poseMatrices[pb.parentIndex]!.clone().invert().multiply(worldMat);
        } else {
            localMat = worldMat;
        }
        const pos = new THREE.Vector3(); const rot = new THREE.Quaternion(); const scl = new THREE.Vector3();
        localMat.decompose(pos, rot, scl);
        if (positionScale !== 1.0) pos.multiplyScalar(positionScale);
        bones[i]!.position.copy(pos);
        bones[i]!.quaternion.copy(rot);
        if (scl.x > 0.001 && scl.y > 0.001 && scl.z > 0.001) bones[i]!.scale.copy(scl);
    }

    const root = rootIdx >= 0 ? bones[rootIdx]! : bones[0]!;
    root.updateWorldMatrix(false, true);

    return { root, orderedBones: bones, bindScale };
}

/**
 * DDS header parsing for webview-side texture loading.
 * Decompresses BC1 (DXT1) and BC3 (DXT5) in software to RGBA DataTexture
 * so that channel remapping (PDX RRxG normals, specular) always works.
 */
function loadDDSTexture(buffer: ArrayBuffer): THREE.DataTexture | THREE.CompressedTexture | null {
    if (buffer.byteLength < 128) return null;
    const view = new DataView(buffer);
    const magic = view.getUint32(0, true);
    if (magic !== 0x20534444) return null; // 'DDS '

    const height = view.getUint32(12, true);
    const width = view.getUint32(16, true);
    if (width < 1 || height < 1 || width * height > 64 * 1024 * 1024) return null;
    const pfFlags = view.getUint32(80, true);
    const fourCC = view.getUint32(84, true);

    // Check for FourCC formats
    if (pfFlags & 0x4) { // DDPF_FOURCC
        const dataOffset = 128;

        switch (fourCC) {
            case 0x31545844: { // 'DXT1' = BC1
                const blockSize = 8;
                const dataLength = Math.max(1, Math.floor((width + 3) / 4)) *
                    Math.max(1, Math.floor((height + 3) / 4)) * blockSize;
                const compData = new Uint8Array(buffer, dataOffset, dataLength);
                const rgba = decompressBC1(compData, width, height);
                return configureDataTexture(new THREE.DataTexture(rgba, width, height, THREE.RGBAFormat));
            }
            case 0x35545844: { // 'DXT5' = BC3
                const blockSize = 16;
                const dataLength = Math.max(1, Math.floor((width + 3) / 4)) *
                    Math.max(1, Math.floor((height + 3) / 4)) * blockSize;
                const compData = new Uint8Array(buffer, dataOffset, dataLength);
                const rgba = decompressBC3(compData, width, height);
                return configureDataTexture(new THREE.DataTexture(rgba, width, height, THREE.RGBAFormat));
            }
            case 0x33545844: { // 'DXT3' = BC2 — rare, keep as CompressedTexture
                const blockSize = 16;
                const dataLength = Math.max(1, Math.floor((width + 3) / 4)) *
                    Math.max(1, Math.floor((height + 3) / 4)) * blockSize;
                const data = new Uint8Array(buffer, dataOffset, dataLength);
                const tex = new THREE.CompressedTexture(
                    [{ data, width, height }] as unknown as ImageData[],
                    width, height,
                    THREE.RGBA_S3TC_DXT3_Format,
                );
                tex.needsUpdate = true;
                return tex;
            }
            default:
                return decodeDDSToRGBA(buffer, width, height);
        }
    }

    // Uncompressed RGBA
    return decodeDDSToRGBA(buffer, width, height);
}

/** Configure a DataTexture with proper filtering/wrapping for 3D rendering */
function configureDataTexture(tex: THREE.DataTexture): THREE.DataTexture {
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearFilter;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.needsUpdate = true;
    return tex;
}

function decodeDDSToRGBA(buffer: ArrayBuffer, width: number, height: number): THREE.DataTexture {
    const view = new DataView(buffer);
    const pfFlags = view.getUint32(80, true);
    const fourCC = view.getUint32(84, true);
    const rgbBitCount = view.getUint32(88, true);
    const rMask = view.getUint32(92, true);
    const aMask = view.getUint32(104, true);

    // DX10 extended header adds 20 bytes
    const dataOffset = (pfFlags & 0x4) && fourCC === 0x30315844 ? 148 : 128;
    const pixelCount = width * height;
    const bpp = rgbBitCount || 32;
    const bytesPerPixel = bpp / 8;
    const srcData = new Uint8Array(buffer, dataOffset, pixelCount * bytesPerPixel);
    const rgbaData = new Uint8Array(pixelCount * 4);

    if (bpp === 32) {
        // 32-bit: determine channel order from masks
        const isBGRA = (rMask === 0x00FF0000 || rMask === 0);
        for (let i = 0; i < pixelCount; i++) {
            const si = i * 4;
            if (isBGRA) {
                rgbaData[si] = srcData[si + 2]!;       // R ← B
                rgbaData[si + 1] = srcData[si + 1]!;   // G
                rgbaData[si + 2] = srcData[si]!;        // B ← R
            } else {
                rgbaData[si] = srcData[si]!;            // R
                rgbaData[si + 1] = srcData[si + 1]!;    // G
                rgbaData[si + 2] = srcData[si + 2]!;    // B
            }
            rgbaData[si + 3] = aMask ? srcData[si + 3]! : 255;
        }
    } else if (bpp === 24) {
        // 24-bit BGR (no alpha)
        for (let i = 0; i < pixelCount; i++) {
            const si = i * 3;
            rgbaData[i * 4] = srcData[si + 2]!;       // R ← B
            rgbaData[i * 4 + 1] = srcData[si + 1]!;   // G
            rgbaData[i * 4 + 2] = srcData[si]!;        // B ← R
            rgbaData[i * 4 + 3] = 255;                 // A = opaque
        }
    } else if (bpp === 16) {
        // 16-bit: likely RGB565
        for (let i = 0; i < pixelCount; i++) {
            const val = srcData[i * 2]! | (srcData[i * 2 + 1]! << 8);
            const c = rgb565(val);
            rgbaData[i * 4] = c[0];
            rgbaData[i * 4 + 1] = c[1];
            rgbaData[i * 4 + 2] = c[2];
            rgbaData[i * 4 + 3] = 255;
        }
    } else {
        // Fallback: fill grey
        console.warn(`[DDS] Unsupported uncompressed bpp: ${bpp}`);
        rgbaData.fill(128);
    }

    return configureDataTexture(new THREE.DataTexture(rgbaData, width, height, THREE.RGBAFormat));
}

/** Owns the base textures; materials own their borrowed clones. */
export class EntityTextureCache {
    private readonly entries = new Map<string, Promise<THREE.Texture | null>>();
    private readonly lifetime = new AbortController();

    async load(uri: string): Promise<THREE.Texture | null> {
        if (!uri || this.lifetime.signal.aborted) return null;
        const promise = this.entries.get(uri) ?? fetchTextureRaw(uri, this.lifetime.signal);
        this.entries.delete(uri);
        this.entries.set(uri, promise);
        if (this.entries.size > 128) {
            const oldest = this.entries.keys().next().value;
            if (oldest !== undefined) {
                void this.entries.get(oldest)?.then(texture => texture?.dispose());
                this.entries.delete(oldest);
            }
        }
        const texture = await promise;
        return this.lifetime.signal.aborted ? null : texture?.clone() ?? null;
    }

    dispose(): void {
        this.lifetime.abort();
        for (const promise of this.entries.values()) void promise.then(texture => texture?.dispose());
        this.entries.clear();
    }
}

async function fetchTextureRaw(uri: string, signal: AbortSignal): Promise<THREE.Texture | null> {
    if (!uri) return null;
    try {
        // Check if it's a data URI (from extension-side DDS decode)
        if (uri.startsWith('data:')) {
            return new Promise((resolve) => {
                const img = new Image();
                img.onload = () => {
                    const tex = new THREE.Texture(img);
                    tex.needsUpdate = true;
                    resolve(tex);
                };
                img.onerror = () => resolve(null);
                img.src = uri;
            });
        }

        // Fetch binary DDS via webview resource URI
        if (uri.toLowerCase().includes('.dds')) {
            const resp = await fetch(uri, { signal });
            if (!resp.ok) return null;
            const buffer = await resp.arrayBuffer();
            return loadDDSTexture(buffer);
        }

        // Standard image (PNG/TGA already decoded by extension)
        return new Promise((resolve) => {
            const loader = new THREE.TextureLoader();
            loader.load(uri, resolve, undefined, () => resolve(null));
        });
    } catch {
        return null;
    }
}

export function resolveMeshTextureUri(textureMap: Readonly<Record<string, string>>, relPath?: string): string | undefined {
    if (!relPath) return undefined;
    // Try exact
    if (Object.prototype.hasOwnProperty.call(textureMap, relPath)) return textureMap[relPath];
    // Normalize separators
    const norm = relPath.replace(/\\/g, '/');
    if (Object.prototype.hasOwnProperty.call(textureMap, norm)) return textureMap[norm];
    // Try bare filename (last component)
    const basename = norm.split('/').pop() ?? '';
    if (basename && Object.prototype.hasOwnProperty.call(textureMap, basename)) return textureMap[basename];
    // Case-insensitive
    const lower = norm.toLowerCase();
    const baseLower = basename.toLowerCase();
    for (const [k, v] of Object.entries(textureMap)) {
        if (k.toLowerCase() === lower || k.toLowerCase() === baseLower) return v;
    }
    return undefined;
}

// ── Shader Classification ────────────────────────────────────────────────────

/** 释放单个材质及其拥有的克隆贴图，并从全局着色器时钟解绑 */
export function disposeEntityMaterial(material: THREE.Material): void {
    const anim = material.userData?.pdxAnimatable as ShaderAnimatable | undefined;
    if (anim) unregisterAnimatables(anim);
    const std = material as THREE.MeshStandardMaterial;
    const extraTextures = Array.isArray(material.userData?.pdxExtraTextures)
        ? (material.userData.pdxExtraTextures as Array<THREE.Texture | null | undefined>)
        : [];
    const textures = new Set<THREE.Texture | null | undefined>([
        std.map,
        std.normalMap,
        std.roughnessMap,
        std.metalnessMap,
        ...extraTextures,
    ]);
    for (const tex of textures) {
        if (tex && tex !== STAR_WHITE_MAP) tex.dispose();
    }
    material.dispose();
}

function disposeTextures(...textures: Array<THREE.Texture | null | undefined>): void {
    const unique = new Set(textures);
    for (const tex of unique) {
        if (tex && tex !== STAR_WHITE_MAP) tex.dispose();
    }
}

/** Shader categories determine how we render each submesh */
type ShaderCategory =
    | 'pbr' | 'additive' | 'alphaBlend' | 'invisible'
    | 'extraDimensional' | 'extraDimensionalUpdated'
    | 'blackHole' | 'blackHoleBillboard'
    | 'astralRift' | 'reanimatedLeviathan' | 'planetRings'
    | 'gravitySnare' | 'shipFx' | 'planetFx' | 'wpo' | 'erosion'
    | 'star' | 'atmosphere';

/**
 * Classify a PDX shader effect name into a render category.
 * - pbr: Standard opaque PBR (DiffuseMap + NormalMap + SpecularMap)
 * - additive: Additive/alpha blend effects → transparent in preview
 * - invisible: Shadow-only / invisible effects → transparent
 */
export function classifyShader(shaderName: string): ShaderCategory {
    if (!shaderName) return 'pbr'; // default
    const s = shaderName.toLowerCase();

    // Invisible / shadow-only / collision shaders
    if (s.includes('invisible') || s.includes('shadow') || s === 'collision') return 'invisible';

    // Procedural / family-specific surfaces, checked before the generic PBR fallback.
    if (s.includes('pdxmeshextradimensionalshipupdated')) return 'extraDimensionalUpdated';
    if (s.includes('pdxmeshextradimensionalship')) return 'extraDimensional';
    if (s.includes('pdxmeshblackholebillboard')) return 'blackHoleBillboard';
    if (s.includes('pdxmeshblackhole')) return 'blackHole';
    if (s.includes('pdxmeshastralrift')) return 'astralRift';
    if (s.includes('pdxmeshgravitysnare')) return 'gravitySnare';
    if (s.includes('pdxmeshreanimatedleviathan')) return 'reanimatedLeviathan';
    if (s.includes('pdxmeshplanetrings') || s.includes('pdxmeshrings')) return 'planetRings';
    if (s.includes('pdxmeshstar') || s.includes('pdxmeshneutronstarshell')) return 'star';
    if (s.includes('pdxmeshatmosphere')) return 'atmosphere';

    // 顶点偏移 / 全息 WPO 变体（pdxmesh.shader:1768-1809）
    if (s.includes('hologramwpo') || s.includes('pdxmeshwpo')) return 'wpo';
    // 舰船流光 / 光学迷彩 / 自发光噪点 / 边缘光变体（pdxmesh_ship.fxh）
    if (s.includes('pdxmeshshipflow') || s.includes('cloaked') || s.includes('emissivenoise')) return 'shipFx';
    // 溶解 / 镂空 AlphaTest 变体
    if (s.includes('erosion') || s.includes('alphatest')) return 'erosion';
    // 行星 / 气态 / 熔岩 / 云层 / 地表 / 小行星变体（pdxmesh.shader）
    if (
        s.includes('pdxmeshgasgiant') || s.includes('pdxmeshmoltenplanet')
        || s.includes('pdxmeshclouds') || s.includes('pdxmeshringworldclouds')
        || s.includes('pdxmeshplanet') || s.includes('pdxmeshter') || s.includes('pdxmeshasteroid')
    ) {
        return 'planetFx';
    }

    // 区分加色混合与普通半透明/无光照网格，避免全部隐身
    if (s.includes('additive') || s.includes('hologram')) return 'additive';
    if (s.includes('alphablend') || s.includes('flowalpha') || s === 'pdxmeshsimple' || s.includes('portraitanimateuv')) {
        return 'alphaBlend';
    }

    // PBR shaders: PdxMeshStandard, PdxMeshShipFlow, PdxMeshStandardSkinned, etc.
    return 'pbr';
}

// ── PBR Material Creation ────────────────────────────────────────────────────

export interface ResolvedTextures {
    diffuse?: string;
    normal?: string;
    specular?: string;
    shader: string;
    shaderCategory: ShaderCategory;
    definedCount: number;
    uvAnimationSpeed?: number;
    uvAnimationDirection?: [number, number];
    bloomFactor?: number;
    dissolveOnDeath?: number;
}

/**
 * Resolve textures for a submesh at a given index.
 * Priority: GFX/entity meshsettings → mesh-embedded material → textureMap lookup
 */
export function resolveSubmeshTextures(
    submeshIndex: number,
    submeshName: string,
    meshMaterial: { shader?: string; diffuse?: string; normal?: string; specular?: string },
    entity: EntityMaterialData,
    meshIndexInShape = 0,
    debug = false,
): ResolvedTextures {
    // Match by shape name + mesh index within shape (meshsettings index = material slot within shape)
    const meshSettings = entity.resolvedMeshSettings ?? [];
    const namedSetting = meshSettings.find(s => s.name === submeshName && s.index === meshIndexInShape)
        ?? meshSettings.find(s => s.name === submeshName);
    const unnamedSettings = meshSettings.filter(s => s.name === '__unnamed');
    // A sole unnamed meshsettings block is the default for the whole mesh. If there are
    // multiple unnamed blocks, their intended targets are ambiguous, so do not guess.
    // Never let that default turn collision/shadow geometry into a visible PBR mesh.
    const canUseGlobalDefault = classifyShader(meshMaterial.shader ?? '') !== 'invisible';
    const globalDefaultSetting = unnamedSettings.length === 1 && canUseGlobalDefault
        ? unnamedSettings[0]
        : undefined;
    const ms = namedSetting ?? globalDefaultSetting;
    const textureMap = entity.textureMap ?? {};

    // GFX meshsettings shader takes priority over binary mesh shader
    const shader = ms?.shader || meshMaterial.shader || 'PdxMeshStandard';
    const shaderCategory = classifyShader(shader);

    const hasDiffuse = !!(ms?.diffuse || meshMaterial.diffuse);
    const hasNormal = !!(ms?.normal || meshMaterial.normal);
    const hasSpecular = !!(ms?.specular || meshMaterial.specular);
    const definedCount = [hasDiffuse, hasNormal, hasSpecular].filter(Boolean).length;

    const result: ResolvedTextures = {
        diffuse: ms?.diffuse ?? resolveMeshTextureUri(textureMap, meshMaterial.diffuse),
        normal: ms?.normal ?? resolveMeshTextureUri(textureMap, meshMaterial.normal),
        specular: ms?.specular ?? resolveMeshTextureUri(textureMap, meshMaterial.specular),
        shader,
        shaderCategory,
        definedCount,
        uvAnimationSpeed: entity.gameData?.uvAnimationSpeed,
        uvAnimationDirection: entity.gameData?.uvAnimationDirection,
        bloomFactor: entity.gameData?.bloomFactor,
        dissolveOnDeath: entity.gameData?.dissolveOnDeath,
    };

    if (debug) console.log(`[Material] Submesh ${submeshIndex} "${submeshName}" shader="${shader}" cat=${shaderCategory} defined=${definedCount} ms=${ms ? `found(${ms.name})` : 'none'} resolved=(${result.diffuse ? '✓' : '✗'}, ${result.normal ? '✓' : '✗'}, ${result.specular ? '✓' : '✗'})`);

    return result;
}

/**
 * Create a placeholder material synchronously.
 */
export function createPlaceholderMaterial(textures: ResolvedTextures, hideSingleTexture = true): THREE.MeshStandardMaterial {
    if (textures.shaderCategory !== 'pbr' || (hideSingleTexture && textures.definedCount === 1)) {
        return new THREE.MeshStandardMaterial({
            transparent: true,
            opacity: 0,
            depthWrite: false,
            side: THREE.DoubleSide,
        });
    }

    return new THREE.MeshStandardMaterial({
        color: 0x666666,
        metalness: 0.15,
        roughness: 0.65,
        side: THREE.DoubleSide,
    });
}

async function installFamilyMaterial(
    mesh: THREE.Mesh,
    material: THREE.Material,
    options: MaterialUpgradeOptions,
    ownedTextures: Array<THREE.Texture | null | undefined> = [],
): Promise<void> {
    if (!options.isCurrent()) {
        disposeTextures(...ownedTextures);
        material.dispose();
        const anim = material.userData?.pdxAnimatable as ShaderAnimatable | undefined;
        if (anim) unregisterAnimatables(anim);
        return;
    }
    material.needsUpdate = true;
    if (mesh.material instanceof THREE.Material) disposeEntityMaterial(mesh.material);
    mesh.material = material;
}

async function upgradeAdditiveOrAlphaMaterial(
    mesh: THREE.Mesh,
    textures: ResolvedTextures,
    options: MaterialUpgradeOptions,
): Promise<void> {
    if (!textures.diffuse || !options.isCurrent()) return;
    const map = await options.textureCache.load(textures.diffuse);
    if (!map) return;
    if (!options.isCurrent()) {
        map.dispose();
        return;
    }
    map.colorSpace = THREE.SRGBColorSpace;
    const isAdditive = textures.shaderCategory === 'additive';
    const isSimple = textures.shader.toLowerCase() === 'pdxmeshsimple';
    const material = new THREE.MeshBasicMaterial({
        map,
        transparent: !isSimple || isAdditive,
        depthWrite: isSimple && !isAdditive,
        blending: isAdditive ? THREE.AdditiveBlending : THREE.NormalBlending,
        side: THREE.DoubleSide,
    });
    await installFamilyMaterial(mesh, material, options, [map]);
}

async function upgradeExtraDimensionalUpdatedMaterial(
    mesh: THREE.Mesh,
    textures: ResolvedTextures,
    options: MaterialUpgradeOptions,
): Promise<void> {
    if (!textures.diffuse || !options.isCurrent()) return;
    const [map, normal] = await Promise.all([
        options.textureCache.load(textures.diffuse),
        textures.normal ? options.textureCache.load(textures.normal) : Promise.resolve(null),
    ]);
    if (!options.isCurrent() || !map) {
        disposeTextures(map, normal);
        return;
    }
    map.colorSpace = THREE.SRGBColorSpace;
    if (normal) normal.colorSpace = THREE.LinearSRGBColorSpace;
    const material = new THREE.MeshBasicMaterial({
        map,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
    });
    const uniforms = installExtraDimensionalUpdatedMaterial(material, {
        normalMap: normal ?? undefined,
    });
    // dissolve_on_death 是死亡动画秒数，不是 ShipVars.b 伤害进度；完好舰船默认保持 0
    uniforms.dissolveAmount.value = 0;
    uniforms.flowSpeed.value = Array.isArray(textures.uvAnimationDirection)
        && Number.isFinite(textures.uvAnimationDirection[1])
        ? textures.uvAnimationDirection[1] : 0;
    material.userData.pdxExtraDimensionalUpdated = uniforms;
    await installFamilyMaterial(mesh, material, options, [map, normal]);
}

async function upgradeBlackHoleMaterial(
    mesh: THREE.Mesh,
    textures: ResolvedTextures,
    options: MaterialUpgradeOptions,
): Promise<void> {
    const material = new THREE.MeshBasicMaterial({
        transparent: false,
        depthWrite: true,
        side: THREE.FrontSide,
        opacity: 1,
    });
    const uniforms = installBlackHoleMaterial(material);
    const atmosphere = options.atmosphere?.();
    if (atmosphere?.color) {
        uniforms.starAtmosphereColor.value.set(
            atmosphere.color[0],
            atmosphere.color[1],
            atmosphere.color[2],
            atmosphere.intensity ?? 1,
        );
    }
    if (typeof textures.bloomFactor === 'number' && Number.isFinite(textures.bloomFactor)) {
        uniforms.bloomFactor.value = Math.min(textures.bloomFactor, 5.0);
    }
    mesh.onBeforeRender = (_renderer, _scene, camera) => updateBlackHoleCamera(uniforms, camera);
    material.userData.pdxBlackHole = uniforms;
    await installFamilyMaterial(mesh, material, options);
}

async function upgradeBlackHoleBillboardMaterial(
    mesh: THREE.Mesh,
    textures: ResolvedTextures,
    options: MaterialUpgradeOptions,
): Promise<void> {
    if (!textures.diffuse || !options.isCurrent()) return;
    const map = await options.textureCache.load(textures.diffuse);
    if (!options.isCurrent() || !map) {
        disposeTextures(map);
        return;
    }
    map.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.MeshBasicMaterial({
        map,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
    });
    const bloom = typeof textures.bloomFactor === 'number' && Number.isFinite(textures.bloomFactor)
        ? Math.min(textures.bloomFactor, 5.0) : 1.0;
    const uniforms = installBlackHoleBillboardMaterial(material, bloom);
    mesh.onBeforeRender = (_renderer, _scene, camera) => updateBlackHoleBillboardCamera(uniforms, camera);
    material.userData.pdxBlackHoleBillboard = uniforms;
    await installFamilyMaterial(mesh, material, options, [map]);
}

async function upgradeAstralRiftMaterial(
    mesh: THREE.Mesh,
    textures: ResolvedTextures,
    options: MaterialUpgradeOptions,
): Promise<void> {
    if (!textures.diffuse || !options.isCurrent()) return;
    const [map, normal, specular] = await Promise.all([
        options.textureCache.load(textures.diffuse),
        textures.normal ? options.textureCache.load(textures.normal) : Promise.resolve(null),
        textures.specular ? options.textureCache.load(textures.specular) : Promise.resolve(null),
    ]);
    if (!options.isCurrent() || !map) {
        disposeTextures(map, normal, specular);
        return;
    }
    map.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.MeshStandardMaterial({
        map,
        normalMap: normal ?? undefined,
        roughnessMap: specular ?? undefined,
        metalnessMap: specular ?? undefined,
        side: THREE.DoubleSide,
    });
    material.roughness = 1.0;
    material.metalness = 1.0;
    material.userData.pdxAstralRift = installAstralRiftMaterial(material);
    await installFamilyMaterial(mesh, material, options, [map, normal, specular]);
}

async function upgradeReanimatedLeviathanMaterial(
    mesh: THREE.Mesh,
    textures: ResolvedTextures,
    options: MaterialUpgradeOptions,
): Promise<void> {
    if (!textures.diffuse || !options.isCurrent()) return;
    const [map, normal, specular] = await Promise.all([
        options.textureCache.load(textures.diffuse),
        textures.normal ? options.textureCache.load(textures.normal) : Promise.resolve(null),
        textures.specular ? options.textureCache.load(textures.specular) : Promise.resolve(null),
    ]);
    if (!options.isCurrent() || !map) {
        disposeTextures(map, normal, specular);
        return;
    }
    map.colorSpace = THREE.SRGBColorSpace;
    const alphaBlended = textures.shader.toLowerCase().includes('alpha');
    const material = new THREE.MeshStandardMaterial({
        map,
        normalMap: normal ?? undefined,
        roughnessMap: specular ?? undefined,
        metalnessMap: specular ?? undefined,
        transparent: alphaBlended,
        side: THREE.DoubleSide,
    });
    material.roughness = 1.0;
    material.metalness = 1.0;
    const uniforms = installReanimatedLeviathanMaterial(material);
    // dissolve_on_death 是死亡动画总时长，不能直接当当前伤害进度 ShipVars.b 赋值
    uniforms.shipVarsB.value = 0;
    material.userData.pdxReanimatedLeviathan = uniforms;
    await installFamilyMaterial(mesh, material, options, [map, normal, specular]);
}

async function upgradePlanetRingsMaterial(
    mesh: THREE.Mesh,
    textures: ResolvedTextures,
    options: MaterialUpgradeOptions,
): Promise<void> {
    if (!options.isCurrent()) return;
    const map = textures.diffuse ? await options.textureCache.load(textures.diffuse) : null;
    if (!options.isCurrent()) {
        disposeTextures(map);
        return;
    }
    const material = new THREE.MeshStandardMaterial({
        map: map ?? undefined,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
    });
    material.userData.pdxPlanetRings = installPlanetRingsMaterial(material);
    await installFamilyMaterial(mesh, material, options, [map]);
}

async function upgradeExtraDimensionalMaterial(
    mesh: THREE.Mesh,
    textures: ResolvedTextures,
    options: MaterialUpgradeOptions,
): Promise<void> {
    if (!textures.diffuse || !options.isCurrent()) return;
    const [diffuse, normal] = await Promise.all([
        options.textureCache.load(textures.diffuse),
        textures.normal ? options.textureCache.load(textures.normal) : Promise.resolve(null),
    ]);
    if (!options.isCurrent() || !diffuse) {
        disposeTextures(diffuse, normal);
        return;
    }
    diffuse.colorSpace = THREE.SRGBColorSpace;
    if (normal) normal.colorSpace = THREE.LinearSRGBColorSpace;

    const material = new THREE.MeshBasicMaterial({
        map: diffuse,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
    });
    const uniforms = installExtraDimensionalMaterial(material, {
        normalMap: normal ?? undefined,
    });
    if (textures.uvAnimationSpeed && textures.uvAnimationDirection) {
        uniforms.uvAnimationDir.value.set(
            textures.uvAnimationDirection[0] * textures.uvAnimationSpeed,
            textures.uvAnimationDirection[1] * textures.uvAnimationSpeed,
        );
    }
    if (typeof textures.bloomFactor === 'number' && Number.isFinite(textures.bloomFactor)) {
        uniforms.bloomFactor.value = Math.min(textures.bloomFactor, 5.0);
    }
    material.userData.pdxExtraDimensional = uniforms;
    await installFamilyMaterial(mesh, material, options, [diffuse, normal]);
}

async function upgradeGravitySnareMaterial(
    mesh: THREE.Mesh,
    textures: ResolvedTextures,
    options: MaterialUpgradeOptions,
): Promise<void> {
    if (!textures.diffuse || !options.isCurrent()) return;
    const [map, normal] = await Promise.all([
        options.textureCache.load(textures.diffuse),
        textures.normal ? options.textureCache.load(textures.normal) : Promise.resolve(null),
    ]);
    if (!options.isCurrent() || !map) {
        disposeTextures(map, normal);
        return;
    }
    map.colorSpace = THREE.SRGBColorSpace;
    if (normal) normal.colorSpace = THREE.LinearSRGBColorSpace;
    const material = new THREE.MeshBasicMaterial({
        map,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
    });
    const uniforms = installGravitySnareMaterial(material, {
        normalMap: normal ?? undefined,
        bloomFactor: textures.bloomFactor,
    });
    if (textures.uvAnimationDirection && textures.uvAnimationSpeed) {
        uniforms.uvAnimationDir.value.set(
            textures.uvAnimationDirection[0] * textures.uvAnimationSpeed,
            textures.uvAnimationDirection[1] * textures.uvAnimationSpeed,
        );
    }
    material.userData.pdxGravitySnare = uniforms;
    await installFamilyMaterial(mesh, material, options, [map, normal]);
}

async function upgradeShipFxMaterial(
    mesh: THREE.Mesh,
    textures: ResolvedTextures,
    options: MaterialUpgradeOptions,
): Promise<void> {
    if (!options.isCurrent()) return;
    const [diffTex, normTex, specTex] = await Promise.all([
        textures.diffuse ? options.textureCache.load(textures.diffuse) : Promise.resolve(null),
        textures.normal ? options.textureCache.load(textures.normal) : Promise.resolve(null),
        textures.specular ? options.textureCache.load(textures.specular) : Promise.resolve(null),
    ]);
    if (!options.isCurrent()) {
        disposeTextures(diffTex, normTex, specTex);
        return;
    }
    if (diffTex) diffTex.colorSpace = THREE.SRGBColorSpace;
    if (normTex) normTex.colorSpace = THREE.LinearSRGBColorSpace;
    if (specTex) specTex.colorSpace = THREE.LinearSRGBColorSpace;

    const s = textures.shader.toLowerCase();
    const flags: ShipFxFlags = {
        flowmap: s.includes('flow'),
        cloaked: s.includes('cloaked'),
        rimLight: s.includes('rim'),
        emissiveNoise: s.includes('emissivenoise'),
        emissiveUseEmpireMask: s.includes('empirecolor'),
        animateUv: s.includes('animateuv'),
    };
    const mat = new THREE.MeshStandardMaterial({
        map: diffTex ?? undefined,
        normalMap: normTex ?? undefined,
        roughnessMap: specTex ?? undefined,
        metalnessMap: specTex ?? undefined,
        color: diffTex ? 0xffffff : 0x888888,
        metalness: specTex ? 1.0 : 0.15,
        roughness: specTex ? 1.0 : 0.65,
        envMapIntensity: options.getEnvMapIntensity(),
        side: THREE.DoubleSide,
    });
    const uniforms = installShipMaterial(mat, flags, {
        bloomFactor: textures.bloomFactor,
        primaryColor: options.primaryColor?.() ?? undefined,
    });
    if (textures.uvAnimationDirection) {
        const speed = textures.uvAnimationSpeed ?? 1.0;
        uniforms.uvAnimationDir.value.set(
            textures.uvAnimationDirection[0] * (flags.flowmap ? 1 : speed),
            textures.uvAnimationDirection[1] * (flags.flowmap ? 1 : speed),
        );
    }
    if (mesh.geometry) {
        if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
        if (mesh.geometry.boundingBox) {
            uniforms.zBounds.value.set(mesh.geometry.boundingBox.min.z, mesh.geometry.boundingBox.max.z);
        }
    }
    mat.userData.pdxShipFx = uniforms;
    await installFamilyMaterial(mesh, mat, options, [diffTex, normTex, specTex]);
}

async function upgradePlanetFxMaterial(
    mesh: THREE.Mesh,
    textures: ResolvedTextures,
    options: MaterialUpgradeOptions,
): Promise<void> {
    if (!options.isCurrent()) return;
    const [diffTex, normTex, specTex] = await Promise.all([
        textures.diffuse ? options.textureCache.load(textures.diffuse) : Promise.resolve(null),
        textures.normal ? options.textureCache.load(textures.normal) : Promise.resolve(null),
        textures.specular ? options.textureCache.load(textures.specular) : Promise.resolve(null),
    ]);
    if (!options.isCurrent()) {
        disposeTextures(diffTex, normTex, specTex);
        return;
    }
    if (diffTex) diffTex.colorSpace = THREE.SRGBColorSpace;
    if (normTex) normTex.colorSpace = THREE.LinearSRGBColorSpace;
    if (specTex) specTex.colorSpace = THREE.LinearSRGBColorSpace;

    const s = textures.shader.toLowerCase();
    const variant: PlanetShaderVariant = s.includes('cloud') ? 'clouds'
        : s.includes('molten') ? 'molten'
        : s.includes('gasgiant') ? 'gasGiant'
        : s.includes('asteroid') ? 'asteroid'
        : s.includes('terra') ? 'terra'
        : 'planet';
    const mat = new THREE.MeshStandardMaterial({
        map: diffTex ?? undefined,
        normalMap: normTex ?? undefined,
        roughnessMap: specTex ?? undefined,
        metalnessMap: specTex ?? undefined,
        color: diffTex ? 0xffffff : 0x888888,
        metalness: specTex ? 1.0 : 0.08,
        roughness: specTex ? 1.0 : 0.78,
        envMapIntensity: options.getEnvMapIntensity(),
        side: variant === 'clouds' ? THREE.FrontSide : THREE.DoubleSide,
    });
    const atmo = options.atmosphere?.();
    const uniforms = installPlanetMaterial(mat, variant, {
        atmosphereColor: atmo?.color,
        atmosphereIntensity: atmo?.intensity ?? 0.0,
        atmosphereWidth: atmo?.width,
        bloomFactor: textures.bloomFactor,
    });
    const sunDir = options.sunDirection?.();
    if (sunDir) uniforms.sunDir.value.copy(sunDir).normalize();
    mat.userData.pdxPlanetFx = uniforms;
    await installFamilyMaterial(mesh, mat, options, [diffTex, normTex, specTex]);
}

async function upgradeWpoOrErosionMaterial(
    mesh: THREE.Mesh,
    textures: ResolvedTextures,
    options: MaterialUpgradeOptions,
): Promise<void> {
    if (!options.isCurrent()) return;
    const diffTex = textures.diffuse ? await options.textureCache.load(textures.diffuse) : null;
    if (!options.isCurrent()) {
        disposeTextures(diffTex);
        return;
    }
    if (diffTex) diffTex.colorSpace = THREE.SRGBColorSpace;
    const s = textures.shader.toLowerCase();
    const isHologram = s.includes('hologram');
    const isWpo = s.includes('wpo');
    const isAdditive = s.includes('additive') || isHologram;
    const isAlphaTest = s.includes('alphatest');
    const isAlphaBlend = s.includes('alphablend') || s.includes('erosion');
    const mat = isAdditive
        ? new THREE.MeshBasicMaterial({
            map: diffTex ?? undefined,
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            side: THREE.DoubleSide,
        })
        : new THREE.MeshStandardMaterial({
            map: diffTex ?? undefined,
            color: diffTex ? 0xffffff : 0x888888,
            transparent: isAlphaBlend && !isAlphaTest,
            depthWrite: !isAlphaBlend || isAlphaTest,
            side: THREE.DoubleSide,
        });
    const uniforms = installWpoOrErosionMaterial(mat, {
        isHologram,
        isWpo,
        alphaTest: isAlphaTest ? 0.5 : 0.0,
        uvDir: textures.uvAnimationDirection,
        speed: textures.uvAnimationSpeed,
    });
    mat.userData.pdxWpoErosion = uniforms;
    await installFamilyMaterial(mesh, mat, options, [diffTex]);
}

async function upgradeStarMaterial(
    mesh: THREE.Mesh,
    textures: ResolvedTextures,
    options: MaterialUpgradeOptions,
): Promise<void> {
    const preset = options.starPreset?.() ?? null;
    const mapUri = textures.diffuse ?? preset?.lavaDiffuseUri ?? undefined;
    const [map, stoneMap] = await Promise.all([
        mapUri ? options.textureCache.load(mapUri) : Promise.resolve(null),
        preset?.stoneDiffuseUri ? options.textureCache.load(preset.stoneDiffuseUri) : Promise.resolve(null),
    ]);
    if (!options.isCurrent()) {
        disposeTextures(map, stoneMap);
        return;
    }
    if (map) map.colorSpace = THREE.SRGBColorSpace;
    if (stoneMap) stoneMap.colorSpace = THREE.SRGBColorSpace;
    const neutron = textures.shader.toLowerCase().includes('neutronstar');
    const material = new THREE.MeshBasicMaterial({
        map: map ?? STAR_WHITE_MAP,
        transparent: neutron,
        depthWrite: !neutron,
        blending: neutron ? THREE.AdditiveBlending : THREE.NormalBlending,
        side: THREE.FrontSide,
    });
    const uniforms = installStarMaterial(material, { stoneDiffuse: stoneMap });
    const safeFinite = (v: number | null | undefined, fallback: number) =>
        typeof v === 'number' && Number.isFinite(v) ? v : fallback;
    const safeRgb = (rgb: [number, number, number] | null | undefined, fallback: [number, number, number]): [number, number, number] => {
        const src = rgb ?? fallback;
        return [
            Math.max(0, safeFinite(src[0], fallback[0])),
            Math.max(0, safeFinite(src[1], fallback[1])),
            Math.max(0, safeFinite(src[2], fallback[2])),
        ];
    };
    const intensity = (value: number | null | undefined, fallback: number, maxCap: number) =>
        Math.min(maxCap, typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback);
    const brightI = intensity(preset?.lavaBrightIntensity, 1.5, 2.2);
    const bright = safeRgb(preset?.lavaBrightColor, [0.9, 0.35, 0.1]);
    uniforms.lavaBrightColor.value.set(bright[0] * brightI, bright[1] * brightI, bright[2] * brightI, 1);
    const hot = safeRgb(preset?.lavaHotStoneColor, [0.9, 0.55, 0.2]);
    const hotI = intensity(preset?.lavaHotStoneIntensity, 1.1, 1.6);
    uniforms.lavaHotStoneColor.value.set(hot[0] * hotI, hot[1] * hotI, hot[2] * hotI, 1);
    const cold = safeRgb(preset?.lavaColdStoneColor, [0.5, 0.3, 0.2]);
    const coldI = intensity(preset?.lavaColdStoneIntensity, 0.9, 1.2);
    uniforms.lavaColdStoneColor.value.set(cold[0] * coldI, cold[1] * coldI, cold[2] * coldI, 1);
    const atmosphere = options.atmosphere?.();
    if (atmosphere?.color) {
        const ac = safeRgb(atmosphere.color, [1.0, 0.6, 0.3]);
        uniforms.starAtmosphereColor.value.set(
            ac[0], ac[1], ac[2],
            Math.max(0, Math.min(2, safeFinite(atmosphere.intensity, 1))),
        );
    }
    if (stoneMap) material.userData.pdxExtraTextures = [stoneMap];
    material.userData.pdxStar = uniforms;
    if (mesh.material instanceof THREE.Material) disposeEntityMaterial(mesh.material);
    mesh.material = material;
}

async function upgradeAtmosphereMaterial(
    mesh: THREE.Mesh,
    _textures: ResolvedTextures,
    options: MaterialUpgradeOptions,
): Promise<void> {
    const atmosphere = options.atmosphere?.();
    const raw = atmosphere?.color ?? [0.35, 0.55, 0.9];
    const safeC = (v: number | undefined, fb: number) => typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(2, v)) : fb;
    const rawIntensity = typeof atmosphere?.intensity === 'number' && Number.isFinite(atmosphere.intensity) ? atmosphere.intensity : 1;
    const material = new THREE.MeshBasicMaterial({
        color: new THREE.Color().setRGB(safeC(raw[0], 0.35), safeC(raw[1], 0.55), safeC(raw[2], 0.9), THREE.SRGBColorSpace),
        transparent: true,
        opacity: Math.max(0, Math.min(1, rawIntensity)),
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
    });
    if (mesh.material instanceof THREE.Material) disposeEntityMaterial(mesh.material);
    mesh.material = material;
}

/**
 * Fetch textures asynchronously and upgrade the material.
 */
export async function upgradeSubmeshMaterial(
    mesh: THREE.Mesh,
    textures: ResolvedTextures,
    options: MaterialUpgradeOptions,
): Promise<void> {
    if (textures.shaderCategory === 'star') {
        try {
            await upgradeStarMaterial(mesh, textures, options);
        } catch (error) {
            if (options.isCurrent()) options.onError(error);
        }
        return;
    }
    if (textures.shaderCategory === 'atmosphere') {
        try {
            await upgradeAtmosphereMaterial(mesh, textures, options);
        } catch (error) {
            if (options.isCurrent()) options.onError(error);
        }
        return;
    }
    const familyUpgrade =
        textures.shaderCategory === 'extraDimensionalUpdated' ? upgradeExtraDimensionalUpdatedMaterial
        : textures.shaderCategory === 'blackHoleBillboard' ? upgradeBlackHoleBillboardMaterial
        : textures.shaderCategory === 'blackHole' ? upgradeBlackHoleMaterial
        : textures.shaderCategory === 'astralRift' ? upgradeAstralRiftMaterial
        : textures.shaderCategory === 'gravitySnare' ? upgradeGravitySnareMaterial
        : textures.shaderCategory === 'shipFx' ? upgradeShipFxMaterial
        : textures.shaderCategory === 'planetFx' ? upgradePlanetFxMaterial
        : (textures.shaderCategory === 'wpo' || textures.shaderCategory === 'erosion') ? upgradeWpoOrErosionMaterial
        : textures.shaderCategory === 'reanimatedLeviathan' ? upgradeReanimatedLeviathanMaterial
        : textures.shaderCategory === 'planetRings' ? upgradePlanetRingsMaterial
        : textures.shaderCategory === 'extraDimensional' ? upgradeExtraDimensionalMaterial
        : null;
    if (familyUpgrade) {
        try {
            await familyUpgrade(mesh, textures, options);
        } catch (error) {
            if (options.isCurrent()) options.onError(error);
        }
        return;
    }
    if (textures.shaderCategory === 'additive' || textures.shaderCategory === 'alphaBlend') {
        try {
            await upgradeAdditiveOrAlphaMaterial(mesh, textures, options);
        } catch (error) {
            if (options.isCurrent()) options.onError(error);
        }
        return;
    }
    if (textures.shaderCategory !== 'pbr' || ((options.hideSingleTexture ?? true) && textures.definedCount === 1)) {
        return;
    }

    const hasAnyResolved = textures.diffuse || textures.normal || textures.specular;
    if (!hasAnyResolved) return;

    if (!options.isCurrent()) return;
    try {
        const mat = new THREE.MeshStandardMaterial({
            color: 0x888888,
            metalness: textures.specular ? 1.0 : 0.15,
            roughness: textures.specular ? 1.0 : 0.65,
            side: THREE.DoubleSide,
            envMapIntensity: options.getEnvMapIntensity(),
            emissive: 0x000000,
            emissiveIntensity: 0.0,
        });

        const [diffTex, normTex, specTex] = await Promise.all([
            options.textureCache.load(textures.diffuse ?? ''),
            options.textureCache.load(textures.normal ?? ''),
            options.textureCache.load(textures.specular ?? ''),
        ]);

        if (!options.isCurrent()) {
            diffTex?.dispose();
            normTex?.dispose();
            specTex?.dispose();
            mat.dispose();
            return;
        }

        if (diffTex) {
            diffTex.colorSpace = THREE.SRGBColorSpace;
            mat.map = diffTex;
            mat.color.set(0xffffff);
        }

        if (normTex) {
            normTex.colorSpace = THREE.LinearSRGBColorSpace;
            mat.normalMap = normTex;
        }

        if (specTex) {
            specTex.colorSpace = THREE.LinearSRGBColorSpace;
            mat.roughnessMap = specTex;
            mat.metalnessMap = specTex;
            mat.roughness = 1.0;
            mat.metalness = 1.0;
        }

        mat.onBeforeCompile = (shader) => {
            const hasNormalAtCompile = !!mat.normalMap;
            const hasSpecAtCompile = !!mat.roughnessMap;

            // Inject PDX GLSL shader fragment (imported from pdxShaders.ts)
            shader.fragmentShader = pdxHelperFunctions + shader.fragmentShader;

            if (hasNormalAtCompile) {
                shader.fragmentShader = shader.fragmentShader.replace(
                    '#include <normal_fragment_maps>', pdxNormalFragmentMaps);
            }

            if (hasSpecAtCompile) {
                shader.fragmentShader = shader.fragmentShader.replace(
                    '#include <roughnessmap_fragment>', pdxRoughnessFragment);
            }

            if (hasSpecAtCompile) {
                shader.fragmentShader = shader.fragmentShader.replace(
                    '#include <metalnessmap_fragment>', pdxMetalnessFragment);
            }

            if (hasNormalAtCompile) {
                shader.fragmentShader = shader.fragmentShader.replace(
                    '#include <emissivemap_fragment>', pdxEmissiveFragment);
            }
            options.customizeShader?.(shader, hasSpecAtCompile);
        };

        mat.needsUpdate = true;
        
        if (mesh.material instanceof THREE.Material) {
            mesh.material.dispose();
        }
        mesh.material = mat;
    } catch (err) {
        if (options.isCurrent()) options.onError(err);
    }
}

export function scaleFloat32Array(values: Float32Array, scale: number): Float32Array {
    if (scale === 1.0) return values;
    const scaled = new Float32Array(values.length);
    for (let i = 0; i < values.length; i++) {
        scaled[i] = values[i]! * scale;
    }
    return scaled;
}

export function buildGeometry(subMesh: ParsedSubMesh, positionScale = 1.0): THREE.BufferGeometry {
    const geo = new THREE.BufferGeometry();

    // Positions (vec3)
    const positions = scaleFloat32Array(subMesh.positions, positionScale);
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));

    // Normals (vec3)
    if (subMesh.normals.length > 0) {
        geo.setAttribute('normal', new THREE.BufferAttribute(subMesh.normals, 3));
    }

    // Tangents (vec4)
    if (subMesh.tangents && subMesh.tangents.length > 0) {
        geo.setAttribute('tangent', new THREE.BufferAttribute(subMesh.tangents, 4));
    }

    // UVs — 上传 u0/u1/u2 多套 UV（对齐 PDX_MESH_UV1，支持星界裂隙与引力陷阱等双 UV 着色器）
    if (subMesh.uvs.length > 0 && subMesh.uvs[0]!.length > 0) {
        geo.setAttribute('uv', new THREE.BufferAttribute(subMesh.uvs[0]!, 2));
    }
    if (subMesh.uvs.length > 1 && subMesh.uvs[1]!.length > 0) {
        geo.setAttribute('uv1', new THREE.BufferAttribute(subMesh.uvs[1]!, 2));
    }
    if (subMesh.uvs.length > 2 && subMesh.uvs[2]!.length > 0) {
        geo.setAttribute('uv2', new THREE.BufferAttribute(subMesh.uvs[2]!, 2));
    }

    // Skinning attributes
    if (subMesh.skin) {
        const vertexCount = positions.length / 3;

        const declared = subMesh.skin.boneCount || 4;
        const derived = vertexCount > 0
            ? Math.round(subMesh.skin.boneIndices.length / vertexCount)
            : declared;
        const stride = derived >= 1 && derived <= 8 ? derived : declared;
        const influences = Math.min(stride, 4);

        // First pass: find the majority bone index among valid vertices
        const boneCounts = new Map<number, number>();
        for (let v = 0; v < vertexCount; v++) {
            for (let b = 0; b < influences; b++) {
                const idx = subMesh.skin.boneIndices[v * stride + b] ?? -1;
                const wt = subMesh.skin.weights[v * stride + b] ?? 0;
                if (idx >= 0 && wt > 0.001) {
                    boneCounts.set(idx, (boneCounts.get(idx) || 0) + 1);
                }
            }
        }
        let defaultBone = 0;
        let maxCount = 0;
        for (const [boneIdx, count] of boneCounts) {
            if (count > maxCount) { maxCount = count; defaultBone = boneIdx; }
        }

        // Second pass: build skinIndex/skinWeight buffers
        const skinIndices = new Uint16Array(vertexCount * 4);
        const skinWeights = new Float32Array(vertexCount * 4);
        for (let v = 0; v < vertexCount; v++) {
            let weightSum = 0;
            for (let b = 0; b < influences; b++) {
                const rawIdx = subMesh.skin.boneIndices[v * stride + b] ?? -1;
                const rawWt = subMesh.skin.weights[v * stride + b] ?? 0;
                skinIndices[v * 4 + b] = rawIdx >= 0 ? rawIdx : 0;
                skinWeights[v * 4 + b] = rawIdx >= 0 ? rawWt : 0;
                weightSum += skinWeights[v * 4 + b]!;
            }
            // Unbound vertices: bind to the majority bone so they move
            // with the rest of the submesh instead of collapsing to origin.
            if (weightSum < 0.001) {
                skinIndices[v * 4] = defaultBone;
                skinWeights[v * 4] = 1.0;
            }
        }
        geo.setAttribute('skinIndex', new THREE.BufferAttribute(skinIndices, 4));
        geo.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeights, 4));
    }

    // Index buffer
    geo.setIndex(new THREE.BufferAttribute(subMesh.indices, 1));

    // Compute missing normals if needed
    if (!subMesh.normals || subMesh.normals.length === 0) {
        geo.computeVertexNormals();
    }

    return geo;
}
