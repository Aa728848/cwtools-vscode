/**
 * PdxMeshExtraDimensionalShip procedural program -- Round 3.a + Round 3.b.
 *
 * The engine effect lives at gfx/FX/pdxmesh_ship.fxh:305-344, on top of
 * VertexPdxMeshStandard and a PixelPdxMeshExtraDimensionalShip fragment that:
 *
 *   1. Constructs a tangent-space basis out of NormalMap + the vertex tangent and
 *      bitangent, then projects the world-space view direction into tangent space
 *      to feed the rim glow.
 *   2. Computes a rim glow from dot(vNormal, -vCamLookAtDir), smoothstep'd to a
 *      fixed 0.5..0.25 falloff, coloured HSV(0.4, 0.7, 1.0).
 *   3. On the front-facing half, adds two DiffuseMap samples offset by
 *      vUVAnimationDir * vTime and a perpendicular offset with vTime * 0.27,
 *      giving the "two layered hulls flowing" look the war ships are known for.
 *   4. Adds a pow(0.9 + 0.1 * sin(... environmentMap(reflect).rgb ...), 40) * 0.1
 *      cubemap reflection pulse to keep the rim breathing. Round 33 binds that
 *      sampler to the worldgfx `environment_map` cube (`environmentCube.ts`).
 *   5. Applies ApplyDissolve (gfx/FX/pdxmesh_ship.fxh:75-94) against PrimaryColor
 *      and a CustomTexture2 dissolve mask -- this is what gives the rim its
 *      sharp edge at the hull silhouette.
 *
 * Round 3.a stubbed (4) out: ApplyDissolve was not bound (CustomTexture2 was a
 * black texture by default and the dissolve threshold was hard-coded at 1.3 with no
 * mask -- the rim just appeared), and (5) was unrolled to a flat colour blend.
 *
 * Round 3.b lifts both. NormalMap comes through textures.normal (the same channel
 * ship PBR uses). CustomTexture2 has no fixed sampler index in ResolvedTextures
 * (the engine binds it at runtime sampler slot 11), so we generate a procedural
 * 1x1 white DataTexture here -- a fully saturated white means vDissolveTex = 1
 * and vD = 1.3 - 0 - 1 - 0.01 = 0.29 > 0, i.e. the fragment is **never** clipped.
 * That matches the engine "no dissolve is happening" default and means a vanilla
 * PdxMeshExtraDimensionalShip mesh renders the same as it does in-game.
 *
 * Helper functions UnpackRRxGNormal (gfx/FX/standardfuncsgfx.fxh:542) and
 * Create3x3 (gfx/FX/defines_glsl.fxh:16) are inlined verbatim -- they are
 * inexpensive GLSL and the engine exact algorithm; lifting them from the file
 * line-by-line keeps the rim normal sampling faithful.
 *
 * Sample structure: this material is MeshBasicMaterial + onBeforeCompile, because
 * the fragment is unlit. userData.pdxExtraDimensional carries the uniform holders
 * so the host game_data (uvAnimationDir/uvAnimationTime/bloomFactor/
 * PrimaryColor/CustomTexture2) can be patched in on the next environment tick,
 * and the time holder rides on the same shader-clock as flow-map scroll, emissive
 * noise, and WPO displacement (so play/pause freezes all four in sync).
 */

import * as THREE from 'three';
import { registerAnimatables } from '../shaderAnimation';
import { environmentMapUniform } from '../environmentCube';

export interface ExtraDimensionalUniforms {
    /** ShipConstants.PrimaryColor: world tint. The engine's actual value travels in via game_data. */
    primaryColor: { value: THREE.Vector4 };
    /** ShipVars.b: dissolve threshold (engine defaults to 1.3 with no dissolve effect active). */
    dissolveAmount: { value: number };
    /** game_data.uv_animation_direction, applied to the dual sample offset. */
    uvAnimationDir: { value: THREE.Vector2 };
    /** game_data.uv_animation_time, sampled each frame. */
    uvAnimationTime: { value: number };
    /** game_data.bloom_factor, applied as a final multiplier. */
    bloomFactor: { value: number };
    /** HdrRange_Time_ClipHeight.y: frame time, drives the rim pulse and offset progression. */
    hdrRangeTime: { value: number };
}

