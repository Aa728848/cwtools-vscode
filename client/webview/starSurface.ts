/**
 * The star surface's lava field: the worldgfx preset's colours, strengths and three textures, as the
 * uniforms `pdxStarInjection` samples.
 *
 * `PixelPdxMeshStar` (`gfx/FX/pdxmesh.shader`:846-920) is a **field of molten stone**, not a colour: a
 * cube noise (`tex_lava_noise`) drives a mask, `tex_lava_diffuse` and `tex_stone_diffuse` are tiled over
 * it at 10x and 25x with a parallax offset, and three preset colours with their own strengths weight the
 * result. Every one of those is a `gfx/worldgfx/<world>.txt` value -- the star class's world is what
 * makes a G star yellow-white and a red dwarf red -- which is why this is a module of its own and not a
 * constant in the shader: it changes with the environment preset, and the *same* state is read by both
 * previews (the model page's star and every star in the 3D system view, through the shared injection).
 *
 * Three things about the shape of it:
 *
 *   * **The uniform objects are created once and never replaced.** A compiled three.js program holds the
 *     objects it was given, so a preset switch writes `.value` on the ones that exist rather than handing
 *     out new ones -- the same rule the atmosphere uniforms follow. The loader below fills the three
 *     samplers when their decodes finish, and the `...Ready` flags tell the shader whether to sample.
 *   * **The defaults are the game's own fallback world.** `gfx/worldgfx/default.txt` declares the lava
 *     block too, and a preset that declares none of it (a mod's own world, a partially scanned install)
 *     gets those numbers rather than the previous renderer's warm approximation. Without the preset's
 *     textures the surface saturates to a white-hot disc, which is what the game's own strengths do to an
 *     untextured lava field.
 *   * **Nothing here throws.** Every field may be absent, a fetch may fail and a DDS may not decode: a
 *     star that cannot reach its textures still draws, with the fallbacks documented at each site.
 */
import * as THREE from 'three';
import { hsvToRgb } from './environmentTypes';
import { loadDDSTexture } from './ddsTexture';

/** The preset fields this reads; every one of them may be absent. */
export interface StarSurfacePreset {
    lavaBrightColor?: [number, number, number] | null;
    lavaHotStoneColor?: [number, number, number] | null;
    lavaColdStoneColor?: [number, number, number] | null;
    lavaBrightIntensity?: number | null;
    lavaHotStoneIntensity?: number | null;
    lavaColdStoneIntensity?: number | null;
    lavaNoiseUri?: string | null;
    lavaDiffuseUri?: string | null;
    stoneDiffuseUri?: string | null;
    lightHdrRange?: number | null;
}

/**
 * What the shader reads.
 *
 * `color` is linear (the preset's colour is sRGB, and the game's own shader constants are linear), and
 * the strength is applied by the shader rather than baked in, so a panel could move one without
 * rebuilding: `colour * intensity` is what the engine binds, and it is what the fragment computes.
 */
export interface StarSurfaceUniforms {
    lavaBrightColor: { value: THREE.Vector3 };
    lavaHotStoneColor: { value: THREE.Vector3 };
    lavaColdStoneColor: { value: THREE.Vector3 };
    lavaBrightIntensity: { value: number };
    lavaHotStoneIntensity: { value: number };
    lavaColdStoneIntensity: { value: number };
    /** `light_hdr_range`: the star shell's multiplier (`PixelPdxMeshAtmosphereStar`:989). */
    lightHdrRange: { value: number };
    lavaNoise: { value: THREE.Texture | null };
    lavaDiffuse: { value: THREE.Texture | null };
    stoneDiffuse: { value: THREE.Texture | null };
    /** 1 when the sampler holds a decoded texture, 0 when the shader has to use its fallback. */
    lavaNoiseReady: { value: number };
    lavaDiffuseReady: { value: number };
    stoneDiffuseReady: { value: number };
}

/**
 * The one transfer the lava colours do **not** go through.
 *
 * `SetStarEntityCustomData` (`stellaris_4.5_source.cpp`:4250192-4250204) multiplies each worldgfx colour by
 * its intensity and hands the product straight to the shader -- `local_78 = *(param_2 + 0x90) * local_70`
 * and its neighbours, with no `GfxToLinear` anywhere near them. The *only* `GfxToLinear` in that function
 * is the planet class's atmosphere colour (4250206, `param_3 + 0x228`), which is where this renderer's
 * `pow(c, 2.2)` for `atmosphere_color` comes from.
 *
 * That asymmetry is not a detail: the preset's `hsv { … }` is converted to RGB by the host
 * (`PlanetClassParser.colorFrom`, no gamma) and those values *are* the linear constants the engine binds.
 * Applying `pow(2.2)` here as well was a second, systematic darkening of the whole surface -- b_star's
 * lava bright would arrive at (0.28, 0.24, 0.52) instead of (2.28, 2.10, 3.00), i.e. a third of the
 * engine's value on a term that is supposed to clamp to white.
 */
