/**
 * 舰船专属着色器注入 — 对齐 `gfx/FX/pdxmesh_ship.fxh:121-295`。
 *
 * 覆盖原版舰船常用开关：
 * - `USE_FLOWMAP`（双相位流动 UV 混合，`uvAnimationDir.x` 控制强度）
 * - `EMISSIVE_RECOLOR`（用 `PrimaryColor` 重染色自发光区域）
 * - 战损叠加（`damageProgress` 控制 `ShipVars.b` 阈值与灼烧边缘）
 * - `RIM_LIGHT`（菲涅尔边缘光）
 * - `CLOAKED`（三平面扫描噪点 + 沿 Z 轴展开的光学迷彩透明过渡）
 * - `EMISSIVE_NOISE`（三维 Voronoi 噪点脉冲）
 */
import * as THREE from 'three';
import { registerAnimatables } from '../shaderAnimation';
import { pdxHelperFunctions, pdxNormalFragmentMaps, pdxRoughnessFragment, pdxMetalnessFragment } from '../pdxShaders';

export interface ShipFxFlags {
    flowmap?: boolean;
    cloaked?: boolean;
    rimLight?: boolean;
    emissiveNoise?: boolean;
    emissiveUseEmpireMask?: boolean;
    animateUv?: boolean;
}

export interface ShipFxUniforms {
    uvAnimationDir: { value: THREE.Vector2 };
    uvAnimationTime: { value: number };
    bloomFactor: { value: number };
    primaryColor: { value: THREE.Color };
    emissiveRecolorCrunch: { value: number };
    cloakProgress: { value: number };
    damageProgress: { value: number };
    zBounds: { value: THREE.Vector2 };
    rimColor: { value: THREE.Color };
    rimStart: { value: number };
    rimStop: { value: number };
    flags: ShipFxFlags;
}

const VERTEX_PREAMBLE = /* glsl */ `
varying vec3 vShipObjPos;
varying vec3 vShipObjNormal;
varying vec3 vShipWorldPos;
varying vec3 vShipWorldNormal;
`;

const VERTEX_BODY = /* glsl */ `
#include <project_vertex>
vShipObjPos = transformed;
vShipObjNormal = normalize(objectNormal);
vec4 shipW = modelMatrix * vec4(transformed, 1.0);
vShipWorldPos = shipW.xyz;
vShipWorldNormal = normalize(mat3(modelMatrix) * objectNormal);
`;

const FRAGMENT_PREAMBLE = /* glsl */ `
uniform vec2 uShipUvAnimDir;
uniform float uShipUvAnimTime;
uniform float uShipBloomFactor;
uniform vec3 uShipPrimaryColor;
uniform float uShipEmissiveCrunch;
uniform float uShipCloakProgress;
uniform float uShipDamageProgress;
uniform vec2 uShipZBounds;
uniform vec3 uShipRimColor;
uniform float uShipRimStart;
uniform float uShipRimStop;
uniform float uShipUseFlowmap;
uniform float uShipAnimateUv;
uniform float uShipCloaked;
uniform float uShipRimEnabled;
uniform float uShipEmissiveNoise;
uniform float uShipEmissiveEmpireMask;
varying vec3 vShipObjPos;
varying vec3 vShipObjNormal;
varying vec3 vShipWorldPos;
varying vec3 vShipWorldNormal;

float shipHash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
}

float shipVoronoi(vec3 p, float scale, vec2 shift) {
    vec2 g = p.xy * scale + shift;
    vec2 n = floor(g);
    vec2 f = fract(g);
    float minDist = 1.0;
    for (int y = -1; y <= 1; y++) {
        for (int x = -1; x <= 1; x++) {
            vec2 off = vec2(float(x), float(y));
            float h = shipHash21(n + off);
            vec2 pt = off + vec2(h, fract(h * 17.3));
            minDist = min(minDist, length(pt - f));
        }
    }
    return minDist;
}

float shipCloakNoise(vec3 pos, vec3 nrm, float t) {
    vec3 w = abs(nrm);
    w = w / max(w.x + w.y + w.z, 0.0001);
    vec2 uvx = abs(pos.yz * 0.2) + vec2(t * 0.2, 0.0);
    vec2 uvy = abs(pos.xz * 0.2) + vec2(t * 0.2, 0.0);
    vec2 uvz = abs(pos.xy * 0.2) + vec2(t * 0.2, 0.0);
    float nx = shipHash21(floor(uvx * 20.0));
    float ny = shipHash21(floor(uvy * 20.0));
    float nz = shipHash21(floor(uvz * 20.0));
    return nx * w.x + ny * w.y + nz * w.z;
}
`;

