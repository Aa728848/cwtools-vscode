import * as THREE from 'three';
import type { ParticleTexturePayload, Subsystem } from './particleTypes';
import { TRAIL_HISTORY_POINTS, type ParticleSystemSim } from './particleSimulation';

const TRAIL_SEGMENTS = TRAIL_HISTORY_POINTS - 1;

interface Batch {
    system: ParticleSystemSim;
    isTrail: boolean;
    geometry: THREE.InstancedBufferGeometry;
    material: THREE.ShaderMaterial;
    mesh: THREE.Mesh;
    posAttr?: THREE.InstancedBufferAttribute;
    tailAttr?: THREE.InstancedBufferAttribute;
    trailAttrs: THREE.InstancedBufferAttribute[];
    sizeAttr: THREE.InstancedBufferAttribute;
    rotAttr?: THREE.InstancedBufferAttribute;
    colorAttr: THREE.InstancedBufferAttribute;
    frameAttr: THREE.InstancedBufferAttribute;
    frameBlendAttr?: THREE.InstancedBufferAttribute;
    rightAttr?: THREE.InstancedBufferAttribute;
    upAttr?: THREE.InstancedBufferAttribute;
    sortOrder: number[];
    sortDepths: number[];
    sortMode: 'depth' | 'distance' | 'age' | null;
    invertSort: boolean;
    disposed: boolean;
    texture?: THREE.Texture;
}

// 拆分为普通粒子（10 个顶点属性）与丝带拖尾（14 个顶点属性）两套着色器，
// 避免合并声明后达到 19 个 attribute 突破 WebGL MAX_VERTEX_ATTRIBS=16 硬上限导致全部粒子无法渲染。
const QUAD_VERTEX_SHADER = `
attribute vec3 instancePos;
attribute float instanceSize;
attribute float instanceRot;
attribute vec4 instanceColor;
attribute float instanceFrame;
attribute float instanceFrameBlend;
attribute vec3 instanceRight;
attribute vec3 instanceUp;
uniform vec3 uCameraRight;
uniform vec3 uCameraUp;
uniform float uBillboard;
uniform float uCols;
uniform float uRows;
uniform vec2 uTexel;
varying vec2 vUv;
varying vec2 vUvNext;
varying float vFrameBlend;
varying vec4 vColor;
void main() {
    vec2 local = position.xy;
    float c = cos(instanceRot);
    float s = sin(instanceRot);
    vec2 rotated = vec2(local.x * c - local.y * s, local.x * s + local.y * c);
    vec3 right = mix(instanceRight, uCameraRight, uBillboard);
    vec3 up = mix(instanceUp, uCameraUp, uBillboard);
    vec3 worldPos = instancePos + (right * rotated.x + up * rotated.y) * instanceSize;
    float frames = max(1.0, uCols * uRows);
    float frame = mod(max(0.0, instanceFrame), frames);
    float next = mod(frame + 1.0, frames);
    vec2 tile = vec2(1.0 / uCols, 1.0 / uRows);
    // HalfPixelWH (gfx/FX/particle.shader:172-178): inset each tile by half a texel so linear
    // filtering at a tile edge cannot sample the neighbouring tile. The inset must be per tile;
    // scaling the whole atlas by (1 - 2 * uTexel) leaves the internal tile seams un-inset.
    vec2 origin0 = vec2(mod(frame, uCols),
                        max(0.0, uRows - 1.0 - floor(frame / uCols))) * tile;
    vec2 origin1 = vec2(mod(next, uCols),
                        max(0.0, uRows - 1.0 - floor(next / uCols))) * tile;
    vec2 tileUv = max(vec2(0.0), tile - 2.0 * uTexel);
    vUv = origin0 + uTexel + uv * tileUv;
    vUvNext = origin1 + uTexel + uv * tileUv;
    vFrameBlend = clamp(instanceFrameBlend, 0.0, 1.0);
    // gfx/FX/particle.shader:158/182: the asset's vertex colour is gamma-space, converted with
    // ToLinear before the fragment multiplies it by the (sRGB-decoded) texture.
    vColor = vec4(pow(max(instanceColor.rgb, vec3(1e-6)), vec3(2.2)), instanceColor.a);
    gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
}`;

