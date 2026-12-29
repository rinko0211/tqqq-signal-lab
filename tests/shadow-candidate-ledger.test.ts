import assert from "node:assert/strict";
import {mkdtemp, readFile, rm, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import test from "node:test";
import {appendShadowCandidate, loadShadowCandidate} from "../lib/shadow-candidate-ledger.ts";
import {observeDefensive, defensiveTickers, type DefensiveCapture} from "../lib/shadow-defensive-observation.ts";
import {DEFENSIVE_CANDIDATE, observeShannon} from "../lib/shadow-candidate-rules.ts";
import {nextNyseSession} from "../lib/market-calendar.ts";

const activation = "2026-12-21T00:00:00.000Z";
const sessions = ["2026-05-04"];
while (sessions.at(-1) !== "2026-12-23") sessions.push(nextNyseSession(sessions.at(-1)!));
const prices = Object.fromEntries(defensiveTickers.map(ticker => [ticker, 100])) as DefensiveCapture["opens"];

function capture(date: string, vs13Target = 0): DefensiveCapture {
  const dates = sessions.slice(sessions.indexOf(date) - 100, sessions.indexOf(date) + 1);
  const signalHistory = Object.fromEntries(DEFENSIVE_CANDIDATE.assets.map((ticker, index) => [
    ticker, dates.map((d, day) => ({date: d, close: 85 + day * (0.1 + 0.02 * index) + Math.sin(day) / 10})),
  ])) as DefensiveCapture["signalHistory"];
  return {
    date, observedAt: `${date}T22:00:00.000Z`, sourceSha: "a".repeat(40), priceHash: "b".repeat(64),
    vs13Target, opens: prices, closes: prices, expectedDates: dates, signalHistory,
    previousClosesVerified: prices, corporateActionsVerified: true,
  };
}

test("Defensive starts in cash, simulates next open, and trades only changed target allocations", () => {
  const first = capture("2026-12-21");
  const second = capture("2026-12-22", 0.5);
  const third = capture("2026-12-23", 0.5);
  const a = observeDefensive([], first, activation, first.observedAt);
  assert.equal(a[0].equity, 100);
  assert.equal(a[0].orders, 0);
  const selected = a[0].selected;
  assert.ok(selected && a[0].pending?.[selected] === 1);
  const b = observeDefensive(a, second, activation, second.observedAt);
  assert.equal(b[1].orders, 1);
  assert.equal(b[1].shares.TQQQ, 0);
  assert.ok(b[1].shares[selected] > 0);
  assert.equal(b[1].pending?.TQQQ, 0.5);
  const c = observeDefensive(b, third, activation, third.observedAt);
  assert.equal(c[2].orders, 2);
  assert.equal(c[2].shares[selected], 0);
  assert.equal(c[2].pending, null);
  assert.ok(Math.abs(c[2].shares.TQQQ * 100 / c[2].equity - 0.5) < 1e-12);
  assert.ok(Math.abs(c[2].equity + c[2].fee - b[1].equity) < 1e-10);
  assert.equal(observeDefensive(c, third, activation, third.observedAt), c);
});

test("Defensive capture stops on incomplete sources, corporate actions, session gaps and late fills", () => {
  const first = capture("2026-12-21"), second = capture("2026-12-22"), third = capture("2026-12-23");
  const a = observeDefensive([], first, activation, first.observedAt);
  assert.throws(() => observeDefensive(a, {...second, opens: {...prices, GLD: NaN}}, activation, second.observedAt), /Incomplete/);
  assert.throws(() => observeDefensive(a, {...second, corporateActionsVerified: false}, activation, second.observedAt), /corporate-action/);
  assert.throws(() => observeDefensive(a, {...second, previousClosesVerified: {...prices, DBC: 99}}, activation, second.observedAt), /corporate-action/);
  assert.throws(() => observeDefensive(a, third, activation, third.observedAt), /Gap/);
  assert.throws(() => observeDefensive(a, second, activation, third.observedAt), /prospectively/);
});

test("Candidate ledger publishes once, separates the two series and rejects revisions and gaps", async () => {
  const workspace = await mkdtemp(join(tmpdir(), "shadow-candidates-"));
  try {
    const first = capture("2026-12-21");
    const defensive = observeDefensive([], first, activation, first.observedAt)[0];
    const shannon = observeShannon([], {...first, open: 100, close: 100}, activation, first.observedAt, null)[0];
    const outcomes = await Promise.all([
      appendShadowCandidate(workspace, "defensive", null, defensive),
      appendShadowCandidate(workspace, "defensive", null, defensive),
    ]);
    assert.deepEqual(outcomes.sort(), ["APPENDED", "DUPLICATE"]);
    await assert.rejects(appendShadowCandidate(workspace, "defensive", null, {...defensive, priceHash: "c".repeat(64)}), /Conflicting/);
    assert.equal(await appendShadowCandidate(workspace, "shannon", null, shannon), "APPENDED");
    await assert.rejects(appendShadowCandidate(workspace, "shannon", null, defensive), /Invalid candidate/);
    const [head] = await loadShadowCandidate(workspace, "defensive");
    const third = capture("2026-12-23");
    await assert.rejects(appendShadowCandidate(workspace, "defensive", head.digest, {...defensive, date: third.date}), /session gap/);
    const second = capture("2026-12-22");
    const next = observeDefensive([defensive], second, activation, second.observedAt)[1];
    assert.equal(await appendShadowCandidate(workspace, "defensive", head.digest, next), "APPENDED");
    assert.equal((await loadShadowCandidate(workspace, "defensive")).length, 2);
    assert.equal((await loadShadowCandidate(workspace, "shannon")).length, 1);
    const genesis = join(workspace, "shadow-candidate-state", "defensive", "GENESIS.json");
    const saved = JSON.parse(await readFile(genesis, "utf8"));
    saved.row.equity = 999;
    await writeFile(genesis, JSON.stringify(saved));
    await assert.rejects(loadShadowCandidate(workspace, "defensive"), /Invalid shadow candidate chain/);
  } finally {
    await rm(workspace, {recursive: true, force: true});
  }
});

test("Two attempts to establish different launch dates cannot both publish a genesis", async () => {
  const workspace = await mkdtemp(join(tmpdir(), "shadow-launch-"));
  try {
    const a = capture("2026-12-21"), b = capture("2026-12-22");
    const first = observeDefensive([], a, activation, a.observedAt)[0];
    const second = observeDefensive([], b, activation, b.observedAt)[0];
    const results = await Promise.allSettled([
      appendShadowCandidate(workspace, "defensive", null, first),
      appendShadowCandidate(workspace, "defensive", null, second),
    ]);
    assert.equal(results.filter(result => result.status === "fulfilled").length, 1);
    assert.equal((await loadShadowCandidate(workspace, "defensive")).length, 1);
  } finally {
    await rm(workspace, {recursive: true, force: true});
  }
});
