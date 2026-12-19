# Stage 8 verification

Checked 19 December 2026 on Linux x86-64 with Node 24.21.0, npm 11.19.0 and Chromium 158.0.8127.0. The test desk used synthetic data. The Windows browser and WSL handoff remains a manual check.

| Check | Result |
| --- | --- |
| Clean source export | Lockfile install, TypeScript check and production build passed. All 67 Node tests passed with no skips. |
| [Allocation benchmark](stage-8-benchmark.json) | 100 rounds, 100 holds, 100 conflicts and zero overbookings. Replaying the last winning approval left the history unchanged and one place free. |
| [Browser walkthrough](../scripts/browser_smoke.py) | Five isolated browser contexts passed the desk, map, operator and coordinator scenarios. No external page requests were observed. |
| Static assets | The offline map JavaScript measured 721,300 bytes minified and 272,919 bytes with gzip, a 62% transfer reduction. The browser check verifies compression, uncompressed fallback and cache headers. |
| Keyboard and layout | Checked location search, focus recovery, skip links and the walking warning. The coordinator page had no horizontal overflow at 320, 375, 390, 540, 768, 851, 1024 and 1366 CSS pixels. |
| Accessibility spot check | axe-core 4.14.1 reported no violations in the sampled Volunteer, Yamuna operator, Coordinator, Cedar check and Simulation Lab views. This does not establish WCAG conformance. |

The [raw results](stage-8-benchmark.json) measure both approvals from worker release to both replies. The median was **2.70 ms** and the 95th percentile was **4.98 ms**. Setup, HTTP, browser rendering and polling are excluded. The UI screenshot comes from a separate run. Use the allocation outcomes and replay behaviour as the pass criteria.

The browser and accessibility checks are separate from the Node suite. The one-off axe scan used the wcag2a, wcag2aa, wcag21aa, wcag22aa and best-practice tags. Try the [keyboard walkthrough](walkthrough.md#keyboard-review) and check focus and announcements with your own assistive technology.

## Reproduce in a clean WSL directory

From an existing WarmLink clone (adjust the directory to match your checkout and use `main` after merge), fetch the candidate and check it out in a new directory. The original checkout, dependencies and database stay in place.

```sh
cd ~/warmlink
git fetch origin stage/08-release-and-submission
review=$(mktemp -d "$HOME/warmlink-review.XXXXXXXX")
git worktree add --detach "$review" FETCH_HEAD
cd "$review"
git rev-parse --short HEAD
node --version
npm --version
npm ci --no-audit --no-fund
npm run check
npm run benchmark
npm run demo
```

Open [the local desk](http://127.0.0.1:5173) in Windows. If another server is already using that port, run `PORT=5174 npm run demo` and use port 5174. Stop with Ctrl+C. A fresh demo requires no saved SQLite database, AWS credentials or map key.

Use the [two-family walkthrough](../README.md#try-the-two-family-scenario). Check that both families can request Yamuna, that the queue shows **Held** and **Conflict**, and that the Ridge follow-up needs a new approval. Advance 15 minutes. Yamuna should have five free after two refreshes. Test **All Delhi** and return to the six central pins at phone width. Record the revision and any differences.

[Concurrency tests](../concurrency.test.ts) also check two groups that fit, duplicate requests, transaction rollback and replay after restart. [Recovery tests](../recovery.test.ts) check exact deadlines, cancellation racing expiry and follow-ups. [Core tests](../test.ts) cover policy, matching, report freshness, API isolation and road coverage near outer Delhi.

## Optional automated browser check

The regular Node suite and the [GitHub workflow](../.github/workflows/check.yml) do not install a browser. For a separate end-to-end check, build the app first, then use a Python environment with Playwright and Chromium. A Python virtual environment requires venv support on Ubuntu. The first setup downloads dependencies.

```sh
venv=$(mktemp -d)
python3 -m venv "$venv"
"$venv/bin/python" -m pip install playwright==1.62.0
"$venv/bin/python" -m playwright install chromium
"$venv/bin/python" scripts/browser_smoke.py
```

The [browser check](../scripts/browser_smoke.py) launches the production server in temporary mode on a free loopback port, opens five separate browser contexts and stops its server on exit. Set `CHROMIUM_PATH` to a compatible installed Chromium executable to skip the browser download. The recorded run used this override.

It checks Cedar decisions, the citywide map, neighbourhood search, pin placement, boundary rejection, the six central markers, two requests, conflicting approvals, a Ridge follow-up, expiry, checkout, coordinator totals, heatmap and alert links, hourly trends, one isolated race, replay, reset, capacity editing, hold extension and temporary closure.

## Build notes

Vite warns about Lucide module directives and the size of the lazy map chunk. Bundling Delhi geography allows offline map use after installation. Gzip reduces transfer size, but the browser still parses the full script. The server caches fingerprinted assets and sends HTML and API responses with `no-store`.
