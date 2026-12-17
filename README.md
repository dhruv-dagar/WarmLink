# WarmLink · Stage 2

Local winter shelter coordination simulation for Winter Hacks 2026. Fictional roles and sites only. No real beds or authentication. Each tab chooses a fictional actor with a demo header. Keep this app on localhost.

## Run in Ubuntu on WSL

Use Node 24.21.0 and npm 11.19.0. Run from the repository root.

```sh
npm ci --no-audit --no-fund
npm run check
npm start
```

Open http://127.0.0.1:5173 in Windows. Use Volunteer to request four places, then Yamuna operator to approve and check in. Coordinator can reset the entire demo. Cedar check shows policy decisions. Stop with Ctrl+C. If busy, use PORT=5174 npm start and change the browser port. Use npm run dev to rebuild and serve after edits.

## What runs

GET and POST /api/desk serve the shared SQLite queue. The Cedar screen requests GET /api/health. Node reads four demo actors from demo.sqlite and evaluates confirm.cedar using the local Cedar WebAssembly engine. Only the matching site's operator can confirm. This is a read-only policy diagnostic. No AWS account, CLI, secrets, external maps or hosted services are used. The first npm install needs internet.

npm run check runs TypeScript, builds the Vite frontend and runs 14 Node tests with isolated databases. Keep this simulation on localhost. The application database is ignored by Git.

AI assistance: OpenAI Codex generated the Stage 2 implementation and tests. Dependencies are pinned in package-lock.json. Cedar is from https://github.com/cedar-policy/cedar (Apache-2.0).
