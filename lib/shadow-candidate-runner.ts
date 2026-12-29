import {createHash} from "node:crypto";
import {appendShadowCandidate, loadShadowCandidate} from "./shadow-candidate-ledger.ts";
import {DEFENSIVE_CANDIDATE, observeShannon, type ShadowShannonRow} from "./shadow-candidate-rules.ts";
import {defensiveTickers, observeDefensive, type DefensiveObservation} from "./shadow-defensive-observation.ts";
import {dailyBarIsComplete, isNyseSession, nextNyseSession} from "./market-calendar.ts";

type Ticker = typeof defensiveTickers[number];
type DailyBar = {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  adjustedClose?: number;
};

type ReviewedSeries = {
  bars: readonly DailyBar[];
  actionReview: {through: string; status: "CLEAR" | "REVIEW_REQUIRED"};
};

export type ShadowSessionInput = {
  date: string;
  observedAt: string;
  sourceSha: string;
  prices: Partial<Record<Ticker, ReviewedSeries>>;
  vs13?: {version: string; marketDataDate: string; recordedAt: string; targetExposure: number};
};

export type ShadowRun = {
  workspace: string;
  candidate: "shannon" | "defensive";
  activatedAt: string;
  now: string;
  mode: "preview" | "append";
  session: ShadowSessionInput;
};

function positive(n: number | undefined): n is number {
  return typeof n === "number" && Number.isFinite(n) && n > 0;
}

function checkedBars(input: ShadowSessionInput, ticker: Ticker, days: number, adjusted = false) {
  const series = input.prices[ticker];
  const bars = series?.bars.slice(-days);
  if (series?.actionReview?.status !== "CLEAR" || series.actionReview.through !== input.date) {
    throw new Error(`${ticker}: corporate-action review missing or unresolved`);
  }
  if (!bars || bars.length !== days || bars.at(-1)?.date !== input.date) {
    throw new Error(`${ticker}: common session or warm-up history missing`);
  }
  for (const [i, bar] of bars.entries()) {
    if (!isNyseSession(bar.date) || (i > 0 && nextNyseSession(bars[i - 1].date) !== bar.date) ||
        ![bar.open, bar.high, bar.low, bar.close, bar.volume].every(positive) ||
        bar.high < Math.max(bar.open, bar.low, bar.close) || bar.low > Math.min(bar.open, bar.high, bar.close) ||
        (adjusted && !positive(bar.adjustedClose))) {
      throw new Error(`${ticker}: invalid session, OHLCV or adjustment`);
    }
  }
  return bars;
}

function checkedVs13(input: ShadowSessionInput) {
  const {vs13} = input;
  const time = Date.parse(vs13?.recordedAt ?? "");
  if (vs13?.version !== "VS13-v1.0" || vs13.marketDataDate !== input.date ||
      !Number.isFinite(time) || time > Date.parse(input.observedAt) || !dailyBarIsComplete(input.date, vs13.recordedAt, 15) ||
      ![0, 0.25, 0.5, 0.75, 1].includes(vs13.targetExposure)) {
    throw new Error("Frozen VS13 evidence missing, stale or recorded after capture");
  }
  return vs13;
}

function priceDigest(tickers: readonly Ticker[], bars: readonly (readonly DailyBar[])[], target?: number) {
  const evidence = bars.map((series, i) => [tickers[i], series.map(bar => [
    bar.date, bar.open, bar.high, bar.low, bar.close, bar.volume, bar.adjustedClose ?? null,
  ])]);
  return createHash("sha256").update(JSON.stringify([evidence, target ?? null])).digest("hex");
}

function priceByTicker<T>(fn: (ticker: Ticker) => T): Record<Ticker, T> {
  return Object.fromEntries(defensiveTickers.map(ticker => [ticker, fn(ticker)])) as Record<Ticker, T>;
}

/**
 * One paper-only candidate run. The caller supplies the output of a trusted
 * capture adapter. Structural checks and a digest do not authenticate a source.
 * Preview runs the validation and accounting with no state write.
 */
export async function runShadowCandidate(run: ShadowRun) {
  if (run.mode !== "append" && run.mode !== "preview") throw new Error("Unknown shadow run mode");
  const {candidate, workspace, session, activatedAt, now} = run;
  const {date, observedAt, sourceSha} = session;
  const entries = await loadShadowCandidate(workspace, candidate);
  const tqqq = checkedBars(session, "TQQQ", 2);
  const raw = tqqq.at(-1)!;
  let row: ShadowShannonRow | DefensiveObservation | undefined;
  if (candidate === "shannon") {
    const history = entries.map(entry => entry.row as ShadowShannonRow);
    const next = observeShannon(history, {
      date, observedAt, sourceSha, open: raw.open, close: raw.close, priceHash: priceDigest(["TQQQ"], [tqqq]),
    }, activatedAt, now, tqqq[0].close);
    if (next !== history) row = next.at(-1);
  } else {
    const vs13 = checkedVs13(session);
    const all = priceByTicker(ticker => ticker === "TQQQ" ? tqqq : checkedBars(session, ticker, 101, true));
    const expectedDates = all.GLD.map(bar => bar.date);
    const signalHistory = Object.fromEntries(DEFENSIVE_CANDIDATE.assets.map(asset => [
      asset, all[asset].map(bar => ({date: bar.date, close: bar.adjustedClose!})),
    ])) as Parameters<typeof observeDefensive>[1]["signalHistory"];
    const history = entries.map(entry => entry.row as DefensiveObservation);
    const next = observeDefensive(history, {
      date, observedAt, sourceSha, priceHash: priceDigest(defensiveTickers, defensiveTickers.map(ticker => all[ticker]), vs13.targetExposure),
      vs13Target: vs13.targetExposure, expectedDates, signalHistory, corporateActionsVerified: true,
      opens: priceByTicker(ticker => all[ticker].at(-1)!.open),
      closes: priceByTicker(ticker => all[ticker].at(-1)!.close),
      previousClosesVerified: priceByTicker(ticker => all[ticker].at(-2)!.close),
    }, activatedAt, now);
    if (next !== history) row = next.at(-1);
  }
  if (!row) return {status: "DUPLICATE" as const, row: null};
  if (run.mode === "preview") return {status: "PREVIEW" as const, row};
  const status = await appendShadowCandidate(workspace, candidate, entries.at(-1)?.digest ?? null, row);
  return {status, row};
}
