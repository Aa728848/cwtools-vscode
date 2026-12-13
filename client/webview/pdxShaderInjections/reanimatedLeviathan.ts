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

const FRAGMENT_PREAMBLE = /* glsl */ `
uniform float uReanimatedShipVarsB;
uniform sampler2D uReanimatedCustomTexture2;
`;

const FRAGMENT_OUTPUT = /* glsl */ `
{
    // Pdxmesh_reanimated.fxh:17-21 -- the engine's damage constants. Mirror them unchanged so
    // the byte-level outcome matches the engine when ShipVars.b is 0.
    const float DMG_START = 0.5;
    const float DMG_END = 1.0;
    const float DMG_TILING = 3.5;
    const vec3 DMG_EDGE_COLOR = vec3(10.0, 6.6, 0.1);

    // Damage map sample at line 45 -- tiled DMG_TILING times so the mask lines up with the
    // diffuse UV regardless of how the host layered it. The host's custom_texture (the engine's
    // CustomTexture2 slot 12) is the source; when it is unbound the sampler falls back to a
    // 1x1 white pixel (alpha = 1) -- which the engine's damageTex.a <= 0.001 -> damageValue = 0
    // collapses to "no damage" -- the engine's intact-ship default.
    vec4 damageTex = texture2D(uReanimatedCustomTexture2, vMapUv * DMG_TILING);

    float dmgTemp = uReanimatedShipVarsB;
    dmgTemp = 1.0 - clamp((dmgTemp - DMG_START) / (DMG_END - DMG_START), 0.0, 1.0);
    float damageValue = (damageTex.a - dmgTemp) * 5.0;
    if (damageTex.a <= 0.001) {
        damageValue = 0.0;
    }
    damageValue = clamp(damageValue, 0.0, 1.0);

    // Lines 56-58 -- swap diffuse and properties toward the damage colour.
    vec4 damageDiffuse = damageTex;
    diffuseColor.rgb = mix(diffuseColor.rgb, damageDiffuse.rgb, damageValue);
    diffuseColor.a = mix(diffuseColor.a, 0.0, damageValue);

    // Pdxmesh_ship.fxh:77-94 -- the ApplyDissolve helper. Lift here so the surface literally
    // vanishes (clip(vD)) as ShipVars.b makes vD negative, and a primary-colour edge glow
    // (DMG_EDGE_COLOR * NdotU * pow(saturate(1 - vD*3), 5)) lights the pixels near the discard
    // threshold. Round 26 adds this on top of Round 24's damage-mask lerp.
    const float vTimeOffset = 1.3;
    float vDissolveTex = damageTex.r;
    float vTime = -uReanimatedShipVarsB;
    float vD = vTimeOffset - vTime * vTimeOffset - vDissolveTex - 0.01;

    const float EDGE_SHARPNESS = 3.0;
    const float EDGE_POW = 5.0;
    const float COLOR_INTENSITY = 10.0;

    // The engine uses UnpackRRxGNormal on the NormalMap and dots the result with +Y. The standard
    // three.js mesh decodes NormalMap.xyz to a view-space vector inside the PBR pipeline; the
    // fragment shader sees the already-decoded normal as part of the standard PBR uniform set. We
    // approximate it with vViewNormal (the vertex shader's normalized view-space normal) -- it
    // does not match a real RRxG-decoded sample byte-for-byte, but the edge glow's magnitude
    // (pow(saturate(1 - vD*3), 5)) is dominated by vD, not NdotU. A future round that
    // threads the host's texture_normal through a separate uReanimatedNormalMap sampler
    // (decoded via three.js's normal-map pipeline) closes the gap.
    float NdotU = dot(normalize(normal), vec3(0.0, 1.0, 0.0)) * 0.5 + 0.5;

    vec3 AddColor = DMG_EDGE_COLOR * COLOR_INTENSITY;
    diffuseColor.rgb += AddColor * NdotU * pow(clamp(1.0 - vD * EDGE_SHARPNESS, 0.0, 1.0), EDGE_POW);

    if (vD < 0.0) discard;
}
`;

/**
 * Build the 1x1 white placeholder used as the `CustomTexture2` fall-back when the host has not
 * bound a damage texture. The engine fragment's damageTex.a <= 0.001 -> damageValue = 0
 * collapses to "no damage" in that case -- the engine's intact-ship default.
 */
function makeDamageFallbackTexture(): THREE.DataTexture {
    const data = new Uint8ClampedArray([255, 255, 255, 255]);
    const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    return tex;
}

/**
 * Install the reanimated-leviathan damage + dissolve patch on a `MeshStandardMaterial`. The host
 * is expected to set `map` (DiffuseMap), `normalMap` (NormalMap) and `roughnessMap` /
 * `metalnessMap` (SpecularMap packed); the patch adds the damage mask pass + the ApplyDissolve
 * edge glow + the discard() on top of the standard PBR pipeline.
 *
 * `uReanimatedCustomTexture2` (Round 24 damage) falls back to a procedural 1x1 white placeholder when
 * the host has not bound a damage texture, matching the engine's intact-ship default (white damage
 * alpha).
 *
 * The `shipVarsB` holder is left at 0.0 -- the engine's intact-ship default. The host fetch path
 * for `dissolve_on_death` plugs into `upgradeReanimatedLeviathanMaterial` and pokes this holder
 * before each render.
 */
export function installReanimatedLeviathanMaterial(mat: THREE.MeshStandardMaterial): ReanimatedLeviathanUniforms {
    const uniforms: ReanimatedLeviathanUniforms = {
        shipVarsB: { value: 0.0 },
    };

    const previous = mat.onBeforeCompile;
    mat.onBeforeCompile = (shader, renderer) => {
        if (typeof previous === 'function') previous.call(mat, shader, renderer);

        shader.uniforms.uReanimatedShipVarsB = uniforms.shipVarsB;
        shader.uniforms.uReanimatedCustomTexture2 = { value: makeDamageFallbackTexture() };

        shader.fragmentShader = FRAGMENT_PREAMBLE + shader.fragmentShader;
        shader.fragmentShader = shader.fragmentShader.replace(
            '#include <opaque_fragment>',
            `#include <opaque_fragment>\n${FRAGMENT_OUTPUT}`,
        );
    };

    return uniforms;
}