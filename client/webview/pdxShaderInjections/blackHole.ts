/**
 * PdxMeshBlackHole / PdxMeshBlackHoleBillboard procedural program -- Round 4.
 *
 * Engine source: `gfx/FX/pdxmesh.shader:786-803` (`PixelPdxMeshBlackHole`) and
 * `gfx/FX/pdxmesh.shader:4227-4284` (eight Effect blocks: base + Skinned + Shadow +
 * SkinnedShadow + Billboard + SkinnedBillboard + BillboardShadow + SkinnedBillboardShadow).
 * The vertex shader is `VertexPdxMeshStandard` for all eight; the only difference
 * between BlackHole and BlackHoleBillboard is the Effect name (the billboard
 * variant pulls the same fragment).
 *
 * The fragment is fully procedural: no `DiffuseMap` or `NormalMap` is read. The
 * shape of the surface comes from `reflect(eyeDir, vInvertedNormal)` against a
 * cubemap, then multiplied by `pow(1.05 - vDot, 7)` for the silhouette falloff;
 * a warm rim is added via `StarAtmosphereColor` (FourthKind CB).
 *
 * ConstantBuffers: `Common, FourthKind, Shadow`. `StarAtmosphereColor` lives in
 * `FourthKind`; `vCamPos`, `vCamRightDir`, `vBloomFactor` are in `Common`. The
 * cubemap is the standard ship-family `EnvironmentMap` sampler (slot 4).
 *
 * Fallback semantics, like the rest of the Round 3 family: `uEnvironmentMap` is the
 * worldgfx preset's `environment_map` cube, bound through the shared
 * `environmentMapUniform` holder (`environmentCube.ts`) -- the raw cube, which is
 * what the engine's mip-0 sample reads. A preset that declares no `environment_map`
 * leaves it unbound: the GLSL sample at `textureCube(uEnvironmentMap, ...)` then
 * returns `(0, 0, 0, 0)`, `saturate(...)` clamps to (0, 0, 0), and the visible part
 * of the surface is the `StarAtmosphereColor` rim only. `uStarAtmosphereColor`
 * defaults to black, so a preview of a preset without a cube shows a black sphere --
 * a stark but accurate "no cubemap bound" signal. Future rounds that thread the
 * worldgfx `BlackHoleAtmosphereColor` through `MaterialContext` will fill in the
 * warm accretion disc and the surface will match the engine.
 */

import * as THREE from 'three';
import { registerAnimatables } from '../shaderAnimation';
import { environmentMapUniform } from '../environmentCube';

export interface BlackHoleUniforms {
    /** FourthKind.StarAtmosphereColor: warm rim colour (the accretion disc). */
    starAtmosphereColor: { value: THREE.Vector4 };
    /** game_data.bloom_factor, applied as a final multiplier. */
    bloomFactor: { value: number };
    /**
     * Common.vCamRightDir: the camera's world-space right axis.
     *
     * The fragment's inverted-normal trick reads it (`pdxmesh.shader:791`). A static value made the
     * reflection behave like a photograph pinned to the sphere -- the horizon did not move with the
     * camera -- because the inverted normal stopped tracking the view at all. `updateBlackHoleCamera`
     * is what keeps it current; see `upgradeBlackHoleMaterial`.
     */
    camRight: { value: THREE.Vector3 };
}

const VERTEX_PREAMBLE = /* glsl */ `
varying vec3 vEyeDirW;
varying vec3 vNormalW;
varying vec3 vCamRightW;
`;

const VERTEX_BODY = /* glsl */ `
vNormalW = normalize(mat3(modelMatrix) * normal);
vec4 vWorldPos4 = modelMatrix * vec4(position, 1.0);
// **Camera to surface**, exactly as the engine does (gfx/FX/pdxmesh.shader:793: vEyeDir is
// In.vPos.xyz - vCamPos.xyz). The opposite sign was tried here and it turns the hole into a white
// ball: the fragment's falloff is pow(abs(1.05 - dot(-vEyeDir, normal)), 7), which is ~0 at the
// centre of a dark hole when the sign is the engine's and ~1 when it is flipped, so the whole sphere
// shows the environment cube clamped to full brightness.
vEyeDirW = normalize(vWorldPos4.xyz - cameraPosition);
// vCamRightDir is a per-frame constant in Common; we read it from a uniform holder
// because three.js does not expose it as a built-in. The host patches the value in
// when it sets up the material.
vCamRightW = vec3(0.0, 0.0, 1.0);
`;

