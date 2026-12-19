# Stage 7C verification

Use the [coordinator walkthrough](walkthrough.md#coordinator-command-centre) to check the network figures, alerts and Simulation Lab. The [operator walkthrough](walkthrough.md#operator-controls) covers capacity and extensions.

Stage 7C passed 66 Node tests and 100 allocation rounds with zero overbookings. The tests include coordinator-only trend access, IST midnight rollover, follow-ups, retries, the five-minute alert threshold and history beyond the latest 30 activity entries. The original Stage 7 measurements below are retained as a baseline.

Baseline checked 18 December 2026 on Linux x86-64 with Node 24.21.0, npm 11.19.0, Python 3.12 and Chromium 158.0.8127.0. These are local measurements. The Windows browser and WSL handoff is a separate manual check.

## Reproduce in a clean WSL directory

From an existing WarmLink clone, fetch the candidate and check it out in a new directory. The original checkout, dependencies and database stay in place.

```sh
cd ~/warmlink
git fetch origin stage/07c-coordinator-command-centre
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

## Stage 7 baseline results

| Check | Observed |
| --- | --- |
| Fresh source export | Lockfile install, TypeScript check and Vite production build passed |
| Node test suite | 46 passed, zero failures or skips |
| Cedar authorization | Only the matching operator passed the four-role Yamuna example. Cross-shelter writes were refused |
| Recovery | A lost reply followed by retry created one pending request. An expired hold released once. Check-in survived a clock advance until checkout |
| Allocation | 100 of 100 rounds passed, 100 holds, 100 conflicts, zero overbookings. Last winning receipt replayed with one free place and unchanged history |
| Browser | Separate sessions showed the same decision. Reset, offline warning and reconnect passed. The map and app made no external HTTP requests during the smoke test |
| Layout | Checked widths from 320 to 1450 CSS pixels. Touch navigation, zoom, pin selection, keyboard approval and the citywide outline passed |

The [raw benchmark](release-benchmark.json) records one CLI run on the clean export. The paired approvals took **2.76 ms median** and **5.15 ms at the 95th percentile** on this host. Times measure worker release to both replies. Setup, HTTP, browser rendering and polling are excluded. Other machines can be slower. Use the capacity and receipt outcomes as the pass criteria.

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

It checks Cedar decisions, the citywide map, neighbourhood search, pin placement, boundary rejection, the six central markers, two requests, conflicting approvals, a Ridge follow-up, expiry, checkout, coordinator totals, heatmap and alert links, hourly trends, one isolated race, replay, reset, capacity editing, hold extension and temporary closure. The wider viewport sweep, dropped-response simulation, 100-round UI run and reconnect checks were additional release checks.

## Review notes

- During test development, the first selector expected capitalized source text that the UI capitalizes with CSS. The check now ignores case. A Node evaluation flag also interfered with worker startup. The test now launches the actual server entry point, which reports the assigned port when started with `PORT=0`.
- Vite warns about Lucide module directives and the size of the lazy map bundle. The map chunk is about 721 kB minified and includes its offline geography. The build completed.
- The tracked-file review found no credential patterns, local database files, environment files or personal records. The data fixtures are synthetic. This review is limited to the candidate contents.
