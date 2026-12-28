# Historical reference for all nine frozen strategies

Independent USD research replay, 2017-12-29 through 2026-04-17,
2,085 NYSE closes. The report uses day-t decisions and day-(t+1) opening
execution with 8bp per traded ETF leg. It uses daily marked holdings and zero
cash yield. VS13, VS12, and VT30 use their pinned frozen targets. The three
Native strategies use the Phase 5 frozen configuration with the existing
signal engine and respective index proxy. Gold50 follows frozen VS13 with
half of the remaining target in GLD. No new Forward series is enrolled.

- TQQQ/QQQ/SPY input is the previously pinned ops-state market-data export
  at 22c74eb6bc25b91f8a8d17d28e04a971f0975f5e.
- GLD and the Native QLD/UPRO/SSO opens and closes were exported from
  Nasdaq's public Historical Quotes. Native and TQQQ/QQQ are price-return
  calculations. GLD uses the verified-format adjusted close mirror
  manisahni/marketdata at b975236072a8f831a57c581ecffa725669838b05,
  using the same-date ratio to adjust Nasdaq's opening mark.
- One date (2026-04-20) has no volume and flat OHLC in both the GLD and SSO
  exports. The table uses one continuous common period ending on the
  preceding session, without filling that date. Derived ETF-model
  estimates are USD pretax with no account or currency translation.

The table is retrospective research. No prospective observations,
strategy records, activation rules, dataset acquisition workflows or
execution state are affected. Market input snapshots remain outside
this source repository.