interface ExtraDimensionalTextures {
    /**
     * The host may have or may not have a normal map for a given PdxMeshExtraDimensionalShip
     * mesh (the effect itself does not accept meshsettings.texture_normal; it is bound from
     * the .mesh file embedded material). When absent, this helper fills in a flat
     * NormalMap packed as (0.5, 0.5, 1.0, 1.0) so the rim glow lands on
     * UnpackRRxGNormal returning (0, 0, 1) and the tangent-space basis collapses to
     * the world-space normal -- which is what Round 3.a already did, so a Round 3.b mesh
     * without a normal map looks identical to a Round 3.a one.
     */
    normalMap: THREE.Texture;
    /** Dissolve mask: 1x1 white by default (see file header). */
    dissolveMask: THREE.Texture;
}

// ── Helper textures ─────────────────────────────────────────────────────────

// 懒加载共享兜底贴图，避免重复创建泄漏显存
let sharedFlatNormal: THREE.DataTexture | null = null;
let sharedWhiteDissolve: THREE.DataTexture | null = null;

function makeFlatNormalTexture(): THREE.DataTexture {
    if (!sharedFlatNormal) {
        const data = new Uint8Array([127, 127, 255, 255]);
        sharedFlatNormal = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
        sharedFlatNormal.magFilter = THREE.LinearFilter;
        sharedFlatNormal.minFilter = THREE.LinearFilter;
        sharedFlatNormal.needsUpdate = true;
    }
    return sharedFlatNormal;
}

function makeWhiteDissolveTexture(): THREE.DataTexture {
    if (!sharedWhiteDissolve) {
        const data = new Uint8Array([255, 255, 255, 255]);
        sharedWhiteDissolve = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
        sharedWhiteDissolve.magFilter = THREE.LinearFilter;
        sharedWhiteDissolve.minFilter = THREE.LinearFilter;
        sharedWhiteDissolve.needsUpdate = true;
    }
    return sharedWhiteDissolve;
}

// ── GLSL source ─────────────────────────────────────────────────────────────

const VERTEX_PREAMBLE = /* glsl */ `
#if !defined(USE_TANGENT)
attribute vec4 tangent;
#endif
varying vec3 vEyeDirW;
varying vec3 vNormalW;
varying vec3 vTangentDir;
varying vec3 vBitangentDir;
varying vec3 vSphereLocal;
`;

const VERTEX_BODY = /* glsl */ `
vSphereLocal = position;
vec4 vWorldPos4 = modelMatrix * vec4(position, 1.0);
vEyeDirW = normalize(cameraPosition - vWorldPos4.xyz);
vNormalW = normalize(mat3(modelMatrix) * normal);
// 无显式切线属性时对零向量做回退保护，防止 normalize(0) 产生 NaN 导致模型变黑
vec3 pdxRawTan = mat3(modelMatrix) * tangent.xyz;
vTangentDir = length(pdxRawTan) > 1e-5 ? normalize(pdxRawTan) : normalize(abs(vNormalW.y) < 0.99 ? cross(vec3(0.0, 1.0, 0.0), vNormalW) : cross(vec3(1.0, 0.0, 0.0), vNormalW));
float pdxTanSign = tangent.w != 0.0 ? tangent.w : 1.0;
vBitangentDir = cross(vNormalW, vTangentDir) * pdxTanSign;
`;

const FRAGMENT_PREAMBLE = /* glsl */ `
// HLSL's clip(X) -- the engine's ApplyDissolve uses it. GLSL has no such builtin.
#define clip(x) if ((x) < 0.0) discard;

uniform vec4 uPrimaryColor;
uniform float uDissolveAmount;
uniform vec2 uUVAnimationDir;
uniform float uUVAnimationTime;
uniform float uBloomFactor;
uniform float uHdrRangeTime;

uniform sampler2D uNormalMap;
uniform sampler2D uDissolveMask;
uniform samplerCube uEnvironmentMap;

varying vec3 vEyeDirW;
varying vec3 vNormalW;
varying vec3 vTangentDir;
varying vec3 vBitangentDir;
varying vec3 vSphereLocal;

vec3 pdxHsvToRgb(vec3 c) {
    vec4 K = vec4(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0);
    vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
    return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
}

// gamedata/standardfuncsgfx.fxh:542
vec3 pdxUnpackRRxGNormal(vec4 n) {
    float x = n.g * 2.0 - 1.0;
    float y = n.a * 2.0 - 1.0;
    y = -y;
    float z = sqrt(clamp(1.0 - x * x - y * y, 0.0, 1.0));
    return vec3(x, y, z);
}

// gamedata/defines_glsl.fxh:16
mat3 pdxCreate3x3(vec3 x, vec3 y, vec3 z) {
    mat3 m = mat3(x, y, z);
    return transpose(m);
}
`;

