#r "../../artifacts/bin/Main/debug/FSharp.Data.dll"
#r "../../artifacts/bin/Main/debug/CWTools.dll"
#r "../../artifacts/bin/LSP/debug/LSP.dll"
#load "../TestHelpers.fsx"

open System
open System.IO
open System.Text
open FSharp.Data
open LSP
open LSP.Types
open LSP.Json.Ser
open LSP.Tokenizer
open LSP.Parser
open TestHelpers

printfn "=== Running JsonRpcProtocol (Tokenizer, Ser, Parser) Tests ==="

let harness = TestHarness("JsonRpcProtocol")

// ============================================================================
// 1. Tokenizer (Frame Splitting, UTF-8 Multi-byte, Half-pack, Sticky-pack)
let tokenizeBytes (bytes: byte[]) =
    use ms = new MemoryStream(bytes)
    use reader = new BinaryReader(ms, Encoding.UTF8)
    tokenize reader |> Seq.toList

// Case 1.1: UTF-8 Multi-byte Characters (Chinese, Emoji, Accents)
let unicodeBody = "{\"jsonrpc\":\"2.0\",\"method\":\"test\",\"params\":{\"text\":\"你好，世界！🚀 CWTools 群星模组\"}}"
let unicodeBytes = Encoding.UTF8.GetBytes(unicodeBody)
let header = sprintf "Content-Length: %d\r\n\r\n" unicodeBytes.Length
let fullMessageBytes = Array.append (Encoding.UTF8.GetBytes(header)) unicodeBytes

let tokenizedFrames = tokenizeBytes fullMessageBytes
harness.Equal "Tokenizer frame count for single message" 1 tokenizedFrames.Length
harness.Equal "Tokenizer body matches multi-byte UTF-8 string" unicodeBody tokenizedFrames.[0]

// Case 1.2: Sticky-pack (Two complete messages packed into single stream)
let msg1 = "{\"id\":1,\"method\":\"msg1\"}"
let msg2 = "{\"id\":2,\"method\":\"msg2\"}"
let bytes1 = Encoding.UTF8.GetBytes(msg1)
let bytes2 = Encoding.UTF8.GetBytes(msg2)
let frame1 = Array.append (Encoding.UTF8.GetBytes(sprintf "Content-Length: %d\r\n\r\n" bytes1.Length)) bytes1
let frame2 = Array.append (Encoding.UTF8.GetBytes(sprintf "Content-Length: %d\r\n\r\n" bytes2.Length)) bytes2
let stickyBytes = Array.append frame1 frame2

let stickyResults = tokenizeBytes stickyBytes
harness.Equal "Tokenizer splits sticky-pack into 2 frames" 2 stickyResults.Length
harness.Equal "First sticky message matches msg1" msg1 stickyResults.[0]
harness.Equal "Second sticky message matches msg2" msg2 stickyResults.[1]

// Case 1.3: Malformed Header (Missing Content-Length)
let malformedHeader = "Invalid-Header: 123\r\n\r\nSome body"
let malformedResults = tokenizeBytes (Encoding.UTF8.GetBytes(malformedHeader))
harness.Equal "Malformed headers yield 0 frames" 0 malformedResults.Length

// Case 1.4: Body starting with whitespace (should not be dropped or truncate body length)
let whitespaceBody = " {\"jsonrpc\":\"2.0\",\"id\":100}"
let wsBytes = Encoding.UTF8.GetBytes(whitespaceBody)
let wsHeader = sprintf "Content-Length: %d\r\n\r\n" wsBytes.Length
let wsFullBytes = Array.append (Encoding.UTF8.GetBytes(wsHeader)) wsBytes
let wsResults = tokenizeBytes wsFullBytes
harness.Equal "Whitespace-prefixed body frame count" 1 wsResults.Length
harness.Equal "Whitespace-prefixed body content intact" whitespaceBody wsResults.[0]

// ============================================================================
// 2. Ser (Serialization Factory, Reflection Smoke, Escaping, and Recursion)
// ============================================================================

