/**
 * PdxMeshGravitySnare 材质注入 — 对齐 `gfx/FX/pdxmesh_gravity_snare.fxh:30-79`。
 *
 * 还原双 UV 流动护盾光晕（`NormalMap.a` 经 `uv1 + time * dir` 滚动）、
 * 菲涅尔边缘光环，以及随镜头距离淡出的双层网格（`NormalMap.b` / `NormalMap.g`）。
 */
import * as THREE from 'three';
import { registerAnimatables } from '../shaderAnimation';

export interface GravitySnareUniforms {
    normalMap: { value: THREE.Texture };
    uvAnimationDir: { value: THREE.Vector2 };
    uvAnimationTime: { value: number };
    emissiveRecolorCrunch: { value: number };
    bloomFactor: { value: number };
}

let sharedBlackFallback: THREE.DataTexture | null = null;
function makeBlackTexture(): THREE.DataTexture {
    if (!sharedBlackFallback) {
        sharedBlackFallback = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1);
        sharedBlackFallback.needsUpdate = true;
    }
    return sharedBlackFallback;
}

const VERTEX_PREAMBLE = /* glsl */ `
varying vec3 vGsWorldPos;
varying vec3 vGsWorldNormal;
varying vec2 vGsUv0;
varying vec2 vGsUv1;
`;

const VERTEX_BODY = /* glsl */ `
#include <project_vertex>
vec4 gsWorld = modelMatrix * vec4(transformed, 1.0);
vGsWorldPos = gsWorld.xyz;
vGsWorldNormal = normalize(mat3(modelMatrix) * objectNormal);
vGsUv0 = uv;
#ifdef USE_UV1
    vGsUv1 = uv1;
#else
    vGsUv1 = uv;
#endif
`;

const FRAGMENT_PREAMBLE = /* glsl */ `
uniform sampler2D uGsNormalMap;
uniform vec2 uGsUvAnimDir;
uniform float uGsUvAnimTime;
uniform float uGsCrunch;
uniform float uGsBloomFactor;
varying vec3 vGsWorldPos;
varying vec3 vGsWorldNormal;
varying vec2 vGsUv0;
varying vec2 vGsUv1;

float gsDistanceFade(float currentDistance, float minDistance) {
    return 1.0 - clamp(currentDistance / minDistance, 0.0, 1.0);
}
`;

const FRAGMENT_BODY = /* glsl */ `
vec3 posToCam = vGsWorldPos - cameraPosition;
float distToCam = length(posToCam);
vec3 eyeDir = distToCam > 0.0001 ? posToCam / distToCam : vec3(0.0, 0.0, -1.0);
float ndotv = dot(-eyeDir, normalize(vGsWorldNormal));

vec4 shieldDiffuseWithAlpha = texture2D(map, vGsUv0);
vec4 allMasks = texture2D(uGsNormalMap, vGsUv0);
vec3 shieldDiffuse = shieldDiffuseWithAlpha.rgb;
float auraFacesOne = texture2D(uGsNormalMap, vGsUv1 + uGsUvAnimTime * uGsUvAnimDir).a;

float auraEdges = allMasks.r;
vec3 auraColor = max(auraFacesOne, auraEdges * uGsCrunch) * shieldDiffuse;
float auraAlpha = clamp(auraEdges + auraFacesOne, 0.0, 0.9);
float fresnelAura = smoothstep(0.5, 0.0, ndotv);
vec4 finalAura = vec4(shieldDiffuse * auraColor, auraAlpha * fresnelAura);

float fresnelGrid = pow(smoothstep(0.0, 1.25, ndotv), 2.0);
float denseFade = gsDistanceFade(distToCam, 100.0);
float largeFade = gsDistanceFade(distToCam, 300.0);
float denseAlpha = allMasks.b * fresnelGrid * denseFade;
float largeAlpha = allMasks.g * fresnelGrid * largeFade;

float bgIntensity = shieldDiffuseWithAlpha.a;
float bgAlpha = clamp(distToCam / 10000.0, bgIntensity, bgIntensity * 4.0);
float finalAlpha = max(max(denseAlpha, largeAlpha), bgAlpha);
vec4 finalGrid = vec4(shieldDiffuse * uGsCrunch, finalAlpha);

vec4 gsOut = finalGrid + finalAura;
gsOut.rgb *= uGsBloomFactor;
gl_FragColor = vec4(gsOut.rgb, clamp(gsOut.a, 0.0, 1.0));
`;

export function installGravitySnareMaterial(
    mat: THREE.MeshBasicMaterial,
    options: { normalMap?: THREE.Texture | null; bloomFactor?: number } = {},
): GravitySnareUniforms {
    const uniforms: GravitySnareUniforms = {
        normalMap: { value: options.normalMap ?? makeBlackTexture() },
        uvAnimationDir: { value: new THREE.Vector2(0.05, 0.0) },
        uvAnimationTime: { value: 0.0 },
        emissiveRecolorCrunch: { value: 1.5 },
        bloomFactor: { value: Math.min(options.bloomFactor ?? 1.0, 5.0) },
    };

    mat.onBeforeCompile = (shader) => {
        shader.uniforms.uGsNormalMap = uniforms.normalMap;
        shader.uniforms.uGsUvAnimDir = uniforms.uvAnimationDir;
        shader.uniforms.uGsUvAnimTime = uniforms.uvAnimationTime;
        shader.uniforms.uGsCrunch = uniforms.emissiveRecolorCrunch;
        shader.uniforms.uGsBloomFactor = uniforms.bloomFactor;

        shader.vertexShader = VERTEX_PREAMBLE + shader.vertexShader;
        shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', VERTEX_BODY);

        shader.fragmentShader = FRAGMENT_PREAMBLE + shader.fragmentShader;
        shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', FRAGMENT_BODY);
    };

    mat.customProgramCacheKey = () => 'pdx-gravity-snare-v1';
    const animatable = { time: uniforms.uvAnimationTime };
    mat.userData.pdxAnimatable = animatable;
    registerAnimatables(animatable);
    return uniforms;
}
