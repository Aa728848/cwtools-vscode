/** 4.6 NCamera::ZOOM_STEPS_SYSTEM_PERCENTAGES and NGraphics::PLANET_SCALE_SYSTEM. */
const SYSTEM_ZOOM_STEPS = [0.025, 0.1, 0.25, 0.5, 1.0, 1.5, 3.0] as const;
const PLANET_SCALE_SYSTEM = [0.425, 0.325, 0.35, 0.5, 0.5, 0.5, 0.75] as const;

/** Interpolate the game's camera-dependent planet scale factor at a normalized system zoom. */
export function planetScaleForSystemZoom(zoom: number): number {
    if (!Number.isFinite(zoom)) return PLANET_SCALE_SYSTEM[3]!;
    if (zoom <= SYSTEM_ZOOM_STEPS[0]!) return PLANET_SCALE_SYSTEM[0]!;
    for (let i = 1; i < SYSTEM_ZOOM_STEPS.length; i++) {
        if (zoom <= SYSTEM_ZOOM_STEPS[i]!) {
            const fromZoom = SYSTEM_ZOOM_STEPS[i - 1]!;
            const toZoom = SYSTEM_ZOOM_STEPS[i]!;
            const fromScale = PLANET_SCALE_SYSTEM[i - 1]!;
            const toScale = PLANET_SCALE_SYSTEM[i]!;
            return fromScale + (toScale - fromScale) * (zoom - fromZoom) / (toZoom - fromZoom);
        }
    }
    return PLANET_SCALE_SYSTEM[PLANET_SCALE_SYSTEM.length - 1]!;
}

/** Choose an explicit initializer size or the planet class's default range midpoint. */
export function resolvePreviewPlanetSize(
    resolvedSize: number,
    usesClassDefault: boolean | undefined,
    classRange: { planetSizeMin?: number; planetSizeMax?: number } | undefined,
    fallback: number,
): number {
    if (!usesClassDefault && Number.isFinite(resolvedSize) && resolvedSize > 0) return resolvedSize;
    const min = classRange?.planetSizeMin;
    const max = classRange?.planetSizeMax;
    if (typeof min === 'number' && Number.isFinite(min) && min > 0
        && typeof max === 'number' && Number.isFinite(max) && max > 0) {
        return (min + max) / 2;
    }
    if (typeof min === 'number' && Number.isFinite(min) && min > 0) return min;
    if (typeof max === 'number' && Number.isFinite(max) && max > 0) return max;
    return Number.isFinite(resolvedSize) && resolvedSize > 0 ? resolvedSize : fallback;
}
