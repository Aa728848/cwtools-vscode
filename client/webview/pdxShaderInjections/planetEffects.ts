/**
 * 行星 / 云层 / 熔岩 / 气态 / 小行星 / WPO / Erosion 着色器注入
 * — 对齐 `gfx/FX/pdxmesh.shader`（lines 266-318, 611-775, 1083-1086）。
 */
import * as THREE from 'three';
import { registerAnimatables } from '../shaderAnimation';
import { pdxHelperFunctions, pdxNormalFragmentMaps, pdxRoughnessFragment, pdxMetalnessFragment } from '../pdxShaders';

export type PlanetShaderVariant = 'planet' | 'gasGiant' | 'molten' | 'clouds' | 'asteroid' | 'terra';

export interface PlanetFxUniforms {
    time: { value: number };
    atmosphereColor: { value: THREE.Color };
    atmosphereIntensity: { value: number };
    atmosphereWidth: { value: number };
    bloomFactor: { value: number };
    sunDir: { value: THREE.Vector3 };
    cityLightsStrength: { value: number };
}

export interface WpoUniforms {
    time: { value: number };
    direction: { value: THREE.Vector2 };
    speed: { value: number };
    scale: { value: number };
    offsetStrength: { value: number };
    erosion: { value: THREE.Vector4 };
}

const PLANET_VERTEX_PREAMBLE = /* glsl */ `
varying vec3 vPdxPlanetWorldPos;
varying vec3 vPdxPlanetWorldNormal;
`;

const PLANET_VERTEX_BODY = /* glsl */ `
#include <project_vertex>
vec4 pWorld = modelMatrix * vec4(transformed, 1.0);
vPdxPlanetWorldPos = pWorld.xyz;
vec3 pWorldN = mat3(modelMatrix) * objectNormal;
vPdxPlanetWorldNormal = length(pWorldN) > 1e-5 ? normalize(pWorldN) : vec3(0.0, 1.0, 0.0);
`;

const PLANET_FRAGMENT_PREAMBLE = /* glsl */ `
uniform float uPlanetTime;
uniform vec3 uPlanetAtmoColor;
uniform float uPlanetAtmoIntensity;
uniform float uPlanetAtmoWidth;
uniform float uPlanetBloomFactor;
uniform vec3 uPlanetSunDir;
uniform float uPlanetCityLights;
uniform float uPlanetIsClouds;
uniform float uPlanetIsMolten;
uniform float uPlanetIsGasGiant;
varying vec3 vPdxPlanetWorldPos;
varying vec3 vPdxPlanetWorldNormal;

float planetHash2(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
`;

const PLANET_OPAQUE_PATCH = /* glsl */ `
#include <opaque_fragment>
{
    vec3 pn = length(vPdxPlanetWorldNormal) > 1e-5 ? normalize(vPdxPlanetWorldNormal) : vec3(0.0, 1.0, 0.0);
    vec3 viewDelta = cameraPosition - vPdxPlanetWorldPos;
    vec3 pv = length(viewDelta) > 1e-5 ? normalize(viewDelta) : vec3(0.0, 0.0, 1.0);
    float ndotv = clamp(dot(pn, pv), 0.0, 1.0);
    vec3 sunN = length(uPlanetSunDir) > 1e-5 ? normalize(uPlanetSunDir) : vec3(1.0, 0.0, 0.0);
    float sunAlign = dot(pn, sunN) * 0.5 + 0.5;

    if (uPlanetIsClouds > 0.5) {
        // 云层边缘柔化（pdxmesh.shader:611-616）
        float edgeFade = smoothstep(0.02, 0.35, ndotv);
        gl_FragColor.a *= edgeFade;
    } else if (uPlanetIsMolten > 0.5) {
        // 熔岩星暗面脉冲裂纹自发光
        float pulse = 0.8 + 0.2 * sin(uPlanetTime * 1.4 + vPdxPlanetWorldPos.y * 2.0);
        #ifdef USE_NORMALMAP
            float lavaMask = texture2D(normalMap, vNormalMapUv).b;
            gl_FragColor.rgb += vec3(1.8, 0.55, 0.1) * lavaMask * pulse * min(uPlanetBloomFactor, 2.0) * 0.45;
        #endif
    } else if (uPlanetIsGasGiant > 0.5) {
        // 气态巨行星柔和大气边缘（钳制 pow 基数避免 0^2.2 产生 NaN 导致全屏 bloom 黑屏）
        if (uPlanetAtmoIntensity > 0.001) {
            float limb = pow(max(1.0 - ndotv, 1e-6), 2.2);
            gl_FragColor.rgb = mix(gl_FragColor.rgb, uPlanetAtmoColor, clamp(limb * uPlanetAtmoIntensity * 0.45, 0.0, 0.8));
        }
    } else {
        // 仅在行星类明确配置了大气强度时混入边缘散射，避免无大气/荒芜星球被染成蓝白灯泡
        if (uPlanetAtmoIntensity > 0.001) {
            float toCam = clamp(1.0 - ndotv + uPlanetAtmoWidth, 0.0, 1.0);
            float atmo = mix(toCam, toCam * sunAlign, 0.5);
            gl_FragColor.rgb = mix(gl_FragColor.rgb, uPlanetAtmoColor, clamp(atmo * atmo * uPlanetAtmoIntensity * 0.35, 0.0, 0.75));
        }

        #ifdef USE_ROUGHNESSMAP
            if (uPlanetCityLights > 0.01) {
                float darkSide = clamp(1.0 - sunAlign * 1.6, 0.0, 1.0);
                float cityMask = texture2D(roughnessMap, vRoughnessMapUv).r;
                float sparkle = step(0.75, planetHash2(floor(vRoughnessMapUv * 128.0)));
                gl_FragColor.rgb += vec3(1.0, 0.82, 0.52) * darkSide * cityMask * sparkle * uPlanetCityLights * 0.65;
            }
        #endif
    }
    gl_FragColor.rgb = clamp(gl_FragColor.rgb * min(uPlanetBloomFactor, 1.6), vec3(0.0), vec3(2.5));
}
`;

