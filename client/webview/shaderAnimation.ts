/**
 * The page's shared shader clock.
 *
 * Procedural materials keep a `time` uniform holder; this set is stepped once per frame. The same
 * holder is what `extraDimensional.ts` and the star surface register, so pausing the preview
 * freezes the dual-flow stream and the lava noise with everything else.
 */
export interface ShaderAnimatable {
    time: { value: number };
}

const animatables = new Set<ShaderAnimatable>();

export function registerAnimatables(animatable: ShaderAnimatable): void {
    animatables.add(animatable);
}

export function unregisterAnimatables(animatable: ShaderAnimatable | undefined): void {
    if (animatable) animatables.delete(animatable);
}

export function hasAnimatables(): boolean {
    return animatables.size > 0;
}

export function clearAnimatables(): void {
    animatables.clear();
}

export function advanceShaderTime(deltaSeconds: number): void {
    if (!Number.isFinite(deltaSeconds) || deltaSeconds <= 0) return;
    for (const animatable of animatables) animatable.time.value += deltaSeconds;
}
