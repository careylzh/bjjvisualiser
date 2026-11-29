# Changelog

All notable changes to the BJJ Visualiser. Dates are `YYYY-MM-DD`. Versions follow
`scripts/version.sh` (semver + build number); every released version is a git tag.

## [Unreleased]

### 2026-11-29 — CI fix: red CI no longer deploys; two e2e flakes removed

No app change (tests, tooling and workflows only). CI had failed on v1.4.0 and v1.5.0 while
Pages deployed anyway.
- **Deploy waits for CI.** `deploy-pages.yml` now runs on `workflow_run` of a *successful* CI
  push run on `main` and checks out that exact commit. Manual dispatch still works.
- **Flake 1 (the CI failure):** the "Show on figure" e2e test raced the 1.6 s autoplay. On a slow
  runner the player was already at step 2 before "Pause" landed, so Next went to step 3 ("3 / 4").
  The test now taps the first step dot (pause + jump), which doesn't depend on timing.
- **Flake 2 (found while stress-testing):** `python3 -m http.server` has a listen backlog of 5;
  parallel workers got `ERR_CONNECTION_RESET` on ES modules and the page hung on "Loading…".
  Replaced with a zero-dependency `tools/web/serve.mjs` (backlog 511) for e2e, shots and `npm run dev`.
- Playwright retries once on CI (shown as "flaky" if a retry is used, so it stays visible).
- `npm run shots` clicked the kimura's old `data-demo` button (gone since v1.4.0); now opens the
  two-person view.

### 2026-11-29 — Round 8 (**v1.5.0**, build 8): real-body intro

`minor` (new feature). Commit `cbadf9b`.
- **Intro:** for the first 3 s the app shows a real, textured BJJ fighter, then cross-fades
  (0.9 s) into the tappable anatomy figure, so the abstract model reads as a body. Any tap,
  selection or demo skips it. If the 6.8 MB model is not in within 2.5 s of the figure, the intro is
  skipped, so it never delays the app.
- **Asset + credit:** `app/models/bjj-fighter-intro.usdz`, "Brazilian Jiu-Jitsu Fighter BJJ" by
  Tulio Portela, CC BY 4.0 (author, licence and source read from the file's own metadata). Credited
  in the footer and README. This is the same mesh D-2 rejected as a *rig*; it is used here only as a
  static picture.

### 2026-11-29 — Round 7 (**v1.4.0**, build 7): two-person, step-by-step "Show on figure"

`minor` (new feature + schema addition, D-5). Commit `11a1a9a`.
- **Two-person view:** for techniques with a sequence, "Show on figure" switches to two figures
  acting out the technique step by step: caption, Back / Play / Next, step dots. Colour key:
  mint = you (copy these moves), lavender = partner, rose pulse = the part being moved.
- **Sequences as data:** `knowledge/sequences/<id>.json`, validated by the build (sources, rig
  joints and DOF counts, normal ranges with a 40° finish allowance, plain-language captions).
- **Pilot content (draft):** kimura from side control (4 steps), rear naked choke from back
  control (4 steps). Armbar from closed guard tried and left out (unreadable overlap).
- **Pose editor:** `app/editor.html` for authoring and refining sequences.
- Techniques without a sequence keep the one-joint demo.

### 2026-11-29 — Round 6 (**v1.3.0**, build 6): collapsible position notes + navy/pastel theme

`minor` (new app feature + visual refresh; no knowledge facts changed). Commit `e5e64bf`.
- **Collapsible position notes:** each "Position: how-to" bullet shows only the position;
  the explanation after the colon opens on tap (all layouts).
- **Theme:** orange accent dropped for a navy background with pastel accents (sky-blue
  primary, lavender links, softened belt/status colours); viewer highlight and floor match.
- Device check on iPhone/iPad Safari still pending.

### 2026-10-12 — Round 5 (**v1.2.0**, build 5): simplified phone view + fundamentals first

`minor` (schema addition + new app features; includes one fix). Commit `2741cd0`.
- **Phone (<760 px) simplified view:** each technique is one bullet line (name + positions);
  the full explanation, anatomy detail, position notes, rules, demo and sources open on tap.
  Filters fold behind a "Filters" button; tagline, intro and footer counts hidden; region
  description behind "About the <region>"; half sheet 58% → 50%.
- **Fundamentals first (schema addition, D-4):** optional editorial `tier`
  (`fundamental` | `advanced`) on technique entries; every tab sorts fundamentals → untiered →
  advanced with a "More advanced" divider. 66 of 104 entries tagged as a first pass —
  **curator/PI review pending**. No facts, sources or legality changed.
- **Fix:** hiding the filter row shifted the stage into an auto grid row (0 px tall);
  the app grid now uses named areas.
- Gates: build, `npm test` (25), `npm run test:e2e` (52 passed, 8 skipped across six projects).
  Device pass (iPhone/iPad Safari) still PENDING.

### 2026-10-12 — Round 4 (**v1.1.0**, build 4): plain-language anatomy + laptop/desktop layouts

`minor` (schema addition + new app features; includes one fix). Commit `dd8d5c0`.
- **Plain language (schema addition):** every body region and technique target gains a
  `plain` gym-words explanation; the sourced mechanism/structures move under a collapsible
  "Anatomy detail". A new jargon gate (`tools/knowledge/plain-language.mjs`) fails the build
  on clinical terms in plain text, summaries and position notes; 11 summaries/notes reworded
  (wording only — no position, mechanism or legality facts changed). `plain` is build-required,
  but every existing entry was migrated in the same commit, so no entry is invalidated.
- **Laptop/desktop layouts:** side panel widens from 1024 px; two-column cards and larger type
  from 1440 px; mouse hover label + pointer cursor on the figure; Escape returns to the region
  list. Joint sliders use everyday motion names. Playwright gains `laptop-chromium` (1366x768)
  and `desktop-wide-chromium` (1920x1080).
- **Fix:** the AR button ignored `hidden` and showed on every device; now Apple touch only.
- Device pass (iPhone/iPad Safari) still PENDING.

### 2026-10-11 — Round 3 (**v1.0.1**, build 3): iPad side-panel containment + CI demo-test timing

`patch`. Found by loading the LIVE Pages site headless after the first deploy.
- **iPad/desktop layout: a long technique list stretched the stage row**, so the canvas grew
  to ~2500 px and the camera focus (centred correctly in canvas space) landed below the fold.
  The panel now scrolls inside a bounded grid cell (`min-height: 0; overflow: hidden`). A new
  e2e assertion pins canvas height ≤ viewport height after selecting the wrist.
- **CI: the "demo moves the joint" test sampled once at 700 ms**; ubuntu runners render WebGL
  in software and had not delivered a frame yet. It now polls up to 4 s. (The Pages deploy
  job had succeeded; only the CI gate job failed.)
- WebKit "ResizeObserver loop" console error silenced by deferring the renderer resize a frame.
- **Observed:** v1.0.0 live at https://careylzh.github.io/bjjvisualiser/ (version.json,
  knowledge.json 255 KB, anatomy-rig.usdz 82 KB all 200), loads headless on phone Chromium and
  iPad WebKit with zero console errors. Real iPhone/iPad still DEVICE PASS PENDING.

