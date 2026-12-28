/**
 * PdxMeshAstralRift 材质注入 — 对齐 `gfx/FX/pdxmesh_astral_rift.fxh:30-88`。
 *
 * - 修复原 `uSparkleUVAnimationSpeed` / `uSparkleUvAnimationSpeed` 大小写不一致导致的闪光静止 bug；
 * - 优先使用顶点第二套 UV（`uv1`），缺失时回退到 `vMapUv`；
 * - 补齐原版 `Color = lerp(Color, Diffuse.rgb, Emissive)` 自发光插值（`NormalMap.b` 遮罩）；
 * - 支持传入外部 `customTexture`，未提供时复用共享 1×1 白色兜底贴图。
 */
import * as THREE from 'three';
import { registerAnimatables } from '../shaderAnimation';

export interface AstralRiftUniforms {
    /** `game_data.sparkle_intensity`，原版默认 1.0 */
    sparkleIntensity: { value: number };
    /** `game_data.sparkle_uv_animation_speed`，原版默认 0.0 */
    sparkleUvAnimationSpeed: { value: number };
    /** 全局着色器时间时钟（秒） */
    uvAnimationTime: { value: number };
}

export interface AstralRiftOptions {
    /** 可选的外部 `CustomTexture` 闪光遮罩贴图 */
    customTexture?: THREE.Texture | null;
}

// 懒加载共享 1×1 白色兜底贴图，避免重复创建泄露显存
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

const VERTEX_PREAMBLE = /* glsl */ `
#ifdef USE_UV1
    varying vec2 vPdxAstralUv1;
#endif
`;

const VERTEX_BODY = /* glsl */ `
#ifdef USE_UV1
    vPdxAstralUv1 = uv1;
#endif
`;

const FRAGMENT_PREAMBLE = /* glsl */ `
uniform sampler2D uSparkleCustomTexture;
uniform float uSparkleIntensity;
uniform float uSparkleUVAnimationSpeed;
uniform float uSparkleTime;
#ifdef USE_UV1
    varying vec2 vPdxAstralUv1;
#endif
`;

const FRAGMENT_SPARKLE_BLOCK = /* glsl */ `
{
    #ifdef USE_UV1
        vec2 astralUv1 = vPdxAstralUv1;
    #else
        vec2 astralUv1 = vMapUv;
    #endif
    vec4 sparkleEffect = texture2D(uSparkleCustomTexture, astralUv1 + uSparkleUVAnimationSpeed * uSparkleTime);
    diffuseColor.rgb += sparkleEffect.rgb * sparkleEffect.a * uSparkleIntensity;
}
`;

// 对齐 pdxmesh_astral_rift.fxh:86：Color = lerp(Color, Diffuse.rgb, Emissive)
const FRAGMENT_EMISSIVE_LERP_BLOCK = /* glsl */ `
#include <opaque_fragment>
#if defined(USE_NORMALMAP) && defined(USE_MAP)
{
    float astralEmissive = texture2D(normalMap, vNormalMapUv).b;
    vec3 astralBase = texture2D(map, vMapUv).rgb;
    outgoingLight = mix(outgoingLight, astralBase, clamp(astralEmissive, 0.0, 1.0));
}
#endif
`;

export function installAstralRiftMaterial(
    mat: THREE.MeshStandardMaterial,
    options: AstralRiftOptions = {},
): AstralRiftUniforms {
    const uniforms: AstralRiftUniforms = {
        sparkleIntensity: { value: 1.0 },
        sparkleUvAnimationSpeed: { value: 0.0 },
        uvAnimationTime: { value: 0.0 },
    };

    const previous = mat.onBeforeCompile;
    mat.onBeforeCompile = (shader, renderer) => {
        if (typeof previous === 'function') previous.call(mat, shader, renderer);

        shader.uniforms.uSparkleCustomTexture = { value: options.customTexture ?? makeWhiteTexture() };
        shader.uniforms.uSparkleIntensity = uniforms.sparkleIntensity;
        // 统一使用与 GLSL 完全一致的大写 UV 命名，修复原大小写不匹配导致动画速度恒为 0 的缺陷
        shader.uniforms.uSparkleUVAnimationSpeed = uniforms.sparkleUvAnimationSpeed;
        shader.uniforms.uSparkleTime = uniforms.uvAnimationTime;

        shader.vertexShader = VERTEX_PREAMBLE + shader.vertexShader;
        shader.vertexShader = shader.vertexShader.replace(
            '#include <uv_vertex>',
            '#include <uv_vertex>\n' + VERTEX_BODY,
        );

        shader.fragmentShader = FRAGMENT_PREAMBLE + shader.fragmentShader;
        shader.fragmentShader = shader.fragmentShader.replace(
            '#include <color_fragment>',
            '#include <color_fragment>\n' + FRAGMENT_SPARKLE_BLOCK,
        );
        shader.fragmentShader = shader.fragmentShader.replace(
            '#include <opaque_fragment>',
            FRAGMENT_EMISSIVE_LERP_BLOCK,
        );
    };

    mat.customProgramCacheKey = () => 'pdx-astral-rift-v2';
    const animatable = { time: uniforms.uvAnimationTime };
    mat.userData.pdxAnimatable = animatable;
    registerAnimatables(animatable);
    return uniforms;
}
