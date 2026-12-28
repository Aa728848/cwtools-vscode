/// Core LSP stdio transport, JSON-RPC dispatch, and root reader-writer lock (`gameStateLock`) coordination.
/// Read-only editor requests execute concurrently under read locks (with bounded timeout fallbacks),
/// while model-mutating operations acquire exclusive write access via `enterGameStateWriteLock` or
/// reader-friendly polling (`tryEnterGameStateWriteLock`).
module LSP.LanguageServer

open LSP.Log
open System
open System.Threading
open System.Diagnostics
open System.IO
open System.Text
open FSharp.Data
open Types
open LSP.Json.Ser
open JsonExtensions
open LSP.Locking

let gameStateLock = new ReaderWriterLockSlim()
let mutable completionLockTimeoutMs = 80
let private editorRequestLockTimeoutMs = 500
/// Hard upper bound between transport closure and process exit when the main
/// queue is still inside a synchronous validation/cache writer.
let private transportCloseExitGraceMs = 2_000
/// When the client last sent anything. Lets the server recognise a quiet session.
let mutable private lastClientMessageAtUnixMs = 0L
let clientIdleMs () =
    DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - Volatile.Read(&lastClientMessageAtUnixMs)

let mutable completionImmediateFallback: (CompletionParams -> CompletionList option) option = None
let mutable completionTimeoutFallback: (CompletionParams -> CompletionList option) option = None

// Track writers independently of ReaderWriterLockSlim.IsWriteLockHeld, which
// only reports ownership for the calling thread. The reader thread uses this
// process-wide state to decide whether completion must return a stale fallback
// before dispatching work to the thread pool.
let mutable private gameStateWriterActivityCount = 0

let enterGameStateWriteLock () =
    Interlocked.Increment(&gameStateWriterActivityCount) |> ignore
    try
        gameStateLock.EnterWriteLock()
    with _ ->
        Interlocked.Decrement(&gameStateWriterActivityCount) |> ignore
        reraise ()

/// How long a background cycle may poll for the root writer before it gives up and keeps
/// its work pending. A writer that parks while waiting blocks every concurrent editor
/// read, so cycles that can defer must bound that wait instead of stalling the editor.
let mutable gameStateWriteLockPollBudgetMs = 10000
let private gameStateWriteLockPollIntervalMs = 1

/// Reader-friendly writer acquisition for cycles that may keep their pending state and
/// retry later. Returns false when the budget elapsed without acquiring the lock.
let tryEnterGameStateWriteLock (budgetMs: int) =
    if tryAcquireWriteLockPolling gameStateLock budgetMs gameStateWriteLockPollIntervalMs then
        // Report activity for the real hold only: isGameStateWriteBusy gates the
        // completion fallback, and merely waiting must not degrade completions.
        Interlocked.Increment(&gameStateWriterActivityCount) |> ignore
        true
    else
        false

let exitGameStateWriteLock () =
    try
        gameStateLock.ExitWriteLock()
    finally
        Interlocked.Decrement(&gameStateWriterActivityCount) |> ignore

let isGameStateWriteBusy () = Volatile.Read(&gameStateWriterActivityCount) > 0

// Per-request segment tracing thresholds so a single slow request can be
// attributed to queueing, lock wait, or method execution.
let private traceLogThresholdMs = 500.0
let private traceQueueDepthThreshold = 10
let private traceLockWaitThresholdMs = 100.0

type private RequestTrace =
    { method: string
      receivedAt: int64
      mutable queueAddAt: int64
      mutable dequeuedAt: int64 option
      mutable workerStartAt: int64 option
      timing: RequestExecutionTiming
      mutable responseSentAt: int64 option
      mutable lockKind: string option
      mutable outcome: string
      mutable queueDepth: int
      mutable pendingCount: int }

type private ActiveRequest =
    { trace: RequestTrace
      cancellation: CancellationTokenSource option }

let private activeRequests =
    System.Collections.Concurrent.ConcurrentDictionary<int, ActiveRequest>()

let private timestamp () = Stopwatch.GetTimestamp()

let private elapsedMs (start: int64) (finish: int64) =
    Stopwatch.GetElapsedTime(start, finish).TotalMilliseconds

let private segmentMs startAt endAt =
    match startAt, endAt with
    | Some startTime, Some endTime when endTime >= startTime -> elapsedMs startTime endTime
    | _ -> 0.0

let private runtimeSnapshot () =
    let mutable worker = 0
    let mutable io = 0
    let mutable maxWorker = 0
    let mutable maxIo = 0
    let mutable availWorker = 0
    let mutable availIo = 0
    let mutable minWorker = 0
    let mutable minIo = 0
    ThreadPool.GetMaxThreads(&maxWorker, &maxIo)
    ThreadPool.GetAvailableThreads(&availWorker, &availIo)
    ThreadPool.GetMinThreads(&minWorker, &minIo)
    {| workerThreads = maxWorker - availWorker
       maxWorkerThreads = maxWorker
       minWorkerThreads = minWorker
       availableWorkerThreads = max 0 availWorker
       pendingWorkItems = ThreadPool.PendingWorkItemCount
       readerCount = gameStateLock.CurrentReadCount
       waitingReadCount = gameStateLock.WaitingReadCount
       waitingWriteCount = gameStateLock.WaitingWriteCount
       writerActivityCount = Volatile.Read(&gameStateWriterActivityCount) |}

