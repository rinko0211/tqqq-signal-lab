# Isolated Shadow candidate runner

Each call handles one candidate. The runner validates the market session,
realistic OHLCV structure and chronological history before modeling the
next-open transaction and writing to that candidate's local journal.
Defensive also checks the frozen VS13 record, common adjusted history for
all five reserve ETFs and same-date corporate-action review. Shannon only
requires TQQQ. Missing reserve data cannot affect Shannon or the deployed
nine-series cohort. Preview uses the same calculations without state writes.

The tests use synthetic inputs and disposable state. Preview and append are
programmatic research modes, with no published workflow or data writer.
The market input is a trust boundary. Schema checks and a content digest
do not authenticate the source. Runtime integration needs an authenticated
capture path that maps publication time and frozen VS13 evidence from the
authoritative ledger. It must provide adjusted reserve histories and
same-date issuer split/distribution evidence. The existing Nasdaq data
parser exposes adjusted close as close, which does not satisfy that input.
The runner stops on unresolved action coverage or a session gap. An action
settlement/recovery policy and a durable isolated deployment remain to be
validated before enabling the candidate schedules.

Acceptance after an actual capture: run Preview first, verify the input
bytes and source time, then exercise the append in an isolated durable
environment. Verify the first future observation and subsequent eligible
open from the stored evidence. This PR records no market observations.
