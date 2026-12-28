module LSP.Json.Ser

open System
open System.Collections.Generic
open System.Reflection
open Microsoft.FSharp.Reflection
open System.Text.RegularExpressions
open FSharp.Data

let private escapeChars = Regex("[\x00-\x1F\"\\\\]", RegexOptions.Compiled)

let private replaceChars =
    MatchEvaluator(fun m ->
        match m.Value with
        | "\\" -> "\\\\"
        | "\"" -> "\\\""
        | "\b" -> "\\b"
        | "\f" -> "\\f"
        | "\t" -> "\\t"
        | "\n" -> "\\n"
        | "\r" -> "\\r"
        | v -> sprintf "\\u%04x" (int v[0]))

let escapeStr (text: string) =
    let escaped = escapeChars.Replace(text, replaceChars)
    $"\"%s{escaped}\""

let private encodedWindowsDriveUri =
    Regex(@"^(file://(?:localhost)?/)([A-Za-z])%3[Aa](?=/|$)", RegexOptions.Compiled ||| RegexOptions.IgnoreCase)

/// 仅将 Windows `file:///` 或 `file://localhost/` 盘符后的百分号冒号 `%3A`/`%3a` 还原为 `:`（无尾斜杠时补 `/`），
/// 保留路径其余部分的 `%23`、`%25`、`%3F` 等合法编码：
/// 1. 避免提前全量解码导致 `%23`/`%3F` 被 `System.Uri` 误截断为 fragment/query；
/// 2. 避免未还原盘符冒号导致 .NET `Uri.LocalPath` 返回 `\e:\...`，进而被解析成双盘符 `e:\e:\...`。
let normalizeFileUriText (raw: string) : string =
    if String.IsNullOrEmpty raw then
        raw
    else
        let m = encodedWindowsDriveUri.Match(raw)
        if not m.Success then
            raw
        else
            let prefix = m.Groups.[1].Value
            let drive = m.Groups.[2].Value
            let rest = raw.Substring(m.Length)
            if rest.Length = 0 then
                $"{prefix}{drive}:/"
            else
                $"{prefix}{drive}:{rest}"

let private isOption (t: Type) =
    t.IsGenericType && t.GetGenericTypeDefinition() = typedefof<_ option>

let private isSeq (t: Type) =
    t.IsGenericType && t.GetGenericTypeDefinition() = typedefof<seq<_>>

let private implementsSeq (t: Type) =
    let is = t.GetInterfaces()
    Seq.exists isSeq is

let private isList (t: Type) =
    t.IsGenericType && t.GetGenericTypeDefinition() = typedefof<list<_>>

let private isMap (t: Type) =
    t.IsGenericType && t.GetGenericTypeDefinition() = typedefof<Map<_, _>>

type JsonWriteOptions = { customWriters: obj list }

let defaultJsonWriteOptions: JsonWriteOptions = { customWriters = [] }

let private matchWriter (t: Type, w: obj) : bool =
    let domain, _ = w.GetType() |> FSharpType.GetFunctionElements
    domain.IsAssignableFrom(t)

let private findWriter (t: Type, customWriters: obj list) : obj option =
    let matchT (w: obj) = matchWriter (t, w)
    Seq.tryFind matchT customWriters

let asFun (w: obj) : obj -> obj =
    let invoke = w.GetType().GetMethod("Invoke")
    fun x -> invoke.Invoke(w, [| x |])

