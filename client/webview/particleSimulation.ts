import type { AnimatedValue, AnimationCurve, Force, ParticleEffect, Scalar, Subsystem } from './particleTypes';
import { isRange } from './particleTypes';
import { sampleEngineCurve } from './curveEditor';
import * as THREE from 'three';

export const TRAIL_HISTORY_POINTS = 8;

export interface ParticleInstanceData {
    count: number;
    positions: Float32Array;
    trailTails: Float32Array;
    /** 仅 `trail = true` 系统填充：每个实例保留 `TRAIL_HISTORY_POINTS` 个历史三维坐标（最新在索引 0） */
    trailHistory: Float32Array;
    sizes: Float32Array;
    rotations: Float32Array;
    rights: Float32Array;
    ups: Float32Array;
    colors: Float32Array;
    /** Whole sprite-sheet tile index per instance. */
    frames: Float32Array;
    /** Cross-fade weight from {@link frames} into the next tile, per instance. */
    frameBlends: Float32Array;
    /** Particle age in seconds, for the engine's `sort = age` comparator. */
    ages: Float32Array;
}

interface ForceMap {
    [name: string]: Force;
}

interface AnimationSampleContext {
    lifeProgress: number;
    particleAge: number;
    lifeSeconds: number;
    systemAge: number;
}

// 对齐 4.6 引擎 ApplyForces case 3（F -= velocity * amount，无额外倍率）
const FRICTION_RESPONSE_SCALE = 1.0;
const DEFAULT_MAX_AMOUNT = 100;
const MAX_CHILD_DEPTH = 8;

// 确定性 3D 梯度噪声表，对齐 SParticleTurbulence::Turbulence（偏移 (31.416,-47.853,12.793) / (-113.408,-185.31,-233.145)）
const TURB_PERM = new Uint8Array(256);
const TURB_GRAD = new Float32Array(256 * 3);
(() => {
    for (let i = 0; i < 256; i++) TURB_PERM[i] = i;
    let s = 0x5f3759df >>> 0;
    for (let i = 255; i > 0; i--) {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        const j = s % (i + 1);
        const tmp = TURB_PERM[i]!;
        TURB_PERM[i] = TURB_PERM[j]!;
        TURB_PERM[j] = tmp;
    }
    for (let i = 0; i < 256; i++) {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        const gx = (s / 4294967296) * 2 - 1;
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        const gy = (s / 4294967296) * 2 - 1;
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        const gz = (s / 4294967296) * 2 - 1;
        const len = Math.hypot(gx, gy, gz) || 1;
        TURB_GRAD[i * 3] = gx / len;
        TURB_GRAD[i * 3 + 1] = gy / len;
        TURB_GRAD[i * 3 + 2] = gz / len;
    }
})();

function turbGradDot(ix: number, iy: number, iz: number, fx: number, fy: number, fz: number): number {
    const p0 = TURB_PERM[ix & 255]!;
    const p1 = TURB_PERM[(p0 + (iy & 255)) & 255]!;
    const p2 = TURB_PERM[(p1 + (iz & 255)) & 255]!;
    const o = p2 * 3;
    return TURB_GRAD[o]! * fx + TURB_GRAD[o + 1]! * fy + TURB_GRAD[o + 2]! * fz;
}

function turbNoise3(x: number, y: number, z: number): number {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const iz = Math.floor(z);
    const fx = x - ix;
    const fy = y - iy;
    const fz = z - iz;
    const c000 = turbGradDot(ix, iy, iz, fx, fy, fz);
    const c100 = turbGradDot(ix + 1, iy, iz, fx - 1, fy, fz);
    const c010 = turbGradDot(ix, iy + 1, iz, fx, fy - 1, fz);
    const c110 = turbGradDot(ix + 1, iy + 1, iz, fx - 1, fy - 1, fz);
    const c001 = turbGradDot(ix, iy, iz + 1, fx, fy, fz - 1);
    const c101 = turbGradDot(ix + 1, iy, iz + 1, fx - 1, fy, fz - 1);
    const c011 = turbGradDot(ix, iy + 1, iz + 1, fx, fy - 1, fz - 1);
    const c111 = turbGradDot(ix + 1, iy + 1, iz + 1, fx - 1, fy - 1, fz - 1);
    const x00 = c000 + (c100 - c000) * fx;
    const x10 = c010 + (c110 - c010) * fx;
    const x01 = c001 + (c101 - c001) * fx;
    const x11 = c011 + (c111 - c011) * fx;
    const y0 = x00 + (x10 - x00) * fy;
    const y1 = x01 + (x11 - x01) * fy;
    return y0 + (y1 - y0) * fz;
}

function sampleTurbulenceVector(x: number, y: number, z: number, timeOffset: number, divisionScale = 1.0): [number, number, number] {
    const sx = x * divisionScale + timeOffset;
    const sy = y * divisionScale + timeOffset;
    const sz = z * divisionScale + timeOffset;
    const vx = turbNoise3(sx, sy, sz);
    const vy = turbNoise3(sy + 31.416, sz - 47.853, sx + 12.793);
    const vz = turbNoise3(sz - 233.145, sx - 113.408, sy - 185.31);
    const len = Math.hypot(vx, vy, vz);
    if (len <= 1e-6) return [0, 0, 0];
    return [vx / len, vy / len, vz / len];
}

function scalarValueAt(
    value: Scalar | undefined,
    fallback: number,
    progress: number,
    seed: number,
    curves: Map<string, AnimationCurve>,
    context?: AnimationSampleContext,
): number {
    if (!value) return fallback;
    if (isRange(value)) {
        const base = animatedValue(value.a, progress, curves, context);
        if (value.extras && value.extras.length > 0) {
            // 原版极少数 3-4 值区间（如 `{ a b c }`）：按全部候选值的数值包络均匀采样
            let minV = base;
            let maxV = animatedValue(value.b, progress, curves, context);
            if (maxV < minV) { const tmp = minV; minV = maxV; maxV = tmp; }
            for (const extra of value.extras) {
                const ev = animatedValue(extra, progress, curves, context);
                if (ev < minV) minV = ev;
                if (ev > maxV) maxV = ev;
            }
            return minV + seeded(seed, 11) * (maxV - minV);
        }
        const variance = Math.abs(animatedValue(value.b, progress, curves, context));
        return base + (seeded(seed, 11) * 2 - 1) * variance;
    }
    return animatedValue(value, progress, curves, context);
}

function animatedValue(value: AnimatedValue, progress: number, curves: Map<string, AnimationCurve>, context?: AnimationSampleContext): number {
    // 对齐反编译 EvaluateCurves（stellaris_4.6_source.cpp:8663721）：先求基础值与主曲线，再按顺序叠加 suffixes 多条曲线
    const primaryCurve = value.raw && !isNumericCellText(value.raw) ? curves.get(value.raw) : undefined;
    let current = primaryCurve
        ? animationCurveValue(primaryCurve, 0, progress, context)
        : value.value;
    if (!primaryCurve && value.curve) {
        const curve = curves.get(value.curve);
        if (curve) current = animationCurveValue(curve, current, progress, context);
    }
    if (value.suffixes && value.suffixes.length > 0) {
        for (const suffixName of value.suffixes) {
            const extraCurve = curves.get(suffixName);
            if (extraCurve) current = animationCurveValue(extraCurve, current, progress, context);
        }
    }
    return current;
}

function isNumericCellText(text: string): boolean {
    return /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?%?$/i.test(text.trim());
}