const TRAIL_VERTEX_SHADER = `
attribute vec3 instanceTail;
attribute vec3 instanceTrail0;
attribute vec3 instanceTrail1;
attribute vec3 instanceTrail2;
attribute vec3 instanceTrail3;
attribute vec3 instanceTrail4;
attribute vec3 instanceTrail5;
attribute vec3 instanceTrail6;
attribute vec3 instanceTrail7;
attribute float instanceSize;
attribute vec4 instanceColor;
attribute float instanceFrame;
uniform vec3 uCameraRight;
uniform vec3 uCameraUp;
uniform vec3 uCameraForward;
uniform float uBillboard;
uniform float uCols;
uniform float uRows;
uniform vec2 uTexel;
varying vec2 vUv;
varying vec2 vUvNext;
varying float vFrameBlend;
varying vec4 vColor;
void main() {
    vec2 local = position.xy;
    // 多段历史轨迹丝带拖尾（TRAIL_HISTORY_POINTS = 8）：uv.y 在 [0, 1] 映射到 0(头)..7(尾)
    int segIdx = int(clamp(floor(uv.y * 7.0 + 0.5), 0.0, 7.0));
    vec3 nodeP = instanceTrail0;
    vec3 prevP = instanceTrail0;
    vec3 nextP = instanceTrail1;
    if (segIdx == 1) { nodeP = instanceTrail1; prevP = instanceTrail0; nextP = instanceTrail2; }
    else if (segIdx == 2) { nodeP = instanceTrail2; prevP = instanceTrail1; nextP = instanceTrail3; }
    else if (segIdx == 3) { nodeP = instanceTrail3; prevP = instanceTrail2; nextP = instanceTrail4; }
    else if (segIdx == 4) { nodeP = instanceTrail4; prevP = instanceTrail3; nextP = instanceTrail5; }
    else if (segIdx == 5) { nodeP = instanceTrail5; prevP = instanceTrail4; nextP = instanceTrail6; }
    else if (segIdx == 6) { nodeP = instanceTrail6; prevP = instanceTrail5; nextP = instanceTrail7; }
    else if (segIdx == 7) { nodeP = instanceTrail7; prevP = instanceTrail6; nextP = instanceTrail7; }
    vec3 fallbackRight = mix(vec3(1.0, 0.0, 0.0), uCameraRight, uBillboard);
    vec3 fallbackUp = mix(vec3(0.0, 1.0, 0.0), uCameraUp, uBillboard);
    vec3 segDir = prevP - nextP;
    float segLen = length(segDir);
    vec3 trailAlong = segLen > 0.0001 ? segDir / segLen : fallbackUp;
    vec3 trailSide = mix(
        normalize(vec3(-trailAlong.z, 0.0, trailAlong.x) + vec3(0.0001, 0.0, 0.0)),
        cross(trailAlong, uCameraForward),
        uBillboard
    );
    trailSide = length(trailSide) > 0.0001 ? normalize(trailSide) : fallbackRight;
    float widthTaper = mix(1.0, 0.15, float(segIdx) / 7.0);
    // 若多段历史尚未拉开（刚出生粒子），退化为头尾段保证短拖尾可见
    vec3 worldPos;
    float totalSpan = length(instanceTrail0 - instanceTrail7);
    if (totalSpan < 0.0001) {
        vec3 fallbackAxis = instanceTrail0 - instanceTail;
        float fbLen = length(fallbackAxis);
        vec3 fbAlong = fbLen > 0.0001 ? fallbackAxis / fbLen : fallbackUp;
        vec3 fbSide = mix(
            normalize(vec3(-fbAlong.z, 0.0, fbAlong.x) + vec3(0.0001, 0.0, 0.0)),
            cross(fbAlong, uCameraForward),
            uBillboard
        );
        fbSide = length(fbSide) > 0.0001 ? normalize(fbSide) : fallbackRight;
        worldPos = mix(instanceTrail0, instanceTail, uv.y) + fbSide * local.x * instanceSize;
    } else {
        worldPos = nodeP + trailSide * local.x * instanceSize * widthTaper;
    }
    float frames = max(1.0, uCols * uRows);
    float frame = mod(max(0.0, instanceFrame), frames);
    vec2 tile = vec2(1.0 / uCols, 1.0 / uRows);
    vec2 origin0 = vec2(mod(frame, uCols),
                        max(0.0, uRows - 1.0 - floor(frame / uCols))) * tile;
    vec2 tileUv = max(vec2(0.0), tile - 2.0 * uTexel);
    vUv = origin0 + uTexel + uv * tileUv;
    vUvNext = vUv;
    // 原版 VertexParticleTrail 不做精灵表交叉淡化
    vFrameBlend = 0.0;
    vColor = vec4(pow(max(instanceColor.rgb, vec3(1e-6)), vec3(2.2)), instanceColor.a);
    gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
}`;

