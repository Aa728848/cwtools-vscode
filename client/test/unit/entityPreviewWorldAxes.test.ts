import { expect } from 'chai';
import * as fs from 'fs';
import * as path from 'path';

describe('entity preview world axes', () => {
    const root = path.resolve(__dirname, '../../..');
    const host = fs.readFileSync(path.join(root, 'client/extension/entityPanel.ts'), 'utf8');
    const webview = fs.readFileSync(path.join(root, 'client/webview/entityPreview.ts'), 'utf8');

    it('offers an enabled-by-default world axes toolbar toggle', () => {
        expect(host).to.include('id="chk-world-axes" checked');
        expect(host).to.include('data-i18n-title="worldAxes"');
        expect(webview).to.include("worldAxes:      { en: 'World axes',                    zh: '世界坐标轴' }");
    });

    it('couples the toggle to the persistent world axes helper only', () => {
        expect(webview).to.include('worldAxesHelper.visible = worldAxesToggle.checked;');
        expect(webview).to.include("worldAxesToggle.addEventListener('change', () => {");
        expect(webview).to.include('if (worldAxesHelper) worldAxesHelper.visible = worldAxesToggle.checked;');
    });
});