let writeOptions: JsonWriteOptions =
    { customWriters =
        [ writeDiagnosticSeverity
          writeInsertTextFormat
          writeCompletionItemKind
          writeDocumentHighlightKind
          writeSymbolKind
          writeMessageType
          writeMarkupKind
          writeHoverContent
          writeTextDocumentSyncKind ] }

// Case 2.1: CRITICAL P0 SMOKE TEST
// serializerFactory<InitializeResult> MUST succeed without throwing TypeInitializationException
let initResultSerializer =
    try
        serializerFactory<InitializeResult> writeOptions
    with ex ->
        failwithf "P0 REGRESSION: serializerFactory<InitializeResult> failed during reflection: %s" ex.Message

let sampleInitResult: InitializeResult =
    { capabilities =
        { defaultServerCapabilities with
            textDocumentSync = { defaultTextDocumentSyncOptions with change = TextDocumentSyncKind.Incremental }
            hoverProvider = true
            completionProvider = Some { resolveProvider = true; triggerCharacters = [ "."; "@" ] } } }

let serializedInit = initResultSerializer sampleInitResult
harness.Check "Serialized InitializeResult contains capabilities" (serializedInit.Contains("\"capabilities\""))
harness.Check "TextDocumentSyncKind.Incremental serializes to 2 via custom writer" (serializedInit.Contains("\"change\":2"))

// Case 2.2: Basic LSP structures serialization
let posSerializer = serializerFactory<Position> writeOptions
let samplePos: Position = { line = 12; character = 34 }
harness.Equal "Position serialization format" "{\"line\":12,\"character\":34}" (posSerializer samplePos)

let rangeSerializer = serializerFactory<Range> writeOptions
let sampleRange: Range = { start = { line = 1; character = 2 }; ``end`` = { line = 3; character = 4 } }
let serializedRange = rangeSerializer sampleRange
harness.Check "Range start serializes correctly" (serializedRange.Contains("\"start\":{\"line\":1,\"character\":2}"))

// Case 2.3: Special Character Escaping (Quotes, Backslashes, Newlines)
let specialString = "Hello \"World\"\nLine 2\tTabbed \\ Backslash"
let itemSerializer = serializerFactory<CompletionItem> writeOptions
let item: CompletionItem =
    { defaultCompletionItem with
        label = specialString
        detail = Some "Details with \"quotes\"" }
let serializedItem = itemSerializer item
harness.Check "Quotes are escaped" (serializedItem.Contains("\\\"World\\\""))
harness.Check "Newlines are escaped" (serializedItem.Contains("\\n"))
harness.Check "Backslashes are escaped" (serializedItem.Contains("\\\\"))

// Recursive protocol types must retain required fields beyond the old outline limit.
let symbolSerializer = serializerFactory<DocumentSymbol list> writeOptions
let makeSymbolChain count =
    [count .. -1 .. 1]
    |> List.fold (fun children level ->
        [{ name = sprintf "symbol_%d" level
           detail = "inline instance"
           kind = SymbolKind.Class
           deprecated = false
           range = sampleRange
           selectionRange = sampleRange
           children = children }]) []

let expectedRangeJson = JsonValue.Parse serializedRange
let validSymbolChain count (json: JsonValue) =
    let rec checkChain level (items: JsonValue array) =
        if level > count then items.Length = 0
        elif items.Length <> 1 then false
        else
            let item = items[0]
            item.GetProperty("name").AsString() = sprintf "symbol_%d" level
            && item.GetProperty("kind").AsInteger() = writeSymbolKind SymbolKind.Class
            && item.GetProperty("range") = expectedRangeJson
            && item.GetProperty("selectionRange") = expectedRangeJson
            && checkChain (level + 1) (item.GetProperty("children").AsArray())
    checkChain 1 (json.AsArray())

for depth in [0; 1; 16; 17; 64] do
    let json = makeSymbolChain depth |> symbolSerializer |> JsonValue.Parse
    harness.Check (sprintf "DocumentSymbol depth %d keeps all symbols and numeric ranges" depth) (validSymbolChain depth json)

let selectionSerializer = serializerFactory<SelectionRange list> writeOptions
let selectionChain =
    [1..64]
    |> List.fold (fun parent _ -> Some { range = sampleRange; parent = parent }) None
    |> Option.toList
