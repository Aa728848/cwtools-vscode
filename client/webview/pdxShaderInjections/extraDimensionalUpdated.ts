/**
 * `PdxMeshExtraDimensionalShipUpdated` -- the flowmap variant of the ExtraD hull.
 *
 * Engine source: `gfx/FX/pdxmesh_ship.fxh:331-400` (`PixelPdxMeshExtraDimensionalShipUpdated`),
 * Effect at `gfx/FX/pdxmesh.shader:4079-4094`. It is a different program from the classic
 * `PixelPdxMeshExtraDimensionalShip`: the normal map is used as a flow map, the diffuse map is
 * sampled at three phase-shifted flowmap coordinates, a cubemap panning noise drives the phase,
 * and the rim hue is coloured by `ShipVars.r` (`emissive_recolor_crunch`). Routing this Effect to
 * the classic injection would read the normal map as a normal and paint a stationary hull.
 *
 * Like the classic variant this is an unlit `MeshBasicMaterial` fragment; the engine's
 * `BlendStateAlphaBlend` + `DepthStencilNoZWrite` + `RasterizerStateNoCulling` are the
 * transparent / depth-write-off / DoubleSide triple on the material.
 *
 * `vUVAnimationDir.y` is repurposed as the flow speed by the engine (the constant buffer is full);
 * the host's `uv_animation_direction[1]` is passed through unchanged.
 */
import * as THREE from 'three';
import { registerAnimatables } from '../shaderAnimation';
import { environmentMapUniform } from '../environmentCube';

export interface ExtraDimensionalUpdatedUniforms {
    /** ShipConstants.PrimaryColor: the dissolve edge's base colour. */
    primaryColor: { value: THREE.Vector4 };
    /** ShipVars.b: the dissolve threshold (`dissolve_on_death`). */
    dissolveAmount: { value: number };
    /** ShipVars.r: the rim hue's recolour crunch. */
    emissiveRecolorCrunch: { value: number };
    /** `vUVAnimationDir.y`, repurposed as the flow-speed multiplier. */
    flowSpeed: { value: number };
    /** `HdrRange_Time_ClipHeight.y`, advanced by the global shader clock. */
    time: { value: number };
}

interface ExtraDimensionalUpdatedTextures {
    /** The engine's NormalMap slot -- here a flow map, and also the dissolve's NdotU source. */
    normalMap?: THREE.Texture;
    /** `CustomTexture2`, the dissolve mask. 1x1 white means "never clip". */
    dissolveMask?: THREE.Texture;
}

// 懒加载共享兜底贴图，避免重复创建泄漏显存
const sharedFlatTextures = new Map<number, THREE.DataTexture>();

function makeFlatTexture(value: number): THREE.DataTexture {
    const existing = sharedFlatTextures.get(value);
    if (existing) return existing;
    const data = new Uint8Array([value, value, value, 255]);
    const texture = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
    sharedFlatTextures.set(value, texture);
    return texture;
}

const VERTEX_PARS = /* glsl */ `
varying vec2 vPdxUv;
varying vec3 vWorldPos;
varying vec3 vSphereLocal;
varying vec3 vNormalW;
varying vec3 vShipLocation;
`;

const VERTEX_BODY = /* glsl */ `
vPdxUv = uv;
vSphereLocal = position;
vec4 pdxWorld4 = modelMatrix * vec4(position, 1.0);
vWorldPos = pdxWorld4.xyz;
vNormalW = normalize(mat3(modelMatrix) * normal);
vShipLocation = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
`;

const FRAGMENT_PREAMBLE = /* glsl */ `
varying vec2 vPdxUv;
varying vec3 vWorldPos;
varying vec3 vSphereLocal;
varying vec3 vNormalW;
varying vec3 vShipLocation;

uniform vec4 uPrimaryColor;
uniform float uDissolveAmount;
uniform float uEmissiveRecolorCrunch;
uniform float uFlowSpeed;
uniform float uTime;
uniform sampler2D uNormalMap;
uniform sampler2D uDissolveMask;
uniform samplerCube uEnvironmentMap;

// gfx/FX/standardfuncsgfx.fxh:542 (G/A packed normal; also the dissolve's NdotU source).
vec3 pdxUnpackRRxGNormal(vec4 n) {
    float x = n.g * 2.0 - 1.0;
    float y = n.a * 2.0 - 1.0;
    y = -y;
    float z = sqrt(clamp(1.0 - x * x - y * y, 0.0, 1.0));
    return vec3(x, y, z);
}

vec3 pdxHsvToRgb(vec3 c) {
    vec4 K = vec4(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0);
    vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
    return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
}

// The engine calls smoothstep(0.65, 0.25, x), a reversed-edge pair GLSL leaves undefined.
float pdxRimRamp(float x) {
    float t = clamp((x - 0.65) / (0.25 - 0.65), 0.0, 1.0);
    return t * t * (3.0 - 2.0 * t);
}
`;