/**
 * 对齐 4.6 引擎 `EvaluateCurves`：
 * - `ADD` (0): `base + curveVal`
 * - `MUL` (1): `base * curveVal`
 * - `ABS` (2): `curveVal`
 */
function animationCurveValue(curve: AnimationCurve, baseValue: number, progress: number, context?: AnimationSampleContext): number {
    const rawCurveValue = rawAnimationCurveValue(curve, progress, context);
    const op = curve.op.toUpperCase();
    const mapped = curve.minValue + (curve.maxValue - curve.minValue) * rawCurveValue;
    if (op === 'MUL') return baseValue * mapped;
    if (op === 'ADD') return baseValue + mapped;
    // ABS（或未知 op 的兜底）：直接以映射值覆写
    return mapped;
}

function rawAnimationCurveValue(curve: AnimationCurve, progress: number, context?: AnimationSampleContext): number {
    let sourceTime = animationSourceTime(curve, progress, context);
    const duration = curve.duration > 0 ? curve.duration : 1;
    const end = curve.start + duration;
    // 对齐 EvaluateCurves / CalculateCurveTimeData：repeat 按 end 取模（fmod(t, end)）
    if (curve.repeat && end > 0 && sourceTime >= 0) {
        sourceTime = sourceTime % end;
    }
    const localT = Math.max(0, Math.min(1, (sourceTime - curve.start) / duration));
    return sampleEngineCurve(curve.points, localT);
}

function animationSourceTime(curve: AnimationCurve, progress: number, context?: AnimationSampleContext): number {
    if (!context) return progress;
    switch (curve.time.toLowerCase()) {
        case 'system':
            return context.systemAge;
        case 'life_abs':
            return context.particleAge;
        case 'spawn':
            return Math.max(0, context.systemAge - context.particleAge);
        case 'life':
        default:
            return context.lifeProgress;
    }
}

function seeded(seed: number, salt: number): number {
    let value = (seed + 0x9e3779b9 + salt * 2654435761) >>> 0;
    value ^= value << 13;
    value ^= value >>> 17;
    value ^= value << 5;
    return ((value >>> 0) % 10000) / 10000;
}

function degToRad(value: number): number {
    return value * Math.PI / 180;
}

function clamp01(value: number): number {
    return Math.max(0, Math.min(1, value));
}

function rangeMagnitude(value: Scalar | undefined, progress: number, curves: Map<string, AnimationCurve>, context?: AnimationSampleContext): number {
    if (!value || !isRange(value)) return 0;
    const values = [value.b, ...(value.extras ?? [])];
    return values.reduce((max, item) => Math.max(max, Math.abs(animatedValue(item, progress, curves, context))), 0);
}

function directionFromYawPitch(yawDeg: number, pitchDeg: number): [number, number, number] {
    const yaw = degToRad(yawDeg);
    const pitch = degToRad(pitchDeg);
    const cp = Math.cos(pitch);
    return [Math.sin(yaw) * cp, Math.sin(pitch), Math.cos(yaw) * cp];
}

function assetVectorToWorld(vector: [number, number, number]): [number, number, number] {
    // Stellaris particle local X uses negative values for the muzzle-forward axis.
    return [vector[2], vector[1], -vector[0]];
}

function normalize3(vector: [number, number, number], fallback: [number, number, number] = [0, 1, 0]): [number, number, number] {
    const length = Math.hypot(vector[0], vector[1], vector[2]);
    if (length <= 0.00001) return fallback;
    return [vector[0] / length, vector[1] / length, vector[2] / length];
}

function rotateYawVector(vector: [number, number, number], yawDeg: number): [number, number, number] {
    const yaw = degToRad(yawDeg);
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    return [
        vector[0] * c + vector[2] * s,
        vector[1],
        -vector[0] * s + vector[2] * c,
    ];
}

function cross3(a: [number, number, number], b: [number, number, number]): [number, number, number] {
    return [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ];
}

function forceReferenceNames(value: string | undefined): string[] {
    return (value ?? '')
        .split(',')
        .map(name => name.trim().replace(/^"|"$/g, ''))
        .filter(Boolean);
}

function makeBuffer(capacity: number, hasTrail = false): ParticleInstanceData {
    return {
        count: 0,
        positions: new Float32Array(capacity * 3),
        trailTails: new Float32Array(capacity * 3),
        trailHistory: new Float32Array(hasTrail ? capacity * TRAIL_HISTORY_POINTS * 3 : 0),
        sizes: new Float32Array(capacity),
        rotations: new Float32Array(capacity),
        rights: new Float32Array(capacity * 3),
        ups: new Float32Array(capacity * 3),
        colors: new Float32Array(capacity * 4),
        frames: new Float32Array(capacity),
        frameBlends: new Float32Array(capacity),
        ages: new Float32Array(capacity),
    };
}

/**
 * The engine's animated sprite-sheet branch (`InternalParticleUpdateInstance`, dump 8433202-8433216):
 * `frame = xTiles * yTiles * lifeProgress * spritesheet_animation_loop`. The integer part is the
 * current tile and the fraction is the shader's cross-fade weight into the next tile
 * (`gfx/FX/particle.shader:158-199`). `loop` is therefore cycles per particle lifetime, not seconds:
 * the default 1.0 plays one sheet cycle over the particle's life.
 */
export function animatedSheetFrame(progress: number, frameCount: number, loop: number): { frame: number; blend: number } {
    if (frameCount <= 1) return { frame: 0, blend: 0 };
    const position = frameCount * progress * Math.max(0, loop);
    const whole = Math.floor(position);
    return {
        frame: ((whole % frameCount) + frameCount) % frameCount,
        blend: position - whole,
    };
}

/**
 * The `billboard = no` sprite basis in the simulation frame.
 *
 * At zero angles `right` is `(+1, 0, 0)`. `SIMULATION_TO_ATTACHMENT_BASIS` (`diag(-1, 1, -1)`)
 * flips it to `(-1, 0, 0)` for the renderer; the two signs are a pair. Negating one without the
 * other mirrors one-sided sprites -- the arkship catapult's `dyson_cannon_charging_beam.dds` is the
 * case that found this. `client/test/unit/particleOrientation.test.ts` pins the attached U axis.
 *
 * The three output vectors must be distinct. Callers pass reusable vectors because this runs once
 * per live particle per frame and must not allocate in that hot path.
 */
export function writeBillboardAxis(
    yawDeg: number,
    pitchDeg: number,
    rollDeg: number,
    right: THREE.Vector3,
    up: THREE.Vector3,
    normal: THREE.Vector3,
): void {
    const yaw = degToRad(yawDeg);
    const pitch = degToRad(pitchDeg);
    const roll = degToRad(rollDeg);

    right.set(Math.cos(yaw), 0, -Math.sin(yaw)).normalize();
    up.set(0, 1, 0).applyAxisAngle(right, pitch).normalize();
    normal.crossVectors(right, up).normalize();
    if (Math.abs(roll) > 0.00001) {
        right.applyAxisAngle(normal, roll).normalize();
        up.applyAxisAngle(normal, roll).normalize();
    }
}

interface ParentAnchors {
    /** `3*i .. 3*i+2` is slot `i`'s position in the child's frame. */
    readonly positions: Float32Array;
    readonly active: boolean[];
    /** Bumped when a slot is reused, so a child does not follow the new occupant. */
    readonly generations: Uint32Array;
    readonly slots: number;
}

const CHILD_PARENT_SLOTS = 16;

export class ParticleSystemSim {
    readonly subsystem: Subsystem;
    readonly capacity: number;
    readonly buffer: ParticleInstanceData;

