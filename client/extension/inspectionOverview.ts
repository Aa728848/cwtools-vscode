import * as path from 'path';
import * as vs from 'vscode';
import { getLanguageClientDocumentSelector } from './languageSelectors';
import { localize } from './panelI18n';
import { isPathInsideOrEqual } from './pathScope';

export interface InspectionRelatedDiagnostic {
	relativePath: string;
	uriString?: string;
	line: number;
	character: number;
	message: string;
}

export interface InspectionDiagnosticInput {
	relativePath: string;
	uriString?: string;
	line: number;
	character: number;
	severity: vs.DiagnosticSeverity;
	message: string;
	source?: string;
	code?: string;
	relatedInformation?: InspectionRelatedDiagnostic[];
}

export interface InspectionOverviewOptions {
	generatedAt?: Date;
	activeRelativePath?: string;
	activeUriString?: string;
	currentFileOnly?: boolean;
}

export type InspectionLinkSpec =
	| {
		kind: 'file';
		line: number;
		startCharacter: number;
		endCharacter: number;
		uriString?: string;
		relativePath: string;
		targetLine: number;
		targetCharacter: number;
		tooltip: string;
	}
	| {
		kind: 'action';
		line: number;
		startCharacter: number;
		endCharacter: number;
		command: 'jumpToCurrentFile' | 'toggleCurrentFileFilter' | 'refresh';
		tooltip: string;
	};

export interface InspectionOverviewResult {
	content: string;
	links: InspectionLinkSpec[];
	currentFileLine?: number;
}

export interface ErrorsCsvLink {
	line: number;
	startCharacter: number;
	endCharacter: number;
	filePath: string;
	targetLine: number;
	targetCharacter: number;
}

export interface DiagnosticHoverRelatedLocation {
	relativePath: string;
	uriString: string;
	line: number;
	character: number;
	message: string;
}

export interface DiagnosticHoverInput {
	fileUriString: string;
	fileRelativePath: string;
	fileErrorCount: number;
	fileWarningCount: number;
	matchedDiagnostics: Array<{
		severity: vs.DiagnosticSeverity;
		relatedInformation?: DiagnosticHoverRelatedLocation[];
	}>;
}

const MAX_HOVER_RELATED_LOCATIONS = 5;

export const INSPECTION_OVERVIEW_SCHEME = 'cwtools-inspection';
export const INSPECTION_OVERVIEW_URI_STRING = `${INSPECTION_OVERVIEW_SCHEME}://overview/CWTools-Inspection-Overview.md`;

function getInspectionOverviewUri(): vs.Uri {
	return vs.Uri.parse(INSPECTION_OVERVIEW_URI_STRING);
}

const SEVERITY_ORDER = [
	vs.DiagnosticSeverity.Error,
	vs.DiagnosticSeverity.Warning,
	vs.DiagnosticSeverity.Information,
	vs.DiagnosticSeverity.Hint,
];

function severityLabel(severity: vs.DiagnosticSeverity): string {
	switch (severity) {
		case vs.DiagnosticSeverity.Error:
			return localize('Error', '错误');
		case vs.DiagnosticSeverity.Warning:
			return localize('Warning', '警告');
		case vs.DiagnosticSeverity.Information:
			return localize('Info', '信息');
		case vs.DiagnosticSeverity.Hint:
			return localize('Hint', '提示');
	}
}

function diagnosticCodeText(code: unknown): string | undefined {
	if (code === undefined || code === null) return undefined;
	if (typeof code === 'string' || typeof code === 'number') return String(code);
	if (typeof code === 'object' && 'value' in code) {
		const value = (code as { value?: unknown }).value;
		return value === undefined || value === null ? undefined : String(value);
	}
	return String(code);
}

function oneLine(text: string): string {
	return text.replace(/\s+/g, ' ').trim();
}

function addCount(map: Map<string, number>, key: string): void {
	map.set(key, (map.get(key) ?? 0) + 1);
}