const FRAGMENT_OUTPUT = /* glsl */ `
{
    vec4 vDiffuse = texture2D(map, vPdxUv);
    vec3 vInNormal = normalize(vNormalW);
    vec4 vNormalMap = texture2D(uNormalMap, vPdxUv);

    // pdxmesh_ship.fxh:340-346: world-space flow map, anchored at the ship's origin.
    vec2 vWorldSpaceUvs = vWorldPos.xz / 45.0 - vShipLocation.xz / 52.5;
    vec2 flowmap = -1.0 * ((vNormalMap.xy * 2.0 - 1.0) / 10.0);
    vec2 flowmapCorrection = vWorldSpaceUvs - flowmap * 0.5;

    // pdxmesh_ship.fxh:349-354: 改为标准 textureCube 兼容 WebGL1 与 WebGL2（three r184 不再启用 textureCubeLodEXT）
    vec3 panningNoise = textureCube(
        uEnvironmentMap,
        sin(vSphereLocal.xyz * 0.1 + vec3(uTime) * 0.125) + vInNormal
    ).rgb;
    float timeDistortion1 = fract((panningNoise.x + panningNoise.y) * 0.75 + uTime * uFlowSpeed);

    vec4 vColor = vec4(
        texture2D(map, flowmap * timeDistortion1 + flowmapCorrection).rgb
            * clamp((1.0 - abs((timeDistortion1 - 0.5) * 2.0)) * 1.5, 0.0, 1.0),
        vDiffuse.a
    );

    float timeDistortion2 = fract(timeDistortion1 + 2.0 / 3.0);
    vColor.rgb += texture2D(map, flowmap * timeDistortion2 + flowmapCorrection + 1.0 / 3.0).rgb
        * clamp((1.0 - abs((timeDistortion2 - 0.5) * 2.0)) * 1.5, 0.0, 1.0);

    float timeDistortion3 = fract(timeDistortion1 + 1.0 / 3.0);
    vColor.rgb += texture2D(map, flowmap * timeDistortion3 + flowmapCorrection + 2.0 / 3.0).rgb
        * clamp((1.0 - abs((timeDistortion3 - 0.5) * 2.0)) * 1.5, 0.0, 1.0);

    vColor.rgb *= 0.5;

    // pdxmesh_ship.fxh:377-381: reflection pulse on the vertex normal.
    vec3 vEyeDir = normalize(vWorldPos - cameraPosition);
    vec3 reflection = reflect(vEyeDir, vInNormal);
    float pulse = 0.9 + 0.1 * sin(
        3.141 * length(textureCube(uEnvironmentMap, reflection).rgb)
        + uTime - vSphereLocal.x * vSphereLocal.y * 0.01
    );
    vColor.rgb *= 1.0 + pow(max(pulse, 1e-6), 40.0) * 1.5 / max(vDiffuse.a, 0.001);

    // pdxmesh_ship.fxh:384-391: darken by view angle, then rim hue keyed by ShipVars.r.
    vec3 pdxCamBackward = normalize(vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]));
    float vDot = dot(vInNormal, -pdxCamBackward);
    vColor.rgb = mix(
        vColor.rgb * (1.0 - abs(vDot)),
        vColor.rgb,
        clamp(max(max(vColor.r, vColor.g), vColor.b) * 2.0, 0.0, 1.0)
    );
    float lerpFactor = pdxRimRamp(abs(vDot));
    float hue = mix(0.4, uEmissiveRecolorCrunch, lerpFactor * lerpFactor * lerpFactor);
    vec3 RimColor = pdxHsvToRgb(vec3(hue, 0.9, 1.0));
    vColor.rgb = max(vColor.rgb, RimColor * (lerpFactor * 1.5) / max(vDiffuse.a, 0.001));

    // gfx/FX/pdxmesh_ship.fxh:75-94: ApplyDissolve, with CustomTexture2 as the mask.
    float vDissolveTex = texture2D(uDissolveMask, vPdxUv).r;
    float vTimeD = -uDissolveAmount;
    const float vTimeOffset = 1.3;
    float vD = vTimeOffset - vTimeD * vTimeOffset - vDissolveTex - 0.01;
    if (vD < 0.0) discard;

    float NdotU = pdxUnpackRRxGNormal(texture2D(uNormalMap, vPdxUv)).y * 0.5 + 0.5;
    vColor.rgb += uPrimaryColor.rgb * 10.0 * NdotU
        * pow(max(clamp(1.0 - vD * 3.0, 0.0, 1.0), 1e-6), 5.0);

    gl_FragColor = vColor;
}
`;

export function installExtraDimensionalUpdatedMaterial(
    mat: THREE.MeshBasicMaterial,
    extraTextures: ExtraDimensionalUpdatedTextures = {},
): ExtraDimensionalUpdatedUniforms {
    const uniforms: ExtraDimensionalUpdatedUniforms = {
        primaryColor: { value: new THREE.Vector4(1.0, 1.0, 1.0, 1.0) },
        dissolveAmount: { value: 0.0 },
        emissiveRecolorCrunch: { value: 0.0 },
        flowSpeed: { value: 0.0 },
        time: { value: 0.0 },
    };

    const normalMap = extraTextures.normalMap ?? makeFlatTexture(128);
    const dissolveMask = extraTextures.dissolveMask ?? makeFlatTexture(255);

    const previous = mat.onBeforeCompile;
    mat.onBeforeCompile = (shader, renderer) => {
        if (typeof previous === 'function') previous.call(mat, shader, renderer);

        shader.uniforms.uPrimaryColor = uniforms.primaryColor;
        shader.uniforms.uDissolveAmount = uniforms.dissolveAmount;
        shader.uniforms.uEmissiveRecolorCrunch = uniforms.emissiveRecolorCrunch;
        shader.uniforms.uFlowSpeed = uniforms.flowSpeed;
        shader.uniforms.uTime = uniforms.time;
        shader.uniforms.uNormalMap = { value: normalMap };
        shader.uniforms.uDissolveMask = { value: dissolveMask };
        shader.uniforms.uEnvironmentMap = environmentMapUniform;

        shader.vertexShader = VERTEX_PARS + shader.vertexShader;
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

    // One object: the registry steps this `.time`, and the material's own teardown hands the same
    // object back through `unregisterAnimatables` (a second `{ time }` wrapper would leave the
    // registered one in the set for the life of the page).
    const animatable = { time: uniforms.time };
    registerAnimatables(animatable);
    mat.userData.pdxAnimatable = animatable;
    return uniforms;
}