// Full PDX shader fragment body, ported literally from gfx/FX/pdxmesh_ship.fxh:305-344,
// minus the cubemap reflection pulse (Round 3.c will lift the actual EnvironmentMap).
const FRAGMENT_OUTPUT = /* glsl */ `
{
    vec3 RimColor = pdxHsvToRgb(vec3(0.4, 0.7, 1.0));
    const float RimAlpha = 0.09;
    const float vRimStart = 0.5;
    const float vRimStop = 0.25;

    // Tangent-space reconstruction: NormalMap.g/a carry the perturbed normal, the
    // engine Create3x3(tangent, bitangent, normal) transposes the basis so a
    // mul(...) against it sends a tangent-space vector back to world space.
    vec4 vNormalMap = texture2D(uNormalMap, vMapUv);
    vec3 vNormalSample = pdxUnpackRRxGNormal(vNormalMap);
    vec3 vNormal = normalize(pdxCreate3x3(vTangentDir, vBitangentDir, vNormalW) * vNormalSample);

    // Engine: vDot = dot(vNormal, -vCamLookAtDir). vCamLookAtDir is the camera's forward
    // axis in world space -- constant across one frame, not the per-pixel direction to the
    // camera. viewMatrix's third column is the camera's backward axis, so it is the negation.
    // The old port used the per-pixel vEyeDirW, which only agrees at the screen centre and is
    // why the rim/diffuse split drifted across the viewport.
    vec3 pdxCamBackward = normalize(vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]));
    float vDot = dot(vNormal, pdxCamBackward);

    // smoothstep(0.5, 0.25, x) is a reversed-edge call; GLSL leaves that undefined, so the
    // arithmetic is written out (the engine/HLSL reads it as a decreasing ramp).
    float pdxRimT = clamp((abs(vDot) - vRimStart) / (vRimStop - vRimStart), 0.0, 1.0);
    float vRim = pdxRimT * pdxRimT * (3.0 - 2.0 * pdxRimT);

    // The engine's colour is a float4: the rim's alpha and the two diffuse texels' alpha both
    // matter -- this Effect is BlendStateAlphaBlend (pdxmesh.shader:4047-4054). The old port
    // discarded alpha and wrote 1.0, which made a mostly-transparent mask_core.dds render as an
    // opaque bright sheet instead of the additive-looking glow the game shows.
    vec4 vColor = vRim * vec4(RimColor, RimAlpha);

    if (vDot > 0.0) {
        float vTime = (uUVAnimationTime + uHdrRangeTime) * 0.15;
        vColor += texture2D(map, vMapUv + uUVAnimationDir * vTime);
        vColor += texture2D(map, vMapUv + vec2(0.20, -0.13) * vTime * 0.27);
    }

    // Cubemap reflection pulse, ported literally from gfx/FX/pdxmesh_ship.fxh:334-337.
    // The engine reflects the view direction off the *vertex* normal (In.vNormal), not the
    // perturbed one, and adds a scalar to all four channels.
    vec3 vEyeDir = -vEyeDirW;  // game side: In.vPos - vCamPos
    vec3 vReflection = reflect(vEyeDir, vNormalW);
    vec3 vCubeSample = textureCube(uEnvironmentMap, vReflection).rgb;
    float pulse = 0.9 + 0.1 * sin(3.1415 * length(vCubeSample) + uHdrRangeTime - vSphereLocal.z * vSphereLocal.y * 0.125);
    vColor += vec4(pow(max(pulse, 1e-6), 40.0) * 0.1);

    // gamedata/pdxmesh_ship.fxh:75-94 -- the actual dissolve engine ships on top
    // of this material. CustomTexture2 falls through a 1x1 white default when
    // the mesh has no dissolve mask (vanilla), so a fully white mask + 1.3
    // threshold never clips -- matching in-game behaviour.
    float vDissolveTex = texture2D(uDissolveMask, vMapUv).r;
    float vTimeD = -uDissolveAmount;
    const float vTimeOffset = 1.3;
    float vD = vTimeOffset - vTimeD * vTimeOffset - vDissolveTex - 0.01;
    clip(vD);
    const float EDGE_SHARPNESS = 3.0;
    const float EDGE_POW = 5.0;
    const float COLOR_INTENSITY = 10.0;
    float NdotU = vNormalSample.y * 0.5 + 0.5;
    vColor.rgb += uPrimaryColor.rgb * COLOR_INTENSITY * NdotU
        * pow(max(clamp(1.0 - vD * EDGE_SHARPNESS, 0.0, 1.0), 1e-6), EDGE_POW);

    vColor.rgb *= uBloomFactor;
    gl_FragColor = vColor;
}
`;

