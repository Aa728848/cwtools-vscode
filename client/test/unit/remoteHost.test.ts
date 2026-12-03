import { expect } from 'chai';
import {
	assessRemoteHost,
	looksLikeWindowsAbsolutePath,
	serverFolderMapping,
} from '../../extension/remoteHost';

describe('remote host compatibility', () => {
	it('recognizes a packaged Linux x64 server for an SSH session', () => {
		const result = assessRemoteHost({
			remoteName: 'ssh-remote',
			platform: 'linux',
			arch: 'x64',
			availableServerFolders: ['linux-x64', 'win-x64'],
			gameFolderPath: '/srv/stellaris',
		});
		expect(result.isRemote).to.equal(true);
		expect(result.serverFolder).to.equal('linux-x64');
		expect(result.supported).to.equal(true);
		expect(result.usesFallback).to.equal(false);
		expect(result.foreignGamePath).to.equal(false);
	});

	it('does not disguise an ARM64 Linux host with an x64 fallback', () => {
		const result = assessRemoteHost({
			remoteName: 'ssh-remote',
			platform: 'linux',
			arch: 'arm64',
			availableServerFolders: ['linux-x64'],
		});
		expect(result.primaryServerFolder).to.equal('linux-arm64');
		expect(result.serverFolder).to.equal(undefined);
		expect(result.supported).to.equal(false);
		expect(result.usesFallback).to.equal(false);
	});

	it('reports an explicit ARM64 server folder when one is packaged', () => {
		const result = assessRemoteHost({
			remoteName: 'ssh-remote',
			platform: 'linux',
			arch: 'arm64',
			availableServerFolders: ['linux-arm64'],
		});
		expect(result.serverFolder).to.equal('linux-arm64');
		expect(result.supported).to.equal(true);
	});

	it('keeps the macOS x64 fallback visible for Apple Silicon', () => {
		const result = assessRemoteHost({
			remoteName: 'dev-container',
			platform: 'darwin',
			arch: 'arm64',
			availableServerFolders: ['osx-x64'],
		});
		expect(result.serverFolder).to.equal('osx-x64');
		expect(result.supported).to.equal(true);
		expect(result.usesFallback).to.equal(true);
	});

	it('marks Windows drive and UNC paths as foreign on a non-Windows host', () => {
		for (const value of ['C:\\Program Files\\Stellaris', 'D:/Games/Stellaris', '\\\\server\\share']) {
			expect(looksLikeWindowsAbsolutePath(value), value).to.equal(true);
		}
		for (const value of ['/mnt/c/Games/Stellaris', '/srv/stellaris', 'relative\\path']) {
			expect(looksLikeWindowsAbsolutePath(value), value).to.equal(false);
		}
		const remote = assessRemoteHost({
			remoteName: 'ssh-remote',
			platform: 'linux',
			arch: 'x64',
			availableServerFolders: ['linux-x64'],
			gameFolderPath: 'C:\\Program Files\\Stellaris',
		});
		expect(remote.foreignGamePath).to.equal(true);
		const local = assessRemoteHost({
			platform: 'win32',
			arch: 'x64',
			availableServerFolders: ['win-x64'],
			gameFolderPath: 'C:\\Program Files\\Stellaris',
		});
		expect(local.isRemote).to.equal(false);
		expect(local.foreignGamePath).to.equal(false);
	});

	it('returns no mapping for an unsupported host architecture', () => {
		expect(serverFolderMapping('linux', 'ia32')).to.deep.equal({});
		expect(serverFolderMapping('freebsd', 'x64')).to.deep.equal({});
	});
});
