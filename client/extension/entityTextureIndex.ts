/**
 * Basename aliases for textures referenced by mesh-embedded materials.
 *
 * Exporters write only a bare `diff`/`n`/`spec` filename into the binary mesh.
 * Mods may keep that texture in another model folder (for example a shared
 * `sourceimages` tree), so the host indexes basenames below `gfx/models` in
 * addition to root-relative paths and the mesh's own directory.
 */
export interface TextureBasenameBinding {
    name: string;
    uri: string;
}

export function textureBasenameKey(name: string): string {
    return name.toLowerCase();
}

/**
 * Record one candidate for a search root. A later candidate wins for the same
 * folded basename inside that root; `_scanTextures` sorts directory entries so
 * this choice does not depend on filesystem enumeration order.
 */
export function recordTextureBasename(
    index: Map<string, TextureBasenameBinding>,
    name: string,
    uri: string,
): void {
    index.set(textureBasenameKey(name), { name, uri });
}

/** Keys already owned before a root's basename candidates are merged. */
export function claimedTextureKeys(textureMap: Readonly<Record<string, string>>): Set<string> {
    return new Set(Object.keys(textureMap).map(textureBasenameKey));
}

/**
 * Merge one root's basename candidates. Local mesh-directory aliases and a
 * higher-priority root's choice are never overwritten; each newly accepted key
 * is claimed so later roots cannot replace it either.
 */
export function mergeTextureBasenames(
    textureMap: Record<string, string>,
    candidates: ReadonlyMap<string, TextureBasenameBinding>,
    claimed: Set<string>,
): void {
    for (const [folded, binding] of candidates) {
        if (claimed.has(folded)) continue;
        claimed.add(folded);
        textureMap[binding.name] = binding.uri;
    }
}
