import {defenseSelect, DEFENSIVE_CANDIDATE, type DefenseAsset} from "./shadow-candidate-rules.ts";
import {dailyBarIsComplete, earliestLegalNyseOpen, isNyseSession, nextNyseSession} from "./market-calendar.ts";

export const defensiveTickers = ["TQQQ", ...DEFENSIVE_CANDIDATE.assets] as const;
type Ticker = typeof defensiveTickers[number];
type Prices = Readonly<Record<Ticker, number>>;
type Weights = Readonly<Record<Ticker | "CASH", number>>;

export type DefensiveCapture = {
  date: string;
  observedAt: string;
  sourceSha: string;
  priceHash: string;
  vs13Target: number;
  opens: Prices;
  closes: Prices;
  expectedDates: readonly string[];
  signalHistory: Parameters<typeof defenseSelect>[1];
  previousClosesVerified: Prices | null;
  corporateActionsVerified: boolean;
};

export type DefensiveObservation = {
  version: typeof DEFENSIVE_CANDIDATE.version;
  date: string;
  observedAt: string;
  sourceSha: string;
  priceHash: string;
  closes: Prices;
  shares: Prices;
  cash: number;
  equity: number;
  fee: number;
  orders: number;
  selected: DefenseAsset | null;
  target: Weights;
  pending: Weights | null;
  brokerOrderAllowed: false;
};

function eachTicker(map: (ticker: Ticker) => number): Record<Ticker, number> {
  return Object.fromEntries(defensiveTickers.map(ticker => [ticker, map(ticker)])) as Record<Ticker, number>;
}

function positive(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}

function markAtOpen(shares: Prices, cash: number, opens: Prices, target: Weights) {
  const feeFraction = 8 / 10_000;
  const marked = eachTicker(ticker => shares[ticker] * opens[ticker]);
  const gross = cash + defensiveTickers.reduce((sum, ticker) => sum + marked[ticker], 0);
  let net = gross;
  for (let step = 0; step < 12; step++) {
    const turnover = defensiveTickers.reduce((sum, ticker) => sum + Math.abs(net * target[ticker] - marked[ticker]), 0);
    net = gross - feeFraction * turnover;
  }
  const traded = defensiveTickers.filter(ticker => Math.abs(net * target[ticker] - marked[ticker]) > 1e-10);
  return {
    shares: eachTicker(ticker => net * target[ticker] / opens[ticker]),
    cash: net * target.CASH,
    fee: gross - net,
    orders: traded.length,
  };
}

/** The ingestion caller must attest a genuine capture timestamp, provider inputs,
 * frozen VS13 source and corporate-action review. This function only models fills. */
export function observeDefensive(
  prior: readonly DefensiveObservation[], capture: DefensiveCapture, activatedAt: string, now: string,
): readonly DefensiveObservation[] {
  const {date, observedAt, sourceSha, priceHash} = capture;
  const capturedTime = Date.parse(observedAt);
  const nowTime = Date.parse(now);
  const activationTime = Date.parse(activatedAt);
  const validTimes = [capturedTime, nowTime, activationTime].every(Number.isFinite);
  if (!validTimes || capturedTime < activationTime || capturedTime > nowTime ||
      !isNyseSession(date) || !dailyBarIsComplete(date, observedAt, 15) ||
      earliestLegalNyseOpen(date, observedAt) !== nextNyseSession(date) ||
      !/^[a-f0-9]{40}$/.test(sourceSha) || !/^[a-f0-9]{64}$/.test(priceHash)) {
    throw new Error("Invalid or nonprospective defensive observation");
  }
  const existing = prior.find(row => row.date === date);
  if (existing) {
    if (existing.sourceSha === sourceSha && existing.priceHash === priceHash) return prior;
    throw new Error("Observed date conflict");
  }
  if (earliestLegalNyseOpen(date, now) !== nextNyseSession(date) || nowTime - capturedTime > 5 * 60 * 1000) {
    throw new Error("Observation must be captured prospectively before next open");
  }
  if (capture.corporateActionsVerified !== true || capture.expectedDates.at(-1) !== date ||
      defensiveTickers.some(ticker => !positive(capture.opens[ticker]) || !positive(capture.closes[ticker]))) {
    throw new Error("Incomplete price capture or corporate-action review");
  }
  const old = prior.at(-1);
  if (old && (date !== nextNyseSession(old.date) ||
      defensiveTickers.some(ticker => capture.previousClosesVerified?.[ticker] !== old.closes[ticker]))) {
    throw new Error("Gap or corporate-action review required");
  }
  const decision = defenseSelect(capture.expectedDates, capture.signalHistory, old?.selected ?? null, capture.vs13Target);
  const sparse = decision.allocation as Partial<Weights>;
  const target = {...eachTicker(ticker => sparse[ticker] ?? 0), CASH: sparse.CASH ?? 0};
  const changed = !old || target.CASH !== old.target.CASH ||
    defensiveTickers.some(ticker => target[ticker] !== old.target[ticker]);
  const before = {shares: old?.shares ?? eachTicker(() => 0), cash: old?.cash ?? 100, fee: 0, orders: 0};
  const position = old?.pending ? markAtOpen(before.shares, before.cash, capture.opens, old.pending) : before;
  const equity = position.cash +
    defensiveTickers.reduce((sum, ticker) => sum + position.shares[ticker] * capture.closes[ticker], 0);
  if (!positive(equity)) throw new Error("Invalid defensive NAV");
  return [...prior, {
    version: DEFENSIVE_CANDIDATE.version, date, observedAt, sourceSha, priceHash,
    closes: {...capture.closes}, ...position, equity, selected: decision.selection,
    target, pending: changed ? target : null, brokerOrderAllowed: false,
  }];
}
