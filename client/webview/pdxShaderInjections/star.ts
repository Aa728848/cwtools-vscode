/**
 * PdxMeshStar material -- Round 19. **LEGACY, not on the product path.**
 *
 * `upgradeStarMaterial` now builds an opaque `MeshStandardMaterial` and calls `pdxStarInjection`,
 * which binds the real worldgfx lava field through `ctx.starSurface()` (the three Lava* colours and
 * intensities, the LavaNoise cubemap and the two diffuse maps). This file bound 1x1 fallbacks and
 * the placeholder diffuse map, so it could never show the preset's star; it is kept as the
 * historical fallback and for the Round-19 checks that pin its math.
 *
 * Engine source: `gfx/FX/pdxmesh.shader:838-919` (`PixelPdxMeshStar`).
 * Vanilla occurrences: four Effect blocks -- Base, Skinned, plus two
 * `IS_NEUTRON_STAR_SHELL` variants in the table-prototype folder.
 *
 * Behaviour:
 *   - the engine samples `LavaNoise` (cubemap) at three scales (1, 4, 8) on
 *     `Input.vTangent` (the engine treats `vTangent` as a position here, not
 *     as a tangent vector) and sums the three `r - 0.5` channels into one
 *     scalar `noise`;
 *   - `noiseAnimationTime = Time * LAVA_ANIMATION_SPEED` drives a sin field
 *     whose result (`animatedNoise`) ranges over [-1, 1] and is inverted /
 *     rescaled / squared to drive the lava mask and the parallax offset;
 *   - the lava diffuse + stone diffuse are sampled with parallax-offset UVs,
 *     mixed into `heatedStone` + `lava`, and the atmosphere wraps around the
 *     silhouette via `StarAtmosphereColor` * `vAtmosphere^2`;
 *   - the `IS_NEUTRON_STAR_SHELL` define shrinks alpha to `NdotL * 0.2` and
 *     kills the rim; the default path instead sets `vAlpha = 0.1 * vBloomFactor`
 *     and adds a rim-glow contribution;
 *   - the `GUI_ICON` define boosts saturation by `normalize(vColor) * 0.2`.
 *
 * Resources the host can supply today:
 *   - the engine-side `DiffuseMap` (texture_diffuse in the meshsettings block)
 *     is what the host passes through as `map`. The preview uses it as the
 *     lava diffuse stand-in;
 *   - `StoneDiffuse` and `LavaNoise` (cubemap) are engine-side hardcoded
 *     resources the host does not yet fetch. They fall back to procedural
 *     1x1 placeholders, which collapses the parallax and the noise to a flat
 *     colour -- the visible lava mask still fires, and the surface reads as
 *     a star rather than as a generic sphere.
 *
 * The injection uses `MeshBasicMaterial` (unlit) + `onBeforeCompile` replacing
 * `<output_fragment>`. The fragment is a literal 1:1 port of the engine
 * source with three placeholders (`map` for `LavaDiffuse`,
 * `uStoneDiffuseFallback` for `StoneDiffuse`, `uLavaNoiseFallback` for
 * `LavaNoise`) and the `IS_NEUTRON_STAR_SHELL` / `GUI_ICON` defines folded
 * into no-ops (the preview's vanilla star is the default path; the
 * neutron-shell variant is reserved for a future round that threads the
 * game_data-driven flag through `MaterialContext`).
 */

import * as THREE from 'three';
import { registerAnimatables } from '../shaderAnimation';
import { PDX_BASIC_VIEW_VERTEX_PARS, PDX_BASIC_VIEW_VERTEX_BODY, PDX_VIEW_FRAGMENT_PARS } from './viewCompat';

export interface StarUniforms {
    /** FourthKind.LavaHotStoneColor. Engine default warm tint. */
    lavaHotStoneColor: { value: THREE.Vector4 };
    /** FourthKind.LavaColdStoneColor. Engine default cool tint. */
    lavaColdStoneColor: { value: THREE.Vector4 };
    /** FourthKind.LavaBrightColor. Engine default bright lava tint. */
    lavaBrightColor: { value: THREE.Vector4 };
    /** FourthKind.StarAtmosphereColor. Engine default stellar halo. */
    starAtmosphereColor: { value: THREE.Vector4 };
    /** FourthKind.StarAtmosphereWidth. Engine default 0.3. */
    starAtmosphereWidth: { value: number };
    /** FourthKind.StarAtmosphereIntensity. Engine default 1.0. */
    starAtmosphereIntensity: { value: number };
    /** game_data.Time, advanced each frame via the global shader-time clock. */
    time: { value: number };
    /** game_data.vBloomFactor. Engine default 1.0. */
    bloomFactor: { value: number };
}

