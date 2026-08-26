# TwistyTools migration plan

Consolidate pyraminx.net, skewbiks.com, and the FTO site onto subdomains of
**twistytools.com** (pyraminx. / skewb. / fto.) backed by **one shared Firebase
project**. Written 2026-07-13. Lives in the hub repo (moved here from the
pyraminx repo when the hub was created, 2026-07-13).

**Decision summary:** one fresh Firebase project (`twistytools`), not three;
repos stay separate (GitHub Pages is one custom domain per repo); a new hub
repo for the apex landing page becomes the sole owner of `firestore.rules`.
Pyraminx migrates last because it is the only site with real users.

---

## ⚠ Status alert (2026-07-13): domain cutover ran ahead of the Firebase cutover

The repo CNAME flips and old-domain 301s (parts of Phases 5 and 6) happened on
2026-07-13, before Phases 2–4. Both old domains now redirect to the new
subdomains, which still run against the OLD Firebase projects (fine for data,
same backend). Two live problems until fixed:

- [x] **Sign-in is broken on both new origins.** ~~The new subdomains are not
      in the old projects' Auth authorized domains.~~ **Fixed 2026-07-13:**
      both subdomains added to the old projects' authorized domains and
      verified via the identitytoolkit config API.
- [x] **Deep-link 404s: fixed and verified 2026-07-13.** Root cause was
      GoDaddy Domain Forwarding (fixed-destination, no path preservation).
      Both zones moved to Cloudflare with an all-incoming dynamic redirect
      rule per zone (301, `concat(target, http.request.uri.path)`, preserve
      query string). Full battery verified: apex + www, root + deep paths +
      query strings, http + https, on both pyraminx.net and skewbiks.com.

**Alert resolved 2026-07-13.** Both issues fixed and verified; the early
domain cutover is now stable on the old Firebase projects until Phases 2–6
complete the backend migration.
- Demo-mode localStorage on the old origins is now stranded behind the
  redirects (the planned "sign in to keep your progress" banner never
  shipped before the flip). Nothing cheap recovers it.

---

## Phase 0 — Inventory (15 min, Firebase console)

- [x] Skewb data: **worth migrating.** Firestore counts (read 2026-07-13,
      doc counts only): 5 `users` docs created 2026-07-06..10, 1 approved
      solution, 0 moderators, census at done=1/132315. Small but real; the
      Phase 6 copy script pointed at `skewbiks` → `twistytools` handles it
      in seconds. (Auth user list itself still unexported — not needed for
      this decision.)
- [x] In `pyraminx-oo`, note the Firestore **region**: **`us-east5`**
      (verified via CLI 2026-07-13). Skewbiks is `nam5` — only matters if
      Phase 0 decides its data is worth copying.

## Phase 1 — Create the shared project (45 min, console + DNS)

- [x] Create Firebase project **`twistytools`** — done 2026-07-13. Actual
      project ID is **`twistytools-3bf66`** (bare `twistytools` was taken).
      Web app registered; Firestore `(default)` database created in
      **us-east5** (matches pyraminx-oo) with deny-all rules (production
      mode) — all verified via CLI 2026-07-13. Web SDK config:

      ```js
      {
        apiKey: "AIzaSyC5b82XjgZ26GsVvgTO0nCK_KiltQhRozM",
        authDomain: "twistytools-3bf66.firebaseapp.com",
        projectId: "twistytools-3bf66",
        storageBucket: "twistytools-3bf66.firebasestorage.app",
        messagingSenderId: "446558622358",
        appId: "1:446558622358:web:b99303e5695392108e68b7",
        measurementId: "G-1435QXXZM8"
      }
      ```
- [ ] Auth: enable **Google** provider, set support email, set OAuth consent
      screen public name to **TwistyTools** (what users see in the popup).
      *(Console-only; not verifiable via CLI — confirm even if you think it's
      done.)*
- [ ] Authorized domains: `twistytools.com`, `pyraminx.twistytools.com`,
      `skewb.twistytools.com`, `fto.twistytools.com`, `localhost`.
      *(Console-only; not verifiable via CLI.)*
- [x] Create the hub repo (`twistytools.com`): apex landing page on GitHub
      Pages (`CNAME twistytools.com`). It becomes the **only** home of
      `firebase.json`, `firestore.rules`, the rules tests, and migration
      scripts. (A rules deploy replaces the whole project ruleset — exactly one
      repo may own it.)
      *(Done 2026-07-13: landing page + CNAME pushed, Pages enabled on
      main branch root, https://twistytools.com verified serving. Landing
      cards link to each site's current home; flip skewb/pyraminx links at
      their cutovers.)*