    private readonly curves: Map<string, AnimationCurve>;
    private readonly forces: ForceMap;
    private readonly active: boolean[];
    private readonly age: Float32Array;
    private readonly life: Float32Array;
    private readonly seed: Uint32Array;
    private readonly px: Float32Array;
    private readonly py: Float32Array;
    private readonly pz: Float32Array;
    private readonly prevPx: Float32Array;
    private readonly prevPy: Float32Array;
    private readonly prevPz: Float32Array;
    /** 环形历史轨迹缓存（仅 `trail = true` 时分配，避免拖尾退化为单段直线） */
    private readonly historyPos: Float32Array;
    private readonly vx: Float32Array;
    private readonly vy: Float32Array;
    private readonly vz: Float32Array;
    private readonly rot: Float32Array;
    private readonly rotSpeed: Float32Array;
    private readonly orientationRight = new THREE.Vector3();
    private readonly orientationUp = new THREE.Vector3();
    private readonly orientationNormal = new THREE.Vector3();
    private readonly spatialScale: number;
    /** Parent particles this system emits from, or null for a top-level subsystem. */
    readonly parentAnchors: ParentAnchors | null;
    /** `local_space = yes` on a child: its particles ride the parent they were born from. */
    private readonly rigidToParent: boolean;
    readonly children: ParticleSystemSim[] = [];
    private parentCursor = 0;
    private readonly owner: Int32Array;
    private readonly ownerGeneration: Uint32Array;
    private readonly anchorX: Float32Array;
    private readonly anchorY: Float32Array;
    private readonly anchorZ: Float32Array;
    /** Bumped whenever a slot is reused. */
    private readonly slotGeneration: Uint32Array;
    private anchorPositions: Float32Array;
    /**
     * `local_space = yes` keeps particles in the effect frame; everything else is baked into world
     * at spawn. Null keeps the simulation in the effect frame (standalone particle editor).
     */
    spawnTransform: THREE.Matrix4 | null = null;
    private readonly bakedLinear = new THREE.Matrix4();
    private readonly inverseBake = new THREE.Matrix4();
    private readonly scratchBakeVector = new THREE.Vector3();
    private readonly scratchAnchor = new THREE.Vector3();
    private readonly scratchBakeScale = new THREE.Vector3();
    private bakedScale = 1;
    private readonly prevEmitterPos = new THREE.Vector3();
    private readonly currEmitterPos = new THREE.Vector3();
    private hasPrevEmitterPos = false;
    private readonly emitterRotMatrix = new THREE.Matrix3();
    private systemAge = 0;
    private pulseTimer = 0;
    private pulseEmitting = true;
    private emissionAcc = 0;
    private burstDone = false;

    constructor(
        subsystem: Subsystem,
        animations: AnimationCurve[],
        forces: Force[],
        spatialScale = 1,
        parentAnchors: ParentAnchors | null = null,
        capacityOverride?: number,
    ) {
        this.subsystem = subsystem;
        // 对齐 ParticleGetDefaultSubsystem（max_amount 默认 100）及 SetupParticleSubsystems（hide 置 0）
        // 注：原版全部 gfx/particles/*.asset 中 slave_particles 均为 0，4.6 反编译源码亦无独立运行分支，保留字段仅兼容序列化
        const rawCapacity = subsystem.hide ? 0 : (capacityOverride ?? subsystem.maxAmount ?? DEFAULT_MAX_AMOUNT);
        this.capacity = Math.max(1, Math.min(2048, rawCapacity || 1));
        this.buffer = makeBuffer(this.capacity, !!subsystem.trail);
        this.spatialScale = Math.max(0.001, Math.abs(spatialScale));
        this.parentAnchors = parentAnchors;
        this.rigidToParent = parentAnchors !== null && subsystem.localSpace === true;
        this.owner = new Int32Array(this.capacity).fill(-1);
        this.ownerGeneration = new Uint32Array(this.capacity);
        this.anchorX = new Float32Array(this.capacity);
        this.anchorY = new Float32Array(this.capacity);
        this.anchorZ = new Float32Array(this.capacity);
        this.slotGeneration = new Uint32Array(this.capacity);
        this.anchorPositions = new Float32Array(this.capacity * 3);
        this.curves = new Map(animations.map(curve => [curve.name, curve]));
        this.forces = Object.fromEntries(forces.map(force => [force.name, force]));
        this.active = new Array<boolean>(this.capacity).fill(false);
        this.age = new Float32Array(this.capacity);
        this.life = new Float32Array(this.capacity);
        this.seed = new Uint32Array(this.capacity);
        this.px = new Float32Array(this.capacity);
        this.py = new Float32Array(this.capacity);
        this.pz = new Float32Array(this.capacity);
        this.prevPx = new Float32Array(this.capacity);
        this.prevPy = new Float32Array(this.capacity);
        this.prevPz = new Float32Array(this.capacity);
        this.historyPos = new Float32Array(subsystem.trail ? this.capacity * TRAIL_HISTORY_POINTS * 3 : 0);
        this.vx = new Float32Array(this.capacity);
        this.vy = new Float32Array(this.capacity);
        this.vz = new Float32Array(this.capacity);
        this.rot = new Float32Array(this.capacity);
        this.rotSpeed = new Float32Array(this.capacity);
        this.reset();
    }

    /** This system's live particles, as its child systems see them. */
    anchorsForChildren(): ParentAnchors {
        return {
            positions: this.anchorPositions,
            active: this.active,
            generations: this.slotGeneration,
            slots: this.capacity,
        };
    }

    private captureAnchorPositions(): void {
        // Child systems store their particles in the effect frame, because the renderer applies the
        // current attachment matrix to them. A non-local parent has already baked its own particles
        // into world space, so hand its children the inverse-transformed (effect-local) position;
        // otherwise every child would receive the attachment a second time.
        const baked = this.bakedIntoWorld;
        for (let i = 0; i < this.capacity; i++) {
            if (!this.active[i]) continue;
            this.scratchAnchor.set(this.px[i] ?? 0, this.py[i] ?? 0, this.pz[i] ?? 0);
            if (baked) this.scratchAnchor.applyMatrix4(this.inverseBake);
            this.anchorPositions[i * 3] = this.scratchAnchor.x;
            this.anchorPositions[i * 3 + 1] = this.scratchAnchor.y;
            this.anchorPositions[i * 3 + 2] = this.scratchAnchor.z;
        }
    }

    /** The engine gives every live parent particle its own child emitters. */
    private emitterCount(): number {
        const anchors = this.parentAnchors;
        if (!anchors) return 1;
        let live = 0;
        for (let i = 0; i < anchors.slots; i++) live += anchors.active[i] ? 1 : 0;
        return live;
    }

    /** Round-robin over live parent slots, so consecutive children spread across parents. */
    private nextLiveParentSlot(): number {
        const anchors = this.parentAnchors;
        if (!anchors) return -1;
        for (let step = 0; step < anchors.slots; step++) {
            this.parentCursor = (this.parentCursor + 1) % anchors.slots;
            if (anchors.active[this.parentCursor]) return this.parentCursor;
        }
        return -1;
    }

    /** True when particles are stored in world space rather than the effect's frame. */
    get bakedIntoWorld(): boolean {
        return !this.parentAnchors && this.subsystem.localSpace !== true && this.spawnTransform !== null;
    }

