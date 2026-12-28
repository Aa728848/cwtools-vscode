import { expect } from 'chai';
import * as fs from 'fs';
import * as path from 'path';
import * as THREE from 'three';
import { classifyShader } from '../../webview/entityModelRuntime';
import { installExtraDimensionalMaterial } from '../../webview/pdxShaderInjections/extraDimensional';

describe('PdxMeshExtraDimensionalShip material', () => {
    const root = path.resolve(__dirname, '../../..');
    const host = fs.readFileSync(path.join(root, 'client/extension/entityPanel.ts'), 'utf8');
    const webview = fs.readFileSync(path.join(root, 'client/webview/entityModelRuntime.ts'), 'utf8');

    it('routes the classic family before the PBR fallback', () => {
        expect(classifyShader('PdxMeshExtraDimensionalShip')).to.equal('extraDimensional');
        expect(classifyShader('PdxMeshExtraDimensionalShipUpdated')).to.equal('extraDimensionalUpdated');
        expect(classifyShader('PdxMeshBlackHoleBillboard')).to.equal('blackHoleBillboard');
        expect(classifyShader('PdxMeshBlackHole')).to.equal('blackHole');
        expect(classifyShader('PdxMeshAstralRift')).to.equal('astralRift');
        expect(classifyShader('PdxMeshReanimatedLeviathan')).to.equal('reanimatedLeviathan');
        expect(classifyShader('PdxMeshPlanetRings')).to.equal('planetRings');
    });

    it('installs the procedural uniforms on a basic material', () => {
        const material = new THREE.MeshBasicMaterial();
        const uniforms = installExtraDimensionalMaterial(material);
        expect(uniforms.uvAnimationDir.value.x).to.equal(0);
        expect(uniforms.bloomFactor.value).to.equal(1);
        expect(typeof material.onBeforeCompile).to.equal('function');
    });

    it('feeds game_data to the payload and the material', () => {
        expect(host).to.include('gameData: gameDataJson(entity.gameData)');
        expect(host).to.include('gameData: gameDataJson(childEntity.gameData)');
        expect(webview).to.include('upgradeExtraDimensionalMaterial');
        expect(webview).to.include('upgradeExtraDimensionalUpdatedMaterial');
        expect(webview).to.include('upgradeBlackHoleMaterial');
        expect(webview).to.include('upgradeAstralRiftMaterial');
        expect(webview).to.include('upgradeReanimatedLeviathanMaterial');
        expect(webview).to.include('upgradePlanetRingsMaterial');
        expect(webview).to.include('uniforms.uvAnimationDir.value.set');
        expect(webview).to.include('uniforms.bloomFactor.value = Math.min(textures.bloomFactor, 5.0)');
    });

    it('separates additive vs alphaBlend shaders and guards WebGL2/fragment-hook regressions', () => {
        expect(classifyShader('PdxMeshAlphaAdditive')).to.equal('additive');
        expect(classifyShader('PdxMeshHologramWPO')).to.equal('additive');
        expect(classifyShader('PdxMeshAlphaBlend')).to.equal('alphaBlend');
        expect(classifyShader('PdxMeshSimple')).to.equal('alphaBlend');
        expect(webview).to.include('upgradeAdditiveOrAlphaMaterial');

        const updatedSrc = fs.readFileSync(path.join(root, 'client/webview/pdxShaderInjections/extraDimensionalUpdated.ts'), 'utf8');
        expect(updatedSrc).not.to.include('textureCubeLodEXT(');

        const reanimSrc = fs.readFileSync(path.join(root, 'client/webview/pdxShaderInjections/reanimatedLeviathan.ts'), 'utf8');
        expect(reanimSrc).to.include("'#include <color_fragment>'");
        expect(reanimSrc).not.to.include("'#include <opaque_fragment>'");
    });
});
