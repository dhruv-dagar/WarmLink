# WarmLink · Stage 4

Find a Delhi shelter that can take an entire group and has a recent availability report. This Winter Hacks 2026 prototype uses fictional sites, requests and operator identities. No real beds are reserved. Keep it on localhost. The demo role selector is not authentication.

## Start in Ubuntu on WSL

Use Node 24.21.0 and npm 11.19.0. Run from the repository root.

```sh
npm ci --no-audit --no-fund
npm run check
npm start
```

Open http://127.0.0.1:5173 in Windows. Stop with Ctrl+C. If busy, use PORT=5174 npm start and change the browser port. Use npm run dev to rebuild and serve after edits. npm run check type-checks, builds with Vite and runs the Node tests using isolated databases.

Existing Stage 2 requests are preserved on upgrade. The coordinator's Reset demo button **deletes** simulated stays and history and restores the six demo reports. Use it only if you want a fresh scenario.

## Test two approvals at once

1. Open **Coordinator → Run race**. Two four-person family requests compete for five places at Yamuna. One hold leaves one free place. The other family sees a conflict and a suggestion for Ridge. Family A or B can win.
2. Open **Decision history**, then **Replay winning approval**. The original receipt should return with one place still free and no extra history entry.
3. Choose **Test 100 rounds** or run `npm run benchmark` in a terminal. Expect 100 holds, 100 conflicts, zero overbookings and 100 valid rounds. The screen shows aggregate metrics and the last pair's details. The command prints a JSON summary and checks the retry.
4. The coordinator simulator uses a temporary SQLite file. It never resets your desk. The latest simulator run stays available for replay for ten minutes or until a new run replaces it.

[Recorded local sample](docs/stage-4-benchmark.json) on Linux with Node 24.21.0, using the command above. Timing varies by host.

Each round releases two Node worker threads at a shared start gate. Each worker has its own connection to the same temporary database and uses the same transaction function as the desk. The requests are pending before release. The measured interval covers both approvals through receipt of both replies, excluding setup, network and UI time. The local HTTP server handles database writes synchronously on one connection. This test measures single-host SQLite contention.

### Try a conflict in the ordinary queue

When Yamuna has five free places and a fresh report, submit two separate requests for four from Delhi Gate with family accommodation selected. As Yamuna operator, approve both. The second approval produces a recorded conflict. The volunteer sees the closest other verified option for the original group. The alternative still needs a separate request and operator approval. Pre-upgrade requests default to Delhi Gate because older versions did not store the starting point.

## Try a changing recommendation

1. In a fresh demo, choose Volunteer, Delhi Gate and a group of four. Select a numbered marker to inspect a shelter. Lotus has two places and Peepal has an outdated report. Yamuna is the closest eligible option.
2. In a second tab, choose Peepal operator and verify the displayed count. The volunteer list updates automatically. Peepal is now closest. If a different pin is selected, click Peepal in the list.
3. Request a stay at Peepal. Approve as its operator. Six of ten places remain, including after check-in. Inspect the Coordinator activity log.
4. Choose India Gate for four people. Toggle family accommodation to exclude the adults-only Gulmohar shelter. Try 13 people to see the no-match state.

## How it works

- The same matching module powers the React view and server-side validation. Map pins use preset coordinates on an illustrative offline diagram. Distances use the Haversine formula. The dashed line shows straight-line distance, not a travel route.
- Exclude insufficient capacity, incompatible family requirements and missing, future or expired reports. The 60-minute threshold is a demo assumption. Reports persist across restarts. A shelter operator can reconfirm the displayed free count. Eligible sites sort by unrounded distance, then stable site name.
- The Node API checks eligibility again inside the SQLite write transaction at approval. A pending request consumes no capacity. A hold or check-in counts once. Holds do not yet expire. Simulated identity comes from a per-tab role header. The local AWS Cedar engine evaluates operator permissions against the shelter. Choose Cedar check to run the four-role diagnostic.
- No AWS credentials, paid APIs or external map tiles are needed. The first npm install needs internet. The SQLite database is excluded from Git.

## Consistency and retries

- `BEGIN IMMEDIATE` acquires the SQLite write lock before the capacity check. The hold, activity entry and retry receipt commit together. Free places derive from held and checked-in stays. An injected database failure in the test suite verifies rollback.
- Each desk POST requires an `Idempotency-Key` of 8–128 ASCII letters, digits, hyphens or underscores. The key is scoped to the demo actor. A repeated operation returns the original receipt and the current queue. A different payload with the same key is refused. A capacity conflict returns HTTP 409 with a saved decision.
- Use **Retry safely** after an interrupted response in the same tab. A separate click on Request stay starts a new request. Receipts persist after restarts and demo resets to prevent delayed replays. A fresh database clears all receipts. Demo actors share the same local queue.

## Credits

OpenAI Codex assisted with implementation, tests and documentation. Dependencies and licenses are listed in package-lock.json. [Cedar](https://github.com/cedar-policy/cedar) uses Apache-2.0.