let selectionJson = selectionSerializer selectionChain |> JsonValue.Parse
let rec validSelectionChain remaining (json: JsonValue) =
    if remaining = 0 then json = JsonValue.Null
    else json.GetProperty("range") = expectedRangeJson && validSelectionChain (remaining - 1) (json.GetProperty("parent"))
harness.Check "SelectionRange keeps all 64 parents and numeric ranges" (validSelectionChain 64 (selectionJson.AsArray()[0]))

let excessiveDepthRejected =
    try
        makeSymbolChain 512 |> symbolSerializer |> ignore
        false
    with :? InvalidOperationException -> true
harness.Check "Excessive serialization depth raises a recoverable error" excessiveDepthRejected
harness.Check "Serializer remains usable after a rejected response" (makeSymbolChain 1 |> symbolSerializer |> JsonValue.Parse |> validSymbolChain 1)

type CyclicRecord = { value: int; mutable next: CyclicRecord option }
let cyclicRecord = { value = 1; next = None }
cyclicRecord.next <- Some cyclicRecord
let cycleRejected =
    try
        serializerFactory<CyclicRecord> writeOptions cyclicRecord |> ignore
        false
    with :? InvalidOperationException -> true
harness.Check "Cyclic values raise a recoverable error instead of truncating fields" cycleRejected

let mappedPositions = Map.ofList [("start", Some samplePos); ("missing", None)]
let mapJson = serializerFactory<Map<string, Position option>> writeOptions mappedPositions |> JsonValue.Parse
harness.Equal "Map values retain nested record serialization" (JsonValue.Parse (posSerializer samplePos)) (mapJson.GetProperty "start")
harness.Equal "Map values retain absent option serialization" JsonValue.Null (mapJson.GetProperty "missing")

// ============================================================================
// 3. Parser (JSON-RPC Protocol Message Parsing)
// ============================================================================

// Case 3.1: Standard Request Parsing and parseRequest dispatch
let initRawJson = "{\"jsonrpc\":\"2.0\",\"id\":100,\"method\":\"initialize\",\"params\":{\"processId\":1234,\"rootUri\":null,\"capabilities\":{}}}"
match parseMessage initRawJson with
| RequestMessage(100, "initialize", json) ->
    match parseRequest ("initialize", json) with
    | Initialize paramsVal ->
        harness.Equal "Parsed processId" (Some 1234) paramsVal.processId
    | otherReq ->
        harness.Fail("Expected Initialize request", sprintf "%A" otherReq)
| other ->
    harness.Fail("Expected RequestMessage with initialize", sprintf "%A" other)

// Case 3.1b: Encoded Windows drive colon (%3A) must normalize cleanly without double-drive paths,
// while preserving encoded characters (#, ?, %) in the rest of the path.
harness.Equal "normalizeFileUriText restores encoded drive colon" "file:///e:/stellaris%20mod/mymod" (normalizeFileUriText "file:///e%3A/stellaris%20mod/mymod")
harness.Equal "normalizeFileUriText roots bare encoded drive" "file:///e:/" (normalizeFileUriText "file:///e%3a")
harness.Equal "normalizeFileUriText keeps non-Windows URI untouched" "file:///home/user/a%23b/c.txt" (normalizeFileUriText "file:///home/user/a%23b/c.txt")
harness.Equal "normalizeFileUriText keeps path percent-encoding intact" "file:///e:/a%23b/c%3Fd%25e.txt" (normalizeFileUriText "file:///e%3A/a%23b/c%3Fd%25e.txt")
let winInitJson = "{\"jsonrpc\":\"2.0\",\"id\":101,\"method\":\"initialize\",\"params\":{\"processId\":1234,\"rootUri\":\"file:///e%3A/stellaris%20mod/a%23b/c%3Fd%25e.txt\",\"capabilities\":{}}}"
match parseMessage winInitJson with
| RequestMessage(101, "initialize", json) ->
    match parseRequest ("initialize", json) with
    | Initialize paramsVal ->
        match paramsVal.rootUri with
        | Some u ->
            harness.Check "Windows encoded rootUri has rooted drive without leading slash" (not (u.LocalPath.StartsWith("/")))
            harness.Check "Windows encoded rootUri decodes encoded # ? % intact" (u.LocalPath.EndsWith("a#b\\c?d%e.txt") || u.LocalPath.EndsWith("a#b/c?d%e.txt"))
        | None ->
            harness.Fail("Expected rootUri", "None")
    | otherReq ->
        harness.Fail("Expected Initialize request", sprintf "%A" otherReq)
