import { isRecord, isStaticGalaxySystemMove, parseStaticGalaxyWebviewMessage as parseShared } from 'cwtools-shared/editors';
import type { StaticGalaxyWebviewMessage } from 'cwtools-shared/editors';

// The published decoder accepts one move. Reuse its envelope validation and
// move guard for a bounded VS Code selection, keeping one edit per drag.
export const STATIC_GALAXY_MAX_MOVES = 200;

export function parseStaticGalaxyWebviewMessage(input: unknown): StaticGalaxyWebviewMessage | null {
    if (!isRecord(input) || input.type !== 'moveSystems' || !Array.isArray(input.moves) || input.moves.length <= 1) {
        return parseShared(input);
    }
    if (input.moves.length > STATIC_GALAXY_MAX_MOVES) return null;
    const batch = parseShared({ ...input, moves: [input.moves[0]] });
    if (batch?.type !== 'moveSystems') return null;
    const seen = new Set([batch.moves[0]!.nodeKey]);
    for (const move of input.moves.slice(1)) {
        if (!isStaticGalaxySystemMove(move) || seen.has(move.nodeKey)) return null;
        seen.add(move.nodeKey);
        batch.moves.push(move);
    }
    return batch;
}

export {
    STATIC_GALAXY_MAX_LANE_LINKS,
    STATIC_GALAXY_MAX_SPRAY_SYSTEMS,
    STATIC_GALAXY_MAX_COORDINATE,
    isStaticGalaxyAxis,
    isStaticGalaxyPosition,
    isStaticGalaxyAxisUpdate,
    isStaticGalaxySystemMove,
    isStaticGalaxyPositionUpdate,
    isStaticGalaxyHyperlaneUpdate,
} from 'cwtools-shared/editors';
export type {
    StaticGalaxyAxis,
    StaticGalaxyPosition,
    StaticGalaxyDiagnosticSeverity,
    StaticGalaxyDiagnosticView,
    StaticGalaxyInitializerInfo,
    StaticGalaxySystemView,
    StaticGalaxyNebulaView,
    StaticGalaxyHyperlaneKind,
    StaticGalaxyHyperlaneView,
    StaticGalaxyScenarioSettings,
    StaticGalaxyBounds,
    StaticGalaxyScenarioView,
    StaticGalaxyRevision,
    StaticGalaxyDocumentState,
    StaticGalaxySystemMove,
    StaticGalaxyAxisUpdate,
    StaticGalaxyPositionUpdate,
    StaticGalaxyHyperlaneUpdate,
    StaticGalaxyEditRejectCode,
    StaticGalaxyHostMessage,
    StaticGalaxyWebviewMessage,
} from 'cwtools-shared/editors';
