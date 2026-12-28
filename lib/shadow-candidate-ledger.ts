import {createHash, randomUUID} from "node:crypto";
import {link, mkdir, open, readFile, readdir, unlink} from "node:fs/promises";
import {join} from "node:path";
import {nextNyseSession, isNyseSession} from "./market-calendar.ts";
import {SHANNON_FREEZE, DEFENSIVE_CANDIDATE, type ShadowShannonRow} from "./shadow-candidate-rules.ts";
import type {DefensiveObservation} from "./shadow-defensive-observation.ts";

type Candidate = "shannon" | "defensive";
type Row = ShadowShannonRow | DefensiveObservation;
type Entry = {previous: string | null; row: Row; digest: string};
const versions = {shannon: SHANNON_FREEZE.version, defensive: DEFENSIVE_CANDIDATE.version};
const entryFilename = /^(GENESIS|[a-f0-9]{64})\.json$/;

function filename(previous: string | null): string {
  return `${previous ?? "GENESIS"}.json`;
}

function digest(previous: string | null, row: Row): string {
  return createHash("sha256").update(JSON.stringify({previous, row})).digest("hex");
}

function candidatePath(workspace: string, candidate: Candidate): string {
  if (!Object.prototype.hasOwnProperty.call(versions, candidate)) throw new Error("Unknown shadow candidate");
  return join(workspace, "shadow-candidate-state", candidate);
}

function verifyRow(candidate: Candidate, row: Row) {
  if (row.version !== versions[candidate] || row.brokerOrderAllowed !== false ||
      !Number.isFinite(row.equity) || row.equity <= 0 || !isNyseSession(row.date) ||
      !Number.isFinite(Date.parse(row.observedAt)) || !/^[a-f0-9]{40}$/.test(row.sourceSha) ||
      !/^[a-f0-9]{64}$/.test(row.priceHash)) throw new Error("Invalid candidate row");
}

export async function loadShadowCandidate(workspace: string, candidate: Candidate): Promise<readonly Entry[]> {
  const directory = candidatePath(workspace, candidate);
  let names: string[];
  try {
    names = await readdir(directory);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
  const entries: Entry[] = [];
  const remaining = new Set(names.filter(name => entryFilename.test(name)));
  while (remaining.size) {
    const head = entries.at(-1);
    const name = filename(head?.digest ?? null);
    if (!remaining.delete(name)) throw new Error("Orphaned shadow candidate entry");
    const item = JSON.parse(await readFile(join(directory, name), "utf8")) as Entry;
    verifyRow(candidate, item.row);
    if (item.previous !== (head?.digest ?? null) ||
        item.digest !== digest(item.previous, item.row) || (head && nextNyseSession(head.row.date) !== item.row.date)) {
      throw new Error("Invalid shadow candidate chain");
    }
    entries.push(item);
  }
  return entries;
}

/** File-backed paper-only append. The caller generates the row with the
 * prospective strategy function and passes the head it actually read.
 * Atomic hard-link publication never replaces an existing observation. */
export async function appendShadowCandidate(
  workspace: string, candidate: Candidate, previous: string | null, row: Row,
): Promise<"APPENDED" | "DUPLICATE"> {
  verifyRow(candidate, row);
  const directory = candidatePath(workspace, candidate);
  const entries = await loadShadowCandidate(workspace, candidate);
  const existing = entries.find(entry => entry.row.date === row.date);
  const item = {previous, row, digest: digest(previous, row)};
  if (existing) {
    if (existing.digest === item.digest) return "DUPLICATE";
    throw new Error("Conflicting shadow candidate observation");
  }
  const head = entries.at(-1);
  if ((head?.digest ?? null) !== previous || (head && nextNyseSession(head.row.date) !== row.date)) {
    throw new Error("Shadow candidate stale head or session gap");
  }
  await mkdir(directory, {recursive: true, mode: 0o700});
  const temporary = join(directory, `.${randomUUID()}.tmp`);
  const final = join(directory, filename(previous));
  const handle = await open(temporary, "wx", 0o600);
  try {
    try {
      await handle.writeFile(JSON.stringify(item) + "\n");
      await handle.sync();
    } finally {
      await handle.close();
    }
    try {
      await link(temporary, final);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      const winner = (await loadShadowCandidate(workspace, candidate)).find(entry => entry.row.date === row.date);
      if (winner?.digest === item.digest) return "DUPLICATE";
      throw new Error("Conflicting shadow candidate observation");
    }
    const dirHandle = await open(directory, "r");
    try {
      await dirHandle.sync();
    } finally {
      await dirHandle.close();
    }
    return "APPENDED";
  } finally {
    await unlink(temporary);
  }
}