function sortedCounts(map: Map<string, number>): Array<[string, number]> {
	return Array.from(map.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

function normalizeMatchKey(filePath: string): string {
	return filePath.replace(/\\/g, '/').toLowerCase();
}

function sortDiagnostics(items: InspectionDiagnosticInput[]): InspectionDiagnosticInput[] {
	return items.sort((a, b) =>
		SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity)
		|| a.line - b.line
		|| a.character - b.character,
	);
}

export function buildInspectionOverview(
	diagnostics: InspectionDiagnosticInput[],
	options: InspectionOverviewOptions = {},
): InspectionOverviewResult {
	const generatedAt = options.generatedAt ?? new Date();
	const activeRelativePath = options.activeRelativePath?.trim() ? options.activeRelativePath : undefined;
	const activeKey = activeRelativePath ? normalizeMatchKey(activeRelativePath) : undefined;
	const activeUriKey = options.activeUriString ? options.activeUriString.toLowerCase() : undefined;
	const currentFileOnly = Boolean(activeRelativePath && options.currentFileOnly);

	const isActiveFile = (diag: InspectionDiagnosticInput): boolean => {
		if (!activeKey) return false;
		if (activeUriKey && diag.uriString && diag.uriString.toLowerCase() === activeUriKey) return true;
		return normalizeMatchKey(diag.relativePath) === activeKey;
	};

	const visibleDiagnostics = currentFileOnly ? diagnostics.filter(isActiveFile) : diagnostics;

	const countsBySeverity = new Map<vs.DiagnosticSeverity, number>();
	const countsBySource = new Map<string, number>();
	const countsByCode = new Map<string, number>();

	for (const diagnostic of visibleDiagnostics) {
		countsBySeverity.set(diagnostic.severity, (countsBySeverity.get(diagnostic.severity) ?? 0) + 1);
		addCount(countsBySource, diagnostic.source || localize('Unknown', '未知'));
		if (diagnostic.code) addCount(countsByCode, diagnostic.code);
	}

	const lines: string[] = [];
	const links: InspectionLinkSpec[] = [];
	let currentFileLine: number | undefined;

	const pushLine = (text: string): number => {
		const idx = lines.length;
		lines.push(text);
		return idx;
	};

	const emitFileHeading = (relativePath: string, uriString?: string): number => {
		const headingPrefix = '### ';
		const lineIdx = pushLine(`${headingPrefix}${relativePath}`);
		links.push({
			kind: 'file',
			line: lineIdx,
			startCharacter: headingPrefix.length,
			endCharacter: headingPrefix.length + relativePath.length,
			uriString,
			relativePath,
			targetLine: 1,
			targetCharacter: 1,
			tooltip: localize(`Open ${relativePath}`, `打开 ${relativePath}`),
		});
		return lineIdx;
	};

	const emitDiagnosticLines = (fileDiagnostics: InspectionDiagnosticInput[]): void => {
		for (const diagnostic of sortDiagnostics([...fileDiagnostics])) {
			const code = diagnostic.code ? ` \`${diagnostic.code}\`` : '';
			const source = diagnostic.source ? ` ${diagnostic.source}` : '';
			const locText = `(${diagnostic.line}:${diagnostic.character})`;
			const prefix = `- ${severityLabel(diagnostic.severity)}${code}${source} `;
			const fullLine = `${prefix}${locText} - ${oneLine(diagnostic.message)}`;
			const lineIdx = pushLine(fullLine);
			links.push({
				kind: 'file',
				line: lineIdx,
				startCharacter: prefix.length,
				endCharacter: prefix.length + locText.length,
				uriString: diagnostic.uriString,
				relativePath: diagnostic.relativePath,
				targetLine: diagnostic.line,
				targetCharacter: diagnostic.character,
				tooltip: localize(
					`Jump to ${diagnostic.relativePath}:${diagnostic.line}:${diagnostic.character}`,
					`跳转到 ${diagnostic.relativePath}:${diagnostic.line}:${diagnostic.character}`,
				),
			});

			if (diagnostic.relatedInformation && diagnostic.relatedInformation.length > 0) {
				for (const rel of diagnostic.relatedInformation) {
					const relLoc = `${rel.relativePath} (${rel.line}:${rel.character})`;
					const relPrefix = '  - ↳ ';
					const relLineIdx = pushLine(`${relPrefix}${relLoc} - ${oneLine(rel.message)}`);
					links.push({
						kind: 'file',
						line: relLineIdx,
						startCharacter: relPrefix.length,
						endCharacter: relPrefix.length + relLoc.length,
						uriString: rel.uriString,
						relativePath: rel.relativePath,
						targetLine: rel.line,
						targetCharacter: rel.character,
						tooltip: localize(
							`Jump to related location ${rel.relativePath}:${rel.line}:${rel.character}`,
							`跳转到关联位置 ${rel.relativePath}:${rel.line}:${rel.character}`,
						),
					});
				}
			}
		}
	};

	pushLine(`# ${localize('CWTools Inspection Overview', 'CWTools 检查概览')}`);
	pushLine('');
	pushLine(`${localize('Generated', '生成时间')}: ${generatedAt.toLocaleString()}`);

	if (activeRelativePath) {
		const jumpLabel = localize('[Jump to Current File]', '[跳转到当前文件]');
		const toggleLabel = currentFileOnly
			? localize('[Show All Files]', '[查看全部文件]')
			: localize('[Current File Only]', '[仅看当前文件]');
		const refreshLabel = localize('[Refresh]', '[刷新]');
		const currentPrefix = `${localize('Current file', '当前文件')}: `;
		const navText = `${currentPrefix}${activeRelativePath} | ${jumpLabel} | ${toggleLabel} | ${refreshLabel}`;
		const navLineIdx = pushLine(navText);

		const activeFileStart = currentPrefix.length;
		links.push({
			kind: 'file',
			line: navLineIdx,
			startCharacter: activeFileStart,
			endCharacter: activeFileStart + activeRelativePath.length,
			uriString: options.activeUriString,
			relativePath: activeRelativePath,
			targetLine: 1,
			targetCharacter: 1,
			tooltip: localize(`Open ${activeRelativePath}`, `打开 ${activeRelativePath}`),
		});

		const jumpStart = navText.indexOf(jumpLabel, activeFileStart + activeRelativePath.length);
		links.push({
			kind: 'action',
			line: navLineIdx,
			startCharacter: jumpStart,
			endCharacter: jumpStart + jumpLabel.length,
			command: 'jumpToCurrentFile',
			tooltip: localize('Jump back to the active source file', '跳回当前编辑的源文件'),
		});

		const toggleStart = navText.indexOf(toggleLabel, jumpStart + jumpLabel.length);
		links.push({
			kind: 'action',
			line: navLineIdx,
			startCharacter: toggleStart,
			endCharacter: toggleStart + toggleLabel.length,
			command: 'toggleCurrentFileFilter',
			tooltip: currentFileOnly
				? localize('Show diagnostics from all files', '显示全部文件的诊断')
				: localize('Filter diagnostics to the current file only', '仅显示当前文件的诊断'),
		});

		const refreshStart = navText.indexOf(refreshLabel, toggleStart + toggleLabel.length);
		links.push({
			kind: 'action',
			line: navLineIdx,
			startCharacter: refreshStart,
			endCharacter: refreshStart + refreshLabel.length,
			command: 'refresh',
			tooltip: localize('Refresh diagnostics overview', '刷新检查概览'),
		});
	}

	pushLine('');
	pushLine(`## ${localize('Summary', '摘要')}`);
	pushLine('');
	pushLine(`- ${localize('Total diagnostics', '诊断总数')}: ${visibleDiagnostics.length}`);

	for (const severity of SEVERITY_ORDER) {
		pushLine(`- ${severityLabel(severity)}: ${countsBySeverity.get(severity) ?? 0}`);
	}

	if (activeRelativePath) {
		const activeItems = diagnostics.filter(isActiveFile);
		pushLine('');
		pushLine(`## ${localize('Current File', '当前文件')}`);
		pushLine('');
		currentFileLine = emitFileHeading(activeRelativePath, options.activeUriString ?? activeItems[0]?.uriString);
		if (activeItems.length === 0) {
			pushLine(localize('No diagnostics reported for the current file.', '当前文件没有报告诊断。'));
		} else {
			emitDiagnosticLines(activeItems);
		}
	}

	if (visibleDiagnostics.length === 0 && !activeRelativePath) {
		pushLine('');
		pushLine(localize('No diagnostics are currently reported by VS Code.', '当前 VS Code 没有报告诊断。'));
		return { content: lines.join('\n'), links, currentFileLine };
	}

	if (visibleDiagnostics.length > 0) {
		pushLine('');
		pushLine(`## ${localize('By Source', '按来源')}`);
		pushLine('');
		pushLine('| Source | Count |');
		pushLine('| --- | ---: |');
		for (const [source, count] of sortedCounts(countsBySource)) {
			pushLine(`| ${source.replace(/\|/g, '\\|')} | ${count} |`);
		}

		const topCodes = sortedCounts(countsByCode).slice(0, 20);
		if (topCodes.length > 0) {
			pushLine('');
			pushLine(`## ${localize('Top Codes', '主要代码')}`);
			pushLine('');
			pushLine('| Code | Count |');
			pushLine('| --- | ---: |');
			for (const [code, count] of topCodes) {
				pushLine(`| \`${code.replace(/`/g, '\\`')}\` | ${count} |`);
			}
		}
	}

	if (!currentFileOnly) {
		const otherByFile = new Map<string, InspectionDiagnosticInput[]>();
		for (const diagnostic of diagnostics) {
			if (isActiveFile(diagnostic)) continue;
			const list = otherByFile.get(diagnostic.relativePath) ?? [];
			list.push(diagnostic);
			otherByFile.set(diagnostic.relativePath, list);
		}

		if (otherByFile.size > 0) {
			pushLine('');
			pushLine(`## ${activeRelativePath ? localize('Other Files', '其他文件') : localize('Diagnostics', '诊断')}`);
			for (const [relativePath, fileDiagnostics] of Array.from(otherByFile.entries()).sort((a, b) => a[0].localeCompare(b[0]))) {
				pushLine('');
				emitFileHeading(relativePath, fileDiagnostics[0]?.uriString);
				emitDiagnosticLines(fileDiagnostics);
			}
		}
	}

	return {
		content: lines.join('\n'),
		links,
		currentFileLine,
	};
}

