import { expect } from 'chai';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
    auditOptionalFields,
    documentedOptionalFields,
    isRequiredCardinality,
    parseAliasVariants,
    scanBraceLine,
    stripLineComment,
} from './optional-fields';

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const STELLARIS_CONFIG = path.join(REPO_ROOT, 'submodules', 'cwtools-stellaris-config', 'config');

describe('Stellaris rules optional-field contract', () => {
    it('treats default and explicit minimum 1 as required', () => {
        expect(isRequiredCardinality(undefined)).to.equal(true);
        expect(isRequiredCardinality('1..1')).to.equal(true);
        expect(isRequiredCardinality('1..inf')).to.equal(true);
        expect(isRequiredCardinality('~1..1')).to.equal(true);
        expect(isRequiredCardinality('2..5')).to.equal(true);
        expect(isRequiredCardinality('0..1')).to.equal(false);
        expect(isRequiredCardinality('0..inf')).to.equal(false);
    });

    it('reads inline optional markers from a documentation usage block', () => {
        const body = [
            'num_pops_assigned_to_job = {',
            '\tpop_group = <target> (if not specified, check total number)',
            '\tvalue < 300',
            '}',
        ].join('\n');
        const fields = documentedOptionalFields(body);
        expect(Array.from(fields.keys())).to.deep.equal(['pop_group']);
        expect(fields.get('pop_group')).to.contain('if not specified');
    });

    it('keeps the optional marker attached to the field, not to a scope reference', () => {
        // The parenthesised marker lives inside <...>, so 'target' is not a field.
        const fields = documentedOptionalFields('has_opinion_modifier = { who = <target (optional)> modifier = x is_reverse = no }');
        expect(Array.from(fields.keys())).to.deep.equal(['who']);
    });

    it('does not treat a documented default as an optional sibling', () => {
        const fields = documentedOptionalFields('num_buildings = { type = <key/any> value > 2 disabled = <any(default)/yes(only)> }');
        expect(Array.from(fields.keys())).to.deep.equal(['disabled']);
    });

    it('ignores required fields', () => {
        const fields = documentedOptionalFields('job = { value = int_value_field }');
        expect(fields.size).to.equal(0);
    });

    it('keeps each alias variant separate so optionality is checked per variant', () => {
        const variants = parseAliasVariants([
            'alias[trigger:sample] = {',
            '\t## cardinality = 0..1',
            '\tfield_a = int',
            '\tfield_b = int',
            '}',
            'alias[trigger:sample] = {',
            '\tfield_b = int',
            '}',
        ], 'trigger');
        expect(variants).to.have.length(2);
        expect(variants[0]!.fields.get('field_a')!.cardinality).to.equal('0..1');
        expect(variants[0]!.fields.get('field_b')!.cardinality).to.equal(undefined);
    });

    it('finds documented-optional fields the rules still require', () => {
        const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'optional-fields-'));
        try {
            fs.mkdirSync(path.join(tmp, 'logs'), { recursive: true });
            fs.writeFileSync(path.join(tmp, 'logs', 'trigger_docs.log'), [
                'sample_trigger - Checks something',
                'sample_trigger = {',
                '\tscoped = <target> (if not specified, check total number)',
                '\tvalue > 0',
                '}',
                'Supported Scopes: country',
                '',
            ].join('\n'), 'utf8');
            fs.writeFileSync(path.join(tmp, 'triggers.cwt'), [
                'alias[trigger:sample_trigger] = {',
                '\tscoped = scope_group[target_country]',
                '\tvalue = int_value_field',
                '}',
                '',
            ].join('\n'), 'utf8');

            const audit = auditOptionalFields(tmp);
            expect(audit.findings).to.have.length(1);
            expect(audit.findings[0]!.rule).to.equal('sample_trigger');
            expect(audit.findings[0]!.field).to.equal('scoped');
            expect(audit.findings[0]!.declaredCardinality).to.equal('<default 1..1>');
            expect(audit.findings[0]!.line).to.equal(2);

            fs.writeFileSync(path.join(tmp, 'triggers.cwt'), [
                'alias[trigger:sample_trigger] = {',
                '\t## cardinality = 0..1',
                '\tscoped = scope_group[target_country]',
                '\tvalue = int_value_field',
                '}',
                '',
            ].join('\n'), 'utf8');
            expect(auditOptionalFields(tmp).findings).to.have.length(0);
        } finally {
            fs.rmSync(tmp, { recursive: true, force: true });
        }
    });

    it('keeps the maintained Stellaris rules free of documented-optional drift', () => {
        // Regression for the reported false positive: the documentation marks
        // pop_group optional ("if not specified, check total number"), so
        // requiring it reported CW242 for num_pops_assigned_to_job = { value > 0 }.
        const audit = auditOptionalFields(STELLARIS_CONFIG);
        const report = audit.findings
            .map(finding => finding.kind + ':' + finding.rule + '.' + finding.field + ' (' + finding.declaredCardinality + ')')
            .join(', ');
        expect(report, 'add "## cardinality = 0..1" above the listed field').to.equal('');
    });

    it('keeps pop_group optional on num_pops_assigned_to_job', () => {
        const rules = fs.readFileSync(path.join(STELLARIS_CONFIG, 'triggers.cwt'), 'utf8');
        const block = /alias\[trigger:num_pops_assigned_to_job\] = \{([\s\S]*?)\n}/.exec(rules);
        expect(block, 'num_pops_assigned_to_job rule should exist').to.not.equal(null);
        expect(block![1]).to.contain('## cardinality = 0..1\n\tpop_group');
        expect(block![1]).to.contain('value = int_value_field');
    });

    it('[commit 364646df] stripLineComment is idempotent, prefix-preserving, and ignores # inside quoted/escaped strings', () => {
        let state = 0x364646df >>> 0;
        const next = (): number => {
            state = (state + 0x6d2b79f5) >>> 0;
            let t = Math.imul(state ^ (state >>> 15), 1 | state);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
        const int = (min: number, max: number): number => min + Math.floor(next() * (max - min + 1));
        const str = (alphabet: string, minLen: number, maxLen: number): string => {
            const len = int(minLen, maxLen);
            let out = '';
            for (let i = 0; i < len; i++) out += alphabet[int(0, alphabet.length - 1)]!;
            return out;
        };
        const alpha = 'abc012 _=#:;"\'\\{}';
        const plainAlpha = 'abc012 _=:;{}()';

        for (let i = 0; i < 500; i++) {
            const line = str(alpha, 0, 48);
            const once = stripLineComment(line);
            const twice = stripLineComment(once);
            expect(twice).to.equal(once);
            expect(line.startsWith(once)).to.equal(true);
            expect(once.length).to.be.at.most(line.length);

            const noQuote = str(plainAlpha + '#', 0, 40);
            expect(stripLineComment(noQuote)).to.equal(noQuote.split('#')[0]);

            const q = next() < 0.5 ? '"' : "'";
            const left = str(plainAlpha, 0, 10);
            const right = str(plainAlpha, 0, 10);
            const quoted = `${q}${left}\\${q}#${right}${q}`;
            const trailing = str(plainAlpha, 0, 12);
            expect(stripLineComment(`${quoted} # ${trailing}`)).to.equal(`${quoted} `);
            expect(stripLineComment(quoted)).to.equal(quoted);
        }
    });

    it('[INV-14c] scanBraceLine ignores braces inside quotes/comments and tracks multi-line quote parity', () => {
        let state = 0x14c014c0 >>> 0;
        const next = (): number => {
            state = (state + 0x6d2b79f5) >>> 0;
            let t = Math.imul(state ^ (state >>> 15), 1 | state);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
        const int = (min: number, max: number): number => min + Math.floor(next() * (max - min + 1));
        const body = 'abc012 _={}:;\\';
        const rand = (alpha: string, maxLen: number) =>
            Array.from({ length: int(0, maxLen) }, () => alpha[int(0, alpha.length - 1)]!).join('');

        for (let i = 0; i < 300; i++) {
            const inner = rand(body, 14).replace(/\\/g, '\\\\');
            const trailingComment = `# ${rand('{}abc', 10)}`;
            const r1 = scanBraceLine(`k = "${inner}" ${trailingComment}`, false);
            expect(r1.delta).to.equal(0);
            expect(r1.inQuote).to.equal(false);

            // Multi-line quote spanning two lines: braces inside both halves are ignored
            const partA = rand(body, 8).replace(/\\/g, '\\\\');
            const partB = rand(body, 8).replace(/\\/g, '\\\\');
            const openCount = int(0, 3);
            const closeCount = int(0, 3);
            const step1 = scanBraceLine(`${'{'.repeat(openCount)} "${partA}`, false);
            expect(step1.inQuote).to.equal(true);
            expect(step1.delta).to.equal(openCount);
            const step2 = scanBraceLine(`${partB}" ${'}'.repeat(closeCount)} # {{{`, step1.inQuote);
            expect(step2.inQuote).to.equal(false);
            expect(step2.delta).to.equal(-closeCount);
        }
    });

    it('[commit 364646df] scanBraceLine conserves zero net delta over balanced fragments', () => {
        let state = 0x646df001 >>> 0;
        const next = (): number => {
            state = (state + 0x6d2b79f5) >>> 0;
            let t = Math.imul(state ^ (state >>> 15), 1 | state);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
        const genBalanced = (depth: number): string => {
            if (depth >= 4 || next() < 0.35) return 'key = "val { } #"';
            const n = 1 + Math.floor(next() * 3);
            const kids = Array.from({ length: n }, () => genBalanced(depth + 1)).join(' ');
            return `{ ${kids} }`;
        };
        for (let i = 0; i < 200; i++) {
            const line = `${genBalanced(0)} # unclosed {{{`;
            const res = scanBraceLine(line, false);
            expect(res.delta).to.equal(0);
            expect(res.inQuote).to.equal(false);
        }
    });
});