    private refreshBakedTransform(): void {
        if (!this.bakedIntoWorld) {
            this.bakedScale = 1;
            return;
        }
        const matrix = this.spawnTransform!;
        this.bakedLinear.copy(matrix).setPosition(0, 0, 0);
        this.inverseBake.copy(matrix).invert();
        this.scratchBakeScale.setFromMatrixScale(matrix);
        this.bakedScale = Math.cbrt(Math.abs(
            this.scratchBakeScale.x * this.scratchBakeScale.y * this.scratchBakeScale.z,
        )) || 1;
    }

    reset(): void {
        this.systemAge = 0;
        this.pulseTimer = 0;
        this.pulseEmitting = true;
        // 对齐 InitSubsystemData：emission > 0 时初始累加器为 1，确保首帧立即发射
        const initialEmission = scalarValueAt(this.subsystem.emission, 0, 0, 7, this.curves);
        this.emissionAcc = initialEmission > 0 ? 1 : 0;
        this.burstDone = false;
        this.hasPrevEmitterPos = false;
        this.parentCursor = 0;
        this.active.fill(false);
        this.buffer.count = 0;
        this.owner.fill(-1);
        this.ownerGeneration.fill(0);
        this.anchorX.fill(0);
        this.anchorY.fill(0);
        this.anchorZ.fill(0);
        this.slotGeneration.fill(0);
        this.anchorPositions.fill(0);
        for (const child of this.children) child.reset();
    }

    update(dt: number): void {
        const step = Math.min(0.05, Math.max(0, dt));
        this.refreshBakedTransform();
        if (this.bakedIntoWorld && this.spawnTransform) {
            this.currEmitterPos.setFromMatrixPosition(this.spawnTransform);
            if (!this.hasPrevEmitterPos) {
                this.prevEmitterPos.copy(this.currEmitterPos);
                this.hasPrevEmitterPos = true;
            }
        }
        this.systemAge += step;
        this.spawn(step);
        this.integrate(step);
        this.writeInstances();
        this.captureAnchorPositions();
        if (this.bakedIntoWorld) this.prevEmitterPos.copy(this.currEmitterPos);
        for (const child of this.children) child.update(step);
    }

    private spawn(dt: number): void {
        if (this.subsystem.hide) return;
        const systemContext: AnimationSampleContext = {
            lifeProgress: 0,
            particleAge: 0,
            lifeSeconds: 1,
            systemAge: this.systemAge,
        };
        const start = scalarValueAt(this.subsystem.start, 0, 0, 3, this.curves, systemContext);
        if (this.systemAge < start) return;
        const duration = scalarValueAt(this.subsystem.duration, -1, 0, 4, this.curves, systemContext);
        const emission = scalarValueAt(this.subsystem.emission, duration === 0 ? this.capacity : 24, 0, 7, this.curves, systemContext);
        if (duration === 0) {
            if (this.burstDone) return;
            this.burstDone = true;
            const burst = Math.max(1, Math.round(emission)) * this.emitterCount();
            const count = Math.min(this.capacity, burst);
            for (let i = 0; i < count; i++) this.spawnOne(count > 1 ? i / count : 0);
            return;
        }
        if (duration >= 0 && this.systemAge > start + duration) return;

        // 对齐 InternalUpdateSubsystem：仅当 duration < 0（无限持续）且脉冲持续/静默均 > 0 时启用状态机
        const pulseDuration = scalarValueAt(this.subsystem.emissionPulseDuration, 0, 0, 5, this.curves, systemContext);
        const pulseSilence = scalarValueAt(this.subsystem.emissionPulseSilence, 0, 0, 6, this.curves, systemContext);
        if (duration < 0 && pulseDuration > 0 && pulseSilence > 0) {
            this.pulseTimer += dt;
            if (this.pulseEmitting) {
                if (this.pulseTimer > pulseDuration) {
                    this.pulseEmitting = false;
                    this.pulseTimer = 0;
                }
            } else if (this.pulseTimer > pulseSilence) {
                this.pulseEmitting = true;
                this.pulseTimer = 0;
            }
            if (!this.pulseEmitting) return;
        }

        this.emissionAcc += Math.max(0, emission) * dt * this.emitterCount();
        const count = Math.min(64, Math.floor(this.emissionAcc));
        this.emissionAcc -= count;
        for (let i = 0; i < count; i++) this.spawnOne(count > 1 ? i / count : 0);
    }

    private computeEmitterRotation(yawDeg: number, pitchDeg: number): void {
        // 对齐 SpawnParticles：发射器 yaw/pitch 同时旋转发射偏移与粒子初始速度
        const yaw = degToRad(yawDeg);
        const pitch = degToRad(pitchDeg);
        const cy = Math.cos(yaw);
        const sy = Math.sin(yaw);
        const cp = Math.cos(pitch);
        const sp = Math.sin(pitch);
        // R = Ry(yaw) * Rx(-pitch)，确保 (0,0,1) 映射到 directionFromYawPitch(yaw, pitch)
        this.emitterRotMatrix.set(
            cy, sy * sp, sy * cp,
            0, cp, -sp,
            -sy, cy * sp, cy * cp,
        );
    }

