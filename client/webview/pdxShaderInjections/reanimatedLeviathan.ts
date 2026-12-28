/**
 * PdxMeshReanimatedLeviathan material -- Round 14 routing + Round 24 damage dissolve + Round 26 ApplyDissolve.
 *
 * Engine source: `gfx/FX/pdxmesh_reanimated.fxh` (full file, 116 lines).
 * Vanilla occurrences: 30 Effect blocks across `gfx/FX/pdxmesh.shader:3824`,
 * `:3830`, `:3851`, `:3857` (Base, Skinned, and two shadow / dissolve variants
 * with `APPLY_EMISSIVE_TO_ALPHA`). The `_grand_archive_ships_entities.asset`
 * reanimated-leviathan entity sets `dissolve_on_death = 3.0` to drive the
 * damage threshold.
 *
 * What Round 24 lifts: the damage mask pass (line 44-60 of the engine source).
 * What Round 26 lifts: the `ApplyDissolve(PrimaryColor.rgb, ShipVars.b, ...)` call (line 104).
 * That helper is defined in `pdxmesh_ship.fxh:77-94` and does:
 *   - samples the damage texture's `.r` channel as `vDissolveTex`;
 *   - computes `vD = vTimeOffset - vTime * vTimeOffset - vDissolveTex - 0.01`
 *     where `vTime = -vDissolveIn` (so a negative `ShipVars.b` makes `vD` smaller
 *     and triggers the `clip()` discard);
 *   - discards pixels where `vD < 0` (the surface literally vanishes as damage
 *     progresses past the threshold);
 *   - adds a `PrimaryColor.rgb * 10 * NdotU * pow(saturate(1 - vD*3), 5)` edge glow on
 *     pixels near the discard threshold (`NdotU` is a y-axis dot product of the
 *     decoded normal map at the pixel -- named for the upward normal direction
 *     the engine uses as a glow modulator).
 *
 * What stays for a future round (the LightingProperties chain -- the engine's
 * `CalculateSystemPointLight` / `CalculateShipCameraLights` /
 * `CalculatePointLights` calls at lines 78-82 -- and the rim light + EnvironmentMap
 * reflection at lines 86-102): the round-5 standard PBR pipeline already gives the
 * preview the right look for the survival speed. Lifting the engine's ship-camera
 * lights is a separate round.
 */

import * as THREE from 'three';

export interface ReanimatedLeviathanUniforms {
    /**
     * `ShipVars.b` (`pdxmesh_ship.fxh:22` field `_Multipurpose1`, damage or Z-extension min), fed
     * by the host from `game_data.dissolve_on_death`. Drives both Round 24's damage mask
     * (`damageValue`) and Round 26's `ApplyDissolve` clip + edge glow (`vTime = -vDissolveIn`).
     * Defaults to 0.0 -- the engine's intact-ship case.
     */
    shipVarsB: { value: number };
}

const VERTEX_PREAMBLE = /* glsl */ `
varying vec3 vReanimNormalW;
`;

const VERTEX_BODY = /* glsl */ `
vReanimNormalW = normalize(mat3(modelMatrix) * normal);
`;

const FRAGMENT_PREAMBLE = /* glsl */ `
uniform float uReanimatedShipVarsB;
uniform sampler2D uReanimatedCustomTexture2;
varying vec3 vReanimNormalW;
`;

const FRAGMENT_COLOR_BLOCK = /* glsl */ `
{
    // Pdxmesh_reanimated.fxh:17-21 -- 在 <color_fragment> 阶段执行，使伤害遮罩、边缘光与 discard 真正生效
    const float DMG_START = 0.5;
    const float DMG_END = 1.0;
    const float DMG_TILING = 3.5;
    const vec3 DMG_EDGE_COLOR = vec3(10.0, 6.6, 0.1);

    vec4 damageTex = texture2D(uReanimatedCustomTexture2, vMapUv * DMG_TILING);

    float dmgTemp = uReanimatedShipVarsB;
    dmgTemp = 1.0 - clamp((dmgTemp - DMG_START) / (DMG_END - DMG_START), 0.0, 1.0);
    float damageValue = (damageTex.a - dmgTemp) * 5.0;
    if (damageTex.a <= 0.001) {
        damageValue = 0.0;
    }
    damageValue = clamp(damageValue, 0.0, 1.0);

    vec4 damageDiffuse = damageTex;
    diffuseColor.rgb = mix(diffuseColor.rgb, damageDiffuse.rgb, damageValue);
    diffuseColor.a = mix(diffuseColor.a, 0.0, damageValue);

    const float vTimeOffset = 1.3;
    float vDissolveTex = damageTex.r;
    float vTime = -uReanimatedShipVarsB;
    float vD = vTimeOffset - vTime * vTimeOffset - vDissolveTex - 0.01;

    const float EDGE_SHARPNESS = 3.0;
    const float EDGE_POW = 5.0;
    const float COLOR_INTENSITY = 10.0;

    float NdotU = dot(normalize(vReanimNormalW), vec3(0.0, 1.0, 0.0)) * 0.5 + 0.5;

    vec3 AddColor = DMG_EDGE_COLOR * COLOR_INTENSITY;
    diffuseColor.rgb += AddColor * NdotU * pow(max(clamp(1.0 - vD * EDGE_SHARPNESS, 0.0, 1.0), 1e-6), EDGE_POW);

    if (vD < 0.0) discard;
}
`;

// 懒加载共享兜底贴图，避免重复创建泄漏显存
let sharedDamageFallback: THREE.DataTexture | null = null;

function makeDamageFallbackTexture(): THREE.DataTexture {
    if (!sharedDamageFallback) {
        const data = new Uint8ClampedArray([255, 255, 255, 255]);
        sharedDamageFallback = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
        sharedDamageFallback.magFilter = THREE.LinearFilter;
        sharedDamageFallback.minFilter = THREE.LinearFilter;
        sharedDamageFallback.needsUpdate = true;
    }
    return sharedDamageFallback;
}

export function installReanimatedLeviathanMaterial(mat: THREE.MeshStandardMaterial): ReanimatedLeviathanUniforms {
    const uniforms: ReanimatedLeviathanUniforms = {
        shipVarsB: { value: 0.0 },
    };

    const previous = mat.onBeforeCompile;
    mat.onBeforeCompile = (shader, renderer) => {
        if (typeof previous === 'function') previous.call(mat, shader, renderer);

        shader.uniforms.uReanimatedShipVarsB = uniforms.shipVarsB;
        shader.uniforms.uReanimatedCustomTexture2 = { value: makeDamageFallbackTexture() };

        shader.vertexShader = VERTEX_PREAMBLE + shader.vertexShader;
        shader.vertexShader = shader.vertexShader.replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>\n${VERTEX_BODY}`,
        );
        shader.fragmentShader = FRAGMENT_PREAMBLE + shader.fragmentShader;
        shader.fragmentShader = shader.fragmentShader.replace(
            '#include <color_fragment>',
            `#include <color_fragment>\n${FRAGMENT_COLOR_BLOCK}`,
        );
    };

    return uniforms;
}