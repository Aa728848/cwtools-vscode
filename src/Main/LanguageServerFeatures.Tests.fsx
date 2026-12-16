#r "../../artifacts/bin/Main/debug/CWTools Server.dll"
#r "../../artifacts/bin/Main/debug/CWTools.dll"
#r "../../artifacts/bin/Main/debug/Languages.dll"
#r "../../artifacts/bin/Main/debug/LSP.dll"
#r "../../artifacts/bin/Main/debug/FParsec.dll"
#r "../../artifacts/bin/Main/debug/FParsecCS.dll"
#r "../../artifacts/bin/Main/debug/FSharp.Data.DesignTime.dll"
#r "../../artifacts/bin/Main/debug/FSharp.Data.dll"

#load "../TestHelpers.fsx"

open CWTools.Games
open CWTools.Localisation
open CWTools.Utilities.Position
open Main.Lang.LanguageServerFeatures
open TestHelpers

let assertEqual = assertEqualNamed

let private assertContains name (needle: string) (actual: string) =
    if not (actual.Contains needle) then
        failwith $"{name}: expected to contain {needle}, got {actual}"

let private dummyRange = mkRange "localisation/test_l_english.yml" pos0 pos0

let private entry key desc : Entry =
    { key = key
      value = None
      desc = desc
      position = dummyRange
      errorRange = None }

let locMap =
    [ "mod_event.1.name", entry "mod_event.1.name" "Mod Event Name"
      "mod_event.1.desc", entry "mod_event.1.desc" "Mod Event Description" ]

let quotedTitleInfo =
    { typename = "event"
      name = "mod_event.1"
      localisation = [ { key = "title"; value = "\"mod_event.1.name\"" } ]
      ruleDescription = None
      ruleRequiredScopes = []
      engineCost = None
      engineNote = None
      engineEvidence = None }

assertEqual
    "quoted symbol localisation"
    (Some "Mod Event Name")
    (lochoverFromInfo locMap (Some quotedTitleInfo) "")

assertEqual
    "quoted direct localisation key"
    (Some "Mod Event Name")
    (lochoverFromInfo locMap None "\"mod_event.1.name\"")

let tableInfo =
    { quotedTitleInfo with
        localisation =
            [ { key = "title"; value = "\"mod_event.1.name\"" }
              { key = "desc"; value = "mod_event.1.desc" } ] }

let tableHover =
    lochoverFromInfo locMap (Some tableInfo) ""
    |> Option.defaultValue ""

assertContains "table quoted title" "Mod Event Name" tableHover
assertContains "table desc" "Mod Event Description" tableHover

let inlinePreviewText =
    String.concat
        "\n"
        [ "damage = {"
          "    min = @[spth_$name$_$tag$_$type$_damage_min * touhou_generic_scale_damage_$type$_factor]"
          "    max = @[spth_$name$_$tag$_$type$_damage_max * touhou_generic_scale_damage_$type$_factor]"
          "}" ]

let inlinePreviewSingleLine =
    String.concat
        "\n"
        [ "weapon_component_template = {"
          "\tkey = \"SMALL_th_yuyuko_butterfly_makai\""
          "\tinline_script = { script = ship_components/spth_component_attributes name = makai tag = yuyuko_fan type = small }"
          "}" ]

let expandedInlinePreview = inlineScriptPreviewWithSubstitutions inlinePreviewSingleLine 3 inlinePreviewText

assertContains
    "inline preview substitutes adjacent placeholders"
    "spth_makai_yuyuko_fan_small_damage_min * touhou_generic_scale_damage_small_factor"
    expandedInlinePreview

if expandedInlinePreview.Contains "$name$" then
    failwith "inline preview should not retain a placeholder that the call supplies"

let inlinePreviewMultiline =
    String.concat
        "\n"
        [ "weapon_component_template = {"
          "\tinline_script = {"
          "\t\tscript = ship_components/spth_component_attributes"
          "\t\tname = makai"
          "\t\ttag = yuyuko_fan"
          "\t\ttype = small"
          "\t}"
          "}" ]

assertEqual
    "inline preview substitutes from a multiline invocation"
    expandedInlinePreview
    (inlineScriptPreviewWithSubstitutions inlinePreviewMultiline 4 inlinePreviewText)

let inlinePreviewQuoted =
    String.concat
        "\n"
        [ "inline_script = {"
          "\tscript = x"
          "\tname = \"big ship\""
          "\ttype = small"
          "}" ]

let quotedExpanded = inlineScriptPreviewWithSubstitutions inlinePreviewQuoted 1 "hello $name$ / $type$ / $missing$"
assertEqual "inline preview unquotes parameter values" "hello big ship / small / $missing$" quotedExpanded
assertEqual "inline preview uses a parameter default when supplied" "hello big ship / small / fallback" (inlineScriptPreviewWithSubstitutions inlinePreviewQuoted 1 "hello $name$ / $type$ / $unknown|fallback$")

let inlinePreviewNestedBlock =
    String.concat
        "\n"
        [ "inline_script = {"
          "\tscript = x"
          "\tname = outer"
          "\tmodifier = {"
          "\t\tname = inner"
          "\t}"
          "}" ]

assertEqual
    "inline preview takes only direct invocation parameters"
    "outer"
    (inlineScriptPreviewWithSubstitutions inlinePreviewNestedBlock 1 "$name$")

assertEqual
    "inline preview leaves text without an invocation untouched"
    inlinePreviewText
    (inlineScriptPreviewWithSubstitutions "not an inline script call" 1 inlinePreviewText)

printfn "LanguageServerFeatures regression tests passed"