    private spawnOne(spawnLerp = 0): void {
        const index = this.active.findIndex(value => !value);
        if (index < 0) return;
        // A child with no live parent has nothing to emit from.
        const ownerSlot = this.parentAnchors ? this.nextLiveParentSlot() : -1;
        if (this.parentAnchors && ownerSlot < 0) return;
        const seed = ((index + 1) * 2654435761 + Math.floor(this.systemAge * 1000)) >>> 0;
        this.active[index] = true;
        this.seed[index] = seed;
        this.age[index] = 0;
        this.owner[index] = ownerSlot;
        this.ownerGeneration[index] = ownerSlot >= 0 ? (this.parentAnchors?.generations[ownerSlot] ?? 0) : 0;
        this.slotGeneration[index] = (this.slotGeneration[index] ?? 0) + 1;
        const systemContext: AnimationSampleContext = {
            lifeProgress: 0,
            particleAge: 0,
            lifeSeconds: 1,
            systemAge: this.systemAge,
        };
        this.life[index] = Math.max(0.05, scalarValueAt(this.subsystem.life, 1, 0, seed, this.curves, systemContext));
        const spawnContext: AnimationSampleContext = {
            ...systemContext,
            lifeSeconds: this.life[index] ?? 1,
        };

        const emitterYaw = scalarValueAt(this.subsystem.emitterYaw, 0, 0, seed + 2, this.curves, spawnContext);
        const emitterPitch = scalarValueAt(this.subsystem.emitterPitch, 0, 0, seed + 4, this.curves, spawnContext);
        this.computeEmitterRotation(emitterYaw, emitterPitch);

        const pos = this.initialPosition(seed, spawnContext);
        let px = pos[0];
        let py = pos[1];
        let pz = pos[2];

        const velYaw = scalarValueAt(this.subsystem.velocityYaw, 0, 0, seed + 1, this.curves, spawnContext);
        const velPitch = scalarValueAt(this.subsystem.velocityPitch, 0, 0, seed + 3, this.curves, spawnContext);
        const localDir = directionFromYawPitch(velYaw, velPitch);
        this.scratchBakeVector.set(localDir[0], localDir[1], localDir[2]).applyMatrix3(this.emitterRotMatrix);
        const speed = scalarValueAt(this.subsystem.velocity, 1, 0, seed + 5, this.curves, spawnContext) * this.spatialScale;
        let vx = this.scratchBakeVector.x * speed;
        let vy = this.scratchBakeVector.y * speed;
        let vz = this.scratchBakeVector.z * speed;
        if (this.bakedIntoWorld) {
            // 对齐 SpawnParticles：同帧多粒子在上一帧与当前帧发射器位置间线性插值
            this.scratchBakeVector.set(px, py, pz).applyMatrix4(this.bakedLinear);
            px = this.scratchBakeVector.x + this.prevEmitterPos.x + (this.currEmitterPos.x - this.prevEmitterPos.x) * spawnLerp;
            py = this.scratchBakeVector.y + this.prevEmitterPos.y + (this.currEmitterPos.y - this.prevEmitterPos.y) * spawnLerp;
            pz = this.scratchBakeVector.z + this.prevEmitterPos.z + (this.currEmitterPos.z - this.prevEmitterPos.z) * spawnLerp;
            this.scratchBakeVector.set(vx, vy, vz).applyMatrix4(this.bakedLinear);
            vx = this.scratchBakeVector.x;
            vy = this.scratchBakeVector.y;
            vz = this.scratchBakeVector.z;
        } else if (this.parentAnchors && this.subsystem.localSpace !== true) {
            // A non-local child is placed at its parent's current position and then travels on its own.
            const anchors = this.parentAnchors;
            px += anchors.positions[ownerSlot * 3] ?? 0;
            py += anchors.positions[ownerSlot * 3 + 1] ?? 0;
            pz += anchors.positions[ownerSlot * 3 + 2] ?? 0;
        }
        this.px[index] = px;
        this.py[index] = py;
        this.pz[index] = pz;
        this.prevPx[index] = px;
        this.prevPy[index] = py;
        this.prevPz[index] = pz;
        if (this.subsystem.trail) {
            const base = index * TRAIL_HISTORY_POINTS * 3;
            for (let k = 0; k < TRAIL_HISTORY_POINTS; k++) {
                this.historyPos[base + k * 3] = px;
                this.historyPos[base + k * 3 + 1] = py;
                this.historyPos[base + k * 3 + 2] = pz;
            }
        }
        this.vx[index] = vx;
        this.vy[index] = vy;
        this.vz[index] = vz;
        this.anchorX[index] = this.parentAnchors ? (this.parentAnchors.positions[ownerSlot * 3] ?? 0) : 0;
        this.anchorY[index] = this.parentAnchors ? (this.parentAnchors.positions[ownerSlot * 3 + 1] ?? 0) : 0;
        this.anchorZ[index] = this.parentAnchors ? (this.parentAnchors.positions[ownerSlot * 3 + 2] ?? 0) : 0;
        this.rot[index] = degToRad(scalarValueAt(this.subsystem.rotation, 0, 0, seed + 6, this.curves, spawnContext));
        this.rotSpeed[index] = degToRad(scalarValueAt(this.subsystem.rotationSpeed, 0, 0, seed + 7, this.curves, spawnContext));
    }

    private initialPosition(seed: number, context: AnimationSampleContext): [number, number, number] {
        const base = assetVectorToWorld([
            scalarValueAt(this.subsystem.position?.x, 0, 0, seed + 10, this.curves, context) * this.spatialScale,
            scalarValueAt(this.subsystem.position?.y, 0, 0, seed + 11, this.curves, context) * this.spatialScale,
            scalarValueAt(this.subsystem.position?.z, 0, 0, seed + 12, this.curves, context) * this.spatialScale,
        ]);
        const emitterType = (this.subsystem.emitterType ?? 'point').toLowerCase();
        let ox = 0;
        let oy = 0;
        let oz = 0;
        if (emitterType === 'box') {
            oz = scalarValueAt(this.subsystem.boxEmitterX, 0, 0, seed + 13, this.curves, context) * this.spatialScale * (seeded(seed, 14) * 2 - 1);
            oy = scalarValueAt(this.subsystem.boxEmitterY, 0, 0, seed + 15, this.curves, context) * this.spatialScale * (seeded(seed, 16) * 2 - 1);
            ox = scalarValueAt(this.subsystem.boxEmitterZ, 0, 0, seed + 17, this.curves, context) * this.spatialScale * (seeded(seed, 18) * 2 - 1);
        } else if (emitterType === 'sphere') {
            const radius = Math.max(0, scalarValueAt(this.subsystem.sphereEmitterRadius, 1, 0, seed + 19, this.curves, context) * this.spatialScale);
            if (this.subsystem.sphereEmitterYaw || this.subsystem.sphereEmitterPitch) {
                const yaw = scalarValueAt(this.subsystem.sphereEmitterYaw, seeded(seed, 20) * 360, 0, seed + 20, this.curves, context);
                const pitch = scalarValueAt(this.subsystem.sphereEmitterPitch, 0, 0, seed + 21, this.curves, context);
                const direction = directionFromYawPitch(yaw, pitch);
                ox = direction[0] * radius;
                oy = direction[1] * radius;
                oz = direction[2] * radius;
            } else {
                const yaw = seeded(seed, 20) * Math.PI * 2;
                const pitch = Math.acos(seeded(seed, 21) * 2 - 1);
                const r = radius * Math.cbrt(seeded(seed, 22));
                ox = Math.sin(pitch) * Math.cos(yaw) * r;
                oy = Math.cos(pitch) * r;
                oz = Math.sin(pitch) * Math.sin(yaw) * r;
            }
        }
        if (ox !== 0 || oy !== 0 || oz !== 0) {
            this.scratchBakeVector.set(ox, oy, oz).applyMatrix3(this.emitterRotMatrix);
            base[0] += this.scratchBakeVector.x;
            base[1] += this.scratchBakeVector.y;
            base[2] += this.scratchBakeVector.z;
        }
        return base;
    }

    private forceDirection(force: Force, fallback: [number, number, number] = [0, 1, 0]): [number, number, number] {
        return rotateYawVector(assetVectorToWorld(force.direction ?? fallback), force.yaw ?? 0);
    }

    private forceAxis(force: Force, fallback: [number, number, number] = [0, 1, 0]): [number, number, number] {
        return normalize3(this.forceDirection(force, fallback), fallback);
    }

    private forcePosition(force: Force): [number, number, number] {
        // 对齐 ApplyForces / ParticleGetDefaultForce：local_force 默认 true，开启时跟随发射器当前位置
        const isLocal = force.localForce !== false;
        const position = rotateYawVector(assetVectorToWorld(force.position ?? [0, 0, 0]), force.yaw ?? 0);
        const ex = isLocal && this.bakedIntoWorld ? this.currEmitterPos.x : 0;
        const ey = isLocal && this.bakedIntoWorld ? this.currEmitterPos.y : 0;
        const ez = isLocal && this.bakedIntoWorld ? this.currEmitterPos.z : 0;
        return [
            ex + position[0] * this.spatialScale,
            ey + position[1] * this.spatialScale,
            ez + position[2] * this.spatialScale,
        ];
    }

    private spatialForceAmount(force: Force, fallback: number, progress: number, seed: number, context?: AnimationSampleContext): number {
        return scalarValueAt(force.amount, fallback, progress, seed, this.curves, context) * this.spatialScale;
    }

    private subsystemForces(): Force[] {
        return forceReferenceNames(this.subsystem.force)
            .map(name => this.forces[name])
            .filter((force): force is Force => !!force);
    }