export function buildInspectionOverviewMarkdown(diagnostics: InspectionDiagnosticInput[], generatedAt = new Date()): string {
	return buildInspectionOverview(diagnostics, { generatedAt }).content;
}

/**
 * Parse lines emitted by `outputerrors` (`cwtools://errors.csv`):
 * `<filepath>, <line>, <col>, <code>, <severity>, "<message>"`.
 */
export function parseErrorsCsvLinks(text: string): ErrorsCsvLink[] {
	const lines = text.split(/\r?\n/);
	const results: ErrorsCsvLink[] = [];
	const rowPattern = /^(.*),\s*(\d+),\s*(\d+),\s*[^,]+,\s*[^,]+,\s*"/;
	for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
		const line = lines[lineIdx]!;
		const match = rowPattern.exec(line);
		if (!match) continue;
		const filePath = match[1]!.trim();
		const targetLine = Number.parseInt(match[2]!, 10);
		const rawCol = Number.parseInt(match[3]!, 10);
		if (!filePath || !Number.isFinite(targetLine) || targetLine < 1 || !Number.isFinite(rawCol) || rawCol < 0) {
			continue;
		}
		const targetCharacter = Math.max(1, rawCol + 1);
		const startCharacter = line.indexOf(filePath);
		const headerEnd = match[0]!.indexOf(',', startCharacter + filePath.length);
		const colEnd = headerEnd >= 0 ? line.indexOf(',', line.indexOf(',', headerEnd + 1) + 1) : startCharacter + filePath.length;
		const endCharacter = colEnd > startCharacter ? colEnd : startCharacter + filePath.length;
		results.push({
			line: lineIdx,
			startCharacter: Math.max(0, startCharacter),
			endCharacter,
			filePath,
			targetLine,
			targetCharacter,
		});
	}
	return results;
}