export function installPlanetMaterial(
    mat: THREE.MeshStandardMaterial,
    variant: PlanetShaderVariant,
    options: {
        atmosphereColor?: [number, number, number];
        atmosphereIntensity?: number;
        atmosphereWidth?: number;
        bloomFactor?: number;
    } = {},
): PlanetFxUniforms {
    const atmoRgb = options.atmosphereColor ?? [0.35, 0.55, 0.9];
    const uniforms: PlanetFxUniforms = {
        time: { value: 0.0 },
        atmosphereColor: { value: new THREE.Color().setRGB(atmoRgb[0], atmoRgb[1], atmoRgb[2], THREE.SRGBColorSpace) },
        atmosphereIntensity: { value: options.atmosphereIntensity ?? 0.0 },
        atmosphereWidth: { value: options.atmosphereWidth ?? 0.12 },
        bloomFactor: { value: Math.min(options.bloomFactor ?? 1.0, 2.0) },
        sunDir: { value: new THREE.Vector3(1.0, 0.35, 0.5).normalize() },
        // 仅 PdxMeshTerra 宜居地表开启夜间城市灯，避免荒芜星球的 specularMap.r 被误绘为闪光点
        cityLightsStrength: { value: variant === 'terra' ? 0.28 : 0.0 },
    };

    if (variant === 'clouds') {
        mat.transparent = true;
        mat.depthWrite = false;
    }

    mat.onBeforeCompile = (shader) => {
        shader.uniforms.uPlanetTime = uniforms.time;
        shader.uniforms.uPlanetAtmoColor = uniforms.atmosphereColor;
        shader.uniforms.uPlanetAtmoIntensity = uniforms.atmosphereIntensity;
        shader.uniforms.uPlanetAtmoWidth = uniforms.atmosphereWidth;
        shader.uniforms.uPlanetBloomFactor = uniforms.bloomFactor;
        shader.uniforms.uPlanetSunDir = uniforms.sunDir;
        shader.uniforms.uPlanetCityLights = uniforms.cityLightsStrength;
        shader.uniforms.uPlanetIsClouds = { value: variant === 'clouds' ? 1 : 0 };
        shader.uniforms.uPlanetIsMolten = { value: variant === 'molten' ? 1 : 0 };
        shader.uniforms.uPlanetIsGasGiant = { value: variant === 'gasGiant' ? 1 : 0 };

        shader.vertexShader = PLANET_VERTEX_PREAMBLE + shader.vertexShader;
        shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', PLANET_VERTEX_BODY);

        shader.fragmentShader = pdxHelperFunctions + PLANET_FRAGMENT_PREAMBLE + shader.fragmentShader;
        if (mat.normalMap) {
            shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', pdxNormalFragmentMaps);
        }
        if (mat.roughnessMap) {
            shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>', pdxRoughnessFragment);
            shader.fragmentShader = shader.fragmentShader.replace('#include <metalnessmap_fragment>', pdxMetalnessFragment);
        }
        shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', PLANET_OPAQUE_PATCH);
    };

    mat.customProgramCacheKey = () => `pdx-planet-v1-${variant}`;
    if (variant === 'molten') {
        const animatable = { time: uniforms.time };
        mat.userData.pdxAnimatable = animatable;
        registerAnimatables(animatable);
    }
    return uniforms;
}

