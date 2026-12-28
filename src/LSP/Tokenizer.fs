module LSP.Tokenizer

open System
open System.IO
open System.Text

type Header =
    | ContentLength of int
    | EmptyHeader
    | OtherHeader

[<Literal>]
let private MaxContentLengthBytes = 128 * 1024 * 1024

let parseHeader (header: string) : Header =
    let contentLength = "Content-Length:"

    // LSP/HTTP 头部名称大小写不敏感，且冒号后允许零个或多个空白
    if header.StartsWith(contentLength, StringComparison.OrdinalIgnoreCase) then
        let tail = header.Substring(contentLength.Length).Trim()
        let mutable length = 0
        if Int32.TryParse(tail, Globalization.NumberStyles.Integer, Globalization.CultureInfo.InvariantCulture, &length)
           && length >= 0
           && length <= MaxContentLengthBytes then
            ContentLength(length)
        else
            OtherHeader
    elif header = "" then
        EmptyHeader
    else
        OtherHeader

/// Read one header line at the byte level, consuming the trailing `\n` of CRLF.
/// On a seekable stream, a non-`\n` byte after bare `\r` is put back via `Seek(-1L)`
/// safely without splitting multi-byte UTF-8 sequences.
let readLine (client: BinaryReader) : string option =
    let bytes = ResizeArray<byte>(64)

    try
        let mutable endOfLine = false

        while not endOfLine do
            let b = client.ReadByte()

            if b = byte '\n' then
                endOfLine <- true
            elif b = byte '\r' then
                try
                    let peeked = client.ReadByte()
                    if peeked <> byte '\n' then
                        let s = client.BaseStream
                        if s.CanSeek then
                            s.Seek(-1L, SeekOrigin.Current) |> ignore
                with :? EndOfStreamException -> ()
                endOfLine <- true
            else
                bytes.Add(b)

        Some(Encoding.UTF8.GetString(bytes.ToArray()))
    with :? EndOfStreamException ->
        if bytes.Count > 0 then Some(Encoding.UTF8.GetString(bytes.ToArray())) else None

/// Read exactly `byteLength` bytes of UTF-8 body text.
let readLength (byteLength: int, client: BinaryReader) : string =
    if byteLength <= 0 then ""
    else
        let bytes = client.ReadBytes(byteLength)
        Encoding.UTF8.GetString(bytes)

let tokenize (client: BinaryReader) : seq<string> =
    seq {
        let mutable contentLength = -1
        let mutable endOfInput = false

        while not endOfInput do
            let maybeHeader = readLine client
            let next = Option.map parseHeader maybeHeader

            match next with
            | None -> endOfInput <- true
            | Some(ContentLength l) -> contentLength <- l
            | Some(EmptyHeader) when contentLength > 0 ->
                // Only call readLength when a valid Content-Length header was seen.
                // If contentLength is still -1 the header block was malformed; skip silently.
                yield readLength (contentLength, client)
                contentLength <- -1   // reset so a stray empty line doesn't re-trigger
            | Some(EmptyHeader) ->
                ()   // malformed — no Content-Length seen; ignore
            | _ -> ()
    }
