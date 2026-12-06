import { expect } from 'chai';
import * as path from 'path';
import * as THREE from 'three';
import { isPathInsideOrEqual, foldPathCase } from '../../extension/pathScope';
import {
    pdxScriptEuler,
    getLocatorRotationDegrees,
    setLocatorRotationDegrees,
    toPdxScriptRotation,
} from '../../webview/pdxLocatorRotation';
import {
    diagnosticCodeString,
    isUnverifiableRuleTypeDiagnostic,
} from '../../extension/diagnosticI18n';
import { escapeHtml, getNonce } from '../../extension/webviewHtml';

/** Deterministic PRNG (Mulberry32) so property tests never flake across runs. */
function makeRng(seed: number) {
    let state = seed >>> 0;
    const next = (): number => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const int = (min: number, max: number): number =>
        min + Math.floor(next() * (max - min + 1));
    const float = (min: number, max: number): number =>
        min + next() * (max - min);
    const pick = <T>(items: readonly T[]): T => items[int(0, items.length - 1)]!;
    const str = (alphabet: string, minLen: number, maxLen: number): string => {
        const len = int(minLen, maxLen);
        let out = '';
        for (let i = 0; i < len; i++) out += alphabet[int(0, alphabet.length - 1)]!;
        return out;
    };
    return { next, int, float, pick, str };
}

const SEG_ALPHA = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-';

describe('Bug-derived property tests & invariant guards (TS)', () => {
    it('[INV-01] isPathInsideOrEqual accepts legitimate dot-dot prefixed filenames (..foo) and rejects empty inputs or sibling prefixes', () => {
        const rng = makeRng(0x1a2b3c4d);
        const baseRoot = path.resolve(process.cwd(), '__pbt_root__');

        expect(isPathInsideOrEqual('', baseRoot)).to.equal(false);
        expect(isPathInsideOrEqual(baseRoot, '')).to.equal(false);
        expect(isPathInsideOrEqual('', '')).to.equal(false);

        for (let i = 0; i < 300; i++) {
            const rootName = rng.str(SEG_ALPHA, 2, 10);
            const root = path.join(baseRoot, rootName);
            // Reflexivity
            expect(isPathInsideOrEqual(root, root)).to.equal(true);
            // Legitimate child starting with ".." (e.g. "..foo")
            const dotDotFile = '..' + rng.str(SEG_ALPHA, 1, 8);
            expect(isPathInsideOrEqual(path.join(root, dotDotFile), root)).to.equal(true);
            // Nested child
            const depth = rng.int(1, 4);
            const parts: string[] = [];
            for (let d = 0; d < depth; d++) parts.push(rng.str(SEG_ALPHA, 1, 8));
            const child = path.join(root, ...parts);
            expect(isPathInsideOrEqual(child, root)).to.equal(true);
            // Sibling prefix confusion (/repo vs /repoSuffix)
            const suffix = rng.str(SEG_ALPHA, 1, 6);
            expect(isPathInsideOrEqual(root + suffix, root)).to.equal(false);
            // Parent escape via ..
            const escape = path.join(root, '..', rng.str(SEG_ALPHA, 1, 8));
            if (foldPathCase(path.resolve(escape)) !== foldPathCase(path.resolve(root))) {
                expect(isPathInsideOrEqual(escape, root)).to.equal(false);
            }
        }
    });

    it('[commit 74292575] pdxLocatorRotation preserves Euler sign, satisfies matrix round-trip, and toPdxScriptRotation is an involution', () => {
        const rng = makeRng(0x74292575);
        // Specific regression anchor: rotation = { 0 -90 0 } pitches -Z forward downward (-Y)
        const pitchDown = new THREE.Vector3(0, 0, -1).applyEuler(pdxScriptEuler(0, -90, 0));
        expect(pitchDown.y).to.be.lessThan(-0.999);

        const obj = new THREE.Object3D();
        const m1 = new THREE.Matrix4();
        const m2 = new THREE.Matrix4();

        for (let i = 0; i < 400; i++) {
            const rx = rng.float(-88, 88);
            const ry = rng.float(-179, 179);
            const rz = rng.float(-179, 179);
            const euler = pdxScriptEuler(ry, rx, rz);
            expect(euler.order).to.equal('YXZ');
            expect(euler.x).to.be.closeTo((rx * Math.PI) / 180, 1e-12);
            expect(euler.y).to.be.closeTo((ry * Math.PI) / 180, 1e-12);
            expect(euler.z).to.be.closeTo((rz * Math.PI) / 180, 1e-12);

            const logical: [number, number, number] = [rx, ry, rz];
            setLocatorRotationDegrees(obj, logical);
            m1.makeRotationFromQuaternion(obj.quaternion);

            const back = getLocatorRotationDegrees(obj);
            const obj2 = new THREE.Object3D();
            setLocatorRotationDegrees(obj2, back);
            m2.makeRotationFromQuaternion(obj2.quaternion);

            let frobSq = 0;
            for (let k = 0; k < 16; k++) {
                const d = m1.elements[k]! - m2.elements[k]!;
                frobSq += d * d;
            }
            expect(Math.sqrt(frobSq)).to.be.lessThan(1e-6);

            // Involution: f(f(v)) === v
            const once = toPdxScriptRotation(logical);
            const twice = toPdxScriptRotation(once);
            expect(twice).to.deep.equal(logical);
        }
    });

    it('[commit a6c8d4a4] isUnverifiableRuleTypeDiagnostic matches iff code starts with CW999 (case-insensitive) and trimmed message starts with Unknown type referenced', () => {
        const rng = makeRng(0xa6c8d4a4);
        const variants = ['CW999', 'cw999', 'Cw999a', 'CW999_TYPE', 'CW240', 'CW262', 'cw99', ''];
        for (let i = 0; i < 300; i++) {
            const rawCode = rng.pick(variants);
            const wrappedCode = rng.pick([rawCode, { value: rawCode }, undefined, 999] as const);
            const ws = ' '.repeat(rng.int(0, 4));
            const isMatchMsg = rng.next() < 0.5;
            const tail = rng.str(SEG_ALPHA + ' ', 0, 16);
            const message = isMatchMsg ? `${ws}Unknown type referenced ${tail}` : `${ws}Other error ${tail}`;

            const codeStr = diagnosticCodeString(wrappedCode)?.toUpperCase();
            const expected = Boolean(
                codeStr
                && codeStr.startsWith('CW999')
                && message.trimStart().startsWith('Unknown type referenced '),
            );
            expect(isUnverifiableRuleTypeDiagnostic({ code: wrappedCode as never, message })).to.equal(expected);
        }
    });

    it('[dedup/security] webviewHtml.getNonce emits unique 32-hex nonces and escapeHtml neutralizes HTML metacharacters', () => {
        const seen = new Set<string>();
        for (let i = 0; i < 200; i++) {
            const n = getNonce();
            expect(n).to.match(/^[0-9a-f]{32}$/);
            expect(seen.has(n)).to.equal(false);
            seen.add(n);
        }
        const rng = makeRng(0x5ec001);
        const alpha = 'abc012<>&"\' /=';
        for (let i = 0; i < 300; i++) {
            const raw = rng.str(alpha, 0, 40);
            const escaped = escapeHtml(raw);
            expect(escaped).to.not.match(/[<>"]/);
            expect(escaped).to.not.include("'");
            const decoded = escaped
                .replace(/&#39;/g, "'")
                .replace(/&quot;/g, '"')
                .replace(/&gt;/g, '>')
                .replace(/&lt;/g, '<')
                .replace(/&amp;/g, '&');
            expect(decoded).to.equal(raw);
        }
    });
});