// 漫反射与流光/UV滚动/战损/帝国色重染（在 map_fragment 阶段处理）
const FRAGMENT_MAP_PATCH = /* glsl */ `
float shipEmissiveLocal = 0.0;
#ifdef USE_MAP
{
    vec2 shipUv = vMapUv;
    vec4 shipDiff;
    if (uShipUseFlowmap > 0.5) {
        #ifdef USE_NORMALMAP
            vec2 flowVec = (texture2D(normalMap, vNormalMapUv).xy - 0.5) * 2.0 * uShipUvAnimDir.x;
        #else
            vec2 flowVec = uShipUvAnimDir;
        #endif
        float f0 = fract(uShipUvAnimTime);
        float f1 = fract(uShipUvAnimTime + 0.5);
        float blendW = abs(f0 * 2.0 - 1.0);
        shipDiff = mix(texture2D(map, shipUv + flowVec * f0), texture2D(map, shipUv + flowVec * f1), blendW);
        shipEmissiveLocal = shipDiff.a;
    } else if (uShipAnimateUv > 0.5) {
        shipDiff = texture2D(map, shipUv + uShipUvAnimDir * uShipUvAnimTime);
        #ifdef USE_NORMALMAP
            shipEmissiveLocal = texture2D(normalMap, vNormalMapUv).b;
        #endif
    } else {
        shipDiff = texture2D(map, shipUv);
        #ifdef USE_NORMALMAP
            shipEmissiveLocal = texture2D(normalMap, vNormalMapUv).b;
        #endif
    }

    // 战损叠加（无独立 CustomTexture2 时基于程序噪点模拟灼烧遮罩与边缘光，严格遵循 ShipVars.b 区间 [0.5, 1.0]）
    float shipDmgAlpha = clamp((uShipDamageProgress - 0.5) / 0.5, 0.0, 1.0);
    float dmgNoise = shipVoronoi(vShipObjPos, 3.5, vec2(0.0));
    float dmgMask = 0.0;
    float dmgEdge = 0.0;
    if (shipDmgAlpha > 0.001) {
        float dmgRaw = (dmgNoise - (1.0 - shipDmgAlpha)) * 5.0;
        dmgEdge = clamp(1.0 - abs((dmgRaw - 0.5) * 2.0), 0.0, 1.0);
        dmgMask = clamp(dmgRaw, 0.0, 1.0);
        vec3 charred = vec3(0.07, 0.06, 0.05);
        shipDiff.rgb = mix(shipDiff.rgb, charred, dmgMask);
        shipDiff.rgb += vec3(10.0, 6.6, 0.1) * dmgEdge * 0.35;
        shipEmissiveLocal *= (1.0 - dmgMask);
    }

    // 帝国色重染自发光（pdxmesh_ship.fxh:171-183）
    float peak = max(shipDiff.r, max(shipDiff.g, shipDiff.b));
    float crunch = uShipUseFlowmap > 0.5 ? 1.0 : uShipEmissiveCrunch;
    float empireMask = 1.0;
    #ifdef USE_ROUGHNESSMAP
        if (uShipEmissiveEmpireMask > 0.5) {
            empireMask = floor(texture2D(roughnessMap, vRoughnessMapUv).r + 0.95);
        }
        float shipFlagMask = texture2D(roughnessMap, vRoughnessMapUv).r;
        // Gamma 空间基地色染色（pdxmesh_ship.fxh:197-198），钳制下界避免 pow(0.0, ...) 产生 NaN
        vec3 gammaCol = pow(max(shipDiff.rgb, vec3(1e-6)), vec3(1.0 / 2.2));
        gammaCol = mix(gammaCol, gammaCol * (shipFlagMask * uShipPrimaryColor), shipFlagMask);
        shipDiff.rgb = pow(max(gammaCol, vec3(1e-6)), vec3(2.2));
    #endif
    shipDiff.rgb = mix(
        shipDiff.rgb,
        vec3(peak) * uShipPrimaryColor,
        clamp(shipEmissiveLocal * crunch * empireMask * 0.5, 0.0, 1.0)
    );
    diffuseColor *= shipDiff;
}
#endif
`;

