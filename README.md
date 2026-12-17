# WarmLink · Stage 1

Local winter shelter coordination simulation for Winter Hacks 2026. Fictional roles and sites only. No actual stays, user authentication or reservation endpoints at this stage.

## Run in Ubuntu on WSL

Use Node 24.21.0 and npm 11.19.0. Run from the repository root.

```sh
npm ci --no-audit --no-fund
npm run check
npm start
```

Open http://127.0.0.1:5173 in Windows. Only Yamuna operator should receive Allow. Click Run again to repeat the check. Stop with Ctrl+C. If busy, use PORT=5174 npm start and change the browser port. Use npm run dev to rebuild and serve after edits.

## What runs

The React page requests GET /api/health. Node reads four demo actors from demo.sqlite and evaluates confirm.cedar using the local Cedar WebAssembly engine. Only the matching site's operator can confirm. This is a read-only policy diagnostic. No AWS account, CLI, secrets, external maps or hosted services are used. The first npm install needs internet.

npm run check runs TypeScript, builds the Vite frontend and runs eight Node tests with isolated databases. Keep this simulation on localhost. The application database is ignored by Git.

AI assistance: OpenAI Codex generated the Stage 1 implementation and tests. Dependencies are pinned in package-lock.json. Cedar is from https://github.com/cedar-policy/cedar (Apache-2.0).