### 2026-10-11 — Round 2 (**v1.0.0**, build 2): REPURPOSE — tap-a-joint BJJ revision app with a rigged anatomy figure and a sourced knowledge base

`major` (product repurpose; the v0.1 note→scene pipeline is archived, not removed).
Decision records: D-1 repurpose, D-2 own rig, D-3 heel-hook convention (`docs/decisions/`).

- **Agentic structure and versioning** emulated from ImmersiFit: `.claude/agents/`
  (`version-steward`, `qa-inspector`, `repo-butler`, `knowledge-curator`, `rig-steward`),
  `scripts/version.sh` (one semver across `package.json` + `app/version.json`, build number
  in the app footer, annotated tags), `CLAUDE.md`, `HANDOFF.md`, `KNOWN_ISSUES.md`, `TODO.md`,
  `docs/{decisions,reference,architecture}`, `docs/VERSION-HISTORY.md` (the pre-repurpose
  history replayed: `v0.1.0` = `99d3e6c`). CI (`ci.yml`) runs the same gates CLAUDE.md names.
- **Rigged anatomy figure (new):** the old Sketchfab fighter USDZ was found to be a static
  mesh with no skeleton. `tools/rig/build_anatomy_rig.py` now authors a UsdSkel rig with the
  Pixar USD Python API — 21 joints, 29 tappable region prims (one per anatomical region,
  L/R), Drillis & Contini proportions, AAOS ranges of motion with per-DOF axis/sign/mirror
  data and demo companion poses — packaged with `usdzip` (~83 KB). Loads in three.js r181
  (`USDLoader` → `Skeleton` + `SkinnedMesh`) and in AR Quick Look.
- **Knowledge base (new):** 104 techniques (42 neck/torso incl. 23 chokes, 37 upper-limb,
  27 lower-limb/hips incl. controls), 153 sources, and an IBJJF legality table read from the
  Rules Book v6.1 (June 2024) p. 29 image. Researched by three parallel agents against a
  shared brief; validated by `tools/knowledge/build.mjs` (unsourced entries fail the build);
  spot-read. Heel hooks follow the orthopaedic tibial-rotation convention (D-3). Five
  entries are low-confidence and badged (`texas_cloverleaf`, `z_lock`, `short_choke`,
  `marceloplata`, `mir_lock`).
- **App (rewritten):** `app/` — full-screen three.js viewport, tap raycast → region + side,
  highlight, camera focus, position-group chips + position select + top/bottom role toggle,
  bottom sheet (phone) / side panel (iPad, ≥760 px), tabs Attacks · Grips · Controls · Joint
  (DOF sliders), "Show on figure" demo animation past the anatomical limit, per-entry
  sources, IBJJF belt badges, L/R toggle, AR Quick Look link, version + knowledge footer.
  Safari: `dvh`, safe-area insets, pointer events, import map.
- **Verified:** `npm run build` 0 errors · `npm test` 21 passing · Playwright 24 passing
  across phone-chromium / ipad-chromium / desktop-chromium / ipad-webkit · headless
  screenshots reviewed (phone portrait, iPad portrait + landscape). **NOT yet opened on a
  real iPhone/iPad** — DEVICE PASS PENDING.
- **Removed from the tree:** `src/web/public/models/bjj-fighter-caucasian-white-gi-80kg.usdz`
  (6.8 MB static mesh), `simple-box.usdz`, the old viewer. `data/`, `src/parser`,
  `src/blender`, `src/scripts`, `tests/` moved to `legacy/note-to-scene/` with paths fixed.

## Released

### 2026-06-28 — **v0.1.0** (tagged retroactively on 2026-10-11 at `99d3e6c`)
Note → scene JSON → Blender MCP prompt pipeline (`parseBjjNote`, `generateBlenderPrompt`,
three sample notes), a static three.js USDZ viewer with sample dropdown and rotate buttons,
GitHub Pages deployment workflow, Playwright viewer tests, and a TODO sketching the
"BJJ Learning Companion" modules. 16 commits, 2026-06-02 → 2026-06-28.
