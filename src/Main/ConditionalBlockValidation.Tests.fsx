#r "../../artifacts/bin/Main/debug/CWTools Server.dll"
#r "../../artifacts/bin/Main/debug/CWTools.dll"
#r "../../artifacts/bin/Main/debug/Languages.dll"
#r "../../artifacts/bin/Main/debug/LSP.dll"

#load "../TestHelpers.fsx"

open System
open CWTools.Common
open Main.ConditionalBlockValidation
open TestHelpers

let harness = TestHarness("ConditionalBlockValidation")

let scriptPath = "common/scripted_effects/probe.txt"

/// Two sibling conditional blocks: legal, nothing to report.
let siblingSample =
    String.Join("\n", [|
        "scripted_effect_probe = {"
        "    [[OUTER]"
        "        set_country_flag = yes"
        "    ]"
        "    [[!OUTER]"
        "        set_country_flag = no"
        "    ]"
        "}"
    |])

/// A block written inside another block: the inner group is the finding.
let nestedSample =
    String.Join("\n", [|
        "scripted_effect_probe = {"
        "    [[OUTER]"
        "        set_country_flag = yes"
        "        [[INNER]"
        "            set_country_flag = no"
        "        ]"
        "    ]"
        "}"
    |])

let siblingFindings = findings scriptPath siblingSample

harness.Check "sibling blocks are legal" siblingFindings.IsEmpty
harness.Check "no double bracket text means no scan" (findings scriptPath "scripted_effect_probe = { set_country_flag = yes }").IsEmpty

let nestedFindings = findings scriptPath nestedSample

harness.Equal "one finding for one nested block" 1 nestedFindings.Length

let inner = List.head nestedFindings

harness.Equal "finding code" "CW291" inner.Code
harness.Equal "finding severity" Severity.Error inner.Severity
harness.Equal "finding line" 4 (int inner.Range.Start.Line)
harness.Equal "finding column" 8 (int inner.Range.Start.Column)
harness.Equal "finding end column covers the opener token" 16 (int inner.Range.End.Column)
harness.Equal "finding file name" scriptPath inner.Range.FileName
harness.Check "message names the offending opener" (inner.Message.Contains "[[INNER]")

// --- negated inner group ----------------------------------------------------

let negatedNestedSample =
    String.Join("\n", [|
        "scripted_effect_probe = {"
        "    [[OUTER]"
        "        [[!INNER]"
        "            set_country_flag = yes"
        "        ]"
        "    ]"
        "}"
    |])

let negatedFindings = findings scriptPath negatedNestedSample

harness.Equal "negated nested block is reported" 1 negatedFindings.Length
harness.Check "negated opener is quoted verbatim" ((List.head negatedFindings).Message.Contains "[[!INNER]")

// --- nested inline group glued into a value ---------------------------------

let inlineNestedSample =
    String.Join("\n", [|
        "scripted_effect_probe = {"
        "    [[OUTER]"
        "        set_variable = { which = probe[[INNER]_flag] value = 1 }"
        "    ]"
        "}"
    |])

let inlineFindings = findings scriptPath inlineNestedSample

harness.Equal "inline nested group is reported" 1 inlineFindings.Length
harness.Check "inline opener is quoted verbatim" ((List.head inlineFindings).Message.Contains "[[INNER]")

// --- comments and quoted strings are not script ----------------------------

let commentedSample =
    String.Join("\n", [|
        "scripted_effect_probe = {"
        "    [[OUTER]"
        "        # [[INNER] is documented here but never expanded"
        "        set_country_flag = yes"
        "    ]"
        "}"
    |])

harness.Check "opener inside a comment is ignored" (findings scriptPath commentedSample).IsEmpty

let stringSample =
    String.Join("\n", [|
        "scripted_effect_probe = {"
        "    [[OUTER]"
        "        custom_tooltip = \"literal [[INNER] and a lone ] bracket\""
        "        set_country_flag = yes"
        "    ]"
        "    [[AFTER]"
        "        set_country_flag = no"
        "    ]"
        "}"
    |])

harness.Check "opener and closer inside a quoted string are ignored" (findings scriptPath stringSample).IsEmpty

// --- depth accounting ------------------------------------------------------

let tripleNestedSample =
    String.Join("\n", [|
        "scripted_effect_probe = {"
        "    [[OUTER]"
        "        [[MIDDLE]"
        "            [[INNER]"
        "                set_country_flag = yes"
        "            ]"
        "        ]"
        "    ]"
        "}"
    |])

let tripleFindings = findings scriptPath tripleNestedSample

harness.Equal "both nested levels are reported" 2 tripleFindings.Length
harness.Check "outer-most nested level reported first" ((List.head tripleFindings).Message.Contains "[[MIDDLE]")
harness.Check "inner-most nested level reported second" ((List.last tripleFindings).Message.Contains "[[INNER]")

// --- vanilla documentation sample ------------------------------------------

let vanillaDocsSample =
    String.Join("\n", [|
        "# <scripted_effect> = {"
        "#\t[[PARAM] #executes enclosed effects if PARAM is present"
        "#\t\tsome_effect_or_other = yes"
        "#\t]"
        "#\t[[!PARAM] #executes enclosed effects if PARAM is not set"
        "#\t\tsome_effect_or_other = yes"
        "#\t]"
        "# }"
        "example_effect = {"
        "    [[ENERGY]"
        "        add_resource = {"
        "            energy = $ENERGY$"
        "        }"
        "    ]"
        "    [[!ENERGY]"
        "        add_resource = {"
        "            minerals = 100"
        "        }"
        "    ]"
        "}"
    |])

harness.Check "vanilla documentation sample is clean" (findings scriptPath vanillaDocsSample).IsEmpty

// --- escaped quotes inside strings -----------------------------------------

let escapedQuoteSample =
    String.Join("\n", [|
        "scripted_effect_probe = {"
        "    [[OUTER]"
        "        custom_tooltip = \"quoted \\\" [[INNER] \\\" still inside\""
        "        set_country_flag = yes"
        "    ]"
        "}"
    |])

harness.Check "escaped quotes do not end the string early" (findings scriptPath escapedQuoteSample).IsEmpty

let escapedQuoteThenNestedSample =
    String.Join("\n", [|
        "scripted_effect_probe = {"
        "    [[OUTER]"
        "        custom_tooltip = \"quoted \\\" text\""
        "        [[INNER]"
        "            set_country_flag = yes"
        "        ]"
        "    ]"
        "}"
    |])

harness.Equal "nested block after an escaped-quote string is still reported" 1 (findings scriptPath escapedQuoteThenNestedSample).Length

// --- non-script files ------------------------------------------------------

harness.Check "localisation files are not scanned" (findings "localisation/english/probe_l_english.yml" nestedSample).IsEmpty
harness.Check "gui files are not scanned" (findings "interface/probe.gui" nestedSample).IsEmpty

// --- published tuple shape -------------------------------------------------

let tuples = diagnostics scriptPath nestedSample

harness.Equal "diagnostics returns the publish tuple" 1 tuples.Length

let code, severity, fileName, message, range, keyLength, related = List.head tuples

harness.Equal "tuple code" "CW291" code
harness.Equal "tuple severity" Severity.Error severity
harness.Equal "tuple file name" scriptPath fileName
harness.Check "tuple message mentions nested blocks" (message.Contains "cannot contain another")
harness.Equal "tuple range start line" 4 (int range.Start.Line)
harness.Equal "tuple key length" 0 keyLength
harness.Check "tuple has no related errors" related.IsNone

harness.Summary() |> ignore