    private integrate(dt: number): void {
        const activeForces = this.subsystemForces();
        const singleFriction = activeForces.length === 1 && activeForces[0]?.type.toLowerCase() === 'friction' ? activeForces[0] : undefined;
        for (let i = 0; i < this.capacity; i++) {
            if (!this.active[i]) continue;
            const nextAge = (this.age[i] ?? 0) + dt;
            const life = Math.max(0.001, this.life[i] ?? 1);
            const seed = this.seed[i] ?? 0;
            this.age[i] = nextAge;
            if (nextAge >= life) {
                this.active[i] = false;
                continue;
            }
            const progress = nextAge / life;
            const context: AnimationSampleContext = {
                lifeProgress: progress,
                particleAge: nextAge,
                lifeSeconds: life,
                systemAge: this.systemAge,
            };
            const mass = Math.max(0.05, scalarValueAt(this.subsystem.mass, 1, progress, seed + 37, this.curves, context));
            const forceDt = dt / mass;
            this.prevPx[i] = this.px[i] ?? 0;
            this.prevPy[i] = this.py[i] ?? 0;
            this.prevPz[i] = this.pz[i] ?? 0;
            if (singleFriction) {
                // 单一阻尼力场：保留无步长误差的解析指数衰减积分，系数严格为 1.0（对齐 ApplyForces case 3）
                const amount = Math.max(0, scalarValueAt(singleFriction.amount, 0.2, progress, seed, this.curves, context));
                const drag = amount * FRICTION_RESPONSE_SCALE / mass;
                const damp = Math.exp(-drag * dt);
                const displacementScale = drag > 0.000001 && dt > 1e-6 ? (1 - damp) / (drag * dt) : 1;
                const vx = this.vx[i] ?? 0;
                const vy = this.vy[i] ?? 0;
                const vz = this.vz[i] ?? 0;
                this.px[i] = (this.px[i] ?? 0) + vx * displacementScale * dt;
                this.py[i] = (this.py[i] ?? 0) + vy * displacementScale * dt;
                this.pz[i] = (this.pz[i] ?? 0) + vz * displacementScale * dt;
                this.vx[i] = vx * damp;
                this.vy[i] = vy * damp;
                this.vz[i] = vz * damp;
            } else {
                // 对齐 4.6 引擎 ApplyForces：先在当前状态累加合力 F，再执行半隐式欧拉 v += (F/m)*dt; p += v*dt
                let fx = 0;
                let fy = 0;
                let fz = 0;
                const px = this.px[i] ?? 0;
                const py = this.py[i] ?? 0;
                const pz = this.pz[i] ?? 0;
                const vx = this.vx[i] ?? 0;
                const vy = this.vy[i] ?? 0;
                const vz = this.vz[i] ?? 0;
                for (const force of activeForces) {
                    const type = force.type.toLowerCase();
                    if (type === 'friction') {
                        // case 3: F -= v * amount
                        const amount = Math.max(0, scalarValueAt(force.amount, 0.2, progress, seed, this.curves, context));
                        fx -= vx * amount * FRICTION_RESPONSE_SCALE;
                        fy -= vy * amount * FRICTION_RESPONSE_SCALE;
                        fz -= vz * amount * FRICTION_RESPONSE_SCALE;
                    } else if (type === 'planar') {
                        // case 0: F += dir * amount（不额外乘 spatialScale）
                        const direction = this.forceDirection(force);
                        const amount = scalarValueAt(force.amount, 1, progress, seed, this.curves, context);
                        fx += direction[0] * amount;
                        fy += direction[1] * amount;
                        fz += direction[2] * amount;
                    } else if (type === 'point') {
                        // case 1: r = pos - center；|r| > 0.01 时 F += (r / |r|) * amount * scale（无距离衰减）
                        const center = this.forcePosition(force);
                        const amount = this.spatialForceAmount(force, 1, progress, seed, context);
                        const dx = px - center[0];
                        const dy = py - center[1];
                        const dz = pz - center[2];
                        const radialLength = Math.hypot(dx, dy, dz);
                        if (radialLength > 0.01) {
                            const k = amount / radialLength;
                            fx += dx * k;
                            fy += dy * k;
                            fz += dz * k;
                        }
                    } else if (type === 'vortex') {
                        // case 2: 投影到垂直于 axis 的平面；yaw == 0 时纯径向，否则切向(r_perp×axis)*sin(yaw) + 径向*cos(yaw)
                        const center = this.forcePosition(force);
                        const axis = this.forceAxis(force);
                        const amount = this.spatialForceAmount(force, 0.5, progress, seed, context);
                        const dx = px - center[0];
                        const dy = py - center[1];
                        const dz = pz - center[2];
                        const axial = dx * axis[0] + dy * axis[1] + dz * axis[2];
                        const rx = dx - axis[0] * axial;
                        const ry = dy - axis[1] * axial;
                        const rz = dz - axis[2] * axial;
                        const radialLength = Math.hypot(rx, ry, rz);
                        if (radialLength > 0.01) {
                            const k = amount / radialLength;
                            const yawVal = force.yaw ?? 0;
                            if (yawVal === 0) {
                                fx += rx * k;
                                fy += ry * k;
                                fz += rz * k;
                            } else {
                                const rad = degToRad(yawVal);
                                const sinY = Math.sin(rad);
                                const cosY = Math.cos(rad);
                                const tangent = cross3([rx, ry, rz], axis);
                                fx += (tangent[0] * sinY + rx * cosY) * k;
                                fy += (tangent[1] * sinY + ry * cosY) * k;
                                fz += (tangent[2] * sinY + rz * cosY) * k;
                            }
                        }
                    } else if (type === 'spin') {
                        // case 5: 对齐 ApplyForces.cpp:1084-1112：
                        // 用 R(+theta) 计算目标旋转位置，用 R(-theta) 计算单位差向 u = normalize(p - R(-theta)*p)，
                        // 再附带 -dot(v, u) * dt 消除径向速度分量，防止多帧离心飞散。
                        const center = this.forcePosition(force);
                        const axis = this.forceAxis(force);
                        const amount = scalarValueAt(force.amount, 1, progress, seed, this.curves, context);
                        if (dt > 1e-6 && amount !== 0) {
                            const rx = px - center[0];
                            const ry = py - center[1];
                            const rz = pz - center[2];
                            const theta = amount * dt;
                            const cosT = Math.cos(theta);
                            const sinT = Math.sin(theta);
                            const oneMinusCos = 1 - cosT;
                            const dot = axis[0] * rx + axis[1] * ry + axis[2] * rz;
                            const c = cross3(axis, [rx, ry, rz]);
                            const basePosX = rx * cosT + axis[0] * dot * oneMinusCos;
                            const basePosY = ry * cosT + axis[1] * dot * oneMinusCos;
                            const basePosZ = rz * cosT + axis[2] * dot * oneMinusCos;
                            const rRotX = basePosX + c[0] * sinT;
                            const rRotY = basePosY + c[1] * sinT;
                            const rRotZ = basePosZ + c[2] * sinT;
                            const rNegX = basePosX - c[0] * sinT;
                            const rNegY = basePosY - c[1] * sinT;
                            const rNegZ = basePosZ - c[2] * sinT;
                            let ux = rx - rNegX;
                            let uy = ry - rNegY;
                            let uz = rz - rNegZ;
                            const uLen = Math.hypot(ux, uy, uz);
                            let radKill = 0;
                            if (uLen > 1e-6) {
                                ux /= uLen;
                                uy /= uLen;
                                uz /= uLen;
                                radKill = -(vx * ux + vy * uy + vz * uz) * dt;
                            } else {
                                ux = 0;
                                uy = 0;
                                uz = 0;
                            }
                            const ddx = (rRotX - rx) + ux * radKill;
                            const ddy = (rRotY - ry) + uy * radKill;
                            const ddz = (rRotZ - rz) + uz * radKill;
                            const scaleBack = mass / (dt * dt);
                            fx += ddx * scaleBack;
                            fy += ddy * scaleBack;
                            fz += ddz * scaleBack;
                        }
                    } else if (type === 'turbulence') {
                        // case 4: SParticleTurbulence::Turbulence 确定性 3D 梯度噪声向量场；
                        // 若指定了 division（如原版常见的 16），按温和比例微调噪声空间采样频率
                        const amount = scalarValueAt(force.amount, 1, progress, seed, this.curves, context);
                        const div = typeof force.division === 'number' && Number.isFinite(force.division) && force.division > 0
                            ? Math.max(0.25, Math.min(4.0, force.division / 16))
                            : 1.0;
                        const tVec = sampleTurbulenceVector(px, py, pz, this.systemAge, div);
                        fx += tVec[0] * amount;
                        fy += tVec[1] * amount;
                        fz += tVec[2] * amount;
                    }
                }
                const nextVx = vx + fx * forceDt;
                const nextVy = vy + fy * forceDt;
                const nextVz = vz + fz * forceDt;
                this.vx[i] = nextVx;
                this.vy[i] = nextVy;
                this.vz[i] = nextVz;
                this.px[i] = px + nextVx * dt;
                this.py[i] = py + nextVy * dt;
                this.pz[i] = pz + nextVz * dt;
            }
            this.rot[i] = (this.rot[i] ?? 0) + (this.rotSpeed[i] ?? 0) * dt;
            if (this.subsystem.trail) {
                const base = i * TRAIL_HISTORY_POINTS * 3;
                for (let k = TRAIL_HISTORY_POINTS - 1; k > 0; k--) {
                    this.historyPos[base + k * 3] = this.historyPos[base + (k - 1) * 3]!;
                    this.historyPos[base + k * 3 + 1] = this.historyPos[base + (k - 1) * 3 + 1]!;
                    this.historyPos[base + k * 3 + 2] = this.historyPos[base + (k - 1) * 3 + 2]!;
                }
                this.historyPos[base] = this.px[i] ?? 0;
                this.historyPos[base + 1] = this.py[i] ?? 0;
                this.historyPos[base + 2] = this.pz[i] ?? 0;
            }
        }
    }

