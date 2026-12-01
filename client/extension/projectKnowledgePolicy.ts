import * as fs from 'fs';
import { getProjectProfilePath, type HostServices } from 'cwtools-shared';

/**
 * Automatic refresh is opt-in per project: only a project that already has an
 * explicit `initialize_project` profile may be refreshed without another user
 * action. This keeps startup and file saves from creating `.cwtools` in
 * unrelated workspaces.
 */
export function shouldAutoRefreshProjectKnowledge(
    host: Pick<HostServices, 'workspaceRoot' | 'projectSupported'>,
): boolean {
    if (host.projectSupported === false || !host.workspaceRoot) return false;
    try {
        return fs.existsSync(getProjectProfilePath(host.workspaceRoot));
    } catch {
        return false;
    }
}
