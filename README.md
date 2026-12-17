# WarmLink · Stage 5

Find a Delhi shelter that can take an entire group and has a recent availability report. This Winter Hacks 2026 prototype uses fictional sites, requests and operator identities. No real beds are reserved. Keep it on localhost. The demo role selector is not authentication.

## Start in Ubuntu on WSL

Use Node 24.21.0 and npm 11.19.0. Run from the repository root.

```sh
npm ci --no-audit --no-fund
npm run check
npm start
```

Open http://127.0.0.1:5173 in Windows. Stop with Ctrl+C. If busy, use PORT=5174 npm start and change the browser port. Use npm run dev to rebuild and serve after edits. npm run check type-checks, builds with Vite and runs the Node tests using isolated databases.

Upgrading preserves existing requests. Each pre-upgrade hold gets a single 15-minute grace period on the first Stage 5 start. Checked-in groups stay checked in. The coordinator's Reset demo button **deletes** simulated stays and history and restores the original clock and six demo reports. It clears outstanding verification requests. Use it only if you want a fresh scenario.

## Try expiry and recovery

For a repeatable test, stop the server after building and use `npm run demo` in place of `npm start`. This starts a fresh in-memory desk without opening your saved database. Changes are lost when the process exits. Use `npm start` for the persistent desk and restart tests.

1. Start with five free places at Yamuna and eight at Ridge. If reports are outdated, use each shelter’s operator role to verify its current count. A volunteer can select an otherwise suitable shelter and click **Ask operator to verify**. That flags the site for its operator and leaves it ineligible until verified.
2. As Volunteer, choose Delhi Gate, four people and family accommodation. Request Yamuna. As Yamuna operator, approve. The 15-minute countdown starts at approval and one place remains free.
3. As Coordinator, click **+15 min**. The hold expires. Check that Yamuna still has five free places after two reloads and that activity shows one system expiry.
4. As Volunteer, open Stay requests. With the original reports, choose **Request Ridge for 4**. The original stays expired and the linked request is pending. Ridge still has eight free until its operator approves.
5. As Ridge operator, approve and check in. Advance another 15 minutes. Ridge still has four places free. **Check out** restores all eight.
6. Try cancelling a pending or held request as the volunteer or assigned operator. A pending request never held places. Cancelling a hold releases its places once.

The coordinator clock moves forward for every desk tab and persists across restarts. It also ages reports. A warning appears during the final ten minutes of a report. Advancing 60 minutes makes every current report stale. The allocation simulator has its own database and clock. Resetting is optional.

The server checks deadlines on startup, periodically, on desk reads and under the write lock before each decision. Check-in must occur strictly before the deadline. The displayed countdown estimates time between server updates. If the connection drops, the desk warns that counts may be stale and pauses changes until polling succeeds. An interrupted submission can be retried with its original key.

Expired, declined and conflicting requests offer the closest eligible alternative for the original starting point, size and family needs. The volunteer chooses whether to send a follow-up. The server checks the recommendation again before creating one linked request. If it has changed, review the new suggestion. All volunteers share one simulated identity.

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
- The Node API checks eligibility again inside the SQLite write transaction at approval. A pending request consumes no capacity. A hold or check-in counts once. Only a hold expires automatically. Simulated identity comes from a per-tab role header. The local AWS Cedar engine evaluates operator permissions against the shelter. Choose Cedar check to run the four-role diagnostic.
- No AWS credentials, paid APIs or external map tiles are needed. The first npm install needs internet. The SQLite database is excluded from Git.

## Consistency and retries

- `BEGIN IMMEDIATE` acquires the SQLite write lock before the capacity check. The hold, activity entry and retry receipt commit together. Free places derive from held and checked-in stays. An injected database failure in the test suite verifies rollback.
- Each desk POST requires an `Idempotency-Key` of 8–128 ASCII letters, digits, hyphens or underscores. The key is scoped to the demo actor. A repeated operation returns the original receipt and the current queue. A different payload with the same key is refused. A capacity conflict returns HTTP 409 with a saved decision.
- Use **Retry safely** after an interrupted response in the same tab. A separate click on Request stay starts a new request. Receipts persist after restarts and demo resets to prevent delayed replays. A fresh database clears all receipts. Demo actors share the same local queue.

## Credits

OpenAI Codex assisted with implementation, tests and documentation. Dependencies and licenses are listed in package-lock.json. [Cedar](https://github.com/cedar-policy/cedar) uses Apache-2.0.
