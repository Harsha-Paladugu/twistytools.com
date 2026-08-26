// Copy one old per-puzzle Firebase project's Firestore into the shared
// twistytools project's namespaced schema. Works on Spark (firebase-admin
// with service-account keys; no billing needed).
//
//   node tools/copy-firestore.mjs \
//     --source skewbiks --target twistytools-3bf66 --puzzle skewb \
//     --sa-source path/to/skewbiks-sa.json --sa-target path/to/twistytools-sa.json \
//     --remap Yvumor4lPrTXurUN2tOTy8jxgEg1=ADnWIPi1r2TWzKxRfEEGJQnxmQI3 \
//     --dry-run
//
// Mapping (old flat layout -> shared namespaced layout):
//   users/{uid}              -> users/{remap(uid)}/puzzles/{puzzle}   (whole doc;
//                               the parent account doc is never created — the
//                               clients never write it)
//   solutions/{id}           -> puzzles/{puzzle}/solutions/{id}       (reviewedBy
//                               remapped when it equals a remapped uid)
//   meta/{doneMap,stats}     -> puzzles/{puzzle}/meta/{doneMap,stats}
//   moderators/{uid}         -> puzzles/{puzzle}/moderators/{remap(uid)}
//   moderatorInvites/{email} -> puzzles/{puzzle}/moderatorInvites/{email lowercased}
//   admins/{uid}             -> admins/{remap(uid)}                   (merge; the
//                               canonical admin doc may already exist)
//
// Remaps exist because the owner's canonical uid in the shared project
// (ADnWIPi1r2TWzKxRfEEGJQnxmQI3) differs from their uid in both old projects
// (a pre-import sign-in minted it). All other users' uids imported 1:1.
//
// PYRAMINX PREFLIGHT (Phase 6): before pointing this at pyraminx-oo, the
// legacy-PII scrub (pyraminx repo, tools/scrub-legacy-pii.mjs) must report
// zero hits against the source. This script does not verify that; the
// migration runbook gates on it.
//
// --dry-run reads everything, prints the plan and doc counts, writes nothing.
// After a real copy the script re-reads the target and reports count parity,
// exiting 1 on any mismatch.

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const admin = require("firebase-admin");

function arg(name, def) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : def;
}
const flag = (name) => process.argv.includes(`--${name}`);

const SOURCE = arg("source");
const TARGET = arg("target");
const PUZZLE = arg("puzzle");
const DRY = flag("dry-run");
const SA_SOURCE = arg("sa-source");
const SA_TARGET = arg("sa-target");

if (!SOURCE || !TARGET || !PUZZLE) {
  console.error("usage: --source <projectId> --target <projectId> --puzzle <skewb|pyraminx> [--sa-source key.json] [--sa-target key.json] [--remap old=new ...] [--dry-run]");
  process.exit(2);
}

const remap = new Map();
for (let i = 0; i < process.argv.length; i++) {
  if (process.argv[i] === "--remap") {
    const [from, to] = (process.argv[i + 1] || "").split("=");
    if (!from || !to) { console.error(`bad --remap value: ${process.argv[i + 1]}`); process.exit(2); }
    remap.set(from, to);
  }
}
const mapUid = (uid) => remap.get(uid) ?? uid;

function makeApp(projectId, saPath, name) {
  const opts = { projectId };
  if (saPath) opts.credential = admin.credential.cert(JSON.parse(readFileSync(saPath, "utf8")));
  else opts.credential = admin.credential.applicationDefault();
  return admin.initializeApp(opts, name);
}

const src = makeApp(SOURCE, SA_SOURCE, "source").firestore();
const dst = makeApp(TARGET, SA_TARGET, "target").firestore();

const HANDLED = new Set(["users", "solutions", "meta", "moderators", "moderatorInvites", "admins"]);
const plan = [];   // { path, data } pending writes
const report = {}; // collection -> count

async function collect(label, snapPromise, toRef) {
  const snap = await snapPromise;
  report[label] = snap.size;
  for (const d of snap.docs) {
    const { ref, data } = toRef(d);
    plan.push({ path: ref.path, ref, data, merge: label === "admins" });
  }
}