const FRAGMENT_SHADER = `
uniform sampler2D uMap;
uniform float uUseTexture;
varying vec2 vUv;
varying vec2 vUvNext;
varying float vFrameBlend;
varying vec4 vColor;
void main() {
    vec4 texel = mix(vec4(1.0), mix(texture2D(uMap, vUv), texture2D(uMap, vUvNext), vFrameBlend), uUseTexture);
    vec4 outColor = texel * vColor;
    // 对齐原版 gfx/FX/particle.shader:195（抑制泛光：vColor.a *= 0.8）
    outColor.a *= 0.8;
    if (outColor.a < 0.01) discard;
    gl_FragColor = outColor;
}`;

function makeWhiteTexture(): THREE.Texture {
    const data = new Uint8Array([255, 255, 255, 255]);
    const texture = new THREE.DataTexture(data, 1, 1);
    texture.needsUpdate = true;
    return texture;
}

function makeTransparentTexture(): THREE.Texture {
    const data = new Uint8Array([0, 0, 0, 0]);
    const texture = new THREE.DataTexture(data, 1, 1);
    texture.needsUpdate = true;
    return texture;
}

function configureParticleTexture(texture: THREE.Texture, mipmaps = true): void {
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = mipmaps ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
}

/**
 * Half a texel in full-texture UV, the engine's `HalfPixelWH` (`gfx/FX/particle.shader:172-178`).
 * A 1×1 placeholder answers (0.5, 0.5); the real value is installed when the image loads.
 */
export function halfTexelOf(texture: THREE.Texture): THREE.Vector2 {
    const image = texture.image as { width?: number; height?: number } | undefined;
    return new THREE.Vector2(
        0.5 / Math.max(1, image?.width ?? 1),
        0.5 / Math.max(1, image?.height ?? 1),
    );
}

/** `ParticleAdditiveNoDepth` binds `DepthStencilNoZ`; every other particle effect depth-tests. */
export function usesNoDepth(shaderName: string | undefined): boolean {
    return (shaderName ?? '').toLowerCase().includes('nodepth');
}

function createGeometry(capacity: number, isTrail = false): Batch['geometry'] {
    const geometry = new THREE.InstancedBufferGeometry();
    if (isTrail) {
        // 8 个历史采样点组成 7 段连续三角带，uv.y 从 0（头部）到 1（尾部）
        const positions = new Float32Array(TRAIL_HISTORY_POINTS * 2 * 3);
        const uvs = new Float32Array(TRAIL_HISTORY_POINTS * 2 * 2);
        const indices: number[] = [];
        for (let k = 0; k < TRAIL_HISTORY_POINTS; k++) {
            const v = k / TRAIL_SEGMENTS;
            const pOff = k * 6;
            const uOff = k * 4;
            positions[pOff] = -0.5;
            positions[pOff + 1] = 0.5 - v;
            positions[pOff + 2] = 0;
            positions[pOff + 3] = 0.5;
            positions[pOff + 4] = 0.5 - v;
            positions[pOff + 5] = 0;
            uvs[uOff] = 0;
            uvs[uOff + 1] = v;
            uvs[uOff + 2] = 1;
            uvs[uOff + 3] = v;
            if (k < TRAIL_SEGMENTS) {
                const a = k * 2;
                const b = a + 1;
                const c = a + 2;
                const d = a + 3;
                indices.push(a, b, c, b, d, c);
            }
        }
        geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
        geometry.setIndex(indices);
        geometry.instanceCount = capacity;
        return geometry;
    }
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
        -0.5, -0.5, 0,
        0.5, -0.5, 0,
        0.5, 0.5, 0,
        -0.5, 0.5, 0,
    ]), 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([
        0, 1,
        1, 1,
        1, 0,
        0, 0,
    ]), 2));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    geometry.instanceCount = capacity;
    return geometry;
}

