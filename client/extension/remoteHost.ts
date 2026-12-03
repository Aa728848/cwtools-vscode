/**
 * Remote-host compatibility facts for VS Code Remote-SSH, WSL, and containers.
 *
 * This module stays pure (no `vscode` or `fs`) so the health panel and unit tests
 * share one architecture-to-server-folder mapping. Paths and availability are
 * supplied by the Extension Host, which is the only side that can inspect them.
 */

export interface ServerFolderMapping {
	primary?: string;
	fallback?: string;
}

/** Maps a remote host platform/architecture to the packaged server folders. */
export function serverFolderMapping(platform: NodeJS.Platform, arch: string): ServerFolderMapping {
	switch (platform) {
		case 'win32':
			if (arch === 'x64') return { primary: 'win-x64' };
			if (arch === 'arm64') return { primary: 'win-arm64', fallback: 'win-x64' };
			return {};
		case 'darwin':
			if (arch === 'x64') return { primary: 'osx-x64' };
			if (arch === 'arm64') return { primary: 'osx-arm64', fallback: 'osx-x64' };
			return {};
		case 'linux':
			if (arch === 'x64') return { primary: 'linux-x64' };
			// There is no packaged ARM64 Linux server yet. Do not treat the x64
			// folder as a usable fallback: an ARM64 Linux host cannot execute it.
			if (arch === 'arm64') return { primary: 'linux-arm64' };
			return {};
		default:
			return {};
	}
}

/** True for drive-letter and UNC paths that are local to a Windows client. */
export function looksLikeWindowsAbsolutePath(value: string): boolean {
	const trimmed = value.trim();
	return /^[A-Za-z]:[\\/]/.test(trimmed)
		|| /^\\\\[^\\]/.test(trimmed)
		|| /^\/\/[^/]/.test(trimmed);
}

export interface RemoteHostAssessmentInput {
	remoteName?: string;
	platform: NodeJS.Platform;
	arch: string;
	availableServerFolders: readonly string[];
	gameFolderPath?: string;
}

export interface RemoteHostAssessment {
	isRemote: boolean;
	remoteName: string;
	platform: NodeJS.Platform;
	arch: string;
	primaryServerFolder?: string;
	fallbackServerFolder?: string;
	serverFolder?: string;
	serverAvailable: boolean;
	usesFallback: boolean;
	supported: boolean;
	gameFolderPath: string;
	gameFolderConfigured: boolean;
	foreignGamePath: boolean;
}

export function assessRemoteHost(input: RemoteHostAssessmentInput): RemoteHostAssessment {
	const remoteName = input.remoteName?.trim() ?? '';
	const mapping = serverFolderMapping(input.platform, input.arch);
	const available = new Set(input.availableServerFolders);
	const primaryAvailable = !!mapping.primary && available.has(mapping.primary);
	const fallbackAvailable = !!mapping.fallback && available.has(mapping.fallback);
	const serverFolder = primaryAvailable ? mapping.primary : fallbackAvailable ? mapping.fallback : undefined;
	const gameFolderPath = input.gameFolderPath?.trim() ?? '';
	return {
		isRemote: remoteName.length > 0,
		remoteName,
		platform: input.platform,
		arch: input.arch,
		primaryServerFolder: mapping.primary,
		fallbackServerFolder: mapping.fallback,
		serverFolder,
		serverAvailable: serverFolder !== undefined,
		usesFallback: !primaryAvailable && fallbackAvailable,
		supported: serverFolder !== undefined,
		gameFolderPath,
		gameFolderConfigured: gameFolderPath.length > 0,
		foreignGamePath: input.platform !== 'win32'
			&& gameFolderPath.length > 0
			&& looksLikeWindowsAbsolutePath(gameFolderPath),
	};
}