const main = async () => {
  // Surface source collections this script does not know about.
  const roots = await src.listCollections();
  const unknown = roots.map((c) => c.id).filter((id) => !HANDLED.has(id));
  if (unknown.length) console.warn(`WARNING: unhandled source collections (not copied): ${unknown.join(", ")}`);

  const pz = (...seg) => dst.collection("puzzles").doc(PUZZLE).collection(seg[0]).doc(seg[1]);

  await collect("users", src.collection("users").get(), (d) => ({
    ref: dst.collection("users").doc(mapUid(d.id)).collection("puzzles").doc(PUZZLE),
    data: d.data(),
  }));
  await collect("solutions", src.collection("solutions").get(), (d) => {
    const data = d.data();
    if (typeof data.reviewedBy === "string" && remap.has(data.reviewedBy)) data.reviewedBy = remap.get(data.reviewedBy);
    return { ref: pz("solutions", d.id), data };
  });
  await collect("meta", src.collection("meta").get(), (d) => ({ ref: pz("meta", d.id), data: d.data() }));
  await collect("moderators", src.collection("moderators").get(), (d) => ({ ref: pz("moderators", mapUid(d.id)), data: d.data() }));
  await collect("moderatorInvites", src.collection("moderatorInvites").get(), (d) => ({ ref: pz("moderatorInvites", d.id.toLowerCase()), data: d.data() }));
  await collect("admins", src.collection("admins").get(), (d) => ({ ref: dst.collection("admins").doc(mapUid(d.id)), data: d.data() }));

  console.log(`\n${DRY ? "DRY RUN — " : ""}${SOURCE} -> ${TARGET} (puzzle: ${PUZZLE})`);
  console.log("source doc counts:", JSON.stringify(report));
  for (const w of plan) console.log(`  ${DRY ? "would write" : "write"}  ${w.path}${w.merge ? "  (merge)" : ""}`);
  if (DRY) { console.log(`\ndry run complete: ${plan.length} writes planned, nothing written.`); return; }

  for (const w of plan) await (w.merge ? w.ref.set(w.data, { merge: true }) : w.ref.set(w.data));
  console.log(`\ncopied ${plan.length} docs. verifying target counts...`);

  // Count parity against the target (admins checked per-doc: merge may land in
  // a doc that already existed). Users are checked per-doc too — their target
  // paths are per-uid subcollection docs, not one enumerable collection.
  const copiedUserUids = plan
    .map((w) => w.path.match(/^users\/([^/]+)\/puzzles\//)?.[1])
    .filter(Boolean);
  const checks = [
    ["users", async () => { let n = 0; for (const uid of copiedUserUids) n += (await dst.collection("users").doc(uid).collection("puzzles").doc(PUZZLE).get()).exists ? 1 : 0; return n; }],
    ["solutions", async () => (await dst.collection("puzzles").doc(PUZZLE).collection("solutions").get()).size],
    ["meta", async () => (await dst.collection("puzzles").doc(PUZZLE).collection("meta").get()).size],
    ["moderators", async () => (await dst.collection("puzzles").doc(PUZZLE).collection("moderators").get()).size],
    ["moderatorInvites", async () => (await dst.collection("puzzles").doc(PUZZLE).collection("moderatorInvites").get()).size],
  ];
  let bad = 0;
  for (const [label, fn] of checks) {
    const got = await fn();
    const want = report[label] ?? 0;
    const ok = got >= want; // >= : target may legitimately hold docs from an earlier puzzle copy or live use
    console.log(`  ${ok ? "OK " : "BAD"} ${label}: source ${want}, target ${got}`);
    if (!ok) bad++;
  }
  for (const w of plan.filter((p) => p.path.startsWith("admins/"))) {
    const ok = (await w.ref.get()).exists;
    console.log(`  ${ok ? "OK " : "BAD"} ${w.path} exists`);
    if (!ok) bad++;
  }
  if (bad) { console.error(`\n${bad} verification check(s) failed`); process.exit(1); }
  console.log("\nall verification checks passed.");
};

main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
