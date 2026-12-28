/**
 * PdxMeshAstralRift material -- Round 5.
 *
 * Unlike Round 3 (procedural) and Round 4 (procedural), AstralRift is a
 * *lit* PBR material with a single sparkle injection. The engine source
 * (`gfx/FX/pdxmesh_astral_rift.fxh:30-90`) builds up `LightingProperties`,
 * runs the standard `CalculateSystemPointLight` / `CalculatePointLights` /
 * `ComposeLight` pipeline, then adds:
 *
 *   - line 52-53: sparkle via `tex2D(CustomTexture, vUV1 + UVAnimationTime * SparkleUVAnimationSpeed)`
 *   - line 86: `lerp(Color, Diffuse.rgb, Emissive)` where `Emissive = NormalMapSampled.b`
 *
 * The standard PBR pipeline is exactly what `MeshStandardMaterial` already
 * gives us, so the lit half is reused. The only fragment patch needed is the
 * sparkle additive on `diffuseColor` *before* lighting -- the only thing the
 * standard material's shader does not already do. (The `Emissive` lerp is
 * omitted for now; if a vanilla AstralRift entity reads as visibly flatter
 * than in-game, that is the place to lift the `lerp(Color, Diffuse.rgb, Emissive)`
 * step into an `<aomap_fragment>`-shaped post-lighting patch.)
 *
 * Engine uniforms needed: `SparkleIntensity`, `SparkleUVAnimationSpeed`,
 * `UVAnimationTime`, `BloomFactor` (CB slot AstralRiftConstants). Of these, the
 * first three ride the global shader-time clock so play/pause freezes the
 * sparkle alongside flow-map scroll, WPO displacement, and the ExtraD UV
 * animation.
 *
 * The `CustomTexture` sampler (slot 11) is bound by the engine at runtime.
 * The host has no field for it; we ship a procedural 1x1 white default so a
 * vanilla AstralRift mesh with no dissolve overlay stays at the sparkle
 * level the empty texture allows -- matching the engine's "no overlay"
 * default.
 */

import * as THREE from 'three';
import { registerAnimatables } from '../shaderAnimation';

export interface AstralRiftUniforms {
    /** game_data.sparkle_intensity; the engine default is 1.0. */
    sparkleIntensity: { value: number };
    /** game_data.sparkle_uv_animation_speed; the engine default is 0.0 (static). */
    sparkleUvAnimationSpeed: { value: number };
    /** game_data.uv_animation_time, sampled each frame. */
    uvAnimationTime: { value: number };
}

// 懒加载共享兜底贴图，避免重复创建泄漏显存
let sharedWhiteFallback: THREE.DataTexture | null = null;

function makeWhiteTexture(): THREE.DataTexture {
    if (!sharedWhiteFallback) {
        const data = new Uint8Array([255, 255, 255, 255]);
        sharedWhiteFallback = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
        sharedWhiteFallback.magFilter = THREE.LinearFilter;
        sharedWhiteFallback.minFilter = THREE.LinearFilter;
        sharedWhiteFallback.needsUpdate = true;
    }
    return sharedWhiteFallback;
}

const FRAGMENT_PREAMBLE = /* glsl */ `
uniform sampler2D uSparkleCustomTexture;
uniform float uSparkleIntensity;
uniform float uSparkleUVAnimationSpeed;
uniform float uSparkleTime;
`;

/**
 * The patch itself: a statement block, not a translation unit.
 *
 * It used to be prepended to the whole fragment shader, which put `diffuseColor` and `vMapUv`
 * at global scope -- a syntax error on the first real compile (the injection had never run on
 * three r184 because the old `<output_fragment>` token no longer exists). It belongs directly
 * after `<color_fragment>`, inside `main`.
 */
const FRAGMENT_BLOCK = /* glsl */ `
{
    vec4 sparkleEffect = texture2D(uSparkleCustomTexture, vMapUv + uSparkleUVAnimationSpeed * uSparkleTime);
    diffuseColor.rgb += sparkleEffect.rgb * sparkleEffect.a * uSparkleIntensity;
}
`;

/**
 * Install the AstralRift sparkle injection on a `MeshStandardMaterial`. The
 * host is expected to have built the material with `map` (the engine's
 * `DiffuseMap`), `normalMap` (the engine's `NormalMap` -- `.b` channel is
 * Emissive in the engine but we do not consume it in this round), and
 * `roughnessMap` / `metalnessMap` packed into `SpecularMap` per the engine
 * convention. The patch adds the sparkle additive on `diffuseColor`; everything
 * else stays on three.js's PBR pipeline.
 *
 * The `uvAnimationTime` holder is registered with the global shader-time clock
 * so play/pause freezes the sparkle stream alongside flow-map scroll, WPO
 * displacement, and the ExtraD UV animation.
 */
export function installAstralRiftMaterial(mat: THREE.MeshStandardMaterial): AstralRiftUniforms {
    const uniforms: AstralRiftUniforms = {
        sparkleIntensity: { value: 1.0 },
        sparkleUvAnimationSpeed: { value: 0.0 },
        uvAnimationTime: { value: 0.0 },
    };

    const previous = mat.onBeforeCompile;
    mat.onBeforeCompile = (shader, renderer) => {
        if (typeof previous === 'function') previous.call(mat, shader, renderer);

        shader.uniforms.uSparkleCustomTexture = { value: makeWhiteTexture() };
        shader.uniforms.uSparkleIntensity = uniforms.sparkleIntensity;
        shader.uniforms.uSparkleUvAnimationSpeed = uniforms.sparkleUvAnimationSpeed;
        // The fragment patch uses `uSparkleTime` (the registered holder); bind
        // both names so the call sites can stay consistent with the rest of
        // the procedural shader family.
        shader.uniforms.uSparkleTime = uniforms.uvAnimationTime;

        shader.fragmentShader = FRAGMENT_PREAMBLE + shader.fragmentShader;
        shader.fragmentShader = shader.fragmentShader.replace(
            '#include <color_fragment>',
            `#include <color_fragment>\n${FRAGMENT_BLOCK}`,
        );
    };

    const animatable = { time: uniforms.uvAnimationTime };
    registerAnimatables(animatable);
    mat.userData.pdxAnimatable = animatable;

    return uniforms;
}
