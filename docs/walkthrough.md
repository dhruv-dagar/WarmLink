# Dilli walkthrough

[Build and start WarmLink](../README.md#run-on-windows-with-wsl) before trying these examples. Each scenario assumes fresh reports unless specified.

Run `npm run demo` after building to use a fresh in-memory desk. Each browser tab has its own role. Try the following in three tabs or switch roles within one tab.

1. **Volunteer** — Choose Delhi Gate, group size four and family accommodation. Request Yamuna twice to represent two families. The map and list use the same eligibility rules. A blue dot marks the starting point, an amber pin marks the selection, and the detail panel explains eligibility.
2. **Yamuna operator** — Check the Cedar panel. It evaluates the current role for Yamuna and a comparison shelter using the server's local policy. Approve each request. Expect one hold, one conflict and one free place. The queue shows who made the latest decision and when. A Cedar allow decision still requires enough free places and a current report.
3. **Coordinator** — Review the network and the two requests. The verified total excludes outdated and missing reports. Use the shortcuts to inspect activity or try the isolated simulator. Times are in IST and use the simulation clock.
4. **Volunteer** — Select the suggested Ridge follow-up for the conflicting family. The Ridge operator must approve the new request. A pending follow-up holds no places.

Try the same flow at phone width. The operator sees the assigned shelter's report and queue. The coordinator sees reports across the network. The standalone Cedar check uses a fixed Yamuna example. The design uses an original Delhi skyline and a map-first layout informed by [Esri Nearby](https://doc.arcgis.com/en/instant-apps/latest/create-apps/nearby.htm).

## Map checks

1. Choose **All Delhi** to see the Delhi NCT outline. The numbered circle groups the six central shelters. Zoom into Narela in the north, Najafgarh in the west, Asola in the south or Shahdara in the east. Tap the circle or use **Show all shelters** to return. Drag or swipe to pan. Zoom using the wheel, pinch or the plus and minus buttons. Focus the map and use the arrow keys. Wait for a desk poll and confirm your view stays put.
2. Select a numbered pin and check the corresponding list entry. Select a distant list entry at high zoom and check that the map brings the pin into view. Use **Show all shelters** to fit the six pins again. Try **Expand map** and **Shrink map**.
3. Resize to phone width and check that all six pins fit after selecting **Show all shelters**. Map movement changes the view only. Distances and matches still start at the chosen landmark.

The offline map covers the full National Capital Territory of Delhi. Hatching marks land outside the NCT. The six fictional shelters and the three starting landmarks remain in central Delhi. It omits minor features and uses approximate neighbourhood labels. It cannot provide directions or real shelter information.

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

[Recorded local sample](release-benchmark.json) on Linux with Node 24.21.0, using the command above. Timing varies by host.

Each round releases two Node worker threads at a shared start gate. Each worker has its own connection to the same temporary database and uses the same transaction function as the desk. The requests are pending before release. The measured interval covers both approvals through receipt of both replies, excluding setup, network and UI time. The local HTTP server handles database writes synchronously on one connection. This test measures single-host SQLite contention.

### Try a conflict in the ordinary queue

When Yamuna has five free places and a fresh report, submit two separate requests for four from Delhi Gate with family accommodation selected. As Yamuna operator, approve both. The second approval produces a recorded conflict. The volunteer sees the closest other verified option for the original group. The alternative still needs a separate request and operator approval. Pre-upgrade requests default to Delhi Gate because older versions did not store the starting point.

## Try a changing recommendation

1. In a fresh demo, choose Volunteer, Delhi Gate and a group of four. Select a numbered marker to inspect a shelter. Lotus has two places and Peepal has an outdated report. Yamuna is the closest eligible option.
2. In a second tab, choose Peepal operator and verify the displayed count. The volunteer list updates automatically. Peepal is now closest. If a different pin is selected, click Peepal in the list.
3. Request a stay at Peepal. Approve as its operator. Six of ten places remain, including after check-in. Inspect the Coordinator activity log.
4. Choose India Gate for four people. Toggle family accommodation to exclude the adults-only Gulmohar shelter. Try 13 people to see the no-match state.

## Consistency and retries

- `BEGIN IMMEDIATE` acquires the SQLite write lock before the capacity check. The hold, activity entry and retry receipt commit together. Free places derive from held and checked-in stays. An injected database failure in the test suite verifies rollback.
- Each desk POST requires an `Idempotency-Key` of 8–128 ASCII letters, digits, hyphens or underscores. The key is scoped to the demo actor. A repeated operation returns the original receipt and the current queue. A different payload with the same key is refused. A capacity conflict returns HTTP 409 with a saved decision.
- Use **Retry safely** after an interrupted response in the same tab. A separate click on Request stay starts a new request. Receipts persist after restarts and demo resets to prevent delayed replays. A fresh database clears all receipts. Demo actors share the same local queue.
