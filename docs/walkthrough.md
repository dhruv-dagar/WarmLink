# Dilli walkthrough

[Build and start WarmLink](../README.md#run-on-windows-with-wsl) before trying these examples. Each scenario assumes fresh reports unless specified.

Run `npm run demo` after building to use a fresh in-memory desk. Each browser tab has its own role. Try the following in three tabs or switch roles within one tab.

1. **Volunteer** — Choose Delhi Gate, group size four and family accommodation. Request Yamuna twice to represent two families. The map and list use the same eligibility rules. A blue dot marks the starting point, an amber pin marks the selection, and the detail panel explains eligibility.
2. **Yamuna operator** — Check the Cedar panel. It evaluates the current role for Yamuna and a comparison shelter using the server's local policy. Approve each request. Expect one hold, one conflict and one free place. The queue shows who made the latest decision and when. A Cedar allow decision still requires enough free places and a current report.
3. **Coordinator** — Review the network and the two requests. The verified total excludes outdated and missing reports. Use the shortcuts to inspect activity or open **Simulation Lab** for a separate race. Times are in IST and use the simulation clock.
4. **Volunteer** — Select the suggested Ridge follow-up for the conflicting family. The Ridge operator must approve the new request. A pending follow-up holds no places.

Try the same flow at phone width. The operator sees the assigned shelter's report and queue. The coordinator sees reports across the network. The standalone Cedar check uses a fixed Yamuna example. The design uses an original Delhi skyline and a map-first layout informed by [Esri Nearby](https://doc.arcgis.com/en/instant-apps/latest/create-apps/nearby.htm).

## Coordinator command centre

1. Open **Coordinator** on a fresh demo. Expect **62 verified free** at ten shelters, **0% occupancy** and **2 unverified**. Select the Peepal heatmap tile to see its expired report. Neem has no report.
2. Run the two-family example above through both Yamuna decisions. Expect **58 verified free**, **1 unfulfilled**, **8 requested** and **4 allocated**. Yamuna has one free place. Follow the conflict alert to its request.
3. Send the Ridge follow-up. Unfulfilled drops to zero and pending rises to one. Have the Ridge operator approve and check in the group. Demand stays at eight, allocations reach eight and occupancy becomes **5%** (four of 84).
4. Within five minutes of the original approval, click **+5 min** twice. Follow the urgent alert to Yamuna. Another **+5 min** releases the hold. The checked-in group remains at Ridge.
5. Switch to **Hourly**, open **Simulation Lab**, run a race and replay the winner. Return to **Overview**. The race adds no requests, allocations or activity to the desk.

### How to read the figures

- **Verified free** sums free places at open shelters with reports less than 60 minutes old. **Unverified** counts open shelters with stale or missing reports. The heatmap compares free places to configured operating capacity after maintenance. Closure and verification status take precedence over colour thresholds.
- **Occupancy** divides checked-in people by configured capacity across all shelters, rounded to a whole percent. Temporary closure stops intake but keeps that capacity in the denominator. Held places reduce availability and count separately in Shelter reports.
- **Pending** counts requests awaiting decisions. **Expiring holds** counts active holds with five minutes or less left, soonest first in the alerts. **Unfulfilled** counts conflicts, declines and expiries with no follow-up. Cancellations are excluded.
- **Demand & allocations** counts places, regardless of later checkout or expiry. A linked follow-up adds no new demand. A new hold counts once even if retried or extended. A group placed again after expiry can therefore contribute two allocations. The six intervals start at the times shown in IST. The last interval is partial. History comes from the desk database and clears on demo reset.

## Map checks

1. Type **Dwa** in **Starting point** and select **Dwarka**. With four people and fresh reports, Amaltas should be first. Try **Narela** for Kesar, **Rohini** for Chinar, **Najafgarh** for Banyan, **Badarpur** for Palash and **Dilshad Garden** for Champa. Turn on family accommodation in Badarpur to exclude Palash.
2. Choose **All Delhi**. The circle groups six central shelters. The other six have individual pins. Tap the hatched area outside the outline and check the previous start stays in place. Tap inside Delhi to move the blue dot. Drag the dot to change the start again. The name describes the closest search entry to your pin.
3. Select a shelter in the list or on the map. Use **Fit start and shelter** to bring both locations into view. Swipe or drag the background to pan without changing the start. Zoom with the wheel, pinch or the plus and minus buttons. Check **Expand map** and **Shrink map** at phone width.
4. Use a fictional pin near Dwarka to request Amaltas for four. Decline as the Amaltas operator. Return as Volunteer. The alternative should use the saved pin even if the current search has returned to Delhi Gate. With fresh reports, request Banyan and check the new request shows the same start.

The map and search work without external services. Named choices use saved landmark IDs. A pin is checked against the displayed Delhi boundary and rounded to a nearby in-bounds grid point before submission. The dashed line shows direct distance. The estimated walk assumes a 30% detour and 4 km/h. It does not trace a street route or extend a hold.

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

1. Open **Coordinator → Simulation Lab → Run race**. Two four-person family requests compete for five places at Yamuna. One hold leaves one free place. The other family sees a conflict and a suggestion for Ridge. Family A or B can win.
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

## Operator controls

Start a fresh temporary desk. Open Volunteer, Yamuna operator and Coordinator in separate tabs.

1. As Volunteer, select Delhi Gate, four people and family accommodation. Yamuna should be first. As Yamuna operator, set **Operating capacity** to 3 and save. Two bed symbols change to wrenches. Ridge becomes the recommended option after the next poll.
2. Restore capacity to 5. Request Yamuna as Volunteer and approve as Yamuna operator. Try setting capacity to 3 again. The four held places are protected. Set it to 4 instead.
3. Select **Extend 15 min**. The original arrival deadline moves forward 15 minutes. The button disappears. The Coordinator can advance the demo clock by 15 minutes and the hold should remain active if you began promptly.
4. Check **Temporarily close shelter** and select **Close shelter**. New requests, approvals and extensions stop. A pending request can still be declined or cancelled. Existing holds keep their deadlines. Check in and then check out the held group. While closed, the shelter should still offer zero places.
5. Clear the checkbox and select **Reopen shelter**. Expect four free places and one unavailable. Check **Shelter activity** and the coordinator totals. The Ridge operator should see none of Yamuna’s activity.
6. Advance the demo clock by 60 minutes. Closing and reopening a shelter leaves the report stale. Use **Verify 4 free** to make Yamuna eligible again. **Reset demo** restores the original capacity and timestamps relative to the reset clock.

Capacity changes use a revision number. When two operators submit edits against the same revision, the second write fails and the desk refreshes. Review the latest settings before retrying. The server rechecks occupied and held places inside the same write transaction.

## Consistency and retries

- `BEGIN IMMEDIATE` acquires the SQLite write lock before the capacity check. The hold, activity entry and retry receipt commit together. Free places derive from held and checked-in stays. An injected database failure in the test suite verifies rollback.
- Each desk POST requires an `Idempotency-Key` of 8–128 ASCII letters, digits, hyphens or underscores. The key is scoped to the demo actor. A repeated operation returns the original receipt and the current queue. A different payload with the same key is refused. A capacity conflict returns HTTP 409 with a saved decision.
- Use **Retry safely** after an interrupted response in the same tab. A separate click on Request stay starts a new request. Receipts persist after restarts and demo resets to prevent delayed replays. A fresh database clears all receipts. Demo actors share the same local queue.

## Keyboard review

1. In **Volunteer**, tab to the starting point. Search for Dwarka, use the arrow keys and press Enter. Focus stays on the search field. Open the suggestions again and press Escape to keep the selected place.
2. Tab to group size. Clear the number and check the validation message. Restore four, choose Delhi Gate and enable family accommodation.
3. Use **Skip map to shelter details**. Check the estimated walk and its warning. Select a different shelter from the list with the keyboard and check that focus returns to its details.
4. In **Coordinator**, open **Simulation Lab**. Tab from the top of the page and use **Skip to simulator**. Return to **Overview** and check that **Skip to stay requests** reaches the queue.