/**
 * Install the `PdxMeshExtraDimensionalShip` program on an existing
 * `MeshBasicMaterial`. Returns the uniform holders so the caller can keep them
 * in sync with the host's `game_data` (`uvAnimationDir`/`uvAnimationTime`/
 * `bloomFactor`/`PrimaryColor`) on the next environment tick.
 *
 * The material's `map` slot is the engine's `DiffuseMap` -- the same image fed
 * via `ResolvedTextures.diffuse` in the host payload. `tex.spaceUv` keeps the
 * `vMapUv` varying in lock-step with three.js's map transform, so the
 * `uv_animation_speed` engine directive still means "scroll the diffuse".
 *
 * `extraTextures.normalMap` defaults to a procedural 1x1 `DataTexture` that
 * decodes to `(0, 0, 1)` (a flat tangent-space normal) so a mesh without a
 * normal map renders with the same rim width as Round 3.a.
 *
 * `extraTextures.dissolveMask` defaults to a procedural 1x1 white, which at the
 * engine default threshold of 1.3 produces `vD = 1.3 - 0 - 1 - 0.01 = 0.29 > 0`
 * -- the fragment survives every clip, exactly matching in-game behaviour for a
 * `PdxMeshExtraDimensionalShip` with no dissolve overlay.
 */
export function installExtraDimensionalMaterial(
    mat: THREE.MeshBasicMaterial,
    extraTextures: Partial<ExtraDimensionalTextures> = {},
): ExtraDimensionalUniforms {
    const uniforms: ExtraDimensionalUniforms = {
        primaryColor: { value: new THREE.Vector4(1.0, 1.0, 1.0, 1.0) },
        // Engine `ShipVars.b` default is 0 (intact ship). The Round 3.a default of 1.3 was a
        // misread of the `vTimeOffset = 1.3f` constant in `ApplyDissolve` -- that constant is
        // only used to compute `vD`, not the dissolved state itself. With `dissolveAmount = 0`
        // a vanilla surface reads through `clip(vD)` cleanly (vD >= 1.29 with the 1x1 white
        // dissolve-mask fallback).
        dissolveAmount: { value: 0.0 },
        uvAnimationDir: { value: new THREE.Vector2(0.0, 0.0) },
        uvAnimationTime: { value: 0.0 },
        bloomFactor: { value: 1.0 },
        hdrRangeTime: { value: 0.0 },
    };

    const normalMap: THREE.Texture = extraTextures.normalMap ?? makeFlatNormalTexture();
    const dissolveMask: THREE.Texture = extraTextures.dissolveMask ?? makeWhiteDissolveTexture();

    const previous = mat.onBeforeCompile;
    mat.onBeforeCompile = (shader, renderer) => {
        if (typeof previous === 'function') previous.call(mat, shader, renderer);

        shader.uniforms.uPrimaryColor = uniforms.primaryColor;
        shader.uniforms.uDissolveAmount = uniforms.dissolveAmount;
        shader.uniforms.uUVAnimationDir = uniforms.uvAnimationDir;
        shader.uniforms.uUVAnimationTime = uniforms.uvAnimationTime;
        shader.uniforms.uBloomFactor = uniforms.bloomFactor;
        shader.uniforms.uHdrRangeTime = uniforms.hdrRangeTime;
        shader.uniforms.uNormalMap = { value: normalMap };
        shader.uniforms.uDissolveMask = { value: dissolveMask };
        // The worldgfx `environment_map` cube, through the shared holder so a preset switch
        // reaches this compiled material without a recompile (`environmentCube.ts`). When a
        // preset declares none the sample is (0, 0, 0, 0) and length() == 0 collapses the
        // breath to the sin-only fallback.
        shader.uniforms.uEnvironmentMap = environmentMapUniform;

        shader.vertexShader = VERTEX_PREAMBLE + shader.vertexShader;
        shader.vertexShader = shader.vertexShader.replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>\n${VERTEX_BODY}`,
        );

        shader.fragmentShader = FRAGMENT_PREAMBLE + shader.fragmentShader;
        shader.fragmentShader = shader.fragmentShader.replace(
            '#include <opaque_fragment>',
            `#include <opaque_fragment>\n${FRAGMENT_OUTPUT}`,
        );
    };

    const animatable = { time: uniforms.uvAnimationTime };
    registerAnimatables(animatable);
    mat.userData.pdxAnimatable = animatable;

    return uniforms;
}