/**
 * 对齐原版 `gfx/FX/particle.shader:249-366` 的 Effect → BlendState 映射：
 * - `ParticlePreAlphaBlend*`：`SourceBlend = ONE`, `DestBlend = INV_SRC_ALPHA`
 * - `ParticleAlphaBlendTrail*`：原版实际绑定 `BlendStateAdditive`
 * - `ParticleAlphaBlend` / `ParticleAlphaBlendNoBillboard`：`SRC_ALPHA, INV_SRC_ALPHA`
 * - 其余（`ParticleAdditive*` / 缺省）：`SRC_ALPHA, ONE`
 */
export function particleBlendConfig(shaderName: string | undefined): {
    blending: THREE.Blending;
    blendSrc?: THREE.BlendingSrcFactor;
    blendDst?: THREE.BlendingDstFactor;
    blendEquation?: THREE.BlendingEquation;
    additive: boolean;
    premultiplied: boolean;
} {
    const shader = (shaderName ?? '').toLowerCase();
    if (shader.includes('prealpha')) {
        return {
            blending: THREE.CustomBlending,
            blendSrc: THREE.OneFactor,
            blendDst: THREE.OneMinusSrcAlphaFactor,
            blendEquation: THREE.AddEquation,
            additive: false,
            premultiplied: true,
        };
    }
    if (shader.includes('alphablend') && !shader.includes('trail')) {
        return {
            blending: THREE.NormalBlending,
            additive: false,
            premultiplied: false,
        };
    }
    return {
        blending: THREE.AdditiveBlending,
        additive: true,
        premultiplied: false,
    };
}

/**
 * `CParticleSortInstance::SortSystem` (dump 8448357): case 1 = camera-forward dot (`depth`),
 * case 2 = squared camera distance (`distance`), case 3 = particle age. The reader's default 0
 * means **no sort**; the function never invents one for non-additive systems.
 */
export function sortModeOf(subsystem: Subsystem): 'depth' | 'distance' | 'age' | null {
    const sort = subsystem.sort?.toLowerCase();
    return sort === 'depth' || sort === 'distance' || sort === 'age' ? sort : null;
}

export class ParticleRenderer {
    private readonly scene: THREE.Scene;
    private batches: Batch[] = [];
    private readonly loader = new THREE.TextureLoader();
    private readonly cameraPosition = new THREE.Vector3();
    private readonly cameraForward = new THREE.Vector3();
    private readonly transformedPosition = new THREE.Vector3();
    private readonly transformedTail = new THREE.Vector3();
    private readonly transformedRight = new THREE.Vector3();
    private readonly transformedUp = new THREE.Vector3();
    private readonly transformedScale = new THREE.Vector3(1, 1, 1);

    constructor(scene: THREE.Scene) {
        this.scene = scene;
    }

    setSystems(systems: ParticleSystemSim[], textures: Record<string, ParticleTexturePayload>): void {
        this.dispose();
        for (const system of systems) {
            this.batches.push(this.createBatch(system, textures));
        }
    }

