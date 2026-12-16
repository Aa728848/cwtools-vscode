import * as vs from 'vscode';
import type { LanguageClient } from 'vscode-languageclient/node';
import { localize } from './panelI18n';

/** Read-only LSP command declared in `src/LSP/Commands.fs` and implemented in `src/Main/Program.fs`. */
export const INLINE_SCRIPT_PREVIEW_COMMAND = 'cwtools.inlineScript.previewExpandedFile';
/** Read-only language-server request; distinct from the contributed UI command so vscode-languageclient can own its registration. */
const INLINE_SCRIPT_PREVIEW_SERVER_COMMAND = 'cwtools.inlineScript.getExpandedFile';

export interface InlineScriptPreviewPayload {
	ok: boolean;
	count?: number;
	warnings?: string[];
	status?: string;
	error?: string;
}

async function previewInlineScripts(client: LanguageClient | undefined): Promise<void> {
	const editor = vs.window.activeTextEditor;
	if (!editor) {
		void vs.window.showWarningMessage(
			localize('Open a script file to preview its expanded inline scripts.', '请先打开一个脚本文件来预览内联脚本展开结果。'),
		);
		return;
	}
	if (!client) {
		void vs.window.showWarningMessage(
			localize('The CWTools language server is not running yet.', 'CWTools 语言服务尚未运行。'),
		);
		return;
	}

	let payload: InlineScriptPreviewPayload | null;
	try {
		payload = await client.sendRequest<InlineScriptPreviewPayload | null>('workspace/executeCommand', {
			command: INLINE_SCRIPT_PREVIEW_SERVER_COMMAND,
			arguments: [editor.document.uri.toString()],
		});
	} catch (error) {
		void vs.window.showWarningMessage(
			localize(
				`Inline script preview failed: ${String(error)}`,
				`内联脚本展开预览失败：${String(error)}`,
			),
		);
		return;
	}

	if (!payload) {
		void vs.window.showWarningMessage(
			localize('Inline script preview returned no result.', '内联脚本展开预览没有返回结果。'),
		);
		return;
	}
	if (!payload.ok) {
		void vs.window.showWarningMessage(payload.error ?? localize('The CWTools game model is not ready yet.', 'CWTools 游戏模型尚未加载完成。'));
		return;
	}
	const warnings = payload.warnings ?? [];
	if (warnings.length > 0) {
		void vs.window.showWarningMessage(
			localize(
				`Inline script preview opened with warnings: ${warnings.join('; ')}`,
				`内联脚本展开预览已打开，但有警告：${warnings.join('；')}`,
			),
		);
	}
}

export function registerInlineScriptPreviewCommand(
	context: vs.ExtensionContext,
	getClient: () => LanguageClient | undefined,
): void {
	context.subscriptions.push(
		vs.commands.registerCommand(INLINE_SCRIPT_PREVIEW_COMMAND, () => previewInlineScripts(getClient())),
	);
}