type MakeHelpers =
    static member MakeList<'T>(items: obj seq) : 'T list =
        [ for i in items do
              yield i :?> 'T ]

    static member MakeMap<'T>(items: (string * obj) seq) : Map<string, 'T> =
        let castV (k: string, v: obj) = (k, v :?> 'T)
        let castItems = Seq.map castV items
        Map.ofSeq castItems

    static member MakeOption<'T>(item: obj option) : 'T option =
        match item with
        | None -> None
        | Some(i) -> Some(i :?> 'T)

let private makeList (t: Type, items: obj seq) =
    typeof<MakeHelpers>.GetMethod("MakeList").MakeGenericMethod([| t |]).Invoke(null, [| items |])

let private makeMap (t: Type, kvs: (string * obj) seq) =
    typeof<MakeHelpers>.GetMethod("MakeMap").MakeGenericMethod([| t |]).Invoke(null, [| kvs |])

let private makeOption (t: Type, item: obj option) =
    typeof<MakeHelpers>.GetMethod("MakeOption").MakeGenericMethod([| t |]).Invoke(null, [| item |])

type private JsonSerializer = int -> obj -> string

let private maxSerializationDepth = 256

let rec private serializer (writers: Dictionary<Type, JsonSerializer>, options: JsonWriteOptions, t: Type) : JsonSerializer =
    match writers.TryGetValue t with
    | true, write -> write
    | _ ->
        let mutable write: JsonSerializer = fun _ _ -> invalidOp $"JSON writer for {t.FullName} is not initialized"
        let deferred depth value =
            if depth >= maxSerializationDepth then
                invalidOp $"JSON serialization depth exceeded limit ({maxSerializationDepth}) for type {t.FullName}"
            write depth value
        // Recursive records reuse this writer; only runtime value depth is bounded.
        writers.Add(t, deferred)
        write <- buildSerializer (writers, options, t)
        deferred

and private buildSerializer (writers: Dictionary<Type, JsonSerializer>, options: JsonWriteOptions, t: Type) : JsonSerializer =
    let custom = findWriter (t, options.customWriters)

    if custom.IsSome then
        let fObj = custom.Value
        let fType = fObj.GetType()
        let _, range = FSharpType.GetFunctionElements(fType)
        let serialize = serializer (writers, options, range)
        let transform = asFun fObj
        fun depth o -> serialize (depth + 1) (transform o)
    elif t = typeof<bool> then
        fun _ o -> $"%b{unbox<bool> o}"
    elif t = typeof<int> then
        fun _ o -> $"%d{unbox<int> o}"
    elif t = typeof<char> then
        fun _ o -> $"%c{unbox<char> o}" |> escapeStr
    elif t = typeof<string> then
        fun _ o -> escapeStr (o :?> string)
    elif t = typeof<Uri> then
        fun _ o ->
            let uri = o :?> Uri
            escapeStr (uri.ToString())
    elif t = typeof<JsonValue> then
        fun _ o ->
            let asJson = o :?> JsonValue
            asJson.ToString(JsonSaveOptions.DisableFormatting)
    elif FSharpType.IsRecord t then
        let fields = FSharpType.GetRecordFields(t)

        let serializers =
            [| for f in fields do
                   yield fieldSerializer (writers, options, f) |]

        fun depth outer ->
            let fieldStrings =
                [| for f in serializers do
                       yield f depth outer |]

            let innerString = String.concat "," fieldStrings
            $"{{%s{innerString}}}"
    elif isMap t then
        let arguments = t.GetGenericArguments()
        let valueType = arguments[1]
        let serializeValue = serializer (writers, options, valueType)

        fun depth outer ->
            let asEnum = outer :?> System.Collections.IEnumerable
            let kvPairs =
                Seq.cast<obj> asEnum
                |> Seq.map (fun kv ->
                    let kvType = kv.GetType()
                    let key = kvType.GetProperty("Key").GetValue(kv) :?> string
                    let value = kvType.GetProperty("Value").GetValue(kv)
                    $"{escapeStr key}:{serializeValue (depth + 1) value}")
            let join = String.Join(",", kvPairs)
            $"{{{join}}}"
    elif implementsSeq t then
        let innerType = t.GetGenericArguments()
        let serializeInner = serializer (writers, options, innerType[0])

        fun depth outer ->
            let asEnum = outer :?> System.Collections.IEnumerable
            let asSeq = Seq.cast<obj> asEnum
            let inners = Seq.map (serializeInner (depth + 1)) asSeq
            let join = String.Join(",", inners)
            $"[%s{join}]"
    elif isOption t then
        let innerType = t.GetGenericArguments()
        let isSomeProp = t.GetProperty("IsSome")

        let isSome outer =
            isSomeProp.GetValue(None, [| outer |]) :?> bool

        let valueProp = t.GetProperty("Value")
        let serializeInner = serializer (writers, options, innerType[0])

        fun depth outer ->
            if isSome outer then
                let value = valueProp.GetValue outer
                serializeInner depth value
            else
                "null"
    else
        raise (Exception $"Don't know how to serialize %s{t.ToString()} to JSON")

and private fieldSerializer (writers: Dictionary<Type, JsonSerializer>, options: JsonWriteOptions, field: PropertyInfo) : JsonSerializer =
    let name = escapeStr field.Name
    let innerSerializer = serializer (writers, options, field.PropertyType)

    fun depth outer ->
        let value = field.GetValue(outer)
        let json = innerSerializer (depth + 1) value
        $"%s{name}:%s{json}"

let serializerFactory<'T> (options: JsonWriteOptions) : 'T -> string =
    let write = serializer (Dictionary<Type, JsonSerializer>(), options, typeof<'T>)
    fun value -> write 0 (box value)

type JsonReadOptions = { customReaders: obj list }

let defaultJsonReadOptions: JsonReadOptions = { customReaders = [] }

let private matchReader (t: Type, w: obj) : bool =
    let _, range = w.GetType() |> FSharpType.GetFunctionElements
    t.IsAssignableFrom(range)

let private findReader (t: Type, customReaders: obj list) : obj option =
    let matchT (reader: obj) = matchReader (t, reader)
    Seq.tryFind matchT customReaders

let rec private deserializer<'T> (options: JsonReadOptions, t: Type) : JsonValue -> obj =
    let custom = findReader (t, options.customReaders)

    if custom.IsSome then
        let domain, _ = FSharpType.GetFunctionElements(custom.Value.GetType())
        let deserializeDomain = deserializer (options, domain)
        let deserializeInner = asFun custom.Value
        fun j -> deserializeInner (deserializeDomain j)
    elif t = typeof<bool> then
        fun j -> box (j.AsBoolean())
    elif t = typeof<int> then
        fun j -> box (j.AsInteger())
    elif t = typeof<char> then
        fun j ->
            let s = j.AsString()

            if s.Length = 1 then
                box s[0]
            else
                raise (Exception $"Expected char but found '%s{s}'")
    elif t = typeof<string> then
        fun j -> box (j.AsString())
    elif t = typeof<Uri> then
        fun j ->
            // 仅还原 Windows 盘符冒号 `%3A`，其余百分号编码（如 `%23`、`%25`、`%3F`）原样保留
            let raw = j.AsString() |> normalizeFileUriText
            box (Uri(raw))
    elif t = typeof<JsonValue> then
        fun j -> box j
    elif isList t then
        let innerType = t.GetGenericArguments()
        let deserializeInner = deserializer (options, innerType[0])

        fun j ->
            let array = j.AsArray()
            let parse = Seq.map deserializeInner array
            let list = makeList (innerType[0], parse)
            box list
    elif isMap t then
        let arguments = t.GetGenericArguments()
        let stringType = arguments[0]
        let valueType = arguments[1]

        if stringType <> typeof<string> then
            raise (Exception $"Keys of %A{t} are not strings")

        let deserializeInner = deserializer (options, valueType)

        fun j ->
            let props = j.Properties()
            let parse = Seq.map (fun (k, v) -> k, deserializeInner v) props
            makeMap (valueType, parse)
    elif isOption t then
        let innerType = t.GetGenericArguments()
        let deserializeInner = deserializer (options, innerType[0])

        fun j ->
            if j = JsonValue.Null then
                box (makeOption (innerType[0], None))
            else
                let parse = deserializeInner j
                box (makeOption (innerType[0], Some parse))
    elif FSharpType.IsRecord t then
        let fields = FSharpType.GetRecordFields(t)

        let readers =
            [| for f in fields do
                   yield fieldDeserializer (options, f) |]

        fun j ->
            let array =
                [| for _, reader in readers do
                       yield reader j |]

            FSharpValue.MakeRecord(t, array)
    else
        raise (Exception $"Don't know how to deserialize %A{t} from JSON")

and fieldDeserializer (options: JsonReadOptions, field: PropertyInfo) : string * (JsonValue -> obj) =
    let deserializeInner = deserializer (options, field.PropertyType)

    let deserializeField (j: JsonValue) =
        let value =
            match j.TryGetProperty(field.Name) with
            | Some v -> v
            | None -> JsonValue.Null

        box (deserializeInner value)

    field.Name, deserializeField

let deserializerFactory<'T> (options: JsonReadOptions) : JsonValue -> 'T =
    let d = deserializer (options, typeof<'T>)
    fun s -> d s :?> 'T