export const LAVA_COLOR_IS_LINEAR = true;

/** One lava colour, from the preset's sRGB-ish triple or the fallback's hsv one, as the engine uses it. */
function lavaColor(srgb: readonly number[] | null | undefined, hsv: [number, number, number]): THREE.Vector3 {
    // All three channels or none: a triple with a `NaN` or a missing entry is not a colour, and clamping
    // it channel by channel would invent one (a `[NaN, 2, -1]` would come out as a saturated cyan).
    const usable = srgb && srgb.length >= 3 && srgb.slice(0, 3).every(channel => Number.isFinite(channel));
    const source = usable ? (srgb as readonly number[]).slice(0, 3) : hsvToRgb(hsv[0], hsv[1], hsv[2]);
    const clamp = (value: number): number => Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
    // No gamma -- see the note above. `LAVA_COLOR_IS_LINEAR` is the flag the checks read.
    return new THREE.Vector3(clamp(source[0] ?? 0), clamp(source[1] ?? 0), clamp(source[2] ?? 0));
}

/**
 * `gfx/worldgfx/default.txt`'s own lava block, as the hsv triples the file writes.
 *
 * The file declares `lava_bright_color` twice (a leftover in the shipped data); the *last* declaration is
 * what the engine's parser keeps, so that is what is here. These go through the same hsv → RGB conversion
 * a preset's own values take -- and, like those, no further transfer: see {@link LAVA_COLOR_IS_LINEAR}.
 */
const DEFAULT_LAVA_HSV = {
    bright: { hsv: [0.0, 0.9, 0.9] as [number, number, number], intensity: 10 },
    hotStone: { hsv: [0.13, 0.7, 1.0] as [number, number, number], intensity: 5 },
    coldStone: { hsv: [0.09, 0.85, 0.9] as [number, number, number], intensity: 10 },
};

function strength(value: number | null | undefined, fallback: number): number {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback;
}

/** One state per page: the objects every compiled star of that page reads. */
export interface StarSurfaceState {
    readonly uniforms: StarSurfaceUniforms;
    /** The URIs the current preset wants, and the textures already loaded for them. */
    wanted: { noise: string | null; lava: string | null; stone: string | null };
    loading: boolean;
    /** A preset changed while a load was in flight: run once more when this one finishes. */
    pending: boolean;
}

export function createStarSurfaceState(): StarSurfaceState {
    const uniforms: StarSurfaceUniforms = {
        lavaBrightColor: { value: lavaColor(null, DEFAULT_LAVA_HSV.bright.hsv) },
        lavaHotStoneColor: { value: lavaColor(null, DEFAULT_LAVA_HSV.hotStone.hsv) },
        lavaColdStoneColor: { value: lavaColor(null, DEFAULT_LAVA_HSV.coldStone.hsv) },
        lavaBrightIntensity: { value: DEFAULT_LAVA_HSV.bright.intensity },
        lavaHotStoneIntensity: { value: DEFAULT_LAVA_HSV.hotStone.intensity },
        lavaColdStoneIntensity: { value: DEFAULT_LAVA_HSV.coldStone.intensity },
        lightHdrRange: { value: 1 },
        lavaNoise: { value: null },
        lavaDiffuse: { value: null },
        stoneDiffuse: { value: null },
        lavaNoiseReady: { value: 0 },
        lavaDiffuseReady: { value: 0 },
        stoneDiffuseReady: { value: 0 },
    };
    return { uniforms, wanted: { noise: null, lava: null, stone: null }, loading: false, pending: false };
}

