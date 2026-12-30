import { expect } from 'chai';
import { buildDiagnosticHint, enrichDiagnosticsInPlace, diagnosticCodeString, filterLocalisationDiagnostics, foldLocalisationWarnings, foldRelatedCallSiteInformation, HINT_PREFIX, isLocalisationDiagnostic, isUnverifiableRuleTypeDiagnostic } from '../../extension/diagnosticI18n';
import type { EnrichableDiagnostic, FoldableDiagnostic } from '../../extension/diagnosticI18n';

describe('diagnostic i18n enrichment', () => {
    describe('diagnosticCodeString', () => {
        it('handles string, number, object-form, and missing codes', () => {
            expect(diagnosticCodeString('CW102')).to.equal('CW102');
            expect(diagnosticCodeString(42)).to.equal('42');
            expect(diagnosticCodeString({ value: 'CW102', target: 'https://example.com' })).to.equal('CW102');
            expect(diagnosticCodeString(undefined)).to.equal(undefined);
            expect(diagnosticCodeString(null)).to.equal(undefined);
        });
    });

    describe('unverifiable rule type diagnostics', () => {
        it('recognizes CW999 unknown-type diagnostics in string and object code form', () => {
            expect(isUnverifiableRuleTypeDiagnostic({
                code: 'CW999',
                message: 'Unknown type referenced agreement_term_value.discrete',
            })).to.equal(true);
            expect(isUnverifiableRuleTypeDiagnostic({
                code: { value: 'CW999' },
                message: 'Unknown type referenced agreement_term_value_discrete',
            })).to.equal(true);
        });

        it('does not classify unrelated diagnostics', () => {
            expect(isUnverifiableRuleTypeDiagnostic({ code: 'CW240', message: 'Unknown type referenced foo' })).to.equal(false);
            expect(isUnverifiableRuleTypeDiagnostic({ code: 'CW999', message: 'Something else' })).to.equal(false);
        });
    });

    describe('localisation diagnostic filtering', () => {
        it('recognizes localisation codes and their subcodes in string and object form', () => {
            expect(isLocalisationDiagnostic({ code: 'CW100' })).to.equal(true);
            expect(isLocalisationDiagnostic({ code: 'cw255_detail' })).to.equal(true);
            expect(isLocalisationDiagnostic({ code: { value: 'CW275' } })).to.equal(true);
            expect(isLocalisationDiagnostic({ code: 'CW102' })).to.equal(false);
        });

        it('removes only localisation diagnostics', () => {
            const diagnostics = [
                { code: 'CW100', message: 'missing localisation' },
                { code: 'CW102', message: 'unknown trigger' },
                { code: undefined, message: 'uncoded parser recovery' },
            ];
            expect(filterLocalisationDiagnostics(diagnostics)).to.deep.equal(diagnostics.slice(1));
        });
    });

    describe('buildDiagnosticHint (Chinese)', () => {
        const zh = (message: string, code?: string) => buildDiagnosticHint(message, code, true);

        it('translates unknown trigger/effect errors with the symbol preserved', () => {
            expect(zh('unknown trigger has_pop used.', 'CW102'))
                .to.include('has_pop').and.to.include('触发条件');
            expect(zh('unknown effect set_pop used.', 'CW103'))
                .to.include('set_pop').and.to.include('效果');
        });

        it('translates scope errors with actual and expected scopes', () => {
            const hint = zh('any_owned_pop trigger used in incorrect scope. In fleet but expected country', 'CW104');
            expect(hint).to.include('any_owned_pop');
            expect(hint).to.include('fleet');
            expect(hint).to.include('country');
        });

        it('translates missing localisation with key and language', () => {
            const hint = zh('Localisation key my_event.1.desc is not defined for English', 'CW100');
            expect(hint).to.include('my_event.1.desc');
            expect(hint).to.include('English');
        });

        it('translates rule-structure errors', () => {
            expect(zh('cost is unexpected in tech_lasers_1', 'CW262'))
                .to.include('cost').and.to.include('tech_lasers_1');
            expect(zh('Missing area, expecting at least 1', 'CW242'))
                .to.include('area');
            expect(zh('Expecting yes or no, got maybe', 'CW240'))
                .to.include('maybe');
            expect(zh('Expected value of type sprite', 'CW240'))
                .to.include('sprite');
        });

        it('translates CWT activation rejection and failure diagnostics', () => {
            expect(zh('Candidate rules rejected (CWT102); the previous rules remain active. Fix the reported errors to retry.', 'CWT900'))
                .to.include('CWT102');
            expect(zh('CWT rules activation failed (generation 42): boom; the previous rules remain active. Fix the reported rule diagnostics to retry.', 'CWT901'))
                .to.include('42').and.to.include('boom');
        });

        it('translates did-you-mean suggestion variants', () => {
            const unexpected = zh("costt is unexpected in tech_lasers_1 (did you mean 'cost'?)", 'CW262');
            expect(unexpected).to.include('costt').and.to.include('tech_lasers_1');
            expect(unexpected).to.include('是否想写 "cost"');

            const typeValue = zh("Expected value of type technology, got 'tech_laser1' (did you mean 'tech_lasers_1'?)", 'CW240');
            expect(typeValue).to.include('technology').and.to.include('tech_laser1');
            expect(typeValue).to.include('是否想写 "tech_lasers_1"');

            const gotOnly = zh("Expected value of type sprite, got 'GFX_missing'", 'CW240');
            expect(gotOnly).to.include('sprite').and.to.include('GFX_missing');
        });

        it('translates the CW274D call-site definition hint', () => {
            const hint = zh('This scripted_effect my_effect results in an error when expanded at a call site', 'CW274D');
            expect(hint).to.include('my_effect');
            expect(hint).to.include('调用点');
            expect(hint).to.include('CW274');
        });

        it('translates hot-context cost, MTTH modifier, and dynamic-name digit-suffix hints', () => {
            const hotCost = zh("'num_ships' has o(n)_galaxy engine cost and this block (job weight) is evaluated frequently; consider a cheaper alternative or moving the check to a lower-frequency context", 'CW279');
            expect(hotCost).to.include('num_ships').and.to.include('o(n)_galaxy').and.to.include('job weight');
            expect(hotCost).to.include('高频求值');
            const mtth = zh('Events whose mean_time_to_happen has modifier blocks evaluate the whole trigger before the dice roll; consider is_triggered_only plus a periodic on_action pulse instead', 'CW280');
            expect(mtth).to.include('mean_time_to_happen').and.to.include('is_triggered_only');
            const digit = zh("Dynamic name 'army1' ends with a digit; dynamic flag/event-target names are 'base + decimal ID' with no separator, so trailing digits can collide (a1@23 vs a12@3)", 'CW281');
            expect(digit).to.include('army1').and.to.include('a1@23');
            expect(digit).to.include('撞名');
        });

        it('translates engine anti-pattern diagnostics CW282 through CW290', () => {
            const cw282 = zh("Effect 'add_building' synchronously re-runs planet pop job assignments (EnsurePopJobsAreUpToDate); calling it inside a loop (every_owned_planet) causes severe lag", 'CW282');
            expect(cw282).to.include('add_building').and.to.include('every_owned_planet').and.to.include('EnsurePopJobsAreUpToDate');

            const cw283 = zh("create_country is the heaviest engine effect (synchronously contacts all countries and updates database arrays); calling it inside a loop (every_country) causes severe freezing", 'CW283');
            expect(cw283).to.include('create_country').and.to.include('every_country').and.to.include('冻结');

            const cw284 = zh("Nested iteration over owned container 'any_owned_pop_group' inside 'every_owned_pop_group' via 'owner' creates O(N^2) scaling; consider filtering or caching to an event target first", 'CW284');
            expect(cw284).to.include('any_owned_pop_group').and.to.include('every_owned_pop_group').and.to.include('O(N²)');

            const cw285 = zh("Setting factor = 0 inside a weight modifier does not early-exit; subsequent modifiers are still fully evaluated. Move hard exclusions to potential/allow/limit blocks instead", 'CW285');
            expect(cw285).to.include('factor = 0').and.to.include('potential/allow/limit');

            const cw286 = zh("Cross-scope variable read 'owner.my_var' inside a loop (while) triggers a deep copy of the event scope on each iteration. Cache the variable outside the loop first", 'CW286');
            expect(cw286).to.include('owner.my_var').and.to.include('深拷贝');

            const cw287 = zh("Duplicate chained scope transition 'prev.prev.from' (appears 3 times in the same block); consolidate into a single nested block to avoid repeated scope frame construction", 'CW287');
            expect(cw287).to.include('prev.prev.from').and.to.include('3 次');

            const cw288 = zh("Scope switch 'owner' in hot context (job weight) does not use the '?' safe-navigation operator; if the target is invalid, the engine serializes the entire scope into error logs on every tick", 'CW288');
            expect(cw288).to.include('owner').and.to.include('job weight').and.to.include('?');

            const cw289 = zh("Inline script 'events/my_script' is invoked 25 times; each call point duplicates and re-parses the AST. Consider parameterized scripted_trigger/effect or reducing unique argument expansions", 'CW289');
            expect(cw289).to.include('events/my_script').and.to.include('25 次');

            const cw290 = zh("Weapon component 'accuracy' should be between 0.0 and 1.0, got 1.5", 'CW290');
            expect(cw290).to.include('accuracy').and.to.include('1.5').and.to.include('概率');

            const cw290Size = zh("Weapon component 'size_damage_factor' should not be less than 0.0, got -0.5", 'CW290');
            expect(cw290Size).to.include('size_damage_factor').and.to.include('-0.5').and.to.include('0.0');

            const cw294Arith = zh(`Quoted inline arithmetic expression '"@[ 1 + 2 ]"' is never evaluated (Stellaris 4.6 ParseAdvancedStatementWithVariables skips quoted tokens with isQuoted=1); remove the surrounding quotes`, 'CW294');
            expect(cw294Arith).to.include('@[ 1 + 2 ]').and.to.include('不会被求值');

            const cw294VarRef = zh(`Quoted scripted variable reference '"@base_cost"' is treated as a literal string (Stellaris 4.6 ParseAdvancedStatementWithVariables skips quoted tokens with isQuoted=1); remove the surrounding quotes`, 'CW294');
            expect(cw294VarRef).to.include('@base_cost').and.to.include('字面量字符串');

            const cw294Num = zh(`Scripted variable '@bad_num' has a quoted numeric value '"123"' (Stellaris 4.6 RegisterVariableInList stores it as string token 0xf instead of number 0xc, breaking @[ ... ] arithmetic); remove the surrounding quotes`, 'CW294');
            expect(cw294Num).to.include('@bad_num').and.to.include('123').and.to.include('回退为 0');

            const cw294Pipe = zh(`Quoted parameter value '"2"' inside script_value pipe syntax is not stripped by Stellaris 4.6 ReadTriggerModifierOrScriptValue (quotes remain literally in the expanded template); remove the inner quotes`, 'CW294');
            expect(cw294Pipe).to.include('"2"').and.to.include('不会被群星 4.6 剥离');

            const cw295 = zh(`Quotes around template parameter '"$WSG_PREREQ$"' are unnecessary in this context (Stellaris 4.6 strips outer quotes from caller arguments and expands text directly; quotes can break @var/@[ ... ], numeric token 0xc checks, or multi-value arguments); keep quotes only for spaced text, empty values, or literal '@' strings`, 'CW295');
            expect(cw295).to.include('$WSG_PREREQ$').and.to.include('无需加引号');

            const cw296Depth = zh(`scripted_effect 'e1' has nesting depth 6, exceeding the Stellaris 4.6 CEffectDatabase::PostInit limit of 5 (e1 -> e2 -> e3 -> e4 -> e5 -> e6); flatten the call chain or move stateless reuse into inline_script`, 'CW296');
            expect(cw296Depth).to.include('e1').and.to.include('6').and.to.include('5 层');

            const cw296Cycle = zh(`scripted_effect 'ca' contains a recursive cycle (ca -> cb -> ca), which cannot finish CEffectDatabase::PostInit initialization; break the cycle`, 'CW296');
            expect(cw296Cycle).to.include('ca').and.to.include('循环依赖');

            const cw297 = zh(`Inline script references non-global scripted variable '@scale_time_Annihilator' defined in 'common/megastructures/exe_galatic_shipyard.txt' (Stellaris 4.6 CreateInlineScriptReader creates an isolated CReader that does not inherit parent or caller local @variables); move '@scale_time_Annihilator' to common/scripted_variables/ or pass it via an inline_script parameter`, 'CW297');
            expect(cw297).to.include('@scale_time_Annihilator').and.to.include('exe_galatic_shipyard.txt').and.to.include('common/scripted_variables/');
        });

        it('translates brace/parse recovery errors', () => {            expect(zh("Missing '}' for '{' opened at line 12 col 4", 'CW001_MISSING_CLOSE_BRACE'))
                .to.include('12');
            expect(zh("Unmatched '}' - no matching '{' found", 'CW001_UNMATCHED_CLOSE_BRACE'))
                .to.include('多余');
        });

        it('translates scripted_action scope ordering errors', () => {
            const hint = zh('In scripted_action, user_scope must be the first entry and scope must be the second entry', 'CW999');
            expect(hint).to.include('scripted_action');
            expect(hint).to.include('user_scope');
            expect(hint).to.include('scope');
            expect(hint).to.include('第一项');
            expect(hint).to.include('第二项');
        });

        it('translates encoding and duplicate-definition errors', () => {
            expect(zh('Localisation files must be UTF-8 BOM, this file is not', 'CW254'))
                .to.include('UTF-8 with BOM');
            expect(zh('Key tech_lasers_1 of type technology is defined multiple times', 'CW261'))
                .to.include('tech_lasers_1').and.to.include('technology');
        });

        it('restricts code-gated generic patterns to their codes', () => {
            // "X is not defined" is gated to CW101 to avoid matching unrelated messages.
            expect(zh('my_var is not defined', 'CW101')).to.include('my_var');
            expect(zh('my_var is not defined', 'CW999')).to.equal(undefined);
        });

        it('returns undefined for unknown message shapes', () => {
            expect(zh('Some never-seen-before validator output', 'CW999')).to.equal(undefined);
        });
    });

    describe('buildDiagnosticHint (English)', () => {
        const en = (message: string, code?: string) => buildDiagnosticHint(message, code, false);

        it('returns advice only where curated', () => {
            expect(en('unknown trigger has_pop used.', 'CW102')).to.include('spelling');
            expect(en('File gfx/foo.dds not found, this is case sensitive', 'CW113'))
                .to.include('case sensitive');
            expect(en('In scripted_action, user_scope must be the first entry and scope must be the second entry', 'CW999'))
                .to.include('Move user_scope to the first entry');
            // Pure-translation rules add nothing in English.
            expect(en('Expecting yes or no, got maybe', 'CW240')).to.equal(undefined);
        });
    });

    describe('enrichDiagnosticsInPlace', () => {
        it('replaces the message with Chinese and normalizes source (zh)', () => {
            const diag: EnrichableDiagnostic = {
                message: 'unknown trigger has_pop used.',
                code: 'CW102',
                source: 'CW102',
            };
            enrichDiagnosticsInPlace([diag], true);
            expect(diag.source).to.equal('CWTools');
            expect(diag.message).to.include('触发条件').and.to.include('has_pop');
            expect(diag.message).to.not.include('unknown trigger');
        });

        it('keeps the original message and appends advice (en)', () => {
            const diag: EnrichableDiagnostic = {
                message: 'unknown trigger has_pop used.',
                code: 'CW102',
                source: 'CW102',
            };
            enrichDiagnosticsInPlace([diag], false);
            expect(diag.message.startsWith('unknown trigger has_pop used.')).to.equal(true);
            expect(diag.message).to.include(HINT_PREFIX);
        });

        it('is idempotent', () => {
            const zhDiag: EnrichableDiagnostic = {
                message: 'unknown trigger has_pop used.',
                code: 'CW102',
                source: 'CW102',
            };
            enrichDiagnosticsInPlace([zhDiag], true);
            const zhOnce = zhDiag.message;
            enrichDiagnosticsInPlace([zhDiag], true);
            expect(zhDiag.message).to.equal(zhOnce);

            const enDiag: EnrichableDiagnostic = {
                message: 'unknown trigger has_pop used.',
                code: 'CW102',
                source: 'CW102',
            };
            enrichDiagnosticsInPlace([enDiag], false);
            const enOnce = enDiag.message;
            enrichDiagnosticsInPlace([enDiag], false);
            expect(enDiag.message).to.equal(enOnce);
        });

        it('handles object-form codes and leaves non-CW sources alone', () => {
            const diag: EnrichableDiagnostic = {
                message: 'unknown effect set_pop used.',
                code: { value: 'CW103' },
                source: 'SomeOtherLinter',
            };
            enrichDiagnosticsInPlace([diag], true);
            expect(diag.source).to.equal('SomeOtherLinter');
            expect(diag.message).to.include('效果').and.to.include('set_pop');
        });

        it('leaves unmatched messages untouched apart from source', () => {
            const diag: EnrichableDiagnostic = {
                message: 'Some never-seen-before validator output',
                code: 'CW999',
                source: 'CW999',
            };
            enrichDiagnosticsInPlace([diag], true);
            expect(diag.message).to.equal('Some never-seen-before validator output');
            expect(diag.source).to.equal('CWTools');
        });
    });

    describe('foldLocalisationWarnings', () => {
        interface TestDiagnostic extends FoldableDiagnostic {
            data?: string;
        }
        const WARNING = 1;
        const ERROR = 0;
        const uri = { fsPath: '/mod/events/test.txt' };
        const rangeAt = (line: number) => ({
            start: { line, character: 4 },
            end: { line, character: 10 },
        });
        const warning = (code: string, line: number, message: string, data?: string): TestDiagnostic => ({
            message,
            code,
            severity: WARNING,
            range: rangeAt(line),
            data,
        });
        const at = <T>(list: readonly T[], index: number): T => {
            const value = list[index];
            if (value === undefined) throw new Error(`expected index ${index} to exist`);
            return value;
        };

        it('folds same-code localisation warnings into one entry with related locations', () => {
            const diags = [
                warning('CW255', 2, 'Localisation key a is not defined for English'),
                warning('CW255', 5, 'Localisation key b is not defined for English'),
                warning('CW255', 9, 'Localisation key c is not defined for English'),
            ];
            const result = foldLocalisationWarnings(diags, uri, false);
            expect(result).to.have.lengthOf(1);
            const merged = at(result, 0);
            expect(merged.code).to.equal('CW255');
            expect(merged.message).to.include('3').and.to.include('CW255');
            expect(merged.range).to.equal(at(diags, 0).range);
            const related = merged.relatedInformation ?? [];
            expect(related).to.have.lengthOf(3);
            expect(at(related, 1).message).to.equal(at(diags, 1).message);
            expect(at(related, 1).location.range).to.equal(at(diags, 1).range);
            expect(at(related, 1).location.uri).to.equal(uri);
        });

        it('folds per code and keeps original ordering of first occurrences', () => {
            const diags = [
                warning('CW255', 2, 'a'),
                warning('CW102', 3, 'unknown trigger has_pop used.'),
                warning('CW258', 4, 'b'),
                warning('CW255', 5, 'c'),
                warning('CW258', 6, 'd'),
            ];
            const result = foldLocalisationWarnings(diags, uri, false);
            expect(result).to.have.lengthOf(3);
            expect(at(result, 0).code).to.equal('CW255');
            expect(at(result, 0).relatedInformation ?? []).to.have.lengthOf(2);
            expect(at(result, 1)).to.equal(at(diags, 1));
            expect(at(result, 2).code).to.equal('CW258');
            expect(at(result, 2).relatedInformation ?? []).to.have.lengthOf(2);
        });

        it('never folds errors, even localisation-coded ones', () => {
            const diags: TestDiagnostic[] = [
                { message: 'e1', code: 'CW100', severity: ERROR, range: rangeAt(1) },
                { message: 'e2', code: 'CW100', severity: ERROR, range: rangeAt(2) },
            ];
            const result = foldLocalisationWarnings(diags, uri, false);
            expect(result).to.have.lengthOf(2);
            expect(at(result, 0)).to.equal(at(diags, 0));
            expect(at(result, 1)).to.equal(at(diags, 1));
        });

        it('leaves single occurrences and non-localisation codes untouched', () => {
            const diags = [
                warning('CW255', 2, 'only one'),
                warning('CW102', 3, 'unknown trigger has_pop used.'),
                warning('CW102', 4, 'unknown effect set_pop used.'),
            ];
            const result = foldLocalisationWarnings(diags, uri, false);
            expect(result).to.deep.equal(diags);
        });

        it('keeps the first occurrence payload so quick fixes still target it', () => {
            const diags = [
                warning('CW266', 2, 'first', 'payload-1'),
                warning('CW266', 5, 'second', 'payload-2'),
            ];
            const result = foldLocalisationWarnings(diags, uri, true);
            expect(result).to.have.lengthOf(1);
            expect(at(result, 0).data).to.equal('payload-1');
            expect(at(result, 0).message).to.include('2').and.to.include('本地化');
        });
    });

    describe('foldRelatedCallSiteInformation', () => {
        interface TestDiagnostic extends FoldableDiagnostic {
            data?: string;
        }
        const INFORMATION = 2;
        const WARNING = 1;
        const uri = { fsPath: '/mod/common/scripted_effects/test.txt' };
        const rangeAt = (line: number) => ({
            start: { line, character: 4 },
            end: { line, character: 10 },
        });
        const relatedAt = (line: number, message = 'Call site of test_effect') => ({
            location: { uri, range: rangeAt(line) },
            message,
        });
        const information = (
            line: number,
            callLine: number,
            message = "scripted effect 'test_effect' results in an error when expanded at a call site",
            data?: string,
        ): TestDiagnostic => ({
            message,
            code: 'CW274D',
            severity: INFORMATION,
            range: rangeAt(line),
            relatedInformation: [relatedAt(callLine)],
            data,
        });

        it('folds repeated definition hints and preserves their call-site locations', () => {
            const diags = [
                information(10, 30, undefined, 'payload-1'),
                information(10, 50, undefined, 'payload-2'),
                information(10, 70, undefined, 'payload-3'),
            ];
            const result = foldRelatedCallSiteInformation(diags, false);
            expect(result).to.have.lengthOf(1);
            const merged = result[0];
            expect(merged).to.not.equal(undefined);
            expect(merged?.data).to.equal('payload-1');
            expect(merged?.message).to.include('3 call sites');
            expect(merged?.relatedInformation?.map(item => item.location.range.start.line))
                .to.deep.equal([30, 50, 70]);
        });

        it('keeps different definitions in separate groups', () => {
            const diags = [
                information(10, 30),
                information(10, 50),
                information(20, 60, "scripted effect 'other_effect' results in an error when expanded at a call site"),
                information(20, 80, "scripted effect 'other_effect' results in an error when expanded at a call site"),
            ];
            const result = foldRelatedCallSiteInformation(diags, true);
            expect(result).to.have.lengthOf(2);
            expect(result[0]?.message).to.include('2 个调用点');
            expect(result[1]?.message).to.include('2 个调用点');
            expect(result[0]?.range.start.line).to.equal(10);
            expect(result[1]?.range.start.line).to.equal(20);
        });

        it('leaves single, non-information, and non-CW274D diagnostics untouched', () => {
            const single = information(10, 30);
            const warning = { ...information(20, 40), severity: WARNING };
            const other = { ...information(30, 50), code: 'CW274' };
            const diags = [single, warning, other];
            expect(foldRelatedCallSiteInformation(diags, false)).to.deep.equal(diags);
        });
    });

    describe('event breakage and missing-event correlation i18n', () => {
        it('translates correlated CW240 and CW222 missing-event diagnostics in Chinese and English', () => {
            const cw240Exact = "Expected value of type event.country, got 'my_mod.2' — event file 'events/my_events.txt' broke at line 7: Event 'my_mod.1' (line 3) is not closed before 'my_mod.2' (line 13); likely missing '}' for 'if' opened at line 7 (first indentation mismatch at line 10)";
            expect(buildDiagnosticHint(cw240Exact, 'CW240', true))
                .to.include('my_mod.2')
                .and.to.include('events/my_events.txt')
                .and.to.include('第 7 行');
            expect(buildDiagnosticHint(cw240Exact, 'CW240', false))
                .to.include("events/my_events.txt")
                .and.to.include('Related Information');

            const cw240Ns = "Expected value of type event, got 'my_mod.9' — namespace 'my_mod' event file 'events/my_events.txt' broke at line 4: Unclosed string starting at line 4 col 12; subsequent braces and blocks are swallowed";
            expect(buildDiagnosticHint(cw240Ns, 'CW240', true))
                .to.include('my_mod')
                .and.to.include('events/my_events.txt')
                .and.to.include('第 4 行');

            const cw222Exact = "The event id my_mod.2 is not defined — event file 'events/my_events.txt' broke at line 7: Missing '}'";
            expect(buildDiagnosticHint(cw222Exact, 'CW222', true))
                .to.include('my_mod.2')
                .and.to.include('events/my_events.txt');

            const cw222Ns = "The event id my_mod.9 is not defined — namespace 'my_mod' event file 'events/my_events.txt' broke at line 4: Unmatched '}'";
            expect(buildDiagnosticHint(cw222Ns, 'CW222', true))
                .to.include('my_mod')
                .and.to.include('events/my_events.txt');
        });

        it('translates CW001_UNCLOSED_STRING, CW001_EVENT_BLOCK_UNCLOSED, CW001_EVENT_BLOCK_PREMATURE_CLOSE, and FParsec CW001', () => {
            expect(buildDiagnosticHint('Unclosed string starting at line 4 col 12; subsequent braces and blocks are swallowed', 'CW001_UNCLOSED_STRING', true))
                .to.include('第 4 行第 12 列')
                .and.to.include('双引号');

            expect(buildDiagnosticHint("Event 'my_mod.1' (line 3) is not closed before 'my_mod.2' (line 13) (and 2 more event(s)); likely missing '}' for 'if' opened at line 7 (first indentation mismatch at line 10)", 'CW001_EVENT_BLOCK_UNCLOSED', true))
                .to.include('my_mod.1')
                .and.to.include('my_mod.2')
                .and.to.include('2 个事件')
                .and.to.include('缩进错位');

            expect(buildDiagnosticHint("Top-level 'option' outside any event block; event 'my_mod.10' (line 2) was closed prematurely at line 8 (likely extra '}' around line 7)", 'CW001_EVENT_BLOCK_PREMATURE_CLOSE', true))
                .to.include('option')
                .and.to.include('my_mod.10')
                .and.to.include('第 8 行')
                .and.to.include('第 7 行');

            expect(buildDiagnosticHint('Error in Ln: 12 Col: 5\nExpecting: closing brace', 'CW001', true))
                .to.include('第 12 行第 5 列');
        });

        it('translates event breakage relatedInformation in Chinese', () => {
            const diag: EnrichableDiagnostic = {
                code: 'CW240',
                message: "Expected value of type event.country, got 'my_mod.2' — event file 'events/my_events.txt' broke at line 7: missing 1 closing '}'",
                relatedInformation: [
                    { location: {}, message: "Event file error root cause: missing 1 closing '}'" },
                    { location: {}, message: "Event 'my_mod.2' is declared here, but could not be loaded because this file failed to parse" },
                ],
            };
            enrichDiagnosticsInPlace([diag], true);
            expect(diag.relatedInformation?.[0]?.message).to.include('事件文件错误根因：缺少 1 个右花括号');
            expect(diag.relatedInformation?.[1]?.message).to.include("事件 'my_mod.2' 声明于此处");
        });
    });
});