let private jsonWriteOptions =
    { defaultJsonWriteOptions with
        customWriters =
            [ writeDiagnosticSeverity
              writeInsertTextFormat
              writeCompletionItemKind
              writeDocumentHighlightKind
              writeSymbolKind
              writeMessageType
              writeMarkupKind
              writeHoverContent
              writeTextDocumentSyncKind ] }

let private serializeInitializeResult =
    serializerFactory<InitializeResult> jsonWriteOptions

let private serializeTextEditList =
    serializerFactory<TextEdit list> jsonWriteOptions

let private serializeCompletionList =
    serializerFactory<CompletionList> jsonWriteOptions

let private serializeCompletionListOption = Option.map serializeCompletionList
let private serializeHover = serializerFactory<Hover> jsonWriteOptions
let private serializeHoverOption = Option.map serializeHover

let private serializeCompletionItem =
    serializerFactory<CompletionItem> jsonWriteOptions

let private serializeSignatureHelp =
    serializerFactory<SignatureHelp> jsonWriteOptions

let private serializeSignatureHelpOption = Option.map serializeSignatureHelp

let private serializeLocationList =
    serializerFactory<Location list> jsonWriteOptions

let private serializeDocumentHighlightList =
    serializerFactory<DocumentHighlight list> jsonWriteOptions

let private serializeSymbolInformationList =
    serializerFactory<SymbolInformation list> jsonWriteOptions

let private serializeDocumentSymbolList =
    serializerFactory<DocumentSymbol list> jsonWriteOptions

let private serializeCommandList = serializerFactory<Command list> jsonWriteOptions

let private serializeCodeLensList =
    serializerFactory<CodeLens list> jsonWriteOptions

let private serializeCodeLens = serializerFactory<CodeLens> jsonWriteOptions

let private serializeInlayHintList =
    serializerFactory<InlayHint list> jsonWriteOptions

let private serializeDocumentLinkList =
    serializerFactory<DocumentLink list> jsonWriteOptions

let private serializeDocumentLink = serializerFactory<DocumentLink> jsonWriteOptions

let private serializeWorkspaceEdit =
    serializerFactory<WorkspaceEdit> jsonWriteOptions

let private serializePrepareRenameResult =
    serializerFactory<PrepareRenameResult> jsonWriteOptions

let private serializePrepareRenameResultOption =
    Option.map serializePrepareRenameResult

let private serializeSemanticTokens =
    serializerFactory<SemanticTokens> jsonWriteOptions

let private serializeSemanticTokensDelta =
    serializerFactory<SemanticTokensDelta> jsonWriteOptions

let private serializeSemanticTokensOrDelta (c: Choice<SemanticTokens, SemanticTokensDelta>) : string =
    match c with
    | Choice1Of2 t -> serializeSemanticTokens t
    | Choice2Of2 d -> serializeSemanticTokensDelta d

let private serializeFoldingRangeList = serializerFactory<FoldingRange list> jsonWriteOptions
let private serializeSelectionRangeList = serializerFactory<SelectionRange list> jsonWriteOptions
let private serializeCallHierarchyItemList = serializerFactory<CallHierarchyItem list> jsonWriteOptions
let private serializeCallHierarchyIncomingCallList = serializerFactory<CallHierarchyIncomingCall list> jsonWriteOptions
let private serializeCallHierarchyOutgoingCallList = serializerFactory<CallHierarchyOutgoingCall list> jsonWriteOptions

let private serializePublishDiagnostics =
    serializerFactory<PublishDiagnosticsParams> jsonWriteOptions

let private serializeShowMessage =
    serializerFactory<ShowMessageParams> jsonWriteOptions

let private serializeApplyWorkspaceEdit =
    serializerFactory<ApplyWorkspaceEditParams> jsonWriteOptions

let private serializeLogMessageParams =
    serializerFactory<LogMessageParams> jsonWriteOptions

let private serializeExecuteCommandResponse =
    serializerFactory<ExecuteCommandResponse> jsonWriteOptions

let private serializeExecuteCommandResponseOption =
    Option.map serializeExecuteCommandResponse

let private serializeShutdownResponse =
    serializerFactory<int option> jsonWriteOptions

type msg =
    | Request of int * AsyncReplyChannel<JsonValue>
    | Response of int * JsonValue
    | Expire of int  // clean up timed-out pending requests

/// Monotonically increasing request ID - safe under concurrent calls.
let private requestIdCounter = ref 0
let private nextRequestId () = System.Threading.Interlocked.Increment(requestIdCounter)

/// Pending-request timeout (ms). If the client doesn't respond within this,
/// we drop the channel to prevent the Map from growing without bound.
let private requestTimeoutMs = 30_000