/** The colours, strengths and HDR range for one preset -- the synchronous half, safe on every apply. */
export function applyStarSurfacePreset(state: StarSurfaceState, preset: StarSurfacePreset | null): void {
    const uniforms = state.uniforms;
    // `copy` into the objects that exist rather than replacing them: a compiled three.js program holds
    // the vectors it was given, so a star built before the preset arrived has to see the new colour.
    uniforms.lavaBrightColor.value.copy(lavaColor(preset?.lavaBrightColor, DEFAULT_LAVA_HSV.bright.hsv));
    uniforms.lavaHotStoneColor.value.copy(lavaColor(preset?.lavaHotStoneColor, DEFAULT_LAVA_HSV.hotStone.hsv));
    uniforms.lavaColdStoneColor.value.copy(lavaColor(preset?.lavaColdStoneColor, DEFAULT_LAVA_HSV.coldStone.hsv));
    uniforms.lavaBrightIntensity.value = strength(preset?.lavaBrightIntensity, DEFAULT_LAVA_HSV.bright.intensity);
    uniforms.lavaHotStoneIntensity.value = strength(preset?.lavaHotStoneIntensity, DEFAULT_LAVA_HSV.hotStone.intensity);
    uniforms.lavaColdStoneIntensity.value = strength(preset?.lavaColdStoneIntensity, DEFAULT_LAVA_HSV.coldStone.intensity);
    uniforms.lightHdrRange.value = strength(preset?.lightHdrRange, 1);

    const wanted = {
        noise: preset?.lavaNoiseUri ?? null,
        lava: preset?.lavaDiffuseUri ?? null,
        stone: preset?.stoneDiffuseUri ?? null,
    };
    // A texture that is no longer wanted stops being *ready* rather than being disposed: the next preset
    // may name the same file, and a star drawn with a flag of 0 falls back to the shader's own noise
    // instead of sampling a texture from a world that is no longer on screen.
    if (wanted.noise !== state.wanted.noise) uniforms.lavaNoiseReady.value = wanted.noise ? uniforms.lavaNoiseReady.value : 0;
    if (wanted.lava !== state.wanted.lava) uniforms.lavaDiffuseReady.value = wanted.lava ? uniforms.lavaDiffuseReady.value : 0;
    if (wanted.stone !== state.wanted.stone) uniforms.stoneDiffuseReady.value = wanted.stone ? uniforms.stoneDiffuseReady.value : 0;
    state.wanted = wanted;
}

export interface StarSurfaceDeps {
    /**
     * A raw cube DDS (BC1/BC3) decoded off the main thread.
     *
     * Only the environment controller has the worker that does this -- `decodeCubemap` in
     * `skyboxEnvWorker.ts` is the same six-face decode the skybox and the prefiltered environment map use.
     */
    cube(uri: string): Promise<THREE.CubeTexture | null>;
    log?(text: string, level?: 'info' | 'warn'): void;
}

/**
 * The decoded textures, by URI, for the life of the page.
 *
 * Three files at most, and the same three across every star class in the game, so a switch between worlds
 * re-decodes nothing. Page lifetime rather than scene lifetime, deliberately: the material cache is
 * module state too, and a star material that survives leaving 3D holds these uniform objects -- releasing
 * them on the way out would leave that material sampling a texture nobody owns any more, and re-decoding
 * a cube DDS on every 2D/3D toggle is the cost this cache exists to avoid. three re-uploads a texture to
 * whichever renderer draws it, so a disposed 3D renderer costs nothing here.
 */
const twoDimensional = new Map<string, THREE.Texture>();
const cubes = new Map<string, THREE.CubeTexture>();

/**
 * A raw 2D DDS, or an ordinary image when the host served one: the file is fetched, so both are read.
 *
 * Both ends are marked `SRGBColorSpace`, and that is the game's own declaration rather than a guess:
 * `SetStarEntityCustomData` loads all three lava textures through
 * `CTextureHandler::AddTexture_sRGB(handler, path, options, true)` (`stellaris_4.5_source.cpp`:4250166-4250186),
 * which folds `GfxUsesRGB()` into the texture's options -- so the engine samples these maps through the
 * hardware sRGB decode, and a raw sample here would be a different (brighter) field than the game reads.
 */
async function loadTexture(uri: string): Promise<THREE.Texture | null> {
    const cached = twoDimensional.get(uri);
    if (cached) return cached;
    const response = await fetch(uri);
    if (!response.ok) throw new Error(`fetch ${response.status}`);
    const buffer = await response.arrayBuffer();
    const magic = buffer.byteLength >= 4 ? new DataView(buffer).getUint32(0, true) : 0;
    if (magic === 0x20534444) {
        const texture = loadDDSTexture(buffer);
        if (!texture) throw new Error('DDS did not decode');
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.needsUpdate = true;
        twoDimensional.set(uri, texture);
        return texture;
    }
    // Not a DDS: an image the host decoded (the texture endpoint serves PNG). `flipY` stays false for the
    // same reason it does in the pipeline -- the host's rows are already in texture order.
    const texture = await new Promise<THREE.Texture | null>(resolve => {
        new THREE.TextureLoader().load(uri, tex => {
            tex.flipY = false;
            tex.wrapS = THREE.RepeatWrapping;
            tex.wrapT = THREE.RepeatWrapping;
            tex.colorSpace = THREE.SRGBColorSpace;
            tex.needsUpdate = true;
            resolve(tex);
        }, undefined, () => resolve(null));
    });
    if (texture) twoDimensional.set(uri, texture);
    return texture;
}

