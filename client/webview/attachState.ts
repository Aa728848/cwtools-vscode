/**
 * State-machine helpers for entities mounted through `attach`.
 *
 * Attached entities are ordinary entity instances: each one has its own `state_time` clock, its own
 * `next_state` chain and its own `animation_speed`. The parent's state switch only re-points an
 * entry, by `propagate_state[attach group]` or, when nothing is mapped, by `get_state_from_parent`.
 * These functions are pure so the selection rules can be asserted without a DOM.
 */

export interface AttachStateData {
    name: string;
    animation?: string;
    stateTime?: number;
    looping?: boolean;
    timeOffset?: number[];
    animationBlendTime?: number | null;
    animationSpeed?: number | null;
    nextState?: string;
    propagateState?: Record<string, string> | null;
    chance?: number;
    chanceByPrevious?: Record<string, number>;
    chanceDefault?: number;
}

/** A state's own `animation_speed`, defaulting to 1; only finite numbers are honoured. */
export function stateSpeed(state: AttachStateData | null | undefined): number {
    const speed = state?.animationSpeed;
    return typeof speed === 'number' && Number.isFinite(speed) ? speed : 1;
}

/**
 * The weight of one state block when several blocks share a name.
 *
 * `SEntityStateChance::CalcChance` weighs a block by the **previous** state name; a previous name with
 * no entry falls back to `default`, then the scalar `chance`, then 1. A weight of 0 means "never from
 * that state".
 */
export function stateChanceWeight(state: AttachStateData, previous: string | null): number {
    if (previous !== null && state.chanceByPrevious
        && Object.prototype.hasOwnProperty.call(state.chanceByPrevious, previous)) {
        return Math.max(0, Number(state.chanceByPrevious[previous]) || 0);
    }
    const fallback = state.chanceDefault ?? state.chance ?? 1;
    return Math.max(0, Number(fallback) || 0);
}

/** Weighted pick among the blocks that share [name]; the first block when they all weigh 0. */
export function chooseStateVariant<T extends AttachStateData>(
    states: readonly T[] | undefined,
    name: string,
    previous: string | null,
): T | undefined {
    const candidates = (states ?? []).filter(state => state.name === name);
    if (candidates.length <= 1) return candidates[0];
    const weights = candidates.map(state => stateChanceWeight(state, previous));
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    if (!(total > 0)) return candidates[0];
    let pick = Math.random() * total;
    for (let i = 0; i < candidates.length; i++) {
        pick -= weights[i]!;
        if (pick < 0) return candidates[i];
    }
    return candidates[candidates.length - 1];
}

/** `time_offset = { start span }`: a random start inside the span, wrapped into the clip. */
export function stateStartTime(duration: number, state: AttachStateData | null | undefined): number {
    const range = state?.timeOffset;
    if (!range || range.length < 2) return 0;
    const start = Number(range[0]);
    const end = Number(range[1]);
    if (!Number.isFinite(start)) return 0;
    const span = Number.isFinite(end) ? Math.max(0, end - start) : 0;
    const time = start + Math.random() * span;
    return duration > 0 ? ((time % duration) + duration) % duration : 0;
}

/**
 * The state the parent explicitly re-points this child to, or `undefined` when it leaves the child
 * alone. `propagate_state[group]` wins; `get_state_from_parent` follows the parent's name.
 */
export function mappedChildState(
    parentState: AttachStateData | null | undefined,
    attachGroup: string | undefined,
    getStateFromParent: boolean,
    parentStateName: string,
): string | undefined {
    if (attachGroup !== undefined) {
        const mapped = parentState?.propagateState?.[attachGroup];
        if (mapped !== undefined) return mapped;
    }
    return getStateFromParent ? parentStateName : undefined;
}

/** The state an attached entry starts in: the parent mapping, else its own default. */
export function childStateTarget(
    parentState: AttachStateData | null | undefined,
    attachGroup: string | undefined,
    getStateFromParent: boolean,
    parentStateName: string,
    childDefaultState: string | undefined,
): string | undefined {
    return mappedChildState(parentState, attachGroup, getStateFromParent, parentStateName)
        ?? childDefaultState;
}
