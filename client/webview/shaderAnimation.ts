/**
 * The page's shared shader clock, used by procedural materials that carry a `time` uniform.
 */
export interface ShaderAnimatable {
    time: { value: number };
}

const animatables = new Set<ShaderAnimatable>();

export function registerAnimatables(animatable: ShaderAnimatable): void {
    animatables.add(animatable);
}

export function clearAnimatables(): void {
    animatables.clear();
}

export function advanceShaderTime(deltaSeconds: number): void {
    if (!Number.isFinite(deltaSeconds) || deltaSeconds <= 0) return;
    for (const animatable of animatables) animatable.time.value += deltaSeconds;
}
