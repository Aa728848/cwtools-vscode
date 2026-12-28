/**
 * 将 `ParsedAnimation` 转为 Three.js `AnimationClip` 的共享转换器。
 * 供实体预览、舰船设计器 3D 与星系 3D 共同复用。
 */
import * as THREE from 'three';
import type { ParsedAnimation } from './pdxMeshParser';
import { scaleFloat32Array } from './entityModelRuntime';

/**
 * 构建动画骨骼索引 → 场景真实骨骼名的映射表（忽略大小写匹配）。
 */
export function buildBoneNameMap(
    anim: ParsedAnimation,
    sceneBones: readonly THREE.Bone[],
): Map<number, string> {
    const map = new Map<number, string>();
    const lowerLookup = new Map<string, string>();
    for (const bone of sceneBones) {
        lowerLookup.set(bone.name.toLowerCase(), bone.name);
    }
    for (let i = 0; i < anim.bones.length; i++) {
        const animBone = anim.bones[i]!;
        const exact = lowerLookup.get(animBone.name.toLowerCase());
        if (exact) {
            map.set(i, exact);
        } else if (i < sceneBones.length) {
            map.set(i, sceneBones[i]!.name);
        }
    }
    return map;
}

/**
 * 转换单条 PDX 骨骼动画为 `THREE.AnimationClip`。
 * 仅当 `animatedChannels` 实际包含 `s` 时才写入缩放轨道，避免静态绑定值覆写骨盆缩放。
 */
export function pdxAnimToClip(
    anim: ParsedAnimation,
    clipName: string,
    boneNameMap?: Map<number, string>,
    translationScale = 1.0,
): THREE.AnimationClip {
    const tracks: THREE.KeyframeTrack[] = [];
    const duration = anim.fps > 0 ? (anim.sampleCount - 1) / anim.fps : 0;

    for (let boneIdx = 0; boneIdx < anim.bones.length; boneIdx++) {
        const bone = anim.bones[boneIdx]!;
        const targetName = boneNameMap?.get(boneIdx) ?? bone.name;

        const tCount = bone.translations ? Math.floor(bone.translations.length / 3) : 0;
        const qCount = bone.rotations ? Math.floor(bone.rotations.length / 4) : 0;
        const sCount = bone.scales ? bone.scales.length : 0;
        const sampledScale = (bone.animatedChannels ?? '').includes('s');

        if (tCount === 0 && qCount === 0 && sCount === 0) continue;

        const makeTimes = (n: number) => {
            const times = new Float32Array(n);
            for (let i = 0; i < n; i++) times[i] = i / Math.max(1e-3, anim.fps);
            return times as unknown as number[];
        };

        if (bone.translations && tCount > 0) {
            const translationData = scaleFloat32Array(bone.translations, translationScale);
            tracks.push(new THREE.VectorKeyframeTrack(
                `${targetName}.position`,
                makeTimes(tCount),
                translationData as unknown as number[],
            ));
        }

        if (bone.rotations && qCount > 0) {
            tracks.push(new THREE.QuaternionKeyframeTrack(
                `${targetName}.quaternion`,
                makeTimes(qCount),
                bone.rotations as unknown as number[],
            ));
        }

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

    return new THREE.AnimationClip(clipName, duration > 0 ? duration : 1 / Math.max(1, anim.fps), tracks);
}
