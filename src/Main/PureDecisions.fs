namespace Main

module CompletionFallbackPolicy =
    /// Validation runs under the shared game-state read lock, so its activity alone
    /// must not suppress completion. Only a writer or a bounded heavy-path window
    /// requires the immediate fallback.
    let shouldUseImmediateFallback writerBusy heavyPathWindow =
        writerBusy || heavyPathWindow

    /// Returning an empty list is safe only while the game-state writer is active.
    /// A long-running validation must allow the normal completion request through
    /// when no stale result is available.
    let canReturnEmptyFallback writerBusy =
        writerBusy

module PdxFragmentValidation =
    /// Run fallback syntax recovery only when the complete CKParser parse failed.
    let collectWhenParseFails parseSucceeded empty collect =
        if parseSucceeded then empty else collect ()

module IdleMemoryTrim =
    /// Edits and revalidation leave several gigabytes of garbage that the runtime keeps
    /// committed. Returning it needs a blocking collection, so wait until the user has paused.
    let quietPeriodMs = 30_000L

    /// Allocation volume that makes a collection worthwhile.
    let minAllocatedBytes = 1024L * 1024L * 1024L

    let shouldTrim clientIdleMs backgroundBusy allocatedSinceLastTrim =
        not backgroundBusy
        && clientIdleMs >= quietPeriodMs
        && allocatedSinceLastTrim >= minAllocatedBytes