const WPO_VERTEX_PREAMBLE = /* glsl */ `
uniform float uWpoTime;
uniform vec2 uWpoDir;
uniform float uWpoSpeed;
uniform float uWpoScale;
uniform float uWpoStrength;
uniform float uWpoIsHologram;

float wpoHash(vec2 p) {
    return fract(sin(dot(p, vec2(41.1, 289.7))) * 43758.5453);
}

float wpoNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
        mix(wpoHash(i), wpoHash(i + vec2(1.0, 0.0)), u.x),
        mix(wpoHash(i + vec2(0.0, 1.0)), wpoHash(i + vec2(1.0, 1.0)), u.x),
        u.y
    );
}
`;

const WPO_VERTEX_BODY = /* glsl */ `
#include <begin_vertex>
{
    vec2 dirLen = length(uWpoDir) > 0.0001 ? normalize(uWpoDir) : vec2(1.0, 0.0);
    vec2 scroll = uWpoTime * uWpoSpeed * dirLen;
    if (uWpoIsHologram > 0.5) {
        // 对齐 VertexPdxMeshWPO IS_HOLOGRAM（pdxmesh.shader:287-290）
        float n = wpoNoise(position.xy * 0.2 + 4.0 * scroll)
                + wpoNoise(position.yz * 0.2 + 5.0 * scroll)
                + wpoNoise(position.zx * 0.2 + 6.0 * scroll);
        transformed.y += uWpoStrength * (n - 1.5);
    } else {
        float n1 = (wpoNoise(uv * uWpoScale + scroll) - 0.5) * 2.0;
        float n2 = (wpoNoise(uv * (uWpoScale * 0.9) + scroll * 0.9) - 0.5) * 2.0;
        transformed += normalize(objectNormal) * (uWpoStrength * n1 * n2);
    }
}
`;

const EROSION_FRAGMENT_PREAMBLE = /* glsl */ `
uniform vec4 uPdxErosion;
uniform float uPdxAlphaTestThreshold;
`;

const EROSION_FRAGMENT_PATCH = /* glsl */ `
#include <opaque_fragment>
{
    // 对齐 pdxmesh.shader:1083-1086：DISSOLVE_USE_EROSION = Erosion[0] * (1.0 - Erosion[2])
    float dissolveFactor = clamp(uPdxErosion.x * (1.0 - uPdxErosion.z), 0.0, 1.0);
    gl_FragColor *= dissolveFactor;
    if (uPdxAlphaTestThreshold > 0.0 && gl_FragColor.a < uPdxAlphaTestThreshold) discard;
}
`;

export function installWpoOrErosionMaterial(
    mat: THREE.Material,
    options: { isHologram?: boolean; isWpo?: boolean; alphaTest?: number; uvDir?: [number, number]; speed?: number } = {},
): WpoUniforms {
    const uniforms: WpoUniforms = {
        time: { value: 0.0 },
        direction: { value: new THREE.Vector2(options.uvDir?.[0] ?? 1, options.uvDir?.[1] ?? 0) },
        speed: { value: options.speed ?? 0.25 },
        scale: { value: 3.0 },
        offsetStrength: { value: options.isHologram ? 0.08 : 0.12 },
        erosion: { value: new THREE.Vector4(1.0, 0.0, 0.0, 0.0) },
    };

    mat.onBeforeCompile = (shader) => {
        shader.uniforms.uWpoTime = uniforms.time;
        shader.uniforms.uWpoDir = uniforms.direction;
        shader.uniforms.uWpoSpeed = uniforms.speed;
        shader.uniforms.uWpoScale = uniforms.scale;
        shader.uniforms.uWpoStrength = uniforms.offsetStrength;
        shader.uniforms.uWpoIsHologram = { value: options.isHologram ? 1 : 0 };
        shader.uniforms.uPdxErosion = uniforms.erosion;
        shader.uniforms.uPdxAlphaTestThreshold = { value: options.alphaTest ?? 0.0 };

        if (options.isWpo || options.isHologram) {
            shader.vertexShader = WPO_VERTEX_PREAMBLE + shader.vertexShader;
            shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', WPO_VERTEX_BODY);
        }
        shader.fragmentShader = EROSION_FRAGMENT_PREAMBLE + shader.fragmentShader;
        shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', EROSION_FRAGMENT_PATCH);
    };

    mat.customProgramCacheKey = () => `pdx-wpo-erosion-v1-${options.isWpo ? 1 : 0}${options.isHologram ? 1 : 0}-${options.alphaTest ?? 0}`;
    if (options.isWpo || options.isHologram) {
        const animatable = { time: uniforms.time };
        mat.userData.pdxAnimatable = animatable;
        registerAnimatables(animatable);
    }
    return uniforms;
}