let createResponseAgent (timeoutMs: int) =
    MailboxProcessor.Start(fun agent ->
        let rec loop (state: Map<int, AsyncReplyChannel<JsonValue>>) =
            async {
                let! msg = agent.Receive()

                match msg with
                | Request(id, reply) ->
                    // Schedule an expiry message so stale channels get cleaned up.
                    if timeoutMs > 0 then
                        Async.Start(
                            async {
                                do! Async.Sleep timeoutMs
                                agent.Post(Expire id)
                            })
                    return! loop (state |> Map.add id reply)
                | Response(id, value) ->
                    match state |> Map.tryFind id with
                    | Some reply -> reply.Reply(value)
                    | None -> eprintfn $"Unexpected response %i{id}"
                    return! loop (state |> Map.remove id)
                | Expire id ->
                    match state |> Map.tryFind id with
                    | Some reply ->
                        eprintfn $"Request %i{id} timed out waiting for client response"
                        reply.Reply(JsonValue.Null)
                    | None -> ()
                    return! loop (state |> Map.remove id)
            }

        loop Map.empty)

let responseAgent = createResponseAgent requestTimeoutMs

let monitor = Lock()

let private writeClient (client: BinaryWriter, messageText: string) =
    let messageBytes = Encoding.UTF8.GetBytes(messageText)
    let headerText = $"Content-Length: %d{messageBytes.Length}\r\n\r\n"
    let headerBytes = Encoding.UTF8.GetBytes(headerText)

    monitor.Enter()

    try
        client.Write(headerBytes)
        client.Write(messageBytes)
    finally
        monitor.Exit()

let respond (client: BinaryWriter, requestId: int, jsonText: string) =
    let messageText = $"""{{"id":%d{requestId},"result":%s{jsonText}}}"""
    writeClient (client, messageText)

let private notifyClient (client: BinaryWriter, method: string, jsonText: string) =
    let messageText = $"""{{"method":"%s{method}","params":%s{jsonText}}}"""
    writeClient (client, messageText)

let private requestClient (client: BinaryWriter, id: int, method: string, jsonText: string) =
    async {
        let reply =
            responseAgent.PostAndAsyncReply(fun replyChannel -> Request(id, replyChannel))

        let messageText =
            $"""{{"id":%d{id},"method":"%s{method}", "params":%s{jsonText}}}"""

        writeClient (client, messageText)
        return! reply
    }

let private monitorLog send category message =
    try
        let json =
            JsonValue.Record
                [| "category", JsonValue.String category
                   "message", JsonValue.String message
                   "timestamp", JsonValue.String(DateTime.Now.ToString("HH:mm:ss")) |]

        notifyClient (send, "monitorLog", json.ToString(JsonSaveOptions.DisableFormatting))
    with _ -> ()

let private logRequestTrace send id (trace: RequestTrace) =
    let finish = trace.responseSentAt |> Option.defaultWith timestamp
    let totalMs = elapsedMs trace.receivedAt finish
    let queueMs = elapsedMs trace.receivedAt trace.queueAddAt
    let processQueueMs = segmentMs (Some trace.queueAddAt) trace.dequeuedAt
    let workerWaitMs = segmentMs trace.dequeuedAt trace.workerStartAt
    let lockWaitMs = segmentMs trace.workerStartAt trace.timing.lockWaitEndAt
    let executionSegments = requestExecutionSegments elapsedMs trace.timing
    let methodMs = executionSegments.methodDuration |> Option.defaultValue 0.0
    let fallbackMs = executionSegments.fallbackDuration |> Option.defaultValue 0.0
    let responseStartAt =
        trace.timing.fallbackEndAt
        |> Option.orElse trace.timing.methodEndAt
    let responseMs = segmentMs responseStartAt trace.responseSentAt

    let shouldLog =
        totalMs >= traceLogThresholdMs
        || trace.queueDepth >= traceQueueDepthThreshold
        || lockWaitMs >= traceLockWaitThresholdMs
        || trace.outcome <> "success"

    if shouldLog then
        let snapshot = runtimeSnapshot ()

        let payload =
            JsonValue.Record
                [| "id", JsonValue.Number(decimal id)
                   "method", JsonValue.String trace.method
                   "totalMs", JsonValue.Number(decimal totalMs)
                   "queueMs", JsonValue.Number(decimal queueMs)
                   "processQueueMs", JsonValue.Number(decimal processQueueMs)
                   "workerWaitMs", JsonValue.Number(decimal workerWaitMs)
                   "lockWaitMs", JsonValue.Number(decimal lockWaitMs)
                   "methodMs", JsonValue.Number(decimal methodMs)
                   "fallbackMs", JsonValue.Number(decimal fallbackMs)
                   "responseMs", JsonValue.Number(decimal responseMs)
                   "lockKind", JsonValue.String(trace.lockKind |> Option.defaultValue "none")
                   "lockAcquired",
                        (match trace.timing.lockAcquired with
                         | Some value -> JsonValue.Boolean value
                         | None -> JsonValue.Null)
                   "outcome", JsonValue.String trace.outcome
                   "queueDepth", JsonValue.Number(decimal trace.queueDepth)
                   "pendingCount", JsonValue.Number(decimal trace.pendingCount)
                   "workerThreads", JsonValue.Number(decimal snapshot.workerThreads)
                   "maxWorkerThreads", JsonValue.Number(decimal snapshot.maxWorkerThreads)
                   "minWorkerThreads", JsonValue.Number(decimal snapshot.minWorkerThreads)
                   "availableWorkerThreads", JsonValue.Number(decimal snapshot.availableWorkerThreads)
                   "pendingWorkItems", JsonValue.Number(decimal snapshot.pendingWorkItems)
                   "readerCount", JsonValue.Number(decimal snapshot.readerCount)
                   "waitingReadCount", JsonValue.Number(decimal snapshot.waitingReadCount)
                   "waitingWriteCount", JsonValue.Number(decimal snapshot.waitingWriteCount)
                   "writerActivityCount", JsonValue.Number(decimal snapshot.writerActivityCount) |]

        monitorLog send "RequestTrace" (payload.ToString(JsonSaveOptions.DisableFormatting))