    private writeInstances(): void {
        let count = 0;
        const cols = Math.max(1, this.subsystem.texture?.x ?? 1);
        const rows = Math.max(1, this.subsystem.texture?.y ?? 1);
        const frameCount = cols * rows;
        for (let i = 0; i < this.capacity; i++) {
            if (!this.active[i]) continue;
            const seed = this.seed[i] ?? 0;
            const ageSeconds = this.age[i] ?? 0;
            const lifeSeconds = Math.max(0.001, this.life[i] ?? 1);
            const progress = Math.max(0, Math.min(1, ageSeconds / lifeSeconds));
            const context: AnimationSampleContext = {
                lifeProgress: progress,
                particleAge: ageSeconds,
                lifeSeconds,
                systemAge: this.systemAge,
            };
            const posOffset = count * 3;
            const colorOffset = count * 4;
            let x = this.px[i] ?? 0;
            let y = this.py[i] ?? 0;
            let z = this.pz[i] ?? 0;
            if (this.rigidToParent) {
                // `local_space = yes` on a child: the particle's own coordinates are relative to its
                // parent, so add the parent's position here. It stays frozen if the parent dies, and a
                // reused slot is not followed because the generation no longer matches.
                const anchors = this.parentAnchors;
                const slot = this.owner[i] ?? -1;
                if (anchors && slot >= 0
                    && anchors.active[slot]
                    && anchors.generations[slot] === (this.ownerGeneration[i] ?? 0)) {
                    this.anchorX[i] = anchors.positions[slot * 3] ?? 0;
                    this.anchorY[i] = anchors.positions[slot * 3 + 1] ?? 0;
                    this.anchorZ[i] = anchors.positions[slot * 3 + 2] ?? 0;
                }
                x += this.anchorX[i] ?? 0;
                y += this.anchorY[i] ?? 0;
                z += this.anchorZ[i] ?? 0;
            }
            this.buffer.positions[posOffset] = x;
            this.buffer.positions[posOffset + 1] = y;
            this.buffer.positions[posOffset + 2] = z;
            this.buffer.sizes[count] = Math.max(0.001, scalarValueAt(this.subsystem.size, 1, progress, seed + 31, this.curves, context) * this.spatialScale);
            this.writeTrailTail(count, i);
            this.buffer.rotations[count] = this.rot[i] ?? 0;
            this.writeOrientation(count, progress, seed, ageSeconds, lifeSeconds, context);
            this.buffer.colors[colorOffset] = clamp01(scalarValueAt(this.subsystem.color?.r, 255, progress, seed + 32, this.curves, context) / 255);
            this.buffer.colors[colorOffset + 1] = clamp01(scalarValueAt(this.subsystem.color?.g, 255, progress, seed + 33, this.curves, context) / 255);
            this.buffer.colors[colorOffset + 2] = clamp01(scalarValueAt(this.subsystem.color?.b, 255, progress, seed + 34, this.curves, context) / 255);
            this.buffer.colors[colorOffset + 3] = clamp01(scalarValueAt(this.subsystem.color?.alpha, 255, progress, seed + 35, this.curves, context) / 255);
            this.writeSpriteFrame(count, frameCount, progress, seed);
            this.buffer.ages[count] = ageSeconds;
            count++;
        }
        this.buffer.count = count;
    }

    /**
     * `spritesheet_animation` defaults to **false** in the engine (`SSubsystemReader` sets the field
     * to 0); the non-animated path picks one random tile per particle at spawn (dump 8431793-8431798).
     * Reading a missing key as "animate by progress" made multi-tile vanilla subsystems flicker
     * through every tile instead of holding one sprite.
     */
    private writeSpriteFrame(outputIndex: number, frameCount: number, progress: number, seed: number): void {
        if (frameCount <= 1) {
            this.buffer.frames[outputIndex] = 0;
            this.buffer.frameBlends[outputIndex] = 0;
            return;
        }
        if (this.subsystem.spritesheetAnimation !== true) {
            this.buffer.frames[outputIndex] = Math.floor(seeded(seed, 36) * frameCount);
            this.buffer.frameBlends[outputIndex] = 0;
            return;
        }
        const animated = animatedSheetFrame(progress, frameCount, this.subsystem.spritesheetAnimationLoop ?? 1);
        this.buffer.frames[outputIndex] = animated.frame;
        this.buffer.frameBlends[outputIndex] = animated.blend;
    }

