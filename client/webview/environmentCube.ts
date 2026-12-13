/**
 * The worldgfx `environment_map` cube, shared by procedural shaders that sample the engine's
 * `EnvironmentMap` slot. Null until a world binds a raw cube; the shaders degrade to their
 * sin-only pulse in that case.
 */
import type { CubeTexture } from 'three';

export interface EnvironmentCubeUniform {
    value: CubeTexture | null;
}

export const environmentMapUniform: EnvironmentCubeUniform = { value: null };