| other ->
    harness.Fail("Expected RequestMessage with initialize", sprintf "%A" other)

// Case 3.2: Cancel Request Notification
let cancelJson = "{\"jsonrpc\":\"2.0\",\"method\":\"$/cancelRequest\",\"params\":{\"id\":100}}"
match parseMessage cancelJson with
| NotificationMessage("$/cancelRequest", Some json) ->
    harness.Check "Cancel payload contains request id" (json.ToString().Contains("100"))
| other ->
    harness.Fail("Expected cancel notification", sprintf "%A" other)

// Case 3.3: Client Response (Success and Error)
let successResponseJson = "{\"jsonrpc\":\"2.0\",\"id\":42,\"result\":{\"applied\":true}}"
match parseMessage successResponseJson with
| ResponseMessage(42, res) ->
    harness.Check "Parsed success response result" (res.ToString().Contains("true"))
| other ->
    harness.Fail("Expected ResponseMessage", sprintf "%A" other)

let errResponseJson = "{\"jsonrpc\":\"2.0\",\"id\":42,\"error\":{\"code\":-32600,\"message\":\"Invalid Request\"}}"
match parseMessage errResponseJson with
| ResponseMessage(42, res) ->
    harness.Equal "Error response is mapped to Null response value" JsonValue.Null res
| other ->
    harness.Fail("Expected ResponseMessage with null result", sprintf "%A" other)

// Case 3.4: Notification Parsing and parseNotification dispatch
let didOpenRawJson = "{\"jsonrpc\":\"2.0\",\"method\":\"textDocument/didOpen\",\"params\":{\"textDocument\":{\"uri\":\"file:///test.txt\",\"languageId\":\"stellaris\",\"version\":1,\"text\":\"foo\"}}}"
match parseMessage didOpenRawJson with
| NotificationMessage("textDocument/didOpen", Some json) ->
    match parseNotification ("textDocument/didOpen", Some json) with
    | DidOpenTextDocument p ->
        harness.Equal "Parsed didOpen languageId" "stellaris" p.textDocument.languageId
        harness.Equal "Parsed didOpen version" 1 p.textDocument.version
    | otherNotif ->
        harness.Fail("Expected DidOpenTextDocument notification", sprintf "%A" otherNotif)
| other ->
    harness.Fail("Expected NotificationMessage", sprintf "%A" other)

// Case 3.5: Malformed JSON Toleration
let malformedJson = "{ broken json"
let caught =
    try
        let _ = parseMessage malformedJson
        false
    with _ ->
        true
harness.Check "Malformed JSON must throw exception or be caught" caught

// ============================================================================
// 4. ResponseAgent (Timeout Expire & Normal Response)
// ============================================================================
open LSP.LanguageServer

// Case 4.1: Expire on timeout returns JsonValue.Null
let shortTimeoutAgent = createResponseAgent 40
let timeoutReply =
    shortTimeoutAgent.PostAndAsyncReply(fun reply -> Request(101, reply))
    |> Async.RunSynchronously
harness.Equal "Timed-out request replies with JsonValue.Null" JsonValue.Null timeoutReply

// Case 4.2: Normal response before timeout returns expected payload
let normalAgent = createResponseAgent 1000
let expectedVal = JsonValue.Record [| "ok", JsonValue.Boolean true |]
let asyncResponse =
    async {
        let replyAsync = normalAgent.PostAndAsyncReply(fun reply -> Request(102, reply))
        do! Async.Sleep 20
        normalAgent.Post(Response(102, expectedVal))
        return! replyAsync
    }
    |> Async.RunSynchronously
harness.Equal "Normal response replies with payload" expectedVal asyncResponse

harness.Summary()
