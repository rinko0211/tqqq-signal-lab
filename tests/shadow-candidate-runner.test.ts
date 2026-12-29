import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp, readdir, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {loadShadowCandidate} from "../lib/shadow-candidate-ledger.ts";
import {defensiveTickers} from "../lib/shadow-defensive-observation.ts";
import {isNyseSession} from "../lib/market-calendar.ts";
import {runShadowCandidate, type ShadowRun, type ShadowSessionInput} from "../lib/shadow-candidate-runner.ts";

function fixture(date: string): ShadowSessionInput {
  const days: string[] = [];
  const day = new Date("2026-06-01T12:00:00Z");
  while (day.toISOString().slice(0, 10) <= date) {
    const key = day.toISOString().slice(0, 10);
    if (isNyseSession(key)) days.push(key);
    day.setUTCDate(day.getUTCDate() + 1);
  }
  return {
    date, observedAt: date + "T21:30:00.000Z", sourceSha: "a".repeat(40),
    vs13: {version: "VS13-v1.0", marketDataDate: date, recordedAt: date + "T21:20:00.000Z", targetExposure: 0},
    prices: Object.fromEntries(defensiveTickers.map(ticker => [ticker, {
      actionReview: {through: date, status: "CLEAR"},
      bars: days.map((d, n) => ({date: d, open: 99 + n, high: 101 + n, low: 98 + n, close: 100 + n, adjustedClose: 100 + n, volume: 100})),
    }])),
  };
}

async function testRun(candidate: ShadowRun["candidate"], use: (run: ShadowRun) => Promise<void>) {
  const workspace = await mkdtemp(join(tmpdir(), "shadow-runner-"));
  try {
    const session = fixture("2026-12-21");
    await use({candidate, workspace, session, activatedAt: "2026-12-21T00:00:00Z", now: "2026-12-21T21:31:00Z", mode: "append"});
  } finally {
    await rm(workspace, {recursive: true, force: true});
  }
}

test("preview validates paper genesis without touching the candidate workspace", async () => {
  await testRun("defensive", async run => {
    const preview = await runShadowCandidate({...run, mode: "preview"});
    assert.equal(preview.status, "PREVIEW");
    assert.equal(preview.row?.equity, 100);
    assert.equal(preview.row?.orders, 0);
    assert.equal(preview.row?.brokerOrderAllowed, false);
    assert.deepEqual(await readdir(run.workspace), []);
  });
});

test("same evidence appends once and the next genuine opening mark executes the pending target", async () => {
  for (const candidate of ["shannon", "defensive"] as const) {
    await testRun(candidate, async run => {
      assert.equal((await runShadowCandidate(run)).status, "APPENDED");
      assert.equal((await runShadowCandidate(run)).status, "DUPLICATE");
      const next = await runShadowCandidate({...run, session: fixture("2026-12-22"), now: "2026-12-22T21:31:00Z"});
      assert.equal(next.status, "APPENDED");
      assert.equal(next.row?.orders, 1);
      assert.ok(next.row && next.row.fee > 0);
      assert.equal((await loadShadowCandidate(run.workspace, candidate)).length, 2);
    });
  }
});

test("missing or invalid defense data does not block an independent Shannon run", async () => {
  await testRun("defensive", async run => {
    const bad = run.session.prices.GLD!;
    bad.bars.at(-1)!.volume = 0;
    await assert.rejects(runShadowCandidate(run), /GLD: invalid session/);
    assert.equal((await runShadowCandidate({...run, candidate: "shannon"})).status, "APPENDED");
    assert.equal((await loadShadowCandidate(run.workspace, "defensive")).length, 0);
  });
});

test("pending corporate actions, unadjusted defense history and a future VS13 capture fail closed", async () => {
  await testRun("defensive", async run => {
    const series = run.session.prices.UUP!;
    series.actionReview.status = "REVIEW_REQUIRED";
    await assert.rejects(runShadowCandidate(run), /corporate-action review/);
    series.actionReview.status = "CLEAR";
    delete series.bars.at(-1)!.adjustedClose;
    await assert.rejects(runShadowCandidate(run), /OHLCV or adjustment/);
    series.bars.at(-1)!.adjustedClose = series.bars.at(-1)!.close;
    run.session.vs13!.recordedAt = "2026-12-21T21:40:00Z";
    await assert.rejects(runShadowCandidate(run), /Frozen VS13 evidence/);
    assert.deepEqual(await readdir(run.workspace), []);
  });
});

test("rejects missing sessions and revised prior closing prices without changing the chain", async () => {
  await testRun("shannon", async run => {
    await runShadowCandidate(run);
    await assert.rejects(runShadowCandidate({...run, session: fixture("2026-12-23"), now: "2026-12-23T21:31:00Z"}), /Gap or corporate-action/);
    const session = fixture("2026-12-22");
    session.prices.TQQQ!.bars.at(-2)!.close -= 0.1;
    await assert.rejects(runShadowCandidate({...run, session, now: "2026-12-22T21:31:00Z"}), /Gap or corporate-action/);
    assert.equal((await loadShadowCandidate(run.workspace, "shannon")).length, 1);
  });
});