const FRAGMENT_EMISSIVE_PATCH = /* glsl */ `
#ifdef USE_NORMALMAP
    float shipEmMask = texture2D(normalMap, vNormalMapUv).b;
    #ifdef USE_MAP
        totalEmissiveRadiance = texture2D(map, vMapUv).rgb * shipEmMask * uShipBloomFactor;
    #else
        totalEmissiveRadiance = vec3(shipEmMask) * uShipBloomFactor;
    #endif
#endif
`;

const FRAGMENT_OPAQUE_PATCH = /* glsl */ `
#include <opaque_fragment>
{
    vec3 shipToCam = normalize(cameraPosition - vShipWorldPos);
    vec3 shipN = normalize(vShipWorldNormal);

    if (uShipRimEnabled > 0.5) {
        float rim = smoothstep(uShipRimStart, uShipRimStop, 1.0 - max(0.0, dot(shipN, shipToCam)));
        gl_FragColor.rgb = mix(gl_FragColor.rgb, uShipRimColor, clamp(rim, 0.0, 1.0));
    }

    if (uShipEmissiveNoise > 0.5) {
        #ifdef USE_ROUGHNESSMAP
            float noiseMask = texture2D(roughnessMap, vRoughnessMapUv).g;
            if (noiseMask > 0.05) {
                float vn = shipVoronoi(vShipObjPos, 2.0, vec2(3.0 * uShipUvAnimTime))
                         + shipVoronoi(vShipObjPos.yzx, 2.0, vec2(4.0 * uShipUvAnimTime))
                         + shipVoronoi(vShipObjPos.zxy, 2.0, vec2(3.5 * uShipUvAnimTime));
                gl_FragColor.rgb *= vn * 0.85 * (noiseMask - 0.05);
            }
        #endif
    }

    if (uShipCloaked > 0.5) {
        float zLen = max(0.001, uShipZBounds.y - uShipZBounds.x);
        float zOff = (vShipObjPos.z / (zLen * 1.2)) + 0.5;
        float span = 0.2;
        float decloakFade = clamp(uShipCloakProgress / span, 0.0, 1.0);
        float prog = uShipCloakProgress * (1.0 + 2.0 * span);
        float cloakTex = shipCloakNoise(vShipObjPos, vShipObjNormal, uShipUvAnimTime);
        float fadeRes = clamp((1.0 - (zOff - (prog - span)) / span) - cloakTex * 0.65, 0.0, 1.0) * decloakFade;
        float fresnel = clamp(smoothstep(-0.8, 0.0, dot(shipN, -shipToCam)), 0.0, 1.0);
        vec3 cloakColor = mix(uShipPrimaryColor, vec3(cloakTex), 0.1) * 3.2;
        gl_FragColor.rgb = mix(gl_FragColor.rgb, cloakColor * fadeRes, fadeRes);
        gl_FragColor.a = mix(1.0, 0.3 * fresnel, fadeRes);
    }
}
`;