    update(camera: THREE.Camera, localToWorld?: THREE.Matrix4): void {
        const elements = camera.matrixWorld.elements;
        const right = new THREE.Vector3(elements[0] ?? 1, elements[1] ?? 0, elements[2] ?? 0);
        const up = new THREE.Vector3(elements[4] ?? 0, elements[5] ?? 1, elements[6] ?? 0);
        const forward = new THREE.Vector3(-(elements[8] ?? 0), -(elements[9] ?? 0), -(elements[10] ?? 1));
        this.cameraPosition.setFromMatrixPosition(camera.matrixWorld);
        this.cameraForward.copy(forward);
        for (const batch of this.batches) {
            const buffer = batch.system.buffer;
            batch.geometry.instanceCount = buffer.count;
            this.copyInstanceData(batch, localToWorld, !batch.system.bakedIntoWorld);
            if (batch.isTrail) {
                if (batch.tailAttr) batch.tailAttr.needsUpdate = true;
                for (const attr of batch.trailAttrs) attr.needsUpdate = true;
            } else {
                if (batch.posAttr) batch.posAttr.needsUpdate = true;
                if (batch.rotAttr) batch.rotAttr.needsUpdate = true;
                if (batch.frameBlendAttr) batch.frameBlendAttr.needsUpdate = true;
                if (batch.rightAttr) batch.rightAttr.needsUpdate = true;
                if (batch.upAttr) batch.upAttr.needsUpdate = true;
            }
            batch.sizeAttr.needsUpdate = true;
            batch.colorAttr.needsUpdate = true;
            batch.frameAttr.needsUpdate = true;
            batch.material.uniforms.uCameraRight!.value.copy(right);
            batch.material.uniforms.uCameraUp!.value.copy(up);
            if (batch.material.uniforms.uCameraForward) {
                batch.material.uniforms.uCameraForward.value.copy(forward);
            }
        }
    }

