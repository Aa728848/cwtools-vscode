/**
 * PdxMeshPlanetRings / PdxMeshRings material -- Round 8.
 *
 * Engine source: `gfx/FX/pdxmesh.shader:2684-2700` (Effect block) and
 * `gfx/FX/pdxmesh.shader:1726-1800` (PixelPdxMeshStandard, with the
 * `Defines = { "IS_PLANET" "IS_RING" }` branch). Unlike the other Round 3+8
 * families, PlanetRings has **no dedicated fragment**: it shares
 * `PixelPdxMeshStandard` with the planet PBR path, and the IS_RING branch
 * inside the standard fragment applies the ring-specific UV / normal / depth
 * tweaks. Vanilla usage: 0 occurrences (mod-only). PdxMeshRings is a
 * closely-related name that *also* uses IS_RING.
 *
 * Round 1.5 routed both names to `litBlend` (via the `pdxmeshrings` substring
 * in `classifyShader`), which fed them through `MeshStandardMaterial` PBR --
 * visually correct for vanilla mod usage. Round 8 promotes them to a
 * dedicated twelfth ShaderCategory so:
 *
 *   - the catalog is explicit (no `pdxmeshrings` substring buried in the
 *     litBlend branch),
 *   - the path can later lift the `IS_RING` branch from
 *     `PixelPdxMeshStandard` (which is a 100+ line shader, out of scope for
 *     this round) without re-architecting classifyShader,
 *   - the material is `MeshStandardMaterial` (lit, PBR), not a custom
 *     procedural fragment, matching the engine's path.
 *
 * The injection here is a no-op `installPlanetRingsMaterial(mat)` that
 * confirms the material type and tags the slot -- the standard PBR pipeline
 * is unchanged. A future round can lift the IS_RING branch into a proper
 * `onBeforeCompile` patch once we know which fields of the standard
 * fragment differ from the planet baseline.
 */

import * as THREE from 'three';

export interface PlanetRingsUniforms {
    /**
     * Reserved for the future IS_RING branch. The engine defines
     * `Defines = { "IS_PLANET" "IS_RING" }`, which gates the ring-specific UV
     * animations inside `PixelPdxMeshStandard`. For now this is a no-op holder
     * so the dispatch has a stable place to land future uniform patches.
     */
    reserved: { value: number };
}

export function installPlanetRingsMaterial(mat: THREE.MeshStandardMaterial): PlanetRingsUniforms {
    const uniforms: PlanetRingsUniforms = {
        reserved: { value: 0.0 },
    };

    mat.userData.pdxPlanetRings = uniforms;
    return uniforms;
}