export function installShipMaterial(
    mat: THREE.MeshStandardMaterial,
    flags: ShipFxFlags,
    options: { bloomFactor?: number; primaryColor?: THREE.Color } = {},
): ShipFxUniforms {
    const uniforms: ShipFxUniforms = {
        uvAnimationDir: { value: new THREE.Vector2(0.0, 0.0) },
        uvAnimationTime: { value: 0.0 },
        bloomFactor: { value: Math.min(options.bloomFactor ?? 1.0, 5.0) },
        primaryColor: { value: (options.primaryColor ?? new THREE.Color(0x3399ff)).clone() },
        emissiveRecolorCrunch: { value: 1.0 },
        cloakProgress: { value: flags.cloaked ? 0.65 : 0.0 },
        damageProgress: { value: 0.0 },
        zBounds: { value: new THREE.Vector2(-10, 10) },
        rimColor: { value: new THREE.Color(0x88bbff) },
        rimStart: { value: 0.45 },
        rimStop: { value: 0.95 },
        flags,
    };

    if (flags.cloaked) {
        mat.transparent = true;
        mat.depthWrite = false;
    }

    mat.onBeforeCompile = (shader) => {
        shader.uniforms.uShipUvAnimDir = uniforms.uvAnimationDir;
        shader.uniforms.uShipUvAnimTime = uniforms.uvAnimationTime;
        shader.uniforms.uShipBloomFactor = uniforms.bloomFactor;
        shader.uniforms.uShipPrimaryColor = uniforms.primaryColor;
        shader.uniforms.uShipEmissiveCrunch = uniforms.emissiveRecolorCrunch;
        shader.uniforms.uShipCloakProgress = uniforms.cloakProgress;
        shader.uniforms.uShipDamageProgress = uniforms.damageProgress;
        shader.uniforms.uShipZBounds = uniforms.zBounds;
        shader.uniforms.uShipRimColor = uniforms.rimColor;
        shader.uniforms.uShipRimStart = uniforms.rimStart;
        shader.uniforms.uShipRimStop = uniforms.rimStop;
        shader.uniforms.uShipUseFlowmap = { value: flags.flowmap ? 1 : 0 };
        shader.uniforms.uShipAnimateUv = { value: flags.animateUv ? 1 : 0 };
        shader.uniforms.uShipCloaked = { value: flags.cloaked ? 1 : 0 };
        shader.uniforms.uShipRimEnabled = { value: flags.rimLight ? 1 : 0 };
        shader.uniforms.uShipEmissiveNoise = { value: flags.emissiveNoise ? 1 : 0 };
        shader.uniforms.uShipEmissiveEmpireMask = { value: flags.emissiveUseEmpireMask ? 1 : 0 };

        shader.vertexShader = VERTEX_PREAMBLE + shader.vertexShader;
        shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', VERTEX_BODY);

        shader.fragmentShader = pdxHelperFunctions + FRAGMENT_PREAMBLE + shader.fragmentShader;
        shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', FRAGMENT_MAP_PATCH);
        if (mat.normalMap) {
            shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', pdxNormalFragmentMaps);
        }
        if (mat.roughnessMap) {
            shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>', pdxRoughnessFragment);
            shader.fragmentShader = shader.fragmentShader.replace('#include <metalnessmap_fragment>', pdxMetalnessFragment);
        }
        shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', FRAGMENT_EMISSIVE_PATCH);
        shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', FRAGMENT_OPAQUE_PATCH);
    };

    const key = `pdx-ship-v1-${flags.flowmap ? 1 : 0}${flags.cloaked ? 1 : 0}${flags.rimLight ? 1 : 0}${flags.emissiveNoise ? 1 : 0}${flags.animateUv ? 1 : 0}`;
    mat.customProgramCacheKey = () => key;

    const animatable = { time: uniforms.uvAnimationTime };
    mat.userData.pdxAnimatable = animatable;
    registerAnimatables(animatable);
    return uniforms;
}
