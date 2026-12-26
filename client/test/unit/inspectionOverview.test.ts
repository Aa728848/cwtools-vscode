import { expect } from 'chai';

const vscodeStub = {
	env: { language: 'en' },
	DiagnosticSeverity: {
		Error: 0,
		Warning: 1,
		Information: 2,
		Hint: 3,
	},
};

function loadInspectionOverview(language = 'en') {
	vscodeStub.env.language = language;
	const moduleLoader = require('module') as { _load: (...args: any[]) => any };
	const originalLoad = moduleLoader._load;
	moduleLoader._load = function (this: unknown, request: string, ...args: any[]) {
		if (request === 'vscode') return vscodeStub;
		return originalLoad.apply(this, [request, ...args]);
	};
	try {
		return require('../../extension/inspectionOverview') as typeof import('../../extension/inspectionOverview');
	} finally {
		moduleLoader._load = originalLoad;
	}
}

describe('inspection overview markdown', () => {
	it('summarizes diagnostics by severity, source, code, and file', () => {
		const { buildInspectionOverviewMarkdown } = loadInspectionOverview();
		const markdown = buildInspectionOverviewMarkdown([
			{
				relativePath: 'common/foo.txt',
				line: 4,
				character: 2,
				severity: vscodeStub.DiagnosticSeverity.Error,
				message: 'Unknown effect',
				source: 'CWTools',
				code: 'unknown_effect',
			},
			{
				relativePath: 'localisation/foo_l_english.yml',
				line: 1,
				character: 1,
				severity: vscodeStub.DiagnosticSeverity.Warning,
				message: 'CSV row drift',
				source: 'Paradox CSV',
				code: 'paradoxCsv.columnCount',
			},
		], new Date('2026-01-02T03:04:05Z'));

		expect(markdown).to.contain('Total diagnostics: 2');
		expect(markdown).to.contain('Error: 1');
		expect(markdown).to.contain('| CWTools | 1 |');
		expect(markdown).to.contain('`unknown_effect`');
		expect(markdown).to.contain('### common/foo.txt');
	});

	it('pins the active file first, emits clickable links, and filters current-file-only mode', () => {
		const { buildInspectionOverview } = loadInspectionOverview();
		const sample = [
			{
				relativePath: 'common/other.txt',
				uriString: 'file:///ws/common/other.txt',
				line: 2,
				character: 1,
				severity: vscodeStub.DiagnosticSeverity.Warning,
				message: 'Other warning',
				source: 'CWTools',
				code: 'CW240',
			},
			{
				relativePath: 'events/broken.txt',
				uriString: 'file:///ws/events/broken.txt',
				line: 14,
				character: 5,
				severity: vscodeStub.DiagnosticSeverity.Error,
				message: 'Missing event reference',
				source: 'CWTools',
				code: 'CW240',
				relatedInformation: [
					{
						relativePath: 'events/source.txt',
						uriString: 'file:///ws/events/source.txt',
						line: 7,
						character: 9,
						message: 'Event file error root cause',
					},
				],
			},
		];

		const full = buildInspectionOverview(sample, {
			generatedAt: new Date('2026-01-02T03:04:05Z'),
			activeRelativePath: 'events/broken.txt',
			activeUriString: 'file:///ws/events/broken.txt',
			currentFileOnly: false,
		});
		expect(full.currentFileLine).to.be.a('number');
		expect(full.content.indexOf('## Current File')).to.be.lessThan(full.content.indexOf('## Other Files'));
		expect(full.content).to.contain('events/source.txt (7:9) - Event file error root cause');
		const lines = full.content.split('\n');
		expect(lines[full.currentFileLine!]).to.equal('### events/broken.txt');
		expect(full.links.some(l => l.kind === 'action' && l.command === 'jumpToCurrentFile')).to.equal(true);
		expect(full.links.some(l => l.kind === 'action' && l.command === 'toggleCurrentFileFilter')).to.equal(true);
		expect(full.links.some(l => l.kind === 'file' && l.relativePath === 'events/source.txt' && l.targetLine === 7 && l.targetCharacter === 9)).to.equal(true);

		const onlyCurrent = buildInspectionOverview(sample, {
			generatedAt: new Date('2026-01-02T03:04:05Z'),
			activeRelativePath: 'events/broken.txt',
			activeUriString: 'file:///ws/events/broken.txt',
			currentFileOnly: true,
		});
		expect(onlyCurrent.content).to.contain('Total diagnostics: 1');
		expect(onlyCurrent.content).to.not.contain('common/other.txt');
		expect(onlyCurrent.content).to.contain('[Show All Files]');
	});

	it('shows an explicit empty message when the active file has no diagnostics', () => {
		const { buildInspectionOverview } = loadInspectionOverview();
		const res = buildInspectionOverview([], {
			generatedAt: new Date('2026-01-02T03:04:05Z'),
			activeRelativePath: 'events/clean.txt',
			activeUriString: 'file:///ws/events/clean.txt',
		});
		expect(res.content).to.contain('No diagnostics reported for the current file.');
		expect(res.currentFileLine).to.be.a('number');
	});

	it('parses clickable links from cwtools://errors.csv and skips malformed lines', () => {
		const { parseErrorsCsvLinks } = loadInspectionOverview();
		const csv = [
			'C:\\mod\\events\\broken.txt, 12, 4, CW001, Error, "Missing close brace"',
			'not a csv row',
			'mod/events/other.txt, 0, 0, CW240, Error, "Invalid zero line"',
		].join('\n');
		const links = parseErrorsCsvLinks(csv);
		expect(links).to.have.lengthOf(1);
		expect(links[0]).to.include({
			line: 0,
			filePath: 'C:\\mod\\events\\broken.txt',
			targetLine: 12,
			targetCharacter: 5,
		});
	});

	it('returns undefined hover markdown when no error or warning diagnostics match', () => {
		const { buildDiagnosticHoverMarkdown } = loadInspectionOverview('en');
		expect(buildDiagnosticHoverMarkdown({
			fileUriString: 'file:///ws/events/clean.txt',
			fileRelativePath: 'events/clean.txt',
			fileErrorCount: 0,
			fileWarningCount: 0,
			matchedDiagnostics: [],
		})).to.equal(undefined);
		expect(buildDiagnosticHoverMarkdown({
			fileUriString: 'file:///ws/events/info.txt',
			fileRelativePath: 'events/info.txt',
			fileErrorCount: 0,
			fileWarningCount: 0,
			matchedDiagnostics: [{ severity: vscodeStub.DiagnosticSeverity.Information }],
		})).to.equal(undefined);
	});

	it('renders deduplicated, escaped, bounded hover jump links and current-file summary in EN/ZH', () => {
		const related = [
			{
				relativePath: 'events/my (broken)[1].txt',
				uriString: 'file:///ws/events/my%20(broken)%5B1%5D.txt',
				line: 7,
				character: 3,
				message: 'Root [cause] `here`',
			},
			{
				// Duplicate same location should be deduplicated.
				relativePath: 'events/my (broken)[1].txt',
				uriString: 'FILE:///ws/events/my%20(broken)%5B1%5D.txt',
				line: 7,
				character: 3,
				message: 'Duplicate message',
			},
			...Array.from({ length: 6 }, (_, i) => ({
				relativePath: `events/extra_${i}.txt`,
				uriString: `file:///ws/events/extra_${i}.txt`,
				line: i + 10,
				character: 1,
				message: `Extra ${i}`,
			})),
		];

		const en = loadInspectionOverview('en').buildDiagnosticHoverMarkdown({
			fileUriString: 'file:///ws/common/on_actions/test.txt',
			fileRelativePath: 'common/on_actions/test.txt',
			fileErrorCount: 3,
			fileWarningCount: 2,
			matchedDiagnostics: [{
				severity: vscodeStub.DiagnosticSeverity.Error,
				relatedInformation: related,
			}],
		});
		expect(en).to.be.a('string');
		expect(en).to.contain('Jump to [events/my (broken)\\[1\\].txt:7](command:cwtools.diagnostics.revealLocation?');
		expect(en).to.contain('%28broken%29');
		expect(en).to.not.contain('(broken)%5B');
		expect(en).to.contain('Root \\[cause\\] \\`here\\`');
		expect(en).to.not.contain('Duplicate message');
		expect(en).to.contain('and 2 more related location(s)');
		expect(en).to.contain('Current file (3 errors / 2 warnings)');
		expect(en).to.contain('command:cwtools.diagnostics.openCurrentFileOverview?');
		expect(en).to.contain('command:cwtools.diagnostics.openInspectionOverview?');
		expect(en).to.contain(encodeURIComponent('file:///ws/common/on_actions/test.txt'));

		const zh = loadInspectionOverview('zh-cn').buildDiagnosticHoverMarkdown({
			fileUriString: 'file:///ws/common/on_actions/test.txt',
			fileRelativePath: 'common/on_actions/test.txt',
			fileErrorCount: 1,
			fileWarningCount: 4,
			matchedDiagnostics: [{
				severity: vscodeStub.DiagnosticSeverity.Warning,
				relatedInformation: [related[0]!],
			}],
		});
		expect(zh).to.contain('跳转到 [events/my (broken)\\[1\\].txt:7]');
		expect(zh).to.contain('当前文件（1 错误 / 4 警告）');
		expect(zh).to.contain('查看当前文件全部错误');
		expect(zh).to.contain('在检查概览中定位当前文件');

		// Restore default stub language for other tests.
		vscodeStub.env.language = 'en';
	});
});