    private copyInstanceData(batch: Batch, localToWorld?: THREE.Matrix4, applyPositions = true): void {
        const buffer = batch.system.buffer;
        const count = buffer.count;
        const sizeArray = batch.sizeAttr.array as Float32Array;
        const colorArray = batch.colorAttr.array as Float32Array;
        const frameArray = batch.frameAttr.array as Float32Array;

        if (!localToWorld && (!batch.sortMode || count <= 1)) {
            if (batch.isTrail) {
                if (batch.tailAttr) {
                    (batch.tailAttr.array as Float32Array).set(buffer.trailTails.subarray(0, count * 3));
                }
                for (let i = 0; i < count; i++) {
                    const hBase = i * TRAIL_HISTORY_POINTS * 3;
                    const o3 = i * 3;
                    for (let k = 0; k < TRAIL_HISTORY_POINTS; k++) {
                        const arr = batch.trailAttrs[k]!.array as Float32Array;
                        arr[o3] = buffer.trailHistory[hBase + k * 3]!;
                        arr[o3 + 1] = buffer.trailHistory[hBase + k * 3 + 1]!;
                        arr[o3 + 2] = buffer.trailHistory[hBase + k * 3 + 2]!;
                    }
                }
            } else {
                if (batch.posAttr) (batch.posAttr.array as Float32Array).set(buffer.positions.subarray(0, count * 3));
                if (batch.rotAttr) (batch.rotAttr.array as Float32Array).set(buffer.rotations.subarray(0, count));
                if (batch.frameBlendAttr) (batch.frameBlendAttr.array as Float32Array).set(buffer.frameBlends.subarray(0, count));
                if (batch.rightAttr) (batch.rightAttr.array as Float32Array).set(buffer.rights.subarray(0, count * 3));
                if (batch.upAttr) (batch.upAttr.array as Float32Array).set(buffer.ups.subarray(0, count * 3));
            }
            sizeArray.set(buffer.sizes.subarray(0, count));
            colorArray.set(buffer.colors.subarray(0, count * 4));
            frameArray.set(buffer.frames.subarray(0, count));
            return;
        }

        batch.sortOrder.length = count;
        if (batch.sortMode && count > 1) {
            batch.sortDepths.length = count;
            for (let i = 0; i < count; i++) {
                batch.sortOrder[i] = i;
                if (batch.sortMode === 'age') {
                    batch.sortDepths[i] = buffer.ages[i] ?? 0;
                    continue;
                }
                const offset = i * 3;
                this.transformedPosition.set(
                    buffer.positions[offset] ?? 0,
                    buffer.positions[offset + 1] ?? 0,
                    buffer.positions[offset + 2] ?? 0,
                );
                if (localToWorld && applyPositions) this.transformedPosition.applyMatrix4(localToWorld);
                const dx = this.transformedPosition.x - this.cameraPosition.x;
                const dy = this.transformedPosition.y - this.cameraPosition.y;
                const dz = this.transformedPosition.z - this.cameraPosition.z;
                batch.sortDepths[i] = batch.sortMode === 'depth'
                    ? dx * this.cameraForward.x + dy * this.cameraForward.y + dz * this.cameraForward.z
                    : dx * dx + dy * dy + dz * dz;
            }
            batch.sortOrder.sort((a, b) => {
                const da = batch.sortDepths[a] ?? 0;
                const db = batch.sortDepths[b] ?? 0;
                return batch.invertSort ? da - db : db - da;
            });
        } else {
            for (let i = 0; i < count; i++) batch.sortOrder[i] = i;
        }

        let sizeScale = 1;
        if (localToWorld) {
            this.transformedScale.setFromMatrixScale(localToWorld);
            sizeScale = Math.cbrt(Math.abs(this.transformedScale.x * this.transformedScale.y * this.transformedScale.z)) || 1;
        }

        for (let dst = 0; dst < count; dst++) {
            const src = batch.sortOrder[dst] ?? dst;
            const dst3 = dst * 3;
            const src3 = src * 3;
            const dst4 = dst * 4;
            const src4 = src * 4;
            if (batch.isTrail) {
                this.transformedTail.set(
                    buffer.trailTails[src3] ?? buffer.positions[src3] ?? 0,
                    buffer.trailTails[src3 + 1] ?? buffer.positions[src3 + 1] ?? 0,
                    buffer.trailTails[src3 + 2] ?? buffer.positions[src3 + 2] ?? 0,
                );
                if (localToWorld && applyPositions) {
                    this.transformedTail.applyMatrix4(localToWorld);
                }
                if (batch.tailAttr) {
                    const tailArray = batch.tailAttr.array as Float32Array;
                    tailArray[dst3] = this.transformedTail.x;
                    tailArray[dst3 + 1] = this.transformedTail.y;
                    tailArray[dst3 + 2] = this.transformedTail.z;
                }
                const hBase = src * TRAIL_HISTORY_POINTS * 3;
                for (let k = 0; k < TRAIL_HISTORY_POINTS; k++) {
                    this.transformedPosition.set(
                        buffer.trailHistory[hBase + k * 3] ?? 0,
                        buffer.trailHistory[hBase + k * 3 + 1] ?? 0,
                        buffer.trailHistory[hBase + k * 3 + 2] ?? 0,
                    );
                    if (localToWorld && applyPositions) this.transformedPosition.applyMatrix4(localToWorld);
                    const arr = batch.trailAttrs[k]!.array as Float32Array;
                    arr[dst3] = this.transformedPosition.x;
                    arr[dst3 + 1] = this.transformedPosition.y;
                    arr[dst3 + 2] = this.transformedPosition.z;
                }
            } else {
                this.transformedPosition.set(
                    buffer.positions[src3] ?? 0,
                    buffer.positions[src3 + 1] ?? 0,
                    buffer.positions[src3 + 2] ?? 0,
                );
                this.transformedRight.set(
                    buffer.rights[src3] ?? 1,
                    buffer.rights[src3 + 1] ?? 0,
                    buffer.rights[src3 + 2] ?? 0,
                );
                this.transformedUp.set(
                    buffer.ups[src3] ?? 0,
                    buffer.ups[src3 + 1] ?? 1,
                    buffer.ups[src3 + 2] ?? 0,
                );
                if (localToWorld) {
                    if (applyPositions) this.transformedPosition.applyMatrix4(localToWorld);
                    this.transformedRight.transformDirection(localToWorld);
                    this.transformedUp.transformDirection(localToWorld);
                }
                if (batch.posAttr) {
                    const posArray = batch.posAttr.array as Float32Array;
                    posArray[dst3] = this.transformedPosition.x;
                    posArray[dst3 + 1] = this.transformedPosition.y;
                    posArray[dst3 + 2] = this.transformedPosition.z;
                }
                if (batch.rotAttr) (batch.rotAttr.array as Float32Array)[dst] = buffer.rotations[src] ?? 0;
                if (batch.frameBlendAttr) (batch.frameBlendAttr.array as Float32Array)[dst] = buffer.frameBlends[src] ?? 0;
                if (batch.rightAttr) {
                    const rightArray = batch.rightAttr.array as Float32Array;
                    rightArray[dst3] = this.transformedRight.x;
                    rightArray[dst3 + 1] = this.transformedRight.y;
                    rightArray[dst3 + 2] = this.transformedRight.z;
                }
                if (batch.upAttr) {
                    const upArray = batch.upAttr.array as Float32Array;
                    upArray[dst3] = this.transformedUp.x;
                    upArray[dst3 + 1] = this.transformedUp.y;
                    upArray[dst3 + 2] = this.transformedUp.z;
                }
            }
            sizeArray[dst] = (buffer.sizes[src] ?? 1) * sizeScale;
            colorArray[dst4] = buffer.colors[src4] ?? 1;
            colorArray[dst4 + 1] = buffer.colors[src4 + 1] ?? 1;
            colorArray[dst4 + 2] = buffer.colors[src4 + 2] ?? 1;
            colorArray[dst4 + 3] = buffer.colors[src4 + 3] ?? 1;
            frameArray[dst] = buffer.frames[src] ?? 0;
        }
    }