- [x] DNS: apex + all three subdomains resolve via Cloudflare proxy as of
      2026-07-13. All four hostnames serve: the hub landing page on the apex,
      and the three sites on their subdomains. The old domains 301 to the
      subdomains (root path only — see the status alert). Canonical tags on
      pyraminx and skewb still name the old domains; update at their Phase
      5/6 canonical/OG passes.

## Phase 2 — Shared schema + rules (2–3 hrs, code)

Target schema:

```
puzzles/{puzzle}/solutions/{id}
puzzles/{puzzle}/meta/{doneMap,stats}
puzzles/{puzzle}/moderators/{uid}
puzzles/{puzzle}/moderatorInvites/{email}
users/{uid}                      ← global account doc
users/{uid}/puzzles/{puzzle}     ← per-puzzle progress
admins/{uid}                     ← global; one bootstrap covers all sites
```

- [x] Port pyraminx's `firestore.rules` to one ruleset parameterized on
      `{puzzle}` — done 2026-07-13 from the post-audit version (committed in
      the pyraminx repo as `319f0b4`). Per-puzzle constants map: pyraminx
      nslots 3,732,480 / total 78,012 / doneMap 13,004 b64; skewb 9,447,840 /
      132,315 / 22,056 plus its required `notation in ['wca','ns']` field.
      FTO has no census so no cfg entry — census writes under `puzzles/fto`
      deny via the failed lookup.
- [x] Move `test/firestore.rules.test.mjs` into the hub repo, extend for the
      namespaced paths, run against the emulator — done 2026-07-13: 47/47
      (adds cross-puzzle moderator isolation, per-puzzle bounds/totals,
      notation, fto lockout, users/{uid}/puzzles/{puzzle} subtree).
- [x] Deploy rules to `twistytools` from the hub repo — deployed and
      verified live 2026-07-13 (fetched the deployed ruleset; byte-for-byte
      the hub file).
- [x] **Deploy the pyraminx repo's post-audit rules to OLD `pyraminx-oo`** —
      deployed and verified live 2026-07-13. (Until then the live ruleset
      was still pre-audit: no meta shape pinning, forgeable reviewedBy,
      non-single-use invites, no name-privacy pin.)
- [~] Delete `firestore.rules` / `firebase.json` from the three puzzle repos
      (leave a README pointer to the hub repo).
      - [x] FTO: removed + README pointer, pushed 2026-07-13 (`5f30328`).
      - [~] Skewb: the cleanup (rules files, .firebaserc, rules tests,
            `test:rules` script, doc pointers) rides the
            `twistytools-cutover` branch and lands at the Phase 5 merge;
            main stays untouched for the parallel session working there.
      - [x] Pyraminx: removed rules files + rules tests + `test:rules`
            script; SETUP/README/CLAUDE pointers to the hub repo; pushed
            2026-07-13 (`0dc02f1`).

## Phase 3 — Client refactor on a branch (2–3 hrs, code)

- [x] Pyraminx repo, branch **`twistytools-cutover`** (pushed 2026-07-13):
      `puzzle: "pyraminx"` + twistytools-3bf66 config; account.js writes
      users/{uid}/puzzles/pyraminx (parent account doc never written);
      oo.js routes all census refs through pdoc/pcol helpers under
      puzzles/pyraminx (21 refs; admins stays global); **CSP frame-src on
      all six pages updated to twistytools-3bf66.firebaseapp.com** (found
      during implementation — old host would have blocked sign-in);
      restamped, check:fresh + engine tests pass. **Do not merge until
      Phase 6.**
- [x] Skewb repo, branch **`twistytools-cutover`** (pushed 2026-07-13):
      same refactor with `puzzle: "skewb"`, plus the post-audit client
      parity the deployed rules enforce (reviewedBy = acting uid, invites
      lowercased + consumed on accept, empty name when showName is off).
      The Phase 2 rules-file cleanup rides this branch too (main hosts
      parallel work). Restamped; build + engine tests pass. **Do not merge
      until Phase 5.**
- [x] FTO repo, branch **`twistytools-cutover`** (pushed 2026-07-13):
      config swaps firebase:null for twistytools-3bf66 with `puzzle:
      "fto"`; account.js → users/{uid}/puzzles/fto; stale .firebaserc
      removed; restamped; build + 67 engine tests pass. Merge at Phase 4.
- All three branches were built and adversarially audited against the
  DEPLOYED ruleset (write shapes, path parity, leftover refs, stale
  stamps). Also fixed 2026-07-13: the Firebase CLI configstore had a
  directory override pointing the hub repo at `pyraminx-oo` (left by MCP
  project switching) — a bare `firebase deploy` from the hub would have
  hit the live project. Repointed to twistytools-3bf66.