const FRAGMENT_PREAMBLE = /* glsl */ `
uniform vec4 uStarAtmosphereColor;
uniform float uBloomFactor;
uniform vec3 uCamRightDir;
uniform samplerCube uEnvironmentMap;

varying vec3 vEyeDirW;
varying vec3 vNormalW;
varying vec3 vCamRightW;
`;

const FRAGMENT_OUTPUT = /* glsl */ `
{
    // Pdxmesh.shader:791-794 -- the inverted-normal trick flips the surface so the
    // reflection reads as a smooth convex horizon rather than the actual tessellation.
    vec3 vInvertedNormal = vNormalW + (uCamRightDir * dot(vNormalW, uCamRightDir) - vNormalW) * 2.0;
    vec3 reflection = reflect(vEyeDirW, vInvertedNormal);
    vec3 vColor = textureCube(uEnvironmentMap, reflection).rgb;
    float vDot = dot(-vEyeDirW, vNormalW);
    vColor = clamp(vColor * pow(abs(1.05 - vDot), 7.0), 0.0, 1.0);
    vColor += uStarAtmosphereColor.rgb * smoothstep(0.25, 0.01, vDot) * 0.25 * uStarAtmosphereColor.a;
    gl_FragColor = vec4(vColor * uBloomFactor, 1.0);
}
`;

/**
 * Install the PdxMeshBlackHole / PdxMeshBlackHoleBillboard program on an
 * existing `MeshBasicMaterial`. Returns the uniform holders so the caller can
 * keep them in sync with the host's `game_data` (`bloom_factor`) and the
 * `BlackHoleAtmosphereColor` (a per-class field, defaulted to black).
 *
 * The material's `map` slot is left unset -- the engine fragment never reads a
 * `DiffuseMap`, so a 1x1 transparent placeholder is not needed. The material
 * itself is unlit, but unlike the ship / WPO paths it cannot be replaced by a
 * single `MeshBasicMaterial` constructor because the fragment replaces
 * `gl_FragColor` outright.
 */
export function installBlackHoleMaterial(mat: THREE.MeshBasicMaterial): BlackHoleUniforms {
    const uniforms: BlackHoleUniforms = {
        starAtmosphereColor: { value: new THREE.Vector4(0.0, 0.0, 0.0, 0.0) },
        bloomFactor: { value: 1.0 },
        camRight: { value: new THREE.Vector3(0.0, 0.0, 1.0) },
    };

    const previous = mat.onBeforeCompile;
    mat.onBeforeCompile = (shader, renderer) => {
        if (typeof previous === 'function') previous.call(mat, shader, renderer);

        shader.uniforms.uStarAtmosphereColor = uniforms.starAtmosphereColor;
        shader.uniforms.uBloomFactor = uniforms.bloomFactor;
        // The holder is created above and kept on the material; the mesh's `onBeforeRender` writes the
        // camera's current right axis into it (see `updateBlackHoleCamera`).
        shader.uniforms.uCamRightDir = uniforms.camRight;
        // The worldgfx `environment_map` cube through the shared holder (`environmentCube.ts`):
        // sampler 4 of the ship family (`gfx/FX/pdxmesh_samplers.fxh:41-50`), which the engine
        // binds for this fragment too. Only a preset that declares none leaves it unbound, and
        // then the sample is (0, 0, 0, 0) -- the StarAtmosphereColor rim alone.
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

    return uniforms;
}

/**
 * Copy the camera's world-space right axis into the shader's `vCamRightDir` slot.
 *
 * The engine has one of these per frame in `Common`; three.js exposes the same value as column 0 of
 * `camera.matrixWorld`. Called from each mesh's `onBeforeRender`, so the direction is the one the
 * current frame is drawn from rather than whatever it was when the material was built.
 */
export function updateBlackHoleCamera(uniforms: BlackHoleUniforms, camera: THREE.Camera): void {
    const e = camera.matrixWorld.elements;
    uniforms.camRight.value.set(e[0] ?? 1, e[1] ?? 0, e[2] ?? 0).normalize();
}