let private finishRequestTrace (send: BinaryWriter) (id: int) (outcome: string) =
    match activeRequests.TryRemove id with
    | true, active ->
        active.trace.outcome <- outcome
        if active.trace.responseSentAt.IsNone then active.trace.responseSentAt <- Some(timestamp ())
        logRequestTrace send id active.trace
        active.cancellation |> Option.iter (fun cts -> cts.Dispose())
    | _ -> ()

let private thenMap (f: 'A -> 'B) (result: Async<'A>) : Async<'B> =
    async {
        let! a = result
        return f a
    }

type private RequestResult =
    | ResponsePayload of string
    | RequestCancelled

let private thenPayload = thenMap ResponsePayload

let private notExit (message: Parser.Message) =
    match message with
    | Parser.NotificationMessage("exit", _) -> false
    | _ -> true

let readMessages (receive: BinaryReader) : seq<Parser.Message> =
    let tokens = Tokenizer.tokenize receive
    let parse = Seq.map Parser.parseMessage tokens
    Seq.takeWhile notExit parse

type RealClient(send: BinaryWriter) =
    interface ILanguageClient with
        member this.LogMessage(p: LogMessageParams) : unit =
            let json = serializeLogMessageParams p
            notifyClient (send, "window/logMessage", json)

        member this.PublishDiagnostics(p: PublishDiagnosticsParams) : unit =
            let json = serializePublishDiagnostics p
            notifyClient (send, "textDocument/publishDiagnostics", json)

        member this.ShowMessage(p: ShowMessageParams) : unit =
            let json = serializeShowMessage p
            notifyClient (send, "window/showMessage", json)

        member this.CustomNotification(method: string, json: JsonValue) : unit =
            let jsonString = json.ToString(JsonSaveOptions.DisableFormatting)
            notifyClient (send, method, jsonString)

        member this.ApplyWorkspaceEdit(p: ApplyWorkspaceEditParams) : Async<JsonValue> =
            async {
                let json = serializeApplyWorkspaceEdit p
                let id = nextRequestId ()
                return! requestClient (send, id, "workspace/applyEdit", json)
            }

        member this.CustomRequest(method: string, json: string) : Async<JsonValue> =
            async {
                let id = nextRequestId ()
                return! requestClient (send, id, method, json)
            }


type private ReadLockFallback =
    { timeoutMs: int
      getResult: unit -> RequestResult option }

type private PendingTask =
    | ProcessNotification of method: string * task: Async<unit> * needsWriteLock: bool
    | ProcessLockFreeRequest of id: int * task: Async<RequestResult> * cancel: CancellationTokenSource
    | ProcessRequest of
        id: int *
        task: Async<RequestResult> *
        cancel: CancellationTokenSource *
        isReadOnly: bool *
        lockFallback: ReadLockFallback option
    | Quit

let connect (serverFactory: ILanguageClient -> ILanguageServer, receive: BinaryReader, send: BinaryWriter) =
    let server = serverFactory (RealClient(send))

    /// Returns (serialisedResponseTask, isReadOnly).
    /// isReadOnly = true  -> safe to run concurrently with other reads, holding gameStateLock in read mode.
    /// isReadOnly = false -> runs exclusively under gameStateLock in write mode, except requests explicitly
    ///                       routed to ProcessLockFreeRequest below (Shutdown, FoldingRanges,
    ///                       and cwtools.ai.getValidationStatus).
    let processRequest (request: Request) : Async<RequestResult> * bool =
        match request with
        | Initialize(p)         -> server.Initialize(p) |> thenMap serializeInitializeResult |> thenPayload, false
        | Shutdown              -> server.Shutdown()     |> thenMap serializeShutdownResponse |> thenPayload, false
        | WillSaveWaitUntilTextDocument(p) ->
            server.WillSaveWaitUntilTextDocument(p) |> thenMap serializeTextEditList |> thenPayload, false
        // - Read-only requests (concurrent execution) -
        | Completion(p)         -> server.Completion(p)          |> thenMap (serializeCompletionListOption >> Option.defaultValue "null" >> ResponsePayload), true
        | Hover(p)              -> server.Hover(p)               |> thenMap serializeHoverOption |> thenMap (Option.defaultValue "null") |> thenPayload, true
        | ResolveCompletionItem(p) -> server.ResolveCompletionItem(p) |> thenMap serializeCompletionItem |> thenPayload,    true
        | SignatureHelp(p)      -> server.SignatureHelp(p)        |> thenMap serializeSignatureHelpOption |> thenMap (Option.defaultValue "null") |> thenPayload, true
        | GotoDefinition(p)     -> server.GotoDefinition(p)      |> thenMap serializeLocationList |> thenPayload,           true
        | FindReferences(p)     -> server.FindReferences(p)      |> thenMap serializeLocationList |> thenPayload,           true
        | DocumentHighlight(p)  -> server.DocumentHighlight(p)   |> thenMap serializeDocumentHighlightList |> thenPayload,  true
        | DocumentSymbols(p)    -> server.DocumentSymbols(p)     |> thenMap serializeDocumentSymbolList |> thenPayload,     true
        | WorkspaceSymbols(p)   -> server.WorkspaceSymbols(p)    |> thenMap serializeSymbolInformationList |> thenPayload,  true
        | CodeLens(p)           -> server.CodeLens(p)            |> thenMap serializeCodeLensList |> thenPayload,           true
        | ResolveCodeLens(p)    -> server.ResolveCodeLens(p)     |> thenMap serializeCodeLens |> thenPayload,               true
        | InlayHint(p)          -> server.InlayHint(p)           |> thenMap serializeInlayHintList |> thenPayload,          true
        | DocumentLink(p)       -> server.DocumentLink(p)        |> thenMap serializeDocumentLinkList |> thenPayload,       true
        | ResolveDocumentLink(p)-> server.ResolveDocumentLink(p) |> thenMap serializeDocumentLink |> thenPayload,           true
        | SemanticTokensFull(p) ->
            server.SemanticTokensFull(p)
            |> thenMap (function
                | Some tokens -> ResponsePayload (serializeSemanticTokens tokens)
                | None -> RequestCancelled), true
        | SemanticTokensFullDelta(p) ->
            server.SemanticTokensFullDelta(p)
            |> thenMap (function
                | Some tokensOrDelta -> ResponsePayload (serializeSemanticTokensOrDelta tokensOrDelta)
                | None -> RequestCancelled), true
        | FoldingRanges(p)      -> server.FoldingRanges(p)       |> thenMap serializeFoldingRangeList |> thenPayload, true
        | SelectionRanges(p)    -> server.SelectionRanges(p)     |> thenMap serializeSelectionRangeList |> thenPayload, true
        | PrepareCallHierarchy(p) -> server.PrepareCallHierarchy(p) |> thenMap serializeCallHierarchyItemList |> thenPayload, true
        | CallHierarchyIncomingCalls(p) -> server.CallHierarchyIncomingCalls(p) |> thenMap serializeCallHierarchyIncomingCallList |> thenPayload, true
        | CallHierarchyOutgoingCalls(p) -> server.CallHierarchyOutgoingCalls(p) |> thenMap serializeCallHierarchyOutgoingCallList |> thenPayload, true
        // CodeActions reads game state but result doesn't mutate; treat as read-only
        | CodeActions(p)        -> server.CodeActions(p)         |> thenMap serializeCommandList |> thenPayload,            true
        // ExecuteCommand: split into read-only (query/info) and write (etc.)
        | ExecuteCommand(p) ->
            server.ExecuteCommand p |> thenMap (serializeExecuteCommandResponseOption >> Option.defaultValue "null" >> ResponsePayload), Commands.isReadOnly p.command


        // - Write / formatting (PrepareRename stays read-only with a read-lock fallback) -
        | DocumentFormatting(p)     -> server.DocumentFormatting(p)     |> thenMap serializeTextEditList |> thenPayload, false
        | DocumentRangeFormatting(p)-> server.DocumentRangeFormatting(p)|> thenMap serializeTextEditList |> thenPayload, false
        | DocumentOnTypeFormatting(p)->server.DocumentOnTypeFormatting(p)|> thenMap serializeTextEditList |> thenPayload, false
        | PrepareRename(p)          -> server.PrepareRename(p)          |> thenMap serializePrepareRenameResultOption |> thenMap (Option.defaultValue "null") |> thenPayload, true
        | Rename(p)                 -> server.Rename(p)                 |> thenMap serializeWorkspaceEdit |> thenPayload, false
        | DidChangeWorkspaceFolders(p) -> server.DidChangeWorkspaceFolders(p) |> thenMap (fun () -> ResponsePayload "null"), false

    let processNotification (n: Notification) : Async<unit> * bool =
        match n with
        // DidChangeConfiguration mutates shared model state -> needs the exclusive Write Lock.
        // Initialized only completes a handshake (its body is a no-op), so it must not take a
        // writer: a queued writer blocks every concurrent editor read.
        | Initialized            -> server.Initialized(), false
        | DidChangeConfiguration(p) -> server.DidChangeConfiguration(p), true
        // Remaining notifications do not take the dispatcher's exclusive write lock up front;
        // each handler coordinates thread-safe state (DocumentStore/MailboxProcessor) or uses
        // reader-friendly polling locks internally where needed.
        | DidOpenTextDocument(p)  -> server.DidOpenTextDocument(p), false
        | DidChangeTextDocument(p)-> server.DidChangeTextDocument(p), false
        | WillSaveTextDocument(p) -> server.WillSaveTextDocument(p), false
        | DidSaveTextDocument(p)  -> server.DidSaveTextDocument(p), false
        | DidCloseTextDocument(p) -> server.DidCloseTextDocument(p), false
        | DidChangeWatchedFiles(p)-> server.DidChangeWatchedFiles(p), false
        | DidFocusFile(p)         -> server.DidFocusFile(p), false
        | OtherNotification _     -> async { () }, false
    let processQueue =
        new System.Collections.Concurrent.BlockingCollection<PendingTask>()

    let fixedLockFallback timeoutMs result =
        Some
            { timeoutMs = timeoutMs
              getResult = fun () -> Some result }

    let readLoop () =
        try
            // Read all messages on the main thread
            for m in readMessages receive do
                Volatile.Write(&lastClientMessageAtUnixMs, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds())
                // Process cancellations immediately
                match m with
                | Parser.NotificationMessage("$/cancelRequest", Some json) ->
                    let id = json?id.AsInteger()
                    match activeRequests.TryGetValue id with
                    | true, active ->
                        active.cancellation |> Option.iter (fun cts -> cts.Cancel())
                    | _ -> ()
                // Process other requests on worker thread
                | Parser.NotificationMessage(method, json) ->
                    let n = Parser.parseNotification (method, json)
                    let task, needsWriteLock = processNotification n
                    processQueue.Add(ProcessNotification(method, task, needsWriteLock))
                | Parser.RequestMessage(id, method, json) ->
                    let parsed = Parser.parseRequest (method, json)
                    let receivedAt = timestamp ()
                    let trace =
                        { method = method
                          receivedAt = receivedAt
                          queueAddAt = receivedAt
                          dequeuedAt = None
                          workerStartAt = None
                          timing = createRequestExecutionTiming ()
                          responseSentAt = None
                          lockKind = None
                          outcome = "pending"
                          queueDepth = 0
                          pendingCount = 0 }

                    activeRequests.[id] <- { trace = trace; cancellation = None }

                    let immediateFallback =
                        match parsed with
                        | Completion p ->
                            let fallbackStartAt = timestamp ()
                            let result =
                                completionImmediateFallback
                                |> Option.bind (fun provider -> provider p)
                                |> serializeCompletionListOption
                            if result.IsSome then
                                startFallback fallbackStartAt trace.timing
                                closeFallback (timestamp ()) trace.timing
                            result
                        | _ -> None
                    match immediateFallback with
                    | Some result ->
                        trace.lockKind <- Some "reader-immediate-fallback"
                        respond (send, id, result)
                        trace.responseSentAt <- Some(timestamp ())
                        finishRequestTrace send id "immediate-fallback"
                    | None ->
                        let task, isReadOnly = processRequest parsed
                        // Editor-facing reads must not accumulate behind a long
                        // validation/cache writer. VS Code naturally retries its
                        // background providers; direct navigation gets a bounded
                        // empty response instead of an unbounded loading widget.
                        let lockFallback =
                            match parsed with
                            | Completion p ->
                                Some
                                    { timeoutMs = completionLockTimeoutMs
                                      getResult =
                                        fun () ->
                                            completionTimeoutFallback
                                            |> Option.bind (fun provider -> provider p)
                                            |> serializeCompletionListOption
                                            |> Option.map ResponsePayload }
                            | Hover _
                            | SignatureHelp _
                            | PrepareRename _ ->
                                fixedLockFallback editorRequestLockTimeoutMs (ResponsePayload "null")
                            | GotoDefinition _
                            | FindReferences _
                            | DocumentHighlight _ ->
                                fixedLockFallback editorRequestLockTimeoutMs (ResponsePayload "[]")
                            | DocumentSymbols _
                            | WorkspaceSymbols _
                            | CodeLens _
                            | InlayHint _
                            | DocumentLink _
                            | SelectionRanges _
                            | PrepareCallHierarchy _
                            | CallHierarchyIncomingCalls _
                            | CallHierarchyOutgoingCalls _
                            | CodeActions _ ->
                                fixedLockFallback editorRequestLockTimeoutMs (ResponsePayload "[]")
                            | ResolveCompletionItem item ->
                                fixedLockFallback editorRequestLockTimeoutMs (ResponsePayload (serializeCompletionItem item))
                            | ResolveCodeLens lens ->
                                fixedLockFallback editorRequestLockTimeoutMs (ResponsePayload (serializeCodeLens lens))
                            | ResolveDocumentLink link ->
                                fixedLockFallback editorRequestLockTimeoutMs (ResponsePayload (serializeDocumentLink link))
                            | SemanticTokensFull _
                            | SemanticTokensFullDelta _ ->
                                // Never publish ranges from an older document version.
                                // A prompt cancellation keeps VS Code's shifted tokens
                                // visible and lets it retry after the writer drains.
                                fixedLockFallback completionLockTimeoutMs RequestCancelled
                            | _ -> None
                        let cancel = new CancellationTokenSource()
                        activeRequests.[id] <- { trace = trace; cancellation = Some cancel }
                        // Publish the cancellation source before the work item. A
                        // fast worker must never finish/remove the request before
                        // the reader has made it cancellable.
                        trace.queueAddAt <- timestamp ()
                        trace.queueDepth <- processQueue.Count + 1
                        trace.pendingCount <- activeRequests.Count
                        match parsed with
                        | FoldingRanges _ ->
                            // Folding scans only the current DocumentStore text. It
                            // must remain available while the game model has a writer.
                            processQueue.Add(ProcessLockFreeRequest(id, task, cancel))
                        | ExecuteCommand p when p.command = "cwtools.ai.getValidationStatus" ->
                            // Readiness snapshots use independently synchronized state
                            // and must remain observable while project loading has the writer.
                            processQueue.Add(ProcessLockFreeRequest(id, task, cancel))
                        | Shutdown ->
                            // Shutdown is a lightweight handshake (returns None) and must
                            // respond immediately without waiting behind heavy game-model writers.
                            processQueue.Add(ProcessLockFreeRequest(id, task, cancel))
                        | _ ->
                            processQueue.Add(ProcessRequest(id, task, cancel, isReadOnly, lockFallback))
                | Parser.ResponseMessage(id, result) -> responseAgent.Post(Response(id, result))

        with e ->
            dprintfn $"Exception in read thread {e}"

    Thread(fun () ->
        try
            readLoop ()
        finally
            // A transport exception must terminate the server just like a clean EOF.
            // Queue a graceful quit, but never let the process wait behind a long
            // synchronous validation/cache writer: once the pipe is gone there is
            // no client left to answer. The watchdog is a hard upper bound for a
            // blocked main loop and a no-op when the queue drains normally.
            processQueue.Add(Quit)
            let watchdog = Thread(fun () ->
                Thread.Sleep(transportCloseExitGraceMs)
                Environment.Exit(0))
            watchdog.IsBackground <- true
            watchdog.Start()

    )
        .Start()
    // Process messages on main thread
    let mutable quit = false

    let respondRequestError id code message =
        // 错误消息可能含反斜杠（如 Windows 路径）、引号或换行，必须按 JSON 字符串转义
        let escapedMessage = LSP.Json.Ser.escapeStr message
        let errText = $"""{{"id":%d{id},"error":{{"code":%d{code},"message":%s{escapedMessage}}}}}"""
        writeClient (send, errText)

    // Removing the trace is the atomic terminal gate. Worker bodies and async
    // continuations may race, but only the winner sends, disposes, and finalizes.
    let terminalizeRequest (id: int) cause =
        tryTerminalizeRequest
            (fun () ->
                match activeRequests.TryRemove id with
                | true, active -> Some active
                | _ -> None)
            (fun active decision ->
                try
                    try
                        match decision.response with
                        | RequestTerminalResponse.Result result -> respond (send, id, result)
                        | RequestTerminalResponse.Error(code, message) -> respondRequestError id code message
                    finally
                        active.trace.responseSentAt <- Some(timestamp ())
                        active.trace.outcome <- decision.outcome
                        logRequestTrace send id active.trace
                finally
                    active.cancellation |> Option.iter (fun cts -> cts.Dispose()))
            cause
        |> ignore

    let startLockFreeRequest
        (id: int)
        (task: Async<RequestResult>)
        (cancel: CancellationTokenSource)
        =
        let workflow =
            async {
                let mutable traceRef = None
                match activeRequests.TryGetValue id with
                | true, active ->
                    active.trace.workerStartAt <- Some(timestamp ())
                    active.trace.lockKind <- Some "lock-free"
                    traceRef <- Some active.trace
                | _ -> ()

                if not cancel.IsCancellationRequested then
                    traceRef |> Option.iter (fun t -> markLockAcquired (timestamp ()) t.timing)
                    let! result =
                        async {
                            try
                                return! task
                            finally
                                traceRef |> Option.iter (fun t -> closeMethod (timestamp ()) t.timing)
                        }
                    match result with
                    | ResponsePayload payload -> terminalizeRequest id (RequestTerminalCause.Success payload)
                    | RequestCancelled -> terminalizeRequest id RequestTerminalCause.Cancelled
                else
                    terminalizeRequest id RequestTerminalCause.Cancelled
            }

        Async.StartWithContinuations(
            workflow,
            (fun () -> ()),
            (fun error ->
                terminalizeRequest id RequestTerminalCause.Exception
                dprintfn $"Unhandled lock-free request failure %d{id}: %O{error}"),
            (fun _ -> terminalizeRequest id RequestTerminalCause.Cancelled),
            cancel.Token
        )

    // Helper: run a read-only task concurrently on the .NET thread pool,
    // acquiring a shared read lock so concurrent writes are properly blocked.
    let startReadOnlyRequest
        (id: int)
        (task: Async<RequestResult>)
        (cancel: CancellationTokenSource)
        (lockFallback: ReadLockFallback option)
        =
        let run () =
            let mutable traceRef = None
            try
                match activeRequests.TryGetValue id with
                | true, active ->
                    active.trace.workerStartAt <- Some(timestamp ())
                    active.trace.lockKind <- (if lockFallback.IsSome then Some "read-fallback" else Some "read")
                    traceRef <- Some active.trace
                | _ -> ()

                let timeoutMs = lockFallback |> Option.map (fun fallback -> fallback.timeoutMs)
                let timing =
                    traceRef
                    |> Option.map (fun trace -> trace.timing)
                    |> Option.defaultWith createRequestExecutionTiming
                let lockResult =
                    runTracedReadLocked gameStateLock timeoutMs cancel.Token timestamp timing task

                match lockResult with
                | Acquired result when not cancel.IsCancellationRequested ->
                    match result with
                    | RequestCancelled -> terminalizeRequest id RequestTerminalCause.Cancelled
                    | ResponsePayload response -> terminalizeRequest id (RequestTerminalCause.Success response)
                | TimedOut when not cancel.IsCancellationRequested ->
                    traceRef |> Option.iter (fun t -> startFallback (timestamp ()) t.timing)
                    let fallbackResult =
                        try
                            lockFallback |> Option.bind (fun fallback -> fallback.getResult ())
                        finally
                            traceRef |> Option.iter (fun t -> closeFallback (timestamp ()) t.timing)
                    match fallbackResult with
                    | Some RequestCancelled -> terminalizeRequest id RequestTerminalCause.Cancelled
                    | Some (ResponsePayload response) -> terminalizeRequest id (RequestTerminalCause.Success response)
                    | None -> terminalizeRequest id (RequestTerminalCause.Success "null")
                | _ ->
                    terminalizeRequest id RequestTerminalCause.Cancelled
            with
            | :? OperationCanceledException ->
                terminalizeRequest id RequestTerminalCause.Cancelled
            | :? System.TimeoutException ->
                terminalizeRequest id RequestTerminalCause.Timeout
            | error ->
                terminalizeRequest id RequestTerminalCause.Exception
                dprintfn $"Unhandled read request failure %d{id}: %O{error}"

        System.Threading.Tasks.Task.Run(Action run) |> ignore

    // Helper: run a write-class task serially, acquiring an exclusive write lock.
    // Any in-flight read-only requests will finish before the lock is granted.
    let runWriteRequest (id: int) (task: Async<RequestResult>) (cancel: CancellationTokenSource) =
        let mutable traceRef = None
        match activeRequests.TryGetValue id with
        | true, active ->
            active.trace.lockKind <- Some "write"
            traceRef <- Some active.trace
        | _ -> ()

        let tracedTask =
            async {
                try
                    let! result = task
                    match result with
                    | ResponsePayload payload -> return Some payload
                    | RequestCancelled -> return None
                finally
                    traceRef |> Option.iter (fun t -> closeMethod (timestamp ()) t.timing)
            }

        let cause =
            runWriteRequestTerminal
                (fun () ->
                    // Never park in the writer-waiting state: a parked writer blocks every
                    // concurrent editor read, so a writer that stays busy past the budget
                    // becomes a bounded timeout instead of a multi-second freeze.
                    if not (tryEnterGameStateWriteLock gameStateWriteLockPollBudgetMs) then
                        raise (System.TimeoutException("root writer busy"))
                    traceRef |> Option.iter (fun t -> markLockAcquired (timestamp ()) t.timing))
                exitGameStateWriteLock
                cancel.Token
                tracedTask

        terminalizeRequest id cause

    // A model-mutating notification must not be dropped, and parking a writer would block
    // every concurrent editor read. Re-queue it instead: the mailbox stays free and the
    // notification is applied as soon as the current readers release the root writer.
    let notificationRequeueDelayMs = 250
    let mutable notificationRequeueAttempts = 0

    let requeueNotification (method: string) (item: PendingTask) =
        notificationRequeueAttempts <- notificationRequeueAttempts + 1
        if notificationRequeueAttempts = 1 || notificationRequeueAttempts % 40 = 0 then
            dprintfn
                $"Deferring notification {method}: root writer busy (attempt={notificationRequeueAttempts})"
        System.Threading.Tasks.Task.Run(fun () ->
            Thread.Sleep notificationRequeueDelayMs
            processQueue.Add item)
        |> ignore

    while not quit do
        match processQueue.Take() with
        | Quit -> quit <- true
        | ProcessNotification(method, task, true (* needsWriteLock *)) ->
            if tryEnterGameStateWriteLock gameStateWriteLockPollBudgetMs then
                notificationRequeueAttempts <- 0
                try
                    Async.RunSynchronously(task)
                finally
                    exitGameStateWriteLock ()
            else
                requeueNotification method (ProcessNotification(method, task, true))
        | ProcessNotification(_, task, false (* no lock needed *)) ->
            Async.RunSynchronously(task)
        | ProcessLockFreeRequest(id, task, cancel) ->
            match activeRequests.TryGetValue id with
            | true, active -> active.trace.dequeuedAt <- Some(timestamp ())
            | _ -> ()
            startLockFreeRequest id task cancel
        | ProcessRequest(id, task, cancel, true (* isReadOnly *), lockFallback) ->
            match activeRequests.TryGetValue id with
            | true, active -> active.trace.dequeuedAt <- Some(timestamp ())
            | _ -> ()
            startReadOnlyRequest id task cancel lockFallback
        | ProcessRequest(id, task, cancel, false (* isWrite    *), _) ->
            match activeRequests.TryGetValue id with
            | true, active ->
                let dequeuedAt = timestamp ()
                active.trace.dequeuedAt <- Some dequeuedAt
                active.trace.workerStartAt <- Some dequeuedAt
            | _ -> ()
            runWriteRequest id task cancel

    Environment.Exit(0)  // normal shutdown - allows finalizers to run
