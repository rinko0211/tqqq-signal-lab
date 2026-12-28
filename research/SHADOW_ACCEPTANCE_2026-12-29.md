# Shadow candidate acceptance, 2026-12-29

The candidate paper simulator now models the previous day's Defensive target
at the next genuine opening mark. Holdings drift in shares. The current close
sets the next session's pending allocation only when the target changes.
Opening fees use 8bp of gross traded notional, including both legs of a
rotation. Each row records the observed date, source commit and price digest,
and has no broker authority.

The local optional ledger writes to separate Shannon and Defensive
directories under a caller-selected workspace. Each append publishes an
immutable record addressed by its previous record's digest, using an atomic
hard link. This allows only one genesis and one successor for a given head.
Exact retries are idempotent. Incorrect predecessor, changed evidence,
missing sessions and damaged chains fail closed. There is no workflow
invocation or public state adapter in this PR. The simulator's caller still
needs to verify the actual data bytes, timestamps and corporate actions,
including distributions and splits. The append API accepts already-validated
candidate records and local storage needs a filesystem with atomic hard
links and directory sync.

Acceptance fixtures are synthetic and do not establish live returns or
source quality. Outstanding deployment dependencies are independently
verified opening histories for the defensive universe, evidence-bearing
prospective input adapters, candidate runner and state lifecycle, no
interference with the ongoing existing cohort exercise, and the first
genuine post-activation observation. Existing workflow and ledger files
are outside this change. This remains a research draft.
