import { expect } from 'chai';
import * as fs from 'fs';
import * as path from 'path';
import {
    claimedTextureKeys,
    mergeTextureBasenames,
    recordTextureBasename,
    type TextureBasenameBinding,
} from '../../extension/entityTextureIndex';

describe('entity preview cross-folder texture aliases', () => {
    it('records one deterministic basename candidate per search root', () => {
        const mod = new Map<string, TextureBasenameBinding>();
        recordTextureBasename(mod, 'Bao_bian_zhong1_Base_color.dds', 'webview:///mod/Compellor/bao_bian_qian/bao_bian_zhong1_Base_color.dds');
        recordTextureBasename(mod, 'bao_bian_zhong1_Base_color.dds', 'webview:///mod/Compellor/bao_bian_zhong/bao_bian_zhong1_Base_color.dds');

        expect(mod.size).to.equal(1);
        expect(mod.get('bao_bian_zhong1_base_color.dds')).to.deep.equal({
            name: 'bao_bian_zhong1_Base_color.dds',
            uri: 'webview:///mod/Compellor/bao_bian_zhong/bao_bian_zhong1_Base_color.dds',
        });
    });

    it('keeps local aliases and higher-priority roots while adding cross-folder and vanilla fallbacks', () => {
        const textureMap: Record<string, string> = {
            'blue.dds': 'webview:///mod/Impellor/sourceimages/blue.dds',
            'gfx/models/ships/Impellor/sourceimages/blue.dds': 'webview:///mod/Impellor/sourceimages/blue.dds',
        };
        const claimed = claimedTextureKeys(textureMap);

        const mod = new Map<string, TextureBasenameBinding>();
        recordTextureBasename(mod, 'blue.dds', 'webview:///other/blue.dds');
        recordTextureBasename(mod, 'shang_ke1_Base_color.dds', 'webview:///mod/Compellor/sourceimages/shang_ke/shang_ke1_Base_color.dds');
        mergeTextureBasenames(textureMap, mod, claimed);

        expect(textureMap['blue.dds']).to.equal('webview:///mod/Impellor/sourceimages/blue.dds');
        expect(textureMap['shang_ke1_Base_color.dds']).to.equal('webview:///mod/Compellor/sourceimages/shang_ke/shang_ke1_Base_color.dds');
        expect(claimed.has('shang_ke1_base_color.dds')).to.equal(true);

        const vanilla = new Map<string, TextureBasenameBinding>();
        recordTextureBasename(vanilla, 'SHANG_KE1_BASE_COLOR.DDS', 'webview:///vanilla/shang_ke1_Base_color.dds');
        recordTextureBasename(vanilla, 'vanilla_only.dds', 'webview:///vanilla/vanilla_only.dds');
        recordTextureBasename(vanilla, 'BLUE.DDS', 'webview:///vanilla/blue.dds');
        mergeTextureBasenames(textureMap, vanilla, claimed);

        expect(textureMap['shang_ke1_Base_color.dds']).to.equal('webview:///mod/Compellor/sourceimages/shang_ke/shang_ke1_Base_color.dds');
        expect(textureMap['SHANG_KE1_BASE_COLOR.DDS']).to.equal(undefined);
        expect(textureMap['blue.dds']).to.equal('webview:///mod/Impellor/sourceimages/blue.dds');
        expect(textureMap['BLUE.DDS']).to.equal(undefined);
        expect(textureMap['vanilla_only.dds']).to.equal('webview:///vanilla/vanilla_only.dds');
    });

    it('wires basename candidates through the entity preview host scan', () => {
        const root = path.resolve(__dirname, '../../..');
        const host = fs.readFileSync(path.join(root, 'client/extension/entityPanel.ts'), 'utf8');
        const build = host.slice(host.indexOf('private async _buildTextureMap'), host.indexOf('private async _scanTextures'));
        const scan = host.slice(host.indexOf('private async _scanTextures'), host.indexOf('private async _buildEntityGraph'));

        expect(host).to.include("from './entityTextureIndex'");
        expect(build).to.include('const claimed = claimedTextureKeys(textureMap)');
        expect(build).to.include('mergeTextureBasenames(textureMap, basenames, claimed)');
        expect(scan).to.include('recordTextureBasename(basenames, entry.name, uri)');
    });
});