function collectDiagnostics(): InspectionDiagnosticInput[] {
	const groups = vs.languages.getDiagnostics();
	const items: InspectionDiagnosticInput[] = [];
	for (const [uri, diagnostics] of groups) {
		if (uri.scheme !== 'file') continue;
		const relativePath = vs.workspace.asRelativePath(uri);
		const uriString = uri.toString();
		for (const diagnostic of diagnostics) {
			const relatedInformation = (diagnostic.relatedInformation ?? [])
				.filter(rel => rel.location.uri.scheme === 'file')
				.map(rel => ({
					relativePath: vs.workspace.asRelativePath(rel.location.uri),
					uriString: rel.location.uri.toString(),
					line: rel.location.range.start.line + 1,
					character: rel.location.range.start.character + 1,
					message: rel.message,
				}));
			items.push({
				relativePath,
				uriString,
				line: diagnostic.range.start.line + 1,
				character: diagnostic.range.start.character + 1,
				severity: diagnostic.severity,
				message: diagnostic.message,
				source: diagnostic.source,
				code: diagnosticCodeText(diagnostic.code),
				relatedInformation: relatedInformation.length > 0 ? relatedInformation : undefined,
			});
		}
	}
	items.sort((a, b) =>
		SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity)
		|| a.relativePath.localeCompare(b.relativePath)
		|| a.line - b.line
		|| a.character - b.character,
	);
	return items;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

interface RevealLocationArgs {
	uriString?: string;
	relativePath?: string;
	line: number;
	character: number;
}