const FRAGMENT_PREAMBLE = /* glsl */ `
${PDX_VIEW_FRAGMENT_PARS}
uniform vec4 uLavaHotStoneColor;
uniform vec4 uLavaColdStoneColor;
uniform vec4 uLavaBrightColor;
uniform vec4 uStarAtmosphereColor;
uniform float uStarAtmosphereWidth;
uniform float uStarAtmosphereIntensity;
uniform float uStarTime;
uniform float uStarBloomFactor;

// Engine-side stand-ins. The engine reads StoneDiffuse (2D) and
// LavaNoise (cubemap) from hardcoded paths the host does not yet fetch;
// a procedural 1x1 white / 1x1 grey makes the lava mask and the parallax
// collapse to a constant without breaking the surface -- the visible
// silhouette still reads as a star.
uniform sampler2D uStoneDiffuseFallback;
uniform samplerCube uLavaNoiseFallback;
`;

const FRAGMENT_OUTPUT = /* glsl */ `
{
    // Pdxmesh.shader:846-855 -- the engine's lava constants are literals in
    // the shader source; we copy them through unchanged.
    const float LAVA_ANIMATION_SPEED = 0.08;
    const float LAVA_FIELD_SIZE = 10.0;
    const float LAVA_STONE_HOTTNESS = 0.1;
    const float LAVA_TEXTURE_TILE = 10.0;
    const float LAVA_TEXTURE_PARALLAX = 0.1;
    const float STONE_TEXTURE_TILE = 25.0;
    const float STONE_TEXTURE_PARALLAX = 0.15;

    vec2 vUV = vMapUv;
    vec3 vTangent = length(vPdxViewTangent) > 1e-5 ? normalize(vPdxViewTangent) : vec3(0.0, 1.0, 0.0);

    float noise1 = textureCube(uLavaNoiseFallback, vTangent).r - 0.5;
    float noise2 = textureCube(uLavaNoiseFallback, vTangent * 4.0).r - 0.5;
    float noise3 = textureCube(uLavaNoiseFallback, vTangent * 8.0).r - 0.5;
    float noise = noise1 + noise2 + noise3;

    float noiseAnimationTime = uStarTime * LAVA_ANIMATION_SPEED;
    float animatedNoise = sin((noise + noiseAnimationTime) * LAVA_FIELD_SIZE);
    float invertedAnimatedNoise = 1.0 - animatedNoise;
    float invertedAnimatedNoiseRescaled = invertedAnimatedNoise * 0.5;
    float invertedAnimatedNoiseRescaled2 = invertedAnimatedNoiseRescaled * invertedAnimatedNoiseRescaled;

    float lavaMask = clamp(-animatedNoise, 0.0, 1.0) * clamp(-animatedNoise, 0.0, 1.0);

    vec3 toCamera = length(vPdxViewPosition) > 1e-5 ? normalize(-vPdxViewPosition) : vec3(0.0, 0.0, 1.0);
    vec2 parallaxOffset = invertedAnimatedNoiseRescaled * toCamera.xz;

    vec2 lavaUV = vUV * LAVA_TEXTURE_TILE - (parallaxOffset * LAVA_TEXTURE_PARALLAX);
    vec3 lavaTexture = texture2D(map, lavaUV).rgb;

    vec2 stoneUV = vUV * STONE_TEXTURE_TILE - (parallaxOffset * STONE_TEXTURE_PARALLAX);
    vec3 stoneTexture = texture2D(uStoneDiffuseFallback, stoneUV).rgb;

    // 避免 pow(0.0, 0.5) / pow(0.0, 0.7) 在 GLSL ES / D3D11 下产生 NaN 并经 UnrealBloomPass 扩散为全屏纯黑
    vec3 heatedStone = stoneTexture * uLavaHotStoneColor.rgb
        * ( pow(max(invertedAnimatedNoiseRescaled2, 1e-6), 0.5) + LAVA_STONE_HOTTNESS );
    float stoneLerp = (1.0 - clamp(animatedNoise, 0.0, 1.0));
    heatedStone = mix(heatedStone + stoneTexture * uLavaColdStoneColor.rgb, heatedStone, stoneLerp);
    vec3 lava = lavaTexture * uLavaBrightColor.rgb * pow(max(lavaMask, 1e-6), 0.7);

    vec3 vColor = clamp(heatedStone + lava, vec3(0.0), vec3(1.0));

    // Atmosphere
    vec3 vInNormal = length(vPdxViewNormal) > 1e-5 ? normalize(vPdxViewNormal) : vec3(0.0, 0.0, 1.0);
    float vAtmosphere = clamp(dot(vInNormal, -toCamera) + uStarAtmosphereWidth, 0.0, 1.0);
    vColor = mix(vColor, uStarAtmosphereColor.rgb,
        vAtmosphere * vAtmosphere * uStarAtmosphereColor.a * uStarAtmosphereIntensity);

    // 温和保留边缘耀光并限制最终 HDR 输出，防止整颗恒星过曝炸白
    vColor += vColor * smoothstep(0.5, 1.0, 1.0 - dot(vInNormal, toCamera)) * 1.2;
    vColor = clamp(vColor, vec3(0.0), vec3(1.0));

    gl_FragColor = vec4(vColor.rgb * 1.15, 1.0);
}
`;

