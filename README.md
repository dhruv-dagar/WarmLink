# WarmLink · Delhi winter shelter network

Two families of four ask for the last five places at Yamuna. The operator tries to approve both requests. **One family gets a temporary hold, one sees an alternative, and one place stays free.** WarmLink lets a volunteer, shelter operator and coordinator see the same decision from their own desks.

**Winter Hacks 2026 · Single-host simulation.** All shelters, reports and identities are fictional. No real beds are reserved. Use synthetic examples only.

![Volunteer view of Delhi Gate and nearby shelters. Yamuna has room for the family, but the estimated walk exceeds the hold.](docs/images/map.webp)

**Try it locally** · [Setup](#run-on-windows-with-wsl) · [Two-family demo](#try-the-two-family-scenario) · [Architecture](#architecture) · [Walkthrough](docs/walkthrough.md) · [Test evidence](docs/verification.md) · [Cedar policy](confirm.cedar) · [Map credits](#map-data-and-attribution)

[AWS Cedar](https://github.com/cedar-policy/cedar) decides who may approve a request. SQLite makes each approval check the places still free when it gets its turn to write. In [100 local races](docs/stage-8-benchmark.json), each pair of competing approvals produced one hold and one conflict. No round overbooked the shelter.

## Run on Windows with WSL

Use Ubuntu in WSL with Git, Node **24.21.0** and npm **11.19.0**. Check with `node --version` and `npm --version`. The project uses Node's built-in SQLite and TypeScript support. No Docker, AWS account, API keys or cloud services are required. Internet access is needed for the initial clone and dependency install.

These commands also work on Linux. If you already have a checkout, start with the install step in its root directory.

```sh
git clone https://github.com/dhruv-dagar/WarmLink.git
cd WarmLink
npm ci --no-audit --no-fund
npm run check
npm run demo
```

Open [127.0.0.1:5173](http://127.0.0.1:5173) in Windows. Keep the terminal open. If the port is busy, use `PORT=5174 npm run demo` and open [port 5174](http://127.0.0.1:5174). Stop with Ctrl+C.

| Command | What it does |
| --- | --- |
| `npm run check` | Type-checks, builds the UI and runs the Node tests in isolated databases |
| `npm run demo` | Serves the built app with an empty in-memory queue and seeded reports. Stopping discards the desk |
| `npm start` | Serves the built app with a persistent local `demo.sqlite` |
| `npm run dev` | Rebuilds and starts the persistent app after edits |
| `npm run benchmark` | Races two independent SQLite connections 100 times and checks the last winning receipt |

**Reset demo** in Coordinator deletes simulated stays and activity on the current desk, resets its clock, reopens shelters at full capacity and reseeds reports. This affects every connected tab. Retry receipts survive a reset. Use `npm run demo` to try the walkthrough without opening any saved database.

## Try the two-family scenario

1. In **Volunteer**, choose Delhi Gate and group size 4. Select **Family accommodation**. Lotus has only two places and Peepal needs verification. Request Yamuna twice, once per family. Both requests are pending. All five places are still free.
2. Open another tab as **Yamuna operator**. The access panel shows that Cedar allows this operator to approve at Yamuna and denies the same action at Ridge. Approve both requests. Check for one **Held**, one **Conflict** and **1 of 5** free.
3. Back in **Volunteer**, choose **Request Ridge for 4** on the conflict. Ridge has eight places free until its own operator approves the new request.
4. In **Coordinator**, advance the clock by **+15 min**. The Yamuna hold expires. Five places are free again. Reload twice to check that the count stays at five.
5. Open **Simulation Lab**. Choose **Test 100 rounds** and then **Replay winning approval**. The race uses its own temporary database. The ordinary queue stays intact.

The two clicks in the desk show the workflow. The simulator releases two workers together to test concurrent decisions. [More scenarios](docs/walkthrough.md) cover arrival, checkout, verification, map controls and interrupted requests.

![The Yamuna operator sees a hold for four places and a capacity conflict for the second family.](docs/images/operator.webp)

## Explore Delhi

With fresh reports, search **Dwarka** for four people to find Amaltas. Choose **All Delhi** and tap inside the outline, or drag the blue starting point. The nearest eligible shelter changes with the start, group size, family preference and available places. Search runs offline across 49 named places. The 12 fictional shelters include six central sites and six outer sites.

The list ranks eligible options by straight-line distance. For the selected shelter, the demo estimates walking distance as 1.3 times that distance and time at 4 km/h, rounded up to whole minutes. A warning appears when the estimate exceeds a 15-minute hold. Actual streets, crossings and walking conditions can change the journey considerably.

## Manage a shelter

Choose **Yamuna operator**. In **Shelter settings**, reduce operating capacity from five to three to mark two places unavailable for maintenance. Existing holds and check-ins set the minimum. A temporary closure stops new requests, approvals and extensions while preserving the arrival and checkout of existing groups. Reopening restores the configured capacity. Always check the report age separately.

The operator desk sorts held groups by arrival deadline. An assigned operator may extend a live hold once by 15 minutes if the shelter is open and verified. Check **Shelter activity** for local changes or **Coordinator** for network totals and recent decisions. [Try the operator walkthrough](docs/walkthrough.md#operator-controls).

## Coordinator command centre

**Overview** shows which shelters can accept a group and which requests need attention. Choose a heatmap tile to jump to its report, or follow an alert to the specific request. The chart counts places requested and allocated in six intervals on the Delhi clock. **Simulation Lab** runs the two-worker race separately from the shared desk. [Check the figures](docs/walkthrough.md#coordinator-command-centre).

![Coordinator view with free places, a five-minute alert and eight places requested against four allocated.](docs/images/overview.webp)

A hold reduces availability immediately. Occupancy measures people who have checked in. In the example, **58 places are verified free** and **four are held**. Occupancy is still **0%**. The **8 requested** and **4 allocated** figures count events during the displayed time window, so expiry does not erase them.

<details>
<summary>See the 100-round Simulation Lab result</summary>

![Each of 100 rounds produced one hold and one conflict. The last round left one place free.](docs/images/simulator.webp)

The screenshot and [command-line benchmark](docs/stage-8-benchmark.json) show separate runs. Timing varies by run and machine.

</details>

## Architecture

```mermaid
flowchart TB
  subgraph UI["Browser tabs · React"]
    V["Volunteer · Leaflet map and ranked list"]
    O["Operator · shelter queue"]
    C["Coordinator · capacity and activity"]
  end
  V & O & C -->|commands and polling| API["Local Node API · /api/desk"]
  API --> Tx["Desk transaction · storage.ts"]
  Tx -->|check operator and shelter| Policy["Local Cedar WASM · confirm.cedar"]
  Tx -->|recheck eligibility| Rules["Matching and report age · matching.ts"]
  Tx -->|atomic decision| DB[("SQLite · stays, reports, history and receipts")]
  Clock["Server clock · expiry sweep"] --> DB
  C -->|/api/race| Workers["Two worker threads · same decision code"]
  Workers --> Sim[("Separate temporary SQLite file")]
```

**Who can approve?** [The Cedar policy](confirm.cedar) matches an operator to the requested shelter. The server builds the principal from the selected demo actor. [Storage](storage.ts) enforces permissions during a write. The panel is an explanation of that decision. Cedar also checks capacity edits, closure, extensions, local activity, coordinator analytics and the race simulator. Server code checks volunteer actions, reset and the demo clock.

**Can the whole group fit?** [Matching](matching.ts) ranks suitable sites by straight-line distance, breaking ties by site name. Fresh reports must be less than 60 minutes old. [SQLite](storage.ts) serializes writers with `BEGIN IMMEDIATE`. Open shelters report physical capacity minus maintenance, held and checked-in places. Closed shelters offer zero places. A pending request reserves nothing.

**What if a volunteer retries or the family arrives late?** The decision, history entry and retry receipt commit together. The same actor and operation key return the original outcome. A [server-side clock](clock.ts) checks expiry on startup, on reads, before decisions and periodically. The initial 15-minute deadline can be extended once. Check-in before expiry keeps the places occupied until checkout.

### Two approvals and a retry

Both workers use the same decision code as the operator desk. The first writer can be either family. This example assumes two valid, pending requests for four places, a fresh report and five free places.

```mermaid
sequenceDiagram
  participant A as Operator session A
  participant D as SQLite
  participant B as Operator session B
  A->>D: Begin immediate transaction
  B->>D: Wait for the write lock
  Note over A,D: Expire due holds, check receipt and Cedar permission
  A->>D: Five free. Commit hold, history and receipt
  D-->>B: Acquire lock after A commits
  Note over D,B: Repeat checks against the new state
  B->>D: One free. Commit conflict, history and receipt
  A->>D: Retry with the same actor, key and request
  D-->>A: Original receipt. One place still free
```

## Limits of this prototype

- Keep the app on localhost. Anyone with access can change the demo role. All volunteers share one fictional identity. The role selector provides no authentication.
- The local map uses a simplified Delhi NCT outline. Pin locations are rounded to a 0.001° grid before submission. They can appear in local stay records and retry receipts, so use fictional points only. No GPS, street routing, government feed or real placement service is used.
- The map assets are bundled. Desk actions still need the local server. Polling can briefly show older state, so the server checks availability again.
- The freshness and hold windows are demo assumptions. The simulator measures a single host with two SQLite connections. Its timings do not predict production traffic or network latency.

## Map data and attribution

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). The derived map [delhi.json](delhi.json) and its extracted outline [boundary.json](boundary.json) are distributed under ODbL 1.0. Fictional shelter fixtures are maintained separately.

The source is the [OpenStreetMap France Delhi NCT extract](https://download.openstreetmap.fr/extracts/asia/india/national_capital_territory_of_delhi-latest.osm.pbf) with a replication timestamp of 2026-12-17 00:26 UTC. The optional generator reads the IN-DL administrative boundary, clips features to it and projects simplified SVG paths. To refresh it, use a separate Python environment with osmium 4.4.0 and shapely 2.2.0, save the linked file as nct.osm.pbf and run `python scripts/delhi.py /path/to/nct.osm.pbf` from the repository root. Normal installs use the included data.

## Dependencies and AI disclosure

- [Cedar](https://github.com/cedar-policy/cedar) runs locally via `@cedar-policy/cedar-wasm` 4.16.0 under Apache-2.0. No hosted authorization service is called.
- Node supplies HTTP, SQLite and worker threads. React and React DOM render the UI. Vite and TypeScript build and check it. See the [React notice](docs/react-notice.txt) and [locked packages](package-lock.json).
- Leaflet provides map interaction. Lucide supplies icons. Fontsource bundles Manrope and Fraunces. See the [map, icon and font notices](docs/map-notices.txt). The [optional map generator](scripts/delhi.py) uses pyosmium and Shapely. [Esri Nearby](https://doc.arcgis.com/en/instant-apps/latest/create-apps/nearby.htm) informed the map and list layout.
- OpenAI ChatGPT and Codex were used for project planning, interface design, writing and revising code, test automation, debugging and documentation. The running application uses deterministic rules and local authorization. It makes no AI inference calls.