function parseRevealLocationArgs(input: unknown): RevealLocationArgs | undefined {
	if (!isRecord(input)) return undefined;
	const line = input.line;
	const character = input.character;
	if (typeof line !== 'number' || !Number.isInteger(line) || line < 1) return undefined;
	if (typeof character !== 'number' || !Number.isInteger(character) || character < 1) return undefined;
	const uriString = typeof input.uriString === 'string' && input.uriString.length > 0 ? input.uriString : undefined;
	const relativePath = typeof input.relativePath === 'string' && input.relativePath.length > 0 ? input.relativePath : undefined;
	if (!uriString && !relativePath) return undefined;
	return { uriString, relativePath, line, character };
}

function isAllowedTargetFileUri(target: vs.Uri): boolean {
	if (target.scheme !== 'file') return false;
	const resolved = path.resolve(target.fsPath);
	const folders = vs.workspace.workspaceFolders ?? [];
	for (const folder of folders) {
		if (isPathInsideOrEqual(resolved, folder.uri.fsPath)) return true;
	}
	const resolvedLower = resolved.toLowerCase();
	for (const doc of vs.workspace.textDocuments) {
		if (doc.uri.scheme === 'file' && path.resolve(doc.uri.fsPath).toLowerCase() === resolvedLower) {
			return true;
		}
	}
	for (const [uri] of vs.languages.getDiagnostics()) {
		if (uri.scheme === 'file' && path.resolve(uri.fsPath).toLowerCase() === resolvedLower) {
			return true;
		}
	}
	return false;
}

function resolveRevealTarget(args: RevealLocationArgs): vs.Uri | undefined {
	if (args.uriString) {
		try {
			const parsed = vs.Uri.parse(args.uriString, true);
			return isAllowedTargetFileUri(parsed) ? parsed : undefined;
		} catch {
			return undefined;
		}
	}
	if (!args.relativePath) return undefined;
	const rel = args.relativePath;
	if (path.isAbsolute(rel)) {
		const candidate = vs.Uri.file(path.resolve(rel));
		return isAllowedTargetFileUri(candidate) ? candidate : undefined;
	}
	const folders = vs.workspace.workspaceFolders ?? [];
	for (const folder of folders) {
		const candidatePath = path.resolve(folder.uri.fsPath, rel);
		if (isPathInsideOrEqual(candidatePath, folder.uri.fsPath)) {
			return vs.Uri.file(candidatePath);
		}
	}
	return undefined;
}

function buildCommandUri(command: string, arg?: unknown): vs.Uri {
	const encoded = arg === undefined ? '' : encodeURIComponent(JSON.stringify([arg]));
	return vs.Uri.parse(`command:${command}${encoded ? `?${encoded}` : ''}`);
}