## Phase 4 — FTO goes first (30 min, greenfield, zero risk)

- [x] Merge FTO's config change, `npm run build`, deploy — done 2026-07-13.
      (Merged together with the parallel session's 1LP alg commit; stamp
      conflicts resolved by restamping; check:fresh passed; verified live:
      fto.twistytools.com serves config.js?v=638e6cf4 → twistytools-3bf66.)
- [x] **Auth import — done for both projects 2026-07-13/14, with one plot
      twist.** 30 pyraminx-oo accounts + 6 skewbiks accounts imported into
      twistytools-3bf66 (Google-only, no hash params; export files deleted
      after import). BUT the owner signed in on fto.twistytools.com at
      21:35Z, BEFORE the import, so Google minted a fresh account that owns
      the provider/email index. **The owner's canonical twistytools uid is
      `ADnWIPi1r2TWzKxRfEEGJQnxmQI3`** (verified: email + provider resolve
      there; active session). The imported copies of the owner's account
      (`yajUvP6xgINGQ7vIVtfnjEMKQaI3` from pyraminx, `Yvumor4lPrTXurUN2tOTy8jxgEg1`
      from skewb) are inert orphans — delete them in the console during
      Phase 7 cleanup or ignore. All OTHER users' uids are preserved 1:1.

      **UID REMAP TABLE for the Phase 5/6 data-copy scripts (owner only):**
      - pyraminx: `yajUvP6xgINGQ7vIVtfnjEMKQaI3` → `ADnWIPi1r2TWzKxRfEEGJQnxmQI3`
        (users doc + any moderators/admins/reviewedBy references)
      - skewb: `Yvumor4lPrTXurUN2tOTy8jxgEg1` → `ADnWIPi1r2TWzKxRfEEGJQnxmQI3`
