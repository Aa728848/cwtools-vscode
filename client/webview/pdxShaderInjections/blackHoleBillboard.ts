/**
 * `PdxMeshBlackHoleBillboard` -- the billboard half of the black-hole family.
 *
 * The four `PdxMeshBlackHole*` Effect blocks do **not** share one pipeline. The base and its skinned /
 * shadow variants use `PixelPdxMeshBlackHole` (`gfx/FX/pdxmesh.shader:786-803`, procedural reflection),
 * but `PdxMeshBlackHoleBillboard` (`:4323-4331`) is:
 *
 *   VertexShader  = VertexPdxMeshBillboard   (`:226-264`)
 *   PixelShader   = PixelPdxMeshAdditive     (`:1001-1097`)
 *   BlendState    = BlendStateAdditiveBlend  (`:1668-1674`: SRC_ALPHA / ONE)
 *   Rasterizer    = NoCulling
 *   DepthStencil  = NoZWrite
 *   Defines       = BLACK_HOLE, ANIMATE_UV
 *
 * `VertexPdxMeshBillboard` builds the vertex in the camera's own basis instead of the mesh's:
 *
 *   vPosition = camRight * x + camUp * y - camLook * z;  vPosition.y *= -1;
 *   Out.vPosition = WorldMatrix * vPosition;
 *
 * `PixelPdxMeshAdditive` samples the **diffuse map** at `uv + uvAnimationDir * time`, premultiplies
 * rgb by alpha, multiplies alpha by `vBloomFactor`, and then applies the `BLACK_HOLE` define:
 *
 *   rgb *= pow(abs(1 - abs(dot(vCamLookAtDir, up))), 1.5)
 *
 * Lumping this shader into `PixelPdxMeshBlackHole` (as the first version of this family did) drops the
 * diffuse map, the billboard basis and the additive blend at once: the lensing planes become opaque,
 * camera-locked, static procedural quads -- they read as a flat picture pinned in front of the sphere.
 */

import * as THREE from 'three';

export interface BlackHoleBillboardUniforms {
    /** Common.vCamRightDir: the camera's world-space right axis. */
    camRight: { value: THREE.Vector3 };
    /** Common.vCamUpDir: the camera's world-space up axis. */
    camUp: { value: THREE.Vector3 };
    /** Common.vCamLookAtDir: the camera's world-space forward axis. */
    camLook: { value: THREE.Vector3 };
    /** Common.vBloomFactor: `game_data.bloom_factor`, default 1. */
    bloomFactor: { value: number };
}

const VERTEX_PREAMBLE = /* glsl */ `
uniform vec3 uCamRightDir;
uniform vec3 uCamUpDir;
uniform vec3 uCamLookDir;
`;

/**
 * The billboard basis, and a **world-space** projection that ignores the model's rotation.
 *
 * `VertexPdxMeshBillboard` builds the vertex in the camera's basis and then multiplies by the world
 * matrix -- which is exactly right for the engine, where an entity's world matrix is a placement
 * (translation and scale) and nothing else. Our system view lays every entity down with a +90° turn about
 * X so its Y-up pole faces the camera (`ENTITY_UP_TO_VIEWER`), and a billboard must not inherit that
 * rotation: rotating a camera-facing quad turns it edge-on and drags its bright part away from the body.
 *
 * So this replaces `project_vertex` rather than `begin_vertex`: the quad is placed at the model's world
 * origin, scaled by the model's uniform scale, and kept in the camera's basis. With an unrotated model
 * (the model preview) that is algebraically the same point the stock chunk produced.
 */
const VERTEX_BODY = /* glsl */ `
{
    vec3 pdxBillboard = uCamRightDir * position.x + uCamUpDir * position.y - uCamLookDir * position.z;
    pdxBillboard.y *= -1.0;
    float pdxScale = length(modelMatrix[0].xyz);
    vec3 pdxOrigin = modelMatrix[3].xyz;
    vec4 mvPosition = viewMatrix * vec4(pdxOrigin + pdxBillboard * pdxScale, 1.0);
    gl_Position = projectionMatrix * mvPosition;
}
`;

const FRAGMENT_PREAMBLE = /* glsl */ `
uniform vec3 uCamLookDir;
uniform float uBloomFactor;
`;

/**
 * `PixelPdxMeshAdditive` after the diffuse sample: premultiply by alpha, apply bloom to the alpha, then
 * the BLACK_HOLE fade. Written where `map_fragment` has just multiplied `diffuseColor` by the map;
 * `meshbasic` assigns `outgoingLight` from that colour afterwards, so the modification is what is drawn.
 */
const FRAGMENT_BODY = /* glsl */ `
diffuseColor.rgb *= diffuseColor.a;
diffuseColor.a *= uBloomFactor;
diffuseColor.rgb *= pow(max(abs(1.0 - abs(dot(uCamLookDir, vec3(0.0, 1.0, 0.0)))), 1e-6), 1.5);
`;

/**
 * Install the billboard program on a `MeshBasicMaterial` (diffuse map already set) and return the
 * holders whose camera values `updateBlackHoleBillboardCamera` keeps current.
 */
export function installBlackHoleBillboardMaterial(
    mat: THREE.MeshBasicMaterial,
    bloomFactor: number,
): BlackHoleBillboardUniforms {
    const uniforms: BlackHoleBillboardUniforms = {
        camRight: { value: new THREE.Vector3(1.0, 0.0, 0.0) },
        camUp: { value: new THREE.Vector3(0.0, 1.0, 0.0) },
        camLook: { value: new THREE.Vector3(0.0, 0.0, -1.0) },
        bloomFactor: { value: Number.isFinite(bloomFactor) ? bloomFactor : 1.0 },
    };

    const previous = mat.onBeforeCompile;
    mat.onBeforeCompile = (shader, renderer) => {
        if (typeof previous === 'function') previous.call(mat, shader, renderer);

        shader.uniforms.uCamRightDir = uniforms.camRight;
        shader.uniforms.uCamUpDir = uniforms.camUp;
        shader.uniforms.uCamLookDir = uniforms.camLook;
        shader.uniforms.uBloomFactor = uniforms.bloomFactor;

        shader.vertexShader = VERTEX_PREAMBLE + shader.vertexShader;
        shader.vertexShader = shader.vertexShader.replace(
            '#include <project_vertex>',
            VERTEX_BODY,
        );

        shader.fragmentShader = FRAGMENT_PREAMBLE + shader.fragmentShader;
        shader.fragmentShader = shader.fragmentShader.replace(
            '#include <map_fragment>',
            `#include <map_fragment>\n${FRAGMENT_BODY}`,
        );
    };

    return uniforms;
}

/**
 * Write the camera's world basis into the shader, from each mesh's `onBeforeRender`.
 *
 * Column 0 is right, column 1 is up, and the camera looks down its own -Z (column 2 negated).
 */
export function updateBlackHoleBillboardCamera(
    uniforms: BlackHoleBillboardUniforms,
    camera: THREE.Camera,
): void {
    const e = camera.matrixWorld.elements;
    uniforms.camRight.value.set(e[0] ?? 1, e[1] ?? 0, e[2] ?? 0).normalize();
    uniforms.camUp.value.set(e[4] ?? 0, e[5] ?? 1, e[6] ?? 0).normalize();
    uniforms.camLook.value.set(-(e[8] ?? 0), -(e[9] ?? 0), -(e[10] ?? 1)).normalize();
}