/**
 * Fetch and decode whatever the current preset wants, and point the samplers at it.
 *
 * Sequential rather than parallel on purpose: this runs while the preview is already drawing, and three
 * decodes at once is three copies of a megabyte-sized DDS in flight for a surface that is a few hundred
 * pixels across. Each one lands on its own uniform, so the star starts updating as the first arrives.
 */
export async function loadStarSurfaceTextures(
    state: StarSurfaceState,
    deps: StarSurfaceDeps,
): Promise<void> {
    if (state.loading) {
        // A preset switched while a decode was in flight: the pass that is running is loading the URIs
        // the *previous* world wanted, so it cannot be the last word. Run once more when it finishes.
        state.pending = true;
        return;
    }
    state.loading = true;
    const uniforms = state.uniforms;
    try {
        const { noise, lava, stone } = state.wanted;
        if (noise && uniforms.lavaNoiseReady.value === 0) {
            let cube = cubes.get(noise) ?? null;
            if (!cube) {
                cube = await deps.cube(noise);
                if (cube) {
                    // The noise map is sRGB in the engine too (`AddTexture_sRGB`, see `loadTexture`): the
                    // shader reads `.r`, and the two differ by the whole transfer curve -- the cube's mean
                    // red is 0.537 raw and 0.255 linearised, which moves where the mask crests.
                    cube.colorSpace = THREE.SRGBColorSpace;
                    cube.needsUpdate = true;
                    cubes.set(noise, cube);
                }
            }
            // Still wanted? A decode takes long enough for the user to pick another class, and claiming a
            // texture the current world did not ask for is exactly the "the star kept the old colour"
            // report this guard prevents.
            if (cube && state.wanted.noise === noise) {
                uniforms.lavaNoise.value = cube;
                uniforms.lavaNoiseReady.value = 1;
            } else if (!cube) {
                deps.log?.(`lava noise cubemap could not be read from ${noise}; the surface uses its own noise`, 'warn');
            }
        }
        if (lava && uniforms.lavaDiffuseReady.value === 0 && state.wanted.lava === lava) {
            const texture = await loadTexture(lava);
            if (texture && state.wanted.lava === lava) {
                uniforms.lavaDiffuse.value = texture;
                uniforms.lavaDiffuseReady.value = 1;
            } else if (!texture) {
                deps.log?.(`lava diffuse texture could not be read from ${lava}; the surface draws untextured`, 'warn');
            }
        }
        if (stone && uniforms.stoneDiffuseReady.value === 0 && state.wanted.stone === stone) {
            const texture = await loadTexture(stone);
            if (texture && state.wanted.stone === stone) {
                uniforms.stoneDiffuse.value = texture;
                uniforms.stoneDiffuseReady.value = 1;
            } else if (!texture) {
                deps.log?.(`stone diffuse texture could not be read from ${stone}; the surface draws untextured`, 'warn');
            }
        }
    } catch (error) {
        deps.log?.(`star surface textures failed: ${error instanceof Error ? error.message : String(error)}`, 'warn');
    } finally {
        state.loading = false;
        if (state.pending) {
            state.pending = false;
            void loadStarSurfaceTextures(state, deps);
        }
    }
}

/**
 * The lava state as one line, for the log.
 *
 * Added after a brightness audit could not be attributed from a screenshot: `mean=4-28/255` on a frame is
 * what a *small* bright star on a black sky looks like as much as it is a dark one, and none of the four
 * causes (data missing, colour transferred twice, texture absent, strength zero) is visible in the
 * picture. These are the numbers that are actually in the uniforms a compiled star reads -- the colours
 * *after* whatever transfer was applied, the strengths, the HDR range, and which of the three textures
 * loaded -- so the next round starts from data rather than from another hypothesis.
 */
export function describeStarSurface(state: StarSurfaceState): string {
    const u = state.uniforms;
    const triple = (vector: THREE.Vector3): string =>
        [vector.x, vector.y, vector.z].map(c => c.toFixed(3)).join(',');
    const ready = (flag: { value: number }): string => (flag.value > 0.5 ? 'ok' : '-');
    return `lava bright=(${triple(u.lavaBrightColor.value)})x${u.lavaBrightIntensity.value.toFixed(2)}` +
        ` hot=(${triple(u.lavaHotStoneColor.value)})x${u.lavaHotStoneIntensity.value.toFixed(2)}` +
        ` cold=(${triple(u.lavaColdStoneColor.value)})x${u.lavaColdStoneIntensity.value.toFixed(2)}` +
        ` hdr=${u.lightHdrRange.value.toFixed(2)}` +
        ` noise=${ready(u.lavaNoiseReady)} lava=${ready(u.lavaDiffuseReady)} stone=${ready(u.stoneDiffuseReady)}` +
        ` wanted=${[state.wanted.noise, state.wanted.lava, state.wanted.stone].map(u2 => (u2 ? 'y' : '-')).join('')}`;
}