    private writeTrailTail(outputIndex: number, particleIndex: number): void {
        const offset = outputIndex * 3;
        // A local-space child moves with its parent; the head already includes the anchor, so the
        // tail must use the same frame or the trail stretches back to the child's local origin.
        const ax = this.rigidToParent ? (this.anchorX[particleIndex] ?? 0) : 0;
        const ay = this.rigidToParent ? (this.anchorY[particleIndex] ?? 0) : 0;
        const az = this.rigidToParent ? (this.anchorZ[particleIndex] ?? 0) : 0;
        const px = (this.px[particleIndex] ?? 0) + ax;
        const py = (this.py[particleIndex] ?? 0) + ay;
        const pz = (this.pz[particleIndex] ?? 0) + az;
        if (!this.subsystem.trail) {
            this.buffer.trailTails[offset] = px;
            this.buffer.trailTails[offset + 1] = py;
            this.buffer.trailTails[offset + 2] = pz;
            return;
        }

        // 将多段历史轨迹写入输出缓冲供 Ribbon 拖尾渲染（最新在 slot 0，最老在 slot N-1）
        const srcBase = particleIndex * TRAIL_HISTORY_POINTS * 3;
        const dstBase = outputIndex * TRAIL_HISTORY_POINTS * 3;
        for (let k = 0; k < TRAIL_HISTORY_POINTS; k++) {
            this.buffer.trailHistory[dstBase + k * 3] = this.historyPos[srcBase + k * 3]! + ax;
            this.buffer.trailHistory[dstBase + k * 3 + 1] = this.historyPos[srcBase + k * 3 + 1]! + ay;
            this.buffer.trailHistory[dstBase + k * 3 + 2] = this.historyPos[srcBase + k * 3 + 2]! + az;
        }

        const speed = Math.hypot(this.vx[particleIndex] ?? 0, this.vy[particleIndex] ?? 0, this.vz[particleIndex] ?? 0);
        const age = this.age[particleIndex] ?? 0;
        const size = this.buffer.sizes[outputIndex] ?? 1;
        if (speed > 0.0001) {
            const length = Math.max(
                Math.hypot(px - ((this.prevPx[particleIndex] ?? 0) + ax), py - ((this.prevPy[particleIndex] ?? 0) + ay), pz - ((this.prevPz[particleIndex] ?? 0) + az)),
                Math.min(size * 6, speed * Math.min(age, 0.25)),
            );
            this.buffer.trailTails[offset] = px - (this.vx[particleIndex] ?? 0) / speed * length;
            this.buffer.trailTails[offset + 1] = py - (this.vy[particleIndex] ?? 0) / speed * length;
            this.buffer.trailTails[offset + 2] = pz - (this.vz[particleIndex] ?? 0) / speed * length;
            return;
        }

        this.buffer.trailTails[offset] = (this.prevPx[particleIndex] ?? 0) + ax;
        this.buffer.trailTails[offset + 1] = (this.prevPy[particleIndex] ?? 0) + ay;
        this.buffer.trailTails[offset + 2] = (this.prevPz[particleIndex] ?? 0) + az;
    }

    private writeOrientation(index: number, progress: number, seed: number, ageSeconds: number, lifeSeconds: number, context: AnimationSampleContext): void {
        const yawBase = scalarValueAt(this.subsystem.particleYaw, 0, progress, seed + 38, this.curves, context);
        const pitchBase = scalarValueAt(this.subsystem.particlePitch, 0, progress, seed + 39, this.curves, context);
        const rollBase = scalarValueAt(this.subsystem.particleRoll, 0, progress, seed + 40, this.curves, context);
        const yawSpeed = scalarValueAt(this.subsystem.rotationSpeedYaw, 0, progress, seed + 41, this.curves, context);
        const pitchSpeed = scalarValueAt(this.subsystem.rotationSpeedPitch, 0, progress, seed + 42, this.curves, context);
        const rollSpeed = scalarValueAt(this.subsystem.rotationSpeedRoll, 0, progress, seed + 43, this.curves, context);
        const flutter = this.orientationFlutter(progress, seed, ageSeconds, lifeSeconds, context);
        writeBillboardAxis(
            yawBase + yawSpeed * ageSeconds + flutter.yaw,
            pitchBase + pitchSpeed * ageSeconds + flutter.pitch,
            rollBase + rollSpeed * ageSeconds + flutter.roll,
            this.orientationRight,
            this.orientationUp,
            this.orientationNormal,
        );

        const offset = index * 3;
        this.buffer.rights[offset] = this.orientationRight.x;
        this.buffer.rights[offset + 1] = this.orientationRight.y;
        this.buffer.rights[offset + 2] = this.orientationRight.z;
        this.buffer.ups[offset] = this.orientationUp.x;
        this.buffer.ups[offset + 1] = this.orientationUp.y;
        this.buffer.ups[offset + 2] = this.orientationUp.z;
    }

    private orientationFlutter(progress: number, seed: number, ageSeconds: number, lifeSeconds: number, context: AnimationSampleContext): { yaw: number; pitch: number; roll: number } {
        if (this.subsystem.billboard !== false) return { yaw: 0, pitch: 0, roll: 0 };
        const shortLife = clamp01((0.45 - lifeSeconds) / 0.35);
        if (shortLife <= 0) return { yaw: 0, pitch: 0, roll: 0 };
        const yawRange = rangeMagnitude(this.subsystem.particleYaw, progress, this.curves, context);
        const pitchRange = rangeMagnitude(this.subsystem.particlePitch, progress, this.curves, context);
        const rollRange = rangeMagnitude(this.subsystem.particleRoll, progress, this.curves, context);
        const totalRange = yawRange + pitchRange + rollRange;
        if (totalRange <= 0.001) return { yaw: 0, pitch: 0, roll: 0 };
        const cycle = (ageSeconds * (12 + seeded(seed, 51) * 18) + progress * 0.35) * Math.PI * 2;
        const phaseA = seeded(seed, 52) * Math.PI * 2;
        const phaseB = seeded(seed, 53) * Math.PI * 2;
        const phaseC = seeded(seed, 54) * Math.PI * 2;
        return {
            yaw: Math.sin(cycle + phaseA) * yawRange * 0.35 * shortLife,
            pitch: Math.sin(cycle + phaseB) * pitchRange * 0.35 * shortLife,
            roll: Math.sin(cycle + phaseC) * Math.max(rollRange, totalRange * 0.35) * 0.3 * shortLife,
        };
    }
}

function buildChildSystems(
    parent: ParticleSystemSim,
    animations: AnimationCurve[],
    forces: Force[],
    scale: number,
    depth = 0,
): void {
    if (depth >= MAX_CHILD_DEPTH) return;
    const anchors = parent.anchorsForChildren();
    for (const child of parent.subsystem.childsystems ?? []) {
        // Budget for the parent particles that can be alive at once, not the whole capacity.
        const capacity = Math.round((child.maxAmount ?? DEFAULT_MAX_AMOUNT) * Math.min(anchors.slots, CHILD_PARENT_SLOTS));
        const childSim = new ParticleSystemSim(child, animations, forces, scale, anchors, capacity);
        parent.children.push(childSim);
        // 递归构建多层嵌套子系统（上限 MAX_CHILD_DEPTH）
        buildChildSystems(childSim, animations, forces, scale, depth + 1);
    }
}

export class ParticleEffectSimulation {
    readonly systems: ParticleSystemSim[];
    /** Top-level systems plus every child system, flattened for the renderer. */
    readonly renderSystems: ParticleSystemSim[];
    /** Anchor transform used to bake non-`local_space` particles at spawn. */
    spawnTransform: THREE.Matrix4 | null = null;

    constructor(effect: ParticleEffect) {
        const animations = effect.animations;
        const forces = effect.forces;
        const scale = effect.scale ?? 1;
        this.systems = effect.subsystems.map(subsystem => new ParticleSystemSim(subsystem, animations, forces, scale));
        for (const system of this.systems) buildChildSystems(system, animations, forces, scale);
        this.renderSystems = [];
        const collect = (system: ParticleSystemSim): void => {
            this.renderSystems.push(system);
            for (const child of system.children) collect(child);
        };
        for (const system of this.systems) collect(system);
    }

    reset(): void {
        for (const system of this.systems) system.reset();
    }

    update(dt: number): void {
        for (const system of this.systems) {
            system.spawnTransform = this.spawnTransform;
            system.update(dt);
        }
    }
}
