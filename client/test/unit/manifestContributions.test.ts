import { expect } from 'chai';
import * as fs from 'fs';
import * as path from 'path';

interface MenuItem { command?: string; alt?: string; submenu?: string }

describe('release manifest contributions', () => {
    it('only references declared commands and submenus from menus', () => {
        const manifestPath = path.resolve(__dirname, '../../../release/package.json');
        const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
            contributes?: {
                commands?: Array<{ command?: string }>;
                submenus?: Array<{ id?: string }>;
                menus?: Record<string, MenuItem[]>;
            };
        };
        const commands = new Set((manifest.contributes?.commands ?? []).map(item => item.command));
        const submenus = new Set((manifest.contributes?.submenus ?? []).map(item => item.id));
        const dangling: string[] = [];
        for (const [menu, items] of Object.entries(manifest.contributes?.menus ?? {})) {
            for (const item of items) {
                for (const ref of [item.command, item.alt]) {
                    if (ref !== undefined && !commands.has(ref)) dangling.push(`${menu}: ${ref}`);
                }
                if (item.submenu !== undefined && !submenus.has(item.submenu)) dangling.push(`${menu}: submenu ${item.submenu}`);
            }
        }
        expect(dangling).to.deep.equal([]);
    });

    it('exposes the full-file inline_script preview from the editor title and localizes its title', () => {
        const root = path.resolve(__dirname, '../../..');
        const manifest = JSON.parse(fs.readFileSync(path.join(root, 'release/package.json'), 'utf8')) as {
            contributes?: {
                commands?: Array<{ command?: string; title?: string }>;
                menus?: Record<string, Array<{ command?: string; when?: string }>>;
            };
        };
        const commandId = 'cwtools.inlineScript.previewExpandedFile';
        const command = manifest.contributes?.commands?.find(item => item.command === commandId);
        expect(command?.title).to.equal('%commands.stellarisLanguageServices.inlineScript.previewExpandedFile.title%');
        const editorTitle = manifest.contributes?.menus?.['editor/title'] ?? [];
        expect(editorTitle.some(item => item.command === commandId
            && (item.when ?? '').includes('resourceExtname == .txt')
            && (item.when ?? '').includes('editorLangId == stellaris'))).to.equal(true);
        for (const locale of ['package.nls.json', 'package.nls.zh.json', 'package.nls.zh-cn.json']) {
            const nls = JSON.parse(fs.readFileSync(path.join(root, 'release', locale), 'utf8')) as Record<string, string>;
            expect(nls['commands.stellarisLanguageServices.inlineScript.previewExpandedFile.title']?.trim()).not.to.equal('');
        }
    });

    it('runs in the workspace extension host for Remote-SSH', () => {
        const manifestPath = path.resolve(__dirname, '../../../release/package.json');
        const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
            extensionKind?: string[];
        };
        expect(manifest.extensionKind).to.deep.equal(['workspace']);
    });
});