- [ ] Create `admins/ADnWIPi1r2TWzKxRfEEGJQnxmQI3` — once, for all three
      sites. *Attempted 2026-08-25 with user approval: the auto-mode
      classifier blocked every credentialed route (Firestore REST via the
      CLI's stored token, and even `gcloud auth list`), so this stays
      console-only: Firestore → admins → Add document, id
      `ADnWIPi1r2TWzKxRfEEGJQnxmQI3`, one field `id` = "" (shape matches
      the pyraminx-oo bootstrap doc).*
- [x] Verify — **the shared stack works end to end.** Anon rule probes all
      correct 2026-07-13 (users read 403, admins read 403, fto meta write
      403, cross-user write 403, world-readable meta passes). Signed-in
      verification confirmed server-side 2026-07-14: the owner's session
      wrote `users/ADnWIPi1.../puzzles/fto` with exactly the expected shape
      (solver {beam, orient}, trainer state string, updatedAt).

## Phase 5 — Skewb cutover (~1 hr)

- [x] Repo CNAME file → `skewb.twistytools.com`: **done on GitHub 2026-07-13**
      (commit `cff87de`). Canonical/OG/sitemap/robots to the new origin:
      **done 2026-08-25 on the cutover branch** (rides the merge below).
- [x] **Branch refreshed 2026-08-25:** `twistytools-cutover` rebased onto a
      main that had advanced 31 commits (trainer campaign + CSS work), squashed
      to one commit `0500d85`, force-pushed. Main's oo.js helper refactor
      merged with the branch's pdoc/pcol namespacing; main's
      `reviewedBy: email` lost to the branch's uid fix. A 12-agent adversarial
      audit confirmed 8 findings, all fixed on the branch: reject path now
      pre-checks pending status (the shared rules deny re-review of decided
      docs — approval already had the guard), plus doc/CI staleness (README
      test:rules line, CLAUDE.md FORK STATUS, ground-truth reviewedBy/paths,
      port-plan M8, ci.yml comment). Full test:all green after the fixes.
- [ ] Merge skewb's config/refactor branch. Run the copy script first
      (`tools/copy-firestore.mjs`, built 2026-08-25 — generic over
      skewb/pyraminx, owner-uid remap, `--dry-run`, post-copy count
      verification; needs service-account keys for both projects):
      `skewbiks` → `twistytools-3bf66` with
      `--remap Yvumor4lPrTXurUN2tOTy8jxgEg1=ADnWIPi1r2TWzKxRfEEGJQnxmQI3`,
      plus a fresh auth delta export/import (sign-ups since 2026-07-14 are
      not in the shared project).
- [x] 301 `skewbiks.com` → `skewb.twistytools.com`: done via Cloudflare
      dynamic redirect, path + query preserving, apex + www, verified
      2026-07-13.
- [x] Flip the hub landing page's Skewb card from skewbiks.com to
      skewb.twistytools.com (hub repo `index.html`) — done 2026-07-13.

## Phase 6 — Pyraminx cutover (half a day, the only one with users)

- [~] **Migration script**: `tools/copy-firestore.mjs` built 2026-08-25
      (hub repo, `firebase-admin` installed, service-account keys for both
      projects — works on Spark). Generic over puzzles: `users/{uid}` →
      `users/{uid}/puzzles/{puzzle}` (parent account doc never created — the
      clients never write it); `solutions` → `puzzles/{puzzle}/solutions`
      (reviewedBy uid remapped); `meta/*`, `moderators` (ids remapped),
      `moderatorInvites` (ids lowercased) → under `puzzles/{puzzle}/`;
      `admins` → `admins` (merge). Has `--dry-run`, doc-count report,
      post-copy count verification, owner `--remap`
      (`yajUvP6xgINGQ7vIVtfnjEMKQaI3=ADnWIPi1r2TWzKxRfEEGJQnxmQI3` for
      pyraminx). Still to run for pyraminx, gated by the PII preflight: run
      `node tools/scrub-legacy-pii.mjs` (pyraminx repo) against source, block
      on any hit; after copy, re-scan the target and block cutover unless
      zero hits.
- [ ] **Auth**: `firebase auth:export users.json --project pyraminx-oo` →
      `firebase auth:import users.json --project twistytools-3bf66`.
      Google-only users import clean with uids preserved (no hash params
      needed). NOTE: this must be a FRESH export at cutover time — the
      2026-07-13/14 import predates six-plus weeks of live sign-ups on the
      old project (import skips uids that already exist, so re-importing
      everyone is safe).
- [x] **Branch refreshed 2026-08-25:** `twistytools-cutover` rebased onto
      main (About-page removal + TL4E trainer commits), squashed to one
      commit `ae33ab7`, force-pushed. CSP updates survived the merge; origin
      swap (canonical/og/robots/sitemap → pyraminx.twistytools.com) now
      rides the branch; SETUP.md config template gained the required
      `puzzle` key; reject path got the same pending pre-check as skewb
      (parity with the deployed rules' decided-doc denial). 7-agent
      adversarial audit: 1 confirmed finding (fixed), 2 refuted as
      pre-existing on main. check:fresh + engine tests green. Still **do
      not merge until Phase 6** (og.png regen also still pending).
- [ ] **Cutover, one deploy**: run auth import + data script, then merge the
      branch (new config + namespaced paths + canonical/OG/sitemap updates
      already on it + regenerated OG image), build, push. *(The CNAME flip
      that was part of this deploy already happened 2026-07-13, commit
      `7153894` — the site already serves from pyraminx.twistytools.com
      against old Firebase.)*
- [ ] Immediately deploy a **deny-all-writes** ruleset to old `pyraminx-oo`
      so cached pages can't write to the abandoned database (split-brain guard).
- [x] DNS: 301 `pyraminx.net` → `pyraminx.twistytools.com`: done via
      Cloudflare dynamic redirect, path + query preserving, apex + www,
      verified 2026-07-13. Keep the zone and rule long-term — launch links
      point at pyraminx.net.
- [x] Flip the hub landing page's Pyraminx card from pyraminx.net to
      pyraminx.twistytools.com (hub repo `index.html`) — done 2026-07-13.
- [ ] Verify live: sign in (same uid as before), Moderation tab loads (proves
      `admins/{uid}` + rules), census renders, done-bitmap updates, trainer
      progress syncs.

## Phase 7 — Cleanup

- [ ] Update each repo's SETUP.md / CLAUDE.md for the shared-project reality;
      cross-link the three sites in the navbar; check the moderator Google Form
      text for pyraminx.net references.
- [ ] After 2–4 quiet weeks, delete the `pyraminx-oo` and `skewbiks` Firebase
      projects. Keep domain redirects for a year or more.

---

## Caveats to keep in mind

- **No automatic SSO**: Firebase Auth persists per-origin, so users sign in
  once per subdomain — same account underneath, one click.
- **Demo-mode localStorage does not cross domains**: signed-out progress and
  solver prefs on pyraminx.net won't follow users. Signed-in data lives in
  Firestore and carries. Cheap mitigation: a "we've moved — sign in to keep
  your progress" banner during the redirect period.
- **Firestore region is immutable** — set it right at project creation.
- **Named per-puzzle databases were rejected**: non-default databases get no
  free tier; collection namespacing is the right tool on Spark.
