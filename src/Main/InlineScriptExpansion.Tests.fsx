#r "../../artifacts/bin/Main/debug/CWTools Server.dll"
#r "../../artifacts/bin/Main/debug/CWTools.dll"
#r "../../artifacts/bin/Main/debug/LSP.dll"
#r "../../artifacts/bin/Main/debug/FParsec.dll"
#r "../../artifacts/bin/Main/debug/FParsecCS.dll"

#load "../TestHelpers.fsx"

open Main.InlineScriptExpansion
open TestHelpers

let assertEqual = assertEqualNamed

let private contains (needle: string) (actual: string) =
    if not (actual.Contains needle) then failwith $"expected to contain {needle}, got {actual}"

let private template = "damage = {\n    min = @[spth_$name$_$tag$_$type$_damage_min * touhou_generic_scale_damage_$type$_factor]\n    max = @[spth_$name$_$tag$_$type$_damage_max]\n}"
let private source = "weapon_component_template = {\n\tkey = \"foo\"\n\tinline_script = { script = ship_components/spth_component_attributes name = makai tag = yuyuko_fan type = small }\n\tcolor = red\n}\n"
let private lookup = function
    | "ship_components/spth_component_attributes" -> Some template
    | _ -> None

let expanded = expandFile "common/component_templates/foo.txt" source lookup

let expected = "weapon_component_template = {\n\tkey = \"foo\"\n\tdamage = {\n\t    min = @[spth_makai_yuyuko_fan_small_damage_min * touhou_generic_scale_damage_small_factor]\n\t    max = @[spth_makai_yuyuko_fan_small_damage_max]\n\t}\n\tcolor = red\n}\n"
assertEqual "whole file expansion substitutes parameters and preserves layout" expected expanded.Text
assertEqual "whole file expansion count" 1 expanded.ExpandedCount
assertEqual "whole file expansion has no warnings" [] expanded.Warnings

let direct = expandFile "x.txt" "inline_script = common/inline_scripts/simple\nother = yes\n" (function
    | "simple" -> Some "alpha = 1\nbeta = 2"
    | _ -> None)
assertEqual "brace-less inline_script expands" "alpha = 1\nbeta = 2\nother = yes\n" direct.Text

let multi = expandFile "x.txt" "root = {\n\tinline_script = {\n\t\tscript = nested/outer\n\t\tTYPE = foo\n\t}\n}\n" (function
    | "nested/outer" -> Some "value = $TYPE$\ninner = { inline_script = { script = nested/inner TYPE = $TYPE$ } }"
    | "nested/inner" -> Some "inner_value = $TYPE$"
    | _ -> None)
assertEqual "nested inline_script expands recursively" "root = {\n\tvalue = foo\n\tinner = { inner_value = foo }\n}\n" multi.Text
assertEqual "nested expansion count covers both calls" 2 multi.ExpandedCount

let missing = expandFile "x.txt" "inline_script = does/not/exist\nkeep = 1\n" (fun _ -> None)
assertEqual "missing template leaves invocation untouched" "inline_script = does/not/exist\nkeep = 1\n" missing.Text
assertEqual "missing template is reported" 1 missing.Warnings.Length
contains "does/not/exist" missing.Warnings.Head

let plain = expandFile "x.txt" "a = 1\nb = 2\n" (fun _ -> None)
assertEqual "file without inline_script is unchanged" "a = 1\nb = 2\n" plain.Text
assertEqual "file without inline_script has no count" 0 plain.ExpandedCount

let cyclic = expandFile "x.txt" "inline_script = loop/a\n" (function
    | "loop/a" -> Some "inline_script = loop/b"
    | "loop/b" -> Some "inline_script = loop/a"
    | _ -> None)
contains "循环引用" (String.concat "|" cyclic.Warnings)
contains "loop/a" cyclic.Text

let emptyQuotedArg =
    expandFile
        "x.txt"
        "weapon_component_template = {\n\tinline_script = {\n\t\tscript = nested/empty_outer\n\t\tSHIPSIZE = \"\"\n\t}\n}\n"
        (function
            | "nested/empty_outer" ->
                Some "inline_script = {\n\tscript = nested/empty_inner\n\tSHIPSIZE = $SHIPSIZE$\n}\ninline_script = {\n\tscript = nested/after\n}"
            | "nested/empty_inner" -> Some "size_check = yes"
            | "nested/after" -> Some "after_check = yes"
            | _ -> None)
contains "size_check = yes" emptyQuotedArg.Text
contains "after_check = yes" emptyQuotedArg.Text
assertEqual "empty quoted argument still expands nested inline scripts" 3 emptyQuotedArg.ExpandedCount
assertEqual "empty quoted argument produces no warnings" [] emptyQuotedArg.Warnings

printfn "InlineScriptExpansion regression tests passed"
