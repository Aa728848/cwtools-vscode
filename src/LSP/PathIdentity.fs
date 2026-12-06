/// Path identity and containment helpers for the F# language server.
///
/// Two distinct casing conventions exist by design:
/// - OS filesystem paths (`normalize`, `equals`, `isUnderRoot`): fold to uppercase
///   with `/` separators on Windows (matching upstream CWTools), while preserving
///   exact casing on Unix.
/// - Logical Paradox relative paths (`normalizeLogicalPath`): fold to lowercase
///   with `/` separators on all platforms for cross-platform graph/lookup keys.
module PathIdentity

open System

/// Platform semantics are explicit so callers and tests do not depend on the host OS.
type Platform =
    | Windows
    | Unix

let currentPlatform =
    if OperatingSystem.IsWindows() then Windows else Unix

let normalizeFor platform (path: string) =
    if isNull path then nullArg (nameof path)
    match platform with
    | Windows -> path.Replace('\\', '/').ToUpperInvariant()
    | Unix -> path

let normalize path = normalizeFor currentPlatform path

let equalsFor platform left right =
    normalizeFor platform left = normalizeFor platform right

let equals left right = equalsFor currentPlatform left right

/// Normalizes a relative or logical PDX path for case-insensitive graph and lookup keys.
/// Normalizes backslashes to forward slashes, trims whitespace, drops leading slash, and folds to lowercase.
let normalizeLogicalPath (path: string) =
    if isNull path then ""
    else path.Replace('\\', '/').Trim().TrimStart('/').ToLowerInvariant()

let private collapseLexicalPath (value: string) =
    let s = value.Replace('\\', '/')
    if String.IsNullOrWhiteSpace s then
        ""
    else
        let prefix, rest, rooted =
            if s.StartsWith("//", StringComparison.Ordinal) then
                "//", s.Substring(2), true
            elif s.StartsWith("/", StringComparison.Ordinal) then
                "/", s.Substring(1), true
            elif s.Length >= 2 && Char.IsLetter s.[0] && s.[1] = ':' then
                if s.Length >= 3 && s.[2] = '/' then
                    s.Substring(0, 3), s.Substring(3), true
                else
                    s.Substring(0, 2), s.Substring(2), false
            else
                "", s, false

        let stack = System.Collections.Generic.List<string>()
        for seg in rest.Split('/', StringSplitOptions.RemoveEmptyEntries) do
            if seg = "." then ()
            elif seg = ".." then
                if stack.Count > 0 && stack.[stack.Count - 1] <> ".." then
                    stack.RemoveAt(stack.Count - 1)
                elif not rooted then
                    stack.Add("..")
            else
                stack.Add(seg)

        let body = String.Join("/", stack)
        if prefix = "/" then
            if body.Length = 0 then "/" else "/" + body
        elif prefix.EndsWith("/", StringComparison.Ordinal) then
            prefix + body
        elif prefix.Length > 0 then
            if body.Length = 0 then prefix else prefix + "/" + body
        else
            body

/// True when `path` equals `root` or lives under it on a directory boundary.
/// Resolves `.` / `..` segments lexically and unifies slash direction first; case
/// folding follows the platform, so a root never matches a sibling that merely
/// shares a prefix (".../stellaris2") or a `..` traversal escape.
let isUnderRootFor platform (path: string) (root: string) =
    if isNull path then nullArg (nameof path)
    if isNull root then nullArg (nameof root)
    let unifiedPath = collapseLexicalPath path
    let unifiedRoot = collapseLexicalPath root
    if String.IsNullOrWhiteSpace unifiedPath
       || String.IsNullOrWhiteSpace unifiedRoot
       || unifiedRoot = "/" then
        false
    else
        let comparison =
            match platform with
            | Windows -> StringComparison.OrdinalIgnoreCase
            | Unix -> StringComparison.Ordinal
        if unifiedRoot.Length = 3 && unifiedRoot.[1] = ':' && unifiedRoot.[2] = '/' then
            unifiedPath.StartsWith(unifiedRoot, comparison)
        else
            String.Equals(unifiedPath, unifiedRoot, comparison)
            || unifiedPath.StartsWith(unifiedRoot + "/", comparison)

let isUnderRoot path root = isUnderRootFor currentPlatform path root
