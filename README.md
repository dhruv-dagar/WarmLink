# WarmLink · Stage 3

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

## Credits

OpenAI Codex assisted with implementation, tests and documentation. Dependencies and licenses are listed in package-lock.json. [Cedar](https://github.com/cedar-policy/cedar) uses Apache-2.0.