// 懒加载共享兜底贴图，避免每次材质编译重复创建导致显存泄漏
let sharedStoneFallback: THREE.DataTexture | null = null;
let sharedLavaNoiseFallback: THREE.CubeTexture | null = null;

function getStoneFallbackTexture(): THREE.DataTexture {
    if (!sharedStoneFallback) {
        const data = new Uint8Array([128, 128, 128, 255]);
        sharedStoneFallback = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
        sharedStoneFallback.magFilter = THREE.LinearFilter;
        sharedStoneFallback.minFilter = THREE.LinearFilter;
        sharedStoneFallback.needsUpdate = true;
    }
    return sharedStoneFallback;
}

function getLavaNoiseFallbackCubemap(): THREE.CubeTexture {
    if (!sharedLavaNoiseFallback) {
        const faces = Array.from({ length: 6 }, () => {
            const tex = new THREE.DataTexture(
                new Uint8ClampedArray([0, 0, 0, 255]), 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType,
            );
            tex.magFilter = THREE.LinearFilter;
            tex.minFilter = THREE.LinearFilter;
            tex.needsUpdate = true;
            return tex;
        });
        sharedLavaNoiseFallback = new THREE.CubeTexture(faces);
        sharedLavaNoiseFallback.needsUpdate = true;
    }
    return sharedLavaNoiseFallback;
}

/**
 * Install the star surface program on a `MeshBasicMaterial`.
 * 支持传入从 worldgfx 预设加载的真实 `stoneDiffuse` 贴图，缺省回退至共享兜底贴图。
 */
export function installStarMaterial(
    mat: THREE.MeshBasicMaterial,
    extraTextures?: { stoneDiffuse?: THREE.Texture | null },
): StarUniforms {
    const uniforms: StarUniforms = {
        lavaHotStoneColor: { value: new THREE.Vector4(1.6, 0.4, 0.1, 1.0) },
        lavaColdStoneColor: { value: new THREE.Vector4(0.2, 0.2, 0.2, 1.0) },
        lavaBrightColor: { value: new THREE.Vector4(2.0, 0.8, 0.2, 1.0) },
        starAtmosphereColor: { value: new THREE.Vector4(1.0, 0.6, 0.3, 1.0) },
        starAtmosphereWidth: { value: 0.3 },
        starAtmosphereIntensity: { value: 1.0 },
        time: { value: 0.0 },
        bloomFactor: { value: 1.0 },
    };

    const stoneTexture = extraTextures?.stoneDiffuse ?? getStoneFallbackTexture();

    const previous = mat.onBeforeCompile;
    mat.onBeforeCompile = (shader, renderer) => {
        if (typeof previous === 'function') previous.call(mat, shader, renderer);

        shader.uniforms.uLavaHotStoneColor = uniforms.lavaHotStoneColor;
        shader.uniforms.uLavaColdStoneColor = uniforms.lavaColdStoneColor;
        shader.uniforms.uLavaBrightColor = uniforms.lavaBrightColor;
        shader.uniforms.uStarAtmosphereColor = uniforms.starAtmosphereColor;
        shader.uniforms.uStarAtmosphereWidth = uniforms.starAtmosphereWidth;
        shader.uniforms.uStarAtmosphereIntensity = uniforms.starAtmosphereIntensity;
        shader.uniforms.uStarTime = uniforms.time;
        shader.uniforms.uStarBloomFactor = uniforms.bloomFactor;
        shader.uniforms.uStoneDiffuseFallback = { value: stoneTexture };
        shader.uniforms.uLavaNoiseFallback = { value: getLavaNoiseFallbackCubemap() };

        shader.vertexShader = PDX_BASIC_VIEW_VERTEX_PARS + shader.vertexShader;
        shader.vertexShader = shader.vertexShader.replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>\n${PDX_BASIC_VIEW_VERTEX_BODY}`,
        );
        shader.fragmentShader = FRAGMENT_PREAMBLE + shader.fragmentShader;
        shader.fragmentShader = shader.fragmentShader.replace(
            '#include <opaque_fragment>',
            `#include <opaque_fragment>\n${FRAGMENT_OUTPUT}`,
        );
    };
    mat.customProgramCacheKey = () => 'pdx-star-v1';

    const animatable = { time: uniforms.time };
    registerAnimatables(animatable);
    mat.userData.pdxAnimatable = animatable;

    return uniforms;
}