function escapeMarkdownLabel(text: string): string {
	return oneLine(text).replace(/[\\[\]`]/g, ch => `\\${ch}`);
}

function buildMarkdownCommandUri(command: string, arg?: unknown): string {
	const encoded = arg === undefined
		? ''
		: encodeURIComponent(JSON.stringify([arg])).replace(/[()]/g, ch => (ch === '(' ? '%28' : '%29'));
	return `command:${command}${encoded ? `?${encoded}` : ''}`;
}

export function buildDiagnosticHoverMarkdown(input: DiagnosticHoverInput): string | undefined {
	const relevant = input.matchedDiagnostics.filter(
		diag => diag.severity === vs.DiagnosticSeverity.Error || diag.severity === vs.DiagnosticSeverity.Warning,
	);
	if (relevant.length === 0) return undefined;

	const seen = new Set<string>();
	const uniqueRelated: DiagnosticHoverRelatedLocation[] = [];
	for (const diag of relevant) {
		for (const rel of diag.relatedInformation ?? []) {
			const key = `${rel.uriString.toLowerCase()}:${rel.line}:${rel.character}`;
			if (seen.has(key)) continue;
			seen.add(key);
			uniqueRelated.push(rel);
		}
	}

	const lines: string[] = [];
	const shown = uniqueRelated.slice(0, MAX_HOVER_RELATED_LOCATIONS);
	for (const rel of shown) {
		const revealUri = buildMarkdownCommandUri('cwtools.diagnostics.revealLocation', {
			uriString: rel.uriString,
			relativePath: rel.relativePath,
			line: rel.line,
			character: rel.character,
		});
		const label = escapeMarkdownLabel(`${rel.relativePath}:${rel.line}`);
		const msg = escapeMarkdownLabel(rel.message);
		lines.push(
			localize(
				`- Jump to [${label}](${revealUri}) — ${msg}`,
				`- 跳转到 [${label}](${revealUri}) — ${msg}`,
			),
		);
	}
	if (uniqueRelated.length > shown.length) {
		const extra = uniqueRelated.length - shown.length;
		lines.push(
			localize(
				`- … and ${extra} more related location(s)`,
				`- … 另有 ${extra} 处关联位置`,
			),
		);
	}

	const currentOnlyUri = buildMarkdownCommandUri('cwtools.diagnostics.openCurrentFileOverview', {
		uriString: input.fileUriString,
	});
	const overviewUri = buildMarkdownCommandUri('cwtools.diagnostics.openInspectionOverview', {
		uriString: input.fileUriString,
	});
	lines.push(
		localize(
			`Current file (${input.fileErrorCount} errors / ${input.fileWarningCount} warnings): [View Current File Errors](${currentOnlyUri}) · [Locate in Inspection Overview](${overviewUri})`,
			`当前文件（${input.fileErrorCount} 错误 / ${input.fileWarningCount} 警告）：[查看当前文件全部错误](${currentOnlyUri}) · [在检查概览中定位当前文件](${overviewUri})`,
		),
	);

	return lines.join('\n\n');
}

function parseTargetUriArg(rawArgs: unknown): vs.Uri | undefined {
	if (!isRecord(rawArgs) || typeof rawArgs.uriString !== 'string' || rawArgs.uriString.length === 0) {
		return undefined;
	}
	try {
		const parsed = vs.Uri.parse(rawArgs.uriString, true);
		return isAllowedTargetFileUri(parsed) ? parsed : undefined;
	} catch {
		return undefined;
	}
}

export function registerInspectionOverviewCommand(context: vs.ExtensionContext): void {
	const onDidChangeEmitter = new vs.EventEmitter<vs.Uri>();
	let latestResult: InspectionOverviewResult = { content: '', links: [] };
	let lastActiveFileUri: vs.Uri | undefined = vs.window.activeTextEditor?.document.uri.scheme === 'file'
		? vs.window.activeTextEditor.document.uri
		: undefined;
	let currentFileOnly = false;

	const provider: vs.TextDocumentContentProvider = {
		onDidChange: onDidChangeEmitter.event,
		provideTextDocumentContent: () => latestResult.content,
	};

	const linkProvider: vs.DocumentLinkProvider = {
		provideDocumentLinks: (document) => {
			if (document.uri.scheme === INSPECTION_OVERVIEW_SCHEME) {
				return latestResult.links.map(spec => {
					const range = new vs.Range(spec.line, spec.startCharacter, spec.line, spec.endCharacter);
					const target = spec.kind === 'file'
						? buildCommandUri('cwtools.diagnostics.revealLocation', {
							uriString: spec.uriString,
							relativePath: spec.relativePath,
							line: spec.targetLine,
							character: spec.targetCharacter,
						})
						: buildCommandUri(
							spec.command === 'jumpToCurrentFile'
								? 'cwtools.diagnostics.jumpToCurrentFile'
								: spec.command === 'toggleCurrentFileFilter'
									? 'cwtools.diagnostics.toggleCurrentFileFilter'
									: 'cwtools.diagnostics.refreshInspectionOverview',
						);
					const link = new vs.DocumentLink(range, target);
					link.tooltip = spec.tooltip;
					return link;
				});
			}
			if (document.uri.scheme === 'cwtools' && document.uri.path.toLowerCase().endsWith('errors.csv')) {
				return parseErrorsCsvLinks(document.getText()).map(entry => {
					const range = new vs.Range(entry.line, entry.startCharacter, entry.line, entry.endCharacter);
					const target = buildCommandUri('cwtools.diagnostics.revealLocation', {
						relativePath: entry.filePath,
						line: entry.targetLine,
						character: entry.targetCharacter,
					});
					const link = new vs.DocumentLink(range, target);
					link.tooltip = localize(
						`Jump to ${entry.filePath}:${entry.targetLine}:${entry.targetCharacter}`,
						`跳转到 ${entry.filePath}:${entry.targetLine}:${entry.targetCharacter}`,
					);
					return link;
				});
			}
			return [];
		},
	};

	const revealFileLocation = async (targetUri: vs.Uri, line: number, character: number): Promise<void> => {
		const targetKey = path.resolve(targetUri.fsPath).toLowerCase();
		const existingVisible = vs.window.visibleTextEditors.find(editor =>
			editor.document.uri.scheme === 'file'
			&& path.resolve(editor.document.uri.fsPath).toLowerCase() === targetKey,
		);
		const activeScheme = vs.window.activeTextEditor?.document.uri.scheme;
		const preferredColumn = existingVisible?.viewColumn
			?? (activeScheme === INSPECTION_OVERVIEW_SCHEME || activeScheme === 'cwtools'
				? vs.ViewColumn.One
				: vs.ViewColumn.Active);
		try {
			const doc = await vs.workspace.openTextDocument(targetUri);
			const editor = await vs.window.showTextDocument(doc, {
				viewColumn: preferredColumn,
				preview: false,
			});
			const zeroLine = Math.max(0, Math.min(doc.lineCount - 1, line - 1));
			const maxCol = doc.lineAt(zeroLine).text.length;
			const zeroCol = Math.max(0, Math.min(maxCol, character - 1));
			const pos = new vs.Position(zeroLine, zeroCol);
			editor.selection = new vs.Selection(pos, pos);
			editor.revealRange(new vs.Range(pos, pos), vs.TextEditorRevealType.InCenter);
		} catch {
			void vs.window.showWarningMessage(
				localize(`Could not open file: ${targetUri.fsPath}`, `无法打开文件：${targetUri.fsPath}`),
			);
		}
	};

	const resolveActiveFileUri = (): vs.Uri | undefined => {
		const active = vs.window.activeTextEditor?.document.uri;
		if (active?.scheme === 'file') {
			lastActiveFileUri = active;
			return active;
		}
		return lastActiveFileUri;
	};

	const refreshOverviewContent = (targetFileUri: vs.Uri | undefined): InspectionOverviewResult => {
		const diagnostics = collectDiagnostics();
		latestResult = buildInspectionOverview(diagnostics, {
			activeRelativePath: targetFileUri ? vs.workspace.asRelativePath(targetFileUri) : undefined,
			activeUriString: targetFileUri?.toString(),
			currentFileOnly,
		});
		onDidChangeEmitter.fire(getInspectionOverviewUri());
		return latestResult;
	};

	const openOverview = async (forceCurrentFileOnly?: boolean, rawTargetArgs?: unknown): Promise<void> => {
		if (typeof forceCurrentFileOnly === 'boolean') {
			currentFileOnly = forceCurrentFileOnly;
		}
		const explicitTargetUri = parseTargetUriArg(rawTargetArgs);
		if (explicitTargetUri) {
			lastActiveFileUri = explicitTargetUri;
		}
		const targetFileUri = explicitTargetUri ?? resolveActiveFileUri();
		const result = refreshOverviewContent(targetFileUri);
		const overviewUri = getInspectionOverviewUri();
		const existingOverview = vs.window.visibleTextEditors.find(
			editor => editor.document.uri.toString() === overviewUri.toString(),
		);
		const viewColumn = existingOverview?.viewColumn ?? vs.ViewColumn.Beside;
		const document = await vs.workspace.openTextDocument(overviewUri);
		if (document.languageId !== 'markdown') {
			await vs.languages.setTextDocumentLanguage(document, 'markdown');
		}
		const editor = await vs.window.showTextDocument(document, {
			viewColumn,
			preview: false,
		});
		if (result.currentFileLine !== undefined) {
			const line = Math.max(0, Math.min(document.lineCount - 1, result.currentFileLine));
			const pos = new vs.Position(line, 0);
			editor.selection = new vs.Selection(pos, pos);
			editor.revealRange(new vs.Range(pos, pos), vs.TextEditorRevealType.AtTop);
		}
	};

	const hoverProvider: vs.HoverProvider = {
		provideHover: (document, position) => {
			if (document.uri.scheme !== 'file') return null;
			const allDiagnostics = vs.languages.getDiagnostics(document.uri);
			const matchedDiagnostics = allDiagnostics.filter(diag => {
				if (diag.severity !== vs.DiagnosticSeverity.Error && diag.severity !== vs.DiagnosticSeverity.Warning) {
					return false;
				}
				if (diag.range.contains(position)) return true;
				return diag.range.isSingleLine
					&& diag.range.start.line === position.line
					&& position.character >= diag.range.start.character
					&& position.character <= diag.range.start.character + 1;
			});
			if (matchedDiagnostics.length === 0) return null;

			let fileErrorCount = 0;
			let fileWarningCount = 0;
			for (const diag of allDiagnostics) {
				if (diag.severity === vs.DiagnosticSeverity.Error) fileErrorCount++;
				else if (diag.severity === vs.DiagnosticSeverity.Warning) fileWarningCount++;
			}

			const markdown = buildDiagnosticHoverMarkdown({
				fileUriString: document.uri.toString(),
				fileRelativePath: vs.workspace.asRelativePath(document.uri),
				fileErrorCount,
				fileWarningCount,
				matchedDiagnostics: matchedDiagnostics.map(diag => ({
					severity: diag.severity,
					relatedInformation: (diag.relatedInformation ?? [])
						.filter(rel => rel.location.uri.scheme === 'file')
						.map(rel => ({
							relativePath: vs.workspace.asRelativePath(rel.location.uri),
							uriString: rel.location.uri.toString(),
							line: rel.location.range.start.line + 1,
							character: rel.location.range.start.character + 1,
							message: rel.message,
						})),
				})),
			});
			if (!markdown) return null;

			const md = new vs.MarkdownString(markdown);
			md.isTrusted = {
				enabledCommands: [
					'cwtools.diagnostics.revealLocation',
					'cwtools.diagnostics.openCurrentFileOverview',
					'cwtools.diagnostics.openInspectionOverview',
				],
			};
			return new vs.Hover(md);
		},
	};

	context.subscriptions.push(
		onDidChangeEmitter,
		vs.workspace.registerTextDocumentContentProvider(INSPECTION_OVERVIEW_SCHEME, provider),
		vs.languages.registerDocumentLinkProvider(
			[{ scheme: INSPECTION_OVERVIEW_SCHEME }, { scheme: 'cwtools' }],
			linkProvider,
		),
		vs.languages.registerHoverProvider(getLanguageClientDocumentSelector(), hoverProvider),
		vs.window.onDidChangeActiveTextEditor(editor => {
			if (editor?.document.uri.scheme === 'file') {
				lastActiveFileUri = editor.document.uri;
			}
		}),
		vs.commands.registerCommand('cwtools.diagnostics.openInspectionOverview', (rawArgs?: unknown) => openOverview(false, rawArgs)),
		vs.commands.registerCommand('cwtools.diagnostics.openCurrentFileOverview', (rawArgs?: unknown) => openOverview(true, rawArgs)),
		vs.commands.registerCommand('cwtools.diagnostics.refreshInspectionOverview', async () => {
			refreshOverviewContent(lastActiveFileUri);
		}),
		vs.commands.registerCommand('cwtools.diagnostics.toggleCurrentFileFilter', async () => {
			currentFileOnly = !currentFileOnly;
			const result = refreshOverviewContent(lastActiveFileUri);
			const editor = vs.window.visibleTextEditors.find(
				candidate => candidate.document.uri.toString() === getInspectionOverviewUri().toString(),
			);
			if (editor && result.currentFileLine !== undefined) {
				const line = Math.max(0, Math.min(editor.document.lineCount - 1, result.currentFileLine));
				const pos = new vs.Position(line, 0);
				editor.selection = new vs.Selection(pos, pos);
				editor.revealRange(new vs.Range(pos, pos), vs.TextEditorRevealType.AtTop);
			}
		}),
		vs.commands.registerCommand('cwtools.diagnostics.jumpToCurrentFile', async () => {
			const activeEditor = vs.window.activeTextEditor;
			if (activeEditor?.document.uri.scheme === INSPECTION_OVERVIEW_SCHEME) {
				if (!lastActiveFileUri) {
					void vs.window.showInformationMessage(
						localize('No active source file recorded yet.', '尚未记录到当前编辑的源文件。'),
					);
					return;
				}
				const fileDiagnostics = vs.languages.getDiagnostics(lastActiveFileUri);
				const first = [...fileDiagnostics].sort((a, b) =>
					SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity)
					|| a.range.start.line - b.range.start.line
					|| a.range.start.character - b.range.start.character,
				)[0];
				const line = first ? first.range.start.line + 1 : 1;
				const character = first ? first.range.start.character + 1 : 1;
				await revealFileLocation(lastActiveFileUri, line, character);
				return;
			}
			await openOverview();
		}),
		vs.commands.registerCommand('cwtools.diagnostics.revealLocation', async (rawArgs: unknown) => {
			const parsed = parseRevealLocationArgs(rawArgs);
			if (!parsed) {
				void vs.window.showWarningMessage(
					localize('Invalid diagnostic target location.', '无效的诊断目标位置。'),
				);
				return;
			}
			const targetUri = resolveRevealTarget(parsed);
			if (!targetUri) {
				void vs.window.showWarningMessage(
					localize('Cannot open diagnostic targets outside the workspace.', '无法打开工作区之外的诊断目标文件。'),
				);
				return;
			}
			await revealFileLocation(targetUri, parsed.line, parsed.character);
		}),
	);
}