    dispose(): void {
        for (const batch of this.batches) {
            batch.disposed = true;
            this.scene.remove(batch.mesh);
            batch.geometry.dispose();
            batch.material.dispose();
            batch.texture?.dispose();
        }
        this.batches = [];
    }

    private createBatch(system: ParticleSystemSim, textures: Record<string, ParticleTexturePayload>): Batch {
        const isTrail = !!system.subsystem.trail;
        const geometry = createGeometry(system.capacity, isTrail);
        const sizeAttr = new THREE.InstancedBufferAttribute(new Float32Array(system.capacity), 1);
        const colorAttr = new THREE.InstancedBufferAttribute(new Float32Array(system.capacity * 4), 4);
        const frameAttr = new THREE.InstancedBufferAttribute(new Float32Array(system.capacity), 1);
        let posAttr: THREE.InstancedBufferAttribute | undefined;
        let tailAttr: THREE.InstancedBufferAttribute | undefined;
        let rotAttr: THREE.InstancedBufferAttribute | undefined;
        let frameBlendAttr: THREE.InstancedBufferAttribute | undefined;
        let rightAttr: THREE.InstancedBufferAttribute | undefined;
        let upAttr: THREE.InstancedBufferAttribute | undefined;
        const trailAttrs: THREE.InstancedBufferAttribute[] = [];

        if (isTrail) {
            tailAttr = new THREE.InstancedBufferAttribute(new Float32Array(system.capacity * 3), 3);
            geometry.setAttribute('instanceTail', tailAttr);
            for (let k = 0; k < TRAIL_HISTORY_POINTS; k++) {
                const attr = new THREE.InstancedBufferAttribute(new Float32Array(system.capacity * 3), 3);
                trailAttrs.push(attr);
                geometry.setAttribute(`instanceTrail${k}`, attr);
            }
        } else {
            posAttr = new THREE.InstancedBufferAttribute(new Float32Array(system.capacity * 3), 3);
            rotAttr = new THREE.InstancedBufferAttribute(new Float32Array(system.capacity), 1);
            frameBlendAttr = new THREE.InstancedBufferAttribute(new Float32Array(system.capacity), 1);
            rightAttr = new THREE.InstancedBufferAttribute(new Float32Array(system.capacity * 3), 3);
            upAttr = new THREE.InstancedBufferAttribute(new Float32Array(system.capacity * 3), 3);
            geometry.setAttribute('instancePos', posAttr);
            geometry.setAttribute('instanceRot', rotAttr);
            geometry.setAttribute('instanceFrameBlend', frameBlendAttr);
            geometry.setAttribute('instanceRight', rightAttr);
            geometry.setAttribute('instanceUp', upAttr);
        }
        geometry.setAttribute('instanceSize', sizeAttr);
        geometry.setAttribute('instanceColor', colorAttr);
        geometry.setAttribute('instanceFrame', frameAttr);

        const expectedTexture = !!system.subsystem.texture?.file;
        const texturePayload = expectedTexture ? textures[system.subsystem.texture!.file] : undefined;
        const texture = expectedTexture ? makeTransparentTexture() : makeWhiteTexture();
        configureParticleTexture(texture, false);

        const cols = Math.max(1, system.subsystem.texture?.x ?? 1);
        const rows = Math.max(1, system.subsystem.texture?.y ?? 1);
        const shaderName = system.subsystem.texture?.shader?.toLowerCase() ?? '';
        const blendCfg = particleBlendConfig(shaderName);
        // `ParticleAdditiveNoDepth` is the one effect in `gfx/FX/particle.shader` that binds
        // `DepthStencilNoZ` (`DepthEnable = no`); the other effects test against the scene.
        const noDepth = usesNoDepth(shaderName);
        const uniforms: Record<string, THREE.IUniform> = {
            uMap: { value: texture },
            uUseTexture: { value: expectedTexture ? 1 : 0 },
            uCols: { value: cols },
            uRows: { value: rows },
            uTexel: { value: halfTexelOf(texture) },
            uCameraRight: { value: new THREE.Vector3(1, 0, 0) },
            uCameraUp: { value: new THREE.Vector3(0, 1, 0) },
            uBillboard: { value: system.subsystem.billboard === false ? 0 : 1 },
        };
        if (isTrail) {
            uniforms.uCameraForward = { value: new THREE.Vector3(0, 0, -1) };
        }
        const materialParams: THREE.ShaderMaterialParameters = {
            vertexShader: isTrail ? TRAIL_VERTEX_SHADER : QUAD_VERTEX_SHADER,
            fragmentShader: FRAGMENT_SHADER,
            transparent: true,
            depthTest: !noDepth,
            depthWrite: false,
            side: THREE.DoubleSide,
            blending: blendCfg.blending,
            premultipliedAlpha: blendCfg.premultiplied,
            uniforms,
        };
        if (blendCfg.blendSrc !== undefined) materialParams.blendSrc = blendCfg.blendSrc;
        if (blendCfg.blendDst !== undefined) materialParams.blendDst = blendCfg.blendDst;
        if (blendCfg.blendEquation !== undefined) materialParams.blendEquation = blendCfg.blendEquation;
        const material = new THREE.ShaderMaterial(materialParams);
        const mesh = new THREE.Mesh(geometry, material);
        mesh.frustumCulled = false;
        mesh.renderOrder = blendCfg.additive ? 20 : 10;
        this.scene.add(mesh);
        const batch: Batch = {
            system,
            isTrail,
            geometry,
            material,
            mesh,
            posAttr,
            tailAttr,
            trailAttrs,
            sizeAttr,
            rotAttr,
            colorAttr,
            frameAttr,
            frameBlendAttr,
            rightAttr,
            upAttr,
            sortOrder: [],
            sortDepths: [],
            sortMode: sortModeOf(system.subsystem),
            invertSort: system.subsystem.invert === true,
            disposed: false,
            texture,
        };
        if (texturePayload) {
            this.loader.load(texturePayload.dataUri, loadedTexture => {
                if (batch.disposed) {
                    loadedTexture.dispose();
                    return;
                }
                configureParticleTexture(loadedTexture);
                batch.texture?.dispose();
                batch.texture = loadedTexture;
                batch.material.uniforms.uMap!.value = loadedTexture;
                batch.material.uniforms.uUseTexture!.value = 1;
                batch.material.uniforms.uTexel!.value = halfTexelOf(loadedTexture);
            }, undefined, () => {
                if (!batch.disposed) {
                    batch.material.uniforms.uUseTexture!.value = 1;
                }
            });
        }
        return batch;
    }
}
