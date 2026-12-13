import { expect } from 'chai';
import * as fs from 'fs';
import * as path from 'path';
import * as THREE from 'three';
import { animatedSheetFrame } from '../../webview/particleSimulation';
import { halfTexelOf, usesNoDepth } from '../../webview/particleRenderer';

describe('particle sprite rendering', () => {
    const root = path.resolve(__dirname, '../../..');
    const renderer = fs.readFileSync(path.join(root, 'client/webview/particleRenderer.ts'), 'utf8');
    const simulation = fs.readFileSync(path.join(root, 'client/webview/particleSimulation.ts'), 'utf8');

    it('treats spritesheet_animation_loop as cycles per lifetime', () => {
        expect(animatedSheetFrame(0.25, 4, 2)).to.deep.equal({ frame: 2, blend: 0 });
        const half = animatedSheetFrame(0.3, 4, 2);
        expect(half.frame).to.equal(2);
        expect(half.blend).to.be.closeTo(0.4, 1e-9);
        expect(animatedSheetFrame(0.5, 4, 0.5)).to.deep.equal({ frame: 1, blend: 0 });
    });

    it('computes HalfPixelWH from the real texture size', () => {
        const texture = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 4, 2);
        const texel = halfTexelOf(texture);
        expect(texel.x).to.be.closeTo(0.125, 1e-9);
        expect(texel.y).to.be.closeTo(0.25, 1e-9);
    });

    it('recognizes the one no-depth particle shader', () => {
        expect(usesNoDepth('ParticleAdditiveNoDepth')).to.equal(true);
        expect(usesNoDepth('ParticleAdditive')).to.equal(false);
        expect(usesNoDepth(undefined)).to.equal(false);
    });

    it('keeps the cross-fade, half-texel inset, and no-depth paths wired', () => {
        expect(renderer).to.include('instanceFrameBlend');
        expect(renderer).to.include('uniform vec2 uTexel;');
        expect(renderer).to.include('vec2 tileUv = max(vec2(0.0), tile - 2.0 * uTexel);');
        expect(renderer).to.include('vUv = origin0 + uTexel + uv * tileUv;');
        expect(renderer).to.include('vUvNext');
        expect(renderer).to.include('vFrameBlend');
        expect(renderer).to.include('pow(max(instanceColor.rgb');
        expect(renderer).to.include('depthTest: !noDepth');
        expect(simulation).to.include('frameBlends');
        expect(simulation).to.include('animatedSheetFrame');
    });
});
